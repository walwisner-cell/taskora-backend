// v226: Delivery, as its own service (Walter: "Can we create delivery as a
// separate service ... using the same concept" as Rides).
//
// Anyone can send something across town, or ask a courier to do their
// shopping:
//   parcel   - small, medium or large. A courier collects it from the
//              sender, takes a photo at pick-up, and hands it over only
//              for the receiver's 4-digit code.
//   shopping - a shopping run. The customer writes the list and a budget,
//              and pays the delivery and the budget in the app up front.
//              The courier buys the things, photographs the receipt and
//              says what was spent. Trothen pays the courier back what was
//              spent, with the delivery price, and gives the rest of the
//              budget back to the customer.
//
// Who carries: two kinds of courier (Walter: "can we have both"):
//   - ride drivers the team approved, unless they switched deliveries off;
//   - couriers only: pros with the "Pick & Drop" skill (motorbike, bicycle,
//     keke, car, van or on foot), who never carry passengers.
//
// How it is paid, like rides: in the app (held by Trothen until the
// receiver's code is given), or in cash to the courier, from the sender at
// pick-up or the receiver at drop-off. On a cash delivery Trothen's
// commission comes from the courier's tokens when they accept. A shopping
// run is paid in the app only, because the courier spends money on it.
//
// How it is kept: a delivery is a booking with the courier (status, money,
// cancellation, disputes and receipts work as for every booking), with a
// "delivery" record on it marked send: true. The pick-up and drop-off use
// the hand-over tools the store deliveries already use (photos, route, and
// the drop-off code).
const crypto = require('crypto');
const { nanoid } = require('nanoid');
const db = require('./db');
const { notify } = require('./notify');
const { getSetting } = require('./platform-settings');
const store = require('./store');
const so = require('./store-orders');

const money = (n) => Math.round(Number(n) * 100) / 100;
const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';
const KINDS = ['parcel', 'shopping'];
const SIZES = ['small', 'medium', 'large']; // Walter: "small, medium and large items, plus food and shopping runs"
// v231: sizes as courier companies state them: the most it may weigh, and how big it may be
const SIZE_WORDS = {
  small: 'Small: up to 5 kg, fits in a backpack (about 40 × 30 × 20 cm). Documents, a phone, food, clothes.',
  medium: 'Medium: up to 20 kg, a box for a motorbike (about 60 × 40 × 40 cm). Shoes in a box, a small appliance.',
  large: 'Large: up to 50 kg, needs a keke or a car (about 100 × 60 × 60 cm). A TV, a microwave, a chair, a 50 kg bag.',
};
const MAX_COURIERS_ASKED = 3;    // one after another, as Glovo and Bolt do, then the sender is told
const ANSWER_MINUTES = 10;       // how long each courier has to answer
const SEARCH_KM = 15;            // how far from the pick-up a courier can be and still be offered
const OPEN = ['awaiting_payment', 'pending_provider_confirmation', 'active'];
const DEFAULT_PROHIBITED = [
  'Cash, bank cards or anything worth more than the declared value limit',
  'Weapons, ammunition, explosives or fireworks',
  'Illegal drugs, or medicine without its prescription',
  'Petrol, gas cylinders, or anything else that can catch fire',
  'Live animals',
  'Anything stolen, or anything the law does not allow to be carried',
];

