// v148: System Check. Trothen watches itself.
//
// Every 15 minutes (and whenever an admin presses "Check now") it looks at
// the live system: emails, payments waiting for finance, refunds, payouts,
// MTN MoMo, background tasks, calls, server errors, rides, exchange rates.
// Each check says:  OK / Needs attention / Problem,  the likely cause, and
// what to do. When a check turns into a Problem, the super admins (and the
// finance team for money matters) are told at once, with the cause and the
// fix, then again every 6 hours while it lasts, and once more when it is
// fixed. Admin → System Check shows the whole list, and "Copy report" gives
// a text to send to the developer.
//
// It also keeps the "safety gates": checks a switch must pass before it can
// be turned on (see gate()), so a step can't be taken before things are
// ready.
const db = require('./db');
const { notify } = require('./notify');

const MIN = 60 * 1000, HOUR = 60 * MIN;
const STATE = { lastRun: null, results: [], beats: {}, errors: [], started: Date.now() };

// ── what the server notices as it runs ─────────────────────────────────
function beat(name) { STATE.beats[name] = Date.now(); }
// Counts server errors (5xx) per route, for the last hour.
function errorCounter(req, res, next) {
  res.on('finish', () => {
    if (res.statusCode < 500) return;
    STATE.errors.push({ at: Date.now(), path: String(req.baseUrl + (req.route && req.route.path ? req.route.path : req.path)).slice(0, 80), method: req.method, status: res.statusCode });
    if (STATE.errors.length > 500) STATE.errors.splice(0, STATE.errors.length - 500);
  });
  next();
}
// Background tasks report in when they finish, so a stopped one is noticed.
function install() {
  const wrap = (mod, fn, name) => {
    try {
      const m = require(mod);
      if (typeof m[fn] !== 'function' || m[fn].__beat) return;
      const orig = m[fn];
      m[fn] = async function () { const r = await orig.apply(this, arguments); beat(name); return r; };
      m[fn].__beat = true;
    } catch (e) { /* module not present */ }
  };
  wrap('./customer-payments', 'expireUnpaid', 'payments');
  wrap('./customer-payments', 'sweepMomo', 'momo');
  wrap('./payout-sending', 'sweepSending', 'payouts');
  wrap('./tokens', 'sweep', 'tokens');
  wrap('./routes/payments.routes', 'sweepWorkDone', 'workdone');
  process.on('unhandledRejection', (e) => { STATE.errors.push({ at: Date.now(), path: '(background) ' + String(e && e.message || e).slice(0, 60), method: '-', status: 500 }); });
}

// ── the checks ─────────────────────────────────────────────────────────
const ok = (key, area, label, words) => ({ key, area, label, status: 'ok', words });
const warn = (key, area, label, words, cause, fix) => ({ key, area, label, status: 'warn', words, cause, fix });
const bad = (key, area, label, words, cause, fix) => ({ key, area, label, status: 'problem', words, cause, fix });
const ago = (ms) => (ms < HOUR ? `${Math.round(ms / MIN)} minutes` : ms < 48 * HOUR ? `${Math.round(ms / HOUR)} hours` : `${Math.round(ms / (24 * HOUR))} days`);
const safe = async (key, area, label, fn) => { try { return await fn(); } catch (e) { return warn(key, area, label, 'This check could not run.', e.message, 'If it keeps happening, send the report to the developer.'); } };
const getSetting = async (k) => require('./platform-settings').getSetting(k);

