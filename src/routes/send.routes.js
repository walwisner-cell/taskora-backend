// v226: Delivery as its own service. The rules in plain words are at the
// top of src/send.js. These are its web addresses.
const express = require('express');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { nanoid } = require('nanoid');
const db = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { requireCurrentTerms } = require('../terms');
const { notify } = require('../notify');
const { getSetting, setSetting } = require('../platform-settings');
const { isValidCoordinate } = require('../geo-distance');
const store = require('../store');
const so = require('../store-orders');
const send = require('../send');

const router = express.Router();
const money = send.money;
const today = () => new Date().toISOString().slice(0, 10);
const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';
const requireSender = (req, res, next) => (['customer', 'provider'].includes(req.user && req.user.role) ? next() : res.status(403).json({ error: 'Deliveries are sent from a customer or pro account.' }));
const lookupLimiter = rateLimit({ windowMs: 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Please wait a moment.' } });
const requestLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, skipFailedRequests: true, keyGenerator: (req) => (req.user && req.user.sub) || 'anon', validate: false, standardHeaders: true, legacyHeaders: false, message: { error: 'You have asked for many deliveries in the last hour. Please wait a little.' } });

function readPoint(raw, label) {
  if (!raw || typeof raw !== 'object' || !isValidCoordinate(Number(raw.latitude), Number(raw.longitude)) || (Number(raw.latitude) === 0 && Number(raw.longitude) === 0)) return { error: `Pin the ${label} on the map.` };
  const address = typeof raw.address === 'string' ? raw.address.trim().slice(0, 160) : '';
  // v231: a pin alone isn't enough for a courier in a city without street numbers: a place name or directions too
  if (address.length < 3) return { error: `Give the ${label} a name or directions a courier can find, for example "Red Light market, blue gate".` };
  const note = typeof raw.note === 'string' ? require('../contact-scrub').scrub(raw.note.trim().slice(0, 140)) : '';
  const acc = Math.round(Number(raw.accuracyM));
  return { point: { latitude: Math.round(Number(raw.latitude) * 1e6) / 1e6, longitude: Math.round(Number(raw.longitude) * 1e6) / 1e6, accuracyM: Number.isFinite(acc) && acc > 0 && acc < 100000 ? acc : null, address: address || (label === 'pick-up' ? 'Pick-up pinned on the map' : 'Drop-off pinned on the map'), ...(note ? { note } : {}) } };
}
// The amount typed in the country's own money (L$ in Liberia) or in US$, as US$.
async function toUsd(v, inLocal, country) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  if (!inLocal) return money(n);
  const loc = await so.localOf(country);
  return loc ? money(n / loc.rate) : money(n);
}

// GET /api/send/config — what the Delivery page needs.
router.get('/send/config', requireAuth, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  const s = await send.settings();
  const po = await require('../customer-payments').optionsFor(me && me.country);
  res.json({
    availableHere: await send.onFor(me && me.country), country: me && me.country, countries: s.countries,
    kinds: send.KINDS, sizes: send.SIZES, sizeWords: send.SIZE_WORDS,
    maxValueUsd: s.maxValueUsd, prohibited: s.prohibited, cashEnabled: s.cashEnabled, feePercent: s.feePercent,
    appPay: ['card', 'simulated'].includes(po.protectedMode) || po.protectedMode === 'code', payMode: po.protectedMode,
    local: await so.localOf(me && me.country), verified: !!(me && me.verified === true),
  });
});

