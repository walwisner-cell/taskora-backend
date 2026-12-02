// v113: the Driver Pass. A driver pays a flat price for a day, a week or a
// month. While a pass is active:
//   - rides carry no commission (the driver keeps the whole fare), and
//   - the driver may take cash rides (Trothen has nothing to collect per ride).
// Without a pass, digital rides pay the normal ride commission at payout.
//
// How the pass is paid for:
//   - If Liberian mobile money (MTN MoMo) is configured on the server and the
//     driver has a mobile-money number on file, a real collection request is
//     made. MoMo is asynchronous: "accepted" is not "paid", exactly as for
//     ride payments, so the record says paymentStatus "requested".
//   - Otherwise it is recorded as "simulated", like every other payment in the
//     app until real payments are switched on.
// Passes stack: buying another while one is running starts it when the first ends.
// v200: Walter: "can drivers say start". A pass bought while the driver is not working waits as
// "ready" (startsAt null) and starts on whichever comes first: the driver taps "Start my pass now",
// or sets themselves Available. A driver who is Available when buying starts at once. An unstarted
// pass can be started for READY_DAYS after purchase; after that it lapses (as gift cards and transit
// passes do), and the driver is told 7 days before.
const db = require('./db');
const { nanoid } = require('nanoid');
const { getSetting } = require('./platform-settings');
const { notify } = require('./notify');

const DAY = 24 * 60 * 60 * 1000;
const READY_DAYS = 90;
const money = (n) => Math.round(Number(n) * 100) / 100;
const inFlight = new Set();

function cleanPlan(p) {
  return p && typeof p.id === 'string' && /^[a-z0-9_-]{2,20}$/.test(p.id) && typeof p.label === 'string' && p.label.trim().length >= 2 && p.label.length <= 30
    && Number.isInteger(p.days) && p.days >= 1 && p.days <= 366 && typeof p.priceUsd === 'number' && p.priceUsd >= 0.5 && p.priceUsd <= 1000;
}
async function plans() {
  const list = await getSetting('ridePassPlans');
  return Array.isArray(list) ? list.filter(cleanPlan).map(p => ({ id: p.id, label: p.label.trim(), days: p.days, priceUsd: money(p.priceUsd) })) : [];
}
const started = (p) => !!(p && p.startsAt && p.endsAt);
const isActive = (p, at) => started(p) && new Date(p.startsAt).getTime() <= at && at < new Date(p.endsAt).getTime();
const UNPAID = ['requested', 'failed']; // v204: a mobile-money payment not (yet) approved on the phone
const isReady = (p, at = Date.now()) => p && !started(p) && !p.lapsedAt && !UNPAID.includes(p.paymentStatus) && new Date(p.readyUntil || 0).getTime() > at;
const lastEndOf = (all) => { const ends = all.filter(started).map(p => new Date(p.endsAt).getTime()); return ends.length ? Math.max(...ends) : 0; };
async function passesOf(userId) { return (await db.filter('ridePasses', p => p.userId === userId)).sort((a, b) => String(a.startsAt || '9999').localeCompare(String(b.startsAt || '9999')) || String(a.createdAt).localeCompare(String(b.createdAt))); }
async function activePass(userId, at = Date.now()) { return (await passesOf(userId)).find(p => isActive(p, at)) || null; }

async function summary(userId) {
  const all = await passesOf(userId), now = Date.now();
  const active = all.find(p => isActive(p, now)) || null;
  const lastEnd = lastEndOf(all) || null;
  const queued = all.filter(p => started(p) && new Date(p.startsAt).getTime() > now);
  const ready = all.filter(p => isReady(p, now));
  return {
    active: active ? { label: active.label, endsAt: active.endsAt, hoursLeft: Math.max(0, Math.round((new Date(active.endsAt).getTime() - now) / 3600000)) } : null,
    coveredUntil: lastEnd && lastEnd > now ? new Date(lastEnd).toISOString() : null,
    queued: queued.map(p => ({ label: p.label, startsAt: p.startsAt, endsAt: p.endsAt })),
    ready: ready.map(p => ({ id: p.id, label: p.label, days: p.days, readyUntil: p.readyUntil })), // v200
    awaitingApproval: all.filter(p => p.paymentStatus === 'requested').map(p => ({ label: p.label, priceUsd: p.priceUsd })), // v204
    history: all.slice(-5).reverse().map(p => ({ label: p.label, priceUsd: p.priceUsd, startsAt: p.startsAt, endsAt: p.endsAt, paymentStatus: p.paymentStatus })),
  };
}

