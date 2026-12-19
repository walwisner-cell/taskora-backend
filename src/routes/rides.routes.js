// v111: passenger rides (Liberia first). A ride is an ordinary booking
// (so the held money, ratings, receipts and "Report a Problem" all work as
// they already do) with a "ride" record on it: pickup, destination, a trip
// PIN, a share link and a safety log. Rules in plain words:
//  - Only drivers an admin has approved (licence + vehicle checked) are offered.
//  - Rides are on per country, switched by a super admin.
//  - The rider pays up front into escrow; it is released when the rider
//    confirms they arrived. The driver cannot start without the rider's PIN.
const express = require('express');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { nanoid } = require('nanoid');
const db = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { requireCurrentTerms } = require('../terms');
const { notify } = require('../notify');
const { contractStatusLocks } = require('../contract-locks');
const { getSetting, setSetting } = require('../platform-settings');
const { distanceInMiles, isValidCoordinate } = require('../geo-distance');
const ridePass = require('../ride-pass');
const rideFares = require('../ride-fares'); // v142: Trothen's fares by distance and time, per country and vehicle
const { routeTrip } = require('../road-route'); // v142: the real road distance, when a routing service is set

const router = express.Router();
const KM_PER_MILE = 1.609344;
const ROAD_FACTOR = 1.3; // roads are longer than the straight line; fares are estimated on this
const RIDE_VEHICLES = { motorbike: 1, keke: 3, car: 4, van: 8 };
const DOC_KINDS = {
  licence: 'Driver\'s licence',
  registration: 'Vehicle registration',
  vehicle: 'Photo of the vehicle with its plate',
  insurance: 'Insurance or road permit',
  roadworthy: 'Roadworthiness or vehicle inspection certificate',
  police: 'Police clearance certificate',
  selfie: 'Photo of you standing next to the vehicle',
  helmet: 'Photo of the helmet you give to passengers',
};
// v114: which papers a driver must upload can differ by country and by vehicle (a super admin sets the list in
// Admin → Rides). The most specific rule wins: country+vehicle, then country, then vehicle, then everyone.
// With no rule the standard list applies: licence, registration, vehicle photo, and insurance unless switched off.
async function requiredDocs(country, vehicle) {
  const rules = await getSetting('rideDocRules');
  if (Array.isArray(rules) && rules.length) {
    const c = String(country || '').trim().toLowerCase(), v = String(vehicle || '').trim().toLowerCase();
    const hit = (cc, vv) => rules.find(r => r && String(r.country).toLowerCase() === cc && String(r.vehicle).toLowerCase() === vv);
    const r = (c && v && hit(c, v)) || (c && hit(c, '*')) || (v && hit('*', v)) || hit('*', '*');
    if (r && Array.isArray(r.docs)) return r.docs.filter(k => DOC_KINDS[k]);
  }
  return ['licence', 'registration', 'vehicle'].concat((await getSetting('rideRequireInsurance')) === false ? [] : ['insurance']);
}
const DATE_RX = /^\d{4}-\d{2}-\d{2}$/;
const money = (n) => Math.round(Number(n) * 100) / 100;
const today = () => new Date().toISOString().slice(0, 10);
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || 'Rider';
const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const AUTO_MATCH_MAX = 5; // v198: how many drivers an automatic offer goes to, at most
const RATE_DAYS = 7; // v198: a ride can be rated for 7 days after it ends
const OPEN_STATUSES = ['pending_provider_confirmation', 'active', 'pending_agreement', 'awaiting_payment']; // v125: a fare being agreed or paid also counts as open

function kmBetween(a, b) {
  if (!a || !b || !isValidCoordinate(a.latitude, a.longitude) || !isValidCoordinate(b.latitude, b.longitude)) return null;
  return Math.round(distanceInMiles(a.latitude, a.longitude, b.latitude, b.longitude) * KM_PER_MILE * 10) / 10;
}
async function ridesOnFor(country) {
  if (await require('../send').serviceOff('rides')) return false; // v227: Rides switched off: "Coming soon"
  const list = await getSetting('rideEnabledCountries');
  return Array.isArray(list) && list.some(c => sameText(c, country));
}
function isApproved(u) {
  const r = u && u.rideDriver;
  return !!(u && u.role === 'provider' && u.verified === true && u.active !== false && u.onHold !== true && u.acceptingBookings !== false
    && r && r.status === 'approved' && r.licenceExpiry && r.licenceExpiry >= today() && (!r.insuranceExpiry || r.insuranceExpiry >= today()) && (!r.roadworthyExpiry || r.roadworthyExpiry >= today()) && RIDE_VEHICLES[r.vehicle]);
}
function isOnline(u) {
  const r = u && u.rideDriver;
  return !!(isApproved(u) && r.online === true && r.onlineUntil && new Date(r.onlineUntil).getTime() > Date.now());
}
function rates(u) {
  const r = (u && u.rideDriver && u.rideDriver.rates) || {};
  const base = Number(r.baseFee), perKm = Number(r.perKm);
  return { baseFee: Number.isFinite(base) && base > 0 ? money(base) : 1, perKm: Number.isFinite(perKm) && perKm >= 0 ? Math.round(perKm * 10000) / 10000 : 0, isSet: Number.isFinite(base) && base > 0 };
}
function quote(u, straightKm) {
  const r = rates(u);
  return Math.max(1, money(r.baseFee + r.perKm * straightKm * ROAD_FACTOR));
}
async function feeFor(fare) {
  const pct = Number(await getSetting('rideFeePercent'));
  return money(Math.max(0.25, fare * (Number.isFinite(pct) ? pct : 9) / 100));
}
async function notifyAdmins(text) {
  const admins = (await db.filter('users', u => u.role === 'admin' && u.active !== false)).slice(0, 25);
  for (const a of admins) { try { await notify(a.id, '🛵', text, null, { section: 'rides' }); } catch (e) { /* best effort */ } }
}
function publicDriver(u, extra = {}) {
  const r = u.rideDriver || {};
  return { id: u.id, name: u.name, initials: u.initials || null, color: u.color || null, profilePhotoUrl: u.profilePhotoUrl || null, rating: u.rating || null, jobs: u.jobs || 0, vehicle: r.vehicle, make: r.make || null, helmet: r.vehicle === 'motorbike' ? r.helmet === true : null, ...extra };
}

// ── RIDE RULES (the agreement riders and drivers accept before their first ride) ──
const roleKey = (u) => (u && u.role === 'provider' ? 'driver' : 'rider');
// v166: a pro can also book rides, as a rider ("as": "rider"), like an Uber
// driver who rides with the same account.
async function rulesState(u, as) {
  const key = as === 'rider' ? 'rider' : roleKey(u);
  const version = await getSetting('rideRulesVersion');
  const text = await getSetting(key === 'driver' ? 'rideRulesDriver' : 'rideRulesRider');
  const acc = u && u.rideRules && u.rideRules[key];
  return { role: key, version, text, accepted: !!(acc && acc.version === version) };
}
router.get('/rides/rules', requireAuth, async (req, res) => {
  const u = await db.find('users', x => x.id === req.user.sub);
  res.json(await rulesState(u, req.query.as));
});
router.post('/rides/rules/accept', requireAuth, async (req, res) => {
  const u = await db.find('users', x => x.id === req.user.sub);
  const st = await rulesState(u, (req.body || {}).as);
  if (Number((req.body || {}).version) !== st.version) return res.status(409).json({ error: 'The rules changed. Please read them again.', ...st });
  await db.update('users', u.id, { rideRules: { ...(u.rideRules || {}), [st.role]: { version: st.version, at: new Date().toISOString() } } });
  res.json({ ...st, accepted: true });
});
async function needRules(u, res, as) {
  const st = await rulesState(u, as);
  if (st.accepted) return false;
  res.status(403).json({ code: 'ACCEPT_RIDE_RULES', error: 'Please read and accept the Ride Rules first.', ...st });
  return true;
}
// Optional night rule for motorbikes (off unless a super admin switches it on). Liberia is on UTC.
// v165: the night hours are the person's own local hours (their country's
// time zone), not UTC: 20:00 in Lagos or Nairobi is not 20:00 UTC.
async function motorbikeBlockedNow(who) {
  const n = await getSetting('rideMotorbikeNight');
  if (!n || n.enabled !== true) return false;
  let h = new Date().getUTCHours();
  if (who) { try { h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: require('../booking-rules').zoneOf(who) }).format(new Date())); } catch (e) { /* UTC */ } }
  return n.startHour < n.endHour ? (h >= n.startHour && h < n.endHour) : (h >= n.startHour || h < n.endHour);
}
async function nightWords() {
  const n = await getSetting('rideMotorbikeNight') || {};
  const hh = (x) => String(x).padStart(2, '0') + ':00';
  return `Motorbike rides are paused from ${hh(n.startHour)} to ${hh(n.endHour)} (your local time).`;
}

// ── RIDER SIDE ─────────────────────────────────────────────────────────
// v166: riders are customers, and pros too (a pro can book a ride for themselves).
const requireRider = (req, res, next) => (['customer', 'provider'].includes(req.user && req.user.role) ? next() : res.status(403).json({ error: 'Rides are booked from a customer or pro account.' }));
router.get('/rides/config', requireAuth, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  res.json({
    enabledCountries: await getSetting('rideEnabledCountries'),
    availableHere: await ridesOnFor(me && me.country),
    vehicles: RIDE_VEHICLES,
    maxKm: await getSetting('rideMaxKm'),
    answerMinutes: await getSetting('rideAnswerMinutes'),
    payMinutes: Number(await getSetting('ridePayMinutes')) || 5, // v201
    cashEnabled: (await getSetting('rideCashEnabled')) === true,
    autoReleaseHours: await getSetting('rideAutoReleaseHours'),
    waitMinutes: await getSetting('rideWaitMinutes'),
    feePercent: await getSetting('rideFeePercent'),
    docKinds: DOC_KINDS,
    requiredDocs: await requiredDocs(me && me.country),
    motorbikeBlockedNow: await motorbikeBlockedNow(me),
    // set MAP_TILE_URL (and MAP_TILE_ATTRIBUTION) on the server to switch map provider without changing code
    tileUrl: process.env.MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    tileAttribution: process.env.MAP_TILE_ATTRIBUTION || '&copy; OpenStreetMap contributors',
  });
});

const lookupLimiter = rateLimit({ windowMs: 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Please wait a moment.' } });
function readPoint(raw, label) {
  if (!raw || typeof raw !== 'object' || !isValidCoordinate(Number(raw.latitude), Number(raw.longitude)) || (Number(raw.latitude) === 0 && Number(raw.longitude) === 0)) return { error: `${label} isn't a valid position. Please pin it again.` };
  const address = typeof raw.address === 'string' ? raw.address.trim().slice(0, 160) : '';
  // v147: a short note for the driver ("blue gate, I'm in a red shirt"). Phone numbers and emails are taken out: those are shared through the app once the ride is on.
  const note = typeof raw.note === 'string' ? require('../contact-scrub').scrub(raw.note.trim().slice(0, 140)) : '';
  // v172: how exact the rider's GPS was when the pin was set, so the driver is told when a pin may be off.
  const acc = Math.round(Number(raw.accuracyM));
  const accuracyM = Number.isFinite(acc) && acc >= 1 && acc <= 50000 ? acc : null;
  return { point: { latitude: Math.round(Number(raw.latitude) * 1e6) / 1e6, longitude: Math.round(Number(raw.longitude) * 1e6) / 1e6, address: address || label, ...(note ? { note } : {}), ...(accuracyM ? { accuracyM } : {}) } };
}

// v166: a trip longer than rides can go is nearly always a pin in the wrong
// place: a laptop's "Use my location" guessed from the internet connection
// (often another town or another country), or a place found by name in
// another country. Say how far it is, where each pin really is, and which
// one is outside the rider's country, so they can see what to fix.
async function tooFarAnswer(me, pickup, drop, km, maxKm) {
  const pn = require('../place-name'), dw = (k) => require('../store-orders').distWords(k, me.country);
  const timeout = new Promise(r => setTimeout(() => r([null, null]), 6000));
  const [a, b] = await Promise.race([Promise.all([pn.describe(pickup), pn.describe(drop)]), timeout]);
  const words = (w) => (w && (w.address || w.near)) || '';
  const cc = pn.countryCode(me.country);
  const countryOf = (w) => String((w && w.address) || '').split(', ').pop() || w.cc; // the map's own name for it
  const outA = !!(cc && a && a.cc && a.cc !== cc), outB = !!(cc && b && b.cc && b.cc !== cc);
  const wrong = outA && !outB ? 'pickup' : outB && !outA ? 'dropoff' : null;
  const parts = [`This trip is about ${dw(km)}. Rides can be up to about ${dw(maxKm)}.`];
  if (words(a) || words(b)) parts.push(`The pick-up pin is at ${words(a) || 'a place we could not name'}, and the destination at ${words(b) || 'a place we could not name'}.`);
  if (outA) parts.push(`The pick-up pin is in ${countryOf(a)}, not ${me.country}.`);
  if (outB) parts.push(`The destination is in ${countryOf(b)}, not ${me.country}.`);
  parts.push(wrong === 'pickup' || (!wrong && !outB)
    ? 'If that is not where you are, your device guessed your location wrongly (laptops often do). Search the pick-up place by name, or choose it on the map.'
    : 'Search the destination again by name, or choose it on the map.');
  return { code: 'TRIP_TOO_FAR', error: parts.join(' '), tooFar: { km: Math.round(km * 10) / 10, maxKm, pickup: words(a), dropoff: words(b), wrong } };
}

// GET /api/rides/drivers?pLat=&pLng=&dLat=&dLng=&passengers=
router.get('/rides/drivers', requireAuth, requireRider, lookupLimiter, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  if (!(await ridesOnFor(me && me.country))) return res.json({ available: false, drivers: [], error: 'Rides are not available in your country yet.' });
  const q = req.query;
  const pickup = { latitude: Number(q.pLat), longitude: Number(q.pLng) }, drop = { latitude: Number(q.dLat), longitude: Number(q.dLng) };
  const passengers = Math.max(1, Math.min(8, parseInt(q.passengers, 10) || 1));
  if (!isValidCoordinate(pickup.latitude, pickup.longitude)) return res.status(400).json({ error: 'Pin where you are being picked up.' });
  // v197: Walter: "a customer can just hit find drivers near me and they can see a live map of drivers
  // around them". Where you are going is now optional. Without it, the drivers near you are shown
  // (each to about 300 m, never the exact spot) and you offer a fare, which the driver accepts or
  // answers with another (as inDrive and Yango do in West Africa).
  const open = q.dLat === undefined || q.dLat === '' || !isValidCoordinate(drop.latitude, drop.longitude);
  const km = open ? 0 : kmBetween(pickup, drop);
  if (km === null) return res.status(400).json({ error: 'Pin where you are being picked up and where you are going.' });
  const maxKm = await getSetting('rideMaxKm'), searchKm = await getSetting('rideSearchKm');
  // v142: the trip by road (distance and minutes), worked out once per kind of vehicle
  const trips = {}; const tripFor = async (v) => trips[v] || (trips[v] = open ? { km: 1, minutes: 5, source: 'open' } : await routeTrip(pickup, drop, v));
  const carTrip = await tripFor('car');
  if (!open && carTrip.km > maxKm) return res.status(400).json(await tooFarAnswer(me, pickup, drop, carTrip.km, maxKm));
  const fareTable = await rideFares.tableFor(me.country), rateRows = await db.all('exchangeRates');
  const noBikes = await motorbikeBlockedNow(me);
  const cashOn = (await getSetting('rideCashEnabled')) === true;
  const busyIds = new Set((await db.filter('contracts', c => c.ride && OPEN_STATUSES.includes(c.status))).map(c => c.providerId)); // a driver with a ride open is not offered another
  for (const t of await openSharedTrips()) busyIds.add(t.driverId); // v202: a driver offering shared seats is listed as a shared trip, not for private rides
  const all = (await db.filter('users', u => isOnline(u) && !busyIds.has(u.id) && u.id !== me.id && sameText(u.country, me.country) && RIDE_VEHICLES[u.rideDriver.vehicle] >= passengers && !(noBikes && u.rideDriver.vehicle === 'motorbike')));
  const rows = [];
  for (const u of all) {
    const loc = u.rideDriver.lastLocation;
    const away = loc ? kmBetween(loc, pickup) : null;
    if (away === null || away > searchKm) continue;
    const f = await rideFares.fareFor(u, await tripFor(u.rideDriver.vehicle), { table: fareTable, rateRows });
    // v166: roughly where each driver is (to about 300 m), for the cars on the rider's map,
    // and how many minutes away, as ride apps show. Never the exact spot.
    const near = { latitude: Math.round(loc.latitude / 0.003) * 0.003, longitude: Math.round(loc.longitude / 0.003) * 0.003 };
    const etaMin = Math.max(2, Math.round(away * 1.3 / (require('../road-route').CITY_KMH[u.rideDriver.vehicle] || 20) * 60));
    if (open) { rows.push({ ...publicDriver(u), near, etaMin, awayKm: away, fare: null, fareLocal: null, minOffer: (await rideFares.offerFloor(u.country, f.fare)) || 0.25, currency: f.currency, symbol: f.symbol, rate: f.local != null && f.fare ? f.local / f.fare : null, seats: RIDE_VEHICLES[u.rideDriver.vehicle], cashOk: cashOn && u.rideDriver.acceptsCash === true }); continue; }
    rows.push({ ...publicDriver(u), near, etaMin, awayKm: away, fare: f.fare, fareLocal: f.local, currency: f.currency, symbol: f.symbol, trothenFare: f.proposed, trothenFareLocal: f.proposedLocal, fareAdjust: f.adjust, fareSource: f.source, seats: RIDE_VEHICLES[u.rideDriver.vehicle], cashOk: cashOn && u.rideDriver.acceptsCash === true && (await require('../tokens').cashReady(u, f.fare, { ride: true })).ok });
  }
  rows.sort((a, b) => a.awayKm - b.awayKm || (b.rating || 0) - (a.rating || 0));
  const po = await require('../customer-payments').optionsFor(me.country);
  // v142: Trothen's fare for each kind of vehicle, so the rider sees the going rate even before choosing
  const trothenFares = {};
  if (fareTable) for (const v of Object.keys(fareTable.vehicles || {})) { if (RIDE_VEHICLES[v] < passengers || (noBikes && v === 'motorbike')) continue; const f = await rideFares.fareFor({ country: me.country, rideDriver: { vehicle: v } }, await tripFor(v), { table: fareTable, rateRows }); trothenFares[v] = { fare: f.proposed, local: f.proposedLocal, currency: f.currency, symbol: f.symbol, minutes: (await tripFor(v)).minutes }; }
  const shared = await sharedNear(me, pickup, open ? null : drop, passengers, noBikes); // v202
  if (open) {
    const po2 = await require('../customer-payments').optionsFor(me.country);
    return res.json({ shared, available: true, open: true, tripKm: null, tripMinutes: null, trothenFares: {}, feePercent: await getSetting('rideFeePercent'), appPay: ['card', 'simulated'].includes(po2.protectedMode), payMode: po2.protectedMode, drivers: rows.slice(0, 30) });
  }
  res.json({ shared, available: true, tripKm: carTrip.km, tripMinutes: carTrip.minutes, routeSource: carTrip.source, trothenFares, offerFloorPercent: fareTable ? (Number.isFinite(Number(fareTable.offerFloor)) ? Number(fareTable.offerFloor) : 70) : null, drivers: rows.slice(0, 10), feePercent: await getSetting('rideFeePercent'), appPay: ['card', 'simulated'].includes(po.protectedMode), payMode: po.protectedMode }); // v125
});

const bookInFlight = new Set();
// v168: two riders choosing the same driver at the same moment could both get
// him (each checked he was free before the other's request was saved). Only
// one booking per driver is now processed at a time; the second rider is asked to choose another.
const driverInFlight = new Set();
// A rider can ask for a few rides an hour, not dozens (stops spamming drivers).
const requestLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 8, skipFailedRequests: true, keyGenerator: (req) => (req.user && req.user.sub) || 'anon', validate: false, standardHeaders: true, legacyHeaders: false, message: { error: 'You have asked for several rides in the last hour. Please wait a little before trying again.' } });
// v197: the nearest available driver for an offer (not busy with another ride or offer, right
// vehicle and seats, within the search distance, and the offer at least that driver's lowest fare).
async function nearestFor(me, pickup, { passengers = 1, vehicle = null, offerUsd = 0, cash = false, skip = [] }) {
  const searchKm = await getSetting('rideSearchKm');
  const noBikes = await motorbikeBlockedNow(me);
  const cashOn = (await getSetting('rideCashEnabled')) === true;
  const busyIds = new Set((await db.filter('contracts', c => c.ride && OPEN_STATUSES.includes(c.status))).map(c => c.providerId));
  for (const t of await openSharedTrips()) busyIds.add(t.driverId); // v202
  const all = await db.filter('users', u => isOnline(u) && !busyIds.has(u.id) && !skip.includes(u.id) && u.id !== me.id && sameText(u.country, me.country)
    && RIDE_VEHICLES[u.rideDriver.vehicle] >= passengers && !(noBikes && u.rideDriver.vehicle === 'motorbike') && (!vehicle || u.rideDriver.vehicle === vehicle)
    && (!cash || (cashOn && u.rideDriver.acceptsCash === true)));
  const rows = [];
  for (const u of all) {
    const loc = u.rideDriver.lastLocation; const away = loc ? kmBetween(loc, pickup) : null;
    if (away === null || away > searchKm) continue;
    const f = await rideFares.fareFor(u, { km: 1, minutes: 5, source: 'open' });
    const floor = (await rideFares.offerFloor(u.country, f.fare)) || 0.25;
    if (offerUsd + 0.009 < floor) continue;
    rows.push({ u, away });
  }
  rows.sort((a, b) => a.away - b.away || ((b.u.rating || 0) - (a.u.rating || 0)));
  return rows.length ? rows[0].u : null;
}
// v197: an automatic offer the driver declined, or didn't answer in time, goes on to the next nearest
// available driver: at most 5 drivers and 20 minutes in all; then the rider is told. Called when an
// offer is declined (marketplace.routes) or expires (booking-scheduler).
async function passOnAutoMatch(old) {
  try {
    const am = old && old.ride && old.ride.autoMatch;
    if (!am || old.ride.dropoff) return null;
    const me = await db.find('users', u => u.id === old.customerId); if (!me) return null;
    const last = Array.isArray(old.negotiation) && old.negotiation.length ? old.negotiation.filter(n => n.by === 'customer').pop() : null;
    const offerUsd = last ? Number(last.amount) : Number(old.amount);
    const tooLong = Date.now() - new Date(am.since || old.createdAt).getTime() > 20 * 60 * 1000;
    // v200: the rider offered in their own money (L$ in Liberia): the messages say it the same way
    const fl = old.ride.fare && Number(old.ride.fare.local), du = Number(old.driverFare || old.amount);
    const sym = require('../currency-data').currencyForCountry(me.country).symbol;
    const said = (usd) => (fl > 0 && du > 0 && sym && sym !== '$' ? `${sym}${Math.round(usd * fl / du).toLocaleString('en-US')}` : `$${usd.toFixed(2)}`);
    const next = am.tried.length >= AUTO_MATCH_MAX || tooLong ? null : await nearestFor(me, old.ride.pickup, { passengers: old.ride.passengers || 1, vehicle: am.vehicle, offerUsd, cash: old.ride.cash === true, skip: am.tried });
    if (!next) {
      await notify(old.customerId, '🛵', `No driver took your offer of ${said(offerUsd)} for a ride from ${old.ride.pickup.address}. Open Rides to try again: a higher offer, or a little later.`, 'bookingUpdates', { section: 'rides' });
      return null;
    }
    const { generateBookingNumber } = require('./marketplace.routes');
    const minutes = Number(await getSetting('rideAnswerMinutes')) || 5;
    const now = new Date().toISOString();
    const c = {
      ...old, id: `ct_${nanoid(10)}`, bookingNumber: await generateBookingNumber(), providerId: next.id,
      status: 'pending_agreement', waitingOn: 'provider', negotiation: [{ by: 'customer', amount: offerUsd, note: null, at: now }],
      amount: offerUsd, laborAmount: offerUsd, providerResponseDeadline: new Date(Date.now() + minutes * 60 * 1000).toISOString(), createdAt: now,
      ride: { ...old.ride, vehicle: next.rideDriver.vehicle, plate: next.rideDriver.plate, pin: String(crypto.randomInt(1000, 10000)), pinAttempts: 0, shareToken: nanoid(24), live: null,
        autoMatch: { ...am, tried: [...am.tried, next.id] } },
    };
    delete c.declinedAt; delete c.cancelledAt; delete c.updatedAt;
    await db.insert('contracts', c);
    await notify(next.id, '💬', `Ride request #${c.bookingNumber}, pick-up at ${c.ride.pickup.address}. The rider will tell you where they are going. They offer $${offerUsd.toFixed(2)}${c.ride.cash ? ', paid in CASH' : ''}. Accept it, suggest a fare, or decline within ${minutes} minutes.`, 'bookingUpdates', { section: 'rides' });
    await notify(old.customerId, '🔄', `The driver couldn't take your ride, so Trothen sent your offer to the next nearest driver, ${firstName(next.name)} (driver ${am.tried.length + 1} of up to ${AUTO_MATCH_MAX}).`, 'bookingUpdates', { section: 'rides' });
    return c;
  } catch (e) { console.error('[rides] passing an offer on:', e.message); return null; }
}

