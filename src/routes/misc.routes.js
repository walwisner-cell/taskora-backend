const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { nanoid } = require('nanoid');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { isNonEmptyString, validate } = require('../validators');
const { notify } = require('../notify');
const { currencyForCountry } = require('../currency-data');
const { generateUniqueReferralCode } = require('../referral-code');
const { UPLOADS_DIR, verifyPdfMagicBytes } = require('../uploads');

const router = express.Router();

// Messages between two real, identity-verified users had no rate limit at
// all — a frustrated or malicious user could flood the other party with
// unlimited messages in rapid succession. Generous enough not to get in
// the way of a genuine back-and-forth conversation (30/minute is well
// above any real typing pace), strict enough to stop an actual flood.
const messageLimiter = rateLimit({
  windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Sending messages too quickly. Please slow down a moment.' },
});

// The AI chat calls a real, metered external API per question — a
// genuine back-and-forth conversation needs room to breathe, but nothing
// should be able to hammer this endpoint the way it could a free,
// in-memory keyword match.
const supportChatLimiter = rateLimit({
  windowMs: 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many questions in a row. Please wait a moment, or ask to talk to a real person.' },
});

// POST /api/contact — the public "Contact Us" form. No auth required (an
// anonymous visitor should be able to reach out), but genuinely stored and
// genuinely alerts the team — not just a toast that pretends to send
// something.
// v81: the four public forms (contact, careers, advertising, sales) had no
// limit, so a script could fill the admin inbox. 6 an hour per connection,
// shared across all four.
const publicFormLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 6, standardHeaders: true, legacyHeaders: false,
  message: { error: 'You\'ve sent several messages in a short time. Please try again in an hour.' },
});
// v178: an admin help video or its picture, through a private link that expires (see src/help-media.js).
router.get('/help-media/:exp/:sig/:file', (req, res) => require('../help-media').serve(req, res));


// v187: the forms anyone can send (contact, careers, advertising, sales) get the same real checks
// as the rest of Trothen: a real name, a real email and phone, and a message in words.
function formProblem(b, spec) {
  const V = require('../validators');
  for (const [key, kind, label, optional] of spec) {
    const v = (b || {})[key];
    const empty = v === undefined || v === null || (typeof v === 'string' && !v.trim());
    if (empty && optional) continue;
    if (kind === 'person') { const r = V.cleanPersonName(v, { label }); if (r.error) return r.error; }
    else if (kind === 'business') { const r = V.cleanBusinessName(v, { label, max: 150 }); if (r.error) return r.error; }
    else if (kind === 'email') { if (typeof v !== 'string' || !V.isValidEmail(v)) return `${label}: enter a real email address, like name@example.com.`; }
    else if (kind === 'phone') { if (typeof v !== 'string' || !V.isValidPhone(v)) return `${label}: 8 to 15 digits, with the country code if you have one (for example +231 886 123 456).`; }
    else if (kind === 'message') { const r = V.cleanText(v, { label, min: 10, max: 5000, words: true, multiline: true }); if (r.error) return r.error; }
    else if (kind === 'text') { const r = V.cleanText(v, { label, min: 2, max: 200 }); if (r.error) return r.error; }
    else if (kind === 'city') { const r = V.cleanText(v, { label, min: 2, max: 100 }); if (r.error) return r.error; if (/\d{3,}/.test(r.value)) return `${label}: the name of a city or town.`; }
    else if (kind === 'count') { if (typeof v === 'string' && /-\s*\d/.test(v) && !/\d\s*-\s*\d/.test(v)) return `${label}: a number of people, for example 25.`; const m = typeof v === 'number' ? v : (typeof v === 'string' && v.length <= 40 && !V.hasMarkup(v) ? Number((v.match(/\d[\d,]*/) || [''])[0].replace(/,/g, '')) : NaN); if (!(Number.isInteger(m) && m >= 1 && m <= 100000)) return `${label}: a number of people, for example 25.`; }
  }
  return null;
}
router.post('/contact', publicFormLimiter, async (req, res) => {
  const { name, email, subject, message, city } = req.body || {};
  const errors = validate([
    ['name', isNonEmptyString(name, { min: 2, max: 100 }), 'Enter your name'],
    ['email', isNonEmptyString(email, { min: 5, max: 254 }), 'Enter a valid email address'],
    ['subject', isNonEmptyString(subject, { min: 2, max: 200 }), 'Enter a subject'],
    ['message', isNonEmptyString(message, { min: 10, max: 3000 }), 'Message must be at least 10 characters'],
  ]);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  { const fp = formProblem(req.body, [['name', 'person', 'Your name'], ['email', 'email', 'Your email'], ['subject', 'text', 'The subject'], ['message', 'message', 'Your message'], ['city', 'city', 'Your city', true]]); if (fp) return res.status(400).json({ error: fp }); } // v187

  const submission = {
    id: `contact_${nanoid(10)}`,
    name: name.trim(), email: email.trim(), subject: subject.trim(), message: message.trim(),
    city: isNonEmptyString(city) ? city.trim() : null,
    status: 'new',
    createdAt: new Date().toISOString(),
  };
  await db.insert('contactSubmissions', submission);

  // Real fix for "contact us doesn't reach administrator / make sure
  // it's regional": this used to notify super admins only — a plain
  // regional admin never learned a contact message existed at all, even
  // one clearly about their own city. Now a regional admin whose city
  // matches what the visitor entered gets notified too, the same way
  // careers inquiries and disputes already reach the right regional
  // team — plus every super admin, always, as the guaranteed fallback
  // for anything unrouted or urgent.
  const superAdmins = await db.filter('users', u => u.role === 'admin' && u.isSuperAdmin);
  const regionalAdmins = submission.city ? await require('../admin-scope').regionalAdminsFor({ city: submission.city, country: submission.country }) : []; // v96: country-wide admins too
  const recipients = [...superAdmins, ...regionalAdmins];
  for (const admin of recipients) {
    await notify(admin.id, '✉️', `New contact form message from ${submission.name}${submission.city ? ` (${submission.city})` : ''}: "${submission.subject}"`, null, { section: 'contact-submissions' });
  }
  console.log(`[TEST MODE — no email provider connected] Would email the support address: new contact form submission from ${submission.email}`);

  res.status(201).json({ ok: true });
});

// POST /api/careers-inquiry — a real job application, not just a "get in
// touch" note. Previously this only collected a name, email, a free-text
// message, and fired a one-time notification with nowhere for anyone to
// actually go review it — no resume, no phone number, no admin screen to
// see submissions at all. Now accepts a resume (PDF only, verified by
// real file bytes — see verifyPdfMagicBytes — not just the filename or
// declared type), a phone number, and a proper cover letter, and routes
// to whichever HR-department admins exist, falling back to every super
// admin if no HR department admin has been set up yet (see
// GET /admin/careers-inquiries below for where these actually get
// reviewed).
// v190: a C.V. holds a person's address, phone and work history, so it is kept in the PRIVATE folder
// (only HR, regional managers and super admins open it, through the admin page), never in /uploads.
const RESUME_DIR = () => { const d = require('path').join(require('../uploads').PRIVATE_UPLOADS_DIR, 'resumes'); fs.mkdirSync(d, { recursive: true }); return d; };
const resumeStorage = multer.diskStorage({
  destination: (req, file, cb) => { try { cb(null, RESUME_DIR()); } catch (e) { cb(e); } },
  filename: (req, file, cb) => cb(null, `resume_${nanoid(16)}.pdf`),
});
const resumeFileFilter = (req, file, cb) => {
  if (file.mimetype !== 'application/pdf') return cb(new Error('Resume must be a PDF file'));
  cb(null, true);
};
const uploadResume = multer({ storage: resumeStorage, fileFilter: resumeFileFilter, limits: { fileSize: 8 * 1024 * 1024 } });

router.post('/careers-inquiry', publicFormLimiter, (req, res, next) => {
  uploadResume.single('resume')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message === 'Resume must be a PDF file' ? err.message : 'Resume upload failed: must be a PDF under 8MB' });
    next();
  });
}, async (req, res) => {
  const { name, email, phone, city, role, coverLetter } = req.body || {};
  const errors = validate([
    ['name', isNonEmptyString(name, { min: 2, max: 100 }), 'Enter your name'],
    ['email', isNonEmptyString(email, { min: 5, max: 254 }), 'Enter a valid email address'],
    ['phone', isNonEmptyString(phone, { min: 7, max: 30 }), 'Enter a real phone number we can reach you at'],
    ['role', isNonEmptyString(role, { min: 2, max: 200 }), 'Tell us what role or area interests you'],
    ['coverLetter', isNonEmptyString(coverLetter, { min: 10, max: 5000 }), 'Tell us a bit about yourself (at least 10 characters)'],
  ]);
  if (errors.length) {
    if (req.file) fs.unlink(req.file.path, () => {}); // don't leave an orphaned file if the rest of the form is invalid
    return res.status(400).json({ error: errors[0], errors });
  }
  { const fp = formProblem(req.body, [['name', 'person', 'Your name'], ['email', 'email', 'Your email'], ['phone', 'phone', 'Your phone'], ['city', 'city', 'Your city', true], ['role', 'text', 'The role'], ['coverLetter', 'message', 'About you']]); if (fp) { if (req.file) fs.unlink(req.file.path, () => {}); return res.status(400).json({ error: fp }); } } // v187

  let resumeUrl = null;
  if (req.file) {
    if (!verifyPdfMagicBytes(req.file.path)) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'That file doesn\'t look like a real PDF. Please upload an actual PDF resume' });
    }
    resumeUrl = req.file.filename; // v190: set to the admin-only address below, once the id is known
  }

  const submissionId = `career_${nanoid(10)}`;
  if (resumeUrl) resumeUrl = `/api/admin/careers-inquiries/${submissionId}/resume`;
  const submission = {
    id: submissionId, resumeFilename: req.file ? req.file.filename : null,
    name: name.trim(), email: email.trim(), phone: phone.trim(), city: (city || '').trim() || null, role: role.trim(), coverLetter: coverLetter.trim(),
    resumeUrl,
    status: 'new',
    createdAt: new Date().toISOString(),
  };
  await db.insert('careersInquiries', submission);

  // Who actually sees this depends on whether the applicant gave a city.
  // With a city: the city's own regional manager (a plain regional
  // admin has a real, direct stake in who joins their own team — this is
  // the literal "let application be regional manager" request), plus any
  // HR admin specifically scoped to that same city, plus any HR admin
  // who's global. Without a city, or if genuinely nobody above exists:
  // every super admin, so an application never just goes nowhere.
  let recipients = [];
  if (submission.city) {
    const regionalManagers = await require('../admin-scope').regionalAdminsFor({ city: submission.city, country: submission.country }); // v96
    const isHr = (u) => u.adminDepartment === 'hr' || require('../admin-permissions').customCan(u, 'careers', 'view'); // v135
    const cityHr = await db.filter('users', u => u.role === 'admin' && isHr(u) && u.regionScoped && u.city === submission.city);
    const globalHr = await db.filter('users', u => u.role === 'admin' && isHr(u) && !u.regionScoped);
    recipients = [...regionalManagers, ...cityHr, ...globalHr].filter(Boolean);
  } else {
    recipients = await db.filter('users', u => u.role === 'admin' && u.adminDepartment === 'hr');
  }
  if (!recipients.length) recipients = await db.filter('users', u => u.role === 'admin' && u.isSuperAdmin);

  for (const admin of recipients) {
    await notify(admin.id, '💼', `New job application from ${submission.name}${submission.city ? ` (${submission.city})` : ''}: interested in: "${submission.role}"${resumeUrl ? ' (resume attached)' : ''}`, null, { section: 'careers' });
  }
  console.log(`[TEST MODE — no email provider connected] Would email ${recipients.length ? recipients.map(a => a.email).join(', ') : 'the support address'}: new job application from ${submission.email}`);

  res.status(201).json({ ok: true });
});