async function buy(driver, planId, expectedPrice, opts = {}) {
  if ((await getSetting('ridePassEnabled')) === false) return { status: 403, error: 'Driver passes are not on right now.' };
  const plan = (await plans()).find(p => p.id === planId);
  if (!plan) return { status: 400, error: 'Choose one of the passes on the list.' };
  if (expectedPrice === undefined || Math.abs(Number(expectedPrice) - plan.priceUsd) > 0.009) return { status: 409, code: 'PRICE_CHANGED', price: plan.priceUsd, error: `The ${plan.label} now costs $${plan.priceUsd.toFixed(2)}. Check it and confirm again.` };
  if (inFlight.has(driver.id)) return { status: 409, error: 'Your purchase is already being processed. Please wait a moment.' };
  inFlight.add(driver.id);
  try {
    const id = `rp_${nanoid(10)}`;
    let paymentRef = null, paymentStatus = 'simulated';
    // v118: a driver who chose "pay for driver passes with tokens" pays from
    // tokens when the balance covers the whole price; otherwise as before.
    const tokens = require('./tokens');
    if (tokens.autopayOf(driver).pass && (await tokens.settingsFor(driver.country)).enabled) {
      try { await tokens.spend(driver.id, plan.priceUsd, `pass:${id}`, plan.label); paymentStatus = 'tokens'; }
      catch (e) { if (e.code !== 'TOKENS_SHORT') throw e; }
    }
    if (paymentStatus !== 'tokens') { // v147: a connected wallet (MTN in Liberia, once switched on)
      const mm = require('./mobile-money');
      const api = mm.apiFor(driver.country, 'MTN');
      if (api && api.collections) {
        const r = await mm.chargeDefaultWallet(driver, plan.priceUsd, id, null);
        if (!r) return { status: 400, code: 'ADD_MOMO', error: `Add your ${api.name} number in your payment methods (and make it your main one) first, then buy the pass.` };
        if (!r.success) return { status: 402, code: 'PAYMENT_FAILED', error: `Your payment could not be started: ${r.message}. You were not charged.` };
        paymentRef = r.referenceId; paymentStatus = 'requested';
      }
    }
    const all = await passesOf(driver.id);
    const lastEnd = lastEndOf(all);
    // v200: stacked after a running pass; at once if the driver is working; otherwise ready to start
    const startNow = paymentStatus !== 'requested' && (lastEnd > Date.now() || opts.working === true); // v204: never before the money is approved
    const start = Math.max(Date.now(), lastEnd);
    const row = { id, userId: driver.id, planId: plan.id, label: plan.label, days: plan.days, priceUsd: plan.priceUsd, startsAt: startNow ? new Date(start).toISOString() : null, endsAt: startNow ? new Date(start + plan.days * DAY).toISOString() : null, readyUntil: startNow || paymentStatus === 'requested' ? null : new Date(Date.now() + READY_DAYS * DAY).toISOString(), paymentRef, paymentStatus, createdAt: new Date().toISOString() };
    try { await db.insert('ridePasses', row); }
    catch (e) { if (paymentStatus === 'tokens') await tokens.refundRef(`pass:${id}`, 'the pass could not be saved'); throw e; }
    const later = start > Date.now() + 1000;
    if (paymentStatus === 'requested') await notify(driver.id, '📲', `Approve the payment for your ${plan.label} on your phone (enter your MoMo PIN). Your pass is ready as soon as it is approved.`, 'bookingUpdates', { section: 'rides' });
    else if (!startNow) await notify(driver.id, '🎟️', `Your ${plan.label} is ready. It starts when you set yourself Available, or when you tap "Start my pass now". Start it within ${READY_DAYS} days.`, 'bookingUpdates', { section: 'rides' });
    else
    await notify(driver.id, '🎟️', `Your ${plan.label} is ${later ? 'booked. It starts when your current pass ends' : 'active'} and runs until ${row.endsAt.slice(0, 16).replace('T', ' ')} UTC. You keep the full fare on every ride during this time.`, 'bookingUpdates', { section: 'rides' });
    return { ok: true, pass: row };
  } finally { inFlight.delete(driver.id); }
}