router.post('/rides', requireAuth, requireRider, requireCurrentTerms, requestLimiter, async (req, res) => {
  const b = req.body || {};
  const me = await db.find('users', u => u.id === req.user.sub);
  if (!me || me.verified !== true) return res.status(403).json({ code: 'VERIFY_IDENTITY', error: 'Please verify your identity first. For everyone\'s safety, rides are for ID-verified riders.' });
  if (me.onHold) return res.status(403).json({ error: 'Your account is temporarily paused pending a quick review.' });
  if (me.rideBlockedUntil && new Date(me.rideBlockedUntil) > new Date()) return res.status(403).json({ code: 'RIDES_PAUSED', next: { action: 'contact_support', label: 'Contact support' }, error: `Ride requests are paused on your account until ${String(me.rideBlockedUntil).slice(0, 10)} because several drivers waited for you and you did not show up.` });
  if (!(await ridesOnFor(me.country))) return res.status(400).json({ error: 'Rides are not available in your country yet.' });
  if (await needRules(me, res, 'rider')) return;
  if (bookInFlight.has(me.id)) return res.status(409).json({ error: 'Your ride request is already being processed. Please wait a moment.' });
  bookInFlight.add(me.id);
  let lockedDriver = null;
  try {
    // v197: where you are going may be left out; then the rider offers the fare and agrees the trip with the driver
    const openTrip = b.dropoff === undefined || b.dropoff === null || b.dropoff === '';
    const pk = readPoint(b.pickup, 'Pickup'), dp = openTrip ? { point: null } : readPoint(b.dropoff, 'Destination');
    if (pk.error || dp.error) return res.status(400).json({ error: pk.error || dp.error });
    if (openTrip && b.sharedTripId) return res.status(400).json({ code: 'SHARED_DROP', error: 'Say where you are getting off (on the driver\'s way), to book a shared seat.' }); // v202
    if (openTrip && (b.offerFare === undefined || b.offerFare === null || b.offerFare === '')) return res.status(400).json({ code: 'OFFER_NEEDED', error: 'You haven\'t said where you are going, so offer the driver a fare. The driver accepts it or suggests another.' });
    const passengers = parseInt(b.passengers, 10) || 1;
    if (passengers < 1 || passengers > 8) return res.status(400).json({ error: 'Passengers must be between 1 and 8.' });
    // v198: Walter: "what if I am booking a ride for another person". As in Uber and Bolt: the rider's
    // name and phone, with the booker confirming the rider agreed. The ride stays on the booker's account
    // (they pay and answer for it); the driver sees the rider's name and can call them.
    let guest = null;
    if (b.forOther != null) {
      const g = b.forOther || {};
      const nm = require('../validators').cleanPersonName(g.name, { label: 'The rider\'s name', max: 60 });
      if (nm.error) return res.status(400).json({ code: 'GUEST_NAME', error: nm.error });
      const ph = String(g.phone || '').replace(/[\s().-]/g, '');
      if (!/^\+?\d{7,15}$/.test(ph)) return res.status(400).json({ code: 'GUEST_PHONE', error: 'Type the rider\'s phone number, so the driver can call them (for example +231 77 123 4567).' });
      if (g.agreed !== true) return res.status(400).json({ code: 'GUEST_AGREED', error: 'Please confirm the rider agreed to you booking for them, sharing their number with the driver, and Trothen texting them the trip details.' });
      guest = { name: nm.value, phone: ph };
    }
    const fromWho = guest ? `${firstName(me.name)}, for ${firstName(guest.name)}` : firstName(me.name);
    // v197: "Send to the nearest driver": Trothen picks the nearest available driver who can take
    // this offer; if that driver declines or doesn't answer, the offer goes on to the next (autoMatch).
    const autoMatch = b.autoMatch === true && openTrip;
    if (autoMatch) {
      const pick = await nearestFor(me, pk.point, { passengers, vehicle: b.vehicle, offerUsd: Number(b.offerFare), cash: b.payment === 'cash', skip: [] });
      if (!pick) return res.status(400).json({ code: 'NO_DRIVER', error: 'No available driver near you can take this offer right now. Try a little more, or wait a minute and try again.' });
      b.driverId = pick.id;
    }
    // v202: a seat (or seats) on a driver's shared trip
    let seatTrip = null;
    if (b.sharedTripId) {
      seatTrip = (await openSharedTrips()).find(t => t.id === String(b.sharedTripId));
      if (!seatTrip) return res.status(400).json({ code: 'SHARED_GONE', error: 'That shared trip has closed. Choose another, or book a ride of your own.' });
      b.driverId = seatTrip.driverId;
    }
    const driver = await db.find('users', u => u.id === b.driverId && u.role === 'provider');
    if (!driver || !isOnline(driver) || driver.id === me.id || !sameText(driver.country, me.country) || RIDE_VEHICLES[driver.rideDriver.vehicle] < passengers) {
      return res.status(400).json({ code: 'PICK_DRIVER', error: 'That driver isn\'t available any more. Choose another from the list.' });
    }
    if (driverInFlight.has(driver.id)) return seatTrip ? res.status(409).json({ code: 'TRY_AGAIN', error: 'Another rider is booking a seat on this trip at this moment. Try again in a few seconds.' }) : res.status(400).json({ code: 'PICK_DRIVER', error: 'That driver has just taken another ride. Choose another from the list.' }); // v203: a shared trip takes one booking at a time
    driverInFlight.add(driver.id); lockedDriver = driver.id;
    if (seatTrip) {
      if (openTrip) return res.status(400).json({ code: 'SHARED_DROP', error: 'Say where you are getting off, on the way: ' + SR.routeWords(seatTrip) + '.' });
      if (b.offerFare != null && b.offerFare !== '') return res.status(400).json({ error: 'A shared seat has a set price per seat.' });
      const left = seatTrip.seats - await seatsTaken(seatTrip.id);
      if (passengers > left) return res.status(400).json({ code: 'SEATS_GONE', left, error: left > 0 ? `Only ${left} seat${left === 1 ? '' : 's'} left on this trip.` : 'This shared trip is full now. Choose another.' });
      const onWay = seatTrip.route ? SR.onRoute(seatTrip, pk.point, dp.point, driver.rideDriver && driver.rideDriver.lastLocation) : onTheWay(seatTrip, pk.point, dp.point);
      if (!onWay) return res.status(400).json({ code: 'NOT_ON_THE_WAY', error: seatTrip.route ? `This driver runs ${SR.routeWords(seatTrip)}. Your pick-up and drop-off must both be on that route, in that direction. Choose another, or book a ride of your own.` : `This driver is heading to ${seatTrip.to.address}. Your trip isn't on the way. Choose another, or book a ride of your own.` });
    } else {
      if (await db.find('contracts', c => c.providerId === driver.id && c.ride && OPEN_STATUSES.includes(c.status))) return res.status(400).json({ code: 'PICK_DRIVER', error: 'That driver has just taken another ride. Choose another from the list.' });
      if ((await openSharedTrips()).some(t => t.driverId === driver.id)) return res.status(400).json({ code: 'PICK_DRIVER', error: 'That driver is giving shared rides now. Book a seat on their shared trip, or choose another driver.' });
    }
    if (driver.rideDriver.vehicle === 'motorbike' && await motorbikeBlockedNow(me)) return res.status(400).json({ error: `${await nightWords()} Choose another vehicle.` });
    const maxKm = await getSetting('rideMaxKm');
    const km = openTrip ? null : kmBetween(pk.point, dp.point);
    if (!openTrip && km === null) return res.status(400).json({ error: `Rides can be up to about ${require('../store-orders').distWords(maxKm, me.country)}.` });
    if (!openTrip && km < 0.1) return res.status(400).json({ error: 'The pickup and the destination are the same place.' });
    // v142: the fare from the road distance and time: Trothen's fare for this vehicle (within the driver's band), or the driver's own rates where no fare table is set
    // v197: with no destination, the fare of a short trip (1 km) sets the lowest offer allowed
    const trip = openTrip ? { km: null, minutes: null, source: 'open' } : await routeTrip(pk.point, dp.point, driver.rideDriver.vehicle);
    if (!openTrip && trip.km > maxKm) return res.status(400).json(await tooFarAnswer(me, pk.point, dp.point, trip.km, maxKm));
    const priced = seatTrip ? seatPrice(seatTrip, passengers) : await rideFares.fareFor(driver, openTrip ? { km: 1, minutes: 5, source: 'open' } : trip);
    const fare = priced.fare;
    const local = (usd, l) => (priced.local != null ? ` (${priced.symbol}${Math.round(l != null ? l : usd * priced.rate).toLocaleString('en-US')})` : '');
    // v125: the rider can offer their own fare instead (the driver accepts, suggests another, or declines).
    const offerRaw = b.offerFare;
    const offerFare = offerRaw === undefined || offerRaw === null || offerRaw === '' ? null : money(Number(offerRaw));
    if (offerFare !== null && !(offerFare >= 0.25 && offerFare <= 100000)) return res.status(400).json({ error: 'Offer a fare of at least $0.25.' }); // v142: short rides in L$ can be under $1
    const isOffer = offerFare !== null && (openTrip || Math.abs(offerFare - fare) > 0.009);
    if (isOffer) { // v142: an offer can't be far below the fare
      const floor = await rideFares.offerFloor(driver.country, fare);
      if (floor != null && offerFare < floor) return res.status(400).json({ code: 'OFFER_TOO_LOW', floor, error: `Offer at least $${floor.toFixed(2)}${local(floor)} for this trip. Lower offers aren't fair to drivers.` });
    }
    if (!isOffer && (b.expectedFare === undefined || Math.abs(Number(b.expectedFare) - fare) > 0.009)) {
      return res.status(409).json({ code: 'PRICE_CHANGED', fare, error: `${driver.name}'s fare for this trip is now $${fare.toFixed(2)}. Check it and approve again.` });
    }
    // v113: cash rides. Allowed when a super admin has switched cash on and the driver takes cash.
    // v148: Trothen's commission comes from the driver's tokens when they accept (as Bolt, Uber and
    // SafeBoda take it from the driver's balance); a driver with a Driver Pass pays none per ride.
    const cash = b.payment === 'cash';
    const cashCheck = cash ? await require('../tokens').cashReady(driver, fare, { ride: true }) : null;
    if (cash && cashCheck && !cashCheck.ok) await require('../tokens').nudgeCashNotReady(driver, cashCheck, fare);
    if (cash && !((await getSetting('rideCashEnabled')) === true && driver.rideDriver.acceptsCash === true && cashCheck.ok)) {
      return res.status(400).json({ code: 'CASH_NOT_AVAILABLE', error: 'This driver does not take cash rides right now. Pay in the app, or choose another driver.' });
    }
    // v125: paying in the app is a real card payment (or a test payment on a test site). A ride can't wait
    // for a payment code to be checked by hand, so codes aren't used for rides.
    const custPay = require('../customer-payments');
    const po = await custPay.optionsFor(me.country);
    if (!cash && !['card', 'simulated'].includes(po.protectedMode)) {
      return res.status(400).json({ code: 'APP_PAY_UNAVAILABLE', error: 'Paying for rides in the app isn\'t available in your country yet. Choose a driver who takes cash.' });
    }
    // One open ride at a time per rider: stops stacking requests on many drivers.
    const open = await db.find('contracts', c => c.customerId === me.id && c.ride && OPEN_STATUSES.includes(c.status));
    if (open) return res.status(409).json({ code: 'RIDE_OPEN', next: { action: 'section', section: 'rides', label: 'Open my rides' }, error: 'You already have a ride in progress or waiting for a driver. Finish or cancel it first.' });
    const { generateBookingNumber, fundEscrowForContract } = require('./marketplace.routes');
    const minutes = await getSetting('rideAnswerMinutes');
    const contract = {
      id: `ct_${nanoid(10)}`, bookingNumber: await generateBookingNumber(),
      customerId: me.id, providerId: driver.id,
      service: (seatTrip ? `Shared ride (${passengers} seat${passengers === 1 ? '' : 's'}): ${pk.point.address} to ${dp.point.address}` : openTrip ? `Ride: from ${pk.point.address} (destination agreed with the driver)` : `Ride: ${pk.point.address} to ${dp.point.address}`).slice(0, 200),
      date: today(), time: 'Ride now', address: openTrip ? pk.point.address : dp.point.address,
      jobLocation: { latitude: pk.point.latitude, longitude: pk.point.longitude, accuracyM: null, source: 'map', capturedAt: new Date().toISOString() },
      landmark: null,
      amount: isOffer ? offerFare : fare, serviceFee: cash ? 0 : await feeFor(isOffer ? offerFare : fare), laborAmount: isOffer ? offerFare : fare,
      payMethod: cash ? 'cash' : 'protected', driverFare: fare, // v125
      storeItems: [], storeGoodsTotal: 0, goodsOnly: false, materialsCost: null, storeStockHeld: false,
      loyaltyPointsRedeemed: 0, materialsAdvance: 0, materialsOnHand: null, photoUrls: [],
      status: isOffer ? 'pending_agreement' : 'pending_provider_confirmation', signedAt: null,
      ...(isOffer ? { negotiation: [{ by: 'customer', amount: offerFare, note: null, at: new Date().toISOString() }], waitingOn: 'provider' } : {}), // v125
      payCurrency: b.payCurrency === 'local' ? 'local' : 'usd',
      providerResponseDeadline: new Date(Date.now() + minutes * 60 * 1000).toISOString(),
      createdAt: new Date().toISOString(),
      ride: {
        pickup: pk.point, dropoff: dp.point, km: trip.km, minutes: trip.minutes, passengers,
        fare: { source: priced.source, local: priced.local, currency: priced.currency, trothenFare: priced.proposed, trothenFareLocal: priced.proposedLocal, adjust: priced.adjust, ...priced.detail }, // v142: how the fare was worked out
        vehicle: driver.rideDriver.vehicle, plate: driver.rideDriver.plate,
        pin: String(crypto.randomInt(1000, 10000)), pinAttempts: 0, pinLockedUntil: null,
        cash, shareToken: nanoid(24), startedAt: null, endedAt: null, driverArrivedAt: null, live: null, sos: [],
        ...(autoMatch ? { autoMatch: { tried: [driver.id], vehicle: b.vehicle || null, since: new Date().toISOString() } } : {}),
        ...(guest ? { guest } : {}),
        ...(seatTrip ? { shared: { tripId: seatTrip.id, seats: passengers, to: seatTrip.to } } : {}), // v202
      },
    };
    // v125: with card payments the rider pays first; the driver is asked once the payment is confirmed.
    if (!cash && !isOffer && po.protectedMode === 'card') { contract.statusAfterPayment = 'pending_provider_confirmation'; contract.status = 'awaiting_payment'; }
    let escrow = null;
    if (!cash && !isOffer) try {
      escrow = await fundEscrowForContract(contract, me.id, contract.payCurrency);
      if (escrow && escrow.status === 'awaiting_payment' && contract.status !== 'awaiting_payment') { contract.statusAfterPayment = contract.status; contract.status = 'awaiting_payment'; } // v147: waiting for the wallet PIN
    }
    catch (e) {
      console.error('[ride] payment failed:', e.message);
      return res.status(402).json({ code: 'PAYMENT_FAILED', error: 'Your payment could not be started, so you were not charged and no ride was requested. Please try again.' });
    }
    await db.insert('contracts', contract);
    if (seatTrip && contract.status === 'pending_provider_confirmation') await notify(driver.id, '👥', `Shared ride: ${fromWho} asks for ${passengers} seat${passengers === 1 ? '' : 's'} (#${contract.bookingNumber}), from ${pk.point.address} to ${dp.point.address}, $${fare.toFixed(2)}${local(fare, priced.local)}${cash ? ' in cash' : ''}. Accept or decline on the Rides page.`, 'bookingUpdates', { section: 'rides' });
    else if (contract.status === 'pending_provider_confirmation') await notify(driver.id, '🛵', `Ride request #${contract.bookingNumber} from ${fromWho}: ${pk.point.address} to ${dp.point.address} (about ${require('../store-orders').distWords(contract.ride.km, driver.country)}, $${fare.toFixed(2)}${local(fare, priced.local)}${cash ? ', the rider pays you in CASH' : ''}). Answer within ${minutes} minutes.`, 'bookingUpdates', { section: 'rides' });
    else if (isOffer && openTrip) await notify(driver.id, '💬', `Ride request #${contract.bookingNumber} from ${fromWho}, pick-up at ${pk.point.address}. The rider will tell you where they are going. They offer $${offerFare.toFixed(2)}${local(offerFare)}${cash ? ', paid in CASH' : ''}. Accept it, suggest a fare, or decline within ${minutes} minutes.`, 'bookingUpdates', { section: 'rides' });
    else if (isOffer) await notify(driver.id, '💬', `Ride request #${contract.bookingNumber} from ${fromWho}: ${pk.point.address} to ${dp.point.address} (about ${require('../store-orders').distWords(contract.ride.km, driver.country)}). The rider offers $${offerFare.toFixed(2)}${local(offerFare)} (your fare is $${fare.toFixed(2)}${local(fare, priced.local)})${cash ? ', paid in CASH' : ''}. Accept it, suggest a fare, or decline within ${minutes} minutes.`, 'bookingUpdates', { section: 'rides' });
    places.noteUse(me, pk.point); places.noteUse(me, dp.point); // v147: named places riders use become suggestions for the team
    res.status(201).json({ ride: await rideView(contract, me.id), payment: escrow ? custPay.publicPayment(escrow) : null });
  } finally {
    bookInFlight.delete(me.id);
    if (lockedDriver) driverInFlight.delete(lockedDriver);
  }
});