async function settings() {
  const cash = await getSetting('sendCashEnabled');
  return {
    countries: (await getSetting('sendEnabledCountries')) || [],
    maxValueUsd: Number(await getSetting('sendMaxValueUsd')) || 200,
    cashEnabled: cash === true || (cash !== false && (await getSetting('rideCashEnabled')) === true), // until set, cash follows Rides
    prohibited: (await getSetting('sendProhibited')) || DEFAULT_PROHIBITED,
    feePercent: (await store.storeSettings()).deliveryFeePercent,
  };
}
// v227: Walter: "allow me to turn it off and on and when i do it should say coming soon".
// One switch per service (Admin → Settings → Services). Off: nobody can use it,
// and the home page says "Coming soon". On: the countries chosen in its own
// admin page apply as before.
const SWITCHABLE = ['services', 'rides', 'market', 'rentals', 'delivery']; // Walter: "add the others too"
const SERVICE_NAMES = { services: 'Hiring pros', rides: 'Rides', market: 'The Market', rentals: 'Rentals', delivery: 'Delivery' };
// For an address: refuses new use of a service that is switched off. What is already under way carries on.
const SOON_WORDS = { services: 'Hiring pros is coming soon on Trothen.', rides: 'Rides are coming soon on Trothen.', market: 'The Market is coming soon on Trothen.', rentals: 'Rentals are coming soon on Trothen.', delivery: 'Delivery is coming soon on Trothen.' };
const serviceGate = (key) => (req, res, next) => serviceOff(key).then(off => (off ? res.status(403).json({ code: 'SERVICE_OFF', service: key, error: SOON_WORDS[key] }) : next()), next);
async function servicesOff() { const v = await getSetting('servicesOff'); return Array.isArray(v) ? v.filter(k => SWITCHABLE.includes(k)) : []; }
async function serviceOff(key) { return (await servicesOff()).includes(key); }
async function onFor(country) {
  if (await serviceOff('delivery')) return false;
  const list = (await getSetting('sendEnabledCountries')) || [];
  return list.some(c => sameText(c, country));
}

// The couriers who can take this delivery, nearest first, each with their price.
async function couriersFor(me, { pickup, dropoff, size, skip = [], cash = false }) {
  const km = so.kmBetween(pickup, dropoff);
  const busy = new Set((await db.filter('contracts', c => c.delivery && c.delivery.send && c.status === 'pending_provider_confirmation')).map(c => c.providerId));
  const all = await db.filter('users', u => so.isDriver(u) && u.id !== me.id && !skip.includes(u.id) && !busy.has(u.id) && sameText(u.country, me.country));
  const rows = [];
  let tooSmall = 0, outOfRange = 0;
  for (const u of all) {
    const rates = so.driverRates(u);
    if (!store.canCarry(rates.vehicle, size)) { tooSmall++; continue; }
    if (!so.inRange(rates, km)) { outOfRange++; continue; }
    const q = await so.deliveryQuote(u, km);
    if (!q) continue;
    const live = u.rideDriver && u.rideDriver.lastLocation && u.rideDriver.lastLocation.at && Date.now() - new Date(u.rideDriver.lastLocation.at).getTime() < 30 * 60 * 1000 ? u.rideDriver.lastLocation : null;
    const at = live || (typeof u.latitude === 'number' && typeof u.longitude === 'number' ? { latitude: u.latitude, longitude: u.longitude } : null);
    const away = at ? so.kmBetween(at, pickup) : null;
    if (away != null && away > SEARCH_KM) continue;
    if (away == null && !sameText(u.city, me.city)) continue; // no position known: only couriers in the sender's own city
    if (cash) { const ok = await require('./tokens').cashReady(u, q.price); if (!ok.ok) continue; }
    rows.push({
      id: u.id, name: u.name, initials: u.initials || null, color: u.color || null, profilePhotoUrl: u.profilePhotoUrl || null,
      rating: u.rating || null, jobs: u.jobs || 0, vehicle: rates.vehicle, courierOnly: !so.rideDeliverer(u),
      price: q.price, priceLocal: q.local != null ? q.local : null, symbol: q.symbol || '$', currency: q.currency || 'USD',
      awayKm: away, etaMin: away != null ? Math.max(3, Math.round(away * 1.3 / ((require('./road-route').CITY_KMH || {})[rates.vehicle] || 20) * 60)) : null,
    });
  }
  rows.sort((a, b) => ((a.awayKm == null ? 1e9 : a.awayKm) - (b.awayKm == null ? 1e9 : b.awayKm)) || ((b.rating || 0) - (a.rating || 0)) || (a.price - b.price));
  return { couriers: rows.slice(0, 8), distanceKm: km, tooSmall, outOfRange };
}

