// v210: how many people visit Trothen. Walter: "can i tell from here how many people have visited the site".
//
// Counted the privacy-friendly way (as Plausible and Fathom do), so there is no cookie banner and no
// outside tracking company:
//   - no cookie and nothing stored on the visitor's phone;
//   - a visitor is told apart by a code made from their internet address and browser, mixed with a random
//     value that is thrown away every day (UTC). The address itself is never stored, and the code can't be
//     turned back into it, or linked to the same person on another day;
//   - only totals are kept: people and pages a day, phone or computer, country, where they came from;
//   - the day's codes are deleted once the day is over: only the totals stay, for 13 months;
//   - a browser that asks not to be tracked (Global Privacy Control, Do Not Track) is not counted, nor
//     are search engine robots and the team's own visits.
const crypto = require('crypto');
const db = require('./db');

const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
let salt = { day: null, value: null };
async function saltFor(d) {
  if (salt.day === d) return salt.value;
  // kept in the data so a restart the same day doesn't count everyone twice; replaced each day
  let row = null; try { row = await db.find('visitSalts', x => x.id === 'current'); } catch (e) { row = null; }
  if (!row || row.day !== d) {
    row = { id: 'current', day: d, value: crypto.randomBytes(32).toString('hex') };
    try { if (await db.find('visitSalts', x => x.id === 'current')) await db.update('visitSalts', 'current', row); else await db.insert('visitSalts', row); } catch (e) { /* in memory only */ }
  }
  salt = { day: d, value: row.value };
  return salt.value;
}

const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|uptime|curl|wget|python|node-fetch|axios|go-http|java\/|facebookexternalhit|whatsapp|telegram/i;
// the time zone the browser reports gives the country, without asking for the location
const TZ_COUNTRY = {
  'Africa/Monrovia': 'Liberia', 'Africa/Freetown': 'Sierra Leone', 'Africa/Conakry': 'Guinea', 'Africa/Abidjan': 'Ivory Coast', 'Africa/Accra': 'Ghana', 'Africa/Lagos': 'Nigeria',
  'Africa/Dakar': 'Senegal', 'Africa/Banjul': 'Gambia', 'Africa/Nairobi': 'Kenya', 'Africa/Johannesburg': 'South Africa', 'Europe/London': 'United Kingdom', 'America/Toronto': 'Canada',
};
const US_TZ = /^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Indiana\/|Kentucky\/|Boise|Juneau|Adak|Nome|Sitka|Menominee|North_Dakota\/)|^Pacific\/Honolulu$/;
function countryOf(tz, lang) {
  if (US_TZ.test(tz || '')) return 'United States';
  if (TZ_COUNTRY[tz]) return TZ_COUNTRY[tz];
  const m = /-([A-Z]{2})$/.exec(String(lang || ''));
  const byLang = { LR: 'Liberia', NG: 'Nigeria', GH: 'Ghana', SL: 'Sierra Leone', US: 'United States', GB: 'United Kingdom', CA: 'Canada' };
  return (m && byLang[m[1]]) || 'Other';
}
const deviceOf = (w) => (w > 0 && w < 700 ? 'Phone' : w >= 700 && w < 1100 ? 'Tablet' : w >= 1100 ? 'Computer' : 'Unknown');
const clean = (s, re, n) => { s = String(s || '').slice(0, n); return re.test(s) ? s : null; };

// What hasn't been written yet: one entry per day, written every minute (the data files are rewritten
// whole on each change, so one write a visit would be far too many).
const pending = new Map();
function bucket(d) {
  if (!pending.has(d)) pending.set(d, { seen: new Set(), views: 0, pages: {}, devices: {}, countries: {}, from: {} });
  return pending.get(d);
}
const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };

async function record(req, body) {
  const h = req.headers || {};
  if (h['sec-gpc'] === '1' || h.dnt === '1' || (body && body.dnt)) return false;
  const ua = String(h['user-agent'] || '');
  if (!ua || BOT.test(ua)) return false;
  if (body && body.role === 'admin') return false; // the team's own visits don't count
  const d = day();
  const key = crypto.createHash('sha256').update((await saltFor(d)) + '|' + (req.ip || '') + '|' + ua).digest('hex').slice(0, 12);
  const b = bucket(d);
  const first = !b.seen.has(key);
  b.seen.add(key); b.views++;
  bump(b.pages, clean(body && body.p, /^[a-z0-9-]{1,40}$/, 40) || 'other');
  if (first) {
    bump(b.devices, deviceOf(Number(body && body.w) || 0));
    bump(b.countries, countryOf(clean(body && body.tz, /^[A-Za-z_\/+-]{1,48}$/, 48), clean(body && body.lang, /^[A-Za-z-]{2,16}$/, 16)));
    let ref = clean(body && body.ref, /^[a-z0-9.-]{3,80}$/, 80);
    if (ref) ref = ref.replace(/^www\./, '').replace(/^(l|m)\.facebook\.com$/, 'facebook.com');
    const own = String(h.host || '').toLowerCase().replace(/:\d+$/, '').replace(/^www\./, '');
    bump(b.from, !ref || ref === own ? 'Direct or unknown' : ref);
  }
  return true;
}

async function flush() {
  for (const [d, b] of [...pending]) {
    pending.delete(d);
    try {
      const row = await db.find('visitStats', x => x.id === d);
      const seen = new Set([...(row && row.seenKeys) || [], ...b.seen]);
      const add = (a = {}, c = {}) => { const o = { ...a }; for (const [k, n] of Object.entries(c)) o[k] = (o[k] || 0) + n; return o; };
      const next = { id: d, day: d, people: seen.size, views: ((row && row.views) || 0) + b.views, pages: add(row && row.pages, b.pages), devices: add(row && row.devices, b.devices), countries: add(row && row.countries, b.countries), from: add(row && row.from, b.from), seenKeys: [...seen] };
      if (row) await db.update('visitStats', d, next); else await db.insert('visitStats', next);
    } catch (e) { const back = bucket(d); for (const k of b.seen) back.seen.add(k); back.views += b.views; console.error('[visits] flush failed:', e.message); }
  }
}
// Once a day is over its codes are deleted: only the totals stay. Totals are kept 13 months.
async function tidy(now = Date.now()) {
  const today = day(now), oldest = day(now - 396 * 86400e3);
  for (const r of await db.filter('visitStats', x => true).catch(() => [])) {
    if (r.day < oldest) { await db.remove('visitStats', r.id).catch(() => {}); continue; }
    if (r.day < today && r.seenKeys) await db.update('visitStats', r.id, { seenKeys: null }).catch(() => {});
  }
}

// The report for Admin → Reports → Visitors.
async function report(days = 30, now = Date.now()) {
  await flush();
  days = Math.max(7, Math.min(395, Number(days) || 30));
  const rows = new Map((await db.filter('visitStats', x => true).catch(() => [])).map(r => [r.day, r]));
  const users = await db.filter('users', u => u.createdAt && u.role !== 'admin').catch(() => []);
  const signupsBy = {}; for (const u of users) bump(signupsBy, String(u.createdAt).slice(0, 10));
  const series = [];
  for (let i = days - 1; i >= 0; i--) { const d = day(now - i * 86400e3); const r = rows.get(d) || {}; series.push({ date: d, people: r.people || 0, views: r.views || 0, signups: signupsBy[d] || 0 }); }
  const sum = (n, k) => series.slice(-n).reduce((s, x) => s + x[k], 0);
  const merge = (k) => { const o = {}; for (const x of series) { const r = rows.get(x.date); if (r && r[k]) for (const [a, n] of Object.entries(r[k])) o[a] = (o[a] || 0) + n; } return Object.entries(o).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })); };
  const people = sum(days, 'people'), signups = sum(days, 'signups');
  // the share of visits that ended in a sign-up, only over days with visits counted (counting began with v210)
  const counted = series.filter(x => rows.has(x.date));
  const cPeople = counted.reduce((s, x) => s + x.people, 0), cSign = counted.reduce((s, x) => s + x.signups, 0);
  return {
    days, series,
    today: { people: series[series.length - 1].people, views: series[series.length - 1].views, signups: series[series.length - 1].signups },
    last7: { people: sum(7, 'people'), views: sum(7, 'views'), signups: sum(7, 'signups') },
    period: { people, views: sum(days, 'views'), signups, signupRate: cPeople >= 10 ? Math.min(100, Math.round(cSign / cPeople * 1000) / 10) : null },
    pages: merge('pages').slice(0, 12), devices: merge('devices'), countries: merge('countries').slice(0, 10), from: merge('from').slice(0, 10),
  };
}
module.exports = { record, flush, tidy, report, countryOf, deviceOf, _pending: pending };