// What each person is allowed to see of a ride.
async function rideView(c, viewerId) {
  const r = c.ride || {};
  const isRider = c.customerId === viewerId;
  const driver = await db.find('users', u => u.id === c.providerId);
  const rider = await db.find('users', u => u.id === c.customerId);
  const accepted = c.status === 'active' || c.status === 'completed';
  const waitMin = Number(await getSetting('rideWaitMinutes')) || 10, autoHrs = Number(await getSetting('rideAutoReleaseHours')) || 0;
  let live = c.status === 'active' && r.live && (Date.now() - new Date(r.live.at).getTime()) < 10 * 60 * 1000 ? r.live : null;
  // v171: Walter: "the customer was not seeing the map to see the driver
  // coming". When the driver's phone isn't sending its position during the
  // ride (location blocked, page closed), the rider still sees where the
  // driver last was (from going online), marked as approximate with its age,
  // rather than nothing.
  let approx = false;
  const dl = driver && driver.rideDriver && driver.rideDriver.lastLocation;
  if (!live && c.status === 'active' && !r.startedAt && dl && Number.isFinite(dl.latitude) && dl.at && Date.now() - new Date(dl.at).getTime() < 30 * 60 * 1000) { live = { latitude: dl.latitude, longitude: dl.longitude, at: dl.at, accuracyM: dl.accuracyM || null }; approx = true; }
  // v198: what the request card and the rating need
  const asking = ['pending_provider_confirmation', 'pending_agreement'].includes(c.status);
  const pickupAwayKm = !isRider && asking && dl && dl.at && Date.now() - new Date(dl.at).getTime() < 30 * 60 * 1000 ? kmBetween(dl, r.pickup) : null;
  const review = isRider && c.status === 'completed' ? await db.find('reviews', x => x.contractId === c.id) : null;
  const doneAt = r.endedAt || c.completedAt || c.updatedAt || c.createdAt;
  return {
    id: c.id, number: c.bookingNumber, status: c.status, createdAt: c.createdAt, role: isRider ? 'rider' : 'driver',
    pickupAwayKm,
    agreedAt: c.agreedAt || null, // v201
    shared: r.shared ? { seats: r.shared.seats, to: r.shared.to && r.shared.to.address, tripId: r.shared.tripId } : null, // v202
    autoMatch: isRider && r.autoMatch && Array.isArray(r.autoMatch.tried) ? { step: r.autoMatch.tried.length, max: AUTO_MATCH_MAX } : null,
    myStars: review ? review.stars : null,
    canRate: isRider && c.status === 'completed' && !review && Date.now() - new Date(doneAt).getTime() < RATE_DAYS * 86400000,
    answerBy: ['pending_provider_confirmation', 'pending_agreement'].includes(c.status) ? c.providerResponseDeadline : null,
    // v125: agreeing the fare, and paying for it
    negotiation: c.status === 'pending_agreement' ? (Array.isArray(c.negotiation) && c.negotiation.length ? c.negotiation : [{ by: 'customer', amount: c.amount, at: c.createdAt }]) : null,
    waitingOn: c.status === 'pending_agreement' ? (c.waitingOn || 'provider') : null,
    driverFare: c.driverFare || null,
    local: r.fare && r.fare.local != null && c.driverFare ? { per: c.driverFare / r.fare.local, symbol: require('../currency-data').currencyForCountry(driver && driver.country).symbol || r.fare.currency, currency: r.fare.currency } : null, // v142: to show and type fares in local money
    payDueAt: c.status === 'awaiting_payment' ? (c.paymentDueAt || null) : null,
    pickup: r.pickup, dropoff: r.dropoff, km: r.km, passengers: r.passengers,
    fare: c.amount, fee: c.serviceFee, totalPaid: money((c.amount || 0) + (c.serviceFee || 0)), cash: r.cash === true, payInCash: r.cash === true ? c.amount : null,
    // the PIN is for the rider only, and only until the trip starts
    pin: isRider && c.status === 'active' && !r.startedAt ? r.pin : null,
    pinLocked: !!(r.pinLockedUntil && new Date(r.pinLockedUntil) > new Date()),
    driver: driver ? { ...publicDriver(driver), plate: accepted ? r.plate : null } : null,
    rider: rider ? (r.guest && !isRider ? { name: r.guest.name, forOther: true, bookedBy: firstName(rider.name) } : { name: isRider ? rider.name : firstName(rider.name) }) : null,
    guest: isRider && r.guest ? { name: r.guest.name, phone: OPEN_STATUSES.includes(c.status) ? r.guest.phone : null, texted: !!r.guestTextedAt } : null, // v198
    driverArrivedAt: r.driverArrivedAt || null, startedAt: r.startedAt || null, endedAt: r.endedAt || null,
    // v172: a photo of where the rider waits, and a pick-up moved by the rider (both only while the ride is open)
    pickupPhoto: OPEN_STATUSES.includes(c.status) && r.pickupPhoto && r.pickupPhoto.file ? { at: r.pickupPhoto.at } : null,
    pickupMoved: c.status === 'active' && r.pickupMoves && r.pickupMoves.length ? { at: r.pickupMoves[r.pickupMoves.length - 1].at, meters: r.pickupMoves[r.pickupMoves.length - 1].meters, left: Math.max(0, PICKUP_MOVES_MAX - r.pickupMoves.length) } : null,
    canMovePickup: isRider && c.status === 'active' && !r.startedAt && (r.pickupMoves || []).length < PICKUP_MOVES_MAX,
    live: live ? { latitude: live.latitude, longitude: live.longitude, accuracyM: live.accuracyM || null, speedKmh: live.speedKmh || null, secondsAgo: Math.round((Date.now() - new Date(live.at).getTime()) / 1000), approx } : null,
    stale: !!(live && (approx || Date.now() - new Date(live.at).getTime() > 120000)),
    phase: c.status === 'completed' ? 'delivered' : c.status !== 'active' ? c.status : r.startedAt ? 'to_destination' : 'to_pickup',
    remainingKm: live && c.status === 'active' ? kmBetween(live, r.startedAt ? r.dropoff : r.pickup) : null,
    etaMinutes: live && c.status === 'active' ? (() => { const k = kmBetween(live, r.startedAt ? r.dropoff : r.pickup); if (k == null) return null; const sp = Math.max(8, Math.min(60, live.speedKmh > 3 ? live.speedKmh : ({ motorbike: 25, keke: 20, car: 30, van: 25 }[r.vehicle] || 25))); return Math.max(1, Math.round(k * ROAD_FACTOR / sp * 60)); })() : null,
    trail: c.status === 'active' && Array.isArray(r.track) ? r.track.slice(-120).map(p => [p[0], p[1]]) : [],
    // each person can call, text or WhatsApp the other, only while the ride is open
    // v171: also who they are (for in-app calls and messages, which share no
    // phone numbers), and whether a phone call can go through Trothen's number.
    contact: c.status === 'active' ? (isRider
      ? (driver ? { id: driver.id, name: driver.name, phone: driver.phone ? String(driver.phone).trim() : null, bridge: phoneBridgeOn(), role: 'driver' } : null)
      : (rider ? (r.guest
        ? { id: rider.id, name: r.guest.name, phone: r.guest.phone, bridge: phoneBridgeOn(), role: 'rider', guest: true, bookedBy: firstName(rider.name) } // v198: the phone is the rider's; in-app messages go to whoever booked
        : { id: rider.id, name: firstName(rider.name), phone: rider.phone ? String(rider.phone).trim() : null, bridge: phoneBridgeOn(), role: 'rider' }) : null)) : null,
    shareUrl: isRider && c.status === 'active' ? `/ride-share/${r.shareToken}` : null,
    sosCount: (r.sos || []).length,
    canConfirm: isRider && c.status === 'active' && !!r.startedAt,
    canCancel: ['pending_provider_confirmation', 'pending_agreement', 'awaiting_payment'].includes(c.status) || (c.status === 'active' && !r.startedAt),
    // v112: waiting for a rider who does not come, and money released if the rider says nothing
    noShowOpensAt: !isRider && c.status === 'active' && !r.startedAt && r.driverArrivedAt ? new Date(new Date(r.driverArrivedAt).getTime() + waitMin * 60000).toISOString() : null,
    canNoShow: !isRider && c.status === 'active' && !r.startedAt && !!r.driverArrivedAt && Date.now() >= new Date(r.driverArrivedAt).getTime() + waitMin * 60000,
    waitMinutes: waitMin,
    autoReleaseAt: c.status === 'active' && r.endedAt && autoHrs > 0 ? new Date(new Date(r.endedAt).getTime() + autoHrs * 3600000).toISOString() : null,
    autoReleased: r.autoReleased === true,
  };
}

// ── v171: a phone call through Trothen's number (numbers stay private) ──
// Walter: "fix how the call to the driver is done in the app, and the text
// messages, with best practice and international standards". Ride apps don't
// show the rider's and the driver's personal numbers to each other: calls go
// through the app, or through the company's number ("number masking"), so a
// number can't be kept and misused after the ride. Trothen now offers:
//   1. Call in the app: free over data, no number shared (the in-app calls).
//   2. A phone call through Trothen (when Twilio is set up): Trothen calls the
//      person's own phone, then connects them to the other person. Each sees
//      only Trothen's number. Works on any phone and weak data.
//   3. A normal phone call, WhatsApp or SMS from their own phone, under "Other
//      ways", saying plainly that it shares their number.
// Only while the ride is open, and at most 6 calls per person per ride.
const phoneBridgeOn = () => !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER);
const e164 = (p) => { const d = String(p || '').replace(/[^\d+]/g, ''); return /^\+\d{8,15}$/.test(d) ? d : null; };
const xmlEsc = (t) => String(t).replace(/[<>&"']/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[ch]));
router.post('/rides/:id/phone-call', requireAuth, async (req, res) => {
  const c = await db.find('contracts', x => x.id === req.params.id && x.ride);
  if (!c || (c.customerId !== req.user.sub && c.providerId !== req.user.sub)) return res.status(404).json({ error: 'Ride not found' });
  if (c.status !== 'active') return res.status(400).json({ code: 'RIDE_CLOSED', error: 'Calls through Trothen are only for an open ride.' });
  if (!phoneBridgeOn()) return res.status(503).json({ code: 'BRIDGE_OFF', error: 'Phone calls through Trothen are not set up yet. Use Call in the app.' });
  const me = await db.find('users', u => u.id === req.user.sub);
  const other = await db.find('users', u => u.id === (c.customerId === req.user.sub ? c.providerId : c.customerId));
  const guestPhone = c.ride.guest && c.providerId === req.user.sub ? c.ride.guest.phone : null; // v198: a ride booked for someone else: the driver's call goes to the rider
  const from = e164(me && me.phone), to = e164(guestPhone || (other && other.phone));
  if (!from) return res.status(400).json({ code: 'NO_PHONE', next: { action: 'settings', label: 'Open Settings' }, error: 'Add your phone number, with its country code, in Settings first.' });
  if (!to) return res.status(400).json({ code: 'THEIR_PHONE', error: 'They have no phone number Trothen can call. Use Call in the app or a message.' });
  const calls = ((c.ride && c.ride.phoneCalls) || []).filter(x => x.by === req.user.sub);
  if (calls.length >= 6) return res.status(429).json({ code: 'TOO_MANY', error: 'You have used the calls for this ride. Use Call in the app or a message.' });
  const who = c.customerId === req.user.sub ? 'your Trothen driver' : 'your Trothen rider';
  const twiml = `<Response><Say voice="alice">Connecting you to ${xmlEsc(who)}.</Say><Dial callerId="${xmlEsc(process.env.TWILIO_FROM_NUMBER)}" timeLimit="1200" timeout="30"><Number>${xmlEsc(to)}</Number></Dial></Response>`;
  try {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
    const base = (process.env.TWILIO_API_URL || 'https://api.twilio.com').replace(/\/+$/, '');
    const r = await fetch(`${base}/2010-04-01/Accounts/${encodeURIComponent(sid)}/Calls.json`, { signal: (AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined), method: 'POST', headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ To: from, From: process.env.TWILIO_FROM_NUMBER, Twiml: twiml, TimeLimit: '1260' }).toString() });
    if (!r.ok) { console.error('[rides] phone call failed', r.status, (await r.text().catch(() => '')).slice(0, 200)); return res.status(502).json({ code: 'CALL_FAILED', error: 'The call could not be placed. Try Call in the app.' }); }
  } catch (e) { return res.status(502).json({ code: 'CALL_FAILED', error: 'The call could not be placed. Try Call in the app.' }); }
  await db.update('contracts', c.id, { ride: { ...c.ride, phoneCalls: [...((c.ride && c.ride.phoneCalls) || []), { by: req.user.sub, at: new Date().toISOString() }] } });
  res.json({ ok: true, ringingYou: true });
});

