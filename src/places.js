// v147: places people use to say where they are, where there are few street
// addresses (Liberia and much of Africa).
//
// How the ride apps working in Africa do it (Bolt, Yango, inDrive, SafeBoda,
// Gozem): a rider types a landmark ("ELWA Junction", "Red Light") and picks
// it from a list of known pickup points, or taps Home, Work or a recent
// place; they add a short note for the driver ("blue gate, red shirt"); the
// driver navigates to the pin. Free map search (OpenStreetMap) knows very
// few Liberian landmarks, so Trothen keeps its own list:
//
//  - PLACES: kept by the Trothen team per country (Admin → Rides → Places),
//    each with a pin. Only pinned places are offered.
//  - A starter list of well-known Greater Monrovia communities and Liberia's
//    county capitals is added with no pin ("needs a pin"): someone on the
//    team pins each one on the map once. Coordinates are never guessed.
//  - SUGGESTIONS: when riders name a place and pin it, the name is counted;
//    a name used by 3 or more different riders shows to the team as a
//    suggestion to add, with the middle of their pins.
//  - SAVED PLACES: each person can save up to 10 (Home, Work, Mum's house…).
const { nanoid } = require('nanoid');
const db = require('./db');

const KINDS = ['landmark', 'junction', 'market', 'hospital', 'school', 'church', 'mosque', 'hotel', 'airport', 'bus_park', 'community', 'town', 'government', 'shop', 'other'];
const MAX_SAVED = 10;
const SUGGEST_AFTER = 3;
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const sameText = (a, b) => norm(a) === norm(b);

// The starter list for Liberia: names only (no pins), to be pinned by the
// team. Greater Monrovia communities and landmarks people give as
// directions, and the county capitals for rides between counties.
const LIBERIA_STARTER = [
  ['Red Light', 'Paynesville', 'market'], ['ELWA Junction', 'Paynesville', 'junction'], ['Duala Market', 'Bushrod Island', 'market'], ['Broad Street', 'Central Monrovia', 'landmark'],
  ['Waterside Market', 'Central Monrovia', 'market'], ['Capitol Hill', 'Central Monrovia', 'government'], ['Mamba Point', 'Central Monrovia', 'community'], ['Sinkor', 'Monrovia', 'community'],
  ['Congo Town', 'Monrovia', 'community'], ['Old Road', 'Sinkor', 'landmark'], ['Tubman Boulevard', 'Sinkor', 'landmark'], ['JFK Medical Center', 'Sinkor', 'hospital'],
  ['University of Liberia (Capitol Hill campus)', 'Central Monrovia', 'school'], ['University of Liberia (Fendall campus)', 'Louisiana', 'school'], ['Spriggs Payne Airport', 'Sinkor', 'airport'], ['Roberts International Airport (RIA)', 'Harbel', 'airport'],
  ['SKD Boulevard', 'Paynesville', 'landmark'], ['Samuel K. Doe Sports Complex', 'Paynesville', 'landmark'], ['Paynesville Town Hall', 'Paynesville', 'government'], ['Rehab Junction', 'Paynesville', 'junction'],
  ['Duport Road', 'Paynesville', 'community'], ['Joe Bar', 'Paynesville', 'community'], ['Police Academy', 'Paynesville', 'landmark'], ['Soul Clinic', 'Paynesville', 'community'],
  ['72nd', 'Paynesville', 'community'], ['Pipeline', 'Paynesville', 'community'], ['Neezoe', 'Paynesville', 'community'], ['GSA Road', 'Paynesville', 'landmark'], ['Gardnersville', 'Monrovia', 'community'],
  ['Barnersville', 'Monrovia', 'community'], ['New Georgia', 'Monrovia', 'community'], ['Caldwell', 'Monrovia', 'community'], ['Logan Town', 'Bushrod Island', 'community'],
  ['Clara Town', 'Bushrod Island', 'community'], ['New Kru Town', 'Bushrod Island', 'community'], ['Freeport of Monrovia', 'Bushrod Island', 'landmark'], ['West Point', 'Central Monrovia', 'community'],
  ['Vai Town', 'Bushrod Island', 'community'], ['Jamaica Road', 'Bushrod Island', 'landmark'], ['Johnsonville', 'Monrovia', 'community'], ['Brewerville', 'Montserrado', 'town'],
  ['Virginia', 'Montserrado', 'town'], ['Kakata', 'Margibi', 'town'], ['Harbel', 'Margibi', 'town'], ['Buchanan', 'Grand Bassa', 'town'],
  ['Gbarnga', 'Bong', 'town'], ['Ganta', 'Nimba', 'town'], ['Sanniquellie', 'Nimba', 'town'], ['Tubmanburg', 'Bomi', 'town'],
  ['Robertsport', 'Grand Cape Mount', 'town'], ['Bopolu', 'Gbarpolu', 'town'], ['Voinjama', 'Lofa', 'town'], ['Zwedru', 'Grand Gedeh', 'town'],
  ['Harper', 'Maryland', 'town'], ['Greenville', 'Sinoe', 'town'], ['Fish Town', 'River Gee', 'town'], ['Barclayville', 'Grand Kru', 'town'], ['Cestos City', 'River Cess', 'town'],
];