async function runChecks() {
  const now = Date.now();
  const out = [];
  const realOn = (await getSetting('realPaymentsOnly')) === true;

  // Email
  out.push(await safe('email', 'Sign-in and email', 'Emails are being sent', async () => {
    const d = require('./delivery'); const st = d.emailStatus();
    if (!d.isEmailConfigured()) return bad('email', 'Sign-in and email', 'Emails are being sent', 'No email service is connected.', 'The SMTP settings are not on the server.', 'Render → Environment: add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS for noreply@trothenpro.com, then Admin → Go-Live → "Send a test email".');
    if (st.last && !st.last.sent && !st.last.badAddress) return bad('email', 'Sign-in and email', 'Emails are being sent', `The last email failed (${new Date(st.last.at).toUTCString()}): ${st.last.words}`, /auth|password|535|login/i.test(st.last.words || '') ? 'The mailbox password on the server is wrong, or was changed.' : /quota|limit|plan|credit/i.test(st.last.words || '') ? 'The email plan ran out (as happened with SendGrid).' : 'The mail server refused or did not answer.', 'Check SMTP_PASS on Render matches the noreply@trothenpro.com mailbox, then "Send a test email".');
    return ok('email', 'Sign-in and email', 'Emails are being sent', st.last ? `The last email went at ${new Date(st.last.at).toUTCString()}.` : 'Connected. No email sent since the server started.');
  }));

  // v204: urgent updates by text message
  out.push(await safe('sms', 'Sign-in and email', 'Urgent updates go by text message', async () => {
    const d = require('./delivery');
    if (!d.isSmsConfigured()) return warn('sms', 'Sign-in and email', 'Urgent updates go by text message', 'No text-message service is connected, so booking, ride and payment updates go only by the app, push and email.', 'Many people in Liberia are often without data; a text always arrives.', 'Render → Environment: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER (a number that can text Liberia).');
    if ((await require('./platform-settings').getSetting('smsAlertsEnabled')) === false) return warn('sms', 'Sign-in and email', 'Urgent updates go by text message', 'Text messages are connected but switched off (smsAlertsEnabled).', 'Only sign-in codes are texted.', 'Switch smsAlertsEnabled back on.');
    return ok('sms', 'Sign-in and email', 'Urgent updates go by text message', 'Yes: bookings, rides, payments and payouts, the moment they happen.');
  }));

  // v205: messages that failed to send wait in an outbox and are tried again
  // v209: the domain's email records. Without SPF, DKIM and DMARC, sign-up codes land in spam.
  out.push(await safe('email_dns', 'Sign-in and email', 'Emails can reach inboxes, not spam', async () => {
    const ED = require('./email-dns'); const r = await ED.check();
    const L = 'Emails can reach inboxes, not spam';
    if (!r.configured) return warn('email_dns', 'Sign-in and email', L, 'Email isn\'t set up yet, so there is nothing to check.', 'No SMTP or SendGrid settings on Render.', 'Set up email first (SMTP_HOST, SMTP_USER, SMTP_PASS).');
    if (r.lookupFailed) return warn('email_dns', 'Sign-in and email', L, `Couldn't look up the email records of ${r.domain} just now.`, 'A DNS lookup failed for a moment.', 'Press Check now again in a few minutes.');
    if (r.problems.length) return bad('email_dns', 'Sign-in and email', L, `Emails from ${r.from} are likely to go to spam: ${r.problems.join('; ')}.`, 'Mail services (Gmail, Yahoo, Outlook) check these records on your domain to trust that an email really comes from you.', ED.fixWords(r) + '. Changes take up to an hour to be seen. Then press Check now, and send a test email from Go-Live to a Gmail address: Show original should say SPF, DKIM and DMARC "PASS".');
    return ok('email_dns', 'Sign-in and email', L, `${r.domain} has SPF, DKIM (${r.dkim}) and DMARC. Mail services can tell Trothen's emails are genuine.${r.dmarc && /p=none/i.test(r.dmarc) ? ' When everything has passed for a few weeks, you can make DMARC stricter (p=quarantine).' : ''}`);
  }));
  out.push(await safe('outbox', 'Sign-in and email', 'Emails and texts are not piling up', async () => {
    const box = await db.all('messageOutbox').catch(() => []);
    const old = box.filter(m => now - Date.parse(m.createdAt || 0) > 15 * MIN);
    if (old.length >= 5) return bad('outbox', 'Sign-in and email', 'Emails and texts are not piling up', `${old.length} message${old.length === 1 ? '' : 's'} could not be sent for over 15 minutes and are being tried again (last error: ${String((old[old.length - 1] || {}).lastError || 'unknown')}).`, 'The email or text-message service is down, or its keys or credit stopped working.', 'Check the email (SMTP) or Twilio account and its balance. Waiting messages go out by themselves once it works: emails for up to a day, texts for 30 minutes.');
    if (box.length) return warn('outbox', 'Sign-in and email', 'Emails and texts are not piling up', `${box.length} waiting to be tried again.`, 'A short failure of the email or text service.', 'Nothing to do unless this stays.');
    return ok('outbox', 'Sign-in and email', 'Emails and texts are not piling up', 'None waiting.');
  }));

  // Customer payments waiting for finance
  out.push(await safe('pay_wait', 'Money', 'Customer payments are confirmed quickly', async () => {
    const said = await db.filter('escrowTransactions', e => e.paidBy === 'code' && e.status === 'awaiting_payment' && e.customerSaysPaidAt);
    const late = said.filter(e => now - Date.parse(e.customerSaysPaidAt) > 2 * HOUR);
    if (late.length) return bad('pay_wait', 'Money', 'Customer payments are confirmed quickly', `${late.length} customer${late.length === 1 ? '' : 's'} said they paid over 2 hours ago and are still waiting (oldest: ${ago(now - Math.min(...late.map(e => Date.parse(e.customerSaysPaidAt))))}).`, 'Nobody in finance has checked Trothen\'s Mobile Money account and confirmed the payments.', 'Admin → Payments → Customer payments: check each code against the Mobile Money account, then Confirm or Reject. The pro or seller is waiting too.');
    return ok('pay_wait', 'Money', 'Customer payments are confirmed quickly', said.length ? `${said.length} waiting, all under 2 hours.` : 'None waiting.');
  }));
  out.push(await safe('refunds', 'Money', 'Refunds are sent', async () => {
    const list = await require('./customer-payments').refundsToSend();
    const rows = await Promise.all(list.map(r => db.find('escrowTransactions', e => e.id === r.escrowId)));
    const old = rows.filter(e => e && now - Date.parse(e.updatedAt || e.createdAt) > 24 * HOUR);
    if (old.length) return bad('refunds', 'Money', 'Refunds are sent', `${old.length} refund${old.length === 1 ? ' has' : 's have'} waited over a day to be sent.`, 'Refunds to Mobile Money are sent by hand by finance, and these have not been.', 'Admin → Payments → Refunds to send: send each one from Trothen\'s Mobile Money account and enter the transaction ID.');
    return list.length ? warn('refunds', 'Money', 'Refunds are sent', `${list.length} refund${list.length === 1 ? '' : 's'} to send (under a day old).`, 'Normal after a cancellation.', 'Admin → Payments → Refunds to send.') : ok('refunds', 'Money', 'Refunds are sent', 'None waiting.');
  }));
  out.push(await safe('payouts', 'Money', 'Pros\' payouts are sent', async () => {
    const list = await db.filter('payouts', p => ['processing', 'sending'].includes(p.status));
    const stuckMtn = list.filter(p => p.status === 'sending' && now - Date.parse(p.momoSentAt || p.updatedAt || p.createdAt) > HOUR);
    if (stuckMtn.length) return bad('payouts', 'Money', 'Pros\' payouts are sent', `${stuckMtn.length} payout${stuckMtn.length === 1 ? '' : 's'} sent through MTN MoMo got no answer for over an hour.`, 'MTN\'s system is slow or down, or the disbursement keys stopped working.', 'Check the payouts in Admin → Payments → Payouts being sent. If MTN shows them as paid, press "Mark as sent" with MTN\'s reference.');
    const old = list.filter(p => p.status === 'processing' && now - Date.parse(p.createdAt) > 3 * 24 * HOUR);
    if (realOn && old.length) return bad('payouts', 'Money', 'Pros\' payouts are sent', `${old.length} payout${old.length === 1 ? ' has' : 's have'} waited over 3 days.`, 'Payouts are sent by finance by hand, and these have not been (or have a problem noted).', 'Admin → Payments → Payouts being sent: send them and press "Mark as sent", or "Can\'t send" with the reason.');
    return ok('payouts', 'Money', 'Pros\' payouts are sent', list.length ? `${list.length} waiting, none overdue.` : 'None waiting.');
  }));
  out.push(await safe('momo', 'Money', 'MTN MoMo payments get answers', async () => {
    const lm = require('./liberia-momo');
    if (!lm.isCollectionsConfigured()) return ok('momo', 'Money', 'MTN MoMo payments get answers', 'MTN MoMo is not switched on (payments use codes).');
    const wait = await db.filter('escrowTransactions', e => e.paidBy === 'momo' && e.status === 'awaiting_payment' && e.paymentExpiresAt && Date.parse(e.paymentExpiresAt) < now - 15 * MIN);
    if (wait.length) return bad('momo', 'Money', 'MTN MoMo payments get answers', `${wait.length} MTN payment${wait.length === 1 ? ' is' : 's are'} past their time with no answer from MTN.`, 'MTN\'s system is not answering, or the collection keys are wrong.', 'Check the MTN partner portal. If MTN is down, customers can pay with a code instead (remove their MTN wallet as default).');
    return ok('momo', 'Money', 'MTN MoMo payments get answers', 'Answering.');
  }));
  out.push(await safe('pay_setup', 'Money', 'Customers can pay where real payments are required', async () => {
    if (!realOn) return ok('pay_setup', 'Money', 'Customers can pay where real payments are required', '"Real payments only" is off (test payments).');
    const cp = require('./customer-payments');
    const live = (await db.all('countries')).filter(c => c.status === 'live').map(c => c.name);
    const none = [];
    for (const c of live) if ((await cp.optionsFor(c)).protectedMode === 'none') none.push(c);
    if (none.length) return bad('pay_setup', 'Money', 'Customers can pay where real payments are required', `No way to pay is set up for ${none.join(', ')}, so protected bookings and Market purchases are refused there.`, '"Real payments only" is on, but Trothen\'s Mobile Money account (or card payments) is not set for these countries.', 'Admin → Tokens → Countries: add Trothen\'s Mobile Money number for the country, or add the Stripe keys on Render.');
    return ok('pay_setup', 'Money', 'Customers can pay where real payments are required', `Set up for ${live.join(', ') || 'every live country'}.`);
  }));

  // v149: the money and the bookings agree (nothing stuck, nothing paid twice)
  out.push(await safe('money_match', 'Money', 'Money and bookings agree', async () => {
    const [contracts, escrows] = await Promise.all([db.all('contracts'), db.all('escrowTransactions')]);
    const byId = new Map(contracts.map(c => [c.id, c]));
    const stuck = [], wrong = [], doubled = [];
    const seen = new Map();
    for (const e of escrows) {
      const c = byId.get(e.contractId); if (!c) continue;
      const age = now - Date.parse(c.updatedAt || c.createdAt || 0);
      if (e.status === 'held' && ['cancelled', 'declined', 'expired', 'completed'].includes(c.status) && age > HOUR) stuck.push(`#${c.bookingNumber} (${c.status}, $${Number(e.amount).toFixed(2)} still held)`);
      if (['payment_expired', 'refunded'].includes(e.status) && ['active', 'pending_provider_confirmation'].includes(c.status) && age > HOUR) wrong.push(`#${c.bookingNumber} (${c.status.replace(/_/g, ' ')}, but the money is ${e.status.replace(/_/g, ' ')})`);
      if (e.status === 'held' && c.status === 'awaiting_payment' && age > HOUR) wrong.push(`#${c.bookingNumber} (money held, but it still says waiting for payment)`);
      if (['held', 'released'].includes(e.status)) { seen.set(e.contractId, (seen.get(e.contractId) || 0) + 1); if (seen.get(e.contractId) === 2) doubled.push(`#${c.bookingNumber}`); }
    }
    const list = [...stuck, ...wrong, ...doubled.map(x => `${x} (two payments held)`)];
    if (list.length) return bad('money_match', 'Money', 'Money and bookings agree', `${list.length} booking${list.length === 1 ? '' : 's'} where the money doesn't match the booking: ${list.slice(0, 5).join('; ')}${list.length > 5 ? '…' : ''}.`, 'A step stopped halfway (the server restarted in the middle of it, or an error), so the booking and its money went different ways.', 'Open each booking in Admin → Bookings. Release or refund the money by hand to match what really happened, and send this report to the developer.');
    return ok('money_match', 'Money', 'Money and bookings agree', `${escrows.length} payments checked.`);
  }));

  // v205: the net under every flow. Each kind of booking has its own clock (unpaid, unanswered,
  // unstarted, finished but unconfirmed), but a booking can still fall between them, for example a
  // pro who arrived and then never pressed "I've finished". Money held for 30 days with nothing
  // happening, or a reported problem left 14 days without a decision, is put in front of the team.
  out.push(await safe('held_long', 'Money', 'No money is held on a booking that has stopped moving', async () => {
    const [contracts, escrows, disputes] = await Promise.all([db.all('contracts'), db.all('escrowTransactions'), db.all('disputes').catch(() => [])]);
    const byId = new Map(contracts.map(c => [c.id, c]));
    const OPEN = ['pending_agreement', 'pending_provider_confirmation', 'awaiting_payment', 'active'];
    const lastMove = (c) => Math.max(0, ...Object.entries(c).filter(([k, v]) => /At$/.test(k) && typeof v === 'string').map(([, v]) => Date.parse(v) || 0), Date.parse(c.signedAt || 0) || 0);
    const openDispute = new Set(disputes.filter(d => !['resolved', 'closed', 'dismissed', 'rejected'].includes(d.status)).map(d => d.contractId));
    const still = escrows.filter(e => e.status === 'held').map(e => byId.get(e.contractId))
      .filter(c => c && OPEN.includes(c.status) && !c.rental && !c.ride && !openDispute.has(c.id) && now - lastMove(c) > 30 * 24 * HOUR);
    const slow = disputes.filter(d => !['resolved', 'closed', 'dismissed', 'rejected'].includes(d.status) && now - Date.parse(d.updatedAt || d.createdAt || 0) > 14 * 24 * HOUR);
    // v209: some older bookings have no number: name them by what they were, and the end of their id
    const ref = (c) => (c.bookingNumber ? `#${c.bookingNumber}` : `${c.service ? `"${String(c.service).slice(0, 40)}"` : 'a booking'} (${String(c.id).slice(-6)})`);
    const items = [...still.map(c => `${ref(c)} (${c.status.replace(/_/g, ' ')}, nothing for ${Math.floor((now - lastMove(c)) / (24 * HOUR))} days)`), ...slow.map(d => `problem report on ${byId.get(d.contractId) ? ref(byId.get(d.contractId)) : 'a booking'} open ${Math.floor((now - Date.parse(d.updatedAt || d.createdAt)) / (24 * HOUR))} days`)];
    if (items.length) return warn('held_long', 'Money', 'No money is held on a booking that has stopped moving', `${items.length} to look at: ${items.slice(0, 5).join('; ')}${items.length > 5 ? '…' : ''}.`, 'The customer and the pro both stopped using the booking (for example the pro arrived but never pressed "I\'ve finished"), or a problem report is waiting for a decision.', 'Admin → Bookings (or Disputes): contact both people, then complete, cancel and refund, or decide the problem.');
    return ok('held_long', 'Money', 'No money is held on a booking that has stopped moving', 'Every booking with money held moved in the last 30 days.');
  }));

  // Background tasks
  out.push(await safe('tasks', 'System', 'Background tasks are running', async () => {
    const up = now - STATE.started;
    if (up < 12 * MIN) return ok('tasks', 'System', 'Background tasks are running', 'The server started recently; checking after 12 minutes.');
    const expect = { payments: 12 * MIN, momo: 5 * MIN, payouts: 12 * MIN, tokens: 12 * MIN, workdone: 2.5 * HOUR };
    const names = { payments: 'unpaid bookings and orders', momo: 'MTN payment checks', payouts: 'payout checks', tokens: 'token purchases', workdone: 'jobs completing by themselves' };
    const late = Object.entries(expect).filter(([k, ms]) => up > ms && (!STATE.beats[k] || now - STATE.beats[k] > ms)).map(([k]) => names[k]);
    if (late.length) return bad('tasks', 'System', 'Background tasks are running', `These have not run when they should: ${late.join(', ')}.`, 'A background task is failing every time (a code error), or the server is restarting over and over.', 'Render → Logs: look for lines with [customer-payments], [momo], [payout-sending], [tokens] or [work-done]. Send them to the developer.');
    return ok('tasks', 'System', 'Background tasks are running', 'All ran on time.');
  }));
  // v211: server errors over the last day, with what went wrong (src/health-log.js), kept across deploys
  out.push(await safe('errors', 'System', 'No server errors', async () => {
    const HL = require('./health-log');
    const day = await HL.recent('server', 24, now);
    const hour = STATE.errors.filter(x => now - x.at < HOUR);
    const total = day.reduce((t, x) => t + x.n, 0);
    if (!total && !hour.length) return ok('errors', 'System', 'No server errors', 'None in the last 24 hours.');
    const ago = (t) => { const m = Math.round((now - t) / MIN); return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
    const top = day.slice(0, 4).map(x => `${x.method !== '-' ? x.method + ' ' : ''}${x.path}: "${x.msg}" (${x.n}×, last ${ago(x.last)})`).join('; ');
    const f = hour.length >= 10 ? bad : warn;
    return f('errors', 'System', 'No server errors', `${total || hour.length} server error${(total || hour.length) === 1 ? '' : 's'} in the last 24 hours${hour.length ? ` (${hour.length} in the last hour)` : ''}: ${top || hour.slice(-3).map(x => `${x.method} ${x.path}`).join('; ')}.`, 'A part of the app is failing for people: a code error, or something it depends on is down.', 'Press Copy report and send it to the developer. Render → Logs shows the full error at the times above.');
  }));
  // v211: what breaks on people's own phones and computers
  out.push(await safe('screen_errors', 'System', 'No errors on people\'s screens', async () => {
    const list = await require('./health-log').recent('client', 24, now);
    const total = list.reduce((t, x) => t + x.n, 0);
    if (!total) return ok('screen_errors', 'System', 'No errors on people\'s screens', 'None reported in the last 24 hours.');
    const top = list.slice(0, 4).map(x => `"${x.msg}" on ${x.page} (${x.device}, ${x.src || 'unknown file'}, ${x.n}×)`).join('; ');
    const f = total >= 20 || list.some(x => /could not be shown/.test(x.msg)) ? bad : warn;
    return f('screen_errors', 'System', 'No errors on people\'s screens', `${total} error${total === 1 ? '' : 's'} on people's screens in the last 24 hours: ${top}.`, 'A part of a screen broke for someone: a button or a section did nothing, or showed an error.', 'Press Copy report and send it to the developer: each line names the page, the file and the line.');
  }));
  // v211: slow answers
  out.push(await safe('slow', 'System', 'Pages answer quickly', async () => {
    const list = await require('./health-log').recent('slow', 24, now);
    const total = list.reduce((t, x) => t + x.n, 0);
    if (!total) return ok('slow', 'System', 'Pages answer quickly', 'No answer took over 3 seconds in the last 24 hours.');
    const top = list.slice(0, 4).map(x => `${x.method} ${x.path} (${x.n}×, up to ${Math.round(x.ms / 100) / 10} s)`).join('; ');
    return (total >= 50 ? bad : warn)('slow', 'System', 'Pages answer quickly', `${total} answer${total === 1 ? '' : 's'} took over 3 seconds in the last 24 hours: ${top}.`, 'The server is busy, the data has grown large, or an outside service (payments, maps) is slow.', 'If it lasts, send the report to the developer. A bigger Render plan, or moving the data to a database (DATABASE_URL), helps a growing app.');
  }));
  // v211: room left on the disk
  out.push(await safe('disk', 'System', 'There is room on the disk', async () => {
    const fs = require('fs'); const dir = process.env.DATA_DIR || require('path').join(__dirname, '..', 'data');
    if (typeof fs.statfsSync !== 'function') return ok('disk', 'System', 'There is room on the disk', 'Not measured on this server.');
    const st = fs.statfsSync(dir); const total = st.blocks * st.bsize, free = st.bavail * st.bsize;
    const pct = total ? Math.round(free / total * 100) : 100; const gb = (b) => Math.round(b / 1e8) / 10;
    const words = `${gb(free)} GB free of ${gb(total)} GB (${pct}%).`;
    if (pct < 10) return bad('disk', 'System', 'There is room on the disk', words, 'The disk is almost full: photos, videos and data can stop saving.', 'Render → trothen-api → Disks: make the disk bigger (it keeps everything).');
    if (pct < 20) return warn('disk', 'System', 'There is room on the disk', words, 'The disk is filling up.', 'Render → trothen-api → Disks: plan to make the disk bigger.');
    return ok('disk', 'System', 'There is room on the disk', words);
  }));
  // v211: the nightly backup
  out.push(await safe('backup', 'System', 'A backup was taken in the last 2 days', async () => {
    const list = require('./backup-scheduler').listBackups();
    if (!list.length) return bad('backup', 'System', 'A backup was taken in the last 2 days', 'No backup found.', 'The nightly copy hasn\'t run yet, or failed.', 'Admin → Go-Live → backups: run one now. If it fails, send Render → Logs to the developer.');
    const age = Math.floor((Date.parse(new Date(now).toISOString().slice(0, 10)) - Date.parse(list[0].day)) / (24 * HOUR));
    if (age > 2) return bad('backup', 'System', 'A backup was taken in the last 2 days', `The newest backup is from ${list[0].day} (${age} days ago).`, 'The nightly copy stopped.', 'Admin → Go-Live → backups: run one now, and send Render → Logs to the developer.');
    return ok('backup', 'System', 'A backup was taken in the last 2 days', `Newest: ${list[0].day} (${list[0].files} files). ${list.length} kept. Keep a copy outside Render too.`);
  }));
  // v220: only paid ads are shown. An ad switched on with no payment recorded
  // is hidden from visitors until someone records the payment.
  out.push(await safe('ads_paid', 'Advertising', 'Every ad switched on is paid for', async () => {
    const L = 'Every ad switched on is paid for';
    const ads = require('./ads');
    const now = new Date();
    const on = (await db.all('advertisingInquiries')).filter(a => a.isLive === true && (!a.liveUntil || new Date(a.liveUntil) > now));
    const unpaid = on.filter(a => !ads.isPaid(a));
    const waiting = (await db.all('advertisingInquiries')).filter(a => !a.isLive && a.status === 'new' && a.providerId && !ads.isPaid(a));
    if (unpaid.length) return bad('ads_paid', 'Advertising', L, `${unpaid.length} ad${unpaid.length === 1 ? ' is' : 's are'} switched on but not paid, so hidden from visitors: ${unpaid.slice(0, 5).map(a => `"${a.displayHeadline || a.companyName}"`).join(', ')}.`, 'They went live before v220, when payment was not recorded, or the payment record was removed.', 'Admin → Advertising: if the money arrived, use Record payment; if not, take the ad down or ask the business to pay. Trothen\'s own ads: a super admin can mark them "Trothen\'s own ad (no charge)".');
    if (waiting.length) return warn('ads_paid', 'Advertising', L, `All ads that are on are paid. ${waiting.length} pro ad${waiting.length === 1 ? ' is' : 's are'} waiting for payment.`, 'The pro sent the ad without paying with tokens.', 'Admin → Advertising: contact the pro for payment, then Record payment and approve.');
    return ok('ads_paid', 'Advertising', L, on.length ? `All ${on.length} paid (or Trothen's own).` : 'No ad is switched on.');
  }));

  // v220: which countries Trothen is live in, and that it is the chosen list
  out.push(await safe('live_countries', 'Before launch', 'Trothen is live only where it operates', async () => {
    const L = 'Trothen is live only where it operates';
    const live = (await db.all('countries')).filter(c => c.status === 'live').map(c => c.name).sort();
    const chosen = ((await getSetting('launchCountries')) || []).slice().sort();
    if (!live.length) return bad('live_countries', 'Before launch', L, 'No country is live, so nobody can sign up.', 'Every country was switched off.', 'Admin → Categories & Countries: switch on Liberia.');
    if (chosen.length && JSON.stringify(chosen) !== JSON.stringify(live)) return warn('live_countries', 'Before launch', L, `Live now: ${live.join(', ')}. The saved list says: ${chosen.join(', ')}.`, 'The list was changed outside the admin screens.', 'Admin → Categories & Countries: switch each country on or off once, so the saved list matches.');
    return ok('live_countries', 'Before launch', L, `Live in ${live.join(', ')}. Every other country is planned (accounts there are kept).`);
  }));

  // v220: only pros who paid are promoted in the Featured slides
  out.push(await safe('featured_paid', 'Advertising', 'Only pros who paid are promoted', async () => {
    const L = 'Only pros who paid are promoted';
    const pb = require('./plan-billing');
    const state = await pb.getState();
    const paidUp = await pb.paidUpProviderIds();
    const tier = (await db.filter('users', u => u.role === 'provider' && ['pro', 'superpro'].includes(u.plan) && u.active !== false)).length;
    if (!state.active) return ok('featured_paid', 'Advertising', L, `Plan fees are not charged yet, so no pro is promoted as paying${tier ? ` (${tier} pro${tier === 1 ? ' is' : 's are'} on the Pro tier, earned by their work, and are not promoted)` : ''}. The Featured slides show paid ads only.`);
    return ok('featured_paid', 'Advertising', L, `${paidUp.size} pro${paidUp.size === 1 ? '' : 's'} with a paid-up Pro or Super Pro plan can appear in the Featured slides.`);
  }));

  // v212: every picture and video of a live ad is on the disk, and none are reported
  out.push(await safe('ad_media', 'System', 'Ad pictures and videos are in place', async () => {
    const L = 'Ad pictures and videos are in place';
    const ads = require('./ads');
    const running = (await db.all('advertisingInquiries')).filter(a => ads.isRunning(a));
    const live = running.filter(a => ads.hasMedia(a));
    // v214: a live ad's logo file must be there too
    const lostLogo = running.filter(a => a.logo && a.logo.file && !require('fs').existsSync(require('path').join(require('./ad-media').AD_DIR, a.logo.file)));
    if (lostLogo.length) return bad('ad_media', 'System', L, `${lostLogo.length} live ad${lostLogo.length === 1 ? ' has' : 's have'} a missing logo file: ${lostLogo.slice(0, 5).map(a => `"${a.displayHeadline || a.companyName}"`).join(', ')}.`, 'The file was removed from the disk, or UPLOADS_DIR changed.', 'Admin → Advertising → the ad → Details → Edit the ad → Logo → Upload it again.');
    if (!live.length) return ok('ad_media', 'System', L, 'No live ad has a picture or video.');
    const dir = require('./ad-media').AD_DIR;
    const missing = live.filter(a => !require('fs').existsSync(require('path').join(dir, a.media.file)));
    if (missing.length) return bad('ad_media', 'System', L, `${missing.length} live ad${missing.length === 1 ? ' has' : 's have'} a missing file: ${missing.slice(0, 5).map(a => `"${a.displayHeadline || a.companyName}"`).join(', ')}.`, 'The file was removed from the disk, or UPLOADS_DIR changed (on Render it must be on the persistent disk).', 'Admin → Advertising → the ad → Details → Picture or video → Replace. Check UPLOADS_DIR in Render → Environment.');
    const reported = live.filter(a => (a.reportCount || 0) > 0);
    if (reported.length) return warn('ad_media', 'System', L, `${live.length} live with a picture or video. Reported by visitors: ${reported.slice(0, 5).map(a => `"${a.displayHeadline || a.companyName}" (${a.reportCount}×)`).join(', ')}.`, 'Visitors used "Report this ad".', 'Admin → Advertising → the ad → Details: read the reports, then keep it, change it or take it down.');
    return ok('ad_media', 'System', L, `${live.length} live with a picture or video, all files in place, none reported.`);
  }));
  // v211: records that point to people or bookings that don't exist
  out.push(await safe('integrity', 'System', 'Records point to people and bookings that exist', async () => {
    const [users, contracts, payouts, escrows] = await Promise.all([db.all('users'), db.all('contracts'), db.all('payouts').catch(() => []), db.all('escrowTransactions').catch(() => [])]);
    const ids = new Set(users.map(u => u.id)), cids = new Set(contracts.map(c => c.id));
    const issues = [];
    const noPerson = contracts.filter(c => (c.customerId && !ids.has(c.customerId)) || (c.providerId && !ids.has(c.providerId)));
    if (noPerson.length) issues.push(`${noPerson.length} booking${noPerson.length === 1 ? '' : 's'} name a customer or pro who no longer exists`);
    const payNo = payouts.filter(p => p.providerId && !ids.has(p.providerId) && !['paid', 'cancelled'].includes(p.status));
    if (payNo.length) issues.push(`${payNo.length} unpaid payout${payNo.length === 1 ? '' : 's'} to a pro who no longer exists`);
    const escNo = escrows.filter(e => e.contractId && !cids.has(e.contractId) && e.status === 'held');
    if (escNo.length) issues.push(`${escNo.length} held payment${escNo.length === 1 ? '' : 's'} for a booking that no longer exists`);
    const seen = new Map(); let dup = 0;
    for (const u of users) { const k = String(u.email || '').trim().toLowerCase(); if (!k) continue; if (seen.has(k)) dup++; else seen.set(k, 1); }
    if (dup) issues.push(`${dup} account${dup === 1 ? '' : 's'} share an email with another account`);
    if (!issues.length) return ok('integrity', 'System', 'Records point to people and bookings that exist', `${users.length} accounts, ${contracts.length} bookings, ${payouts.length} payouts checked.`);
    const money = payNo.length || escNo.length;
    return (money ? bad : warn)('integrity', 'System', 'Records point to people and bookings that exist', issues.join('; ') + '.', 'Records were removed by hand, or an older version left them behind.', money ? 'Money is involved: send Copy report to the developer before paying or refunding these.' : 'Send Copy report to the developer; nothing is lost, but these should be tidied.');
  }));
  // v211: many accounts locked by wrong passwords at once means someone is trying passwords
  out.push(await safe('signin_attack', 'Sign-in and email', 'No one is trying passwords on many accounts', async () => {
    const locks = await db.filter('loginLockouts', l => l.lockedUntil && Date.parse(l.lockedUntil) > now - HOUR).catch(() => []);
    if (locks.length >= 20) return bad('signin_attack', 'Sign-in and email', 'No one is trying passwords on many accounts', `${locks.length} accounts were locked by wrong passwords in the last hour.`, 'Someone is trying passwords on many accounts (the locks are holding them off).', 'Nothing to change if the number falls. If it stays high, tell the developer: the addresses can be blocked.');
    if (locks.length >= 5) return warn('signin_attack', 'Sign-in and email', 'No one is trying passwords on many accounts', `${locks.length} accounts were locked by wrong passwords in the last hour.`, 'Several people forgot their password, or someone is trying passwords.', 'Watch it. The locks protect the accounts.');
    return ok('signin_attack', 'Sign-in and email', 'No one is trying passwords on many accounts', locks.length ? `${locks.length} locked in the last hour (people mistyping).` : 'None locked in the last hour.');
  }));

  // Calls
  out.push(await safe('calls', 'Calls', 'Calls connect', async () => {
    const day = await db.filter('calls', c => c.createdAt && now - Date.parse(c.createdAt) < 24 * HOUR);
    const answered = day.filter(c => c.answeredAt || c.connectedAt);
    const failed = answered.filter(c => /fail|ice|network/i.test(String(c.endReason || '')) && !c.connectedAt);
    const relay = !!(process.env.TURN_API_URL || process.env.TURN_URLS);
    if (answered.length >= 5 && failed.length / answered.length > 0.3) return bad('calls', 'Calls', 'Calls connect', `${failed.length} of ${answered.length} answered calls in the last day failed to connect.`, relay ? 'The relay (TURN) service is out of data or its link is wrong.' : 'No relay (TURN) is set, and calls fail on many mobile networks.', relay ? 'Check the TURN account (Metered) is active and TURN_API_URL is right.' : 'Render: set TURN_API_URL (Metered Open Relay, free).');
    if (!relay) return warn('calls', 'Calls', 'Calls connect', 'No relay (TURN) is set.', 'Calls fail on some mobile networks and VPNs without one.', 'Render: set TURN_API_URL.');
    return ok('calls', 'Calls', 'Calls connect', day.length ? `${day.length} calls in the last day.` : 'Relay set.');
  }));

  // Rides and maps
  out.push(await safe('rides', 'Rides', 'Ride countries are ready', async () => {
    const on = (await getSetting('rideEnabledCountries')) || [];
    if (!on.length) return ok('rides', 'Rides', 'Ride countries are ready', 'Rides are switched off everywhere.');
    const problems = [];
    for (const c of on) {
      const fares = await require('./ride-fares').tableFor(c).catch(() => null);
      if (!fares) problems.push(`${c}: no fare table`);
      const places = await db.filter('places', p => p.country === c && p.status === 'live');
      if (!places.length) problems.push(`${c}: no pinned places, so riders can't search by name`);
    }
    if (problems.length) return warn('rides', 'Rides', 'Ride countries are ready', problems.join('; ') + '.', 'Rides were switched on before the country was fully set up.', 'Admin → Rides → Fares, and Admin → Rides → Places (pin the starter places).');
    return ok('rides', 'Rides', 'Ride countries are ready', on.join(', '));
  }));
  // v226: Delivery (parcels and shopping runs)
  out.push(await safe('send', 'Delivery', 'Delivery countries have couriers', async () => {
    const on = (await getSetting('sendEnabledCountries')) || [];
    if (!on.length) return ok('send', 'Delivery', 'Delivery countries have couriers', 'Delivery is switched off everywhere.');
    const so = require('./store-orders');
    const couriers = await db.filter('users', u => so.isDriver(u));
    const none = on.filter(c => !couriers.some(u => String(u.country || '').toLowerCase() === String(c).toLowerCase()));
    if (none.length) return warn('send', 'Delivery', 'Delivery countries have couriers', `No approved courier yet in ${none.join(', ')}.`, 'Senders there are told no courier can take their delivery.', 'Approve ride drivers (they carry deliveries unless they switch it off), or pros with the "Pick & Drop" skill.');
    return ok('send', 'Delivery', 'Delivery countries have couriers', on.map(c => `${c}: ${couriers.filter(u => String(u.country || '').toLowerCase() === String(c).toLowerCase()).length}`).join(', '));
  }));
  out.push(await safe('send_nocode', 'Delivery', 'Deliveries handed over without the code are checked', async () => {
    const DAY = 24 * 60 * 60 * 1000;
    const late = await db.filter('contracts', c => c.delivery && c.delivery.send && c.status === 'active' && c.handover && (c.handover.dropoff || []).length && !c.handover.dropoff[0].codeVerified && Date.now() - new Date(c.handover.dropoff[0].at).getTime() > DAY);
    if (late.length) return warn('send_nocode', 'Delivery', 'Deliveries handed over without the code are checked', `${late.length} deliver${late.length === 1 ? 'y was' : 'ies were'} dropped off without the receiver's code more than a day ago and the sender hasn't confirmed.`, 'The courier is not paid until someone checks it arrived.', 'Admin → Delivery: call the sender, then close it from Admin → Disputes if needed.');
    return ok('send_nocode', 'Delivery', 'Deliveries handed over without the code are checked', 'None waiting.');
  }));
  out.push(await safe('maps', 'Rides', 'Maps are on a provider that allows a business app', async () => {
    if ((process.env.MAPBOX_TOKEN || '').trim() || process.env.MAP_TILE_URL) return ok('maps', 'Rides', 'Maps are on a provider that allows a business app', 'Yes.');
    return warn('maps', 'Rides', 'Maps are on a provider that allows a business app', 'Maps use OpenStreetMap\'s free servers.', 'Their rules don\'t allow a busy app to rely on them; maps may load slowly or be blocked as Trothen grows.', 'Render: add MAPBOX_TOKEN (free tier, business use allowed).');
  }));
  // v201: without a routing service, maps draw a straight line to the pick-up and trip times are estimates
  out.push(await safe('routes', 'Rides', 'Maps show the road route', async () => {
    if ((process.env.ROUTING_URL || '').trim() || (process.env.MAPBOX_TOKEN || '').trim() || (process.env.GOOGLE_MAPS_API_KEY || '').trim()) return ok('routes', 'Rides', 'Maps show the road route', 'Yes.');
    return warn('routes', 'Rides', 'Maps show the road route', 'No routing service is set, so maps draw a straight line to the pick-up and trip times are estimates.', 'Drivers and riders see a straight line instead of the road; fares use the straight distance × 1.3.', 'Render: add MAPBOX_TOKEN (the free tier covers a young app), or GOOGLE_MAPS_API_KEY, or ROUTING_URL (your own OSRM server).');
  }));
  out.push(await safe('rate', 'Money', 'The exchange rate is up to date', async () => {
    const rows = await db.all('exchangeRates');
    const lrd = rows.find(r => r.currencyCode === 'LRD');
    if (!lrd) return ok('rate', 'Money', 'The exchange rate is up to date', 'No L$ rate in use.');
    const at = Date.parse(lrd.updatedAt || lrd.fetchedAt || lrd.createdAt || 0);
    if (at && now - at > 7 * 24 * HOUR) return warn('rate', 'Money', 'The exchange rate is up to date', `The L$ rate was last changed ${ago(now - at)} ago.`, 'It is set by hand, and prices in L$ follow it.', 'Admin → Settings → Exchange rates: set today\'s rate.');
    return ok('rate', 'Money', 'The exchange rate is up to date', 'Recent.');
  }));

  // ── v219: Before launch ────────────────────────────────────────────────
  // The things that must be done before real customers and real money, which
  // code cannot do: settings, keys, legal and business steps. They come from
  // the Go-live checklist (Admin → Go live) plus checks it did not have. They
  // are listed here so one page shows everything critical; they do not send
  // alerts (they are to-dos, not breakdowns).
  const L = 'Before launch';
  try {
    const gl = require('./go-live');
    const rep = await gl.readinessReport(null);
    const items = (rep && rep.items) || [];
    for (const it of items) {
      // skip the one about the person looking, the optional ones, and those System Check already checks itself (email, backups)
      if (['signed_in_real', 'email', 'backups'].includes(it.key) || it.severity === 'optional') continue;
      const key = 'launch_' + it.key;
      if (it.ok) out.push(ok(key, L, it.label, String(it.detail || 'Done.')));
      else out.push((it.severity === 'required' || it.severity === 'business' ? bad : warn)(key, L, it.label, String(it.detail || 'Not done yet.'), 'A setup or business step that has not been done yet.', 'Admin → Go live shows this step and how to do it.'));
    }
  } catch (e) { out.push(warn('launch_golive', L, 'The Go-live checklist can be read', 'Could not read the Go-live checklist just now.', String(e.message || e), 'Open Admin → Go live.')); }

  out.push(await safe('launch_sanctions', L, 'No country under sanctions is marked live', async () => {
    // v220: the shared list (src/sanctions.js); a "wide" country with a lawyer's advice recorded is allowed
    const S = require('./sanctions');
    const liveRows = (await db.all('countries')).filter(c => c.status === 'live');
    const full = liveRows.filter(c => S.sanctionOf(c.name) && S.sanctionOf(c.name).level === 'full').map(c => c.name);
    const some = liveRows.filter(c => S.sanctionOf(c.name) && S.sanctionOf(c.name).level === 'wide' && !(c.sanctionOverride && c.sanctionOverride.reason)).map(c => c.name);
    const lbl = 'No country under sanctions is marked live';
    if (full.length) return bad('launch_sanctions', L, lbl, `Marked live: ${full.join(', ')}. These countries are under full US sanctions, and UN or EU measures also apply. Offering payments or services to people there can break the law for the company, its bank, Stripe and Mobile Money partners.${some.length ? ` Also live, and under wide sanctions: ${some.join(', ')}.` : ''}`, 'Every country was marked live, not only the ones Trothen serves.', 'Admin → Go live → Step 3 (or Categories & Countries): keep only the countries you serve, then ask a lawyer before adding any country under sanctions. Partners such as Orange Money ask about this in their compliance questions.');
    if (some.length) return warn('launch_sanctions', L, lbl, `Marked live, and under wide sanctions: ${some.join(', ')}.`, 'Every country was marked live, not only the ones Trothen serves.', 'Keep only the countries you serve, and ask a lawyer before serving these.');
    return ok('launch_sanctions', L, lbl, 'None.');
  }));

  out.push(await safe('launch_support_phone', L, 'The support phone number is real', async () => {
    const sc = (await getSetting('supportContact')) || {};
    const fake = !sc.whatsapp || /^1?5551234567$/.test(String(sc.whatsapp).replace(/\D/g, '')) || /555\)?\s*123/.test(String(sc.phoneDisplay || ''));
    if (fake) return bad('launch_support_phone', L, 'The support phone number is real', 'Support still has the made-up starting number, +1 (555) 123-4567. Until it is set, the help chat sends people to the contact form instead of showing it.', 'The real number was never entered.', 'Admin → Settings → Support Chat Contact Info: enter Trothen\'s real WhatsApp and phone number (for example your Liberian Orange or MTN line).');
    return ok('launch_support_phone', L, 'The support phone number is real', String(sc.phoneDisplay || sc.whatsapp));
  }));

  out.push(await safe('launch_company', L, 'The company name and address match the business registration', async () => {
    const f = (await getSetting('footerInfo')) || {};
    const lbl = 'The company name and address match the business registration';
    const name = String(f.companyName || '').trim(), where = String(f.location || '').trim();
    if (!name || !where || (name === 'Trothen Tech Group' && where === 'Atlanta, GA')) return warn('launch_company', L, lbl, `Every page's footer says "${name || '(no name)'}, ${where || '(no address)'}", the values the app started with.`, 'The legal name and registered address have not been confirmed.', 'Admin → Settings → Site Footer: enter the exact registered name and address, as on the business registration and tax (TIN) papers, so the website, receipts, Terms and partner forms all match.');
    return ok('launch_company', L, lbl, `${name}, ${where}`);
  }));

  return out;
}