// ── v172: helping the driver find the rider ─────────────────────────────
// Walter: "Google Maps are not working to give accuracy" (in Monrovia, map
// apps have few street names and some roads are missing or misplaced). So
// Trothen relies less on the map app:
//   - the rider can add a photo of where they wait (a gate, a shop, a sign);
//   - the rider can move the meeting point to where they really are, a short
//     way only, so the fare stays fair, and the driver is told at once.
// The photo is private: only the rider and the driver can open it, only
// while the ride is open, and it is deleted when the ride ends. Photos are
// re-drawn on the rider's phone before upload, which also removes the
// location and camera details hidden in the file (EXIF).
const PICKUP_MOVES_MAX = 3, PICKUP_MOVE_MAX_M = 500;
const metersBetween = (a, b) => Math.round(distanceInMiles(a.latitude, a.longitude, b.latitude, b.longitude) * 1609.344);
const PHOTO_DIR = path.join(require('../uploads').PRIVATE_UPLOADS_DIR, 'ride-photos');
try { fs.mkdirSync(PHOTO_DIR, { recursive: true }); } catch (e) { /* reported on first use */ }
const photoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } });
const photoLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many photos. Please wait a few minutes.' } });
const imageKind = (b) => (!b || b.length < 12 ? null : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'jpg' : b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG' ? 'png' : b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' ? 'webp' : null);
const IMAGE_TYPE = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
function dropRidePhoto(r) { if (r && r.pickupPhoto && r.pickupPhoto.file) { try { fs.unlinkSync(path.join(PHOTO_DIR, path.basename(r.pickupPhoto.file))); } catch (e) { /* already gone */ } } }
// Photos of rides that have ended are deleted (checked when anyone opens one, and every 30 minutes).
async function sweepRidePhotos() {
  try {
    const done = await db.filter('contracts', c => c.ride && c.ride.pickupPhoto && c.ride.pickupPhoto.file && !OPEN_STATUSES.includes(c.status));
    for (const c of done) { dropRidePhoto(c.ride); await db.update('contracts', c.id, { ride: { ...c.ride, pickupPhoto: null } }); }
  } catch (e) { console.error('[rides] photo sweep', e.message); }
}
if (process.env.NODE_ENV !== 'test') { const t = setInterval(sweepRidePhotos, 30 * 60 * 1000); if (t.unref) t.unref(); setTimeout(sweepRidePhotos, 60 * 1000).unref?.(); }

router.post('/rides/:id/pickup-photo', requireAuth, requireRider, photoLimiter, (req, res, next) => photoUpload.single('photo')(req, res, (err) => {
  if (err) return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That photo is too large.' : 'Could not read that photo.' });
  next();
}), (req, res) => withRide(req, res, 'rider', async (c) => {
  if (!OPEN_STATUSES.includes(c.status) || (c.ride && c.ride.startedAt)) return res.status(400).json({ code: 'RIDE_CLOSED', error: 'A photo of the pick-up can be added only before the trip starts.' });
  const f = req.file, kind = f && imageKind(f.buffer);
  if (!kind) return res.status(400).json({ error: 'That isn\'t a photo Trothen can show. Take the photo again.' });
  const file = `${c.id}_${nanoid(8)}.${kind}`;
  try {
    fs.mkdirSync(PHOTO_DIR, { recursive: true });
    fs.writeFileSync(path.join(PHOTO_DIR, file), f.buffer);
    try { require('../file-crypto').encryptFileInPlace(path.join(PHOTO_DIR, file)); } catch (e) { /* stays private, unencrypted */ }
  } catch (e) { return res.status(500).json({ error: 'Could not save the photo. Please try again.' }); }
  dropRidePhoto(c.ride);
  const at = new Date().toISOString();
  await db.update('contracts', c.id, { ride: { ...c.ride, pickupPhoto: { file, kind, at } } });
  if (c.status === 'active') await notify(c.providerId, '📷', `Your rider added a photo of where they are waiting (ride #${c.bookingNumber}).`, 'bookingUpdates', { section: 'rides' });
  res.status(201).json({ ok: true, pickupPhoto: { at } });
}));
router.delete('/rides/:id/pickup-photo', requireAuth, requireRider, (req, res) => withRide(req, res, 'rider', async (c) => {
  dropRidePhoto(c.ride);
  await db.update('contracts', c.id, { ride: { ...c.ride, pickupPhoto: null } });
  res.json({ ok: true });
}));
router.get('/rides/:id/pickup-photo', requireAuth, async (req, res) => {
  const c = await db.find('contracts', x => x.id === req.params.id && x.ride && (x.customerId === req.user.sub || x.providerId === req.user.sub));
  if (!c || !c.ride.pickupPhoto || !c.ride.pickupPhoto.file) return res.status(404).json({ error: 'No photo for this ride.' });
  if (!OPEN_STATUSES.includes(c.status)) { dropRidePhoto(c.ride); await db.update('contracts', c.id, { ride: { ...c.ride, pickupPhoto: null } }); return res.status(410).json({ error: 'The ride has ended, so its photo was deleted.' }); }
  let buf;
  try { buf = require('../file-crypto').readPossiblyEncrypted(path.join(PHOTO_DIR, path.basename(c.ride.pickupPhoto.file))); }
  catch (e) { return res.status(404).json({ error: 'This photo is no longer available.' }); }
  res.set({ 'Content-Type': IMAGE_TYPE[c.ride.pickupPhoto.kind] || 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  res.send(buf);
});

// The rider moves the meeting point to where they are now (a short way only).
router.post('/rides/:id/pickup-move', requireAuth, requireRider, (req, res) => withRide(req, res, 'rider', async (c) => {
  const r = c.ride || {};
  if (c.status !== 'active' || r.startedAt) return res.status(400).json({ code: 'RIDE_CLOSED', error: 'The meeting point can be moved only while the driver is on the way.' });
  const moves = r.pickupMoves || [];
  if (moves.length >= PICKUP_MOVES_MAX) return res.status(429).json({ code: 'TOO_MANY', error: 'You have moved the meeting point 3 times. Send your driver a message to say where you are.' });
  const b = req.body || {}, lat = Number(b.latitude), lng = Number(b.longitude);
  if (!isValidCoordinate(lat, lng) || (lat === 0 && lng === 0)) return res.status(400).json({ error: 'That isn\'t a valid position. Try again.' });
  const acc = Math.round(Number(b.accuracyM));
  const accuracyM = Number.isFinite(acc) && acc >= 1 && acc <= 50000 ? acc : null;
  if (accuracyM && accuracyM > 150) return res.status(400).json({ code: 'ROUGH', accuracyM, error: `Your phone's location is not exact enough (about ${accuracyM} m). Step outside and try again, or send your driver a message.` });
  const booked = r.pickupBooked || r.pickup;
  const fromBooked = metersBetween(booked, { latitude: lat, longitude: lng });
  if (fromBooked > PICKUP_MOVE_MAX_M) return res.status(400).json({ code: 'TOO_FAR', meters: fromBooked, error: `That is ${fromBooked} m from where you booked. The meeting point can move up to ${PICKUP_MOVE_MAX_M} m, so the fare stays right. Send your driver a message, or cancel and book again from here.` });
  const meters = metersBetween(r.pickup, { latitude: lat, longitude: lng });
  const at = new Date().toISOString();
  const pickup = { ...r.pickup, latitude: Math.round(lat * 1e6) / 1e6, longitude: Math.round(lng * 1e6) / 1e6, ...(accuracyM ? { accuracyM } : {}), movedAt: at };
  await db.update('contracts', c.id, { ride: { ...r, pickupBooked: booked, pickup, pickupMoves: [...moves, { at, meters, latitude: pickup.latitude, longitude: pickup.longitude }] } });
  await notify(c.providerId, '📍', `Your rider moved the meeting point ${meters} m (ride #${c.bookingNumber}). Your map shows the new spot.`, 'bookingUpdates', { section: 'rides' });
  res.json({ ok: true, meters, left: PICKUP_MOVES_MAX - moves.length - 1 });
}));

router.get('/rides/mine', requireAuth, async (req, res) => {
  const mine = (await db.filter('contracts', c => c.ride && (c.customerId === req.user.sub || c.providerId === req.user.sub))).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 50);
  res.json({ rides: await Promise.all(mine.map(c => rideView(c, req.user.sub))) });
});
router.get('/rides/:id', requireAuth, async (req, res) => {
  const c = await db.find('contracts', x => x.id === req.params.id && x.ride && (x.customerId === req.user.sub || x.providerId === req.user.sub));
  if (!c) return res.status(404).json({ error: 'Ride not found' });
  res.set('Cache-Control', 'no-store');
  res.json({ ride: await rideView(c, req.user.sub) });
});

// ── DRIVER SIDE ────────────────────────────────────────────────────────
function driverState(u) {
  const r = u.rideDriver || {};
  return {
    status: r.status || 'none', vehicle: r.vehicle || null, make: r.make || '', plate: r.plate || '', licenceNumber: r.licenceNumber || '', licenceExpiry: r.licenceExpiry || '', insuranceExpiry: r.insuranceExpiry || '', roadworthyExpiry: r.roadworthyExpiry || '',
    acceptsCash: r.acceptsCash === true, helmet: r.helmet === true, docs: Object.fromEntries(Object.keys(DOC_KINDS).map(k => [k, !!(r.docs && r.docs[k])])),
    rates: rates(u), fareAdjust: Number(r.fareAdjust) || 0, delivers: r.delivers !== false, deliveryRange: require('../store-orders').rangeOf(u, r.vehicle), /* v164 */ online: isOnline(u), onlineUntil: isOnline(u) ? r.onlineUntil : null, lastLocation: r.lastLocation && Number.isFinite(r.lastLocation.latitude) ? { latitude: r.lastLocation.latitude, longitude: r.lastLocation.longitude } : null, /* v171: the driver's own last position, for their trip map */ rejectReason: r.rejectReason || null,
  };
}
router.get('/rides/driver/me', requireAuth, requireRole('provider'), async (req, res) => {
  const u = await db.find('users', x => x.id === req.user.sub);
  const byVehicle = {}; for (const v of Object.keys(RIDE_VEHICLES)) byVehicle[v] = await requiredDocs(u.country, v);
  // v142: Trothen's fares for this driver's country and vehicle, with examples at their own setting
  let fareTable = null;
  const t = await rideFares.tableFor(u.country), veh = u.rideDriver && u.rideDriver.vehicle;
  if (t && veh && t.vehicles && t.vehicles[veh]) {
    const { CITY_KMH } = require('../road-route'); const rows = await db.all('exchangeRates');
    const examples = [];
    for (const km of [2, 5, 10]) { const trip = { km, minutes: Math.round(km / (CITY_KMH[veh] || 20) * 60), source: 'estimate' }; const f = await rideFares.fareFor(u, trip, { table: t, rateRows: rows }); examples.push({ km, minutes: trip.minutes, local: f.local, fare: f.fare, trothenLocal: f.proposedLocal }); }
    fareTable = { currency: t.currency, symbol: require('../currency-data').currencyForCountry(t.country).symbol, band: Number.isFinite(Number(t.band)) ? Number(t.band) : 20, row: t.vehicles[veh], fuelFactor: rideFares.fuelFactor(t), nightPct: Number((t.night || {}).pct) || 0, examples };
  }
  if (await db.find('ridePasses', p => p.userId === u.id && p.paymentStatus === 'requested')) await ridePass.confirmMomoPasses(u.id).catch(() => 0); // v204
  // v202: shared rides: the open trip, and what a seat may cost here
  let sharedPrice = null;
  if (isApproved(u) && (RIDE_VEHICLES[veh] || 1) >= 2) { const sf = await rideFares.fareFor(u, { km: 1, minutes: 5, source: 'open' }); sharedPrice = { floor: (await rideFares.offerFloor(u.country, sf.fare)) || 0.25, rate: sf.local != null && sf.fare ? sf.local / sf.fare : null, symbol: sf.symbol, seatsMax: RIDE_VEHICLES[veh] }; }
  res.json({ ...driverState(u), shared: await sharedForDriver(u), sharedLast: (u.rideDriver && u.rideDriver.lastSharedRun) || null, sharedPrice, fareTable, requiredDocs: await requiredDocs(u.country, u.rideDriver && u.rideDriver.vehicle), requiredByVehicle: byVehicle, rules: await rulesState(u), commissionPercent: await getSetting('rideCommissionPercent'), availableHere: await ridesOnFor(u.country), country: u.country, vehicles: RIDE_VEHICLES, docKinds: DOC_KINDS, feePercent: await getSetting('rideFeePercent'),
    passEnabled: (await getSetting('ridePassEnabled')) !== false, passPlans: await ridePass.plans(), pass: await ridePass.summary(u.id), freePass: isApproved(u) ? await ridePass.freeOffer(u.id) : null, cashEnabled: (await getSetting('rideCashEnabled')) === true });
});
// v113: buy a Driver Pass. The price the driver saw must still be the price.
const passLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, keyGenerator: (req) => (req.user && req.user.sub) || 'anon', validate: false, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many purchases. Please wait a little.' } });
router.post('/rides/driver/pass', requireAuth, requireRole('provider'), passLimiter, async (req, res) => {
  const u = await db.find('users', x => x.id === req.user.sub);
  if (!isApproved(u)) return res.status(403).json({ error: 'You can buy a pass once your driver application is approved and your papers are in date.' });
  if (!(await ridesOnFor(u.country))) return res.status(403).json({ error: 'Rides are not open in your country right now.' });
  const r = await ridePass.buy(u, (req.body || {}).planId, (req.body || {}).expectedPrice, { working: isOnline(u) }); // v200: a driver who is Available starts at once
  if (!r.ok) return res.status(r.status).json({ code: r.code, price: r.price, error: r.error });
  res.status(201).json({ pass: await ridePass.summary(u.id) });
});
// v200: start a ready pass now
router.post('/rides/driver/pass/start', requireAuth, requireRole('provider'), passLimiter, async (req, res) => {
  const u = await db.find('users', x => x.id === req.user.sub);
  if (!isApproved(u)) return res.status(403).json({ error: 'Your pass can start once your driver application is approved and your papers are in date.' });
  const p = await ridePass.startReady(u.id, 'driver');
  if (!p) return res.status(400).json({ code: 'NOTHING_TO_START', error: 'There is no pass waiting to start (or one is already running).' });
  res.json({ pass: await ridePass.summary(u.id) });
});
// v164: start the free first week (once)
router.post('/rides/driver/pass/free', requireAuth, requireRole('provider'), passLimiter, async (req, res) => {
  const u = await db.find('users', x => x.id === req.user.sub);
  if (!isApproved(u)) return res.status(403).json({ error: 'Your free week can start once your driver application is approved and your papers are in date.' });
  if (!(await ridesOnFor(u.country))) return res.status(403).json({ error: 'Rides are not open in your country right now.' });
  const r = await ridePass.claimFree(u);
  if (!r.ok) return res.status(r.status).json({ code: r.code, error: r.error });
  res.status(201).json({ pass: await ridePass.summary(u.id) });
});
// v113: whether this driver takes cash rides (they only get them while a pass is active)
router.put('/rides/driver/cash', requireAuth, requireRole('provider'), async (req, res) => {
  const u = await db.find('users', x => x.id === req.user.sub);
  if (!u.rideDriver) return res.status(400).json({ error: 'Apply to be a ride driver first.' });
  const on = (req.body || {}).accepts === true;
  if (on && (await getSetting('rideCashEnabled')) !== true) return res.status(403).json({ error: 'Cash rides are not switched on yet.' });
  await db.update('users', u.id, { rideDriver: { ...u.rideDriver, acceptsCash: on } });
  res.json({ acceptsCash: on, hasPass: !!(await ridePass.activePass(u.id)) });
});
router.post('/rides/driver/apply', requireAuth, requireRole('provider'), async (req, res) => {
  const u = await db.find('users', x => x.id === req.user.sub);
  if (!(await ridesOnFor(u.country))) return res.status(400).json({ error: 'Rides are not open in your country yet.' });
  if (u.verified !== true) return res.status(403).json({ error: 'Your ID must be verified first.' });
  if (await needRules(u, res)) return;
  const cur = u.rideDriver || {};
  if (cur.status === 'pending') return res.status(400).json({ error: 'Your application is already being reviewed.' });
  const { vehicle, make, plate, licenceNumber, licenceExpiry, helmet, insuranceExpiry, roadworthyExpiry } = req.body || {};
  if (!RIDE_VEHICLES[vehicle]) return res.status(400).json({ error: `Choose a vehicle: ${Object.keys(RIDE_VEHICLES).join(', ')}.` });
  const cleanPlate = String(plate || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!/^[A-Z0-9 -]{3,15}$/.test(cleanPlate)) return res.status(400).json({ error: 'Enter the number plate exactly as it is on the vehicle (3 to 15 letters and numbers).' });
  const lic = String(licenceNumber || '').trim();
  if (lic.length < 4 || lic.length > 30) return res.status(400).json({ error: 'Enter your driver\'s licence number.' });
  // v187: real dates (2026-13-01 used to pass), not expired, and not more than 20 years ahead
  const V = require('../validators');
  { const mk = V.cleanText(make, { label: 'The make and model', min: 2, max: 40, letters: false }); if (mk.error || !V.hasLetters(String(make || ''), 2)) return res.status(400).json({ error: mk.error || 'The make and model: for example "Honda Ace 125" or "Toyota Corolla".' }); }
  if (!/^[A-Za-z0-9][A-Za-z0-9 ./-]{3,29}$/.test(lic) || /^(.)\1+$/.test(lic.replace(/[ ./-]/g, ''))) return res.status(400).json({ error: 'Enter your driver\'s licence number exactly as it is on the licence (letters and numbers).' });
  for (const [v, need, what] of [[licenceExpiry, true, 'Your licence'], [insuranceExpiry, false, 'Your insurance or road permit'], [roadworthyExpiry, false, 'Your roadworthiness certificate']]) {
    if (!v && !need) continue;
    const why = V.dateError(v, { label: `${what}'s expiry date`, notPast: true, maxYearsAhead: 20 });
    if (why) return res.status(400).json({ error: /passed/.test(why) ? `${what} has expired. Renew it, then enter the new expiry date.` : why });
  }
  if (!V.isRealDate(String(licenceExpiry || '')) || licenceExpiry < today()) return res.status(400).json({ error: 'Your licence must not be expired. Enter its expiry date.' });
  const needDocs = await requiredDocs(u.country, vehicle);
  const needIns = needDocs.includes('insurance'), needRw = needDocs.includes('roadworthy');
  const insOk = V.isRealDate(String(insuranceExpiry || '')), rwOk = V.isRealDate(String(roadworthyExpiry || ''));
  if (needIns && (!insOk || insuranceExpiry < today())) return res.status(400).json({ error: 'Enter the date your insurance or road permit runs out. It must not be expired.' });
  if (!needIns && insuranceExpiry && (!insOk || insuranceExpiry < today())) return res.status(400).json({ error: 'The insurance or permit date must be a valid date that has not passed.' });
  if (needRw && (!rwOk || roadworthyExpiry < today())) return res.status(400).json({ error: 'Enter the date your roadworthiness or inspection certificate runs out. It must not be expired.' });
  if (!needRw && roadworthyExpiry && (!rwOk || roadworthyExpiry < today())) return res.status(400).json({ error: 'The roadworthiness date must be a valid date that has not passed.' });
  if (vehicle === 'motorbike' && helmet !== true) return res.status(400).json({ error: 'A motorbike rider must carry a helmet for the passenger. Tick the box to confirm you do.' });
  const rideDriver = { ...cur, status: 'draft', vehicle, make: String(make || '').trim().slice(0, 40), plate: cleanPlate, licenceNumber: lic, licenceExpiry, insuranceExpiry: insOk ? insuranceExpiry : null, roadworthyExpiry: rwOk ? roadworthyExpiry : null, expiryWarned: {}, helmet: helmet === true, online: false, onlineUntil: null, updatedAt: new Date().toISOString() };
  await db.update('users', u.id, { rideDriver });
  res.json(driverState({ ...u, rideDriver }));
});

const docStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, require('../uploads').PRIVATE_UPLOADS_DIR),
  filename: (req, file, cb) => cb(null, `ride_doc_${req.user.sub}_${nanoid(14)}${file.mimetype === 'application/pdf' ? '.pdf' : file.mimetype === 'image/png' ? '.png' : '.jpg'}`),
});
const uploadDoc = multer({ storage: docStorage, limits: { fileSize: 8 * 1024 * 1024 }, fileFilter: (req, file, cb) => ['image/jpeg', 'image/png', 'application/pdf'].includes(file.mimetype) ? cb(null, true) : cb(new Error('Upload a JPEG, PNG or PDF file')) });
router.post('/rides/driver/documents/:kind', requireAuth, requireRole('provider'), (req, res, next) => {
  uploadDoc.single('file')(req, res, (err) => err ? res.status(400).json({ error: err.message || 'Upload failed' }) : next());
}, async (req, res) => {
  const { PRIVATE_UPLOADS_DIR, verifyImageMagicBytes, verifyPdfMagicBytes } = require('../uploads');
  const drop = () => { if (req.file) { try { fs.unlinkSync(path.join(PRIVATE_UPLOADS_DIR, req.file.filename)); } catch (e) {} } };
  if (!DOC_KINDS[req.params.kind]) { drop(); return res.status(400).json({ error: 'Unknown document type' }); }
  if (!req.file) return res.status(400).json({ error: 'A file is required' });
  const u = await db.find('users', x => x.id === req.user.sub);
  if (!u.rideDriver || !['draft', 'rejected', 'approved'].includes(u.rideDriver.status)) { drop(); return res.status(400).json({ error: 'Save your vehicle and licence details first.' }); }
  const fp = path.join(PRIVATE_UPLOADS_DIR, req.file.filename);
  const ok = req.file.mimetype === 'application/pdf' ? verifyPdfMagicBytes(fp) : verifyImageMagicBytes(fp, req.file.mimetype);
  if (!ok) { drop(); return res.status(400).json({ error: 'That file doesn\'t look like a genuine document of the type it claims to be.' }); }
  const fc = require('../file-crypto'); const encrypted = fc.isEnabled() ? fc.encryptFileInPlace(fp) : false;
  const old = u.rideDriver.docs && u.rideDriver.docs[req.params.kind];
  if (old) { try { fs.unlinkSync(path.join(PRIVATE_UPLOADS_DIR, path.basename(old.filename))); } catch (e) {} }
  const docs = { ...(u.rideDriver.docs || {}), [req.params.kind]: { filename: req.file.filename, mimeType: req.file.mimetype, encrypted, at: new Date().toISOString() } };
  // Replacing a document on an approved account sends it back for a fresh check.
  const status = u.rideDriver.status === 'approved' ? 'draft' : u.rideDriver.status;
  const rideDriver = { ...u.rideDriver, docs, status, online: status === 'approved' ? u.rideDriver.online : false };
  await db.update('users', u.id, { rideDriver });
  res.json(driverState({ ...u, rideDriver }));
});
router.post('/rides/driver/submit', requireAuth, requireRole('provider'), async (req, res) => {
  const u = await db.find('users', x => x.id === req.user.sub);
  const r = u.rideDriver;
  if (!r || !['draft', 'rejected'].includes(r.status)) return res.status(400).json({ error: 'Nothing to submit. Save your details first.' });
  const need = await requiredDocs(u.country, r.vehicle);
  const missing = need.filter(k => !(r.docs && r.docs[k]));
  if (missing.length) return res.status(400).json({ error: 'Upload these first: ' + missing.map(k => DOC_KINDS[k]).join('; ') + '.' });
  if (r.licenceExpiry < today()) return res.status(400).json({ error: 'Your licence has expired.' });
  if (need.includes('insurance') && !(r.insuranceExpiry && r.insuranceExpiry >= today())) return res.status(400).json({ error: 'Add the date your insurance or road permit runs out (it must not be expired), then submit again.' });
  if (need.includes('roadworthy') && !(r.roadworthyExpiry && r.roadworthyExpiry >= today())) return res.status(400).json({ error: 'Add the date your roadworthiness or inspection certificate runs out (it must not be expired), then submit again.' });
  await db.update('users', u.id, { rideDriver: { ...r, status: 'pending', submittedAt: new Date().toISOString(), rejectReason: null } });
  await notifyAdmins(`${u.name} applied to be a ride driver (${r.vehicle}, ${r.plate}). Open Rides to review the documents.`);
  res.json(driverState({ ...u, rideDriver: { ...r, status: 'pending' } }));
});
router.put('/rides/driver/rates', requireAuth, requireRole('provider'), async (req, res) => {
  const u = await db.find('users', x => x.id === req.user.sub);
  if (!u.rideDriver) return res.status(400).json({ error: 'Apply to be a ride driver first.' });
  // v142: where Trothen sets the fares, a driver chooses how far above or below them to be (within the band)
  const table = await rideFares.tableFor(u.country);
  if (table && (req.body || {}).fareAdjust !== undefined) {
    const band = Number.isFinite(Number(table.band)) ? Number(table.band) : 20, a = Number(req.body.fareAdjust);
    if (!Number.isInteger(a) || a < -band || a > band) return res.status(400).json({ error: `Choose from ${band}% below to ${band}% above the Trothen fare` });
    const rideDriver = { ...u.rideDriver, fareAdjust: a };
    await db.update('users', u.id, { rideDriver });
    return res.json(driverState({ ...u, rideDriver }));
  }
  const { baseFee, perKm } = req.body || {};
  if (typeof baseFee !== 'number' || !(baseFee >= 0.5) || baseFee > 100) return res.status(400).json({ error: 'Your starting fare must be between $0.50 and $100' });
  const miles = /miles/.test(require('../store-orders').distWords(1, u.country)) || / mi$/.test(require('../store-orders').distWords(1, u.country));
  // v166: a price per distance of 0 made every trip the same price, however far.
  if (typeof perKm !== 'number' || !(perKm >= 0.05) || perKm > 20) return res.status(400).json({ error: miles ? 'Your price for each mile must be between $0.08 and $32, so a longer trip costs more than a short one' : 'Your price for each kilometre must be between $0.05 and $20, so a longer trip costs more than a short one' });
  const rideDriver = { ...u.rideDriver, rates: { baseFee: money(baseFee), perKm: Math.round(perKm * 10000) / 10000 } };
  await db.update('users', u.id, { rideDriver });
  res.json(driverState({ ...u, rideDriver }));
});
// v143: an approved driver also carries store and Market deliveries, unless they switch it off.
router.put('/rides/driver/delivers', requireAuth, requireRole('provider'), async (req, res) => {
  const u = await db.find('users', x => x.id === req.user.sub);
  if (!u.rideDriver) return res.status(400).json({ error: 'Apply to be a ride driver first.' });
  const rideDriver = { ...u.rideDriver, delivers: (req.body || {}).on !== false };
  await db.update('users', u.id, { rideDriver });
  res.json({ delivers: rideDriver.delivers });
});
router.post('/rides/driver/online', requireAuth, requireRole('provider'), async (req, res) => {
  const u = await db.find('users', x => x.id === req.user.sub);
  if (!isApproved(u)) return res.status(403).json({ error: 'You can go online once your application is approved and your licence is in date.' });
  if (!(await ridesOnFor(u.country))) return res.status(403).json({ error: 'Rides are not open in your country right now.' });
  const { online, latitude, longitude } = req.body || {};
  if (online === true) {
    if (u.rideDriver.vehicle === 'motorbike' && await motorbikeBlockedNow(u)) return res.status(403).json({ code: 'NIGHT_PAUSE', error: `${await nightWords()} You can go online again after that.` });
    if (!isValidCoordinate(latitude, longitude)) return res.status(400).json({ error: 'We need your location to show you to riders nearby. Allow location and try again.' });
    const busy = await db.find('contracts', c => c.providerId === u.id && c.ride && OPEN_STATUSES.includes(c.status));
    // v142: drivers approved before Driver for Hire existed get it the first time they go online
    if (u.category !== 'Driver for Hire' && !(u.extraSkills || []).some(x => x.category === 'Driver for Hire') && (u.extraSkills || []).length < require('../store').maxExtraSkillsFor(u) && await db.find('categories', c => c.name === 'Driver for Hire' && c.active)) {
      const now = new Date().toISOString();
      await db.update('users', u.id, { extraSkills: [...(u.extraSkills || []), { category: 'Driver for Hire', status: 'approved', requestedAt: now, decidedAt: now, via: 'rides' }] });
    }
    const rideDriver = { ...u.rideDriver, online: true, onlineUntil: new Date(Date.now() + 12 * 3600 * 1000).toISOString(), lastLocation: { latitude, longitude, at: new Date().toISOString() } };
    await db.update('users', u.id, { rideDriver });
    await ridePass.startReady(u.id, 'available').catch(() => null); // v200: going Available starts a ready pass
    return res.json({ ...driverState({ ...u, rideDriver }), busy: !!busy });
  }
  const rideDriver = { ...u.rideDriver, online: false, onlineUntil: null };
  await db.update('users', u.id, { rideDriver });
  await closeShared(u.id, 'offline'); // v202: going offline switches shared rides off (riders on board carry on)
  res.json(driverState({ ...u, rideDriver }));
});