const isSend = (c) => !!(c && c.delivery && c.delivery.send === true);
async function moneyWords(usd, country) { return so.moneyWords(usd, country); }

// Tells the courier there is a request for them (once it is paid, if paid in the app).
async function askCourier(c) {
  const d = c.delivery;
  const courier = await db.find('users', u => u.id === c.providerId);
  const sender = await db.find('users', u => u.id === c.customerId);
  const what = d.kind === 'shopping' ? `Shopping run: buy ${String(d.shopping.list).slice(0, 80)}${d.shopping.shop ? ' at ' + d.shopping.shop : ''} (budget up to ${await moneyWords(d.shopping.budget, courier && courier.country)})` : `${d.size} parcel: ${String(d.items).slice(0, 80)}`;
  const pay = d.cash ? ` Paid in CASH by the ${d.payer === 'receiver' ? 'receiver at drop-off' : 'sender at pick-up'}.` : '';
  await notify(c.providerId, '🚚', `Delivery request #${c.bookingNumber} from ${firstName(sender && sender.name)}. ${what}. From ${d.pickupPlace} to ${c.address} (about ${so.distWords(d.distanceKm, courier && courier.country)}), for ${await moneyWords(c.laborAmount, courier && courier.country)}.${pay} Accept or decline in Deliveries within ${ANSWER_MINUTES} minutes.`, 'bookingUpdates', { section: 'deliveries' });
}

// A courier declined, or didn't answer in time: the same request goes to the
// next nearest courier who can carry it, at the price the sender already
// agreed (they can accept or decline it; up to 3 couriers in all). The money already held stays held. Returns the
// updated booking, or null when there is no one else (then the booking is
// closed and refunded the usual way).
async function passOn(c, why) {
  if (!isSend(c)) return null;
  try {
    const d = c.delivery;
    const tried = [...new Set([...(d.triedIds || []), c.providerId])];
    if (tried.length >= MAX_COURIERS_ASKED) return null;
    const me = await db.find('users', u => u.id === c.customerId); if (!me) return null;
    const out = await couriersFor(me, { pickup: d.pickupLocation, dropoff: c.jobLocation, size: d.size, skip: tried, cash: d.cash === true });
    const next = out.couriers[0]; // offered at the price already agreed, as Rides passes an offer on
    if (!next) return null;
    const user = await db.find('users', u => u.id === next.id);
    const updated = await db.update('contracts', c.id, {
      providerId: next.id, status: 'pending_provider_confirmation',
      providerResponseDeadline: new Date(Date.now() + ANSWER_MINUTES * 60 * 1000).toISOString(),
      delivery: { ...d, triedIds: [...tried, next.id], vehicle: next.vehicle },
    });
    const old = await db.find('users', u => u.id === c.providerId);
    await notify(c.customerId, '🔄', `${firstName(old && old.name) || 'The courier'} ${why === 'declined' ? "couldn't take" : why === 'cancelled' ? 'had to drop' : "didn't answer in time for"} delivery #${c.bookingNumber}, so Trothen asked ${firstName(user.name)}, the next nearest courier (${tried.length + 1} of up to ${MAX_COURIERS_ASKED}), at the same price.`, 'bookingUpdates', { section: 'send' });
    if (why === 'cancelled') await notify(c.providerId, '🔄', `You dropped delivery #${c.bookingNumber}. It has gone to the next nearest courier.`, 'bookingUpdates', { section: 'deliveries' });
    await askCourier(updated);
    return updated;
  } catch (e) { console.error('[send] passing on:', e.message); return null; }
}