// POST /api/advertising-inquiry — the "Advertise Here" slide's real
// destination. Previously this button just opened a mailto: link, which
// silently does nothing on any device without a configured default mail
// client and leaves no record anywhere on the platform. This follows the
// same real-storage, real-notification pattern as /contact and
// /careers-inquiry: genuinely saved, genuinely alerts the super admin team.
// GET /api/ad-pricing?city=X — the real, current self-serve ad price,
// so a provider sees the actual cost before deciding to submit, not a
// surprise after the fact.
// GET /api/my-ad-status — lets a provider see the real, current status
// of their own self-serve ad, if they have one. Real ad platforms always
// give a seller this visibility rather than leaving them to wonder what
// happened after they paid.
router.get('/my-ad-status', requireAuth, requireRole('provider'), async (req, res) => {
  await require('../ads').endExpiredAds();
  const mine = (await db.filter('advertisingInquiries', a => a.providerId === req.user.sub)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const ad = mine.find(a => a.isLive === true || a.status === 'new');
  // v107: the last one that ended or was turned down, so the pro isn't left guessing.
  const last = !ad ? mine[0] : null;
  const shape = (a) => ({ payment: require('../ads').paymentOf(a), id: a.id, isLive: a.isLive === true, status: a.status, price: a.price, displayHeadline: a.displayHeadline, displaySubtext: a.displaySubtext, targetCity: a.targetCity, createdAt: a.createdAt, liveUntil: a.liveUntil || null, views: a.views || 0, clicks: a.clicks || 0, declineReason: a.declineReason || null, endedReason: a.endedReason || null });
  res.json({ ad: ad ? shape(ad) : null, last: last ? shape(last) : null });
});

// v107: DELETE /api/my-ad — a pro takes their own ad down, or withdraws
// one that is still waiting. They used to be told to contact support.
router.delete('/my-ad', requireAuth, requireRole('provider'), async (req, res) => {
  const ad = await db.find('advertisingInquiries', a => a.providerId === req.user.sub && (a.isLive === true || a.status === 'new'));
  if (!ad) return res.status(404).json({ error: 'You have no ad running or waiting.' });
  await db.update('advertisingInquiries', ad.id, { isLive: false, status: 'closed', endedAt: new Date().toISOString(), endedReason: ad.isLive ? 'taken_down_by_pro' : 'withdrawn_by_pro' });
  if (!ad.approvedAt) await require('../tokens').refundRef(`ad:${ad.id}`, 'you withdrew your ad before it ran'); // v118: nothing happens if it wasn't paid with tokens
  res.json({ ok: true, wasLive: ad.isLive === true });
});

router.get('/ad-pricing', async (req, res) => {
  const { selfServeAdPriceForCity } = require('../ad-pricing');
  const price = await selfServeAdPriceForCity(req.query.city || null);
  res.json({ price });
});

// POST /api/advertising-inquiry/self-serve — an existing, already
// identity-verified provider promoting their own real profile, not an
// outside company. Skips the cold-inquiry contact form (we already know
// exactly who this is), captures the real, current price immediately
// (test-mode, same "genuinely happens, no real money yet" convention as
// every other payment in this app) — but still goes through the same
// quick admin content review before actually going live. The price
// isn't being negotiated at review time, just the content itself.
router.post('/advertising-inquiry/self-serve', requireAuth, requireRole('provider'), async (req, res) => {
  const { displayHeadline, displaySubtext, displayLink, targetCity } = req.body || {};
  const errors = validate([
    ['displayHeadline', isNonEmptyString(displayHeadline, { min: 2, max: 100 }), 'Enter a real headline for your ad'],
    ['displaySubtext', isNonEmptyString(displaySubtext, { min: 5, max: 200 }), 'Enter a short description (at least 5 characters)'],
  ]);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  if (require('../ads').weakHeadline(displayHeadline)) return res.status(400).json({ error: require('../ads').WEAK_HEADLINE_MESSAGE });

  const provider = await db.find('users', u => u.id === req.user.sub);
  // Consistent with every other real-money action already gated by a
  // fraud hold (new bookings, accepting jobs, payouts) — an account
  // under active review shouldn't be able to pay for and submit a new
  // ad in the meantime either.
  if (provider.onHold) {
    return res.status(403).json({ error: 'Your account is temporarily paused pending a quick review. You\'ll be able to submit an ad again shortly.' });
  }
  // A provider paying for a second ad while their first is still pending
  // review or already live isn't a real, separate purchase — it's the
  // same promotion, and letting it happen would mean charging them
  // twice for essentially one thing. Real ad platforms (Etsy, Amazon
  // Seller) all cap this at one active promotion per seller for exactly
  // this reason.
  // v84: only ID-checked pros can advertise, and a link has to be a normal
  // web address. A link used to be stored as typed, including ones that
  // run code when clicked; the page already refused to open those, and the
  // admin approval step already checked, but it shouldn't be stored at all.
  if (provider.verified !== true) {
    return res.status(403).json({ code: 'VERIFY_IDENTITY', error: 'Please verify your identity first. Ads are only for pros whose ID has been reviewed.' });
  }
  const linkTyped = String(displayLink || '').trim();
  if (linkTyped && (!/^https?:\/\/[^\s<>"']+$/i.test(linkTyped) || linkTyped.length > 300)) {
    return res.status(400).json({ error: 'The link must be a web address starting with http:// or https://' });
  }
  const existingActive = await db.find('advertisingInquiries', a => a.providerId === provider.id && (a.isLive === true || a.status === 'new'));
  if (existingActive) {
    return res.status(409).json({ error: existingActive.isLive ? 'You already have a live ad running: take it down first if you want to submit a new one.' : 'You already have an ad pending review. Please wait for that one before submitting another.' });
  }
  // A provider can only ever target their own city, or genuinely go
  // platform-wide — never claim to represent a city they're not
  // actually based in.
  const wantsOwnCity = !!targetCity && String(targetCity).trim().toLowerCase() === String(provider.city || '').trim().toLowerCase(); // v107: capital letters and spaces don't matter
  const wantsPlatformWide = !targetCity;
  if (!wantsOwnCity && !wantsPlatformWide) {
    return res.status(400).json({ error: 'You can only target your own city, or the whole platform' });
  }
  const city = wantsOwnCity ? provider.city : null;

  const { selfServeAdPriceForCity } = require('../ad-pricing');
  const price = await selfServeAdPriceForCity(city);

  // v118: a pro who chose "pay for ads with tokens" pays from tokens when
  // the balance covers the whole price; otherwise it is paid the usual way.
  const adId = `ad_${nanoid(10)}`;
  const tokens = require('../tokens');
  let paidWithTokens = false;
  if (tokens.autopayOf(provider).ad && (await tokens.settingsFor(provider.country)).enabled && price > 0) {
    try { await tokens.spend(provider.id, price, `ad:${adId}`, `Ad: ${String(displayHeadline).trim().slice(0, 60)}`); paidWithTokens = true; }
    catch (e) { if (e.code !== 'TOKENS_SHORT') throw e; }
  }
  const submission = {
    id: adId,
    providerId: provider.id,
    companyName: provider.businessName || provider.name,
    contactName: provider.name,
    email: provider.email,
    phone: provider.phone || null,
    message: `Self-serve submission from an existing provider (${provider.category || 'no category set'}).`,
    status: 'new',
    targetCity: city,
    isLive: false, // still requires the same quick admin content review — the price is fixed, but the content isn't approved yet
    price,
    currencyCode: currencyForCountry(provider.country || 'United States').code,
    displayHeadline: displayHeadline.trim(),
    displaySubtext: displaySubtext.trim(),
    displayLink: (displayLink || '').trim() || null,
    paidWith: paidWithTokens ? 'tokens' : 'normal', // v118
    // v220: paid only when the tokens covered it; otherwise the Trothen team
    // records the payment (Mobile Money, bank, cash) before it can go live
    paymentStatus: paidWithTokens ? 'paid' : 'unpaid',
    payment: paidWithTokens ? { via: 'tokens', viaLabel: 'Tokens', amount: price, currencyCode: currencyForCountry(provider.country || 'United States').code, reference: `ad:${adId}`, recordedAt: new Date().toISOString() } : null,
    createdAt: new Date().toISOString(),
  };
  try { await db.insert('advertisingInquiries', submission); }
  catch (e) { if (paidWithTokens) await tokens.refundRef(`ad:${adId}`, 'the ad could not be saved'); throw e; }

  const superAdmins = await db.filter('users', u => u.role === 'admin' && u.isSuperAdmin);
  const regionalAdmins = city ? await require('../admin-scope').regionalAdminsFor({ city }) : []; // v96: country-wide admins too
  const toNotify = [...superAdmins, ...regionalAdmins];
  for (const admin of toNotify) {
    await notify(admin.id, '📣', paidWithTokens
      ? `${provider.name} (a pro) submitted an ad, paid with tokens ($${price}): it needs a quick content check${city ? ` for ${city}` : ' (platform-wide)'}`
      : `${provider.name} (a pro) submitted an ad. It is NOT paid yet ($${price}): when the money arrives, use Record payment, then check the content${city ? ` for ${city}` : ' (platform-wide)'}`, null, { section: 'advertising' }); // v220: no longer says "already paid" when it was not
  }

  res.json({ submission, paidWithTokens });
});

router.post('/advertising-inquiry', publicFormLimiter, async (req, res) => {
  const { companyName, contactName, email, phone, message, targetCity } = req.body || {};
  const errors = validate([
    ['companyName', isNonEmptyString(companyName, { min: 2, max: 150 }), 'Enter your company name'],
    ['contactName', isNonEmptyString(contactName, { min: 2, max: 100 }), 'Enter your name'],
    ['email', isNonEmptyString(email, { min: 5, max: 254 }), 'Enter a valid email address'],
    ['message', isNonEmptyString(message, { min: 10, max: 3000 }), 'Tell us a bit about what you have in mind (at least 10 characters)'],
  ]);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  { const fp = formProblem(req.body, [['companyName', 'business', 'Your company name'], ['contactName', 'person', 'Your name'], ['email', 'email', 'Your email'], ['phone', 'phone', 'Your phone', true], ['message', 'message', 'Your message'], ['targetCity', 'city', 'The city', true]]); if (fp) return res.status(400).json({ error: fp }); } // v187

  // targetCity is optional — an empty/missing value means "platform-wide",
  // which only a super admin can approve (see admin.routes.js). Any
  // non-empty value is trusted as typed here; it doesn't need to match a
  // real city exactly for the inquiry to be stored, but it won't show up
  // in any regional admin's queue unless it matches their city exactly —
  // that's the same convention used for how a customer's own city already
  // scopes what a regional admin sees everywhere else in the app.
  const city = (targetCity || '').trim() || null;

  const submission = {
    id: `ad_${nanoid(10)}`,
    companyName: companyName.trim(),
    contactName: contactName.trim(),
    email: email.trim(),
    phone: (phone || '').trim() || null,
    message: message.trim(),
    status: 'new',
    targetCity: city,
    isLive: false,
    createdAt: new Date().toISOString(),
  };
  await db.insert('advertisingInquiries', submission);

  // Notify whoever can actually act on this: the regional admin for the
  // targeted city (if there is one), plus every super admin regardless —
  // a platform-wide (city: null) inquiry only reaches super admins, since
  // only they can approve one.
  const superAdmins = await db.filter('users', u => u.role === 'admin' && u.isSuperAdmin);
  const regionalAdmins = city ? await require('../admin-scope').regionalAdminsFor({ city }) : []; // v96: country-wide admins too
  const toNotify = [...superAdmins, ...regionalAdmins];
  for (const admin of toNotify) {
    await notify(admin.id, '📣', `New advertising inquiry from ${submission.companyName} (${submission.contactName})${city ? ` — targeting ${city}` : ' — platform-wide'}`, null, { section: 'advertising' });
  }
  console.log(`[TEST MODE — no email provider connected] Would email sales@trothen.io: new advertising inquiry from ${submission.companyName} <${submission.email}>`);

  res.status(201).json({ ok: true });
});

// POST /api/sales-inquiry — the Custom Plan pricing card's "Contact Sales"
// button. Same bug as "Advertise Here" had: previously a mailto: link,
// meaning it silently did nothing on any device without a configured
// default mail client, and no enterprise lead was ever actually recorded.
// Kept in its own table (not merged with advertisingInquiries) since this
// is a distinct funnel — organizations interested in the platform itself,
// not media partners — that a sales team would want to work separately.
router.post('/sales-inquiry', publicFormLimiter, async (req, res) => {
  const { companyName, contactName, email, teamSize, message } = req.body || {};
  const errors = validate([
    ['companyName', isNonEmptyString(companyName, { min: 2, max: 150 }), 'Enter your company name'],
    ['contactName', isNonEmptyString(contactName, { min: 2, max: 100 }), 'Enter your name'],
    ['email', isNonEmptyString(email, { min: 5, max: 254 }), 'Enter a valid email address'],
    ['message', isNonEmptyString(message, { min: 10, max: 3000 }), 'Tell us a bit about what you need (at least 10 characters)'],
  ]);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  { const fp = formProblem(req.body, [['companyName', 'business', 'Your company name'], ['contactName', 'person', 'Your name'], ['email', 'email', 'Your email'], ['teamSize', 'count', 'Expected team size', true], ['message', 'message', 'Your message']]); if (fp) return res.status(400).json({ error: fp }); } // v187

  const submission = {
    id: `sales_${nanoid(10)}`,
    companyName: companyName.trim(),
    contactName: contactName.trim(),
    email: email.trim(),
    teamSize: (teamSize || '').trim() || null,
    message: message.trim(),
    status: 'new',
    createdAt: new Date().toISOString(),
  };
  await db.insert('salesInquiries', submission);

  const superAdmins = await db.filter('users', u => u.role === 'admin' && u.isSuperAdmin);
  for (const admin of superAdmins) {
    await notify(admin.id, '💼', `New Custom plan sales inquiry from ${submission.companyName} (${submission.contactName})`, null, { section: 'sales' });
  }
  console.log(`[TEST MODE — no email provider connected] Would email sales@trothen.io: new Custom plan inquiry from ${submission.companyName} <${submission.email}>`);

  res.status(201).json({ ok: true });
});

// GET /api/notifications/mine — newest first, so a time-sensitive alert
// (e.g. "your provider has arrived" — item 1) always surfaces at the top
// of the list rather than wherever raw insertion order happened to leave
// it.
router.get('/notifications/mine', requireAuth, async (req, res) => {
  require('../email-notify').markSeen(req.user.sub); // v158: the app is open, so updates aren't also emailed
  const mine = await db.filter('notifications', n => n.userId === req.user.sub);
  // v109.2: cleared notifications are kept, so they can be looked at again
  // and brought back. ?cleared=1 lists them, newest cleared first.
  if (req.query.cleared === '1') {
    const cleared = mine.filter(n => n.clearedAt).sort((a, b) => String(b.clearedAt).localeCompare(String(a.clearedAt))).slice(0, 200);
    return res.json({ notifications: cleared });
  }
  const open = mine.filter(n => !n.clearedAt).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const notifications = open.slice(0, 500); // v190: the newest 500, so a busy account still opens fast
  res.json({ notifications, total: open.length, clearedCount: mine.length - open.length });
});

// v109.2: clearing a notification puts it away instead of deleting it.
// Each person keeps up to 300 cleared ones; older cleared ones are removed.
const MAX_CLEARED_KEPT = 300;
async function trimCleared(userId) {
  const cleared = (await db.filter('notifications', n => n.userId === userId && n.clearedAt)).sort((a, b) => String(b.clearedAt).localeCompare(String(a.clearedAt)));
  for (const n of cleared.slice(MAX_CLEARED_KEPT)) await db.remove('notifications', n.id);
}

// DELETE /api/notifications/:id — clear one notification (it can be brought back).
router.delete('/notifications/:id', requireAuth, async (req, res) => {
  const record = await db.find('notifications', n => n.id === req.params.id && n.userId === req.user.sub);
  if (!record) return res.status(404).json({ error: 'Notification not found' });
  if (!record.clearedAt) await db.update('notifications', record.id, { clearedAt: new Date().toISOString(), read: true });
  await trimCleared(req.user.sub);
  res.json({ ok: true });
});

// DELETE /api/notifications — clear every notification (they can be brought back).
router.delete('/notifications', requireAuth, async (req, res) => {
  const now = new Date().toISOString();
  const mine = await db.filter('notifications', n => n.userId === req.user.sub && !n.clearedAt);
  for (const n of mine) await db.update('notifications', n.id, { clearedAt: now, read: true });
  await trimCleared(req.user.sub);
  res.json({ ok: true, cleared: mine.length });
});

// POST /api/notifications/:id/restore — bring one cleared notification back.
router.post('/notifications/:id/restore', requireAuth, async (req, res) => {
  const record = await db.find('notifications', n => n.id === req.params.id && n.userId === req.user.sub);
  if (!record) return res.status(404).json({ error: 'Notification not found' });
  await db.update('notifications', record.id, { clearedAt: null });
  res.json({ ok: true });
});

// POST /api/notifications/restore-all — bring every cleared notification back.
router.post('/notifications/restore-all', requireAuth, async (req, res) => {
  const cleared = await db.filter('notifications', n => n.userId === req.user.sub && n.clearedAt);
  for (const n of cleared) await db.update('notifications', n.id, { clearedAt: null });
  res.json({ ok: true, restored: cleared.length });
});

// ── Push notifications (item 2's "background notifications") ───────────────
// GET /api/push/vapid-public-key — the frontend needs this specific value
// to actually create a subscription (PushManager.subscribe requires the
// public key as its applicationServerKey). Deliberately safe to expose
// publicly — a VAPID public key identifies the sender to the push
// service, the same way any public key does; it's the PRIVATE key that
// must never leave the server, and never does.
router.get('/push/vapid-public-key', (req, res) => {
  const { isPushConfigured } = require('../push-notifications');
  res.json({ configured: isPushConfigured(), publicKey: isPushConfigured() ? process.env.VAPID_PUBLIC_KEY : null });
});

// POST /api/push/subscribe — saves a real browser/device push
// subscription (created client-side by PushManager.subscribe(), not
// something the server can fabricate). Keyed by endpoint so the same
// device re-subscribing (e.g. after clearing site data) updates its own
// row instead of piling up duplicates.
router.post('/push/subscribe', requireAuth, async (req, res) => {
  const { endpoint, keys } = req.body || {};
  if (!isNonEmptyString(endpoint) || !keys || !isNonEmptyString(keys.p256dh) || !isNonEmptyString(keys.auth)) {
    return res.status(400).json({ error: 'A valid push subscription (endpoint + keys.p256dh + keys.auth) is required' });
  }
  const existing = await db.find('pushSubscriptions', s => s.endpoint === endpoint);
  if (existing) {
    await db.update('pushSubscriptions', existing.id, { userId: req.user.sub, p256dh: keys.p256dh, auth: keys.auth });
  } else {
    await db.insert('pushSubscriptions', {
      id: `push_${nanoid(10)}`,
      userId: req.user.sub,
      endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      createdAt: new Date().toISOString(),
    });
  }
  res.json({ ok: true });
});

// POST /api/push/unsubscribe — removes a subscription by endpoint (not
// by ID — the frontend only ever has the endpoint the browser gave it,
// the same value used to look it up when the subscription was created).
// v190: GET /api/email/unsubscribe?u=&s= (the link in an offer email) and POST (one-click, RFC 8058).
// Stops offers and promotions only. The page it shows says so, in plain words.
async function emailUnsubscribe(req, res) {
  const un = require('../unsubscribe');
  const u = String((req.query && req.query.u) || ''), sig = String((req.query && req.query.s) || '');
  const page = (title, body) => res.status(200).type('html').set('Cache-Control', 'no-store').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;margin:12vh auto;padding:0 20px;color:#1B2A3A;line-height:1.5}h1{font-size:22px}a{color:#0F766E}</style></head><body><h1>${title}</h1><p>${body}</p><p><a href="/">Go to Trothen</a></p></body></html>`);
  if (!un.valid(u, sig)) return req.method === 'POST' ? res.status(400).json({ error: 'This link is not valid' }) : page('This link is not valid', 'Open Trothen and turn off offers in Settings → Notifications instead.');
  const user = await db.find('users', x => x.id === u);
  if (user) await db.update('users', u, { notifPrefs: { ...(user.notifPrefs || {}), promotions: false }, promotionsOffAt: new Date().toISOString() });
  if (req.method === 'POST') return res.status(200).json({ ok: true });
  page('You won\'t get offers by email any more', 'Trothen has stopped sending you offers and promotions. Messages about your bookings, payments and account keep coming. You can turn offers back on at any time in Settings → Notifications.');
}
router.get('/email/unsubscribe', emailUnsubscribe);
router.post('/email/unsubscribe', express.urlencoded({ extended: false }), emailUnsubscribe);

router.post('/push/unsubscribe', requireAuth, async (req, res) => {
  const { endpoint } = req.body || {};
  const existing = await db.find('pushSubscriptions', s => s.endpoint === endpoint && s.userId === req.user.sub);
  if (existing) await db.remove('pushSubscriptions', existing.id);
  res.json({ ok: true });
});

// POST /api/notifications/:id/read
router.post('/notifications/:id/read', requireAuth, async (req, res) => {
  const record = await db.find('notifications', n => n.id === req.params.id);
  if (!record) return res.status(404).json({ error: 'Notification not found' });
  if (record.userId !== req.user.sub) return res.status(403).json({ error: 'Forbidden' });
  const updated = await db.update('notifications', req.params.id, { read: true });
  res.json({ notification: updated });
});

// GET /api/verification/mine
router.get('/verification/mine', requireAuth, async (req, res) => {
  const records = await db.filter('verifications', v => v.userId === req.user.sub);
  res.json({ verifications: records.map(({ documentFilename, selfieFilename, backFilename, ...rest }) => rest) });
});

// GET /api/verification/doc-types — the real, country-aware list of
// accepted ID types for the signed-in user's own country (item 7), so the
// frontend never has to hardcode or guess which IDs are valid where.
router.get('/verification/doc-types', requireAuth, async (req, res) => {
  const { idDocTypesForCountry } = require('../geo-data');
  const user = await db.find('users', u => u.id === req.user.sub);
  res.json({ docTypes: idDocTypesForCountry(user ? user.country : null) });
});

const verificationDocStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, require('../uploads').PRIVATE_UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = file.mimetype === 'application/pdf' ? '.pdf' : (path.extname(file.originalname).toLowerCase() || '.jpg');
    // v77: the face photo is stored beside the ID under its own prefix.
    cb(null, `${file.fieldname === 'selfie' ? 'versel' : file.fieldname === 'documentBack' ? 'verback' : 'verdoc'}_${req.user.sub}_${nanoid(16)}${ext}`);
  },
});
const verificationDocFileFilter = (req, file, cb) => {
  // v80: WEBP accepted too. HEIC (some phones' own format) can't be opened
  // in a reviewer's browser, so it's refused with a message that says what
  // to do instead of a bare "wrong type".
  const heic = /heic|heif/i.test(file.mimetype || '') || /\.hei[cf]$/i.test(file.originalname || '');
  const heicHelp = 'That photo is in HEIC format, which we can\'t open. Take the photo again from this page, or save it as JPEG first.';
  if (file.fieldname === 'selfie') {
    if (heic) return cb(new Error(heicHelp));
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) return cb(new Error('The photo of your face must be a JPEG, PNG or WEBP image'));
    return cb(null, true);
  }
  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  if (heic) return cb(new Error(heicHelp));
  if (!allowed.includes(file.mimetype)) return cb(new Error('Your ID must be a JPEG, PNG or WEBP photo, or a PDF'));
  cb(null, true);
};
// v80: 15MB per file. The page shrinks photos before sending, so this is
// only the ceiling for a browser that couldn't.
const uploadVerificationDoc = multer({ storage: verificationDocStorage, fileFilter: verificationDocFileFilter, limits: { fileSize: 15 * 1024 * 1024 } });