async function seedStarter() {
  const have = await db.filter('places', p => p.country === 'Liberia');
  const now = new Date().toISOString();
  // v167: names added to the starter list later (Neezoe) are added too, once.
  const todo = have.length ? LIBERIA_STARTER.filter(([name]) => !have.some(p => sameText(p.name, name))) : LIBERIA_STARTER;
  if (!todo.length) return 0;
  for (const [name, area, kind] of todo) {
    await db.insert('places', { id: `pl_${nanoid(10)}`, country: 'Liberia', name, area, kind, aliases: [], latitude: null, longitude: null, status: 'needs_pin', uses: 0, source: 'starter', createdAt: now });
  }
  return todo.length;
}

const pinned = (p) => typeof p.latitude === 'number' && typeof p.longitude === 'number';
function publicPlace(p) { return { id: p.id, name: p.name, area: p.area || '', kind: p.kind || 'other', latitude: p.latitude, longitude: p.longitude }; }

// Search: whole words and starts of words, in the name, the area or another name it goes by.
// v167: Walter typed "Redlight neezo" and got "Not found". People write
// place names as they say them: run together ("Redlight"), short ("Neezo"
// for Neezoe), or with a slip of the finger ("ELWA Junktion"). Now each
// word typed also matches a name with the spaces taken out, the start of a
// word, or a word one or two letters off; a place matches when its main
// word does, so "Redlight neezo" finds Red Light (and Neezoe).
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); best = Math.min(best, cur[j]); }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
const STOP = new Set(['the', 'of', 'and', 'at', 'in', 'road', 'street', 'st', 'rd', 'junction', 'market', 'town', 'community', 'near', 'by', 'to']);
function wordHits(qw, p) {
  const names = [p.name, ...(p.aliases || [])].map(norm);
  const words = names.flatMap(n => n.split(' ')).concat(norm(p.area).split(' ')).filter(Boolean);
  const squashed = names.map(n => n.replace(/ /g, ''));
  const tol = qw.length >= 7 ? 2 : qw.length >= 4 ? 1 : 0;
  if (squashed.some(n => n === qw || (qw.length >= 4 && n.startsWith(qw)))) return 3;           // "redlight" = "Red Light"
  if (words.some(w => w === qw)) return 3;
  if (qw.length >= 3 && words.some(w => w.startsWith(qw))) return 2;                            // "neezo" → "Neezoe"
  if (tol && words.concat(squashed).some(w => editDistance(qw, w, tol) <= tol)) return 1;      // "junktion" → "junction"
  return 0;
}
function score(p, q) {
  const n = norm(p.name), a = norm(p.area), al = (p.aliases || []).map(norm).join(' ');
  if (n === q) return 100;
  if (n.startsWith(q)) return 80;
  if (n.split(' ').some(w => w.startsWith(q))) return 60;
  if (al.split(' ').some(w => w.startsWith(q))) return 50;
  if (q.split(' ').every(w => (n + ' ' + al + ' ' + a).includes(w))) return 40;
  // v167: forgiving match, word by word.
  const qws = q.split(' ').filter(w => w.length >= 2 && !STOP.has(w));
  if (!qws.length) return 0;
  const hits = qws.map(w => wordHits(w, p));
  const nameWords = n.split(' ').filter(w => !STOP.has(w));
  const mainHit = nameWords.length && qws.some(w => nameWords.some(nw => nw === w || nw.startsWith(w) || n.replace(/ /g, '') === w || (w.length >= 4 && editDistance(w, nw, w.length >= 7 ? 2 : 1) <= (w.length >= 7 ? 2 : 1)) || (w.length >= 4 && n.replace(/ /g, '').startsWith(w))));
  if (!mainHit) return 0;
  return Math.min(39, 10 + hits.reduce((t, h) => t + h * 5, 0));
}

