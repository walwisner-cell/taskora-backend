// v205: a ride booked for someone else. Until now the person riding heard nothing from Trothen: the
// one who booked had to forward the driver, the plate and the PIN by hand, and might be busy or
// offline. As ride apps do, Trothen now texts the rider directly, the moment it happens:
//   1. when the ride is confirmed: who booked it, the driver, the vehicle and plate, the PIN, and a
//      link to follow the trip;
//   2. when the driver taps "I have arrived": the driver is here, check the plate, give the PIN.
// Each is sent once. Only while texts are set up and switched on (Admin), and only to the number the
// booker gave with the rider's agreement. The booker still gets everything in the app as before.
const db = require('./db');
const sent = new Set(); // in flight, so two calls at once don't text twice

const first = (n) => String(n || '').trim().split(/\s+/)[0] || '';
async function textGuest(c) {
  const r = c && c.ride;
  if (!r || !r.guest || !r.guest.phone || c.status !== 'active' || r.startedAt) return null;
  const { isSmsConfigured, sendSms } = require('./delivery');
  if (!isSmsConfigured()) return null;
  if ((await require('./platform-settings').getSetting('smsAlertsEnabled')) === false) return null;
  const to = String(r.guest.phone).replace(/[^\d+]/g, '');
  if (!/^\+?\d{7,15}$/.test(to)) return null;
  const kind = r.driverArrivedAt ? (r.guestHereTextedAt ? null : 'here') : (r.guestTextedAt ? null : 'booked');
  if (!kind) return null;
  const key = c.id + ':' + kind;
  if (sent.has(key)) return null;
  sent.add(key);
  try {
    const [booker, driver] = await Promise.all([db.find('users', u => u.id === c.customerId), db.find('users', u => u.id === c.providerId)]);
    const d = (driver && driver.rideDriver) || {};
    const veh = [d.make, r.vehicle || d.vehicle].filter(Boolean).join(' ') || 'vehicle';
    const site = require('./site-url').siteUrl().replace(/\/$/, '');
    const body = kind === 'booked'
      ? `Trothen: Hi ${first(r.guest.name)}, ${first(booker && booker.name)} booked you a ride. Driver: ${first(driver && driver.name)}, ${veh}, plate ${r.plate || d.plate || '?'}. Your PIN: ${r.pin}. Check the plate, then give the driver the PIN. Never get in if it doesn't match. Follow: ${site}/ride-share/${r.shareToken}`
      : `Trothen: ${first(r.guest.name)}, your driver ${first(driver && driver.name)} is here (plate ${r.plate || d.plate || '?'}). Check the plate, then give the PIN ${r.pin}.`;
    const num = to.startsWith('+') ? to : '+' + to;
    const res = await require('./email-notify').withRetry(() => sendSms(num, body), 'sms', { to: num, body });
    if (res && res.sent) {
      const fresh = await db.find('contracts', x => x.id === c.id);
      if (fresh && fresh.ride) await db.update('contracts', c.id, { ride: { ...fresh.ride, [kind === 'booked' ? 'guestTextedAt' : 'guestHereTextedAt']: new Date().toISOString() } });
    }
    return res && res.sent ? kind : null;
  } catch (e) { console.error('[ride-guest-sms]', e.message); return null; } finally { sent.delete(key); }
}

// Called whenever the booker is told something about a ride (src/notify.js), and every minute as a
// safety net, so it works whichever way the ride was confirmed.
async function followRides(userId) {
  const list = await db.filter('contracts', c => c.ride && c.ride.guest && c.ride.guest.phone && c.status === 'active' && !c.ride.startedAt && (!userId || c.customerId === userId)
    && (!c.ride.guestTextedAt || (c.ride.driverArrivedAt && !c.ride.guestHereTextedAt)));
  let n = 0;
  for (const c of list) { if (await textGuest(c)) n++; }
  return n;
}
module.exports = { textGuest, followRides };