// POST /api/verification/submit — real document upload for manual review.
// Previously this only accepted a text label like "Government ID" with no
// actual file attached — admins had nothing to review when approving or
// rejecting. Now takes the real file (verified by its actual bytes, not
// the claimed content-type — see verifyImageMagicBytes/verifyPdfMagicBytes),
// the docType (validated against the submitter's own country's real
// accepted-ID list — item 7/8's country-aware requirement), and the legal
// name as printed on the ID for name matching (item 7).
router.post('/verification/submit', requireAuth, (req, res, next) => {
  uploadVerificationDoc.fields([{ name: 'document', maxCount: 1 }, { name: 'documentBack', maxCount: 1 }, { name: 'selfie', maxCount: 1 }])(req, res, (err) => {
    if (err) {
      const tooBig = err.code === 'LIMIT_FILE_SIZE';
      return res.status(400).json({ error: tooBig ? 'One of those files is too big. Each file can be up to 15MB. Try taking the photo again, a little further back.' : (err.message || 'Document upload failed') });
    }
    // v77: two files now. The rest of this route reads the ID as req.file.
    // v80: an optional third, the back of the ID.
    req.backFile = (req.files && req.files.documentBack && req.files.documentBack[0]) || null;
    req.selfieFile = (req.files && req.files.selfie && req.files.selfie[0]) || null;
    req.file = (req.files && req.files.document && req.files.document[0]) || null;
    next();
  });
}, async (req, res) => {
  const { docType, idLegalName } = req.body || {};
  const { verifyImageMagicBytes, verifyPdfMagicBytes, PRIVATE_UPLOADS_DIR } = require('../uploads');
  const { idDocTypesForCountry } = require('../geo-data');
  const { namesLikelyMatch } = require('../validators');

  const cleanup = () => {
    for (const f of [req.file, req.selfieFile, req.backFile]) { if (f) { try { fs.unlinkSync(path.join(PRIVATE_UPLOADS_DIR, f.filename)); } catch (e) {} } }
  };
  if (!req.file) { cleanup(); return res.status(400).json({ error: 'A document file is required' }); }
  // v77: a photo of the person's face is required with every ID, so the
  // reviewer can check the person submitting is the person on the document.
  if (!req.selfieFile) { cleanup(); return res.status(400).json({ error: 'Please add a photo of your face as well. We compare it with the photo on your ID.' }); }
  if (!verifyImageMagicBytes(path.join(PRIVATE_UPLOADS_DIR, req.selfieFile.filename), req.selfieFile.mimetype)) {
    cleanup();
    return res.status(400).json({ error: 'The photo of your face doesn\'t look like a real photo file. Please take it again.' });
  }
  if (req.backFile) {
    const backOk = req.backFile.mimetype === 'application/pdf'
      ? verifyPdfMagicBytes(path.join(PRIVATE_UPLOADS_DIR, req.backFile.filename))
      : verifyImageMagicBytes(path.join(PRIVATE_UPLOADS_DIR, req.backFile.filename), req.backFile.mimetype);
    if (!backOk) { cleanup(); return res.status(400).json({ error: 'The back of your ID doesn\'t look like a real photo or PDF. Please add it again.' }); }
  }

  // At most 5 submissions a day per account. Real people rarely need more
  // than two tries; someone cycling through many different IDs is a
  // pattern reviewers should never have to wade through.
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const recentSubmissions = await db.filter('verifications', v => v.userId === req.user.sub && v.createdAt >= dayAgo && v.source !== 'persona');
  if (recentSubmissions.length >= 5) {
    cleanup();
    return res.status(429).json({ error: 'You\'ve submitted several documents today. Please wait until tomorrow, or contact support if something isn\'t working.' });
  }

  if (!isNonEmptyString(idLegalName, { min: 2, max: 150 })) {
    cleanup();
    return res.status(400).json({ error: 'Enter the full legal name exactly as printed on the document' });
  }

  const user = await db.find('users', u => u.id === req.user.sub);
  const allowedTypes = idDocTypesForCountry(user ? user.country : null);
  if (!isNonEmptyString(docType) || !allowedTypes.includes(docType.trim())) {
    cleanup();
    return res.status(400).json({ error: `docType must be one of: ${allowedTypes.join(', ')}` });
  }

  const filePath = path.join(PRIVATE_UPLOADS_DIR, req.file.filename);
  const bytesValid = req.file.mimetype === 'application/pdf'
    ? verifyPdfMagicBytes(filePath)
    : verifyImageMagicBytes(filePath, req.file.mimetype);
  if (!bytesValid) {
    cleanup();
    return res.status(400).json({ error: 'That file doesn\'t look like a genuine document of the type it claims to be. Please re-upload' });
  }

  // A previous rejected/review-required submission gets superseded, not
  // stacked — this IS the resubmission (item 12's "resubmission where
  // appropriate"), so the old record's file reference is cleared from
  // active review rather than leaving duplicate open records.
  const previousOpen = await db.filter('verifications', v => v.userId === req.user.sub && ['pending', 'review_required'].includes(v.status));
  for (const old of previousOpen) await db.update('verifications', old.id, { status: 'superseded' });

  const nameMatch = namesLikelyMatch(user ? user.name : '', idLegalName);
  const record = {
    id: `ver_${nanoid(10)}`,
    userId: req.user.sub,
    docType: docType.trim(),
    idLegalName: idLegalName.trim(),
    nameMatch,
    documentFilename: req.file.filename,
    selfieFilename: req.selfieFile.filename,
    backFilename: req.backFile ? req.backFile.filename : null,
    // v82: true when the three files were encrypted before being stored
    // (only happens when ID_FILE_ENCRYPTION_KEY is set on the server).
    encrypted: (() => {
      const fc = require('../file-crypto');
      if (!fc.isEnabled()) return false;
      for (const f of [req.file, req.selfieFile, req.backFile]) if (f) fc.encryptFileInPlace(path.join(PRIVATE_UPLOADS_DIR, f.filename));
      return true;
    })(),
    // item 12: a real Pending → Approved/Rejected/Review Required
    // pipeline, not a single vague "in review" bucket. A name that
    // doesn't clearly match gets routed to review_required automatically
    // rather than silently passing or silently blocking — a human makes
    // the actual call on legitimate differences (item 7).
    status: nameMatch ? 'pending' : 'review_required',
    source: 'upload',
    rejectionReason: null,
    // Item (best practice): a real review SLA, the same idea already
    // used for fraud flags (src/fraud-detection.js) — without this, a
    // submission could sit untouched indefinitely with nothing to
    // surface that it's overdue. 48 hours is standard practice for
    // manual identity review — enough time for a real human queue, not
    // so long that someone waiting to start work never hears back.
    reviewDeadline: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
    createdAt: new Date().toISOString(),
  };
  await db.insert('verifications', record);

  // v107: the regional admins for this person, including an admin who
  // covers the whole country and cities typed with different capitals.
  // Before, only an admin whose city matched letter for letter was told.
  const regionalIds = new Set((await require('../admin-scope').regionalAdminsFor({ city: user.city, country: user.country })).map(a => a.id));
  const reviewers = await db.filter('users', u => u.role === 'admin' && u.active !== false && (u.isSuperAdmin || u.adminDepartment === 'verification' || regionalIds.has(u.id) || require('../admin-permissions').customCan(u, 'verification', 'decide'))); // v135
  if (!nameMatch) {
    const admins = reviewers;
    for (const admin of admins) {
      await notify(admin.id, '⚠️', `${user.name}'s submitted ID name ("${idLegalName.trim()}") doesn't clearly match their account name. Needs manual review.`, null, { section: 'verification' });
    }
  } else {
    // Item (best practice): a normal, clean submission — the common
    // case, not the exception — used to notify no one at all. It just
    // sat in the queue until an admin happened to check manually. A
    // real review queue tells reviewers when something new actually
    // needs them, not just the flagged exceptions.
    const admins = reviewers;
    for (const admin of admins) {
      await notify(admin.id, '🪪', `${user.name} (${user.role === 'customer' ? 'customer' : 'pro'}) submitted identity verification: ready for review.`, null, { section: 'verification' });
    }
  }

  // v167: the person is told at once what happens next (email, in the app, and a text when SMS is set up).
  require('../verification-messages').submitted(user, record).catch(e => console.error('[verification] next-steps message failed:', e.message));

  // v77: file names stay on the server; the person only needs the status.
  const { documentFilename, selfieFilename, backFilename, ...safeRecord } = record;
  res.status(201).json({ verification: safeRecord });
});

