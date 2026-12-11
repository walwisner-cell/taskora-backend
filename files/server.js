const path = require('path');
const express = require('express');
// Express 4 does not automatically catch rejected Promises thrown inside
// async route handlers — without this, any unexpected database error (or
// any other thrown error) inside an `async (req, res) => {...}` handler
// crashes the entire Node process instead of returning a 500 response.
// This patches Express's routing so those errors are forwarded to the
// error-handling middleware below like any other error. Must be required
// before any routes are defined.
require('express-async-errors');
const cors = require('cors');
const morgan = require('morgan');
const { seedIfEmpty } = require('./src/seed');

const authRoutes = require('./src/routes/auth.routes');
const marketplaceRoutes = require('./src/routes/marketplace.routes');
const paymentsRoutes = require('./src/routes/payments.routes');
const adminRoutes = require('./src/routes/admin.routes');
const miscRoutes = require('./src/routes/misc.routes');
const portfolioRoutes = require('./src/routes/portfolio.routes');
const { UPLOADS_DIR } = require('./src/uploads');
// Loaded here (not just lazily where it's used) purely so its own
// configured/not-configured startup message — see src/push-notifications.js
// — shows up at boot alongside every other integration's status, instead
// of silently waiting until the first push notification actually fires.
require('./src/push-notifications');

// Actually try writing to UPLOADS_DIR at boot, rather than assuming it's
// writable just because the path exists. This is what turns a silent
// misconfiguration (uploads that "succeed" but never really persist) into
// something visible in the logs before a single user ever hits it.
(function checkUploadsDirWritable() {
  const fs = require('fs');
  const path = require('path');
  const testFile = path.join(UPLOADS_DIR, `.write-check-${Date.now()}`);
  try {
    fs.writeFileSync(testFile, 'ok');
    fs.unlinkSync(testFile);
    console.log(`✅ Uploads directory is writable: ${UPLOADS_DIR}`);
  } catch (e) {
    console.error(`❌ Uploads directory is NOT writable: ${UPLOADS_DIR} — portfolio photo uploads will fail. Error: ${e.message}`);
  }
})();

const helmet = require('helmet');

// v160: every timed check runs once at a time; a slow run is never overlapped by the next (src/single-flight.js)
const __once = (name, start) => require('./src/single-flight').onceAtATime(name, start);
const app = express();
const PORT = process.env.PORT || 3000;

// Render (like every hosted platform) puts one proxy hop in front of this
// app. Without this line, Express sees the PROXY's address as every
// visitor's IP — which meant every rate limit in the app (login attempts,
// code guesses, signups) was one shared bucket for the whole world: ten
// bad logins from anyone locked out everyone for 15 minutes. Trusting
// exactly one hop gives each real visitor their own limit and makes
// req.protocol report https correctly for links built from the request.
app.set('trust proxy', 1);