// Messages for the other events of a delivery booking (src/store-orders.js deliveryEvent hands them here).
async function event(c, what) {
  const courier = await db.find('users', u => u.id === c.providerId);
  if (what === 'accepted') {
    try { c = await db.update('contracts', c.id, { delivery: { ...c.delivery, acceptedAt: new Date().toISOString() } }); } catch (e) { /* the timeline is a help */ }
    const d = c.delivery;
    const codeWords = d.kind === 'shopping' ? 'Give the code from Delivery to the courier when your shopping arrives.' : `Give the receiver the 4-digit code shown in Delivery: the courier hands over the ${d.kind === 'parcel' ? 'parcel' : 'goods'} only for that code.`;
    await notify(c.customerId, '🚚', `${courier ? courier.name : 'Your courier'} accepted delivery #${c.bookingNumber} and is on the way to ${d.kind === 'shopping' ? 'do your shopping' : d.pickupPlace}. ${codeWords}`, 'bookingUpdates', { section: 'send' });
    try { await textReceiver(await db.find('contracts', x => x.id === c.id)); } catch (e) { /* best effort */ }
    return;
  }
  const why = what === 'declined' ? `${courier ? firstName(courier.name) : 'The courier'} couldn't take` : what === 'expired' ? 'No courier answered' : 'Trothen closed';
  await notify(c.customerId, '🚚', `${why} delivery #${c.bookingNumber}, and no other courier near you could take it. ${c.payMethod === 'cash' ? 'Nothing was charged.' : 'Everything you paid comes back to you.'} Try again from Delivery in a little while, or choose a bigger vehicle.`, 'bookingUpdates', { section: 'send' });
}

// The receiver hears from Trothen directly (as ride apps text a guest rider):
// who is bringing it, and the code to give at the door. Only when texts are
// set up, only to the number the sender gave with the receiver's agreement,
// and once.
async function textReceiver(c) {
  if (!isSend(c) || c.status !== 'active' || c.delivery.receiverTextedAt) return null;
  const r = c.delivery.receiver || {};
  if (!r.phone || c.delivery.kind === 'shopping') return null;
  const { isSmsConfigured, sendSms } = require('./delivery');
  if (!isSmsConfigured() || (await getSetting('smsAlertsEnabled')) === false) return null;
  const codes = await db.find('deliveryCodes', x => x.contractId === c.id);
  if (!codes) return null;
  const [sender, courier] = await Promise.all([db.find('users', u => u.id === c.customerId), db.find('users', u => u.id === c.providerId)]);
  const to = String(r.phone).replace(/[^\d+]/g, '');
  const body = `Trothen: Hi ${firstName(r.name)}, ${firstName(sender && sender.name)} is sending you a parcel with ${firstName(courier && courier.name)}. When it arrives, check it, then give the code ${codes.dropoffCode}.${c.delivery.cash && c.delivery.payer === 'receiver' ? ` Pay the courier ${await moneyWords(c.amount, sender && sender.country)} in cash.` : ''}`;
  try {
    const res = await sendSms(to.startsWith('+') ? to : '+' + to, body);
    if (res && res.sent) await db.update('contracts', c.id, { delivery: { ...c.delivery, receiverTextedAt: new Date().toISOString() } });
    return res && res.sent;
  } catch (e) { console.error('[send] text to receiver:', e.message); return null; }
}

// The drop-off was recorded. With the receiver's code, the delivery is done:
// the money held is released to the courier (as a ride ends when the rider
// arrives). Without a code it waits for the sender to confirm, or for the team.
async function afterDropoff(c, codeVerified) {
  if (!isSend(c) || c.status !== 'active') return null;
  if (!codeVerified) {
    await notify(c.customerId, '📦', `The courier recorded the drop-off of delivery #${c.bookingNumber} without the receiver's code. Check that it arrived, then press "It arrived" in Delivery, or report a problem.`, 'bookingUpdates', { section: 'send' });
    return null;
  }
  const { completeContractCore } = require('./routes/payments.routes');
  const out = await completeContractCore(c, 0, c.customerId);
  await notify(c.customerId, '✅', `Delivery #${c.bookingNumber} was handed over with the receiver's code. It is complete.`, 'bookingUpdates', { section: 'send' });
  return out.contract;
}