// GET /api/verification/start — whether real, live ID verification
// (Persona) is actually connected. When it is, hands back the hosted
// flow URL to send the person to; the result comes back later via the
// Persona webhook below, not synchronously here. When it isn't
// configured, the frontend falls back to the existing manual
// document-upload + admin-review flow (POST /verification/submit above)
// — same honest "tell the truth about what's real" pattern used
// elsewhere in this app for payments and notifications.
router.get('/verification/start', requireAuth, async (req, res) => {
  const { isPersonaConfigured, isPersonaWebhookConfigured, buildHostedFlowUrl } = require('../persona-verification');
  if (!isPersonaConfigured() || !isPersonaWebhookConfigured()) {
    return res.json({ configured: false });
  }
  res.json({ configured: true, hostedFlowUrl: buildHostedFlowUrl(req.user.sub) });
});

// POST /api/webhooks/persona — real-time result from Persona once someone
// completes (or fails) hosted verification. Public — Persona calls this
// directly, not a signed-in user — so trust comes entirely from the
// signature check, not from auth middleware. Rejects anything that
// doesn't verify rather than trusting the payload's own claims about
// who it's for.
router.post('/webhooks/persona', async (req, res) => {
  const { verifyWebhookSignature } = require('../persona-verification');
  const signature = req.headers['persona-signature'];
  if (!req.rawBody || !verifyWebhookSignature(req.rawBody.toString('utf8'), signature)) {
    return res.status(401).json({ error: 'Invalid webhook signature' });
  }

  const event = req.body;
  const eventId = event && event.data && event.data.id;
  const eventType = event && event.data && event.data.attributes && event.data.attributes.name;
  const inquiry = event && event.data && event.data.attributes && event.data.attributes.payload && event.data.attributes.payload.data;
  const userId = inquiry && inquiry.attributes && inquiry.attributes['reference-id'];
  if (!userId) return res.status(200).json({ ok: true }); // nothing to act on, but acknowledge receipt so Persona doesn't retry forever

  // Persona retries until it gets a 200, so the same event can arrive
  // more than once. Each one is acted on only the first time.
  if (eventId && await db.find('verifications', v => v.personaEventId === eventId)) return res.status(200).json({ ok: true, duplicate: true });

  const user = await db.find('users', u => u.id === userId);
  if (!user) return res.status(200).json({ ok: true });

  const { personaVerifiedName } = require('../persona-verification');
  const { namesLikelyMatch } = require('../validators');
  const idName = personaVerifiedName(inquiry);
  const base = {
    id: `ver_${nanoid(10)}`, userId: user.id, docType: 'ID + selfie (Persona, automated)', source: 'persona',
    personaEventId: eventId || null, personaInquiryId: inquiry.id || null, idLegalName: idName,
    createdAt: new Date().toISOString(),
  };
  const notifyReviewers = async (message) => {
    const admins = await db.filter('users', u => u.role === 'admin' && (u.isSuperAdmin || u.adminDepartment === 'verification' || (!u.adminDepartment && u.city === user.city) || require('../admin-permissions').customCan(u, 'verification', 'decide'))); // v135
    for (const admin of admins) await notify(admin.id, '⚠️', message, null, { section: 'verification' });
  };

  if (eventType === 'inquiry.approved') {
    // Persona confirms the ID is genuine and the selfie matches it. It
    // doesn't know whose Trothen account this is meant to be, so the name
    // on the ID is compared with the account name before the badge goes
    // on. A mismatch goes to a person instead of approving automatically.
    const nameMatch = idName ? namesLikelyMatch(user.name, idName) : true;
    if (nameMatch) {
      await db.update('users', user.id, { verified: true });
      await db.insert('verifications', { ...base, nameMatch: idName ? true : null, status: 'approved', reviewedBy: 'persona', reviewedAt: new Date().toISOString() });
      await notify(user.id, '✅', 'Your identity was verified automatically.', null, { section: 'verification' });
    } else {
      await db.insert('verifications', { ...base, nameMatch: false, status: 'review_required', reviewDeadline: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString() });
      await notifyReviewers(`${user.name}'s automated ID check passed, but the name on the ID ("${idName}") doesn't match the account name. Needs manual review.`);
      await notify(user.id, '🪪', 'Your ID was checked. A member of our team is confirming a few details and will finish your verification shortly.', null, { section: 'verification' });
    }
  } else if (eventType === 'inquiry.declined' || eventType === 'inquiry.failed') {
    await db.insert('verifications', { ...base, nameMatch: null, status: 'review_required', reviewDeadline: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString() });
    await notifyReviewers(`${user.name}'s automated ID verification didn't pass. Needs manual review.`);
    await notify(user.id, '⚠️', 'Automated identity verification didn\'t go through. A real person will review it shortly.', null, { section: 'verification' });
  }
  res.status(200).json({ ok: true });
});

