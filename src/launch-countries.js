// v220: which countries Trothen is live in, kept in one place.
//
// The setting "launchCountries" is the list the team chose. At startup:
//   - the first time (no list yet): Trothen goes live in Liberia only.
//     Every other country becomes "planned". Nothing is deleted: accounts,
//     bookings and prices in those countries stay, and a country can be
//     switched back on in Admin → Go live or Categories & Countries.
//     Rides stay on only in countries that are still live.
//   - every time: a country on the list that was found switched off is
//     switched back on (this replaces the v86 rule that always forced the
//     United States, Nigeria, Ghana and Liberia live), and a country under
//     sanctions is switched off unless a super admin recorded legal advice
//     for it (src/sanctions.js).
// Whenever an admin changes which countries are live, the list follows.
//
// Demo and test servers keep their countries as they are: set
// TROTHEN_KEEP_DEMO_COUNTRIES=1.
const db = require('./db');
const { sanctionOf } = require('./sanctions');

const FIRST_LAUNCH = ['Liberia'];
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const settings = () => require('./platform-settings');

async function liveNames() { return (await db.all('countries')).filter(c => c.status === 'live').map(c => c.name); }

// Called after any admin change to the live countries.
async function remember() {
  await settings().setSetting('launchCountries', await liveNames());
}

// Switches off live countries under sanctions that have no legal sign-off.
async function switchOffSanctioned() {
  const off = [];
  for (const c of await db.all('countries')) {
    if (c.status !== 'live') continue;
    const s = sanctionOf(c.name);
    if (!s) continue;
    if (s.level === 'wide' && c.sanctionOverride && c.sanctionOverride.reason) continue;
    await db.update('countries', c.id, { status: 'planned' });
    off.push(c.name);
  }
  if (off.length) {
    const rides = (await settings().getSetting('rideEnabledCountries')) || [];
    const left = rides.filter(r => !off.some(o => same(o, r)));
    if (left.length !== rides.length) await settings().setSetting('rideEnabledCountries', left);
  }
  return off;
}

async function applyAtStartup() {
  const { getSetting, setSetting } = settings();
  let list = await getSetting('launchCountries');
  const notes = [];
  if (!Array.isArray(list) || !list.length) {
    if (process.env.TROTHEN_KEEP_DEMO_COUNTRIES === '1') {
      list = await liveNames();
    } else {
      list = FIRST_LAUNCH.slice();
      let changed = 0;
      for (const c of await db.all('countries')) {
        const status = list.some(n => same(n, c.name)) ? 'live' : 'planned';
        if (c.status !== status) { await db.update('countries', c.id, { status }); changed++; }
      }
      const rides = (await getSetting('rideEnabledCountries')) || [];
      const keep = rides.filter(r => list.some(n => same(n, r)));
      if (keep.length !== rides.length) await setSetting('rideEnabledCountries', keep);
      notes.push(`went live in ${list.join(', ')} only (${changed} countries changed; rides kept in ${keep.join(', ') || 'none'})`);
    }
    await setSetting('launchCountries', list);
  } else {
    const { nanoid } = require('nanoid');
    for (const name of list) {
      if (sanctionOf(name) && sanctionOf(name).level === 'full') continue;
      const c = (await db.all('countries')).find(x => same(x.name, name));
      if (!c) { await db.insert('countries', { id: `cty_${nanoid(8)}`, name, status: 'live' }); notes.push(`${name} added`); }
      else if (c.status !== 'live') { await db.update('countries', c.id, { status: 'live' }); notes.push(`${name} switched back on`); }
    }
  }
  // v223: Walter asked for Rides to open in Liberia (19 Dec 2026). Once, on
  // the first start after this update: Liberia's ride switch goes on, using
  // Liberia's starter fares (src/ride-fares.js) until the team saves its own
  // in Admin → Rides → Fares. After that, the switch is the team's: turning
  // it off in Admin → Rides stays off.
  if (process.env.TROTHEN_KEEP_DEMO_COUNTRIES !== '1' && !(await getSetting('ridesOpenedLiberiaV223'))) {
    const lib = (await db.all('countries')).find(c => same(c.name, 'Liberia'));
    if (lib && lib.status === 'live') {
      const rides = (await getSetting('rideEnabledCountries')) || [];
      if (!rides.some(r => same(r, 'Liberia'))) { await setSetting('rideEnabledCountries', [...rides, 'Liberia']); notes.push('rides switched on in Liberia'); }
    }
    await setSetting('ridesOpenedLiberiaV223', new Date().toISOString());
  }
  const off = await switchOffSanctioned();
  if (off.length) notes.push(`switched off (under sanctions): ${off.join(', ')}`);
  if (off.length) await setSetting('launchCountries', await liveNames());
  if (notes.length) console.log(`[countries] ${notes.join('; ')}.`);
  return { list: await liveNames(), notes };
}

module.exports = { applyAtStartup, remember, switchOffSanctioned, FIRST_LAUNCH };