// Standard security headers this app had none of before: clickjacking
// protection (X-Frame-Options), MIME-sniffing protection
// (X-Content-Type-Options), HSTS, and a few others helmet sets by
// default. Content-Security-Policy is deliberately turned off here — this
// app's frontend is a single HTML file with inline <script>/<style>
// blocks, and helmet's default CSP disallows inline-anything, which would
// break the entire page. The real defense against injected content is
// the output-escaping fix already in place; this is additional
// defense-in-depth for the rest, not a replacement for that.
// v82: a content security policy is now on. The page keeps its code
// inside one file, so inline scripts have to stay allowed; what this adds
// is a fixed list of the ONLY outside places the page may load code,
// styles, fonts or frames from (Google sign-in and Google Fonts), no
// plugins, no being framed by another site, and no sending forms
// elsewhere. Set CSP_REPORT_ONLY=true on the server to make the browser
// report problems without blocking, if something ever needs diagnosing.
// v108: the page's code now lives in its own files (public/app/*.js), so
// the policy can go a step further. Browsers that understand the newer
// rules (every current one) follow these two:
//   script-src-elem: a <script> may only come from this site or Google
//                    sign-in. A <script> written into the page itself is
//                    refused. That is the common way injected code runs.
//   script-src-attr: the page's own buttons still use onclick="...", so
//                    those stay allowed. Closing that too means rewriting
//                    every button on the site.
// Older browsers ignore both and fall back to script-src, unchanged from
// before, so nothing breaks for them.
// 'wasm-unsafe-eval' lets the page run the HEIC photo converter (a
// WebAssembly file from this site). It does not allow eval() of text.
const cspDirectives = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", 'https://accounts.google.com'],
  scriptSrcElem: ["'self'", 'https://accounts.google.com'],
  scriptSrcAttr: ["'unsafe-inline'"],
  styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://accounts.google.com'],
  fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
  imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
  mediaSrc: ["'self'", 'blob:', 'data:'],
  connectSrc: ["'self'", 'https://accounts.google.com'],
  frameSrc: ["'self'", 'blob:', 'https://accounts.google.com'],
  workerSrc: ["'self'"],
  manifestSrc: ["'self'"],
  objectSrc: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
  frameAncestors: ["'self'"],
  upgradeInsecureRequests: require('./src/go-live').isProduction() ? [] : null,
};
// v140: browser features the site may use. Calls need the microphone and
// camera, maps and deliveries need location, all only for Trothen itself;
// everything else is switched off (an OWASP-recommended header).
app.use((req, res, next) => { res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), serial=(), bluetooth=(), magnetometer=(), gyroscope=(), accelerometer=()'); next(); });
app.use(helmet({
  contentSecurityPolicy: { useDefaults: false, directives: cspDirectives, reportOnly: process.env.CSP_REPORT_ONLY === 'true' },
  // Helmet's default Cross-Origin-Opener-Policy (same-origin) severs
  // window.opener between this page and any popup IT opens — which
  // silently breaks Google Sign-In's popup flow, since Google's own
  // client script hands the credential back via
  // window.opener.postMessage(). same-origin-allow-popups keeps the
  // same real protection against a POPUP reaching back into THIS page
  // (the actual thing COOP defends against), while still allowing this
  // page to talk to a popup it opened itself. Confirmed via a live
  // Google Sign-In test that this was the actual root cause — the
  // popup opened but stayed blank until this changed.
  crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  // Helmet's default (no-referrer) made OpenStreetMap's tile servers refuse
  // every map tile ("Access blocked", 403): their usage policy requires a
  // Referer. strict-origin-when-cross-origin sends only the site name
  // (https://trothenpro.com), never the page or anything in its address.
  // The private ride-share page sets no-referrer for itself, further down.
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}));
// CORS was wide open (any origin, unconditionally) with no way to
// restrict it. Given this app authenticates with a Bearer token rather
// than cookies, the classic CSRF risk CORS restriction primarily guards
// against doesn't directly apply — a malicious site can't get a victim's
// browser to automatically attach their token to a forged request the
// way it could with cookies. Still, allowing literally any origin is
// looser than it needs to be. This adds a real restriction that's
// entirely opt-in: set ALLOWED_ORIGINS (comma-separated) once you have a
// real domain, and only those origins (plus requests with no Origin
// header at all — same-origin page loads, curl, mobile apps, server-to-
// server calls) will be allowed. Leave it unset and behavior is
// unchanged from today, so this can't break your live site by itself.
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map(o => o.trim()).filter(Boolean);
// v151: by default only Trothen's own pages may read the API from a browser (the same site
// address the request came to, so trothenpro.com, www. and the onrender.com address all work).
// Another website's page can no longer read answers from the API. Requests with no Origin
// (the app's own page loads, payment webhooks, server-to-server, curl) are unchanged.
// ALLOWED_ORIGINS still adds extra sites if ever needed.
app.use(cors((req, callback) => {
  const origin = req.headers.origin;
  let same = false;
  try { same = !!origin && new URL(origin).host === String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim(); } catch (e) {}
  callback(null, { origin: !origin || same || allowedOrigins.includes(origin) });
}));
app.use(express.json({
  verify: (req, res, buf) => { req.rawBody = buf; },
}));
// v189: personal answers from the API are never kept in a browser or proxy cache (OWASP): someone
// using the same computer afterwards can't bring them back with the Back button. A route that sets
// its own caching (public lists, images) keeps it.
app.use('/api', (req, res, next) => {
  if (req.headers.authorization || req.headers.cookie) {
    const set = res.setHeader.bind(res); let own = false;
    res.setHeader = (k, v) => { if (String(k).toLowerCase() === 'cache-control') own = true; return set(k, v); };
    const wh = res.writeHead.bind(res);
    res.writeHead = (...a) => { if (!own && !res.headersSent) { set('Cache-Control', 'no-store, private'); set('Pragma', 'no-cache'); } return wh(...a); };
  }
  next();
});
// v187: a first check on everything typed into any form, before any route sees it. HTML tags or
// scripts, hidden control characters and absurdly long text are refused with a clear sentence.
// Each route then checks its own fields properly (src/validators.js).
{
  const { hasMarkup, hasControlChars } = require('./src/validators');
  const SKIP_ALL = /^\/api\/(calls\/|push\/|webhooks\/)/; // call set-up data and push keys are machine data
  const RICH = /^\/api\/admin\/settings\//;                 // admin page editors (terms, homepage): long text allowed
  const SECRET_KEYS = /password|passcode|secret|token|signature|idToken/i;
  const label = (k) => String(k || 'a field').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.\d]+/g, ' ').trim().toLowerCase();
  app.use('/api', (req, res, next) => {
    if (!req.body || typeof req.body !== 'object' || SKIP_ALL.test(req.originalUrl)) return next();
    const rich = RICH.test(req.originalUrl);
    let problem = null;
    const walk = (v, key, depth) => {
      if (problem || depth > 8) return;
      if (typeof v === 'string') {
        if (SECRET_KEYS.test(key)) { if (v.length > 4096) problem = `The ${label(key)} is too long.`; return; }
        if (v.length > (rich ? 200000 : 20000)) problem = `The ${label(key)} is too long. Please shorten it.`;
        else if (hasControlChars(v)) problem = `The ${label(key)} contains hidden characters. Please type it again.`;
        else if (!rich && hasMarkup(v)) problem = `Please use plain text in ${label(key)}, without < > tags or code.`;
      } else if (Array.isArray(v)) { if (v.length > 2000) problem = `Too many items in ${label(key)}.`; else v.forEach((x) => walk(x, key, depth + 1)); }
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (k === '__proto__' || k === 'constructor' || k === 'prototype') { problem = 'That request is not allowed.'; return; } walk(x, k, depth + 1); } // v191: no prototype pollution (OWASP)
    };
    walk(req.body, 'body', 0);
    if (problem) return res.status(400).json({ code: 'INPUT_NOT_ALLOWED', error: problem });
    next();
  });
}
// v150: send pages, code and data compressed (gzip), about a quarter of the size: much
// faster on a slow mobile connection. Live updates (event streams) are never
// compressed, because that would hold them back.
{
  const compression = require('compression');
  app.use(compression({
    threshold: 1024,
    filter: (req, res) => !/\/live\/stream|\/calls\/.*stream/.test(req.path) && !String(res.getHeader('Content-Type') || '').includes('text/event-stream') && compression.filter(req, res),
  }));
}
app.use(morgan('dev'));
app.use(require('./src/system-check').errorCounter); // v148: server errors are counted for System Check
app.use(require('./src/health-log').timer); // v211: answers over 3 seconds are noted for System check

