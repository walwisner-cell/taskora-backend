// v178: the demo world the help videos are recorded in (a throw-away copy, never real data):
// people in Monrovia, Liberia, a store with goods, a driver online, a job, a chat.
'use strict';
const path = require('path');
const fs = require('fs');

const MONROVIA = { latitude: 6.3007, longitude: -10.7969, accuracy: 15 };

let ROOTDIR;
const R = (p) => require(path.join(ROOTDIR, 'src', p));

async function token(uid) {
  const db = R('db.js');
  const u = await db.find('users', x => x.id === uid);
  return R('auth.js').signToken(u, 'film');
}

// A simple picture of a good (a coloured card with an icon), so goods have photos.
function productPng(color, label) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#F2F4F7"/><rect x="90" y="90" width="420" height="420" rx="40" fill="${color}"/><text x="300" y="330" font-family="Arial" font-size="56" font-weight="700" fill="#fff" text-anchor="middle">${label}</text></svg>`;
  try { return require('sharp')(Buffer.from(svg)).png().toBuffer(); } catch (e) { return null; }
}

async function prepare(root) {
  ROOTDIR = root;
  const db = R('db.js');
  const { CURRENT_TERMS_VERSION } = R('terms.js');
  const { setSetting, getSetting } = R('platform-settings.js');
  const now = new Date().toISOString();
  await setSetting('rideEnabledCountries', ['Liberia']).catch(() => {});
  const ver = await getSetting('rideRulesVersion').catch(() => null);
  const rr = { rider: { version: ver, at: now }, driver: { version: ver, at: now } };
  const L = { verified: true, termsVersion: CURRENT_TERMS_VERSION, onHold: false, active: true, country: 'Liberia', city: 'Monrovia', rideRules: rr };
  // customers
  await db.update('users', 'u_jordan', { ...L, name: 'Jordan Diaz', latitude: MONROVIA.latitude, longitude: MONROVIA.longitude });
  // a pro with a store (clothes, phones and building goods)
  await db.update('users', 'u_james', { ...L, name: 'James Roberts', proMode: 'both', extraSkills: [{ category: 'Pick & Drop', status: 'approved', requestedAt: now, decidedAt: now }],
    store: { name: 'James Phones & Hardware', description: 'Phones, clothes and building materials in Sinkor', open: true, approval: { status: 'approved' }, liveGoods: 3, rulesVersion: 1, options: { deliveryMethods: ['pickup', 'driver'], pickupPlace: 'Sinkor, 12th Street', pickupLocation: { latitude: 6.2860, longitude: -10.7650 } } } });
  // a driver, online near the rider
  await db.update('users', 'u_emeka', { ...L, name: 'Emeka Nimely', rideDriver: { status: 'approved', vehicle: 'motorbike', plate: 'MC-4471', make: 'Haojue 150', licenceExpiry: '2030-01-01', insuranceExpiry: '2030-01-01', helmet: true, cash: true, online: true, onlineUntil: new Date(Date.now() + 8 * 3600e3).toISOString(), lastLocation: { latitude: 6.3035, longitude: -10.7930, at: now } } });
  for (const id of ['u_marcus', 'u_sofia', 'u_aisha']) await db.update('users', id, { ...L }).catch(() => {});
  // v207: shared rides. Musa runs Broad Street → ELWA Junction → Red Light and back, with seats free, so the
  // rider sees "Shared rides going your way". Samuel drives a car with shared rides off (the driver's video).
  const online = { online: true, onlineUntil: new Date(Date.now() + 8 * 3600e3).toISOString() };
  const car = (make, plate, lat, lng) => ({ status: 'approved', vehicle: 'car', plate, make, licenceExpiry: '2030-01-01', insuranceExpiry: '2030-01-01', acceptsCash: true, ...online, lastLocation: { latitude: lat, longitude: lng, at: now } });
  await db.update('users', 'u_deshawn', { ...L, acceptingBookings: true, name: 'Musa Kamara', rideDriver: car('Toyota Corolla', 'LB-2210', 6.3080, -10.8010) }).catch(() => {});
  await db.update('users', 'u_keisha', { ...L, acceptingBookings: true, name: 'Samuel Doe', rideDriver: { ...car('Nissan Sunny', 'LB-5532', 6.3015, -10.7975), lastSharedRun: null } }).catch(() => {});
  for (const t of await db.filter('sharedTrips', x => x.status === 'open')) await db.update('sharedTrips', t.id, { status: 'closed', closedAt: now, closedWhy: 'film' });
  const run = [{ latitude: 6.3150, longitude: -10.8070, address: 'Broad Street' }, { latitude: 6.3007, longitude: -10.7969, address: 'ELWA Junction' }, { latitude: 6.2785, longitude: -10.7505, address: 'Red Light' }];
  const trip = { id: 'sht_film_musa', driverId: 'u_deshawn', vehicle: 'car', to: run[2], route: run, roundTrip: true, seats: 3, perSeatUsd: 1.25, perSeatLocal: 250, symbol: 'L$', currency: 'LRD', status: 'open', createdAt: now, closesAt: new Date(Date.now() + 4 * 3600e3).toISOString() };
  if (await db.find('sharedTrips', x => x.id === trip.id)) await db.update('sharedTrips', trip.id, trip); else await db.insert('sharedTrips', trip);
  // someone who has not sent their ID yet (for the verification video)
  await db.update('users', 'u_chioma', { ...L, verified: false, name: 'Chioma Kollie' }).catch(() => {});
  // v186: the public video gets its own copy of her, because the Admin videos give u_chioma an ID
  // waiting for review, and then the "Verify Now" prompt (rightly) no longer appears for her.
  const ch = await db.find('users', x => x.id === 'u_chioma');
  if (ch) {
    for (const v of await db.filter('verifications', x => x.userId === 'u_film_verify')) await db.update('verifications', v.id, { status: 'superseded' });
    const copy = { ...ch, ...L, id: 'u_film_verify', email: 'film.verify@example.com', verified: false, name: 'Chioma Kollie', termsVersion: CURRENT_TERMS_VERSION };
    if (await db.find('users', x => x.id === 'u_film_verify')) await db.update('users', 'u_film_verify', copy); else await db.insert('users', copy);
  }
  await db.update('users', 'u_superadmin', { termsVersion: CURRENT_TERMS_VERSION }).catch(() => {});
  // photos and goods
  const up = process.env.UPLOADS_DIR; fs.mkdirSync(up, { recursive: true });
  const pics = [['phone', '#1F5FBF', 'Galaxy A15'], ['dress', '#C1554D', 'Maxi dress'], ['cement', '#5B6B80', 'Cement 50kg']];
  for (const [n, c, l] of pics) { const b = await productPng(c, l); if (b) fs.writeFileSync(path.join(up, `store_u_james_${n}.png`), b); }
  const goods = [
    { id: 'good_phone', name: 'Samsung Galaxy A15, 128 GB, Black', description: 'Brand new, sealed in the box.\nDual SIM, 4G.\n1-year warranty.', price: 150, marketCategory: 'Phones & Tablets', photoUrls: ['/uploads/store_u_james_phone.png'], stock: 6, size: 'small',
      specs: { model: 'Galaxy A15', storage: '128 GB', ram: '4 GB', colour: 'Black', network: '4G LTE', sim: 'Dual SIM', locked: 'Unlocked (any network)', warranty: '1 year' } },
    { id: 'good_dress', name: "Women's floral maxi dress", description: 'Material: 100% cotton.\nFit: true to size.\nCare: hand wash in cold water.', price: 25, marketCategory: 'Fashion & Clothing', photoUrls: ['/uploads/store_u_james_dress.png'], variantName: 'Size', size: 'small',
      variants: [{ id: 'v_s', label: 'S', stock: 3 }, { id: 'v_m', label: 'M', stock: 4 }, { id: 'v_l', label: 'L', stock: 5 }],
      sizeChart: { unit: 'cm', measures: ['bust', 'waist', 'length'], rows: [{ size: 'S', values: { bust: 86, waist: 66, length: 140 } }, { size: 'M', values: { bust: 91, waist: 71, length: 141 } }, { size: 'L', values: { bust: 96, waist: 76, length: 142 } }] } },
    { id: 'good_cement', name: 'Portland cement, 50 kg bag', description: 'Grade 42.5N. Delivered by truck for 20 bags or more.', price: 9, marketCategory: 'Building & Hardware', photoUrls: ['/uploads/store_u_james_cement.png'], stock: 200, size: 'medium',
      specs: { material: 'Portland cement', grade: 'Cement 42.5N (EN 197-1)', saleUnit: 'Bag', weight: '50 kg' } },
  ];
  for (const g of goods) {
    const have = await db.find('storeGoods', x => x.id === g.id);
    const rec = { providerId: 'u_james', priceCurrency: 'USD', status: 'approved', forSale: true, condition: 'new', createdAt: now, ...g };
    if (have) await db.update('storeGoods', g.id, rec); else await db.insert('storeGoods', rec);
  }
  try { await R('store.js').refreshStoreLive('u_james'); } catch (e) {}
  // for the Admin videos: a good waiting to be checked, and a Market listing held for a check
  const b = await productPng('#2E8C6F', 'Spark 20'); if (b) fs.writeFileSync(path.join(up, 'store_u_james_spark.png'), b);
  if (!(await db.find('storeGoods', x => x.id === 'good_spark'))) await db.insert('storeGoods', { id: 'good_spark', providerId: 'u_james', name: 'Tecno Spark 20, 256 GB', description: 'New, sealed. Dual SIM.', price: 135, priceCurrency: 'USD', status: 'pending', forSale: true, condition: 'new', marketCategory: 'Phones & Tablets', photoUrls: ['/uploads/store_u_james_spark.png'], stock: 4, specs: { model: 'Spark 20', storage: '256 GB', ram: '8 GB', network: '4G LTE', sim: 'Dual SIM', locked: 'Unlocked (any network)' }, createdAt: now, updatedAt: now });
  const c = await productPng('#8C6423', 'Drill'); if (c) fs.writeFileSync(path.join(up, 'market_u_jordan_drill.png'), c);
  if (!(await db.find('marketListings', x => x.id === 'ml_drill'))) await db.insert('marketListings', { id: 'ml_drill', sellerId: 'u_jordan', title: 'Bosch drill, 650 W, with case', description: 'Used twice. Works perfectly. Comes with its case.', category: 'Tools & Equipment', condition: 'like_new', price: 45, currency: 'USD', priceUsd: 45, photoUrls: ['/uploads/market_u_jordan_drill.png'], pickupPlace: 'Sinkor', protected: true, cash: true, driver: true, status: 'review', reviewReasons: ['A new seller with a high price for the category'], reports: [], views: 3, city: 'Monrovia', country: 'Liberia', ownerAttestedAt: now, createdAt: now, expiresAt: new Date(Date.now() + 30 * 864e5).toISOString(), specs: { model: 'GSB 650', powerSource: 'Mains (corded)', power: 650 } });
  // v181: places to stay, for the Rentals videos (Marcus is the host; Jordan books)
  const rooms = [['1', '#2F6F8F', 'Sitting room'], ['2', '#7A5C99', 'Bedroom'], ['3', '#3E8E6A', 'Kitchen'], ['4', '#9A6B3F', 'Outside']];
  for (const [n, col, l] of rooms) { const p = await productPng(col, l); if (p) fs.writeFileSync(path.join(up, `rental_u_marcus_${n}.png`), p); }
  const RN = R('rentals.js');
  const marcus = await db.find('users', x => x.id === 'u_marcus');
  const places = [
    { id: 'rl_demo_sinkor', title: '2-bedroom apartment in Sinkor', description: 'A quiet, clean apartment near the beach, with a generator and a water tank. Five minutes from Tubman Boulevard.', propertyType: 'apartment', bedrooms: 2, bathrooms: 1, maxGuests: 4, amenities: ['generator', 'water_tank', 'wifi', 'security_guard'], rules: 'No smoking inside. Quiet after 22:00.', community: 'Sinkor, 12th Street', city: 'Monrovia', address: 'House 14, 12th Street, behind the Total station, Sinkor', location: { latitude: 6.2891, longitude: -10.7712 }, photoUrls: ['1', '2', '3', '4'].map(n => `/uploads/rental_u_marcus_${n}.png`), stay: { price: 40, currency: 'USD', cleaningFee: 10, minNights: 2, maxNights: 30, checkInFrom: '14:00', checkOutBy: '11:00', cancellation: 'moderate' }, ownerDeclared: true },
    { id: 'rl_demo_congo', title: '3-bedroom house in Congo Town', description: 'A family house in a fenced compound, with solar power and running water.', propertyType: 'house', bedrooms: 3, bathrooms: 2, maxGuests: 6, amenities: ['solar', 'running_water', 'parking'], rules: 'No parties.', community: 'Congo Town', city: 'Monrovia', address: 'Old Road, Congo Town, the house with the green gate', location: { latitude: 6.27, longitude: -10.74 }, photoUrls: ['4', '1', '2'].map(n => `/uploads/rental_u_marcus_${n}.png`), monthly: { price: 450, currency: 'USD', payMonths: 6, minMonths: 6 }, ownerDeclared: true },
  ];
  for (const body of places) {
    if (await db.find('rentalListings', x => x.id === body.id)) continue;
    const r = await RN.readListing(body, marcus, null);
    if (r.error) { console.warn('demo rental place not made:', r.error); continue; }
    await db.insert('rentalListings', { id: body.id, hostId: 'u_marcus', ...r.out, location: r.out.location || null, country: 'Liberia', status: 'live', approvedAt: now, blockedDates: [], reports: [], hostCancels: [], ratingAvg: 4.8, ratingCount: 12, createdAt: now, updatedAt: now });
  }
  // v230: Delivery: a small parcel from Jordan waiting for James, the courier (shown in both Delivery videos)
  if (!(await db.find('contracts', x => x.id === 'ct_film_send'))) {
    await setSetting('sendEnabledCountries', ['Liberia']).catch(() => {});
    await db.insert('contracts', { id: 'ct_film_send', bookingNumber: '448213', customerId: 'u_jordan', providerId: 'u_james', service: 'Delivery (small): ELWA Junction to Sinkor 12th Street', date: now.slice(0, 10), time: 'As soon as possible',
      address: 'Sinkor 12th Street', jobLocation: { latitude: 6.2860, longitude: -10.7650, source: 'map', capturedAt: now }, landmark: 'Yellow house opposite the clinic', amount: 2.6, laborAmount: 2.6, serviceFee: 0, payMethod: 'cash',
      storeItems: [], storeGoodsTotal: 0, status: 'pending_provider_confirmation', payCurrency: 'local', providerResponseDeadline: new Date(Date.now() + 12 * 3600e3).toISOString(), createdAt: now,
      delivery: { send: true, kind: 'parcel', size: 'small', items: 'A pair of shoes in a box', pickupPlace: 'ELWA Junction, blue gate by the Total station', pickupLocation: { latitude: 6.3007, longitude: -10.7969 }, pickupNote: null,
        distanceKm: 3.9, vehicle: 'motorbike', declaredValueUsd: 26, receiver: { name: 'Ama Kollie', phone: '+231771234567' }, cash: true, payer: 'sender', shopping: null, triedIds: ['u_james'], auto: true } });
    await db.insert('deliveryCodes', { id: 'dc_film_send', contractId: 'ct_film_send', pickupCode: '4821', dropoffCode: '7395', attempts: 0, lockedUntil: null, createdAt: now });
  }
  try { await prepareAdmin(); } catch (e) { console.warn('demo Admin cases not made:', e.message); } // v185
}