async function search(country, q, limit = 8) {
  const query = norm(q);
  if (query.length < 2) return [];
  const list = await db.filter('places', p => sameText(p.country, country) && p.status === 'live' && pinned(p));
  return list.map(p => ({ p, s: score(p, query) })).filter(x => x.s > 0).sort((x, y) => (y.s - x.s) || ((y.p.uses || 0) - (x.p.uses || 0))).slice(0, limit).map(x => publicPlace(x.p));
}
// v167: known places that match but have no pin yet (the starter list), so
// the page can say "Red Light is known, but not on the map yet" instead of "Not found".
async function searchUnpinned(country, q, limit = 3) {
  const query = norm(q);
  if (query.length < 2) return [];
  const list = await db.filter('places', p => sameText(p.country, country) && p.status === 'needs_pin');
  return list.map(p => ({ p, s: score(p, query) })).filter(x => x.s > 0).sort((x, y) => y.s - x.s).slice(0, limit).map(x => ({ name: x.p.name, area: x.p.area || '' }));
}

// A rider used a named place with a pin: count it, and suggest it to the
// team once several different riders have used the same name.
// v204: Walter: "let the system be intelligent to also keep maps and coordinates". Trothen now learns
// places by itself, the way ride apps build their own maps where street addresses are few:
//   - a name that AUTO_LEARN_PEOPLE (5) different people pinned, with at least 4 of those pins within
//     about 300 m of each other, goes on the list by itself ("learned"), at the middle of those pins.
//     It shows in everyone's search at once; the team sees it marked "learned" and can move, rename
//     or remove it (Admin → Rides → Places), as for any place;
//   - a place on the starter list without a pin gets one the same way, once 3 pins agree;
//   - where a driver actually stopped when they tapped "I have arrived" counts as a pin for that
//     pick-up's name, since it is where the place really is (passed with fromDriver);
//   - pins the phone itself called rough (more than 150 m) are not counted.
const learning = new Set();
const AUTO_LEARN_PEOPLE = 5, AUTO_LEARN_AGREE = 4, STARTER_AGREE = 3, AGREE_DEG = 0.003; // ~300 m
function agreeing(pins) {
  if (!pins || !pins.length) return [];
  const med = (arr) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const mLat = med(pins.map(p => p.latitude)), mLng = med(pins.map(p => p.longitude));
  return pins.filter(p => Math.abs(p.latitude - mLat) <= AGREE_DEG && Math.abs(p.longitude - mLng) <= AGREE_DEG);
}
const centre = (pins) => ({ latitude: Math.round(pins.reduce((n, p) => n + p.latitude, 0) / pins.length * 1e6) / 1e6, longitude: Math.round(pins.reduce((n, p) => n + p.longitude, 0) / pins.length * 1e6) / 1e6 });
async function noteUse(user, point) {
  try {
    if (!user || !point || !point.address || typeof point.latitude !== 'number') return;
    if (point.accuracyM != null && Number(point.accuracyM) > 150) return; // v204: a rough pin teaches nothing
    const name = String(point.address).trim();
    if (name.length < 3 || /^(pickup|destination|my location)$/i.test(name)) return;
    const country = user.country || '';
    const known = await db.find('places', p => sameText(p.country, country) && (sameText(p.name, name) || (p.aliases || []).some(a => sameText(a, name))));
    if (known) {
      if (known.status === 'live') await db.update('places', known.id, { uses: (known.uses || 0) + 1 });
      else if (known.status === 'needs_pin') { // the team can use riders' pins to place it
        const pins = (known.riderPins || []).filter(x => x.userId !== user.id).concat([{ userId: user.id, latitude: point.latitude, longitude: point.longitude }]).slice(-20);
        const ok = agreeing(pins);
        if (ok.length >= STARTER_AGREE && !known.noAutoPin) { // v204: pinned by itself once 3 people agree
          await db.update('places', known.id, { riderPins: pins, ...centre(ok), status: 'live', source: known.source === 'starter' ? 'starter, learned pin' : 'learned', learnedAt: new Date().toISOString(), learnedFrom: ok.length });
        } else await db.update('places', known.id, { riderPins: pins });
      }
      return;
    }
    const sug = await db.find('placeSuggestions', s => sameText(s.country, country) && sameText(s.name, name));
    if (sug) {
      const pins = (sug.pins || []).filter(x => x.userId !== user.id).concat([{ userId: user.id, latitude: point.latitude, longitude: point.longitude }]).slice(-20);
      const riders = new Set(pins.map(x => x.userId)).size;
      await db.update('placeSuggestions', sug.id, { pins, riders, lastUsedAt: new Date().toISOString() });
      const ok = agreeing(pins);
      const key = norm(country) + '|' + norm(sug.name);
      if (!sug.dismissed && riders >= AUTO_LEARN_PEOPLE && ok.length >= AUTO_LEARN_AGREE && !learning.has(key)) { // v204: learned
        learning.add(key);
        try {
        if (await db.find('places', p => sameText(p.country, country) && sameText(p.name, sug.name))) return;
        const place = { id: `pl_${nanoid(10)}`, country, name: sug.name, area: '', kind: 'other', aliases: [], uses: riders, source: 'learned', learnedFrom: ok.length, learnedAt: new Date().toISOString(), createdAt: new Date().toISOString(), status: 'live', ...centre(ok) };
        await db.insert('places', place);
        await db.update('placeSuggestions', sug.id, { dismissed: true, acceptedAs: place.id, learned: true });
        } finally { learning.delete(key); }
      }
    } else {
      await db.insert('placeSuggestions', { id: `ps_${nanoid(10)}`, country, name: name.slice(0, 80), pins: [{ userId: user.id, latitude: point.latitude, longitude: point.longitude }], riders: 1, createdAt: new Date().toISOString(), lastUsedAt: new Date().toISOString() });
    }
  } catch (e) { console.error('[places] noteUse:', e.message); }
}