// ── THE TRIP ───────────────────────────────────────────────────────────
async function withRide(req, res, who, fn) {
  if (contractStatusLocks.has(req.params.id)) return res.status(409).json({ error: 'This ride is being updated. Please try again in a moment.' });
  contractStatusLocks.add(req.params.id);
  try {
    const c = await db.find('contracts', x => x.id === req.params.id && x.ride && (who === 'driver' ? x.providerId === req.user.sub : who === 'rider' ? x.customerId === req.user.sub : (x.customerId === req.user.sub || x.providerId === req.user.sub)));
    if (!c) return res.status(404).json({ error: 'Ride not found' });
    return await fn(c);
  } finally { contractStatusLocks.delete(req.params.id); }
}
const liveLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many location updates.' } });

// ── v202: SHARED RIDES (seats, like shared taxis) ─────────────────────
// Walter: "how about ride sharing … the driver can switch it on or off". As shared taxis and kekes
// work in Monrovia: the driver switches "Shared rides" on, says where they are heading and how many
// seats are free, and sets one price per seat. Riders going that way see the trip, with its seats
// left, and book a seat (or two). Each seat is its own ride: its own PIN, its own payment (in the app
// or cash), its own pick-up and drop-off, its own rating, so nothing changes for safety or money.
// The driver accepts or declines each request; switching it off stops new requests (riders already
// on board carry on). While it is on, the driver gets no private ride requests. Motorbikes can't
// share (one seat). A trip closes by itself after SHARED_HOURS, or when the driver goes offline.
const SHARED_HOURS = 4;
const SR = require('../shared-route'); // v207: the route a driver runs
async function openSharedTrips() {
  const now = Date.now();
  const list = await db.filter('sharedTrips', t => t.status === 'open' && new Date(t.closesAt).getTime() > now);
  const out = [];
  for (const t of list) { const d = await db.find('users', u => u.id === t.driverId); if (d && isOnline(d)) out.push(t); }
  return out;
}
async function seatsTaken(tripId) {
  return (await db.filter('contracts', c => c.ride && c.ride.shared && c.ride.shared.tripId === tripId && OPEN_STATUSES.includes(c.status))).reduce((n, c) => n + (c.ride.shared.seats || 1), 0);
}
function seatPrice(t, seats) {
  const fare = money(t.perSeatUsd * seats);
  const local = t.perSeatLocal != null ? Math.round(t.perSeatLocal * seats) : null;
  return { fare, local, symbol: t.symbol, currency: t.currency, rate: local != null && fare ? local / fare : null, proposed: fare, proposedLocal: local, adjust: 0, source: 'shared', detail: { perSeat: t.perSeatUsd, perSeatLocal: t.perSeatLocal, seats } };
}
// A seat is "on the way" when the rider ends nearer the driver's destination than they start, and
// their trip doesn't head off sideways (within 60° of the driver's direction).
function bearingDeg(a, b) { const R2 = Math.PI / 180; const y = Math.sin((b.longitude - a.longitude) * R2) * Math.cos(b.latitude * R2); const x = Math.cos(a.latitude * R2) * Math.sin(b.latitude * R2) - Math.sin(a.latitude * R2) * Math.cos(b.latitude * R2) * Math.cos((b.longitude - a.longitude) * R2); return (Math.atan2(y, x) / R2 + 360) % 360; }
function onTheWay(t, pickup, drop) {
  const toEnd = kmBetween(drop, t.to), fromStart = kmBetween(pickup, t.to);
  if (toEnd == null || fromStart == null) return false;
  if (toEnd >= fromStart + 0.3) return false;
  const tripKm = kmBetween(pickup, drop); if (tripKm != null && tripKm < 0.5) return true;
  const diff = Math.abs(((bearingDeg(pickup, drop) - bearingDeg(pickup, t.to)) + 540) % 360 - 180);
  return diff <= 60 || toEnd < 1;
}
async function sharedNear(me, pickup, drop, passengers, noBikes) {
  const searchKm = await getSetting('rideSearchKm');
  const out = [];
  for (const t of await openSharedTrips()) {
    if (t.driverId === me.id) continue;
    const d = await db.find('users', u => u.id === t.driverId);
    if (!d || !sameText(d.country, me.country) || (noBikes && d.rideDriver.vehicle === 'motorbike')) continue;
    const loc = d.rideDriver.lastLocation; const away = loc ? kmBetween(loc, pickup) : null;
    // v207: a driver running a set route may be further off and still pass by: up to twice the usual distance
    if (away === null || away > (t.route ? searchKm * 2 : searchKm)) continue;
    const left = t.seats - await seatsTaken(t.id);
    if (left < passengers) continue;
    if (t.route) { if (!SR.onRoute(t, pickup, drop, loc)) continue; } // v207: on the driver's run, and not already passed
    else {
      if (kmBetween(pickup, t.to) < 0.5) continue; // they are already where the driver is going
      if (drop && !onTheWay(t, pickup, drop)) continue;
    }
    const near = { latitude: Math.round(loc.latitude / 0.003) * 0.003, longitude: Math.round(loc.longitude / 0.003) * 0.003 };
    // v207: on a set run, the driver reaches the rider along the route, not in a straight line
    let wayKm = away;
    if (t.route) { const a = SR.project(t.route, loc), b2 = SR.project(t.route, pickup); if (a && b2 && a.offKm <= SR.CORRIDOR_KM && b2.alongKm >= a.alongKm) wayKm = Math.max(away, b2.alongKm - a.alongKm); }
    const etaMin = Math.max(2, Math.round(wayKm * 1.3 / (require('../road-route').CITY_KMH[d.rideDriver.vehicle] || 20) * 60));
    out.push({ id: t.id, driver: publicDriver(d), near, etaMin, awayKm: away, to: { address: t.to.address, latitude: t.to.latitude, longitude: t.to.longitude }, seatsLeft: left, seats: t.seats,
      route: t.route ? t.route.map(p => ({ address: p.address, here: !!p.here, latitude: p.here ? undefined : p.latitude, longitude: p.here ? undefined : p.longitude })) : null, roundTrip: !!t.roundTrip, runs: SR.routeWords(t),
      perSeat: t.perSeatUsd, perSeatLocal: t.perSeatLocal, symbol: t.symbol, currency: t.currency, cash: d.rideDriver.acceptsCash === true && (await getSetting('rideCashEnabled')) === true });
  }
  return out.sort((a, b) => a.awayKm - b.awayKm).slice(0, 20);
}
async function sharedForDriver(u) {
  const t = (await db.filter('sharedTrips', x => x.driverId === u.id && x.status === 'open')).find(x => new Date(x.closesAt).getTime() > Date.now());
  if (!t) return null;
  return { id: t.id, to: t.to, route: t.route || null, roundTrip: !!t.roundTrip, runs: SR.routeWords(t), seats: t.seats, taken: await seatsTaken(t.id), perSeat: t.perSeatUsd, perSeatLocal: t.perSeatLocal, symbol: t.symbol, closesAt: t.closesAt };
}
async function closeShared(driverId, why) {
  for (const t of await db.filter('sharedTrips', x => x.driverId === driverId && x.status === 'open')) await db.update('sharedTrips', t.id, { status: 'closed', closedAt: new Date().toISOString(), closedWhy: why });
}
const sharedLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Please wait a moment.' } });
router.post('/rides/driver/shared', requireAuth, requireRole('provider'), sharedLimiter, async (req, res) => {
  const u = await db.find('users', x => x.id === req.user.sub);
  if (!isApproved(u)) return res.status(403).json({ error: 'Shared rides open once your driver application is approved and your papers are in date.' });
  if (!isOnline(u)) return res.status(400).json({ code: 'GO_AVAILABLE', error: 'Set yourself Available first, so riders can find you.' });
  const seatsMax = (RIDE_VEHICLES[u.rideDriver.vehicle] || 1);
  if (seatsMax < 2) return res.status(400).json({ code: 'NO_SHARING', error: 'Shared rides are for kekes, cars and vans. A motorbike carries one rider.' });
  const b = req.body || {};
  const to = readPoint(b.to, 'Where you are heading');
  if (to.error) return res.status(400).json({ error: to.error });
  const seats = parseInt(b.seats, 10);
  if (!(seats >= 1 && seats <= seatsMax)) return res.status(400).json({ error: `Choose 1 to ${seatsMax} free seats.` });
  const loc = u.rideDriver.lastLocation;
  // v207: the run. It starts where the driver says (or where they are now), goes through up to 3 places,
  // ends at "to", and may run back the same way.
  let start = null;
  if (b.from) { const f = readPoint(b.from, 'Where your run starts'); if (f.error) return res.status(400).json({ error: f.error }); start = f.point; }
  else if (loc) start = { latitude: loc.latitude, longitude: loc.longitude, address: '', here: true }; // where the driver is now
  const viaRaw = Array.isArray(b.via) ? b.via : [];
  if (viaRaw.length > SR.MAX_VIA) return res.status(400).json({ error: `Add up to ${SR.MAX_VIA} places on the way.` });
  const via = [];
  for (let i = 0; i < viaRaw.length; i++) { const v = readPoint(viaRaw[i], `Place ${i + 1} on the way`); if (v.error) return res.status(400).json({ error: v.error }); via.push(v.point); }
  const route = start ? [start, ...via, to.point] : null;
  if (route) {
    for (let i = 0; i < route.length - 1; i++) {
      const k = kmBetween(route[i], route[i + 1]);
      if (k != null && k < 0.3) return res.status(400).json({ code: 'SAME_PLACE', error: route[i].here ? `"${route[i + 1].address}" is where you are now. Choose a place further on.` : i === route.length - 2 && i === 0 ? 'Your run starts and ends in the same place. Choose where it ends.' : `"${route[i].address}" and "${route[i + 1].address}" are the same place. Remove one.` });
    }
    if (SR.lengthKm(route) > SR.MAX_ROUTE_KM) return res.status(400).json({ code: 'ROUTE_TOO_LONG', error: `That run is over ${SR.MAX_ROUTE_KM} km. Check that each place is pinned in the right spot.` });
  }
  const roundTrip = b.roundTrip === true && !!route;
  // the price per seat: at least a short trip's fair share, and never more than a whole private ride there
  const perSeat = money(Number(b.perSeat));
  const short = await rideFares.fareFor(u, { km: 1, minutes: 5, source: 'open' });
  const floor = (await rideFares.offerFloor(u.country, short.fare)) || 0.25;
  if (!(perSeat >= floor)) return res.status(400).json({ code: 'SEAT_TOO_LOW', floor, error: `A seat costs at least $${floor.toFixed(2)}${short.local != null ? ` (${short.symbol}${Math.round(floor * short.local / short.fare).toLocaleString('en-US')})` : ''}.` });
  if (start || loc) {
    const whole = await rideFares.fareFor(u, await routeTrip(start || loc, to.point, u.rideDriver.vehicle)); // v207: the whole run, start to end
    if (whole && whole.fare && perSeat > whole.fare) return res.status(400).json({ code: 'SEAT_TOO_HIGH', max: whole.fare, error: `A seat can't cost more than a whole private ride there ($${whole.fare.toFixed(2)}${whole.local != null ? `, ${whole.symbol}${Math.round(whole.local).toLocaleString('en-US')}` : ''}).` });
  }
  if (await db.find('contracts', c => c.providerId === u.id && c.ride && !c.ride.shared && OPEN_STATUSES.includes(c.status))) return res.status(400).json({ code: 'ON_A_RIDE', error: 'Finish your current ride first, then switch shared rides on.' });
  const rate = short.local != null && short.fare ? short.local / short.fare : null;
  const prev = await sharedForDriver(u);
  if (prev && prev.taken > seats) return res.status(400).json({ error: `${prev.taken} seats are already booked on your trip. Choose at least ${prev.taken}.` });
  await closeShared(u.id, 'replaced');
  const now = new Date();
  const t = { id: `sht_${nanoid(10)}`, driverId: u.id, vehicle: u.rideDriver.vehicle, to: to.point, route, roundTrip, seats, perSeatUsd: perSeat, perSeatLocal: rate != null ? Math.round(perSeat * rate) : null, symbol: short.symbol, currency: short.currency, status: 'open', createdAt: now.toISOString(), closesAt: new Date(now.getTime() + SHARED_HOURS * 3600 * 1000).toISOString() };
  await db.insert('sharedTrips', t);
  // v207: remember the run, so a driver who runs the same route every day switches on with one tap
  if (route) { const fresh = await db.find('users', x => x.id === u.id); await db.update('users', u.id, { rideDriver: { ...fresh.rideDriver, lastSharedRun: { from: b.from ? start : null, via, to: to.point, roundTrip, seats, perSeat } } }); }
  // seats already booked on the trip this one replaces stay with the driver, counted on the new one
  if (prev) for (const c of await db.filter('contracts', c => c.ride && c.ride.shared && c.ride.shared.tripId === prev.id && OPEN_STATUSES.includes(c.status))) await db.update('contracts', c.id, { ride: { ...c.ride, shared: { ...c.ride.shared, tripId: t.id } } });
  res.status(201).json({ shared: await sharedForDriver(u) });
});
router.delete('/rides/driver/shared', requireAuth, requireRole('provider'), sharedLimiter, async (req, res) => {
  const u = await db.find('users', x => x.id === req.user.sub);
  await closeShared(u.id, 'driver');
  res.json({ shared: null });
});