// v185: the demo cases for the detailed Admin videos (all invented: test people, test money)
async function prepareAdmin() {
  const db = R('db.js');
  const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const day = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
  const priv = process.env.PRIVATE_UPLOADS_DIR; fs.mkdirSync(priv, { recursive: true });
  // Disputes: a painting job, two of three rooms done; photos from both sides; calls between them
  const job = { id: 'ct_film_paint', customerId: 'u_jordan', providerId: 'u_marcus', service: 'Painting: three rooms', amount: 300, status: 'disputed', payMethod: 'escrow', date: day(4), signedAt: day(6), arrivedAt: ago(96), workDoneAt: ago(50), autoCompleteAt: ago(-22), workDoneNote: 'All rooms painted, two coats.', createdAt: ago(150) };
  const cash = { id: 'ct_film_cash', customerId: 'u_tom', providerId: 'u_aisha', service: 'Deep clean, 2-bedroom flat', amount: 60, status: 'disputed', payMethod: 'cash', date: day(2), signedAt: day(3), arrivedAt: ago(48), workDoneAt: ago(40), createdAt: ago(80) };
  for (const c of [job, cash]) { if (await db.find('contracts', x => x.id === c.id)) await db.update('contracts', c.id, c); else await db.insert('contracts', c); }
  if (!(await db.find('escrowTransactions', e => e.contractId === job.id))) await db.insert('escrowTransactions', { id: 'esc_film_paint', contractId: job.id, amount: 300, status: 'held', createdAt: ago(150) });
  const jordan = await db.find('users', u => u.id === 'u_jordan'), marcus = await db.find('users', u => u.id === 'u_marcus');
  const tom = await db.find('users', u => u.id === 'u_tom'), aisha = await db.find('users', u => u.id === 'u_aisha');
  await db.replaceAll('disputes', [
    { id: 'dp_film_paint', contractId: job.id, reason: 'Only two of the three rooms were painted. The pro did not come back for the third room.', amount: 300, status: 'open', parties: `${marcus.name} ↔ ${jordan.name}`, createdAt: ago(20) },
    { id: 'dp_film_cash', contractId: cash.id, reason: 'The kitchen was not cleaned, and I paid the full amount in cash.', amount: 60, status: 'open', parties: `${aisha.name} ↔ ${tom.name}`, createdAt: ago(30) },
    { id: 'dp_film_late', contractId: 'ct_1039', reason: 'The cleaner arrived three hours late.', amount: 140, status: 'resolved', resolution: 'release_to_provider', parties: 'Aisha Kamara ↔ Jordan Diaz', createdAt: ago(400), resolvedAt: ago(380) },
  ]);
  // evidence: a photo from each side
  const pic = async (name, color, label) => { const b = await productPng(color, label); if (b) fs.writeFileSync(path.join(priv, name), b); };
  await pic('dispute_ev_film_1.png', '#8C9BAD', 'Room 3: not painted');
  await pic('dispute_ev_film_2.png', '#3E8E6A', 'Rooms 1 and 2: painted');
  await db.replaceAll('disputeEvidence', [
    { id: 'dpev_film_1', disputeId: 'dp_film_paint', uploadedBy: 'u_jordan', uploadedByName: jordan.name, filename: 'dispute_ev_film_1.png', originalName: 'third-room-not-painted.png', mimeType: 'image/png', encrypted: false, createdAt: ago(19) },
    { id: 'dpev_film_2', disputeId: 'dp_film_paint', uploadedBy: 'u_marcus', uploadedByName: marcus.name, filename: 'dispute_ev_film_2.png', originalName: 'rooms-1-and-2-finished.png', mimeType: 'image/png', encrypted: false, createdAt: ago(16) },
  ]);
  const calls = [
    { id: 'call_film_1', fromId: 'u_jordan', toId: 'u_marcus', video: false, status: 'missed', createdAt: ago(44) },
    { id: 'call_film_2', fromId: 'u_jordan', toId: 'u_marcus', video: false, status: 'ended', createdAt: ago(30), answeredAt: ago(30), endedAt: new Date(Date.parse(ago(30)) + 134e3).toISOString(), endReason: 'hangup' },
  ];
  for (const c of calls) if (!(await db.find('calls', x => x.id === c.id))) await db.insert('calls', c);
  // Payments: two payouts waiting to be sent (one to an account in another person's name)
  const pm = R('payout-methods.js');
  const pay = [
    { id: 'po_film_1', providerId: 'u_marcus', holder: marcus.name, network: 'MTN Mobile Money', num: '0886123456', gross: 180, rate: 0.13 },
    { id: 'po_film_2', providerId: 'u_aisha', holder: 'Joseph Kamara', network: 'Orange Money', num: '0777654321', gross: 140, rate: 0.13 },
  ];
  for (const x of pay) {
    if (await db.find('payouts', p => p.id === x.id)) continue;
    const com = Math.round(x.gross * x.rate * 100) / 100, last4 = x.num.slice(-4);
    await db.insert('payouts', { id: x.id, providerId: x.providerId, date: day(1), grossAmount: x.gross, commissionRate: x.rate, commissionAmount: com, commissionFromPayout: com, commissionPaidWithTokens: 0, amount: Math.round((x.gross - com) * 100) / 100, payoutCurrency: 'USD', method: 'Mobile Money',
      destination: `${x.network} •••• ${last4} (${x.holder})`, sendTo: { method: 'Mobile Money', network: x.network, name: x.holder, last4, number: pm.seal(x.num) }, status: 'processing', lineItems: [], createdAt: ago(x.id === 'po_film_1' ? 30 : 26) });
  }
  // Verification: an ID to check (name matches), and one whose name doesn't match
  const card = async (name, color, lines) => { const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="860" height="540"><rect width="860" height="540" rx="28" fill="${color}"/><rect x="40" y="110" width="230" height="290" rx="14" fill="#E9EEF3"/><circle cx="155" cy="215" r="62" fill="#9AA8B6"/><rect x="88" y="290" width="134" height="90" rx="40" fill="#9AA8B6"/><text x="40" y="70" font-family="Arial" font-size="34" font-weight="700" fill="#fff">REPUBLIC OF LIBERIA · NATIONAL ID</text>${lines.map((l, i) => `<text x="310" y="${150 + i * 58}" font-family="Arial" font-size="30" fill="#fff">${l}</text>`).join('')}<text x="40" y="500" font-family="Arial" font-size="22" fill="#fff" opacity=".8">DEMO CARD · NOT A REAL DOCUMENT</text></svg>`; try { fs.writeFileSync(path.join(priv, name), await require('sharp')(Buffer.from(svg)).png().toBuffer()); } catch (e) {} };
  const face = async (name, color) => { const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="680"><rect width="540" height="680" fill="#D9E2EA"/><circle cx="270" cy="270" r="140" fill="${color}"/><rect x="110" y="430" width="320" height="250" rx="120" fill="${color}"/><text x="270" y="650" font-family="Arial" font-size="24" fill="#fff" text-anchor="middle">DEMO FACE PHOTO</text></svg>`; try { fs.writeFileSync(path.join(priv, name), await require('sharp')(Buffer.from(svg)).png().toBuffer()); } catch (e) {} };
  await card('ver_film_chioma_front.png', '#2F5D8A', ['Name: CHIOMA KOLLIE', 'Born: 14 MAY 1994', 'No: LBR-0451-7782', 'Expires: 09 JAN 2030']);
  await card('ver_film_chioma_back.png', '#2F5D8A', ['Address: Sinkor, Monrovia', 'Issued: 10 JAN 2020']);
  await face('ver_film_chioma_face.png', '#7A5A44');
  await card('ver_film_ama_front.png', '#5B4A7A', ['Name: AMA OWUSU-MENSAH', 'Born: 02 FEB 1990', 'No: LBR-0333-1029', 'Expires: 11 MAR 2024']);
  await face('ver_film_ama_face.png', '#6B4A3A');
  await db.update('users', 'u_ama', { verified: false, country: 'Liberia', city: 'Monrovia', termsVersion: R('terms.js').CURRENT_TERMS_VERSION }).catch(() => {});
  for (const v of await db.filter('verifications', x => ['u_chioma', 'u_ama'].includes(x.userId) && ['pending', 'review_required', 'in review'].includes(x.status))) await db.update('verifications', v.id, { status: 'superseded' });
  const vrec = [
    { id: 'ver_film_chioma', userId: 'u_chioma', docType: 'National ID', idLegalName: 'Chioma Kollie', nameMatch: true, documentFilename: 'ver_film_chioma_front.png', backFilename: 'ver_film_chioma_back.png', selfieFilename: 'ver_film_chioma_face.png', status: 'pending', createdAt: ago(30), reviewDeadline: ago(-18) },
    { id: 'ver_film_ama', userId: 'u_ama', docType: 'National ID', idLegalName: 'Ama Owusu-Mensah', nameMatch: false, documentFilename: 'ver_film_ama_front.png', backFilename: null, selfieFilename: 'ver_film_ama_face.png', status: 'review_required', createdAt: ago(52), reviewDeadline: ago(4) },
  ];
  for (const v of vrec) if (!(await db.find('verifications', x => x.id === v.id))) await db.insert('verifications', { source: 'upload', encrypted: false, rejectionReason: null, ...v });
  // guarantors for a pro to call
  const gc = R('guarantor-check.js');
  await db.update('users', 'u_emeka', { guarantors: [
    { name: 'Musu Johnson', phone: '0886 214 337', relationship: 'Former employer', status: 'submitted', contactedAt: null },
    { name: 'Rev. Samuel Toe', phone: '0777 508 112', relationship: 'Pastor', status: 'submitted', contactedAt: null },
    { name: 'Comfort Nimely', phone: '0886 990 431', relationship: 'Sister', status: 'submitted', contactedAt: null },
  ].map(g => ({ ...g, phoneIntl: gc.phoneIntl(g.phone, 'Liberia') })) });
  // Fraud & Safety: a duplicate phone (high: the account is paused) and an unusual price (medium)
  if (!(await db.find('fraudFlags', f => f.id === 'flag_film_dup'))) {
    await db.insert('fraudFlags', { id: 'flag_film_dup', type: 'duplicate_identity', severity: 'high', userId: 'u_tom', relatedUserId: 'u_jordan', contractId: null, details: 'This phone number is already registered to another account (Jordan Diaz).', status: 'open', reviewDeadline: ago(-1.5), reviewedAt: null, createdAt: ago(0.5) });
    await db.insert('fraudFlags', { id: 'flag_film_price', type: 'price_anomaly', severity: 'medium', userId: 'u_jordan', relatedUserId: 'u_marcus', contractId: 'ct_film_paint', details: 'A $900 booking for Painting is more than 3 times the average for that kind of work ($240).', status: 'open', reviewDeadline: null, reviewedAt: null, createdAt: ago(3) });
    await db.update('users', 'u_tom', { onHold: true, holdReason: 'This phone number is already registered to another account.', holdSince: ago(0.5) });
  }
  // Tokens: a pro who says they paid with a code, waiting to be confirmed
  // Messages to the team (all invented): a contact message, a job application, an advertising request, a sales request
  const put = async (coll, rec) => { if (!(await db.find(coll, x => x.id === rec.id))) await db.insert(coll, rec); };
  await put('contactSubmissions', { id: 'cs_film_1', name: 'Grace Wleh', email: 'grace.wleh@example.com', subject: 'My pro has not confirmed my booking', city: 'Monrovia', message: 'I booked a cleaner for Saturday two days ago and she has not confirmed. What should I do?', status: 'new', createdAt: ago(5) });
  await put('careersInquiries', { id: 'ci_film_1', name: 'Joseph Kpoto', email: 'joseph.kpoto@example.com', phone: '0886 300 112', role: 'Customer Service Agent', city: 'Monrovia', coverLetter: 'I worked three years in customer care at a mobile network. I speak Kpelle and English.', status: 'new', createdAt: ago(20) });
  await put('advertisingInquiries', { id: 'ai_film_1', companyName: 'Sinkor Hardware Centre', contactName: 'Mary Doe', email: 'mary@sinkorhardware.example', phone: '0777 222 909', targetCity: 'Monrovia', message: 'We want to advertise our building materials to pros in Monrovia for one month.', status: 'new', createdAt: ago(8) });
  await put('salesInquiries', { id: 'si_film_1', companyName: 'Mamba Point Hotels', contactName: 'Patrick Nagbe', email: 'patrick@mambahotels.example', teamSize: '25', message: 'We need cleaners and repair pros for three hotels, every week.', status: 'new', createdAt: ago(30) });
  // Customer Payments: a protected booking paid by code, waiting to be confirmed
  const cpJob = { id: 'ct_film_code', customerId: 'u_jordan', providerId: 'u_aisha', service: 'Deep clean, 3-bedroom house', amount: 80, status: 'awaiting_payment', payMethod: 'escrow', date: day(-3), signedAt: day(0), createdAt: ago(2) };
  await put('contracts', cpJob);
  await put('escrowTransactions', { id: 'esc_film_code', contractId: cpJob.id, amount: 80, status: 'awaiting_payment', paidBy: 'code', paymentCode: 'TP4K8W2N', amountDueUsd: 80, amountDue: 15200, dueCurrency: 'LRD', payTo: [], paymentExpiresAt: ago(-20), customerSaysPaidAt: ago(1), customerTransactionId: 'MP261126.1102.A54', createdAt: ago(2) });
  if (!(await db.find('tokenPurchases', p => p.id === 'tkp_film_code'))) await db.insert('tokenPurchases', { id: 'tkp_film_code', userId: 'u_marcus', packId: 'small', packLabel: 'Small', priceUsd: 10, priceLocal: 1900, currency: 'LRD', amountDue: 1900, tokens: 10, bonus: 0, method: 'mobile_money_code', paymentCode: 'TK7H3M9Q', payTo: [], status: 'customer_says_paid', paymentStatus: 'awaiting_payment', customerTransactionId: 'MP261126.0915.C11', customerSaysPaidAt: ago(1), expiresAt: ago(-46), createdAt: ago(3) });
}

module.exports = { prepare, prepareAdmin, token, MONROVIA };