// v128: GET /api/messages/conversations — every conversation this person
// has had on Trothen, newest first: the people they've exchanged messages
// with (including pros who answered a posted job but weren't hired), plus
// anyone they have a booking with but haven't written to yet. Each one
// comes with the last message, how many are unread, and the bookings and
// jobs it relates to, so old chats can be found again.
// Messages sent before v128 have no "read" record. So an upgrade doesn't
// suddenly show every old message as unread, the first time this runs it
// marks them all as already dealt with (readBaseline). That isn't the same
// as read: "Seen" only ever shows for a message the other person opened.
let readBaselineDone = null;
const READ_BASELINE_BEFORE = new Date().toISOString(); // only messages from before this server started
function ensureReadBaseline() {
  if (!readBaselineDone) readBaselineDone = (async () => {
    if (await db.find('migrations', m => m.id === 'v128_message_read_baseline')) return;
    const quiet = require('../live').quiet;
    for (const m of await db.filter('messages', x => !x.readAt && !x.readBaseline && String(x.createdAt || '') < READ_BASELINE_BEFORE)) {
      try { await db.update('messages', m.id, quiet({ readBaseline: true })); } catch (e) { /* stays unread */ }
    }
    await db.insert('migrations', { id: 'v128_message_read_baseline', at: new Date().toISOString() });
  })().catch(e => { readBaselineDone = null; console.error('[messages] read baseline failed:', e.message); });
  return readBaselineDone;
}
setTimeout(() => { ensureReadBaseline(); }, 15000).unref();
const isUnreadFor = (m, me) => m.toId === me && !m.readAt && !m.readBaseline;

