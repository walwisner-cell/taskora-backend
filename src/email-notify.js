// v158: important updates also arrive by email.
//
// Before, a booking update reached a person only inside Trothen (and as a
// push message if they had switched those on, which an iPhone allows only
// for an installed app). A customer who booked and closed the page never
// heard that the pro confirmed, that a payment code was waiting, or that the
// booking was cancelled and refunded. A pro never heard of a new booking
// unless they happened to open the app. Marketplaces send these by email as
// standard.
//
// What is emailed: booking updates (requests, confirmations, payments,
// cancellations, refunds, reminders), payout alerts, and account-critical
// notices (suspension, verification, disputes), and (v160) new job matches
// for pros. Never chat messages or promotions.
//
// So it never becomes noise:
//   - (v204: sent in real time, even while the person has Trothen open)
//   - at most 20 emails an hour per person, and never the same text twice
//     within 10 minutes;
//   - "Email me updates" in Settings → Notifications turns them all off;
//   - only when an email service is set up (SMTP or SendGrid on Render).

const db = require('./db');

// v160: and new job matches for pros: a lead missed for hours is a job lost (Thumbtack and Bark email every lead)
const EMAIL_CATEGORIES = new Set(['bookingUpdates', 'payoutAlerts', 'newMatches']);
const SEEN_WINDOW_MS = 3 * 60 * 1000;
const PER_HOUR = 20; // v204: raised from 8, now that emails go in real time
const SAME_TEXT_MS = 10 * 60 * 1000;

const seenAt = new Map(); // userId -> last time the app was open (ms)
const sentLog = new Map(); // userId -> [{ at, text }]

function markSeen(userId) {
  if (userId) seenAt.set(userId, Date.now());
}

function appUrl() {
  return require('./site-url').siteUrl();
}

function subjectFrom(text) {
  const plain = String(text || '').replace(/\s+/g, ' ').trim();
  const first = (plain.match(/^.*?[.!?](\s|$)/) || [plain])[0].trim();
  const s = first.length > 78 ? first.slice(0, 75).replace(/\s+\S*$/, '') + '…' : first;
  return `Trothen: ${s}`;
}