// A shopping run: the receipt and what was spent. The budget not spent goes
// back to the customer at once; the courier is paid back what was spent,
// with the delivery price, when the shopping is handed over.
async function recordReceipt(c, { spentUsd, photoUrls }) {
  const sh = c.delivery.shopping;
  const spent = money(spentUsd);
  const unspent = money(sh.budget - spent);
  const escrow = await db.find('escrowTransactions', e => e.contractId === c.id);
  if (escrow && escrow.status === 'held' && unspent > 0.009) {
    await db.update('escrowTransactions', escrow.id, {
      originalAmount: escrow.originalAmount || escrow.amount, refundedAmount: money((escrow.refundedAmount || 0) + unspent),
      amount: money(escrow.amount - unspent), storeGoodsAmount: spent,
    });
  }
  const updated = await db.update('contracts', c.id, {
    amount: money(c.laborAmount + spent), storeGoodsTotal: spent, refundedAmount: money((c.refundedAmount || 0) + Math.max(0, unspent)),
    delivery: { ...c.delivery, shopping: { ...sh, spent, unspent: Math.max(0, unspent), receiptPhotos: photoUrls, receiptAt: new Date().toISOString() } },
  });
  const country = (await db.find('users', u => u.id === c.customerId) || {}).country;
  await notify(c.customerId, '🧾', `Your courier bought your shopping for ${await moneyWords(spent, country)} and added the receipt to delivery #${c.bookingNumber}.${unspent > 0.009 ? ` The ${await moneyWords(unspent, country)} not spent comes back to you.` : ''}`, 'bookingUpdates', { section: 'send' });
  return updated;
}

