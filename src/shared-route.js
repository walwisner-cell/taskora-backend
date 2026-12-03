// v207: the route a shared-ride driver runs.
//
// Walter: "can we perfect the share ride. For instance the driver can also say where he wants to run."
// Shared taxis and kekes in Monrovia run a route ("Red Light to Broad Street, through ELWA Junction"),
// often back and forth, picking people up anywhere along it. Until v206 a driver could only say where
// they were heading, and riders were matched by direction alone. Now the driver sets the run:
//   - where it starts (where they are now, or another place);
//   - up to 3 places it goes through;
//   - where it ends;
//   - and whether they run back the same way.
// A rider is offered the trip when their pick-up AND their drop-off are both close to that route
// (within CORRIDOR_KM), the drop-off comes after the pick-up in the direction of travel, and the
// driver hasn't already passed the pick-up. On a back-and-forth run, the way back counts too, so a
// rider behind the driver is picked up on the return.
//
// The route is drawn as straight lines between the places the driver gave. That is why the corridor
// is a generous kilometre, and why a driver whose road bends should add the places it goes through.

const CORRIDOR_KM = 1.0;   // how far from the route a pick-up or drop-off may be
const PASSED_KM = 0.3;     // a pick-up this far behind the driver has been passed
const MIN_RIDE_KM = 0.2;   // the drop-off must come at least this far after the pick-up
const MAX_VIA = 3;
const MAX_ROUTE_KM = 80;   // longer is nearly always a pin in the wrong place

const R2 = Math.PI / 180;
function xy(p, lat0) { return { x: p.longitude * 111.32 * Math.cos(lat0 * R2), y: p.latitude * 110.574 }; }

// Where a place falls on the route: how far off it (offKm) and how far along it (alongKm).
function project(route, p) {
  if (!Array.isArray(route) || route.length < 2 || !p) return null;
  const lat0 = route[0].latitude;
  const q = xy(p, lat0);
  let best = null, along = 0;
  for (let i = 0; i < route.length - 1; i++) {
    const a = xy(route[i], lat0), b = xy(route[i + 1], lat0);
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    let t = len ? ((q.x - a.x) * dx + (q.y - a.y) * dy) / (len * len) : 0;
    t = Math.max(0, Math.min(1, t));
    const off = Math.hypot(q.x - (a.x + t * dx), q.y - (a.y + t * dy));
    if (!best || off < best.offKm - 1e-9) best = { offKm: off, alongKm: along + t * len };
    along += len;
  }
  return { ...best, totalKm: along };
}
function lengthKm(route) { const p = project(route, route && route[route.length - 1]); return p ? p.totalKm : 0; }

// Is a rider's trip on this run? drop may be null ("find drivers near me" without a destination).
function onRoute(trip, pickup, drop, driverAt) {
  const route = trip && trip.route;
  if (!Array.isArray(route) || route.length < 2) return false;
  const legs = [route]; if (trip.roundTrip) legs.push(route.slice().reverse());
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    const pp = project(leg, pickup);
    if (!pp || pp.offKm > CORRIDOR_KM) continue;
    if (drop) {
      const dp = project(leg, drop);
      if (!dp || dp.offKm > CORRIDOR_KM || dp.alongKm < pp.alongKm + MIN_RIDE_KM) continue;
    } else if (pp.alongKm > pp.totalKm - 0.5) continue; // already at the end of the run
    // the way out: not a pick-up the driver has already passed. (On a back-and-forth run, a rider behind
    // the driver who is going the other way is picked up on the way back: that is the second leg.)
    if (i === 0 && driverAt) {
      const da = project(leg, driverAt);
      if (da && da.offKm <= CORRIDOR_KM && pp.alongKm < da.alongKm - PASSED_KM) continue;
    }
    return true;
  }
  return false;
}

// "Red Light → ELWA Junction → Broad Street, and back"; "to Broad Street" when it starts where the driver is
function routeWords(trip) {
  const r = (trip && trip.route) || [];
  if (r.length < 2) return trip && trip.to ? trip.to.address : '';
  const named = r.filter(p => !p.here).map(p => p.address); // "where the driver is now" has no name
  return (r[0].here ? (named.length === 1 ? 'to ' : 'from where they are, through ') : '') + named.join(' → ') + (trip.roundTrip ? ', and back' : '');
}

module.exports = { project, onRoute, routeWords, lengthKm, CORRIDOR_KM, PASSED_KM, MAX_VIA, MAX_ROUTE_KM };