// ---- API routes ----
// v123: live updates. Installed before any route runs, so every save in the
// app tells the people it belongs to (see src/live.js).
const live = require('./src/live');
live.install(require('./src/db'));
// v135: custom admin permissions are checked here, before any route runs
// (see src/admin-permissions.js). Super admins and fixed roles pass straight through.
// v204: an overall ceiling on API requests (OWASP API4:2023, unrestricted resource consumption). The
// busy routes (sign-in, forms, bookings, rides) already have their own tighter limits; this catches
// everything else, such as someone copying every pro's profile or flooding the search. Counted per
// signed-in account, or per internet address for visitors. The visitor ceiling is high on purpose:
// mobile networks in Liberia put many phones behind one address, and they must not block each other.
{
  const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
  const jwtLib = require('jsonwebtoken');
  const perMin = (name, dflt) => { const n = parseInt(process.env[name], 10); return n > 0 ? n : dflt; };
  const SIGNED = perMin('API_LIMIT_SIGNED_IN_PER_MIN', 1200), VISITOR = perMin('API_LIMIT_VISITOR_PER_MIN', 3000);
  const who = (req) => {
    const h = req.headers.authorization || '';
    if (h.startsWith('Bearer ')) { try { const p = jwtLib.verify(h.slice(7), require('./src/auth').JWT_SECRET, { algorithms: ['HS256'] }); if (p && p.sub) return 'u:' + p.sub; } catch (e) { /* a bad token counts as a visitor */ } }
    return null;
  };
  app.use('/api', rateLimit({
    windowMs: 60 * 1000, standardHeaders: true, legacyHeaders: false,
    skip: (req) => /^\/api\/(health|webhooks\/|calls\/|live\/|help-media\/)/.test(req.originalUrl),
    limit: (req) => (who(req) ? SIGNED : VISITOR),
    keyGenerator: (req) => who(req) || 'ip:' + ipKeyGenerator(req.ip || ''),
    message: { code: 'TOO_MANY_REQUESTS', error: 'Too many requests in a short time. Please wait a minute and try again.' },
  }));
  // v206: file uploads (photos, videos, documents, voice notes) fill the server's disk, and some allow 50 MB
  // each. Most upload addresses had no limit of their own, so one account could fill the disk and stop
  // Trothen for everyone. Now at most 120 uploads per 10 minutes per account (or address), whatever the
  // address. Far above what a person adding photos to a job, a store or a chat ever needs.
  const UP = perMin('UPLOAD_LIMIT_PER_10_MIN', 120);
  app.use('/api', rateLimit({
    windowMs: 10 * 60 * 1000, standardHeaders: true, legacyHeaders: false,
    skip: (req) => (req.method !== 'POST' && req.method !== 'PUT') || !/multipart\/form-data/i.test(req.headers['content-type'] || ''),
    limit: UP,
    keyGenerator: (req) => who(req) || 'ip:' + ipKeyGenerator(req.ip || ''),
    message: { code: 'TOO_MANY_UPLOADS', error: 'Too many files uploaded in a short time. Please wait a few minutes and try again.' },
  }));
}
app.use('/api', require('./src/admin-permissions').customAdminGate);
// v153: changes from one account are handled one after the other, so a double-tap can't do something twice (see src/request-queue.js).
app.use('/api', require('./src/request-queue').oneAtATime);
app.use('/api', require('./src/request-queue').oneStaffAtATime);
app.use('/api', live.router);
app.use('/api/auth', authRoutes);
// v105: pro stores, extra skills, pick-up/drop-off, and the pro's business tools.
// These come first so their /api/admin/store addresses are reached before the main admin routes.
app.use('/api', require('./src/routes/store.routes'));
app.use('/api', require('./src/routes/orders.routes')); // v108: store orders, drivers, receipts
app.use('/api', require('./src/routes/receipts.routes')); // v166: Account → Receipts
app.use('/api', require('./src/routes/cart.routes')); // v162: the shopping cart
app.use('/api', require('./src/routes/rides.routes')); // v111: passenger rides
app.use('/api', require('./src/routes/tokens.routes')); // v115: Trothen Tokens
app.use('/api', require('./src/routes/custpay.routes')); // v119: customer payments by code
app.use('/api', require('./src/routes/calls.routes')); // v136: in-app voice and video calls
app.use('/api', require('./src/routes/market.routes')); // v139: the Market (stores and personal listings)
app.use('/api', require('./src/routes/market-admin.routes')); // v164: Admin → Market
app.use('/api', require('./src/routes/rentals.routes')); // v180: Rentals (stays by the night, homes by the month)
require('./src/rentals').startScheduler(); // v180: money released after check-in; reminders
require('./src/market').startMarketScheduler(); // v139: orders complete by themselves; listings end
app.use('/api', require('./src/routes/business.routes'));
app.use('/api', marketplaceRoutes);
app.use('/api', paymentsRoutes);
// v210: counting visits, without cookies (src/visits.js). Always answers 204, counted or not.
// v211: errors on people's screens, reported by the app (src/health-log.js). Always answers 204.
app.post('/api/client-errors', (req, res) => { try { require('./src/health-log').noteClient(req.body || {}); } catch (e) { /* ignore */ } res.status(204).end(); });
app.post('/api/v', (req, res) => { require('./src/visits').record(req, req.body || {}).catch(() => {}); res.status(204).end(); });
app.use('/api/admin', adminRoutes);
app.use('/api', miscRoutes);
app.use('/api', portfolioRoutes);

// A real health check — Render (and any monitoring) uses this to decide
// whether this instance is actually healthy enough to route traffic to.
// Always returning ok:true regardless of what's actually happening
// underneath means a genuinely broken instance (database unreachable)
// would keep receiving traffic with no early warning. This does one real,
// cheap query against the actual datastore in use (JSON file or Postgres)
// and only reports healthy if that genuinely succeeds.
app.get('/api/health', async (req, res) => {
  try {
    const db = require('./src/db');
    await db.all('categories');
    res.json({ ok: true, service: 'trothen-api', time: new Date().toISOString() });
  } catch (e) {
    console.error('Health check failed — datastore unreachable:', e.message);
    res.status(503).json({ ok: false, service: 'trothen-api', error: 'Datastore unreachable', time: new Date().toISOString() });
  }
});