// What the sender, or the courier, sees of a delivery.
async function view(c, viewerId) {
  const d = c.delivery;
  const courier = await db.find('users', u => u.id === c.providerId);
  const sender = await db.find('users', u => u.id === c.customerId);
  const h = c.handover || {};
  const isSender = viewerId === c.customerId;
  const codes = isSender && ['awaiting_payment', 'pending_provider_confirmation', 'active'].includes(c.status) && !(h.dropoff && h.dropoff.length) ? await db.find('deliveryCodes', x => x.contractId === c.id) : null;
  const escrow = await db.find('escrowTransactions', e => e.contractId === c.id);
  const local = await so.localOf(courier ? courier.country : sender && sender.country);
  const contact = (u) => (u ? { id: u.id, name: u.name, phone: u.phone ? String(u.phone).trim() : null } : null);
  return {
    id: c.id, number: c.bookingNumber, status: c.status, createdAt: c.createdAt, completedAt: c.completedAt || null,
    kind: d.kind, size: d.size, what: d.items, declaredValueUsd: isSender ? (d.declaredValueUsd || null) : null, // v231: a courier isn't told what a parcel is worth
    timeline: { requested: c.createdAt, accepted: d.acceptedAt || (['active', 'completed'].includes(c.status) ? c.createdAt : null), collected: (h.pickup && h.pickup[0] && h.pickup[0].at) || null, bought: (d.shopping && d.shopping.receiptAt) || null, delivered: (h.dropoff && h.dropoff[0] && h.dropoff[0].at) || c.completedAt || null },
    pickup: { place: d.pickupPlace, location: d.pickupLocation || null, note: d.pickupNote || null },
    dropoff: { address: c.address, location: c.jobLocation || null, landmark: c.landmark || null },
    distanceKm: d.distanceKm, vehicle: d.vehicle,
    receiver: d.receiver ? { name: d.receiver.name, phone: isSender || c.status === 'active' ? d.receiver.phone : null, texted: !!d.receiverTextedAt } : null,
    cash: d.cash === true, payer: d.payer, price: c.laborAmount, fee: c.serviceFee || 0,
    totalPaid: d.cash ? null : money((escrow ? (escrow.originalAmount || escrow.amount) : c.amount) + (c.serviceFee || 0)),
    payInCash: d.cash ? c.amount : null,
    local: local ? { symbol: local.symbol, rate: local.rate, code: local.code } : null,
    shopping: d.kind === 'shopping' ? { list: d.shopping.list, shop: d.shopping.shop || null, budget: d.shopping.budget, spent: d.shopping.spent != null ? d.shopping.spent : null, unspent: d.shopping.unspent != null ? d.shopping.unspent : null, receiptPhotos: d.shopping.receiptPhotos || [], receiptAt: d.shopping.receiptAt || null } : null,
    // v231: the sender sees who is coming once a courier has accepted (not while Trothen is still asking)
    courier: courier && (!isSender || ['active', 'completed', 'disputed'].includes(c.status)) ? { id: courier.id, name: courier.name, vehicle: d.vehicle, plate: (courier.rideDriver && courier.rideDriver.plate) || null, rating: courier.rating || null, jobs: courier.jobs || 0, profilePhotoUrl: courier.profilePhotoUrl || null, initials: courier.initials || null, color: courier.color || null } : null,
    pickupAwayKm: !isSender && courier ? (() => { const at = (courier.rideDriver && courier.rideDriver.lastLocation) || (typeof courier.latitude === 'number' ? { latitude: courier.latitude, longitude: courier.longitude } : null); return at && d.pickupLocation ? so.kmBetween(at, d.pickupLocation) : null; })() : null,
    sender: sender ? { name: isSender ? sender.name : firstName(sender.name) } : null,
    dropoffCode: codes ? codes.dropoffCode : null,
    pickupPhotoAt: (h.pickup && h.pickup[0] && h.pickup[0].at) || null, droppedOffAt: (h.dropoff && h.dropoff[0] && h.dropoff[0].at) || null,
    droppedWithCode: !!(h.dropoff && h.dropoff[0] && h.dropoff[0].codeVerified),
    // v228: where the courier was last seen while carrying it (as a rider sees the driver), for the sender only
    courierAt: isSender && c.status === 'active' ? (() => { const t = (h.trail || []).slice(-1)[0]; return t && t.at && Date.now() - new Date(t.at).getTime() < 15 * 60 * 1000 ? { latitude: t.latitude, longitude: t.longitude, at: t.at } : null; })() : null,
    reviewed: isSender && c.status === 'completed' ? !!(await db.find('reviews', r => r.contractId === c.id)) : null,
    answerBy: c.status === 'pending_provider_confirmation' ? c.providerResponseDeadline : null,
    step: (d.triedIds || []).length || 1, maxSteps: MAX_COURIERS_ASKED,
    contacts: c.status === 'active' ? (isSender ? { courier: contact(courier) } : { sender: contact(sender) }) : null,
    canCancel: ['awaiting_payment', 'pending_provider_confirmation'].includes(c.status) || (c.status === 'active' && !(h.pickup && h.pickup.length) && !(d.shopping && d.shopping.receiptAt)),
    canConfirm: isSender && c.status === 'active' && !!(h.dropoff && h.dropoff.length),
    payment: isSender && c.status === 'awaiting_payment' && escrow ? require('./customer-payments').publicPayment(escrow) : null,
    raw: { id: c.id, service: c.service, status: c.status, handover: c.handover || null, delivery: d, providerId: c.providerId, customerId: c.customerId },
  };
}

module.exports = { SWITCHABLE, SERVICE_NAMES, SOON_WORDS, serviceGate, servicesOff, serviceOff, KINDS, SIZES, SIZE_WORDS, DEFAULT_PROHIBITED, MAX_COURIERS_ASKED, ANSWER_MINUTES, OPEN, settings, onFor, couriersFor, isSend, askCourier, passOn, event, textReceiver, afterDropoff, recordReceipt, view, money };