// v204: a message that fails to send (the email or SMS service busy for a moment) is tried again after
// 20 seconds and after 2 minutes. Each try is in the background.
// v205: and it is no longer lost if the server restarts in between, or the service is down for longer:
// on the first failure the message is written to an outbox (the "messageOutbox" list), which a sweep
// keeps trying every 5 minutes: emails for up to a day, texts for 30 minutes (a text saying "your
// driver is here" is no use hours later). A wrong address or number is not tried again.
const OUTBOX_MAX_AGE = { email: 24 * 3600e3, sms: 30 * 60e3 };
async function withRetry(send, what, job) {
  const waits = [0, 20000, 120000];
  let last = null, box = null;
  for (const w of waits) {
    if (w) await new Promise(r => { const t = setTimeout(r, w); if (t.unref) t.unref(); });
    if (box && !(await db.find('messageOutbox', m => m.id === box.id).catch(() => null))) return { sent: true, via: 'outbox' }; // the outbox already sent it
    try { last = await send(); } catch (e) { last = { sent: false, error: e.message }; }
    if (last && last.sent) { if (box) { try { await db.remove('messageOutbox', box.id); } catch (e) { /* gone */ } } return last; }
    if (last && (last.badAddress || last.error === 'not_configured')) break;
    if (!box && job && job.to) {
      try { box = await db.insert('messageOutbox', { id: 'mob_' + require('crypto').randomBytes(8).toString('hex'), kind: what, to: job.to, subject: job.subject || null, body: job.body, tries: 1, nextAt: new Date(Date.now() + 5 * 60e3).toISOString(), createdAt: new Date().toISOString() }); } catch (e) { box = null; }
    }
  }
  console.error(`[${what}] not sent yet:`, last && last.error, box ? '(kept in the outbox)' : '');
  if (box && last && (last.badAddress || last.error === 'not_configured')) { try { await db.remove('messageOutbox', box.id); } catch (e) { /* gone */ } }
  return last;
}
async function sweepOutbox(now = Date.now()) {
  let list = [];
  try { list = await db.filter('messageOutbox', m => Date.parse(m.nextAt || 0) <= now); } catch (e) { return { sent: 0 }; }
  const { sendEmail, sendSms } = require('./delivery');
  let sent = 0, dropped = 0;
  for (const m of list) {
    try {
      if (now - Date.parse(m.createdAt) > (OUTBOX_MAX_AGE[m.kind] || OUTBOX_MAX_AGE.email)) { await db.remove('messageOutbox', m.id); dropped++; console.error(`[outbox] ${m.kind} to ${String(m.to).slice(0, 4)}… dropped: too old`); continue; }
      let r; try { r = m.kind === 'sms' ? await sendSms(m.to, m.body) : await sendEmail(m.to, m.subject, m.body); } catch (e) { r = { sent: false, error: e.message }; }
      if (r && r.sent) { await db.remove('messageOutbox', m.id); sent++; continue; }
      if (r && (r.badAddress || r.error === 'not_configured')) { await db.remove('messageOutbox', m.id); dropped++; continue; }
      const tries = (m.tries || 1) + 1;
      await db.update('messageOutbox', m.id, { tries, lastError: String((r && r.error) || '').slice(0, 200), nextAt: new Date(now + Math.min(5 * 60e3 * 2 ** (tries - 2), 2 * 3600e3)).toISOString() });
    } catch (e) { /* next sweep */ }
  }
  return { sent, dropped };
}
// Decides, and sends in the background. Never throws, never delays the action.
async function maybeEmail(userId, text, category, linkTo) {
  try {
    const { isEmailConfigured, sendEmail } = require('./delivery');
    if (!isEmailConfigured()) return { sent: false, why: 'not_configured' };
    if (category && !EMAIL_CATEGORIES.has(category)) return { sent: false, why: 'category' };
    const user = await db.find('users', u => u.id === userId);
    if (!user || !user.email || user.active === false || user.closedAt) return { sent: false, why: 'no_user' };
    if (user.notifPrefs && user.notifPrefs.emailUpdates === false) return { sent: false, why: 'opted_out' };
    const now = Date.now();
    // v204: Walter: "make sure all emails and text messages are sent in real time". Emails no longer
    // wait for the person to leave the app: each one goes the moment it happens (a booking, a payment,
    // a payout), as banks and ride apps do, so the inbox is a full record too.
    const log = (sentLog.get(userId) || []).filter(x => now - x.at < 3600e3);
    if (log.length >= PER_HOUR) return { sent: false, why: 'cap' };
    if (log.some(x => x.text === text && now - x.at < SAME_TEXT_MS)) return { sent: false, why: 'same' };
    log.push({ at: now, text }); sentLog.set(userId, log);
    const first = String(user.name || '').trim().split(/\s+/)[0] || 'there';
    const section = linkTo && linkTo.section ? `/?section=${encodeURIComponent(linkTo.section)}` : '/';
    const body = [
      `Hello ${first},`,
      '',
      String(text).trim(),
      '',
      `Open Trothen: ${appUrl()}${section}`,
      '',
      'You get this email because "Email me updates" is on. To stop these emails, open Trothen, go to Settings, then Notifications, and switch it off. Sign-in codes and password emails still come.',
      'Trothen will never ask for your password, PIN or a payment to a personal number by email.',
      '',
      'Trothen',
    ].join('\n');
    const r = await withRetry(() => sendEmail(user.email, subjectFrom(text), body), 'email', { to: user.email, subject: subjectFrom(text), body });
    return { sent: !!(r && r.sent), why: r && r.sent ? null : (r && r.error) || 'failed' };
  } catch (e) {
    console.error('[email-notify]', e.message);
    return { sent: false, why: 'error' };
  }
}

module.exports = { withRetry, sweepOutbox, OUTBOX_MAX_AGE, maybeEmail, markSeen, subjectFrom, _sentLog: sentLog, _seenAt: seenAt };