// GET /api/send/couriers?pLat=&pLng=&dLat=&dLng=&size=&cash=1
router.get('/send/couriers', requireAuth, requireSender, lookupLimiter, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  if (!(await send.onFor(me.country))) return res.json({ available: false, couriers: [], error: 'Delivery is not open in your country yet.' });
  const q = req.query;
  const pickup = { latitude: Number(q.pLat), longitude: Number(q.pLng) }, dropoff = { latitude: Number(q.dLat), longitude: Number(q.dLng) };
  if (!isValidCoordinate(pickup.latitude, pickup.longitude)) return res.status(400).json({ error: 'Pin where the courier collects it.' });
  if (!isValidCoordinate(dropoff.latitude, dropoff.longitude)) return res.status(400).json({ error: 'Pin where it is going.' });
  const size = send.SIZES.includes(q.size) ? q.size : 'small';
  const out = await send.couriersFor(me, { pickup, dropoff, size, cash: q.cash === '1' });
  if (out.distanceKm != null && out.distanceKm < 0.1) return res.status(400).json({ error: 'The pick-up and the drop-off are the same place.' });
  res.json({ available: true, ...out, size, distanceWords: so.distWords(out.distanceKm, me.country) });
});

const inFlight = new Set();
// POST /api/send — ask for a delivery.
router.post('/send', requireAuth, requireSender, requireCurrentTerms, requestLimiter, async (req, res) => {
  const b = req.body || {};
  const me = await db.find('users', u => u.id === req.user.sub);
  if (!me || me.verified !== true) return res.status(403).json({ code: 'VERIFY_IDENTITY', error: 'Please verify your identity first. For everyone\'s safety, deliveries are for ID-verified customers.' });
  if (me.onHold) return res.status(403).json({ error: 'Your account is temporarily paused pending a quick review.' });
  if (!(await send.onFor(me.country))) return res.status(400).json({ error: 'Delivery is not open in your country yet.' });
  const s = await send.settings();
  const kind = b.kind;
  if (!send.KINDS.includes(kind)) return res.status(400).json({ error: 'Choose a parcel or a shopping run.' });
  const size = b.size;
  if (!send.SIZES.includes(size)) return res.status(400).json({ code: 'SIZE', error: 'Choose how big it is: small, medium or large.' });
  if (b.agreeRules !== true) return res.status(400).json({ code: 'AGREE_RULES', error: 'Please confirm it is nothing on the list of things couriers can\'t carry.' });
  const pk = readPoint(b.pickup, kind === 'shopping' ? 'shop' : 'pick-up'), dp = readPoint(b.dropoff, 'drop-off');
  if (pk.error || dp.error) return res.status(400).json({ code: 'PLACES', error: pk.error || dp.error });
  const km = so.kmBetween(pk.point, dp.point);
  if (km != null && km < 0.1) return res.status(400).json({ error: 'The pick-up and the drop-off are the same place.' });
  const what = String(b.what || '').trim();
  const shopList = String(b.list || '').trim();
  const text = kind === 'shopping' ? shopList : what;
  if (kind === 'parcel' && (what.length < 3 || what.length > 200)) return res.status(400).json({ code: 'WHAT', error: 'Say what you are sending (3 to 200 characters), for example "A pair of shoes in a box".' });
  if (kind === 'shopping' && (shopList.length < 3 || shopList.length > 800)) return res.status(400).json({ code: 'LIST', error: 'Write your shopping list (3 to 800 characters).' });
  const banned = await require('./store.routes').bannedReason(text, b.shop);
  if (banned) return res.status(400).json({ code: 'NOT_ALLOWED', error: `Couriers can't carry ${banned} through Trothen.` });
  const inLocal = b.currency === 'local';
  let declared = null, budget = 0;
  if (kind === 'parcel') {
    declared = await toUsd(b.declaredValue, inLocal, me.country);
    if (declared == null) return res.status(400).json({ code: 'VALUE', error: 'Say what it is worth.' });
    if (declared > s.maxValueUsd + 0.009) return res.status(400).json({ code: 'VALUE', error: `Deliveries can carry things worth up to ${await so.moneyWords(s.maxValueUsd, me.country)}. Send something worth more yourself, or in parts.` });
  } else {
    budget = await toUsd(b.budget, inLocal, me.country);
    if (!(budget > 0)) return res.status(400).json({ code: 'BUDGET', error: 'Say the most the courier may spend on your shopping.' });
    if (budget > s.maxValueUsd + 0.009) return res.status(400).json({ code: 'BUDGET', error: `A shopping run can spend up to ${await so.moneyWords(s.maxValueUsd, me.country)}.` });
  }
  // Who pays, and how. A shopping run is paid in the app (the courier spends money on it).
  const payment = ['app', 'cash_sender', 'cash_receiver'].includes(b.payment) ? b.payment : 'app';
  const cash = payment !== 'app';
  if (kind === 'shopping' && cash) return res.status(400).json({ code: 'SHOPPING_APP_ONLY', error: 'A shopping run is paid in the app, because the courier spends money on it. Trothen gives back what is not spent.' });
  if (cash && !s.cashEnabled) return res.status(400).json({ code: 'CASH_OFF', error: 'Cash isn\'t taken for deliveries right now. Pay in the app.' });
  let receiver = null;
  if (kind === 'parcel') {
    const nm = require('../validators').cleanPersonName(b.receiver && b.receiver.name, { label: 'The receiver\'s name', max: 60 });
    if (nm.error) return res.status(400).json({ code: 'RECEIVER', error: nm.error });
    const ph = String((b.receiver && b.receiver.phone) || '').replace(/[\s().-]/g, '');
    if (!/^\+?\d{7,15}$/.test(ph)) return res.status(400).json({ code: 'RECEIVER', error: 'Type the receiver\'s phone number, so the courier can call them (for example +231 77 123 4567).' });
    if (!(b.receiver && b.receiver.agreed === true)) return res.status(400).json({ code: 'RECEIVER', error: 'Please confirm the receiver agreed to you sharing their number with the courier.' });
    receiver = { name: nm.value, phone: ph };
  }
  const open = await db.filter('contracts', c => c.customerId === me.id && send.isSend(c) && send.OPEN.includes(c.status));
  if (open.length >= 3) return res.status(409).json({ code: 'TOO_MANY', next: { action: 'section', section: 'send', label: 'Open Delivery' }, error: 'You have 3 deliveries on the way. Wait for one to finish before asking for another.' });
  if (inFlight.has(me.id)) return res.status(409).json({ error: 'Your request is already being sent. Please wait a moment.' });
  inFlight.add(me.id);
  try {
    // The courier: the one chosen, or the nearest who can take it ("Send to the nearest courier").
    const list = await send.couriersFor(me, { pickup: pk.point, dropoff: dp.point, size, cash });
    const pick = b.courierId ? list.couriers.find(x => x.id === b.courierId) : list.couriers[0];
    if (!pick) return res.status(400).json({ code: b.courierId ? 'PICK_COURIER' : 'NO_COURIER', error: b.courierId ? 'That courier can\'t take it any more. Choose another.' : 'No courier near you can carry this right now. Try again in a little while, or choose a smaller size.' });
    if (b.courierId && b.expectedPrice !== undefined && Math.abs(Number(b.expectedPrice) - pick.price) > 0.009) {
      return res.status(409).json({ code: 'PRICE_CHANGED', price: pick.price, error: `${pick.name}'s price for this is now ${await so.moneyWords(pick.price, me.country)}. Check it and send again.` });
    }
    const courier = await db.find('users', u => u.id === pick.id);
    const custPay = require('../customer-payments');
    const po = await custPay.optionsFor(me.country);
    if (!cash && !['card', 'simulated', 'code'].includes(po.protectedMode)) return res.status(400).json({ code: 'APP_PAY_UNAVAILABLE', error: 'Paying in the app isn\'t available in your country yet. Pay the courier in cash.' });
    const { generateBookingNumber, fundEscrowForContract } = require('./marketplace.routes');
    const price = pick.price;
    const words = kind === 'shopping' ? `Shopping run to ${dp.point.address}` : `Delivery (${size}): ${pk.point.address} to ${dp.point.address}`;
    const contract = {
      id: `ct_${nanoid(10)}`, bookingNumber: await generateBookingNumber(),
      customerId: me.id, providerId: courier.id,
      service: words.slice(0, 200), date: today(), time: 'As soon as possible',
      address: dp.point.address, jobLocation: { latitude: dp.point.latitude, longitude: dp.point.longitude, accuracyM: dp.point.accuracyM, source: 'map', capturedAt: new Date().toISOString() }, landmark: dp.point.note || null,
      amount: money(price + budget), laborAmount: price, serviceFee: cash ? 0 : money(price * s.feePercent / 100),
      payMethod: cash ? 'cash' : 'protected',
      storeItems: [], storeGoodsTotal: budget, storeFee: 0, storeFeePaidBy: null, goodsOnly: false, materialsCost: null, storeStockHeld: false,
      loyaltyPointsRedeemed: 0, materialsAdvance: 0, materialsOnHand: null, photoUrls: [],
      status: 'pending_provider_confirmation', signedAt: null,
      payCurrency: b.payCurrency === 'local' ? 'local' : 'usd',
      providerResponseDeadline: new Date(Date.now() + send.ANSWER_MINUTES * 60 * 1000).toISOString(),
      createdAt: new Date().toISOString(),
      delivery: {
        send: true, kind, size, items: kind === 'shopping' ? shopList.slice(0, 300) : what,
        pickupPlace: pk.point.address, pickupLocation: { latitude: pk.point.latitude, longitude: pk.point.longitude }, pickupNote: pk.point.note || null,
        distanceKm: km, vehicle: pick.vehicle, declaredValueUsd: declared, receiver,
        cash, payer: payment === 'cash_receiver' ? 'receiver' : 'sender',
        shopping: kind === 'shopping' ? { list: shopList, shop: String(b.shop || '').trim().slice(0, 120) || null, budget, spent: null } : null,
        triedIds: [courier.id], auto: !b.courierId,
      },
    };
    let escrow = null;
    if (!cash) {
      try {
        escrow = await fundEscrowForContract(contract, me.id, contract.payCurrency);
        if (escrow && escrow.status === 'awaiting_payment') { contract.statusAfterPayment = 'pending_provider_confirmation'; contract.status = 'awaiting_payment'; }
      } catch (e) {
        console.error('[send] payment failed:', e.message);
        return res.status(402).json({ code: 'PAYMENT_FAILED', error: 'Your payment could not be started, so you were not charged and no courier was asked. Please try again.' });
      }
    } else {
      const ready = await require('../tokens').cashReady(courier, price);
      if (!ready.ok) return res.status(400).json({ code: 'PICK_COURIER', error: 'That courier can\'t take cash deliveries right now. Pay in the app, or choose another.' });
    }
    await db.insert('contracts', contract);
    // The receiver's code, kept apart from the booking so no list can leak it.
    await db.insert('deliveryCodes', { id: `dc_${nanoid(8)}`, contractId: contract.id, pickupCode: String(crypto.randomInt(1000, 10000)), dropoffCode: String(crypto.randomInt(1000, 10000)), attempts: 0, lockedUntil: null, createdAt: new Date().toISOString() });
    if (contract.status === 'pending_provider_confirmation') await send.askCourier(contract);
    res.status(201).json({ delivery: await send.view(contract, me.id), payment: escrow && escrow.status === 'awaiting_payment' ? custPay.publicPayment(escrow) : null });
  } finally { inFlight.delete(me.id); }
});