// What is actually live on THIS server right now, read straight from its
// real configuration — never hardcoded. The site-wide notice at the top of
// every page is built from this, so it can't drift out of date again the
// way the old fixed "codes appear on-screen" wording did once real email
// sending was connected. Only yes/no flags are returned, never any key.
app.get('/api/system-status', async (req, res) => {
  const delivery = require('./src/delivery');
  let liberiaMoMoLive = false;
  try {
    const momo = require('./src/liberia-momo');
    liberiaMoMoLive = process.env.LCMMMI_INTEGRATION_ENABLED === 'true' && !!(momo.isLiberiaMoMoConfigured && momo.isLiberiaMoMoConfigured());
  } catch (e) { liberiaMoMoLive = false; }
  let googleSignInLive = false;
  try { googleSignInLive = require('./src/google-auth').isGoogleSignInConfigured(); } catch (e) {}
  res.set('Cache-Control', 'no-store');
  res.json({
    emailLive: delivery.isEmailConfigured(),
    smsLive: delivery.isSmsConfigured() || delivery.isVerifyConfigured(),
    googleSignInLive,
    // Card payments and payouts have no real payment processor behind them
    // (Stripe Connect is waiting on attorney sign-off), so this is false
    // until that code exists — not a setting anyone can flip by accident.
    // v125: real card payments when the Stripe keys are set; countries where
    // customers pay to Trothen's own accounts; and whether this is a test site.
    cardPaymentsLive: require('./src/stripe-pay').isOn(),
    accountPaymentCountries: await (async () => { try { const all = await require('./src/tokens').settings(); return Object.entries(all.countryRules || {}).filter(([, r]) => r && r.protectedPayMode === 'code' && Array.isArray(r.momoAccounts) && r.momoAccounts.some(a => a && a.number)).map(([c]) => c); } catch (e) { return []; } })(),
    realPaymentsOnly: (await require('./src/platform-settings').getSetting('realPaymentsOnly')) === true, // v126
    liberiaMoMoLive,
  });
});

// ---- Serve uploaded portfolio photos ----
app.use('/uploads', express.static(UPLOADS_DIR));

// ---- Serve the frontend ----
// The main HTML file explicitly disables caching — this is the file that
// changes with every deploy, and a browser serving a stale cached copy
// after a real fix has shipped is a genuinely confusing, hard-to-diagnose
// failure mode (looks like "the fix didn't work" when it's actually just
// an old cached page). Other static assets (images, uploads) can still
// cache normally since they change far less often.
// v108: the page's code is in public/app/. The browser must always ask
// whether it changed ("no-cache" means check first, not never keep), so a
// deploy is picked up at once and an unchanged file costs almost nothing.
// v207: the help videos keep the same file name when they are recorded again (help-rides.mp4), and were
// kept by phones and browsers for a day. So after an update, people kept seeing the old video. The list
// now gives each video and picture its own fingerprint (from its content), the app asks for
// /help/help-rides.mp4?v=<fingerprint>, and a new recording gets a new address at once.
{
  const fs = require('fs'), crypto = require('crypto');
  const HELP = path.join(__dirname, 'public', 'help');
  const seen = new Map(); // file -> { key: size:mtime, v }
  const fingerprint = (name) => {
    try {
      const f = path.join(HELP, name), st = fs.statSync(f), key = st.size + ':' + st.mtimeMs;
      const c = seen.get(name); if (c && c.key === key) return c.v;
      const v = crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex').slice(0, 10);
      seen.set(name, { key, v }); return v;
    } catch (e) { return null; }
  };
  const stamp = (o) => {
    if (!o || typeof o !== 'object') return;
    if (typeof o.file === 'string') { const a = fingerprint(o.file + '.mp4'), b = fingerprint(o.file + '.jpg'); if (a) o.v = a; if (b) o.pv = b; }
    for (const k of ['computer', 'explainer']) stamp(o[k]);
  };
  app.get('/help/help-videos.json', (req, res, next) => {
    let list; try { list = JSON.parse(fs.readFileSync(path.join(HELP, 'help-videos.json'), 'utf8')); } catch (e) { return next(); }
    for (const v of (Array.isArray(list) ? list : (list.videos || []))) stamp(v);
    res.set('Cache-Control', 'no-cache'); res.json(list);
  });
}
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('index.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    } else if (/[\\/]app[\\/][^\\/]+\.js$/.test(filePath)) {
      // v150: index.html asks for each file with its own fingerprint (?v=...), which
      // changes whenever the file does, so that exact copy can be kept for a year.
      // Asked for without one, the browser checks first, as before.
      res.setHeader('Cache-Control', res.req && res.req.query && /^[0-9a-f]{6,}$/.test(String(res.req.query.v || '')) ? 'public, max-age=31536000, immutable' : 'no-cache');
    }
    else if (/[\\/]help[\\/][^\\/]+\.(mp4|jpg)$/.test(filePath)) res.setHeader('Cache-Control', res.req && res.req.query && /^[0-9a-f]{6,}$/.test(String(res.req.query.v || '')) ? 'public, max-age=31536000, immutable' : 'no-cache'); // v207: with its fingerprint, kept; without, checked every time
    else if (/[\\/]help[\\/]help-videos\.json$/.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
  },
}));
// A script or vendor file that isn't there must be a plain "not found". It
// used to fall through to the line below and come back as the HTML page,
// which a browser then tried to run as code.
app.get(['/app/*', '/vendor/*', '/help/*'], (req, res) => res.status(404).type('text/plain').send('Not found'));
{
  const fsCheck = require('fs');
  for (const f of ['app/trothen.js', 'app/theme.js']) {
    if (!fsCheck.existsSync(path.join(__dirname, 'public', f))) console.error(`❌ public/${f} is missing. The site will not work without it. Copy the whole "public" folder from the release package, including the "app" folder.`);
  }
}
// v111: the public "follow my ride" page (no login; the long random link is the key)
app.get('/ride-share/:token', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.sendFile(path.join(__dirname, 'public', 'ride-share.html'));
});
// v186: the standard files search engines and security researchers look for. Before, each of
// these came back as the app's HTML page.
{
  const siteBase = () => require('./src/site-url').siteUrl(); // v191: never from the request's Host
  app.get('/robots.txt', (req, res) => {
    res.type('text/plain').set('Cache-Control', 'public, max-age=86400').send(
      `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /uploads/\nDisallow: /ride-share/\n\nSitemap: ${siteBase(req)}/sitemap.xml\n`);
  });
  app.get('/sitemap.xml', (req, res) => {
    const b = siteBase(req);
    const urls = ['/', '/privacy', '/terms'].map(p => `  <url><loc>${b}${p}</loc></url>`).join('\n');
    res.type('application/xml').set('Cache-Control', 'public, max-age=86400').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  });
  // RFC 9116: how to report a security problem. "Expires" is required, so it is always a year ahead.
  app.get(['/.well-known/security.txt', '/security.txt'], async (req, res) => {
    let email = 'support@trothenpro.com';
    try { const s = await require('./src/platform-settings').getSetting('supportEmail'); if (s && /@/.test(s)) email = s; } catch (e) { /* the default stands */ }
    const expires = new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    res.type('text/plain').set('Cache-Control', 'public, max-age=86400').send(
      `Contact: mailto:${email}\nExpires: ${expires}\nPreferred-Languages: en\nCanonical: ${siteBase(req)}/.well-known/security.txt\n`);
  });
}
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  // v186: a missing file (a picture, a script) is "not found", not the app's page
  if (/\.[a-z0-9]{2,5}$/i.test(req.path) && !/\.html?$/i.test(req.path)) return res.status(404).type('text/plain').send('Not found');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// A request to a genuinely unknown /api/* route (a typo, an old removed