router.post('/rides/:id/arrived', requireAuth, requireRole('provider'), (req, res) => withRide(req, res, 'driver', async (c) => {
  if (c.status !== 'active') return res.status(400).json({ error: `This ride is ${c.status}.` });
  if (c.ride.startedAt) return res.status(400).json({ error: 'The trip has already started.' });
  const ride = { ...c.ride, driverArrivedAt: c.ride.driverArrivedAt || new Date().toISOString() };
  const u = await db.update('contracts', c.id, { ride });
  // v204: where the driver really stopped teaches Trothen where this pick-up place is (src/places.js)
  const lv = c.ride.live;
  if (!c.ride.driverArrivedAt && lv && lv.latitude != null && Date.now() - new Date(lv.at || 0).getTime() < 2 * 60 * 1000 && (lv.accuracyM == null || lv.accuracyM <= 50) && kmBetween(lv, c.ride.pickup) != null && kmBetween(lv, c.ride.pickup) <= 0.5) {
    const drv = await db.find('users', x => x.id === c.providerId);
    places.noteUse(drv, { address: c.ride.pickup.address, latitude: lv.latitude, longitude: lv.longitude, accuracyM: lv.accuracyM }).catch(() => {});
  }
  await notify(c.customerId, '📍', `Your driver has arrived. Check the plate (${ride.plate}) and give them your PIN to start the trip.`, 'bookingUpdates', { section: 'rides' });
  res.json({ ride: await rideView(u, req.user.sub) });
}));
router.post('/rides/:id/location', requireAuth, requireRole('provider'), liveLimiter, (req, res) => withRide(req, res, 'driver', async (c) => {
  // v172: a ride that has ended (or not started) says so with a code, so the driver's phone stops sending at once (as deliveries do).
  if (c.status !== 'active') return res.status(409).json({ code: 'TRACK_CLOSED', error: 'This ride is not open, so your position is not being shared.' });
  if (Array.isArray((req.body || {}).points) && c.status === 'active') { // v111: positions kept while the phone had no signal
    const tm = require('../track-merge');
    const batch = tm.cleanBatch(req.body.points);
    if (!batch.length) return res.status(400).json({ error: 'None of those positions could be used' });
    const live = tm.newestLive(batch, c.ride.live);
    await db.update('contracts', c.id, { ride: { ...c.ride, live, track: tm.mergeTrack(c.ride.track, batch) } });
    const u = await db.find('users', x => x.id === req.user.sub);
    if (u && u.rideDriver) await db.update('users', u.id, { rideDriver: { ...u.rideDriver, lastLocation: live } });
    return res.json({ ok: true, kept: batch.length });
  }
  const { latitude, longitude, accuracyM, speedMps } = req.body || {};
  if (c.status !== 'active' || !isValidCoordinate(latitude, longitude)) return res.status(400).json({ error: 'Not an active ride or bad position.' });
  const now = Date.now();
  if (c.ride.live && now - new Date(c.ride.live.at).getTime() < 5000) return res.json({ ok: true, kept: false });
  const acc = Number(accuracyM);
  const live = { latitude: Math.round(latitude * 1e6) / 1e6, longitude: Math.round(longitude * 1e6) / 1e6, accuracyM: Number.isFinite(acc) && acc > 0 && acc < 100000 ? Math.round(acc) : null, speedKmh: Number.isFinite(Number(speedMps)) && Number(speedMps) >= 0 ? Math.round(Number(speedMps) * 3.6) : null, at: new Date(now).toISOString() };
  let track = Array.isArray(c.ride.track) ? c.ride.track : [];
  const last = track[track.length - 1];
  if (!last || now - last[2] >= 15000) track = [...track, [Math.round(latitude * 1e5) / 1e5, Math.round(longitude * 1e5) / 1e5, now]];
  if (track.length > 400) track = track.filter((_, i) => i === 0 || i % 2 === 0 || i === track.length - 1);
  await db.update('contracts', c.id, { ride: { ...c.ride, live, track } });
  const u = await db.find('users', x => x.id === req.user.sub);
  if (u && u.rideDriver) await db.update('users', u.id, { rideDriver: { ...u.rideDriver, lastLocation: live } });
  res.json({ ok: true, kept: true });
}));
router.post('/rides/:id/start', requireAuth, requireRole('provider'), (req, res) => withRide(req, res, 'driver', async (c) => {
  if (c.status !== 'active') return res.status(400).json({ error: `This ride is ${c.status}.` });
  if (c.ride.startedAt) return res.status(400).json({ error: 'The trip has already started.' });
  if (c.ride.pinLockedUntil && new Date(c.ride.pinLockedUntil) > new Date()) return res.status(429).json({ error: 'Too many wrong PINs. Wait a few minutes, or ask the rider to cancel.' });
  const pin = String((req.body || {}).pin || '').trim();
  if (pin !== c.ride.pin) {
    const attempts = (c.ride.pinAttempts || 0) + 1;
    const locked = attempts >= 5;
    await db.update('contracts', c.id, { ride: { ...c.ride, pinAttempts: locked ? 0 : attempts, pinLockedUntil: locked ? new Date(Date.now() + 10 * 60 * 1000).toISOString() : null } });
    if (locked) await notify(c.customerId, '⚠️', 'Someone entered the wrong trip PIN 5 times. If this is not your driver, do not get in and cancel the ride.', 'bookingUpdates', { section: 'rides' });
    return res.status(400).json({ error: locked ? 'Wrong PIN 5 times. Locked for 10 minutes.' : 'That PIN is not right. Ask the rider for the 4 digits shown in their app.' });
  }
  const { latitude, longitude } = req.body || {};
  const startedAt = new Date().toISOString();
  const passOn = !c.ride.cash && !!(await ridePass.activePass(c.providerId)); // v113: a driver on a pass keeps the whole fare
  const u = await db.update('contracts', c.id, { ride: { ...c.ride, commissionFree: passOn, startedAt, pinAttempts: 0, startLocation: isValidCoordinate(latitude, longitude) ? { latitude, longitude } : null } });
  await notify(c.customerId, '🛵', 'Your trip has started. You can share it with someone you trust from the Rides page.', 'bookingUpdates', { section: 'rides' });
  res.json({ ride: await rideView(u, req.user.sub) });
}));
router.post('/rides/:id/end', requireAuth, requireRole('provider'), (req, res) => withRide(req, res, 'driver', async (c) => {
  if (c.status !== 'active' || !c.ride.startedAt) return res.status(400).json({ error: 'This trip has not started.' });
  // v197: a trip booked without a destination records where it ended (the driver's last position)
  const endedAt = c.ride.live && !c.ride.dropoff ? { latitude: c.ride.live.latitude, longitude: c.ride.live.longitude, address: 'Where the trip ended' } : null;
  const u = await db.update('contracts', c.id, { ride: { ...c.ride, ...(endedAt ? { dropoff: endedAt, km: kmBetween(c.ride.pickup, endedAt) } : {}), endedAt: c.ride.endedAt || new Date().toISOString(), live: null } });
  await notify(c.customerId, '🏁', 'Your driver says you have arrived. If you are at your destination, confirm in the app so the driver is paid.', 'bookingUpdates', { section: 'rides' });
  res.json({ ride: await rideView(u, req.user.sub) });
}));
// v112: the driver has waited at the pickup and the rider has not come. The rider is
// refunded in full (no money is taken without a person looking), the ride ends, and the
// rider gets a strike; three strikes in 30 days pause ride requests for 7 days.
router.post('/rides/:id/no-show', requireAuth, requireRole('provider'), (req, res) => withRide(req, res, 'driver', async (c) => {
  if (c.status !== 'active' || c.ride.startedAt) return res.status(400).json({ error: 'This ride is not waiting at the pickup.' });
  if (!c.ride.driverArrivedAt) return res.status(400).json({ error: 'Tap "I have arrived" first, then wait for the rider.' });
  const waitMin = Number(await getSetting('rideWaitMinutes')) || 10;
  const opens = new Date(c.ride.driverArrivedAt).getTime() + waitMin * 60000;
  if (Date.now() < opens) return res.status(400).json({ error: `Please wait the full ${waitMin} minutes first. You can report it at ${new Date(opens).toISOString().slice(11, 16)} UTC.` });
  const escrow = await db.find('escrowTransactions', e => e.contractId === c.id);
  if (escrow && escrow.status === 'held') await db.update('escrowTransactions', escrow.id, { status: 'refunded' });
  try { await require('../loyalty').givePointsBack(c); } catch (e) { /* best effort */ }
  const u = await db.update('contracts', c.id, { status: 'cancelled', cancelReasonCategory: 'rider_no_show', cancelledByRole: 'provider', protectedCancellation: false, ride: { ...c.ride, noShow: true, live: null, track: null } });
  const rider = await db.find('users', x => x.id === c.customerId);
  if (rider) {
    const cutoff = Date.now() - 30 * 86400000;
    const strikes = [...(rider.rideNoShows || []).filter(t => new Date(t).getTime() > cutoff), new Date().toISOString()];
    const patch = { rideNoShows: strikes };
    if (strikes.length >= 3) patch.rideBlockedUntil = new Date(Date.now() + 7 * 86400000).toISOString();
    await db.update('users', rider.id, patch);
    await notify(rider.id, '⚠️', strikes.length >= 3 ? `The driver waited ${waitMin} minutes for ride #${c.bookingNumber} and you did not come. This is the third time in 30 days, so ride requests are paused for 7 days.${c.ride.cash ? '' : ' You were refunded.'}` : `The driver waited ${waitMin} minutes for ride #${c.bookingNumber} and you did not come, so the ride was cancelled${c.ride.cash ? '' : ' and you were refunded'}. Repeated no-shows pause ride requests.`, 'bookingUpdates', { section: 'rides' });
  }
  res.json({ ride: await rideView(u, req.user.sub) });
}));
router.post('/rides/:id/confirm', requireAuth, requireRider, (req, res) => withRide(req, res, 'rider', async (c) => {
  if (c.status !== 'active' || !c.ride.startedAt) return res.status(400).json({ error: 'This trip has not started yet.' });
  const { completeContractCore } = require('./payments.routes');
  await completeContractCore(c, 0, req.user.sub);
  await db.update('contracts', c.id, { ride: { ...c.ride, endedAt: c.ride.endedAt || new Date().toISOString(), live: null, track: null } });
  const fresh = await db.find('contracts', x => x.id === c.id);
  res.json({ ride: await rideView(fresh, req.user.sub) });
}));

// v113: a problem on a ride that has no held money (a cash ride): overcharging, a rude driver,
// anything the rider or driver wants the Trothen team to look at. It goes to the same list as safety alerts.
router.post('/rides/:id/report', requireAuth, rateLimit({ windowMs: 60 * 1000, max: 6, standardHeaders: true, legacyHeaders: false, message: { error: 'Please wait a moment.' } }), async (req, res) => {
  const c = await db.find('contracts', x => x.id === req.params.id && x.ride && (x.customerId === req.user.sub || x.providerId === req.user.sub));
  if (!c) return res.status(404).json({ error: 'Ride not found' });
  const note = typeof (req.body || {}).note === 'string' ? req.body.note.trim().slice(0, 500) : '';
  if (note.length < 10) return res.status(400).json({ error: 'Tell us what happened in at least a few words.' });
  const me = await db.find('users', u => u.id === req.user.sub);
  const evt = { id: `sos_${nanoid(10)}`, contractId: c.id, bookingNumber: c.bookingNumber, kind: 'report', raisedBy: me.id, raisedByName: me.name, raisedByRole: me.id === c.customerId ? 'rider' : 'driver', location: null, note, status: 'open', createdAt: new Date().toISOString() };
  await db.insert('rideSafetyEvents', evt);
  await notifyAdmins(`Problem reported on ${c.ride.cash ? 'CASH ' : ''}ride #${c.bookingNumber} by the ${evt.raisedByRole} (${me.name}): ${note.slice(0, 120)}`);
  res.status(201).json({ ok: true, message: 'Thank you. The Trothen team has been told and will look into it.' });
});