// ── alerts ─────────────────────────────────────────────────────────────
async function alertPeople(r, fixed) {
  const admins = await db.filter('users', u => u.role === 'admin' && u.active !== false && (u.isSuperAdmin || (r.area === 'Money' && u.adminDepartment === 'financial')));
  const text = fixed ? `✅ Fixed: ${r.label}. ${r.words}` : `System Check: ${r.label}. ${r.words} Likely cause: ${r.cause} What to do: ${r.fix}`;
  for (const a of admins) await notify(a.id, fixed ? '✅' : '🚨', text.slice(0, 600), null, { section: 'systemcheck' });
}
async function run() {
  const results = await runChecks();
  STATE.results = results; STATE.lastRun = new Date().toISOString();
  const now = Date.now();
  let memo = {};
  try { memo = (await getSetting('systemCheckAlerts')) || {}; } catch (e) { memo = {}; }
  const next = { ...memo };
  for (const r of results) {
    const m = memo[r.key];
    if (r.area === 'Before launch') continue; // v219: to-dos, not breakdowns: no alerts
    if (r.status === 'problem') {
      if (!m || m.words !== r.words && now - Date.parse(m.at) > HOUR || now - Date.parse(m.at) > 6 * HOUR) { await alertPeople(r, false); next[r.key] = { at: new Date().toISOString(), words: r.words }; }
    } else if (m) { await alertPeople(r, true); delete next[r.key]; }
  }
  try { await require('./platform-settings').setSetting('systemCheckAlerts', next); } catch (e) { /* the next run tries again */ }
  return report();
}
// v220: where in Admin each item is fixed (the "Open" button). Items fixed on
// the server (Render) or by the developer have none.
const GO = {
  ad_media: 'advertising', ads_paid: 'advertising', calls: 'callhealth', backup: 'golive',
  email: 'golive', email_dns: 'golive', outbox: 'golive', sms: 'golive', signin_attack: 'accesslogs',
  held_long: 'payments', money_match: 'payments', pay_setup: 'payments', pay_wait: 'payments', payouts: 'payments', refunds: 'payments',
  momo: 'tokens', rate: 'pricing', maps: 'rides', rides: 'rides', routes: 'rides', send: 'send', send_nocode: 'send',
  launch_sanctions: 'categories', live_countries: 'categories', featured_paid: 'pricing', launch_support_phone: 'settings', launch_company: 'settings',
};
const goFor = (key) => GO[key] || (String(key).startsWith('launch_') ? 'golive' : null);
function report() {
  const results = (STATE.results || []).map(r => ({ ...r, go: r.go || goFor(r.key) }));
  const launch = results.filter(r => r.area === 'Before launch');
  return {
    lastRun: STATE.lastRun,
    problems: results.filter(r => r.status === 'problem').length,
    warnings: results.filter(r => r.status === 'warn').length,
    launch: { done: launch.filter(r => r.status === 'ok').length, total: launch.length, critical: launch.filter(r => r.status === 'problem').length },
    results,
  };
}
function reportText() {
  const r = report();
  return [`Trothen System Check, ${r.lastRun || 'not run yet'}: ${r.problems} problem(s), ${r.warnings} to watch.`, ...r.results.filter(x => x.status !== 'ok').map(x => `- [${x.status === 'problem' ? 'PROBLEM' : 'watch'}] ${x.label}: ${x.words} Cause: ${x.cause} Fix: ${x.fix}`), ...r.results.filter(x => x.status === 'ok').map(x => `- [ok] ${x.label}: ${x.words}`)].join('\n');
}