async function stats() {
  const since = Date.now() - 30 * DAY, now = Date.now();
  const all = await db.all('ridePasses');
  const recent = all.filter(p => new Date(p.createdAt).getTime() >= since && !UNPAID.includes(p.paymentStatus)); // v204: only passes actually paid for
  return {
    activeDrivers: new Set(all.filter(p => isActive(p, now)).map(p => p.userId)).size,
    soldLast30Days: recent.length,
    revenueLast30Days: money(recent.reduce((s, p) => s + (p.priceUsd || 0), 0)),
    recent: all.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 10).map(p => ({ id: p.id, userId: p.userId, label: p.label, priceUsd: p.priceUsd, createdAt: p.createdAt, endsAt: p.endsAt, paymentStatus: p.paymentStatus })),
  };
}
// v164: a free first week. Every approved driver can start one free pass,
// once, when they choose (so the week isn't used up before they drive). As
// ride-hailing apps do to welcome new drivers while a service is starting
// out. A super admin sets how many days (0 = off) in Admin → Rides.
async function freeDays() {
  const n = Number(await getSetting('ridePassFreeDays'));
  return Number.isInteger(n) && n >= 0 && n <= 30 ? n : 7;
}
async function freeOffer(userId) {
  const days = await freeDays();
  if (!days) return null;
  if ((await passesOf(userId)).some(p => p.planId === 'welcome')) return null;
  return { days };
}
async function claimFree(driver) {
  if ((await getSetting('ridePassEnabled')) === false) return { status: 403, error: 'Driver passes are not on right now.' };
  if (inFlight.has(driver.id)) return { status: 409, error: 'Please wait a moment.' };
  inFlight.add(driver.id);
  try {
    const offer = await freeOffer(driver.id);
    if (!offer) return { status: 400, code: 'USED', error: 'Your free week has already been used.' };
    const all = await passesOf(driver.id);
    const lastEnd = lastEndOf(all);
    const start = Math.max(Date.now(), lastEnd);
    const label = offer.days === 7 ? 'Free first week' : `Free first ${offer.days} days`;
    const row = { id: `rp_${nanoid(10)}`, userId: driver.id, planId: 'welcome', label, days: offer.days, priceUsd: 0, startsAt: new Date(start).toISOString(), endsAt: new Date(start + offer.days * DAY).toISOString(), paymentRef: null, paymentStatus: 'free', createdAt: new Date().toISOString() };
    await db.insert('ridePasses', row);
    await notify(driver.id, '🎁', `Your ${label.toLowerCase()} has started. Until ${row.endsAt.slice(0, 16).replace('T', ' ')} UTC you keep the full fare on every ride.`, 'bookingUpdates', { section: 'rides' });
    return { ok: true, pass: row };
  } finally { inFlight.delete(driver.id); }
}