// v198: rating the driver after a ride, the way ride apps do it: tap 1 to 5 stars, pick what stood out
// (optional), add a word if you like. The rating counts in the driver's average like any review.
// Low ratings with a safety reason go to the Trothen team. Only the rider, once, within RATE_DAYS.
const RATE_GOOD = ['Safe driving', 'Friendly', 'Clean vehicle', 'On time', 'Knew the way'];
const RATE_BAD = ['Unsafe driving', 'Rude', 'Late', 'Dirty vehicle', 'Wrong route', 'Asked for more money'];
const RATE_SAFETY = ['Unsafe driving', 'Asked for more money'];
router.post('/rides/:id/rate', requireAuth, rateLimit({ windowMs: 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Please wait a moment.' } }), async (req, res) => {
  const b = req.body || {};
  const c = await db.find('contracts', x => x.id === req.params.id && x.ride && x.customerId === req.user.sub);
  if (!c) return res.status(404).json({ error: 'Ride not found' });
  if (c.status !== 'completed') return res.status(400).json({ code: 'NOT_FINISHED', error: 'You can rate a ride once it has finished.' });
  const doneAt = (c.ride && c.ride.endedAt) || c.completedAt || c.updatedAt || c.createdAt;
  if (Date.now() - new Date(doneAt).getTime() >= RATE_DAYS * 86400000) return res.status(400).json({ code: 'TOO_LATE', error: `A ride can be rated for ${RATE_DAYS} days after it ends.` });
  const stars = Number(b.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return res.status(400).json({ error: 'Choose from 1 to 5 stars.' });
  const allowed = stars >= 4 ? RATE_GOOD : stars <= 2 ? RATE_BAD : [...RATE_GOOD, ...RATE_BAD];
  const tags = Array.isArray(b.tags) ? [...new Set(b.tags.filter(t => typeof t === 'string' && allowed.includes(t)))].slice(0, 6) : [];
  let note = '';
  if (b.note != null && String(b.note).trim()) {
    const r = require('../validators').cleanText(String(b.note), { label: 'Your comment', min: 3, max: 300, multiline: true });
    if (r.error) return res.status(400).json({ error: r.error });
    note = String(r.value != null ? r.value : b.note).trim().slice(0, 300);
  }
  const lock = 'rate:' + c.id;
  if (bookInFlight.has(lock)) return res.status(409).json({ error: 'Already saving your rating.' });
  bookInFlight.add(lock);
  try {
    if (await db.find('reviews', x => x.contractId === c.id)) return res.status(409).json({ code: 'ALREADY_RATED', error: 'You have already rated this ride.' });
    const me = await db.find('users', u => u.id === req.user.sub);
    const review = { id: `rev_${nanoid(10)}`, contractId: c.id, providerId: c.providerId, kind: 'ride', authorName: firstName(me && me.name), stars, tags,
      text: note || (tags.length ? tags.join(', ') : `${stars}-star ride`), trusted: null, createdAt: new Date().toISOString() };
    await db.insert('reviews', review);
    const all = await db.filter('reviews', x => x.providerId === c.providerId);
    const avg = all.reduce((s, x) => s + Number(x.stars || 0), 0) / all.length;
    await db.update('users', c.providerId, { rating: Math.round(avg * 10) / 10 });
    await notify(c.providerId, '⭐', `A rider rated ride #${c.bookingNumber} ${stars} star${stars === 1 ? '' : 's'}${tags.length ? ': ' + tags.join(', ') : ''}.`, 'bookingUpdates', { section: 'rides' });
    if (stars <= 2 && tags.some(t => RATE_SAFETY.includes(t))) await notifyAdmins(`Low rating (${stars}★) on ride #${c.bookingNumber}: ${tags.join(', ')}${note ? ' · "' + note.slice(0, 120) + '"' : ''}. Open Rides to look into it.`);
    res.status(201).json({ ok: true, stars });
  } finally { bookInFlight.delete(lock); }
});

// Either person can raise an alarm. It goes to the Trothen team straight away.
const sosLimiter = rateLimit({ windowMs: 60 * 1000, max: 6, standardHeaders: true, legacyHeaders: false, message: { error: 'Alert already sent. Please wait a moment.' } });
router.post('/rides/:id/sos', requireAuth, sosLimiter, async (req, res) => {
  const c = await db.find('contracts', x => x.id === req.params.id && x.ride && (x.customerId === req.user.sub || x.providerId === req.user.sub));
  if (!c) return res.status(404).json({ error: 'Ride not found' });
  const { latitude, longitude, note } = req.body || {};
  const me = await db.find('users', u => u.id === req.user.sub);
  const evt = { id: `sos_${nanoid(10)}`, contractId: c.id, bookingNumber: c.bookingNumber, raisedBy: me.id, raisedByName: me.name, raisedByRole: me.id === c.customerId ? 'rider' : 'driver',
    location: isValidCoordinate(latitude, longitude) ? { latitude, longitude } : (c.ride.live || null), note: typeof note === 'string' ? note.trim().slice(0, 300) : '', status: 'open', createdAt: new Date().toISOString() };
  await db.insert('rideSafetyEvents', evt);
  await db.update('contracts', c.id, { ride: { ...c.ride, sos: [...(c.ride.sos || []), { at: evt.createdAt, by: evt.raisedByRole }] } });
  await notifyAdmins(`🚨 SAFETY ALERT on ride #${c.bookingNumber} from the ${evt.raisedByRole} (${me.name}). Open Rides now.`);
  const other = me.id === c.customerId ? c.providerId : c.customerId;
  await notify(other, '🚨', `A safety alert was raised on ride #${c.bookingNumber}. The Trothen team has been told.`, 'bookingUpdates', { section: 'rides' });
  res.status(201).json({ ok: true, message: 'The Trothen team has been alerted. If you are in danger, call your local emergency number now.' });
});

// ── SHARE MY TRIP (public, read-only, no login) ─────────────────────────
const shareLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests.' } });
router.get('/ride-share/:token', shareLimiter, async (req, res) => {
  const t = String(req.params.token || '');
  if (!/^[A-Za-z0-9_-]{24}$/.test(t)) return res.status(404).json({ error: 'This link is not valid.' });
  const c = await db.find('contracts', x => x.ride && x.ride.shareToken === t);
  if (!c) return res.status(404).json({ error: 'This link is not valid.' });
  const driver = await db.find('users', u => u.id === c.providerId);
  const rider = await db.find('users', u => u.id === c.customerId);
  const over = c.status === 'completed' || c.status === 'cancelled' || c.status === 'declined' || c.status === 'expired';
  // v194: a cancelled, declined or expired ride has no completedAt, so its link used to stay open for
  // ever, showing the names, the plate and both addresses. Now every ended trip's link closes an hour
  // after it ended (or, if that time isn't known, a day after the ride was booked).
  const endedAt = c.completedAt || c.cancelledAt || c.declinedAt || c.expiredAt || c.ride.endedAt || c.updatedAt || null;
  const closeAt = endedAt ? new Date(endedAt).getTime() + 3600 * 1000 : new Date(c.createdAt || 0).getTime() + 24 * 3600 * 1000;
  if (over && Date.now() > closeAt) return res.status(410).json({ error: 'This trip has ended and the link has expired.' });
  if (!over && c.createdAt && Date.now() - new Date(c.createdAt).getTime() > 3 * 24 * 3600 * 1000 && !['active'].includes(c.status)) return res.status(410).json({ error: 'This trip has ended and the link has expired.' });
  const live = c.status === 'active' && c.ride.live && (Date.now() - new Date(c.ride.live.at).getTime()) < 10 * 60 * 1000 ? c.ride.live : null;
  res.set('Cache-Control', 'no-store');
  res.json({
    rider: firstName(rider && rider.name), driver: driver ? firstName(driver.name) : null,
    vehicle: c.ride.vehicle, plate: c.status === 'pending_provider_confirmation' ? null : c.ride.plate,
    from: c.ride.pickup.address, to: c.ride.dropoff ? c.ride.dropoff.address : 'Agreed with the driver', destination: c.ride.dropoff ? { latitude: c.ride.dropoff.latitude, longitude: c.ride.dropoff.longitude } : null,
    status: over ? 'ended' : (c.ride.startedAt ? 'on_trip' : (c.status === 'active' ? 'driver_coming' : 'waiting')),
    live: live ? { latitude: live.latitude, longitude: live.longitude, secondsAgo: Math.round((Date.now() - new Date(live.at).getTime()) / 1000) } : null,
  });
});

// ── ADMIN ──────────────────────────────────────────────────────────────
async function adminGate(req, res, next) {
  const m = await db.find('users', u => u.id === req.user.sub);
  if (!m || m.active === false) return res.status(403).json({ error: 'This account has been suspended.' });
  if (!m.isSuperAdmin && m.adminDepartment && !['verification', 'customer_service'].includes(m.adminDepartment) && !require('../admin-permissions').gatePassed(req, m)) return res.status(403).json({ error: `Your admin account is scoped to the ${m.adminDepartment} team and doesn't have access to this.` });
  req.adminUser = m; next();
}
const gate = [requireAuth, requireRole('admin'), adminGate];

// v146: every country Trothen is live in, each with its own Rides switch.
async function rideCountryList(drivers, open) {
  const on = (await getSetting('rideEnabledCountries')) || [];
  const live = (await db.all('countries')).filter(c => c.status === 'live').map(c => c.name);
  const tables = await rideFares.tables();
  const names = [...new Set([...live, ...on.filter(n => !live.some(l => sameText(l, n)))])].sort((a, b) => a.localeCompare(b));
  const users = await db.filter('users', u => u.rideDriver && u.rideDriver.status);
  return names.map(name => {
    const here = users.filter(u => sameText(u.country, name));
    const fares = Object.keys(tables || {}).some(k => sameText(k, name));
    return { name, on: on.some(c => sameText(c, name)), live: live.some(l => sameText(l, name)), approved: here.filter(u => u.rideDriver.status === 'approved').length, pending: here.filter(u => u.rideDriver.status === 'pending').length, online: here.filter(u => isApproved(u) && u.rideDriver.online === true).length, openRides: open.filter(c => here.some(u => u.id === c.providerId)).length, fares };
  });
}
// PUT /api/admin/rides/countries { country, on } — v146: one switch per country (super admin).
router.put('/admin/rides/countries', gate, async (req, res) => {
  if (!req.adminUser.isSuperAdmin) return res.status(403).json({ error: 'This action requires a super admin account' });
  const name = String((req.body && req.body.country) || '').trim(), turnOn = req.body && req.body.on === true;
  const rec = (await db.all('countries')).find(c => sameText(c.name, name));
  const list = ((await getSetting('rideEnabledCountries')) || []).filter(c => !sameText(c, name));
  if (turnOn) {
    if (!rec || rec.status !== 'live') return res.status(400).json({ error: `${name || 'That country'} isn't live on Trothen. Make it live in Admin → Categories & Countries first.` });
    list.push(rec.name);
  }
  await setSetting('rideEnabledCountries', list);
  // v148: what still needs doing in that country (it works meanwhile, with each driver's own rates)
  const warnings = turnOn && rec ? await require('../system-check').gate('rideCountry', { country: rec.name }) : [];
  try { await db.insert('accessLogs', { id: `al_${require('nanoid').nanoid(10)}`, adminId: req.adminUser.id, resourceType: 'rides_country', resourceId: `${rec ? rec.name : name}: ${turnOn ? 'on' : 'off'}`, ipAddress: req.ip, createdAt: new Date().toISOString() }); } catch (e) { /* the switch still works */ }
  res.json({ ok: true, enabledCountries: list, warnings });
});

// ── v147: places (see src/places.js) ─────────────────────────────────────
const places = require('../places');
setTimeout(() => { places.seedStarter().catch(e => console.error('[places] starter list:', e.message)); }, 8000);
const placeLimiter = require('express-rate-limit')({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many searches in a row. Wait a moment.' } });
// GET /api/places/search?q= — my saved places and the country's known places first.
router.get('/places/search', requireAuth, placeLimiter, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  const q = String(req.query.q || '').trim().slice(0, 80);
  const qn = places.norm(q);
  const saved = places.savedOf(me).filter(p => qn.length >= 1 && (places.norm(p.label).includes(qn) || places.norm(p.name).includes(qn))).map(p => ({ ...p, kind: 'saved' }));
  const found = await places.search(me && me.country, q);
  // v167: known places with no pin yet, so the page can say so instead of "Not found".
  res.json({ saved, places: found, unpinned: found.length ? [] : await places.searchUnpinned(me && me.country, q) });
});
// GET /api/places/mine — saved places and the last places I rode from or to.
router.get('/places/mine', requireAuth, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  const rides = (await db.filter('contracts', c => c.ride && c.customerId === req.user.sub)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const recent = []; const seen = new Set();
  for (const c of rides) for (const pt of [c.ride.dropoff, c.ride.pickup]) {
    if (!pt || !pt.address || ['Pickup', 'Destination'].includes(pt.address)) continue;
    const k = places.norm(pt.address); if (seen.has(k)) continue; seen.add(k);
    recent.push({ name: pt.address, latitude: pt.latitude, longitude: pt.longitude });
    if (recent.length >= 5) break;
  }
  res.json({ saved: places.savedOf(me), recent, max: places.MAX_SAVED });
});
router.post('/places/mine', requireAuth, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  const r = places.readSaved(req.body);
  if (r.error) return res.status(400).json({ error: r.error });
  const list = places.savedOf(me).filter(p => !places.sameText(p.label, r.place.label)); // the same label replaces the old one ("Home")
  if (list.length >= places.MAX_SAVED) return res.status(400).json({ error: `You can save up to ${places.MAX_SAVED} places. Remove one first.` });
  list.push(r.place);
  await db.update('users', me.id, { savedPlaces: list });
  res.status(201).json({ saved: list });
});
router.delete('/places/mine/:id', requireAuth, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  const list = places.savedOf(me).filter(p => p.id !== req.params.id);
  await db.update('users', me.id, { savedPlaces: list });
  res.json({ saved: list });
});
// Admin → Rides → Places
router.get('/admin/rides/places', gate, async (req, res) => {
  const country = String(req.query.country || 'Liberia').trim();
  const list = (await db.filter('places', p => places.sameText(p.country, country))).sort((a, b) => (a.status === 'needs_pin') - (b.status === 'needs_pin') || a.name.localeCompare(b.name));
  const sugg = (await db.filter('placeSuggestions', x => places.sameText(x.country, country) && (x.riders || 0) >= places.SUGGEST_AFTER && !x.dismissed)).sort((a, b) => (b.riders || 0) - (a.riders || 0));
  res.json({
    country, kinds: places.KINDS,
    places: list.map(p => ({ ...places.publicPlace(p), status: p.status, uses: p.uses || 0, learned: /learned/.test(p.source || ''), learnedFrom: p.learnedFrom || null, aliases: p.aliases || [], riderPinHint: p.status === 'needs_pin' && (p.riderPins || []).length >= 2 ? places.middle(p.riderPins) : null })),
    suggestions: sugg.map(x => ({ id: x.id, name: x.name, riders: x.riders, at: places.middle(x.pins) })),
    counts: { live: list.filter(p => p.status === 'live').length, needsPin: list.filter(p => p.status === 'needs_pin').length },
  });
});
function readPlaceBody(b, existing) {
  const out = {};
  if (b.name !== undefined || !existing) { const n = String(b.name || '').trim(); if (n.length < 2 || n.length > 80) return { error: 'Give the place a name (2 to 80 characters)' }; out.name = n; }
  if (b.area !== undefined) out.area = String(b.area || '').trim().slice(0, 60);
  if (b.kind !== undefined) out.kind = places.KINDS.includes(b.kind) ? b.kind : 'other';
  if (b.aliases !== undefined) out.aliases = (Array.isArray(b.aliases) ? b.aliases : String(b.aliases || '').split(',')).map(x => String(x).trim()).filter(x => x.length >= 2).slice(0, 8).map(x => x.slice(0, 60));
  if (b.latitude !== undefined || b.longitude !== undefined) {
    const lat = Number(b.latitude), lng = Number(b.longitude);
    if (!isValidCoordinate(lat, lng) || (lat === 0 && lng === 0)) return { error: 'Pin the place on the map' };
    out.latitude = Math.round(lat * 1e6) / 1e6; out.longitude = Math.round(lng * 1e6) / 1e6; out.status = 'live';
  }
  return { out };
}
router.post('/admin/rides/places', gate, async (req, res) => {
  const b = req.body || {};
  const r = readPlaceBody(b, null); if (r.error) return res.status(400).json({ error: r.error });
  if (r.out.latitude === undefined) return res.status(400).json({ error: 'Pin the place on the map' });
  const country = String(b.country || 'Liberia').trim();
  if (await db.find('places', p => places.sameText(p.country, country) && places.sameText(p.name, r.out.name))) return res.status(409).json({ error: 'A place with that name is already on the list. Edit it instead.' });
  const place = { id: `pl_${nanoid(10)}`, country, area: '', kind: 'other', aliases: [], uses: 0, source: 'team', createdBy: req.adminUser.id, createdAt: new Date().toISOString(), ...r.out };
  await db.insert('places', place);
  if (b.fromSuggestion) { const sg = await db.find('placeSuggestions', x => x.id === b.fromSuggestion); if (sg) await db.update('placeSuggestions', sg.id, { dismissed: true, acceptedAs: place.id }); }
  res.status(201).json({ place: places.publicPlace(place) });
});
router.patch('/admin/rides/places/:id', gate, async (req, res) => {
  const p = await db.find('places', x => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Place not found' });
  const r = readPlaceBody(req.body || {}, p); if (r.error) return res.status(400).json({ error: r.error });
  await db.update('places', p.id, { ...r.out, updatedBy: req.adminUser.id, updatedAt: new Date().toISOString() });
  res.json({ ok: true });
});
router.delete('/admin/rides/places/:id', gate, async (req, res) => {
  const p = await db.find('places', x => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Place not found' });
  await db.remove('places', p.id);
  res.json({ ok: true });
});
router.post('/admin/rides/places/suggestions/:id/dismiss', gate, async (req, res) => {
  const sg = await db.find('placeSuggestions', x => x.id === req.params.id);
  if (!sg) return res.status(404).json({ error: 'Suggestion not found' });
  await db.update('placeSuggestions', sg.id, { dismissed: true });
  res.json({ ok: true });
});

router.get('/admin/rides/overview', gate, async (req, res) => {
  const drivers = await db.filter('users', u => u.rideDriver && u.rideDriver.status);
  const by = (s) => drivers.filter(u => u.rideDriver.status === s).length;
  const open = await db.filter('contracts', c => c.ride && OPEN_STATUSES.includes(c.status));
  const sos = (await db.all('rideSafetyEvents')).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 30);
  res.json({
    settings: { passEnabled: (await getSetting('ridePassEnabled')) !== false, passPlans: await ridePass.plans(), passFreeDays: await ridePass.freeDays(), cashEnabled: (await getSetting('rideCashEnabled')) === true, autoReleaseHours: await getSetting('rideAutoReleaseHours'), noStartHours: await getSetting('rideNoStartHours'), stuckHours: await getSetting('rideStuckHours'), waitMinutes: await getSetting('rideWaitMinutes'), trackKeepDays: await getSetting('rideTrackKeepDays'), enabledCountries: await getSetting('rideEnabledCountries'), maxKm: await getSetting('rideMaxKm'), searchKm: await getSetting('rideSearchKm'), answerMinutes: await getSetting('rideAnswerMinutes'), feePercent: await getSetting('rideFeePercent'), commissionPercent: await getSetting('rideCommissionPercent'), requireInsurance: (await getSetting('rideRequireInsurance')) !== false, motorbikeNight: await getSetting('rideMotorbikeNight'), rulesVersion: await getSetting('rideRulesVersion'), rulesRider: await getSetting('rideRulesRider'), rulesDriver: await getSetting('rideRulesDriver') },
    canEditSettings: req.adminUser.isSuperAdmin === true,
    docKinds: DOC_KINDS, docRules: (await getSetting('rideDocRules')) || [], standardDocs: await requiredDocs('', ''),
    counts: { pending: by('pending'), approved: by('approved'), rejected: by('rejected'), suspended: by('suspended'), openRides: open.length, openAlerts: sos.filter(s => s.status === 'open').length },
    applications: (await Promise.all(drivers.filter(u => ['pending', 'approved', 'suspended'].includes(u.rideDriver.status)).map(async u => ({ u, req1: await requiredDocs(u.country, u.rideDriver.vehicle) })))).sort((a, b) => (a.u.rideDriver.status === 'pending' ? -1 : 1) - (b.u.rideDriver.status === 'pending' ? -1 : 1)).slice(0, 100).map(({ u, req1 }) => ({
      userId: u.id, name: u.name, country: u.country, city: u.city, status: u.rideDriver.status, vehicle: u.rideDriver.vehicle, make: u.rideDriver.make, plate: u.rideDriver.plate,
      licenceNumber: u.rideDriver.licenceNumber, licenceExpiry: u.rideDriver.licenceExpiry, insuranceExpiry: u.rideDriver.insuranceExpiry || null, roadworthyExpiry: u.rideDriver.roadworthyExpiry || null, helmet: u.rideDriver.helmet === true, submittedAt: u.rideDriver.submittedAt || null,
      docs: Object.fromEntries(Object.keys(DOC_KINDS).map(k => [k, !!(u.rideDriver.docs && u.rideDriver.docs[k])])), required: req1, missing: req1.filter(k => !(u.rideDriver.docs && u.rideDriver.docs[k])), jobs: u.jobs || 0, rating: u.rating || null,
    })),
    countryList: await rideCountryList(drivers, open),
    alerts: sos,
    passes: await ridePass.stats(),
    // the 40 most recent rides, so support can answer "what happened to my ride?"
    recent: await Promise.all((await db.filter('contracts', c => !!c.ride)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 40).map(async c => {
      const rd = await db.find('users', u => u.id === c.customerId), dr = await db.find('users', u => u.id === c.providerId);
      return { id: c.id, number: c.bookingNumber, status: c.status, createdAt: c.createdAt, rider: rd ? rd.name : '', driver: dr ? dr.name : '', vehicle: c.ride.vehicle, km: c.ride.km, fare: c.amount, from: c.ride.pickup && c.ride.pickup.address, to: c.ride.dropoff && c.ride.dropoff.address,
        sos: (c.ride.sos || []).length, note: [c.ride.cash ? 'Cash' : '', c.ride.noShow ? 'Rider did not show' : c.ride.autoReleased ? (c.ride.cash ? 'Closed automatically' : 'Paid automatically') : c.cancelReasonCategory === 'ride_not_started' ? 'Never started' : c.ride.stuckAlertedAt && c.status === 'active' ? 'Stuck: not ended' : ''].filter(Boolean).join(' · ') };
    })),
  });
});
router.get('/admin/rides/applications/:userId/doc/:kind', gate, async (req, res) => {
  const u = await db.find('users', x => x.id === req.params.userId);
  const d = u && u.rideDriver && u.rideDriver.docs && u.rideDriver.docs[req.params.kind];
  if (!d) return res.status(404).json({ error: 'Document not found' });
  const fp = path.join(require('../uploads').PRIVATE_UPLOADS_DIR, path.basename(String(d.filename)));
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'File is missing on disk' });
  let buf; try { buf = require('../file-crypto').readPossiblyEncrypted(fp); } catch (e) { console.error('[private-file] could not open:', e.message); return res.status(500).json({ error: 'This file could not be opened. Please try again, or contact support.' }); }
  res.set('Cache-Control', 'no-store, private'); res.set('X-Content-Type-Options', 'nosniff'); res.set('Content-Type', ['image/jpeg', 'image/png', 'application/pdf'].includes(d.mimeType) ? d.mimeType : 'application/octet-stream');
  res.send(buf);
});
router.post('/admin/rides/applications/:userId/decision', gate, async (req, res) => {
  const u = await db.find('users', x => x.id === req.params.userId && x.rideDriver);
  if (!u) return res.status(404).json({ error: 'Application not found' });
  const { decision, reason } = req.body || {};
  if (!['approve', 'reject', 'suspend'].includes(decision)) return res.status(400).json({ error: 'decision must be approve, reject or suspend' });
  const why = typeof reason === 'string' ? reason.trim().slice(0, 300) : '';
  if (decision !== 'approve' && why.length < 5) return res.status(400).json({ error: 'Give the driver a short reason.' });
  const r = u.rideDriver;
  if (decision === 'approve') {
    const need = await requiredDocs(u.country, r.vehicle);
    if (r.status !== 'pending' || need.some(k => !(r.docs && r.docs[k]))) return res.status(400).json({ error: 'Only a submitted application with every required document can be approved.' });
  }
  const status = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'suspended';
  // v142: an approved driver is also listed like any pro, under "Driver for Hire" (hired by the trip or
  // the day), since their licence and vehicle were just checked. Paused again if their driving is.
  const DRIVER_CAT = 'Driver for Hire';
  let extraSkills = Array.isArray(u.extraSkills) ? u.extraSkills.slice() : null;
  const catOn = await db.find('categories', c => c.name === DRIVER_CAT && c.active);
  if (catOn && u.category !== DRIVER_CAT) {
    const now = new Date().toISOString(); const list = extraSkills || [];
    const had = list.find(s => s.category === DRIVER_CAT);
    if (decision === 'approve') {
      if (had && had.via === 'rides') Object.assign(had, { status: 'approved', decidedAt: now });
      else if (!had && list.length < require('../store').maxExtraSkillsFor(u)) list.push({ category: DRIVER_CAT, status: 'approved', requestedAt: now, decidedAt: now, via: 'rides' });
    } else if (had && had.via === 'rides') Object.assign(had, { status: 'paused', decidedAt: now });
    extraSkills = list;
  }
  await db.update('users', u.id, { ...(extraSkills ? { extraSkills } : {}), rideDriver: { ...r, status, online: false, onlineUntil: null, rejectReason: decision === 'approve' ? null : why, reviewedBy: req.adminUser.id, reviewedAt: new Date().toISOString() } });
  try { await db.insert('accessLogs', { id: `al_${nanoid(10)}`, adminId: req.adminUser.id, resourceType: 'ride_driver', resourceId: `${decision} ${u.id}`.slice(0, 250), ipAddress: req.ip, createdAt: new Date().toISOString() }); } catch (e) {}
  await notify(u.id, decision === 'approve' ? '✅' : '⚠️', decision === 'approve' ? 'You are approved as a ride driver. Go to Rides and switch to online to get requests.' : `Your ride driver application was ${decision === 'reject' ? 'not approved' : 'paused'}: ${why}`, null, { section: 'rides' });
  res.json({ ok: true, status });
});
router.post('/admin/rides/alerts/:id/resolve', gate, async (req, res) => {
  const e = await db.find('rideSafetyEvents', x => x.id === req.params.id);
  if (!e) return res.status(404).json({ error: 'Alert not found' });
  await db.update('rideSafetyEvents', e.id, { status: 'resolved', resolvedBy: req.adminUser.id, resolvedAt: new Date().toISOString() });
  res.json({ ok: true });
});
// v142: Admin → Rides → Fares: Trothen's fare per country and vehicle, the
// fuel price link, the night extra and the driver band, with what riders
// have actually paid per km in the last 30 days.
router.get('/admin/rides/fares', gate, async (req, res) => {
  const tables = await rideFares.tables();
  const since = Date.now() - 30 * 24 * 3600 * 1000;
  const rides = await db.filter('contracts', c => c.ride && c.status === 'completed' && Date.parse(c.createdAt) >= since && c.ride.km > 0);
  const users = new Map((await db.filter('users', u => u.rideDriver)).map(u => [u.id, u]));
  const stats = {};
  for (const c of rides) {
    const d = users.get(c.providerId); const country = d ? d.country : '?'; const k = `${country}|${c.ride.vehicle}`;
    const s = stats[k] || (stats[k] = { country, vehicle: c.ride.vehicle, rides: 0, km: 0, usd: 0, local: 0, localRides: 0, currency: (c.ride.fare && c.ride.fare.currency) || null });
    s.rides += 1; s.km += c.ride.km; s.usd += c.amount || 0;
    if (c.ride.fare && c.ride.fare.local != null) { s.local += (c.amount === c.driverFare ? c.ride.fare.local : (c.amount || 0) * (c.ride.fare.local / (c.driverFare || c.amount || 1))); s.localRides += 1; }
  }
  const list = Object.values(stats).map(s => ({ country: s.country, vehicle: s.vehicle, rides: s.rides, avgKm: Math.round(s.km / s.rides * 10) / 10, usdPerKm: Math.round(s.usd / s.km * 100) / 100, localPerKm: s.localRides === s.rides && s.currency ? Math.round(s.local / s.km) : null, currency: s.currency }));
  res.json({ tables, vehicles: rideFares.VEHICLES, enabledCountries: await getSetting('rideEnabledCountries'), routing: require('../road-route').routingOn(), stats: list });
});
router.put('/admin/rides/fares', gate, async (req, res) => {
  if (!req.adminUser.isSuperAdmin) return res.status(403).json({ error: 'This action requires a super admin account' });
  const { country, table, remove } = req.body || {};
  const all = { ...(await rideFares.savedTables()) }; // v166: starter fares are not saved until the team saves them
  const key = Object.keys(all).find(k => sameText(k, country)) || String(country || '').trim();
  if (remove === true) { delete all[key]; }
  else {
    const c = rideFares.cleanTable(String(country || ''), table);
    if (c.error) return res.status(400).json({ error: c.error });
    const before = all[key];
    all[key] = c.table;
    // Drivers are told when their fares move because the fuel price changed.
    if (before && rideFares.fuelFactor(before) !== rideFares.fuelFactor(c.table)) {
      const drivers = await db.filter('users', u => u.rideDriver && u.rideDriver.status === 'approved' && sameText(u.country, key));
      const change = Math.round((rideFares.fuelFactor(c.table) / rideFares.fuelFactor(before) - 1) * 1000) / 10;
      for (const d of drivers) await notify(d.id, '⛽', `The fuel price changed, so Trothen's ride fares in ${key} ${change >= 0 ? 'went up' : 'went down'} by ${Math.abs(change)}%. Riders see the new fares now.`, 'bookingUpdates', { section: 'rides' });
    }
  }
  await setSetting('rideFareTables', all);
  try { await db.insert('accessLogs', { id: `al_${nanoid(10)}`, adminId: req.adminUser.id, resourceType: 'ride_fares', resourceId: String(key).slice(0, 60), ipAddress: req.ip, createdAt: new Date().toISOString() }); } catch (e) {}
  res.json({ ok: true, tables: all });
});