// GET /api/send/mine — the deliveries I sent.
router.get('/send/mine', requireAuth, async (req, res) => {
  const list = (await db.filter('contracts', c => c.customerId === req.user.sub && send.isSend(c))).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 60);
  res.json({ deliveries: await Promise.all(list.map(c => send.view(c, req.user.sub))) });
});
router.get('/send/:id', requireAuth, async (req, res) => {
  const c = await db.find('contracts', x => x.id === req.params.id && send.isSend(x) && (x.customerId === req.user.sub || x.providerId === req.user.sub));
  if (!c) return res.status(404).json({ error: 'Delivery not found' });
  res.json({ delivery: await send.view(c, req.user.sub) });
});

// POST /api/send/:id/receipt { spent, currency, photoUrls } — the courier on a shopping run.
router.post('/send/:id/receipt', requireAuth, requireRole('provider'), async (req, res) => {
  const c = await db.find('contracts', x => x.id === req.params.id && send.isSend(x) && x.providerId === req.user.sub);
  if (!c) return res.status(404).json({ error: 'Delivery not found' });
  if (c.delivery.kind !== 'shopping') return res.status(400).json({ error: 'Receipts are for shopping runs.' });
  if (c.status !== 'active') return res.status(400).json({ error: 'Accept the shopping run first.' });
  if (c.delivery.shopping.receiptAt) return res.status(400).json({ error: 'The receipt is already added.' });
  const me = await db.find('users', u => u.id === req.user.sub);
  const spent = await toUsd((req.body || {}).spent, (req.body || {}).currency === 'local', me.country);
  if (!(spent > 0)) return res.status(400).json({ code: 'SPENT', error: 'Type what you spent, as on the receipt.' });
  if (spent > c.delivery.shopping.budget + 0.009) return res.status(400).json({ code: 'OVER_BUDGET', error: `That is more than the customer's budget of ${await so.moneyWords(c.delivery.shopping.budget, me.country)}. Leave something out, or ask the customer in Messages first.` });
  const urls = require('./store.routes').cleanPhotoUrls((req.body || {}).photoUrls, 'handover', req.user.sub, 4);
  if (!urls || !urls.length) return res.status(400).json({ code: 'RECEIPT_PHOTO', error: 'Add a photo of the receipt.' });
  const updated = await send.recordReceipt(c, { spentUsd: spent, photoUrls: urls });
  res.json({ delivery: await send.view(updated, req.user.sub) });
});