// ── safety gates: a switch is only turned on when it is ready ──────────
// Returns [] when it may go ahead, or the reasons it may not.
async function gate(step, args = {}) {
  const reasons = [];
  if (step === 'realPaymentsOnly') {
    const cp = require('./customer-payments');
    const live = (await db.all('countries')).filter(c => c.status === 'live').map(c => c.name);
    const tokens = require('./tokens'); const all = await tokens.settings();
    const cardOn = require('./stripe-pay').isOn();
    const withAccounts = Object.entries(all.countryRules || {}).filter(([, r]) => r && Array.isArray(r.momoAccounts) && r.momoAccounts.some(a => a && a.number)).map(([c]) => c);
    if (!cardOn && !withAccounts.length) reasons.push('No way for customers to pay is set up: add Trothen\'s Mobile Money number for a country (Admin → Tokens → Countries), or the Stripe keys on Render. With "Real payments only" on and nothing set up, every protected booking and Market purchase would be refused.');
    const d = require('./delivery'); if (!d.isEmailConfigured()) reasons.push('Email is not connected: customers would not get payment receipts and sign-in codes by email. Add the SMTP settings first.');
    const missing = cardOn ? [] : live.filter(c => !withAccounts.includes(c));
    if (!reasons.length && missing.length) reasons.push(`Customers in ${missing.join(', ')} would have no way to pay. Add Trothen's Mobile Money number for ${missing.length === 1 ? 'that country' : 'those countries'}, or mark ${missing.length === 1 ? 'it' : 'them'} not live.`);
    void cp;
  }
  if (step === 'rideCountry') {
    const fares = await require('./ride-fares').tableFor(args.country).catch(() => null);
    if (!fares) reasons.push(`There is no fare table for ${args.country}. Set the fares first (Admin → Rides → Fares), or riders would be quoted by each driver's own rates only.`);
  }
  return reasons;
}

module.exports = { install, beat, errorCounter, runChecks, run, report, reportText, gate, STATE };