router.get('/messages/conversations', requireAuth, async (req, res) => {
  await ensureReadBaseline();
  const me = req.user.sub;
  const mine = await db.filter('messages', m => m.fromId === me || m.toId === me);
  const contracts = await db.filter('contracts', c => (c.customerId === me || c.providerId === me) && !c.delivery);
  const byOther = new Map();
  const entry = (otherId) => {
    if (!byOther.has(otherId)) byOther.set(otherId, { userId: otherId, last: null, unread: 0, total: 0, jobIds: new Set(), bookings: [] });
    return byOther.get(otherId);
  };
  for (const m of mine) {
    const other = m.fromId === me ? m.toId : m.fromId;
    if (!other || other === me) continue;
    const e = entry(other);
    e.total += 1;
    if (isUnreadFor(m, me)) e.unread += 1;
    if (!e.last || new Date(m.createdAt) > new Date(e.last.createdAt)) e.last = m;
    if (m.jobId) e.jobIds.add(m.jobId);
  }
  for (const c of contracts) {
    const other = c.customerId === me ? c.providerId : c.customerId;
    if (!other || other === me) continue;
    entry(other).bookings.push({ id: c.id, bookingNumber: c.bookingNumber || null, service: c.ride ? 'Ride' : c.service, status: c.status, createdAt: c.createdAt, jobId: c.jobId || null });
  }
  const jobIds = new Set(); for (const e of byOther.values()) for (const j of e.jobIds) jobIds.add(j);
  const jobs = jobIds.size ? await db.filter('jobs', j => jobIds.has(j.id)) : [];
  const jobById = new Map(jobs.map(j => [j.id, j]));
  const out = [];
  for (const e of byOther.values()) {
    const u = await db.find('users', x => x.id === e.userId);
    if (u && u.role === 'admin') continue; // staff don't appear here; support has its own chat
    e.bookings.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const lastAt = e.last ? e.last.createdAt : (e.bookings[0] && e.bookings[0].createdAt) || null;
    out.push({
      userId: e.userId,
      name: u ? (u.closedAt ? 'Closed account' : u.name) : 'Former member',
      role: u ? u.role : null,
      category: u && u.role === 'provider' ? (u.category || null) : null,
      closed: !u || !!u.closedAt,
      lastMessage: e.last ? { text: String(e.last.text || '').slice(0, 140), fromMe: e.last.fromId === me, createdAt: e.last.createdAt, readAt: e.last.readAt || null } : null,
      lastAt,
      unread: e.unread,
      total: e.total,
      bookings: e.bookings.slice(0, 20),
      jobs: [...e.jobIds].map(id => jobById.get(id)).filter(Boolean).map(j => ({ id: j.id, title: String(j.description || '').slice(0, 80), status: j.status, createdAt: j.createdAt })),
    });
  }
  out.sort((a, b) => new Date(b.lastAt || 0) - new Date(a.lastAt || 0));
  res.set('Cache-Control', 'no-store');
  res.json({ conversations: out, unreadTotal: out.reduce((s, c) => s + c.unread, 0) });
});

// GET /api/messages/:withUserId — simple thread between the logged-in user and another
// v128: ?markRead=1 marks the messages they sent you as read (opening the chat).
router.get('/messages/:withUserId', requireAuth, async (req, res) => {
  const { jobId } = req.query;
  const all = (await db.filter('messages', m =>
    (m.fromId === req.user.sub && m.toId === req.params.withUserId) ||
    (m.toId === req.user.sub && m.fromId === req.params.withUserId)
  ))
    .filter(m => !jobId || m.jobId === jobId)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  if (req.query.markRead === '1') {
    const now = new Date().toISOString();
    for (const m of all) {
      if (m.toId === req.user.sub && !m.readAt) { try { await db.update('messages', m.id, { readAt: now }); m.readAt = now; } catch (e) { /* stays unread */ } }
    }
  }
  // v166: whether the chat is open, and until when (src/contact-rules.js)
  let contact = null;
  try {
    const cr = require('../contact-rules');
    const [me, them] = await Promise.all([db.find('users', u => u.id === req.user.sub), db.find('users', u => u.id === req.params.withUserId)]);
    if (me && them) { const st = await cr.between(me, them); contact = { message: st.message, call: st.call, until: st.until, why: st.why, closed: cr.closedWords(st, String(them.name || '').split(/\s+/)[0]) }; }
  } catch (e) { /* the thread still shows */ }
  res.json({ messages: all, contact });
});

// POST /api/messages — send a message
// POST /api/support-chat/ask — real chat intelligence, not keyword
// matching. Anonymous visitors can use this too (the chat widget is
// visible on the public homepage), so no auth is required, but it's
// rate-limited since each real question costs a real API call. Fails
// honestly (a clear error, not a fabricated answer) if the API key
// isn't configured, so the frontend can fall back to the existing FAQ +
// human-handoff path rather than silently pretending to be smarter than
// it is.
router.post('/support-chat/ask', supportChatLimiter, async (req, res) => {
  const { message, history } = req.body || {};
  if (!isNonEmptyString(message, { min: 1, max: 1000 })) {
    return res.status(400).json({ error: 'Enter a real question (up to 1000 characters)' });
  }
  try {
    const { askSupportChat } = require('../support-chat');
    const answer = await askSupportChat(message, Array.isArray(history) ? history : []);
    res.json({ answer });
  } catch (e) {
    if (e.code === 'NOT_CONFIGURED') {
      return res.status(503).json({ error: 'not_configured' });
    }
    console.error('[support-chat] Real API call failed:', e.message);
    res.status(502).json({ error: 'Could not reach the assistant right now. Try again, or talk to a real person.' });
  }
});