router.put('/admin/rides/settings', gate, async (req, res) => {
  if (!req.adminUser.isSuperAdmin) return res.status(403).json({ error: 'This action requires a super admin account' });
  const { docRules, enabledCountries, maxKm, searchKm, answerMinutes, payMinutes, feePercent, commissionPercent, requireInsurance, motorbikeNight, rulesRider, rulesDriver, autoReleaseHours, noStartHours, stuckHours, waitMinutes, trackKeepDays, passEnabled, passPlans, cashEnabled, passFreeDays } = req.body || {};
  if (passFreeDays !== undefined) { if (!Number.isInteger(passFreeDays) || passFreeDays < 0 || passFreeDays > 30) return res.status(400).json({ error: 'The free first pass: 0 to 30 days (0 = off).' }); await setSetting('ridePassFreeDays', passFreeDays); } // v164
  if (passEnabled !== undefined) await setSetting('ridePassEnabled', passEnabled === true);
  if (cashEnabled !== undefined) await setSetting('rideCashEnabled', cashEnabled === true);
  if (passPlans !== undefined) {
    const list = Array.isArray(passPlans) ? passPlans.map(p => ({ id: String(p && p.id || '').trim().toLowerCase(), label: String(p && p.label || '').trim(), days: Number(p && p.days), priceUsd: Number(p && p.priceUsd) })) : null;
    if (!list || list.length < 1 || list.length > 6 || list.some(p => !ridePass.cleanPlan(p)) || new Set(list.map(p => p.id)).size !== list.length) return res.status(400).json({ error: 'Passes: between 1 and 6, each with a short name, a number of days (1 to 366) and a price (US$0.50 to $1,000), and no two the same.' });
    await setSetting('ridePassPlans', list);
  }
  if (docRules !== undefined) {
    // v114: papers by country and vehicle. Each rule lists every paper required for that country+vehicle ('*' = any).
    const list = Array.isArray(docRules) ? docRules.map(r => ({ country: String((r && r.country) || '').trim(), vehicle: String((r && r.vehicle) || '').trim().toLowerCase(), docs: Array.isArray(r && r.docs) ? [...new Set(r.docs.map(k => String(k).trim().toLowerCase()))] : null })) : null;
    const bad = !list || list.length > 60 || list.some(r => !r.docs || r.country.length < 1 || r.country.length > 60 || !(r.vehicle === '*' || RIDE_VEHICLES[r.vehicle]) || !r.docs.length || r.docs.some(k => !DOC_KINDS[k]) || !['licence', 'registration', 'vehicle'].every(k => r.docs.includes(k)));
    if (bad) return res.status(400).json({ error: 'Each paper rule needs a country (or *), a vehicle (or *), and a list of known papers that includes at least licence, registration and vehicle.' });
    if (new Set(list.map(r => r.country.toLowerCase() + '|' + r.vehicle)).size !== list.length) return res.status(400).json({ error: 'Two paper rules are for the same country and vehicle. Keep one.' });
    await setSetting('rideDocRules', list);
  }
  if (requireInsurance !== undefined) await setSetting('rideRequireInsurance', requireInsurance === true);
  if (motorbikeNight !== undefined) {
    const n = motorbikeNight || {};
    if (!Number.isInteger(n.startHour) || !Number.isInteger(n.endHour) || n.startHour < 0 || n.startHour > 23 || n.endHour < 0 || n.endHour > 23 || n.startHour === n.endHour) return res.status(400).json({ error: 'Night hours must be two different whole hours from 0 to 23' });
    await setSetting('rideMotorbikeNight', { enabled: n.enabled === true, startHour: n.startHour, endHour: n.endHour });
  }
  for (const [k, v, key] of [['rider', rulesRider, 'rideRulesRider'], ['driver', rulesDriver, 'rideRulesDriver']]) {
    if (v === undefined) continue;
    if (typeof v !== 'string' || v.trim().length < 50 || v.length > 8000) return res.status(400).json({ error: `The ${k} rules must be between 50 and 8,000 characters` });
    if (v.trim() !== String(await getSetting(key)).trim()) { await setSetting(key, v.trim()); await setSetting('rideRulesVersion', Number(await getSetting('rideRulesVersion')) + 1); }
  }
  if (enabledCountries !== undefined) {
    if (!Array.isArray(enabledCountries) || enabledCountries.length > 60 || enabledCountries.some(c => typeof c !== 'string' || c.trim().length < 2 || c.length > 60)) return res.status(400).json({ error: 'Pick the countries where rides are on' });
    await setSetting('rideEnabledCountries', [...new Set(enabledCountries.map(c => c.trim()))]);
  }
  const num = async (key, v, lo, hi, label) => { if (v === undefined) return null; if (typeof v !== 'number' || v < lo || v > hi) return `${label} must be between ${lo} and ${hi}`; await setSetting(key, v); return null; };
  for (const err of [await num('rideMaxKm', maxKm, 2, 200, 'Longest ride (km)'), await num('rideSearchKm', searchKm, 1, 100, 'Driver search distance (km)'), await num('rideAnswerMinutes', answerMinutes, 1, 30, 'Minutes to answer'), ...(payMinutes !== undefined ? [await num('ridePayMinutes', payMinutes, 2, 30, 'Minutes for the rider to pay')] : []), await num('rideFeePercent', feePercent, 0, 30, 'Trothen share (%)'), await num('rideCommissionPercent', commissionPercent, 0, 30, 'Driver commission (%)'), await num('rideAutoReleaseHours', autoReleaseHours, 0, 168, 'Hours before the fare is released automatically (0 = never)'), await num('rideNoStartHours', noStartHours, 1, 48, 'Hours before a ride that never started is cancelled'), await num('rideStuckHours', stuckHours, 1, 48, 'Hours before an unfinished trip is flagged'), await num('rideWaitMinutes', waitMinutes, 3, 30, 'Minutes a driver waits for a rider'), await num('rideTrackKeepDays', trackKeepDays, 1, 365, 'Days GPS routes are kept')]) if (err) return res.status(400).json({ error: err });
  try { await db.insert('accessLogs', { id: `al_${nanoid(10)}`, adminId: req.adminUser.id, resourceType: 'ride_settings', resourceId: JSON.stringify(req.body).slice(0, 240), ipAddress: req.ip, createdAt: new Date().toISOString() }); } catch (e) {}
  res.json({ ok: true });
});

module.exports = router;
module.exports.isApproved = isApproved;
module.exports.passOnAutoMatch = passOnAutoMatch; // v197
