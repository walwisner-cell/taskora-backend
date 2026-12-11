// v211: what goes wrong, kept so System check can show it.
//
// Walter: "on the system check can we check for gaps and errors that needs to be fixed".
// System check already counted server errors, but only for the last hour, without what went wrong, and
// forgot them at every deploy. And it never saw what goes wrong on people's own phones: a screen that
// breaks, a button whose code fails. This keeps a short record of three things, grouped so the same
// problem a thousand times is one line with a count:
//   - server errors: which address, what the error said;
//   - errors on people's screens: what broke, on which page, in which file and line;
//   - slow answers: addresses that took over 3 seconds.
// Written once a minute; kept 14 days. No names, emails or internet addresses: only where and what.
const crypto = require('crypto');
const db = require('./db');
const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const MAX_PER_DAY = 300;
let pending = { server: {}, client: {}, slow: {} };

const sig = (...a) => crypto.createHash('sha1').update(a.join('|')).digest('hex').slice(0, 12);
const tidyMsg = (m) => String(m || '').replace(/\s+/g, ' ').replace(/[0-9a-f]{8,}/gi, '…').replace(/\b\d{4,}\b/g, '…').slice(0, 200);
function add(kind, key, data) {
  const b = pending[kind];
  if (!b[key] && Object.keys(b).length >= MAX_PER_DAY) return;
  const now = Date.now();
  const e = b[key] || (b[key] = { ...data, n: 0, first: now });
  e.n++; e.last = now;
  if (data.ms) e.ms = Math.max(e.ms || 0, data.ms);
}
function noteServer(method, path, status, msg) { const m = tidyMsg(msg); add('server', sig(method, path, m), { method, path: String(path).slice(0, 80), status, msg: m }); }
function noteSlow(method, path, ms) { add('slow', sig(method, path), { method, path: String(path).slice(0, 80), ms: Math.round(ms) }); }
// Messages from browser add-ons, other sites' scripts and known harmless browser notices are left out.
const NOISE = /ResizeObserver loop|^Script error\.?$|chrome-extension:|moz-extension:|safari-extension:|webkit-masked-url|Non-Error promise rejection captured|AbortError|The user aborted|Load failed$|NetworkError when attempting|Failed to fetch$/i;
function noteClient(body) {
  const msg = tidyMsg(body && body.msg);
  const src = String((body && body.src) || '').replace(/\?v=[0-9a-f]+/, '').replace(/^https?:\/\/[^/]+/, '').slice(0, 120);
  if (!msg || NOISE.test(msg) || NOISE.test(src)) return false;
  if (src && !/^\/app\/|^\/(:\d+)?$|^\/index\.html|^\/ride-share/.test(src)) return false; // only Trothen's own code
  const page = String((body && body.page) || '').replace(/[^a-z0-9/-]/gi, '').slice(0, 60) || 'unknown';
  const device = Number(body && body.w) < 700 ? 'phone' : 'computer';
  add('client', sig(msg, src), { msg, src, page, device });
  return true;
}

async function flush() {
  const b = pending; pending = { server: {}, client: {}, slow: {} };
  if (!Object.keys(b.server).length && !Object.keys(b.client).length && !Object.keys(b.slow).length) return;
  const d = day();
  try {
    const row = (await db.find('healthLog', x => x.id === d)) || null;
    const merge = (old = {}, add2 = {}) => {
      const o = { ...old };
      for (const [k, v] of Object.entries(add2)) {
        if (!o[k] && Object.keys(o).length >= MAX_PER_DAY) continue;
        o[k] = o[k] ? { ...o[k], n: o[k].n + v.n, last: Math.max(o[k].last, v.last), ms: Math.max(o[k].ms || 0, v.ms || 0) || undefined, page: v.page || o[k].page } : v;
      }
      return o;
    };
    const next = { id: d, day: d, server: merge(row && row.server, b.server), client: merge(row && row.client, b.client), slow: merge(row && row.slow, b.slow) };
    if (row) await db.update('healthLog', d, next); else await db.insert('healthLog', next);
  } catch (e) { console.error('[health-log] flush failed:', e.message); }
}
async function tidy(now = Date.now()) {
  const oldest = day(now - 14 * 86400e3);
  for (const r of await db.filter('healthLog', x => x.day < oldest).catch(() => [])) await db.remove('healthLog', r.id).catch(() => {});
}
// Everything seen in the last `hours`, most frequent first.
async function recent(kind, hours = 24, now = Date.now()) {
  await flush();
  const since = now - hours * 3600e3;
  const rows = await db.filter('healthLog', x => x.day >= day(since)).catch(() => []);
  const all = {};
  for (const r of rows) for (const [k, v] of Object.entries(r[kind] || {})) {
    if (v.last < since) continue;
    all[k] = all[k] ? { ...all[k], n: all[k].n + v.n, last: Math.max(all[k].last, v.last), ms: Math.max(all[k].ms || 0, v.ms || 0) } : { ...v };
  }
  return Object.values(all).sort((a, b) => b.n - a.n);
}
// Times each answer of the API, and notes those over 3 seconds. Streams, uploads and calls are left
// out: they are meant to stay open.
function timer(req, res, next) {
  if (!/^\/api\//.test(req.originalUrl || '') || /^\/api\/(live|calls|help-media|v$|client-errors|webhooks)/.test(req.originalUrl) || /multipart\/form-data/i.test(req.headers['content-type'] || '')) return next();
  const t0 = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (ms > 3000) noteSlow(req.method, String(req.baseUrl + (req.route && req.route.path ? req.route.path : req.path)), ms);
  });
  next();
}
module.exports = { noteServer, noteClient, noteSlow, flush, tidy, recent, timer, _pending: () => pending };