router.post('/messages', requireAuth, messageLimiter, async (req, res) => {
  const { toId, text, jobId } = req.body || {};
  const errors = validate([
    ['toId', isNonEmptyString(toId), 'Recipient is required'],
    ['text', isNonEmptyString(text, { min: 1, max: 2000 }), 'Message cannot be empty'],
  ]);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });

  const recipient = await db.find('users', u => u.id === toId);
  if (!recipient) return res.status(404).json({ error: 'Recipient not found' });

  let job = null;
  if (jobId) {
    job = await db.find('jobs', j => j.id === jobId);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    // Whoever's sending this must actually be one of the two real parties
    // to that job — either the customer who posted it, or a provider
    // messaging that customer about it. Stops a jobId being attached to a
    // conversation neither side of the job is actually part of.
    const isJobCustomer = job.customerId === req.user.sub && recipient.id !== job.customerId;
    const isJobProvider = recipient.id === job.customerId && req.user.role === 'provider';
    if (!isJobCustomer && !isJobProvider) return res.status(403).json({ error: 'This job doesn\'t belong to either you or the person you\'re messaging' });
  }
  // v166: people talk while they have something together, and for a short
  // time after (src/contact-rules.js). A message about an open posted job
  // (asking a pro for a price, answering it) is always allowed.
  const jobOpen = job && !['closed', 'cancelled', 'expired', 'completed', 'deleted'].includes(job.status);
  if (!jobOpen) {
    const me = await db.find('users', u => u.id === req.user.sub);
    const cr = require('../contact-rules');
    const st = await cr.between(me, recipient);
    if (!st.message) return res.status(403).json({ code: 'CHAT_CLOSED', error: cr.closedWords(st, String(recipient.name || '').split(/\s+/)[0]) });
  }

  const message = { id: `msg_${nanoid(10)}`, fromId: req.user.sub, toId, text: text.trim(), jobId: jobId || null, createdAt: new Date().toISOString() };
  // v140: signs of a scam (paying outside Trothen, gift cards, crypto, asking
  // for a code...). The message still goes; the person receiving it sees a
  // safety warning, and a sender who keeps doing it is flagged for the team.
  const signals = require('../market').scamSignals(message.text);
  if (signals.length) message.safetyWarning = signals;
  await db.insert('messages', message);
  if (signals.length) {
    try {
      const dayAgo = Date.now() - 24 * 3600 * 1000;
      const warned = await db.filter('messages', m => m.fromId === req.user.sub && Array.isArray(m.safetyWarning) && Date.parse(m.createdAt) > dayAgo);
      const flagged = await db.find('fraudFlags', f => f.type === 'off_platform_payment' && f.userId === req.user.sub && Date.parse(f.createdAt) > dayAgo);
      if (warned.length >= 3 && !flagged) {
        const who = await db.find('users', u => u.id === req.user.sub);
        await require('../fraud-detection').createFlag({ type: 'off_platform_payment', severity: 'medium', userId: req.user.sub, relatedUserId: toId, details: `${who ? who.name : 'A user'} sent ${warned.length} messages in a day that look like scam or off-platform payment requests (${[...new Set(warned.flatMap(m => m.safetyWarning))].join(', ')})` });
      }
    } catch (e) { /* the message is sent either way */ }
  }

  const sender = await db.find('users', u => u.id === req.user.sub);
  // v140: a customer writing to a pro about an open job: the pro's
  // notification opens that job's chat, where the "Send my price" box is.
  const openMatch = job && req.user.sub === job.customerId && job.status === 'open' ? await db.find('matches', m => m.jobId === job.id && m.providerId === toId && ['pending', 'interested'].includes(m.status)) : null;
  if (openMatch) await notify(toId, '💬', `${sender ? sender.name : 'A customer'} wrote about "${String(job.description || '').slice(0, 40)}": "${text.trim().slice(0, 60)}${text.length > 60 ? '…' : ''}". Open it to reply or send your price.`, 'messages', { section: 'matches', contactId: req.user.sub, jobId: job.id, openJobChat: true });
  else await notify(toId, '💬', `New message from ${sender ? sender.name : 'someone'}: "${text.trim().slice(0, 50)}${text.length > 50 ? '…' : ''}"`, 'messages', { section: 'messages', contactId: req.user.sub, jobId: jobId || undefined });

  // A provider messaging a customer about their open job is a real
  // response, the same as clicking "I'm Interested" — this keeps the
  // job's candidate list honest even for a provider who jumped straight
  // to negotiating instead of clicking the button first. Only touches
  // the match if one already exists and is still just 'pending'; never
  // overwrites 'interested', 'accepted', or 'not_selected'.
  if (job && req.user.sub !== job.customerId) {
    const match = await db.find('matches', m => m.jobId === job.id && m.providerId === req.user.sub);
    if (match && match.status === 'pending') {
      await db.update('matches', match.id, { status: 'interested' });
    }
  }

  // v171: during an open ride, a message to someone who isn't on Trothen
  // right now also goes to their phone as a text (from Trothen's number, so
  // the sender's number stays private), at most once every 3 minutes. A
  // driver on the road, or a rider waiting at the roadside, may not have the
  // page open; this is how ride apps make sure "I'm at the gate" is seen.
  try {
    const live = require('../live');
    const ride = await db.find('contracts', c => c.ride && c.status === 'active' && ((c.customerId === req.user.sub && c.providerId === toId) || (c.providerId === req.user.sub && c.customerId === toId)));
    const { isSmsConfigured, sendSms } = require('../delivery');
    if (ride && isSmsConfigured() && !live.isOnline(toId)) {
      const last = (ride.ride.smsRelay || {})[toId];
      const to = await db.find('users', u => u.id === toId);
      if (to && to.phone && (!last || Date.now() - Date.parse(last) > 3 * 60 * 1000)) {
        const role = ride.customerId === req.user.sub ? 'rider' : 'driver';
        const first = String((sender && sender.name) || '').split(/\s+/)[0] || 'Your ' + role;
        await sendSms(String(to.phone).replace(/[^\d+]/g, ''), `Trothen ride #${ride.bookingNumber}: your ${role} ${first} says "${text.trim().slice(0, 100)}${text.trim().length > 100 ? '…' : ''}". Reply in the Trothen app, not by text.`);
        await db.update('contracts', ride.id, { ride: { ...ride.ride, smsRelay: { ...(ride.ride.smsRelay || {}), [toId]: new Date().toISOString() } } });
      }
    }
  } catch (e) { console.error('[messages] ride text relay failed:', e.message); }

  res.status(201).json({ message });
});

// GET /api/referrals/mine — a customer or provider's own referral code
// and who's actually joined through it so far. Every account gets a
// referral code at signup (see auth.routes.js), so this never 404s for a
// real signed-in user. Referred people are shown as first name + last
// initial only — enough to feel real without exposing a referred
// person's full identity to whoever referred them.
// GET /api/provider-score/mine — a provider's own real, live trust score
// and breakdown, the same numbers an admin sees, so there's nothing
// hidden about how it's calculated.
// GET /api/promotions/mine — active promotions actually meant for this
// person: matching their role (or posted to 'both'), and either
// platform-wide or specifically targeting their own city. Expired ones
// (past expiresAt) are filtered out here too, so nothing stale ever
// reaches a dashboard even if an admin forgets to deactivate it.
router.get('/promotions/mine', requireAuth, async (req, res) => {
  if (!['customer', 'provider'].includes(req.user.role)) return res.json({ promotions: [] });
  const me = await db.find('users', u => u.id === req.user.sub);
  const audienceKey = req.user.role === 'customer' ? 'customers' : 'providers';
  const now = new Date();
  const all = await db.filter('promotions', p =>
    p.active &&
    (p.audience === audienceKey || p.audience === 'both') &&
    (!p.region || p.region === (me && me.city) || p.region === (me && me.country)) && // v90: a promotion can target a city or a whole country
    (!p.expiresAt || new Date(p.expiresAt) > now)
  );
  res.json({ promotions: all.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)) });
});

router.get('/provider-score/mine', requireAuth, requireRole('provider'), async (req, res) => {
  const { computeProviderScore } = require('../provider-score');
  const result = await computeProviderScore(req.user.sub);
  if (!result) return res.status(404).json({ error: 'Account not found' });
  res.json(result);
});

// GET /api/favorites/mine — a customer's saved favorite providers, with
// real, current profile data (not a stale snapshot from when they
// favorited) so a rating or trust score change shows up correctly.
// GET /api/membership/tiers — Joseph's report: "membership subscription
// must be universal instead of USA only." The backend itself never
// restricted this to the US (any customer, any country, could already
// call /membership/subscribe) — what was actually missing is that the
// price shown was always a raw "$9.99", with no conversion, regardless
// of where the customer actually is. To someone outside the US that
// reasonably reads as "this is a US-only feature," even though it
// wasn't. This reuses the exact same currencyForCountry / convertFromUSD
// / resolveRate path every contract amount already goes through (see
// fundEscrowForContract in marketplace.routes.js) — one real conversion
// system, not a second one invented just for membership.
router.get('/membership/tiers', requireAuth, async (req, res) => {
  const { MEMBERSHIP_TIERS, resolveMembershipPrice } = require('../membership');
  const { currencyForCountry, convertFromUSD } = require('../currency-data');
  const { resolveRate } = require('../plan-pricing');
  const me = await db.find('users', u => u.id === req.user.sub);
  const currency = currencyForCountry(me ? me.country : 'United States');
  const rate = currency.code !== 'USD' ? resolveRate(currency.code, await db.all('exchangeRates')) : null;
  const baseRows = await db.all('membershipPricingBase');
  const tiers = {};
  for (const key of Object.keys(MEMBERSHIP_TIERS)) {
    const cfg = MEMBERSHIP_TIERS[key];
    const price = resolveMembershipPrice(key, baseRows);
    // v167: what the tier gives in figures, in the person's own money, and
    // the USD amount worked out from the same price (the card used to show a
    // fixed "about $9.99" whatever the real price was).
    const be = require('../membership').breakEvenUsd(key, price);
    tiers[key] = {
      ...cfg,
      price,
      priceLocal: price != null && currency.code !== 'USD' ? convertFromUSD(price, currency.code, rate) : price,
      currencyCode: currency.code,
      currencySymbol: currency.symbol,
      feeDiscountPct: Math.round((cfg.feeDiscount || 0) * 100),
      breakEvenUsd: be,
      breakEvenLocal: be != null && currency.code !== 'USD' ? convertFromUSD(be, currency.code, rate) : be,
    };
  }
  res.json({ tiers, currency, serviceFee: require('../membership').SERVICE_FEE });
});

// POST /api/membership/subscribe — starts (or changes) a customer's paid
// membership tier. Simulated the same way every other payment in this
// app is right now (no real Stripe integration yet). VIP is deliberately
// rejected here even if requested — see src/membership.js for why it's
// never self-purchasable at any price.
router.post('/membership/subscribe', requireAuth, requireRole('customer'), async (req, res) => {
  const { MEMBERSHIP_TIERS, resolveMembershipPrice } = require('../membership');
  const { tier } = req.body || {};
  const config = MEMBERSHIP_TIERS[tier];
  if (!config || !config.selfServe) {
    return res.status(400).json({ error: 'tier must be plus, pro, or elite' });
  }
  const me = await db.find('users', u => u.id === req.user.sub);
  if (me.membershipTier === tier) return res.status(400).json({ error: `You're already on the ${config.label} tier` });
  const realPrice = resolveMembershipPrice(tier, await db.all('membershipPricingBase'));
  const updated = await db.update('users', me.id, {
    membershipTier: tier,
    membershipStartedAt: new Date().toISOString(),
    membershipPrice: realPrice,
  });
  // v167: the price in the customer's own money, and what the tier gives.
  const { currencyForCountry, convertFromUSD } = require('../currency-data');
  const cur = currencyForCountry(me.country || 'United States');
  const local = cur.code !== 'USD' ? `${cur.symbol}${Math.round(convertFromUSD(realPrice, cur.code, require('../plan-pricing').resolveRate(cur.code, await db.all('exchangeRates')))).toLocaleString('en-US')} (about $${realPrice})` : `$${realPrice}`;
  await notify(me.id, '⭐', `Welcome to Trothen ${config.label}: ${Math.round(config.feeDiscount * 100)}% off Trothen's service fee on your bookings with pros. ${local} a month; cancel or change any time in Settings.`, null, { section: 'settings' });
  res.json({ user: updated });
});