// v200: start the oldest ready pass (the driver tapped Start, or went Available). Nothing happens while
// a pass is running or booked, so a ready pass never overlaps one.
const startInFlight = new Set();
async function startReady(userId, how) {
  if (startInFlight.has(userId)) return null;
  startInFlight.add(userId);
  try {
    const all = await passesOf(userId), now = Date.now();
    if (lastEndOf(all) > now) return null;
    const p = all.filter(x => isReady(x, now)).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))[0];
    if (!p) return null;
    const startsAt = new Date(now).toISOString(), endsAt = new Date(now + p.days * DAY).toISOString();
    await db.update('ridePasses', p.id, { startsAt, endsAt, startedBy: how === 'available' ? 'available' : 'driver' });
    await notify(userId, '🎟️', `Your ${p.label} has started${how === 'available' ? ' because you set yourself Available' : ''}. It runs until ${endsAt.slice(0, 16).replace('T', ' ')} UTC. You keep the full fare on every ride.`, 'bookingUpdates', { section: 'rides' });
    return { ...p, startsAt, endsAt };
  } finally { startInFlight.delete(userId); }
}
// v200: unstarted passes: a reminder 7 days before they lapse, and lapsing after READY_DAYS
async function sweepReady() {
  const now = Date.now();
  for (const p of await db.filter('ridePasses', x => !started(x) && x.readyUntil && !x.lapsedAt)) {
    const left = new Date(p.readyUntil).getTime() - now;
    if (left <= 0) {
      await db.update('ridePasses', p.id, { lapsedAt: new Date(now).toISOString() } /* the payment and its receipt stay as they were */);
      await notify(p.userId, '🎟️', `Your ${p.label} was not started within ${READY_DAYS} days, so it has lapsed.`, 'bookingUpdates', { section: 'rides' });
    } else if (left <= 7 * DAY && !p.remindedAt) {
      await db.update('ridePasses', p.id, { remindedAt: new Date(now).toISOString() });
      await notify(p.userId, '🎟️', `Reminder: your ${p.label} has not started yet. Start it within 7 days, or it lapses.`, 'bookingUpdates', { section: 'rides' });
    }
  }
}

// v204: a pass paid by mobile money only counts once the driver approves the payment on their phone
// (MTN's "request to pay"). Until then it is "waiting for your approval"; once approved it becomes
// ready (or starts, if the driver is working); if declined, or still not approved after an hour, it is
// dropped and the driver is told nothing was charged. Checked when the driver opens Rides, when MTN
// calls back, and every 10 minutes by the ride housekeeping.
const MOMO_WAIT_MS = 60 * 60 * 1000;
async function confirmMomoPasses(userId) {
  const lm = require('./liberia-momo');
  const list = await db.filter('ridePasses', p => p.paymentStatus === 'requested' && p.paymentRef && (!userId || p.userId === userId));
  let n = 0;
  for (const p of list) {
    let st = 'PENDING';
    if (lm.isCollectionsConfigured()) { try { st = String(((await lm.checkCollectionStatus(p.paymentRef)) || {}).status || 'PENDING').toUpperCase(); } catch (e) { console.error('[pass] momo status:', p.id, e.message); continue; } }
    const fresh = await db.find('ridePasses', x => x.id === p.id);
    if (!fresh || fresh.paymentStatus !== 'requested') continue;
    if (st === 'SUCCESSFUL') {
      const u = await db.find('users', x => x.id === p.userId);
      const working = !!(u && u.rideDriver && u.rideDriver.online && u.rideDriver.onlineUntil && new Date(u.rideDriver.onlineUntil).getTime() > Date.now());
      const lastEnd = lastEndOf(await passesOf(p.userId));
      const now = Date.now(), startNow = lastEnd > now || working, start = Math.max(now, lastEnd);
      await db.update('ridePasses', p.id, { paymentStatus: 'paid', paidAt: new Date(now).toISOString(),
        ...(startNow ? { startsAt: new Date(start).toISOString(), endsAt: new Date(start + p.days * DAY).toISOString() } : { readyUntil: new Date(now + READY_DAYS * DAY).toISOString() }) });
      await notify(p.userId, '🎟️', startNow ? `Payment approved. Your ${p.label} is running.` : `Payment approved. Your ${p.label} is ready: it starts when you set yourself Available, or when you tap "Start my pass now".`, 'bookingUpdates', { section: 'rides' });
      n++;
    } else if (st === 'FAILED' || st === 'REJECTED' || st === 'TIMEOUT' || Date.now() - new Date(p.createdAt).getTime() > MOMO_WAIT_MS) {
      await db.update('ridePasses', p.id, { paymentStatus: 'failed', failedAt: new Date().toISOString() });
      await notify(p.userId, '🎟️', `The payment for your ${p.label} was not approved, so the pass was not added. Nothing was charged. You can buy it again on Rides.`, 'bookingUpdates', { section: 'rides' });
      n++;
    }
  }
  return n;
}

module.exports = { confirmMomoPasses, startReady, sweepReady, READY_DAYS, plans, cleanPlan, activePass, summary, buy, stats, passesOf, freeDays, freeOffer, claimFree };