// endpoint, whatever) was falling through to Express's default 404 —
// a raw HTML page, not the JSON format every real endpoint in this app
// actually returns. Anything calling this API expects JSON back, always.
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// ---- Error handler ----
app.use((err, req, res, next) => {
  // v115: an error written to be shown (for example "not enough tokens")
  // goes back to the page as it is; anything else stays a plain 500.
  if (err && err.expose === true && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ code: err.code, ...(err.extra || {}), error: err.message });
  }
  console.error(err);
  try { require('./src/health-log').noteServer(req.method, req.baseUrl + (req.route && req.route.path ? req.route.path : req.path), 500, (err && (err.message || err.code)) || String(err)); } catch (e) { /* never in the way */ } // v211
  res.status(500).json({ error: 'Internal server error' });
});

// Last line of defense, outside any single request — express-async-errors
// above already forwards a route handler's thrown/rejected errors to the
// error handler right above, and every scheduled sweep (see the
// setInterval calls below) already catches its own errors individually.
// This exists for anything genuinely unexpected that falls outside both
// of those: it gets logged instead of silently crashing the whole
// server for every user over one unrelated bug.
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
  try { require('./src/health-log').noteServer('-', '(background task)', 500, (reason && reason.message) || String(reason)); } catch (e) { /* never in the way */ } // v211
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
});