// POST /api/membership/cancel — drops back to Free, no dark patterns:
// takes effect immediately, one call, no retention flow in the way.
router.post('/membership/cancel', requireAuth, requireRole('customer'), async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  if (!me.membershipTier || me.membershipTier === 'free') return res.status(400).json({ error: 'You\'re already on the Free tier' });
  const updated = await db.update('users', me.id, { membershipTier: 'free', membershipCancelledAt: new Date().toISOString(), membershipPrice: null });
  await notify(me.id, '👋', 'Your Trothen membership has been cancelled. No further charges. You\'re back on the Free tier.', null, { section: 'settings' });
  res.json({ user: updated });
});

// GET /api/loyalty/mine — a customer's real points balance, and how
// close they are to a free-booking credit (see src/loyalty.js for
// exactly how points are earned and redeemed).
router.get('/loyalty/mine', requireAuth, requireRole('customer'), async (req, res) => {
  const { POINTS_FOR_FREE_BOOKING } = require('../loyalty');
  const me = await db.find('users', u => u.id === req.user.sub);
  const points = (me && me.loyaltyPoints) || 0;
  res.json({
    points,
    pointsForFreeBooking: POINTS_FOR_FREE_BOOKING,
    freeBookingsAvailable: Math.floor(points / POINTS_FOR_FREE_BOOKING),
    pointsUntilNext: POINTS_FOR_FREE_BOOKING - (points % POINTS_FOR_FREE_BOOKING),
  });
});

// POST /api/provider/guarantors — a provider submits up to 3 real
// guarantors (see the Guarantors panel on the Verification screen for
// the full context: this exists for regions without real background-
// check infrastructure available yet). Always optional — this endpoint
// is never required to complete verification, and an empty array is a
// valid, accepted request (clearing previously-saved guarantors).
router.post('/provider/guarantors', requireAuth, requireRole('provider'), async (req, res) => {
  const { guarantors } = req.body || {};
  if (!Array.isArray(guarantors) || guarantors.length > 3) {
    return res.status(400).json({ error: 'guarantors must be a list of up to 3' });
  }
  for (const g of guarantors) {
    if (!g || typeof g !== 'object' || !isNonEmptyString(g.name, { min: 2, max: 100 }) || !isNonEmptyString(g.phone, { min: 7, max: 30 })) {
      return res.status(400).json({ error: 'Each guarantor needs at least a real name and phone number' });
    }
    // v187: a real person's name, a real number, and a short plain answer for how they know the pro
    const V = require('../validators');
    const nm = V.cleanPersonName(g.name, { label: 'The guarantor\'s name' }); if (nm.error) return res.status(400).json({ error: nm.error });
    if (!V.isValidPhone(String(g.phone))) return res.status(400).json({ error: `${nm.value}'s phone number: 8 to 15 digits, with the country code if you have one.` });
    const rel = V.cleanText(g.relationship, { label: `How ${nm.value} knows you`, min: 3, max: 60 }); if (rel.error) return res.status(400).json({ error: rel.error });
    g.name = nm.value; g.relationship = rel.value;
  }
  // v167: a guarantor the team can really call: a full name, a complete
  // number for the pro's country (or with its own +country code), and how
  // they know the pro.
  {
    const gc = require('../guarantor-check');
    const me0 = await db.find('users', u => u.id === req.user.sub);
    for (const g of guarantors) {
      const who = String(g.name).trim();
      if (!gc.looksLikeFullName(who)) return res.status(400).json({ error: `"${who}": enter the guarantor's full name, first and last name, as our team will ask for them on the phone.` });
      if (!gc.phoneLooksRight(g.phone, me0 && me0.country)) return res.status(400).json({ error: `${who}'s phone number doesn't look complete for ${(me0 && me0.country) || 'your country'}. Check it, or write it with its country code (for example +231 77 123 4567).` });
      if (!gc.relationshipLooksRight(g.relationship)) return res.status(400).json({ error: `Say how ${who} knows you (for example: past employer, client, pastor or community leader).` });
    }
  }
  // v106: a guarantor is someone ELSE who vouches for the pro. One with the
  // pro's own phone number or name, or the same person listed twice, is
  // refused, because calling them proves nothing.
  const meForCheck = await db.find('users', u => u.id === req.user.sub);
  const { guarantorProblem } = require('../guarantor-check');
  const seenPhones = new Set();
  for (const g of guarantors) {
    const why = guarantorProblem(meForCheck, g);
    if (why === 'phone') return res.status(400).json({ error: `"${String(g.name).trim()}" has your own phone number. A guarantor must be another person, with their own number.` });
    if (why === 'name') return res.status(400).json({ error: 'You can\'t be your own guarantor. Name someone else who knows you and your work.' });
    const key = require('../guarantor-check').phoneKey(g.phone);
    if (seenPhones.has(key)) return res.status(400).json({ error: 'Two of your guarantors have the same phone number. Each one must be a different person.' });
    seenPhones.add(key);
  }
  const existing = meForCheck.guarantors || [];
  // Preserve any existing verification status when a provider re-saves
  // (e.g. edits guarantor #2's phone number) — matching by phone number,
  // since that's the one field the verification team actually uses to
  // reach them and the most stable identifier across an edit.
  const merged = guarantors.map(g => {
    // v167: the same person only if both the number and the name are unchanged; a new name is a new person to call.
    const prior = existing.find(e => e.phone === g.phone && String(e.name || '').trim().toLowerCase() === String(g.name || '').trim().toLowerCase());
    return {
      name: g.name.trim(),
      phone: g.phone.trim(),
      relationship: g.relationship ? g.relationship.trim() : null,
      phoneIntl: require('../guarantor-check').phoneIntl(g.phone, meForCheck.country), // v167: the number as dialled from anywhere
      status: prior ? prior.status : 'submitted',
      contactedAt: prior ? prior.contactedAt : null,
      ...(prior && prior.reviewedBy ? { reviewedBy: prior.reviewedBy } : {}), ...(prior && prior.note ? { note: prior.note } : {}), ...(prior && prior.history ? { history: prior.history } : {}),
    };
  });
  const updated = await db.update('users', req.user.sub, { guarantors: merged });
  if (merged.length > 0) {
    const verificationAdmins = await db.filter('users', u => u.role === 'admin' && (u.adminDepartment === 'verification' || require('../admin-permissions').customCan(u, 'verification', 'decide'))); // v135
    const superAdmins = await db.filter('users', u => u.role === 'admin' && u.isSuperAdmin);
    for (const admin of (verificationAdmins.length ? verificationAdmins : superAdmins)) {
      await notify(admin.id, '📋', `${updated.name} submitted ${merged.length} guarantor${merged.length === 1 ? '' : 's'} for review. A real person to call for background-check purposes.`, null, { section: 'verification' });
    }
  }
  res.json({ user: updated });
});

router.get('/favorites/mine', requireAuth, requireRole('customer'), async (req, res) => {
  const favorites = (await db.filter('favoriteProviders', f => f.customerId === req.user.sub))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const providers = (await Promise.all(favorites.map(async f => {
    const provider = await db.find('users', u => u.id === f.providerId && u.role === 'provider');
    if (!provider) return null;
    const { publicProvider } = require('./marketplace.routes');
    return { favoriteId: f.id, ...publicProvider(provider) };
  }))).filter(Boolean);
  res.json({ providers });
});

// GET /api/favorites/check/:providerId — whether this specific provider
// is already in the customer's favorites, for showing the right
// state (filled vs outline heart) on a profile or card.
router.get('/favorites/check/:providerId', requireAuth, requireRole('customer'), async (req, res) => {
  const favorite = await db.find('favoriteProviders', f => f.customerId === req.user.sub && f.providerId === req.params.providerId);
  res.json({ isFavorite: !!favorite, favoriteId: favorite ? favorite.id : null });
});

// POST /api/favorites — save a provider as a favorite.
router.post('/favorites', requireAuth, requireRole('customer'), async (req, res) => {
  const { providerId } = req.body || {};
  if (!isNonEmptyString(providerId)) return res.status(400).json({ error: 'providerId is required' });
  const provider = await db.find('users', u => u.id === providerId && u.role === 'provider');
  if (!provider) return res.status(404).json({ error: 'Provider not found' });
  const existing = await db.find('favoriteProviders', f => f.customerId === req.user.sub && f.providerId === providerId);
  if (existing) return res.json({ favorite: existing }); // already favorited — not an error, just a no-op
  const favorite = { id: `fav_${nanoid(10)}`, customerId: req.user.sub, providerId, createdAt: new Date().toISOString() };
  await db.insert('favoriteProviders', favorite);
  res.status(201).json({ favorite });
});

// DELETE /api/favorites/:providerId — remove a provider from favorites.
router.delete('/favorites/:providerId', requireAuth, requireRole('customer'), async (req, res) => {
  const existing = await db.find('favoriteProviders', f => f.customerId === req.user.sub && f.providerId === req.params.providerId);
  if (!existing) return res.status(404).json({ error: 'Not in your favorites' });
  await db.remove('favoriteProviders', existing.id);
  res.json({ ok: true });
});

router.get('/referrals/mine', requireAuth, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  if (!me) return res.status(404).json({ error: 'Account not found' });
  let code = me.referralCode;
  if (!code) {
    // An account created before referrals existed — give it a real code
    // now rather than leaving this feature permanently unavailable to
    // everyone who signed up before this shipped.
    code = await generateUniqueReferralCode();
    await db.update('users', me.id, { referralCode: code });
  }
  const records = (await db.filter('referrals', r => r.referrerId === me.id))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const referred = await Promise.all(records.map(async r => {
    const u = await db.find('users', u => u.id === r.referredUserId);
    if (!u) return null;
    const parts = u.name.split(' ');
    const displayName = parts.length > 1 ? `${parts[0]} ${parts[1][0]}.` : parts[0];
    return { name: displayName, role: r.referredRole, joinedAt: r.createdAt };
  }));
  res.json({
    code,
    totalReferred: records.length,
    referred: referred.filter(Boolean),
  });
});

module.exports = router;