// The middle of several pins, leaving out ones far from the rest (a typo, a
// rider who pinned where they were rather than the place).
function middle(pins) {
  if (!pins || !pins.length) return null;
  const med = (arr) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const mLat = med(pins.map(p => p.latitude)), mLng = med(pins.map(p => p.longitude));
  const near = pins.filter(p => Math.abs(p.latitude - mLat) < 0.01 && Math.abs(p.longitude - mLng) < 0.01); // about 1 km
  const use = near.length ? near : pins;
  const avg = (k) => Math.round((use.reduce((n, p) => n + p[k], 0) / use.length) * 1e6) / 1e6;
  return { latitude: avg('latitude'), longitude: avg('longitude'), agree: near.length, of: pins.length };
}

// Each person's saved places.
function savedOf(user) { return Array.isArray(user && user.savedPlaces) ? user.savedPlaces : []; }
function readSaved(b) {
  const label = String((b && b.label) || '').trim().slice(0, 30);
  const name = String((b && b.name) || '').trim().slice(0, 120);
  const lat = Number(b && b.latitude), lng = Number(b && b.longitude);
  if (label.length < 2) return { error: 'Give the place a short name, for example Home or Work' };
  if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) || (lat === 0 && lng === 0)) return { error: 'Pin the place first' };
  const note = String((b && b.note) || '').trim().slice(0, 140);
  return { place: { id: `sp_${nanoid(8)}`, label, name: name || label, latitude: Math.round(lat * 1e6) / 1e6, longitude: Math.round(lng * 1e6) / 1e6, note } };
}

module.exports = { AUTO_LEARN_PEOPLE, agreeing, KINDS, MAX_SAVED, SUGGEST_AFTER, LIBERIA_STARTER, seedStarter, search, searchUnpinned, score, noteUse, middle, publicPlace, pinned, savedOf, readSaved, norm, sameText };