// Seed demo data only if the datastore is empty (fresh disk/database, first
// boot). Never overwrites data that already exists, so redeploys are safe.
// This is awaited before the server starts accepting requests — with a real
// Postgres backend, the very first query needs the schema to exist and the
// seed check needs to actually finish, not race against incoming traffic.
seedIfEmpty()
  .then(() => require('./src/go-live').bootstrapSuperAdminIfNeeded())
  .then(() => {
    app.listen(PORT, () => {
      console.log(`\n  Trothen API + frontend running at http://localhost:${PORT}\n`);
    });

    // Daily live exchange-rate refresh (see src/fx-scheduler.js). Runs once
    // shortly after boot, then every 24 hours — fire-and-forget, never
    // blocks server startup or crashes the process if the provider is
    // briefly unreachable (falls back to whatever rates already exist).
    const { refreshLiveExchangeRates } = require('./src/fx-scheduler');
    // v86: the four core markets are always live. They are what the
    // homepage's "Live now in" strip shows and where people can sign up.
    // If one of them is found switched off when the server starts (a slip
    // of the toggle in Admin → Categories & Countries, or a tool that reset
    // the list), it is switched back on and the fact is logged. Before
    // this, that correction only ran when someone pressed the Sync button.
    // Other countries are never touched here.
    (async () => {
      try {
        const db = require('./src/db');
        const { nanoid } = require('nanoid');
        const CORE = ['United States', 'Nigeria', 'Ghana', 'Liberia'];
        const fixed = [];
        for (const name of CORE) {
          const c = await db.find('countries', x => x.name === name);
          if (!c) { await db.insert('countries', { id: `cty_${nanoid(8)}`, name, status: 'live' }); fixed.push(name + ' (added)'); }
          else if (c.status !== 'live') { await db.update('countries', c.id, { status: 'live' }); fixed.push(name); }
        }
        if (fixed.length) console.log(`[countries] Switched back to live at startup: ${fixed.join(', ')}.`);
      } catch (e) { console.error('[countries] Could not check the core countries at startup:', e.message); }
    })();

    // v166: a receipt for every payment, refund, token purchase and payout, emailed at once (src/receipts.js).
    require('./src/receipts').start();
    setTimeout(() => require('./src/strip-metadata').cleanExistingPhotosOnce(), 30000).unref(); // v190: old photos lose their GPS position too
    // v190: C.V.s sent before v190 were in the public /uploads folder; move them to the private one
    setTimeout(async () => {
      try {
        const fs = require('fs'), path = require('path'); const { UPLOADS_DIR, PRIVATE_UPLOADS_DIR } = require('./src/uploads'); const db = require('./src/db');
        const dest = path.join(PRIVATE_UPLOADS_DIR, 'resumes'); fs.mkdirSync(dest, { recursive: true });
        for (const inq of (await db.all('careersInquiries')).filter(i => /^\/uploads\/resume_[\w-]+\.pdf$/.test(String(i.resumeUrl || '')))) {
          const name = path.basename(inq.resumeUrl), from = path.join(UPLOADS_DIR, name), to = path.join(dest, name);
          if (fs.existsSync(from)) { try { fs.renameSync(from, to); } catch (e) { fs.copyFileSync(from, to); fs.unlinkSync(from); } }
          await db.update('careersInquiries', inq.id, { resumeFilename: name, resumeUrl: `/api/admin/careers-inquiries/${inq.id}/resume` });
        }
      } catch (e) { console.warn('[careers] moving old C.V.s will try again at the next start:', e.message); }
    }, 20000).unref();

    // v95: load the one support email, so PDF footers have it from the first request.
    require('./src/platform-settings').publicSupportEmail().catch(() => {});

    const ONE_DAY_MS = 24 * 60 * 60 * 1000;
    setTimeout(() => { __once('refreshLiveExchangeRates()', () => refreshLiveExchangeRates()).catch(e => console.error('[exchange-rates] Unexpected error during scheduled refresh:', e)); }, 5000);
    setInterval(() => { __once('refreshLiveExchangeRates()', () => refreshLiveExchangeRates()).catch(e => console.error('[exchange-rates] Unexpected error during scheduled refresh:', e)); }, ONE_DAY_MS);

    // Booking-response expiry sweep (see src/booking-scheduler.js). Runs
    // every 5 minutes — much more frequent than the FX refresh, since a
    // provider confirmation window is measured in hours, not days. Without
    // this, "respond within N hours" would just be text with no actual
    // consequence.
    const { expireOverdueBookingResponses } = require('./src/booking-scheduler');
    const FIVE_MINUTES_MS = 5 * 60 * 1000;
    setTimeout(() => { __once('expireOverdueBookingResponses()', () => expireOverdueBookingResponses()).catch(e => console.error('[booking-scheduler] Unexpected error during scheduled sweep:', e)); }, 8000);
    setInterval(() => { __once('expireOverdueBookingResponses()', () => expireOverdueBookingResponses()).catch(e => console.error('[booking-scheduler] Unexpected error during scheduled sweep:', e)); }, FIVE_MINUTES_MS);
    // v144: posted jobs nobody was hired for close by themselves (src/job-details.js)
    const { sweepExpiredJobs } = require('./src/job-details');
    setTimeout(() => { __once('sweepExpiredJobs()', () => sweepExpiredJobs()).catch(e => console.error('[job-expiry] Unexpected error:', e)); }, 26000);
    setInterval(() => { __once('sweepExpiredJobs()', () => sweepExpiredJobs()).catch(e => console.error('[job-expiry] Unexpected error:', e)); }, 60 * 60 * 1000);
    // v159: open jobs are sent to pros who have become available since they were posted (src/job-backfill.js)
    const { sweepOpenJobs } = require('./src/job-backfill');
    setTimeout(() => { __once('sweepOpenJobs()', () => sweepOpenJobs()).catch(e => console.error('[job-backfill] Unexpected error:', e)); }, 40000);
    setInterval(() => { __once('sweepOpenJobs()', () => sweepOpenJobs()).catch(e => console.error('[job-backfill] Unexpected error:', e)); }, 10 * 60 * 1000);
    const { sweepUnpackedStoreOrders } = require('./src/store-order-sweep');
    const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
    setTimeout(() => { __once('sweepUnpackedStoreOrders()', () => sweepUnpackedStoreOrders()).catch(e => console.error('[store-order-sweep] Unexpected error:', e)); }, 20000);
    setInterval(() => { __once('sweepUnpackedStoreOrders()', () => sweepUnpackedStoreOrders()).catch(e => console.error('[store-order-sweep] Unexpected error:', e)); }, SIX_HOURS_MS);

    // v112: ride housekeeping (unconfirmed rides, never-started rides, stuck trips, old GPS data, expired papers)
    const { runRideSweeps } = require('./src/ride-sweep');
    setTimeout(() => { __once('runRideSweeps()', () => runRideSweeps()).catch(e => console.error('[ride-sweep] Unexpected error:', e)); }, 40000);
    setInterval(() => { __once('runRideSweeps()', () => runRideSweeps()).catch(e => console.error('[ride-sweep] Unexpected error:', e)); }, 10 * 60 * 1000);
    setInterval(() => { __once('expireUnpaidRides()', () => require('./src/ride-sweep').expireUnpaidRides()).catch(e => console.error('[ride-sweep] unpaid rides:', e)); }, 60 * 1000); // v201: a rider who doesn't pay frees the driver within a minute
    setInterval(() => { __once('followRides()', () => require('./src/ride-guest-sms').followRides()).catch(e => console.error('[ride-guest-sms]', e)); }, 60 * 1000); // v205
    setInterval(() => { require('./src/health-log').flush().catch(() => {}); }, 60 * 1000); // v211
    setInterval(() => { require('./src/health-log').tidy().catch(() => {}); }, 6 * 3600 * 1000); // v211: kept 14 days
    setInterval(() => { require('./src/visits').flush().catch(e => console.error('[visits]', e)); }, 60 * 1000); // v210: visit totals written once a minute
    setInterval(() => { __once('visitsTidy()', () => require('./src/visits').tidy()).catch(e => console.error('[visits]', e)); }, 6 * 3600 * 1000); // v210: yesterday's codes deleted, totals kept 13 months
    setInterval(() => { __once('sweepOutbox()', () => require('./src/email-notify').sweepOutbox()).catch(e => console.error('[outbox]', e)); }, 5 * 60 * 1000); // v205

    // Document (license) expiry reminder sweep (see
    // src/document-expiry-scheduler.js). Runs once shortly after boot, then
    // once every 24 hours — a 30-day warning has no reason to run more
    // often than that, same cadence as the exchange-rate refresh above.
    const { sweepExpiringDocuments } = require('./src/document-expiry-scheduler');
    setTimeout(() => { __once('sweepExpiringDocuments()', () => sweepExpiringDocuments()).catch(e => console.error('[document-expiry-scheduler] Unexpected error during scheduled sweep:', e)); }, 11000);
    setInterval(() => { __once('sweepExpiringDocuments()', () => sweepExpiringDocuments()).catch(e => console.error('[document-expiry-scheduler] Unexpected error during scheduled sweep:', e)); }, ONE_DAY_MS);

    // Provider trust score sweep (see src/provider-score-scheduler.js).
    // Same daily cadence — a score built from job history and account
    // data has no reason to be recomputed more often than that.
    const { sweepProviderScores } = require('./src/provider-score-scheduler');
    setTimeout(() => { __once('sweepProviderScores()', () => sweepProviderScores()).catch(e => console.error('[provider-score-scheduler] Unexpected error during scheduled sweep:', e)); }, 14000);
    setInterval(() => { __once('sweepProviderScores()', () => sweepProviderScores()).catch(e => console.error('[provider-score-scheduler] Unexpected error during scheduled sweep:', e)); }, ONE_DAY_MS);

    // Payout settlement sweep (see src/payout-settlement-scheduler.js).
    // Same daily cadence — settlement is simulated as "a couple of days,"
    // not something that needs to be precise to the hour.
    const { sweepPayoutSettlement } = require('./src/payout-settlement-scheduler');
    setTimeout(() => { __once('sweepPayoutSettlement()', () => sweepPayoutSettlement()).catch(e => console.error('[payout-settlement-scheduler] Unexpected error during scheduled sweep:', e)); }, 17000);
    setInterval(() => { __once('sweepPayoutSettlement()', () => sweepPayoutSettlement()).catch(e => console.error('[payout-settlement-scheduler] Unexpected error during scheduled sweep:', e)); }, ONE_DAY_MS);
    // v147: finished jobs the customer didn't answer within 3 days complete by themselves
    setInterval(() => { __once("require('./src/routes/payments.routes').sweepWorkDone()", () => require('./src/routes/payments.routes').sweepWorkDone()).catch(e => console.error('[work-done] sweep failed:', e.message)); }, 60 * 60 * 1000);
    setTimeout(() => { __once("require('./src/routes/payments.routes').sweepWorkDone()", () => require('./src/routes/payments.routes').sweepWorkDone()).catch(() => {}); }, 31000);
    // v147: payouts sent through MTN MoMo: check for MTN's answer every 5 minutes
    setInterval(() => { __once("require('./src/payout-sending').sweepSending()", () => require('./src/payout-sending').sweepSending()).catch(e => console.error('[payout-sending] check failed:', e.message)); }, 5 * 60 * 1000);

    // Daily top-scorer free-commission promotion (see
    // src/top-scorer-promotion-scheduler.js). Runs every day — each
    // city's highest Trust Score that day earns a real, consumable
    // free-commission credit for their next payout.
    const { sweepTopScorerPromotion } = require('./src/top-scorer-promotion-scheduler');
    setTimeout(() => { __once('sweepTopScorerPromotion()', () => sweepTopScorerPromotion()).catch(e => console.error('[top-scorer-promotion-scheduler] Unexpected error during scheduled sweep:', e)); }, 20000);
    setInterval(() => { __once('sweepTopScorerPromotion()', () => sweepTopScorerPromotion()).catch(e => console.error('[top-scorer-promotion-scheduler] Unexpected error during scheduled sweep:', e)); }, ONE_DAY_MS);

    // Post-signup document upload reminder (see
    // src/document-upload-reminder-scheduler.js).
    const { sweepDocumentUploadReminders } = require('./src/document-upload-reminder-scheduler');
    setTimeout(() => { __once('sweepDocumentUploadReminders()', () => sweepDocumentUploadReminders()).catch(e => console.error('[document-reminder-scheduler] Unexpected error during scheduled sweep:', e)); }, 23000);
    setInterval(() => { __once('sweepDocumentUploadReminders()', () => sweepDocumentUploadReminders()).catch(e => console.error('[document-reminder-scheduler] Unexpected error during scheduled sweep:', e)); }, ONE_DAY_MS);

    // v107: ads come down when their time is up (see src/ads.js). Hourly.
    // v108.1: customers marked verified before v75 without an approved ID
    setTimeout(() => { __once("require('./src/customer-id-rule').applyCustomerIdRule()", () => require('./src/customer-id-rule').applyCustomerIdRule()).catch(e => console.error('[customer-id-rule] failed:', e)); }, 5000);
    const { endExpiredAds } = require('./src/ads');
    setTimeout(() => { __once('endExpiredAds()', () => endExpiredAds()).catch(e => console.error('[ads] sweep failed:', e)); }, 37000);
    setInterval(() => { __once('endExpiredAds()', () => endExpiredAds()).catch(e => console.error('[ads] sweep failed:', e)); }, 60 * 60 * 1000);

    // v96: remove exact job locations once they're no longer needed (see
    // src/location-retention-scheduler.js). Shortly after boot, then daily.
    const { sweepLocationRetention } = require('./src/location-retention-scheduler');
    setTimeout(() => { __once('sweepLocationRetention()', () => sweepLocationRetention()).catch(e => console.error('[location-retention] sweep failed:', e)); }, 34000);
    setInterval(() => { __once('sweepLocationRetention()', () => sweepLocationRetention()).catch(e => console.error('[location-retention] sweep failed:', e)); }, ONE_DAY_MS);
    // v129: reminders before an agreed arrival time ("time to leave"), every minute.
    const { sweepArrivalReminders } = require('./src/arrival-time');
    setInterval(() => { __once('sweepArrivalReminders()', () => sweepArrivalReminders()).catch(e => console.error('[arrival-reminders] sweep failed:', e)); }, 60 * 1000);
    // v128: live trip positions are cleared soon after a trip ends, not after 90 days.
    const { clearEndedTripPositions } = require('./src/location-retention-scheduler');
    setInterval(() => { __once('clearEndedTripPositions()', () => clearEndedTripPositions()).catch(e => console.error('[location-retention] trip cleanup failed:', e)); }, 10 * 60 * 1000);

    // v205: expired sign-in sessions and old notifications are removed (src/housekeeping.js), daily.
    const { sweepHousekeeping } = require('./src/housekeeping');
    setTimeout(() => { __once('sweepHousekeeping()', () => sweepHousekeeping()).catch(e => console.error('[housekeeping] sweep failed:', e)); }, 41000);
    setInterval(() => { __once('sweepHousekeeping()', () => sweepHousekeeping()).catch(e => console.error('[housekeeping] sweep failed:', e)); }, ONE_DAY_MS);

    // v82: nightly copy of the data files (see src/backup-scheduler.js).
    // A minute after boot if today's copy doesn't exist yet, then daily.
    const backups = require('./src/backup-scheduler');
    if (backups.backupsApply()) {
      const safeBackup = () => { try { backups.runBackup(); } catch (e) { console.error('[backup] failed:', e.message); } };
      setTimeout(() => { const today = new Date().toISOString().slice(0, 10); if (!backups.listBackups().some(b => b.day === today)) safeBackup(); }, 60000);
      setInterval(safeBackup, ONE_DAY_MS);
    }

    // v81: sign-ups that were started and never finished are removed once
    // they've expired (they used to stay on disk for good). Hourly.
    const sweepExpiredSignups = async () => {
      const db = require('./src/db');
      const now = new Date().toISOString();
      const stale = await db.filter('pendingRegistrations', p => p.expiresAt && p.expiresAt < now);
      for (const p of stale) await db.remove('pendingRegistrations', p.id);
      if (stale.length) console.log(`[signup] Removed ${stale.length} expired unfinished sign-up${stale.length === 1 ? '' : 's'}.`);
    };
    setTimeout(() => { __once('sweepExpiredSignups()', () => sweepExpiredSignups()).catch(e => console.error('[signup] sweep failed:', e)); }, 31000);
    setInterval(() => { __once('sweepExpiredSignups()', () => sweepExpiredSignups()).catch(e => console.error('[signup] sweep failed:', e)); }, 60 * 60 * 1000);

    // v115: tokens owed back on refunded bookings, and mobile-money token
    // purchases waiting for MTN's answer. Every 5 minutes.
    setInterval(() => { __once("require('./src/tokens').sweep()", () => require('./src/tokens').sweep()).catch(e => console.error('[tokens] sweep failed:', e)); }, 5 * 60 * 1000);
    // v119: bookings whose payment code ran out without a payment are cancelled.
    // v148: System Check watches the running system and alerts admins with the cause and the fix
    require('./src/system-check').install();
    setTimeout(() => { __once("require('./src/system-check').run()", () => require('./src/system-check').run()).catch(e => console.error('[system-check] failed:', e.message)); }, 2 * 60 * 1000);
    setInterval(() => { __once("require('./src/system-check').run()", () => require('./src/system-check').run()).catch(e => console.error('[system-check] failed:', e.message)); }, 15 * 60 * 1000);
    setInterval(() => { __once("require('./src/customer-payments').sweepMomo()", () => require('./src/customer-payments').sweepMomo()).catch(e => console.error('[momo] sweep failed:', e.message)); }, 60 * 1000); // v147: wallet payments waiting for the customer's PIN
    setInterval(() => { __once("require('./src/customer-payments').expireUnpaid()", () => require('./src/customer-payments').expireUnpaid()).catch(e => console.error('[customer-payments] sweep failed:', e)); }, 5 * 60 * 1000);
    setTimeout(() => { __once("require('./src/tokens').sweep()", () => require('./src/tokens').sweep()).catch(e => console.error('[tokens] sweep failed:', e)); }, 15000);

    // v78: monthly provider plan invoices (see src/plan-billing.js). Does
    // nothing unless billing is switched on. Shortly after boot, then daily;
    // it only ever creates one invoice per provider per month.
    const { sweepPlanInvoices } = require('./src/plan-billing');
    setTimeout(() => { __once('sweepPlanInvoices()', () => sweepPlanInvoices()).catch(e => console.error('[plan-billing] Unexpected error during scheduled sweep:', e)); }, 29000);
    setInterval(() => { __once('sweepPlanInvoices()', () => sweepPlanInvoices()).catch(e => console.error('[plan-billing] Unexpected error during scheduled sweep:', e)); }, ONE_DAY_MS);

    // v77: delete ID files once they're past the retention period (see
    // src/id-retention-scheduler.js). Shortly after boot, then daily.
    const { sweepIdDocumentRetention } = require('./src/id-retention-scheduler');
    setTimeout(() => { __once('sweepIdDocumentRetention()', () => sweepIdDocumentRetention()).catch(e => console.error('[id-retention] Unexpected error during scheduled sweep:', e)); }, 26000);
    setInterval(() => { __once('sweepIdDocumentRetention()', () => sweepIdDocumentRetention()).catch(e => console.error('[id-retention] Unexpected error during scheduled sweep:', e)); }, ONE_DAY_MS);

    // Scheduled announcement sweep (see src/announcement-scheduler.js) —
    // checked every 5 minutes, same cadence as the booking-response sweep,
    // since a scheduled announcement is genuinely time-sensitive (an
    // announcement meant to go out at 9am shouldn't sit unsent until the
    // next daily sweep).
    const { sweepScheduledAnnouncements } = require('./src/announcement-scheduler');
    setTimeout(() => { __once('sweepScheduledAnnouncements()', () => sweepScheduledAnnouncements()).catch(e => console.error('[announcement-scheduler] Unexpected error during scheduled sweep:', e)); }, 26000);
    setInterval(() => { __once('sweepScheduledAnnouncements()', () => sweepScheduledAnnouncements()).catch(e => console.error('[announcement-scheduler] Unexpected error during scheduled sweep:', e)); }, FIVE_MINUTES_MS);
  })
  .catch(err => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