// POST /api/send/:id/received — the sender says it arrived (a drop-off recorded without the code).
router.post('/send/:id/received', requireAuth, async (req, res) => {
  const c = await db.find('contracts', x => x.id === req.params.id && send.isSend(x) && x.customerId === req.user.sub);
  if (!c) return res.status(404).json({ error: 'Delivery not found' });
  const h = c.handover || {};
  if (c.status !== 'active' || !(h.dropoff && h.dropoff.length)) return res.status(400).json({ error: 'The courier hasn\'t recorded the drop-off yet.' });
  const { completeContractCore } = require('./payments.routes');
  const out = await completeContractCore(c, 0, c.customerId);
  await notify(c.providerId, '✅', `The sender confirmed delivery #${c.bookingNumber} arrived. It is complete.`, 'bookingUpdates', { section: 'deliveries' });
  res.json({ delivery: await send.view(out.contract, req.user.sub) });
});

// ── TEAM ───────────────────────────────────────────────────────────────
async function adminGate(req, res, next) {
  const m = await db.find('users', u => u.id === req.user.sub);
  if (!m || m.active === false) return res.status(403).json({ error: 'This account has been suspended.' });
  if (!m.isSuperAdmin && m.adminDepartment && !['verification', 'customer_service'].includes(m.adminDepartment) && !require('../admin-permissions').gatePassed(req, m)) return res.status(403).json({ error: `Your admin account is scoped to the ${m.adminDepartment} team and doesn't have access to this.` });
  req.adminUser = m; next();
}
const gate = [requireAuth, requireRole('admin'), adminGate];
router.get('/admin/send/overview', gate, async (req, res) => {
  const s = await send.settings();
  const all = (await db.filter('contracts', send.isSend)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const couriers = await db.filter('users', u => so.isDriver(u));
  const live = (await db.all('countries')).filter(c => c.status === 'live').map(c => c.name);
  const names = [...new Set([...live, ...s.countries.filter(n => !live.some(l => sameText(l, n)))])].sort((a, b) => a.localeCompare(b));
  res.json({
    settings: { ...s, defaultProhibited: send.DEFAULT_PROHIBITED }, canEdit: req.adminUser.isSuperAdmin === true,
    countries: names.map(name => ({ name, on: s.countries.some(c => sameText(c, name)), live: live.some(l => sameText(l, name)), couriers: couriers.filter(u => sameText(u.country, name)).length, courierOnly: couriers.filter(u => sameText(u.country, name) && !so.rideDeliverer(u)).length })).sort((a, b) => (b.on - a.on) || (b.couriers - a.couriers) || a.name.localeCompare(b.name)), // the ones that matter first
    counts: { open: all.filter(c => send.OPEN.includes(c.status)).length, completed: all.filter(c => c.status === 'completed').length, noCode: all.filter(c => c.status === 'active' && c.handover && (c.handover.dropoff || []).length && !c.handover.dropoff[0].codeVerified).length },
    recent: await Promise.all(all.slice(0, 40).map(async c => {
      const a = await db.find('users', u => u.id === c.customerId), d = await db.find('users', u => u.id === c.providerId);
      const h = c.handover || {};
      return { id: c.id, number: c.bookingNumber, status: c.status, createdAt: c.createdAt, kind: c.delivery.kind, size: c.delivery.size, sender: a ? a.name : '', courier: d ? d.name : '', price: c.laborAmount, cash: c.delivery.cash === true, from: c.delivery.pickupPlace, to: c.address,
        note: h.dropoff && h.dropoff.length ? (h.dropoff[0].codeVerified ? 'Handed over with the code' : 'Dropped off without the code: check with the sender') : h.pickup && h.pickup.length ? 'Collected' : '',
        canClose: c.status === 'active' && !!(h.dropoff && h.dropoff.length) && !h.dropoff[0].codeVerified };
    })),
  });
});
// v228: POST /api/admin/send/:id/close — the team marks a delivery dropped off without the code as delivered,
// after checking with the sender or the receiver (System Check flags those waiting more than a day).
router.post('/admin/send/:id/close', gate, async (req, res) => {
  const c = await db.find('contracts', x => x.id === req.params.id && send.isSend(x));
  if (!c) return res.status(404).json({ error: 'Delivery not found' });
  const h = c.handover || {};
  if (c.status !== 'active' || !(h.dropoff && h.dropoff.length)) return res.status(400).json({ error: 'Only a delivery the courier has dropped off can be marked delivered.' });
  const { completeContractCore } = require('./payments.routes');
  const out = await completeContractCore(c, 0, c.customerId);
  try { await db.insert('accessLogs', { id: `al_${nanoid(10)}`, adminId: req.adminUser.id, resourceType: 'send_close', resourceId: c.id, ipAddress: req.ip, createdAt: new Date().toISOString() }); } catch (e) { /* the log is a help */ }
  await notify(c.customerId, '✅', `Trothen marked delivery #${c.bookingNumber} as delivered.`, 'bookingUpdates', { section: 'send' });
  await notify(c.providerId, '✅', `Trothen marked delivery #${c.bookingNumber} as delivered. You are paid as usual.`, 'bookingUpdates', { section: 'deliveries' });
  res.json({ ok: true, status: out.contract.status });
});
// PUT /api/admin/send/settings { country, on } | { maxValueUsd, cashEnabled, prohibited } — super admin.
router.put('/admin/send/settings', gate, async (req, res) => {
  if (!req.adminUser.isSuperAdmin) return res.status(403).json({ error: 'This action requires a super admin account' });
  const b = req.body || {};
  if (b.country !== undefined) {
    const name = String(b.country || '').trim();
    const rec = (await db.all('countries')).find(c => sameText(c.name, name));
    const list = ((await getSetting('sendEnabledCountries')) || []).filter(c => !sameText(c, name));
    if (b.on === true) {
      if (!rec || rec.status !== 'live') return res.status(400).json({ error: `${name || 'That country'} isn't live on Trothen. Make it live in Admin → Categories & Countries first.` });
      list.push(rec.name);
    }
    await setSetting('sendEnabledCountries', list);
  }
  if (b.maxValueUsd !== undefined) {
    if (typeof b.maxValueUsd !== 'number' || b.maxValueUsd < 10 || b.maxValueUsd > 2000) return res.status(400).json({ error: 'The most a delivery can be worth must be between $10 and $2,000.' });
    await setSetting('sendMaxValueUsd', money(b.maxValueUsd));
  }
  if (b.cashEnabled !== undefined) await setSetting('sendCashEnabled', b.cashEnabled === true);
  if (b.prohibited !== undefined) {
    const list = Array.isArray(b.prohibited) ? b.prohibited.map(x => String(x || '').trim()).filter(Boolean) : null;
    if (!list || list.length < 3 || list.length > 20 || list.some(x => x.length > 160)) return res.status(400).json({ error: 'The list of things couriers can\'t carry needs 3 to 20 lines, each under 160 characters.' });
    await setSetting('sendProhibited', list);
  }
  try { await db.insert('accessLogs', { id: `al_${nanoid(10)}`, adminId: req.adminUser.id, resourceType: 'send_settings', resourceId: JSON.stringify(b).slice(0, 240), ipAddress: req.ip, createdAt: new Date().toISOString() }); } catch (e) { /* the log is a help */ }
  res.json({ ok: true, settings: await send.settings() });
});

// v227: GET/PUT /api/admin/services — the on/off switch of each service (super admin changes it).
router.get('/admin/services', gate, async (req, res) => {
  const off = await send.servicesOff();
  const lists = await countryLists();
  // v229: Rides and Delivery count as on only when they are open in a live country too, so the switch
  // always says what people see ("Soon" on the home page means the switch shows Off)
  res.json({ canEdit: req.adminUser.isSuperAdmin === true, services: send.SWITCHABLE.map(key => ({ key, on: !off.includes(key) && (!lists[key] || lists[key].open.length > 0) })), rideCountries: lists.rides.open, sendCountries: lists.delivery.open, liveCountries: lists.live.slice(0, 8) });
});
// v229: the countries each of Rides and Delivery is open in, among the live ones
async function countryLists() {
  const live = (await db.all('countries')).filter(c => c.status === 'live').map(c => c.name);
  const pick = async (key) => { const all = (await getSetting(key)) || []; return { all, open: all.filter(n => live.some(l => sameText(l, n))) }; };
  return { live, rides: await pick('rideEnabledCountries'), delivery: await pick('sendEnabledCountries') };
}
router.put('/admin/services', gate, async (req, res) => {
  if (!req.adminUser.isSuperAdmin) return res.status(403).json({ error: 'This action requires a super admin account' });
  const { key, on } = req.body || {};
  if (!send.SWITCHABLE.includes(key) || typeof on !== 'boolean') return res.status(400).json({ error: 'Choose a service and on or off.' });
  const off = (await send.servicesOff()).filter(k => k !== key);
  if (!on) off.push(key);
  await setSetting('servicesOff', off);
  // v229: Walter: "I want when I switch it off then it says soon". One switch decides: switched on,
  // Rides and Delivery open in every live country if they were open in none (otherwise the home page
  // still said "Soon" with the switch on). A country can still be closed on its own page.
  let opened = [];
  if (on && (key === 'rides' || key === 'delivery')) {
    const lists = await countryLists();
    const l = lists[key];
    if (!l.open.length && lists.live.length) { opened = lists.live; await setSetting(key === 'rides' ? 'rideEnabledCountries' : 'sendEnabledCountries', [...l.all, ...lists.live.filter(n => !l.all.some(a => sameText(a, n)))]); }
  }
  try { await db.insert('accessLogs', { id: `al_${nanoid(10)}`, adminId: req.adminUser.id, resourceType: 'service_switch', resourceId: `${key}: ${on ? 'on' : 'off'}`, ipAddress: req.ip, createdAt: new Date().toISOString() }); } catch (e) { /* the log is a help */ }
  res.json({ ok: true, opened, services: send.SWITCHABLE.map(k => ({ key: k, on: !off.includes(k) })) });
});

module.exports = router;
