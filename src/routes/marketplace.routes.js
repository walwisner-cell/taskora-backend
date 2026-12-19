const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { COUNTRIES, statesForCountry, dialCodeForCountry } = require('../geo-data');
const { nanoid } = require('nanoid');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { isNonEmptyString, validate, postalCodeIsOptionalFor, looksLikeRealText } = require('../validators');
const { notify } = require('../notify');
const { currencyForCountry, convertFromUSD } = require('../currency-data');
const { effectivePlanPricing, resolveRate } = require('../plan-pricing');
const { contractStatusLocks } = require('../contract-locks');
const proStore = require('../store'); // v105: pro stores and extra skills

// v166: the one paying for a booking: a customer, or a pro booking for themselves (a ride, say). Each route still checks that this person is the booking's customer.
const requirePayer = (req, res, next) => (['customer', 'provider'].includes(req.user && req.user.role) ? next() : res.status(403).json({ error: 'Only the customer on this booking can do this.' }));
const router = express.Router();
const SEARCH = require('../../public/app/search-core.js'); // v183: Trothen's search engine
const { isListedPro } = require('../listing'); // v133

// A genuine dispute should be rare — this is defense against spam
// (someone opening dozens in a row), not a barrier to legitimate use. The
// existing one-open-dispute-per-contract rule already prevents the same
// contract being disputed repeatedly; this catches the same person
// hammering the endpoint across many different contracts.
const disputeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many disputes filed recently. Please contact support directly if you need to report something urgent.' },
});

// Same race-condition class as the payout lock in payments.routes.js: an
// organization's seat limit is checked by reading the current seat count,
// then writing the new provider's organizationId — with real time between
// those two steps. Two people redeeming the same invite link within
// moments of each other (very plausible — an invite is often shared in a
// group chat or email, and several people click it around the same time)
// could both pass the "is there room?" check before either had actually
// claimed a seat, letting an organization exceed its own seat limit. A
// per-organization lock closes this the same way the payout lock closes
// its equivalent gap.
const orgSeatLocks = new Set();

// The internal contract id (ct_xxxxxxxxxx) is what the system/API uses —
// fine for URLs and database keys, but not something a customer wants to
// read out over the phone to a provider. This generates a short 6-digit
// number instead, purely for humans to reference the same booking by.
async function generateBookingNumber() {
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = String(require('crypto').randomInt(100000, 1000000));
    const collision = await db.find('contracts', c => c.bookingNumber === candidate);
    if (!collision) return candidate;
  }
  // Astronomically unlikely to ever reach here (5 collisions in a row out of
  // 900,000 possibilities), but fall back to a guaranteed-unique value
  // rather than ever leaving a contract without one.
  return String(Date.now()).slice(-6);
}

// Every place a contract goes active, this is what actually funds escrow —
// one shared path so the USD ledger amount, the real currency conversion,
// and the escrow record shape are all consistent everywhere, rather than
// multiple call sites drifting out of sync with each other.
async function fundEscrowForContract(contract, customerId, payCurrencyChoice) {
  const customer = await db.find('users', u => u.id === customerId);
  const currency = currencyForCountry(customer ? customer.country : 'United States');
  const wantsLocal = payCurrencyChoice === 'local' && currency.code !== 'USD';
  const rate = wantsLocal ? resolveRate(currency.code, await db.all('exchangeRates')) : null;
  // v109: what the customer pays includes the service fee, so the local figure does too.
  const paidAmountLocal = wantsLocal ? convertFromUSD(Math.round(((contract.amount || 0) + (contract.serviceFee || 0)) * 100) / 100, currency.code, rate) : null;

  // Real integration point for Liberia mobile money collections (LCMMMI
  // — see src/liberia-momo.js for the full picture). isLiberiaMoMoConfigured()
  // returns false until real credentials exist, so this changes nothing
  // for any booking today — confirmed live. Once real credentials ARE
  // set: a Liberian customer paying by mobile money gets a genuine
  // charge attempt HERE, before the escrow record below is ever
  // created. MTN's API is asynchronous (a successful call here only
  // means "accepted for processing," never "paid") — the real outcome
  // needs a follow-up status check or a real webhook, not this call
  // alone; for now, a failed *request* (never even accepted) is enough
  // reason to stop and refuse to create an escrow record for money that
  // was never actually collected — express-async-errors (already used
  // throughout this file) turns this throw into a real, clean error
  // response instead of a crash.
  // v119: a PROTECTED booking in a country where payment codes are on: the
  // customer is given a code to pay Trothen's mobile money number. Nothing
  // is held until the finance team confirms the money arrived.
  const custPay = require('../customer-payments');
  const escrowId = `esc_${nanoid(10)}`;
  // v125: a code, a card checkout page, nothing (test sites), or an error where no real payment exists.
  // v147: an MTN wallet (where that system is on) gets a prompt on the
  // customer's phone and waits for their PIN, like a code or a card page:
  // nothing is held until MTN says it was approved.
  // v148: goods orders and deliveries are paid through Trothen too (the
  // same code, card or wallet as a protected booking). Before, they were
  // marked "held" with no payment at all, even with real payments on.
  // A delivery paid together with its goods order copies that payment.
  const needsPayment = contract.payMethod === 'protected' || contract.storeOrder === true || !!contract.delivery;
  let codeFields = null;
  if (contract.prepaidBy && contract.prepaidBy.escrow) {
    const pe = contract.prepaidBy.escrow;
    codeFields = { paidBy: 'order', parentPaidBy: pe.paidBy, paidWithEscrowId: pe.id, receipt: pe.receipt || null, dueCurrency: pe.dueCurrency, amountDue: pe.amountDue, amountDueUsd: pe.amountDueUsd, amountReceived: Math.round(((contract.amount || 0) + (contract.serviceFee || 0)) * 100) / 100 };
    delete contract.prepaidBy;
  } else if (needsPayment) codeFields = await custPay.paymentFieldsFor(contract, customer, escrowId, rate);
  if (!codeFields && customer && contract.payMethod !== 'cash' && contract.payMethod !== 'protected') codeFields = await custPay.momoFieldsFor(contract, customer, rate);
  const liberiaMoMoReference = (codeFields && codeFields.momoRef) || null;

  // A materials advance is tracked on the SAME escrow record as separate
  // fields, rather than as a second record — every existing feature
  // (payouts, PDFs, admin reporting) assumes one escrow per contract, and
  // this keeps that true while still letting an advance release early.
  // The main `amount`/`status` still represent the full contract and its
  // overall held/released state exactly as before.
  const advance = Math.min(contract.materialsAdvance || 0, contract.amount);

  const escrow = {
    id: escrowId,
    contractId: contract.id,
    amount: contract.amount, // canonical USD amount — always the accounting figure of record
    serviceFee: contract.serviceFee || 0, // tracked separately — real revenue tied to this booking, distinct from the provider's commission
    storeGoodsAmount: contract.storeGoodsTotal || 0, // v105: the part of the amount that is goods from the pro's store (no commission)
    storeFee: contract.storeFee || 0, // v105: the flat store purchase fee
    // v106: when the pro pays the fee it is not in serviceFee; it is taken at payout instead.
    storeFeeFromPro: contract.storeFeePaidBy === 'pro' ? Math.min(contract.storeFee || 0, contract.storeGoodsTotal || 0) : 0,
    paidCurrency: wantsLocal ? currency.code : 'USD',
    paidAmountLocal,
    exchangeRateNote: wantsLocal ? 'Approximate test-mode exchange rate, not a live market rate' : null,
    status: 'held',
    materialsAdvanceAmount: advance,
    materialsAdvanceReleased: false,
    materialsAdvancePayoutId: null,
    liberiaMoMoReference, // null unless a real LCMMMI collection request was actually made for this escrow — see above
    createdAt: new Date().toISOString(),
    ...(codeFields || {}), // v119: status awaiting_payment + the payment code, when paying by code
    ...(codeFields && contract.alsoPaysUsd ? { alsoPaysUsd: contract.alsoPaysUsd } : {}), // v148: a delivery paid with this order
  };
  await db.insert('escrowTransactions', escrow);

  // A materials advance releases as soon as the JOB itself is confirmed —
  // not the moment the customer books, before any provider has agreed to
  // take it. Releasing it earlier would mean a provider could receive (and
  // even cash out) advance money for a job they later decline or simply
  // never respond to — exactly the premature-commitment problem the whole
  // booking-confirmation flow exists to prevent. For a direct booking
  // (status still pending_provider_confirmation at this point), the
  // advance stays unreleased until POST /contracts/:id/respond-offer
  // accepts it. For a negotiable offer, this function is only ever called
  // AFTER the provider has already accepted (see respond-offer), so
  // releasing immediately here is correct and unchanged.
  if (advance > 0 && !codeFields && contract.status !== 'pending_provider_confirmation' && contract.status !== 'awaiting_payment') {
    await db.update('escrowTransactions', escrow.id, { materialsAdvanceReleased: true });
    escrow.materialsAdvanceReleased = true;
  }

  return escrow;
}

// Strictly validates that every photo URL a customer submits is actually
// one of OUR OWN uploaded job photos (from POST /job-photos/upload) — not
// an arbitrary external URL. Without this, someone could submit any URL
// they want (a tracking pixel, a link to unrelated/inappropriate content)
// and have it displayed to a real provider as if it were a legitimate
// part of their job photos. Returns the cleaned array, or null if
// anything in it doesn't pass.
// Some categories of work are never permitted on the platform at all, per
// policy — blocked at the moment of posting rather than caught
// afterwards. This is a plain-language keyword check on the free-text
// description and custom category name, not a perfect classifier — it
// can't catch everything, and it can occasionally flag something
// innocent (a false positive is a minor annoyance; a missed real one is
// a real safety failure, so this deliberately errs toward over-catching).
// A flagged post is rejected outright, with a clear reason, rather than
// silently allowed through.
const PROHIBITED_CONTENT_PATTERNS = [
  { pattern: /\b(transport|drive|ride|shuttle|pick up|drop off|take)\b.*\b(person|people|passenger|kid|child|children|someone|anybody|mother|father|mom|dad|parent|grandma|grandpa|grandmother|grandfather|wife|husband|spouse|friend|relative|elderly|patient|guest)\b/i, reason: 'transporting people' },
  { pattern: /\b(unsupervised|alone)\b.*\b(minor|child|kid|children)\b/i, reason: 'unsupervised minors' },
  { pattern: /\b(gun|firearm|weapon|ammunition|ammo)\b/i, reason: 'weapons' },
  { pattern: /\b(drugs?|narcotics?|cocaine|heroin|meth(amphetamine)?|marijuana|cannabis|weed)\b/i, reason: 'controlled substances' },
  { pattern: /\b(surgery|surgical|inject(ion)?|prescription|veterinary procedure|medical procedure)\b/i, reason: 'medical or veterinary procedures' },
  { pattern: /\b(hazardous waste|biohazard|biological waste|toxic waste|radioactive)\b/i, reason: 'hazardous or biological waste' },
];
// Categories where escorting/accompanying a client somewhere is a normal,
// expected, already-vetted-for part of the job — a caregiver driving an
// elderly client to a doctor's appointment, or a nanny picking a child up
// from school, isn't the unauthorized-rideshare risk this rule exists to
// catch. The same phrase from an unrelated category (a plumber offering
// to "drive someone" as a side gig) is exactly that risk, so the
// exemption is narrow and specific rather than loosening the rule
// generally.
const TRANSPORT_EXEMPT_CATEGORIES = new Set(['Elder Care', 'Babysitting & Nanny Services']);

function findProhibitedContent(text, category) {
  if (!text) return null;
  for (const { pattern, reason } of PROHIBITED_CONTENT_PATTERNS) {
    if (reason === 'transporting people' && category && TRANSPORT_EXEMPT_CATEGORIES.has(category)) continue;
    if (pattern.test(text)) return reason;
  }
  return null;
}

const MAX_JOB_PHOTOS_PER_POST = 5;
function validateJobPhotoUrls(photoUrls) {
  if (photoUrls === undefined || photoUrls === null) return [];
  if (!Array.isArray(photoUrls)) return null;
  if (photoUrls.length > MAX_JOB_PHOTOS_PER_POST) return null;
  const cleaned = [];
  for (const url of photoUrls) {
    if (typeof url !== 'string' || !/^\/uploads\/jobphoto_[\w-]+\.(jpe?g|png|webp|gif|mp4|mov|webm)$/i.test(url)) return null; // v206: the upload takes short videos too (MP4, MOV, WEBM), and the job must accept them
    cleaned.push(url);
  }
  return cleaned;
}

function publicProvider(u) {
  return {
    id: u.id, name: u.name, initials: u.initials, role: u.providerRole, category: u.category,
    rating: u.rating, jobs: u.jobs, price: u.price, tags: u.tags, color: u.color, since: u.since,
    verified: u.verified, country: u.country, city: u.city, state: u.state, // v151: no postal code (data minimisation; "same community" is worked out on the server)
    // v151: only the area (about 1 km), never the exact spot: a pro's location is often their home.
    // The exact place is only shared with a customer once a booking is confirmed.
    latitude: u.latitude != null ? Math.round(u.latitude * 100) / 100 : null, longitude: u.longitude != null ? Math.round(u.longitude * 100) / 100 : null,
    availability: u.availability && u.availability.length ? u.availability : ['Morning (8–12pm)', 'Afternoon (12–5pm)', 'Evening (5–8pm)'],
    pricingModel: u.pricingModel || 'hourly',
    // v141: how this pro charges, and what their card shows
    pricing: (() => { const p = require('../pricing').pricingOf(u); return { unit: p.unit, rate: p.rate, from: p.from, minUnits: p.minUnits, offers: p.offers, list: p.list.map(x => ({ id: x.id, name: x.name, price: x.price, note: x.note || '' })) }; })(),
    priceLabel: require('../pricing').priceLabel(u),
    // v141: a driver approved for passenger rides, with their fares
    rideDriver: u.rideDriver && u.rideDriver.status === 'approved' ? { vehicle: u.rideDriver.vehicle, baseFee: Number((u.rideDriver.rates || {}).baseFee) || null, perKm: Number((u.rideDriver.rates || {}).perKm) || null } : null,
    plan: u.plan || 'starter',
    profilePhotoUrl: u.profilePhotoUrl || null,
    businessName: u.businessName || null,
    acceptingBookings: u.acceptingBookings !== false,
    serviceRadiusMiles: u.serviceRadiusMiles != null ? u.serviceRadiusMiles : null,
    // v91: a new pro (fewer than five completed jobs) is shown as "New on
    // Trothen", not as a number, so the number is not sent to the public.
    trustScore: (u.trustScore != null && u.trustScoreProvisional !== true) ? u.trustScore : null,
    isNewPro: u.trustScoreProvisional === true || u.trustScore == null,
    // Only a yes/no, so a profile can say "two-step sign-in turned on" truthfully.
    twoFactorEnabled: u.twoFactorEnabled === true,
    // v105: every kind of work this pro can be found under (the main one
    // first), and the NAME of their store if it is open. Goods and prices
    // are never sent here; they are only shown inside the store.
    skills: proStore.approvedSkills(u),
    store: proStore.publicStore(u),
  };
}

// Parses a customer-entered budget string like "$80-150", "$80 - $150", or
// "$120" into a single representative amount. Previously this stripped all
// non-digit characters and parsed the result as one number, which turned a
// range like "$80-150" into 80150 — fixed to take the first number in the
// string (a sensible starting quote) instead.
function parseBudgetAmount(budget, fallback = 100) {
  if (!budget) return fallback;
  const match = String(budget).match(/\d+/);
  if (!match) return fallback;
  const n = parseInt(match[0], 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// GET /api/categories — public directory of active categories with real,
// live counts of verified providers in each (no auth required; this powers
// the marketing homepage and the full "Browse Categories" page).
// v135: ?country=…&city=… gives the categories offered in that country, each
// with how many pros customers can find there and in that city. Without a
// country, every active category with its worldwide count (the homepage).
router.get('/categories', async (req, res) => {
  const { groupFor, offeredIn, sameText } = require('../category-groups');
  const country = typeof req.query.country === 'string' ? req.query.country.trim().slice(0, 80) : '';
  const city = typeof req.query.city === 'string' ? req.query.city.trim().slice(0, 80) : '';
  const categories = (await db.filter('categories', c => c.active)).filter(c => offeredIn(c, country));
  const listed = await db.filter('users', u => isListedPro(u));
  const withCounts = categories.map(c => {
    const pros = listed.filter(u => proStore.hasSkill(u, c.name)); // v105: counts extra skills too; v133: only pros customers can find
    const out = { id: c.id, name: c.name, icon: c.icon || '🛠️', group: groupFor(c.name), proCount: pros.length };
    if (country) {
      const inCountry = pros.filter(u => sameText(u.country, country));
      out.countryCount = inCountry.length;
      if (city) out.cityCount = inCountry.filter(u => sameText(u.city, city)).length;
    }
    return out;
  });
  res.json({ categories: withCounts, country: country || null });
});

// GET /api/popular-projects — real categories, ranked by real provider
// coverage (the most honest available "popular" signal — actual bookings
// data is still thin in a young marketplace, but provider count never
// lies about which categories are genuinely active right now). "Starting
// at $X" is computed live from real provider rates, not a marketing
// number someone typed in once and forgot to update — it's the lowest
// hourly rate among verified, active providers actually in that category.
// A category with no providers yet is simply left out, rather than
// showing a fabricated or zero price.
router.get('/popular-projects', async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 8, 20);
  const [categories, providers, images] = await Promise.all([
    db.filter('categories', c => c.active),
    db.filter('users', u => isListedPro(u) && u.acceptingBookings !== false), // v133: only pros customers can find
    db.all('categoryImages'),
  ]);
  const imageByCategory = new Map(images.map(img => [img.categoryId, img.url]));

  const withData = categories.map(c => {
    const inCategory = providers.filter(p => p.category === c.name && typeof p.price === 'number');
    const startingAt = inCategory.length ? Math.min(...inCategory.map(p => p.price)) : null;
    return {
      id: c.id,
      name: c.name,
      icon: c.icon || '🛠️',
      proCount: inCategory.length,
      startingAt,
      imageUrl: imageByCategory.get(c.id) || null,
    };
  })
  .filter(c => c.proCount > 0) // an empty category has nothing real to show yet
  .sort((a, b) => b.proCount - a.proCount)
  .slice(0, limit);

  res.json({ projects: withData });
});

// GET /api/cities — public, name+country only (no admin details — that
// stays behind /admin/cities). Cities here are ones with a dedicated
// regional admin assigned — a real, valuable feature, but no longer a
// requirement for signup (see /api/geo below): a customer or provider can
// select any real country + state/region even if no city there has its own
// admin yet, and simply falls under the super admin's oversight until one
// is assigned.
router.get('/cities', async (req, res) => {
  const cities = await db.all('cities');
  res.json({ cities: cities.map(c => ({ name: c.name, country: c.country })) });
});

// GET /api/geo — the real, full geographic reference data: every country,
// and (for the countries with real subdivision data) their actual
// states/provinces/regions. This is what powers the signup form's
// Country → State/Region dropdowns, and what the AI matching engine uses to
// expand a search outward (city → state → country) when nothing is found
// in the customer's exact city. City itself stays free text — a full
// worldwide city database would be tens of thousands of entries and
// unusable as a dropdown; country + state is the real, bounded, well-known
// dataset that scales.
// GET /api/platform-stats — real, computed numbers for the homepage hero
// (verified pro count, completed jobs, average rating). Public — this is
// marketing-page data, not anything sensitive — and genuinely derived from
// the database rather than being hardcoded copy.
router.get('/platform-stats', async (req, res) => {
  const verifiedPros = await db.filter('users', u => u.role === 'provider' && u.verified);
  const completedContracts = await db.filter('contracts', c => c.status === 'completed');
  const ratedPros = verifiedPros.filter(p => p.rating && p.rating > 0);
  const avgRating = ratedPros.length
    ? Math.round((ratedPros.reduce((s, p) => s + p.rating, 0) / ratedPros.length) * 10) / 10
    : null;
  res.json({
    verifiedProsCount: verifiedPros.length,
    jobsCompletedCount: completedContracts.length,
    averageRating: avgRating,
  });
});

// GET /api/plan-pricing?country=Nigeria — real plan pricing for the
// pricing page, signup flow, and a provider's own plan-selection screen.
// Always returns both the local-currency figure and its USD equivalent
// side by side, whether the local figure is a regional admin's explicit
// override or an automatic conversion of the super admin's USD base price
// — so a visitor (or an admin deciding whether to set an override) can
// always compare the two. No country given (or an unrecognized one) falls
// back to USD.
router.get('/plan-pricing', async (req, res) => {
  const country = req.query.country || 'United States';
  const [baseRows, overrideRows, rateRows] = await Promise.all([
    db.all('planPricingBase'),
    db.all('planPricingOverrides'),
    db.all('exchangeRates'),
  ]);
  // v78: the real commission for each plan (the same numbers payouts use)
  // and whether the monthly fee is actually being charged yet.
  const { commissionRateForPlan } = require('../commission');
  const plans = effectivePlanPricing(country, { baseRows, overrideRows, rateRows })
    .map(p => ({ ...p, commissionPercent: Math.round(commissionRateForPlan(p.plan) * 1000) / 10 }));
  const billing = await require('../plan-billing').getState();
  res.json({ country, plans, billing: { active: billing.active, beginsAt: billing.active ? billing.beginsAt : null } });
});

// GET /api/support-contact — public, no auth: the real WhatsApp/phone
// numbers behind the homepage support chat's "Chat with us" / "Call"
// links. Optional ?city= returns that region's own number if a regional
// admin has set one, falling back to the platform-wide number otherwise.
// Ships with an obviously-fake placeholder until a real number is set
// anywhere in the chain — isPlaceholder tells the frontend whether what
// it's showing is still that placeholder, so it can be honest about it
// rather than silently presenting a fake number as real.
router.get('/support-contact', async (req, res) => {
  const { getSetting, DEFAULTS, resolveContactCategory, SUPPORT_CATEGORIES } = require('../platform-settings');
  const global = await getSetting('supportContact');
  const city = (req.query.city || '').trim();
  const category = (req.query.category || '').trim();
  const categoryArg = SUPPORT_CATEGORIES.includes(category) ? category : null;
  if (city) {
    const regionalContacts = (await getSetting('regionalSupportContacts')) || {};
    const own = regionalContacts[city];
    if (own) return res.json({ ...resolveContactCategory(own, categoryArg), categories: own.categories || {}, isPlaceholder: false, region: city, category: categoryArg });
  }
  res.json({ ...resolveContactCategory(global, categoryArg), categories: global.categories || {}, isPlaceholder: global.whatsapp === DEFAULTS.supportContact.whatsapp, region: null, category: categoryArg });
});

// GET /api/footer — public, no auth: every visitor, signed in or not,
// needs this for the page footer. Read-only here on purpose; changing it
// is admin.routes.js's PATCH /admin/settings/footer (super admin only).
router.get('/footer', async (req, res) => {
  const { getSetting } = require('../platform-settings');
  require('../platform-settings').publicSupportEmail().catch(() => {}); // v95: keeps the address used in PDF footers fresh
  res.json({ footer: await getSetting('footerInfo') });
});

// GET /api/homepage-content — public, no auth: the real, current homepage
// copy (hero headline pieces, rotating word list, subheadline, mission
// section). Editable in Settings → Platform Settings (super admin).
// GET /api/content-overrides — public: front-page wording the super admin
// has changed (English only). An empty object means nothing's changed.
router.get('/content-overrides', async (req, res) => {
  const { getSetting } = require('../platform-settings');
  const overrides = await getSetting('contentOverrides');
  res.set('Cache-Control', 'no-cache');
  res.json({ overrides: overrides && typeof overrides === 'object' ? overrides : {} });
});

router.get('/homepage-content', async (req, res) => {
  const { getSetting, DEFAULTS } = require('../platform-settings');
  const content = await getSetting('homepageContent');
  // isCustomized tells the frontend whether this is genuinely admin-
  // written text (which has no translation, so stays exactly as typed
  // in every language) or still the untouched default copy (which DOES
  // have real per-language translations — see CATEGORY_TRANSLATIONS'
  // sibling, the hero_prefix/hero_suffix/etc. keys in I18N). A simple
  // deep-equality check against the built-in default is enough here —
  // there's no real case where someone deliberately re-saves the exact
  // default text and expects it to stop translating.
  const isCustomized = JSON.stringify(content) !== JSON.stringify(DEFAULTS.homepageContent);
  // Item: genuinely connected to the real Countries admin panel now —
  // this is Walter's actual, real, explicit correction: a separate,
  // manually-typed "Featured Countries" text field could drift out of
  // sync with what's really configured, which is exactly the bug he
  // caught. There's no separate setting to edit anymore — this always
  // reflects whichever countries are actually toggled to "live" in
  // Admin → Locations & Countries, live, every time this loads. Editing
  // this line now means editing the real thing, not a duplicate of it.
  const liveCountries = (await db.filter('countries', c => c.status === 'live')).map(c => c.name);
  // v216: which countries have rides switched on, so the home page shows the Rides tile only where they run
  const rideCountries = await getSetting('rideEnabledCountries');
  const sendCountries = await getSetting('sendEnabledCountries'); // v226: Delivery
  const servicesOff = await require('../send').servicesOff(); // v227: services switched off show "Coming soon"
  res.json({ ...content, featuredCountries: liveCountries, rideCountries: Array.isArray(rideCountries) ? rideCountries : [], sendCountries: Array.isArray(sendCountries) ? sendCountries : [], servicesOff, isCustomized });
});

// GET /api/about-us-content, /api/terms-of-service-customer-content,
// /api/terms-of-service-provider-content — public, no auth: these are
// real pages anyone can read, not admin-only data. Customer and Provider
// versions are genuinely separate documents, not one shared page —
// what each side actually agrees to is different enough (independent
// contractor status, commission structure, cancellation protection) that
// a single mixed document was doing neither side justice.
router.get('/about-us-content', async (req, res) => {
  const { getSetting } = require('../platform-settings');
  res.json({ content: await getSetting('aboutUsContent') });
});

// GET /api/platform-handbook — the real getting-started guide PDF, if
// one's actually been uploaded (see POST /admin/platform-handbook).
// Returns url: null rather than a 404 when nothing's been uploaded yet,
// so the frontend can simply not show the download link instead of
// treating it as an error.
router.get('/platform-handbook', async (req, res) => {
  const { getSetting } = require('../platform-settings');
  res.json({ url: (await getSetting('platformHandbookUrl')) || null });
});

// v76: the built-in terms carry a "Last updated: [set this date...]" note
// meant for the admin. Until a real date is typed in, that line is left
// out of what visitors see rather than shown to them as is.
const withoutDatePlaceholder = (text) => String(text || '').replace(/^Last updated: \[[^\]]*\]\s*\n+/m, '');
// v77: the built-in terms say how long ID files are kept. The number comes
// from the live setting, so the terms and the system can't drift apart.
const withRetention = async (text) => {
  const { getSetting } = require('../platform-settings');
  const days = Number(await getSetting('idDocumentRetentionDays'));
  const sentence = days > 0
    ? `The files are deleted ${days} days after your check is approved, rejected or replaced by a newer upload.`
    : 'The files are kept until Trothen deletes them.';
  return String(text || '').replace(/\{\{ID_RETENTION_SENTENCE\}\}/g, sentence);
};
// v95: the Terms and the Privacy Policy both show the ONE support email
// from Settings. With no address set, they point to the Contact Us page.
const withSupportEmail = async (text) => {
  const email = await require('../platform-settings').publicSupportEmail();
  return String(text || '').replace(/\{\{SUPPORT_EMAIL\}\}/g, email || 'use the Contact Us page on this site');
};

// GET /api/privacy-policy-content — v94: public. The retention period and
// the support email are filled in from live settings, so the policy can't
// say something different from what the system does.
router.get('/privacy-policy-content', async (req, res) => {
  const { getSetting } = require('../platform-settings');
  res.json({ content: await withSupportEmail(await withRetention(await getSetting('privacyPolicyContent'))) });
});

// GET /api/geo/place-search?q=Paynesville — v94: find a town, area or
// landmark by name so the "Choose on a map" picker can jump there. It asks
// OpenStreetMap's free search service from the server (not from the
// visitor's browser), one question a second at most, and remembers answers
// for a day, which is what that service asks of the sites that use it.
// If the service can't be reached, the picker still works: the person
// just moves the map by hand.
const PLACE_SEARCH_URL = process.env.PLACE_SEARCH_URL || 'https://nominatim.openstreetmap.org/search';
const placeCache = new Map();
let placeQueue = Promise.resolve();
let lastPlaceCallAt = 0;
const placeSearchLimiter = require('express-rate-limit')({
  windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many searches in a row. Wait a moment, or move the map by hand.' },
});
// v148: "Are you ready?" for the person signed in (src/readiness.js), for one action or all.
router.get('/me/readiness', requireAuth, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  if (!me) return res.status(404).json({ error: 'Account not found' });
  const action = typeof req.query.action === 'string' && /^[a-zA-Z]{2,20}$/.test(req.query.action) ? req.query.action : null;
  res.json(await require('../readiness').forAction(me, action));
});
// v148: which map pictures the app uses, in one place for every map.
//  - MAPBOX_TOKEN set: Mapbox streets and satellite (allowed for a business
//    app; the free tier covers a young app).
//  - or MAP_TILE_URL (+ MAP_TILE_ATTRIBUTION) for any other provider;
//  - otherwise OpenStreetMap's own tiles, with a satellite view from Esri.
// GET /api/geo/map-credit?zoom=&n=&s=&e=&w= — v166: Google's copyright line for the part of the map shown.
// v194: public (the map's copyright line), so it is throttled and checked: nobody can make Trothen call
// Google thousands of times by asking for made-up map views.
const mapCreditLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many map requests. Please wait a moment.' } });
router.get('/geo/map-credit', mapCreditLimiter, async (req, res) => {
  const q = req.query, nums = ['zoom', 'n', 's', 'e', 'w'].map(k => Number(q[k]));
  if (nums.some(n => !Number.isFinite(n))) return res.status(400).json({ error: 'Bad map view' });
  const [z, n, so, ea, we] = nums;
  if (z < 0 || z > 22 || Math.abs(n) > 90 || Math.abs(so) > 90 || Math.abs(ea) > 180 || Math.abs(we) > 180 || n < so) return res.status(400).json({ error: 'Bad map view' });
  const text = await require('../google-maps').viewportCredit(Math.round(nums[0]), ...nums.slice(1));
  res.set('Cache-Control', 'public, max-age=3600');
  res.json({ credit: text || '' });
});
router.get('/geo/map-config', async (req, res) => {
  // v166: Google's map pictures when Google Maps Platform is set up (GOOGLE_MAPS_API_KEY).
  try {
    const g = await require('../google-maps').mapLayers();
    if (g) {
      const osmFallback = { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' };
      res.set('Cache-Control', 'private, max-age=3600');
      return res.json({ provider: 'google', street: g.street, satellite: g.satellite || g.street, quiet: g.quiet || g.street, fallback: osmFallback, routing: true });
    }
  } catch (e) { /* the maps below */ }
  const mb = (process.env.MAPBOX_TOKEN || '').trim();
  const mbLayer = (style) => ({ url: `https://api.mapbox.com/styles/v1/mapbox/${style}/tiles/{z}/{x}/{y}?access_token=${encodeURIComponent(mb)}`, tileSize: 512, zoomOffset: -1, maxZoom: 20, attribution: '&copy; <a href="https://www.mapbox.com/about/maps/" target="_blank" rel="noopener">Mapbox</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' });
  const osm = { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' };
  const street = mb ? mbLayer('streets-v12') : process.env.MAP_TILE_URL ? { url: process.env.MAP_TILE_URL, maxZoom: 19, attribution: process.env.MAP_TILE_ATTRIBUTION || osm.attribution } : osm;
  const satellite = mb ? mbLayer('satellite-streets-v12') : {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', maxZoom: 19, maxNativeZoom: 18,
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
    labels: { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', maxZoom: 19, maxNativeZoom: 18 },
  };
  res.set('Cache-Control', 'public, max-age=3600');
  // v193: the quiet street map for rides and deliveries (see google-maps.js). Mapbox has its own light
  // style; MAP_TILE_URL_QUIET can name another provider's; otherwise the usual streets, shown in soft greys.
  const quiet = mb ? mbLayer('streets-v12') : process.env.MAP_TILE_URL_QUIET ? { url: process.env.MAP_TILE_URL_QUIET, maxZoom: 19, attribution: process.env.MAP_TILE_ATTRIBUTION || osm.attribution } : { ...street }; // v199: in colour (was grey: Mapbox light-v11, or the streets in grey)
  res.json({ provider: mb ? 'mapbox' : process.env.MAP_TILE_URL ? 'custom' : 'openstreetmap', street, satellite, quiet, fallback: osm, routing: require('../road-route').routingOn() });
});
// v148: the road between two points, to draw on the map.
const routeLimiter = require('express-rate-limit')({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many route requests. Please wait a moment.' } });
router.get('/geo/route', requireAuth, routeLimiter, async (req, res) => {
  const q = req.query || {};
  const a = { latitude: Number(q.fromLat), longitude: Number(q.fromLng) }, b = { latitude: Number(q.toLat), longitude: Number(q.toLng) };
  const okPt = (p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude) && Math.abs(p.latitude) <= 90 && Math.abs(p.longitude) <= 180 && !(p.latitude === 0 && p.longitude === 0);
  if (!okPt(a) || !okPt(b)) return res.status(400).json({ error: 'Two valid points are needed.' });
  const { routeShape, estimate } = require('../road-route');
  const shape = await routeShape(a, b);
  if (shape) return res.json({ source: 'road', points: shape.points, km: shape.km, minutes: shape.carMinutes });
  const est = estimate(a, b, String(q.vehicle || 'car'));
  res.json({ source: 'straight', points: [[a.latitude, a.longitude], [b.latitude, b.longitude]], km: est.km, minutes: est.minutes });
});
// GET /api/geo/place-name?lat=6.3&lng=-10.8 — v166: a pin in words (its
// street address, and the nearest well-known place), for the booking screen
// and the courier's card. See src/place-name.js.
const placeNameLimiter = require('express-rate-limit')({ windowMs: 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many lookups in a row. Please wait a moment.' } });
router.get('/geo/place-name', requireAuth, placeNameLimiter, async (req, res) => {
  const pin = { latitude: Number(req.query.lat), longitude: Number(req.query.lng) };
  const pn = require('../place-name');
  if (!pn.okPin(pin)) return res.status(400).json({ error: 'A valid point is needed.' });
  const words = await pn.describe(pin);
  if (!words) return res.status(502).json({ error: 'The address lookup isn\'t available right now.' });
  res.set('Cache-Control', 'private, max-age=86400');
  res.json({ address: words.address, near: words.near });
});
router.get('/geo/place-search', requireAuth, placeSearchLimiter, async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2 || q.length > 80) return res.status(400).json({ error: 'Type at least 2 letters of a place name' });
  const me = await db.find('users', u => u.id === req.user.sub);
  const country = me && me.country ? me.country : '';
  const key = (q + '|' + country).toLowerCase();
  // v147: Trothen's own list of known places (Admin → Rides → Places) comes
  // first: free map search knows few Liberian landmarks.
  const own = (await require('../places').search(country, q, 5)).map(p => ({ name: [p.name, p.area, country].filter(Boolean).join(', '), latitude: p.latitude, longitude: p.longitude, trothen: true }));
  const withOwn = (list) => [...own, ...list.filter(x => !own.some(o => Math.abs(o.latitude - x.latitude) < 0.0005 && Math.abs(o.longitude - x.longitude) < 0.0005))].slice(0, 8);
  const hit = placeCache.get(key);
  if (hit && Date.now() - hit.at < 24 * 60 * 60 * 1000) return res.json({ places: withOwn(hit.places), cached: true });
  // v166: Google's places first, when Google Maps Platform is set up (it knows far more Liberian places).
  try {
    const g = require('../google-maps');
    if (g.on()) {
      const cc = require('../place-name').countryCode(country);
      const near = me && Number.isFinite(me.latitude) && Number.isFinite(me.longitude) ? { latitude: me.latitude, longitude: me.longitude } : null;
      const found = await g.searchPlaces(country ? q + ', ' + country : q, cc, near);
      if (found && found.length) { placeCache.set(key, { at: Date.now(), places: found }); return res.json({ places: withOwn(found), source: 'google' }); }
    }
  } catch (e) { /* the free map search below */ }
  const run = async () => {
    const wait = 1100 - (Date.now() - lastPlaceCallAt);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastPlaceCallAt = Date.now();
    // v166: only places in the person's own country. Searching a name like
    // "Matadi" from Liberia could otherwise offer Matadi in DR Congo.
    const cc = require('../place-name').countryCode(country);
    const url = PLACE_SEARCH_URL + '?format=jsonv2&limit=5' + (cc ? '&countrycodes=' + cc.toLowerCase() : '') + '&q=' + encodeURIComponent(country ? q + ', ' + country : q);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Trothen/1.0 (trothenpro.com; job location picker)', 'Accept-Language': 'en' } });
      if (!r.ok) throw new Error('search service answered ' + r.status);
      const rows = await r.json();
      return (Array.isArray(rows) ? rows : []).map(x => ({
        name: String(x.display_name || x.name || '').slice(0, 140),
        latitude: Math.round(parseFloat(x.lat) * 1e6) / 1e6,
        longitude: Math.round(parseFloat(x.lon) * 1e6) / 1e6,
      })).filter(x => x.name && Number.isFinite(x.latitude) && Number.isFinite(x.longitude)).slice(0, 5);
    } finally { clearTimeout(timer); }
  };
  try {
    const job = placeQueue.then(run, run);
    placeQueue = job.catch(() => {});
    const places = await job;
    if (placeCache.size > 2000) placeCache.clear();
    placeCache.set(key, { at: Date.now(), places });
    res.json({ places: withOwn(places) });
  } catch (e) {
    if (own.length) return res.json({ places: own }); // v147: the map search is down, Trothen's places still work
    res.status(502).json({ error: 'Place search isn\'t available right now. You can still move the map by hand.' });
  }
});

router.get('/terms-of-service-customer-content', async (req, res) => {
  const { getSetting } = require('../platform-settings');
  res.json({ content: await withSupportEmail(await withRetention(withoutDatePlaceholder(await getSetting('termsOfServiceCustomerContent')))) });
});

router.get('/terms-of-service-provider-content', async (req, res) => {
  const { getSetting } = require('../platform-settings');
  res.json({ content: await withSupportEmail(await withRetention(withoutDatePlaceholder(await getSetting('termsOfServiceProviderContent')))) });
});

// GET /api/homepage-images — public, no auth: the real uploaded photo (if
// any) for each homepage slot. A slot with no image simply isn't in the
// response, so the frontend falls back to its existing icon/gradient look
// — never a broken image.
router.get('/homepage-images', async (req, res) => {
  const images = await db.all('homepageImages');
  const bySlot = {};
  for (const img of images) bySlot[img.slot] = img.url;
  res.json(bySlot);
});

// GET /api/live-ads?city=Atlanta — the one currently-live paid ad slot for
// this city, if any (city-specific ads take priority over a platform-wide
// one). Public, no auth — this is what powers the real "Advertise Here"
// banner slide on the homepage. Returns { ad: null } when nothing is live
// for this city, so the frontend falls back to the generic pitch slide.
// GET /api/showcase — real reviews and real work photos for the front
// page. Only from providers who are verified and have a profile photo
// (the same rule as the public directory). Reviewer names are shortened
// to first name + last initial. Each list comes back empty until there's
// enough real material to fill it (3 reviews, 4 photos), so the front
// page never shows a half-empty wall.
function showcaseShortName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'A customer';
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
}
router.get('/showcase', async (req, res) => {
  const pros = await db.filter('users', u => isListedPro(u));
  const byId = new Map(pros.map(p => [p.id, p]));
  const proInfo = p => ({ id: p.id, name: p.name, category: p.category, role: p.providerRole || null, profilePhotoUrl: p.profilePhotoUrl || null, initials: p.initials || null, color: p.color || null });
  const newestFirst = (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''));

  let reviews = (await db.filter('reviews', r => byId.has(r.providerId) && Number(r.stars) >= 4 && typeof r.text === 'string' && r.text.trim().length >= 12))
    .sort(newestFirst).slice(0, 24)
    .map(r => ({ id: r.id, stars: Number(r.stars), text: r.text.trim().slice(0, 280), authorName: showcaseShortName(r.authorName), createdAt: r.createdAt, provider: proInfo(byId.get(r.providerId)) }));
  if (reviews.length < 3) reviews = [];

  let photos = (await db.filter('portfolioPhotos', ph => byId.has(ph.providerId) && /\.(jpe?g|png|webp|gif)$/i.test(ph.url || '')))
    .sort(newestFirst).slice(0, 24)
    .map(ph => ({ id: ph.id, url: ph.url, provider: proInfo(byId.get(ph.providerId)) }));
  if (photos.length < 4) photos = [];

  res.json({ reviews, photos });
});

router.get('/live-ads', async (req, res) => {
  // v107: every live ad takes its turn, city ads reach visitors who aren't
  // signed in, and ads end when their time is up (see src/ads.js).
  // v212: ?placement=home or market asks for the ads with a picture or video placed there.
  const placement = typeof req.query.placement === 'string' && require('../ad-media').PLACEMENTS.includes(req.query.placement) ? req.query.placement : null;
  const ads = await require('../ads').adsForVisitor({ city: typeof req.query.city === 'string' ? req.query.city : null, country: typeof req.query.country === 'string' ? req.query.country : null, placement });
  res.set('Cache-Control', 'no-store');
  res.json({ ads, ad: ads[0] || null });
});

// v107: counting. When an ad is shown on someone's screen, and when its
// button is pressed. No visitor details are kept, only the totals.
const adCountLimiter = rateLimit({ windowMs: 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests' } });
// v212: and, for a video, when it starts playing and when it is watched to the end.
router.post('/live-ads/:id/:what(seen|click|play|complete)', adCountLimiter, async (req, res) => {
  const ad = await db.find('advertisingInquiries', a => a.id === req.params.id);
  if (ad && require('../ads').isRunning(ad)) {
    const field = ({ click: 'clicks', seen: 'views', play: 'plays', complete: 'completes' })[req.params.what];
    await db.update('advertisingInquiries', ad.id, { [field]: (ad[field] || 0) + 1 });
  }
  res.json({ ok: true });
});

// v212: "Report this ad". Anyone can send one; the reason is kept with the
// ad (the last 50), the admins who can act on ads are told, and nothing
// about the person reporting is kept.
const adReportLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false, message: { error: 'You have sent several reports already. Thank you: we will look at them.' } });
const AD_REPORT_REASONS = { misleading: 'Misleading or false', offensive: 'Offensive', scam: 'Looks like a scam', other: 'Something else' };
router.post('/live-ads/:id/report', adReportLimiter, async (req, res) => {
  const ad = await db.find('advertisingInquiries', a => a.id === req.params.id);
  if (!ad || !require('../ads').isRunning(ad)) return res.status(404).json({ error: 'This ad is no longer showing.' });
  const reason = AD_REPORT_REASONS[String((req.body || {}).reason || '')] ? String(req.body.reason) : 'other';
  const note = String((req.body || {}).note || '').trim().slice(0, 300);
  const reports = [...(Array.isArray(ad.reports) ? ad.reports : []), { reason, note, at: new Date().toISOString() }].slice(-50);
  await db.update('advertisingInquiries', ad.id, { reports, reportCount: (ad.reportCount || 0) + 1 });
  try {
    const { notify } = require('../notify');
    const admins = await db.filter('users', u => u.role === 'admin' && u.isSuperAdmin && u.active !== false);
    for (const a of admins) await notify(a.id, '🚩', `An ad was reported (${AD_REPORT_REASONS[reason]}): "${ad.displayHeadline || ad.companyName}". It has been reported ${(ad.reportCount || 0) + 1} time${(ad.reportCount || 0) ? 's' : ''}.`, null, { section: 'advertising' });
  } catch (e) { /* the report is kept even if a notice fails */ }
  res.json({ ok: true });
});

// GET /api/org-invites/:code — public, no auth: lets the signup page (or
// anyone with the link) confirm a code is real before asking someone to
// fill out a whole signup form. Deliberately returns only the org name,
// nothing else about the account (commission rate, billing contact, etc.
// stay admin-only).
router.get('/org-invites/:code', async (req, res) => {
  const code = (req.params.code || '').trim().toUpperCase();
  const invite = await db.find('organizationInvites', i => i.code === code);
  if (!invite) return res.status(404).json({ valid: false, error: 'This invite link is invalid' });
  if (invite.status !== 'active') return res.status(400).json({ valid: false, error: 'This invite link has been revoked' });
  if (invite.expiresAt && new Date(invite.expiresAt) < new Date()) return res.status(400).json({ valid: false, error: 'This invite link has expired' });
  if (invite.maxUses != null && invite.usesCount >= invite.maxUses) return res.status(400).json({ valid: false, error: 'This invite link has reached its usage limit' });
  const org = await db.find('organizations', o => o.id === invite.organizationId);
  if (!org || org.status !== 'active') return res.status(400).json({ valid: false, error: 'This organization account is no longer active' });
  res.json({ valid: true, organizationName: org.name });
});

// POST /api/org-invites/:code/redeem — for a provider who ALREADY has an
// account (signed up before the org existed, or before they got the link)
// to join an organization's seats themselves, without an admin manually
// attaching them. Same validation as the signup-time path, just for an
// existing account instead of a brand-new one.
router.post('/org-invites/:code/redeem', requireAuth, requireRole('provider'), async (req, res) => {
  const code = (req.params.code || '').trim().toUpperCase();

  // Locking on the invite code itself (not the org id, which isn't known
  // yet at this point) closes the race for both checks below in one
  // step: two people redeeming the same link can't both pass the
  // maxUses check, and can't both pass the seat-limit check either.
  if (orgSeatLocks.has(code)) {
    return res.status(409).json({ error: 'This invite is being processed. Please try again in a moment.' });
  }
  orgSeatLocks.add(code);

  try {
    const provider = await db.find('users', u => u.id === req.user.sub);
    if (provider.organizationId) return res.status(400).json({ error: 'Your account already belongs to an organization' });
    const invite = await db.find('organizationInvites', i => i.code === code);
    if (!invite) return res.status(404).json({ error: 'This invite link is invalid' });
    if (invite.status !== 'active') return res.status(400).json({ error: 'This invite link has been revoked' });
    if (invite.expiresAt && new Date(invite.expiresAt) < new Date()) return res.status(400).json({ error: 'This invite link has expired' });
    if (invite.maxUses != null && invite.usesCount >= invite.maxUses) return res.status(400).json({ error: 'This invite link has reached its usage limit' });
    const org = await db.find('organizations', o => o.id === invite.organizationId);
    if (!org || org.status !== 'active') return res.status(400).json({ error: 'This organization account is no longer active' });
    if (org.seatLimit != null) {
      const currentSeats = (await db.filter('users', u => u.role === 'provider' && u.organizationId === org.id)).length;
      if (currentSeats >= org.seatLimit) return res.status(400).json({ error: `${org.name} is at its seat limit. Contact them to request more seats.` });
    }
    await db.update('users', provider.id, { organizationId: org.id });
    await db.update('organizationInvites', invite.id, { usesCount: invite.usesCount + 1 });
    res.json({ ok: true, organizationName: org.name });
  } finally {
    orgSeatLocks.delete(code);
  }
});

router.get('/geo', async (req, res) => {
  const liveCountries = (await db.filter('countries', c => c.status === 'live')).map(c => c.name);
  // Only actually-live countries are offered — matches the super admin's
  // real toggle in Categories & Countries, so turning a country off there
  // genuinely removes it from signup, not just from a marketing label.
  const countries = COUNTRIES.filter(c => liveCountries.includes(c));
  const statesByCountry = {};
  const dialCodeByCountry = {};
  for (const c of countries) {
    statesByCountry[c] = statesForCountry(c);
    dialCodeByCountry[c] = dialCodeForCountry(c);
  }
  const noPostalCodeCountries = countries.filter(c => postalCodeIsOptionalFor(c));
  // v167: each country's address format (what its regions are called, whether
  // a postal code is used) and its main cities, so the form fits the country.
  const { formatFor } = require('../address-format');
  const { CITIES_BY_STATE } = require('../geo-data');
  const addressFormats = {}, citiesByState = {};
  for (const c of countries) { addressFormats[c] = formatFor(c); if (CITIES_BY_STATE[c]) citiesByState[c] = CITIES_BY_STATE[c]; }
  res.json({ countries, statesByCountry, noPostalCodeCountries, dialCodeByCountry, addressFormats, citiesByState });
});

// GET /api/currency/mine — the signed-in user's real local currency, plus a
// live conversion preview for a given USD amount. Used to show "pay in
// local currency or USD" at the moment of actually paying or requesting a
// payout, not to change how prices are quoted elsewhere in the app.
router.get('/currency/mine', requireAuth, async (req, res) => {
  const user = await db.find('users', u => u.id === req.user.sub);
  const currency = currencyForCountry(user ? user.country : 'United States');
  const amount = parseFloat(req.query.amount);
  const rate = currency.code !== 'USD' ? resolveRate(currency.code, await db.all('exchangeRates')) : null;
  const converted = (!isNaN(amount) && currency.code !== 'USD') ? convertFromUSD(amount, currency.code, rate) : null;
  res.json({
    currency,
    isUSD: currency.code === 'USD',
    convertedAmount: converted,
    exchangeRateNote: currency.code !== 'USD' ? 'Approximate test-mode exchange rate, not a live market rate' : null,
  });
});

// GET /api/providers?category=Plumbing&q=leak&city=Atlanta
// GET /api/providers/featured — for the homepage carousel. Only providers
// on a paid-up plan (Pro or Super Pro, v220: invoice paid) ever appear here — that's the actual
// perk of paying, not a cosmetic label. Super Pro providers are weighted
// 2x as likely to appear as Pro providers in any given rotation, matching
// the requested 4x/day vs 2x/day ratio: guaranteeing an exact literal count
// per calendar day would need real session/analytics tracking per visitor,
// which doesn't exist yet, so this implements the same relative emphasis
// (2:1) through weighted random rotation instead — proportionally correct,
// verifiable by anyone pulling this endpoint repeatedly, not a fixed fake
// schedule.
router.get('/providers/featured', async (req, res) => {
  const { country } = req.query;
  // v220: only pros whose Pro or Super Pro plan is actually paid up. Before,
  // every pro on the Pro tier was shown, and that tier is also earned for
  // free by doing good work (src/commission.js) while plan fees are not yet
  // charged, so pros who had paid nothing were promoted as paying ones.
  const paidUp = await require('../plan-billing').paidUpProviderIds();
  const paid = await db.filter('users', u => isListedPro(u) && ['pro', 'superpro'].includes(u.plan) && paidUp.has(u.id)); // v133: only pros customers can find

  // If we actually know the customer's country, showing a plumber from a
  // completely different one on their very first screen isn't a
  // "featured pro" — it's just confusing, and out of step with the real
  // country/GPS matching used everywhere else in this app. Prefer a
  // real, local selection first; only fall back to a general,
  // all-locations showcase if there genuinely isn't enough local data yet
  // — and say so plainly rather than silently mixing in unrelated pros.
  const MIN_FOR_LOCAL_SCOPE = 3;
  let pool = paid;
  let scope = 'mixed';
  if (country) {
    const local = paid.filter(p => p.country === country);
    if (local.length >= MIN_FOR_LOCAL_SCOPE) {
      pool = local;
      scope = 'country';
    }
  }

  const weighted = [];
  for (const p of pool) {
    const weight = p.plan === 'superpro' ? 2 : 1;
    for (let i = 0; i < weight; i++) weighted.push(p);
  }
  // Shuffle (Fisher-Yates) so repeated calls don't always return the same
  // order, then de-duplicate back down to unique providers for display,
  // preserving the shuffled (weighted) order.
  for (let i = weighted.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [weighted[i], weighted[j]] = [weighted[j], weighted[i]];
  }
  const seen = new Set();
  const ordered = [];
  for (const p of weighted) {
    if (!seen.has(p.id)) { seen.add(p.id); ordered.push(p); }
  }
  res.json({ providers: ordered.map(publicProvider), scope });
});

router.get('/providers', async (req, res) => {
  const { category, q, city, state, country, lat, lng } = req.query;
  const customerLat = lat !== undefined ? parseFloat(lat) : null;
  const customerLng = lng !== undefined ? parseFloat(lng) : null;
  // Only verified providers appear in the public directory — showing an
  // unverified provider here (even briefly, while their documents are in
  // review) would contradict the "Fully Verified" promise shown on the
  // marketing page and profile badges. Also requires a real profile
  // picture (item 6 / Mandatory Profile Picture) — a verified provider
  // with no photo yet isn't "fully active" for discovery purposes; they
  // still have a working account and can add one in Settings any time.
  let providers = await db.filter('users', u => isListedPro(u)); // v133: the shared rule in src/listing.js
  if (category) providers = providers.filter(p => proStore.hasSkill(p, category)); // v105: main skill or an approved extra one
  if (q) {
    const needle = q.toLowerCase();
    // Item 2 / search strengthening: plain substring matching alone missed
    // very natural queries like "plumber" against the category "Plumbing"
    // — see src/search-synonyms.js. A query that maps to a known category
    // also matches any provider in that category, on top of the existing
    // name/category/role/tag substring matching (never instead of it).
    const { categoriesForSearchTerm } = require('../search-synonyms');
    const synonymCategories = categoriesForSearchTerm(needle);
    providers = providers.filter(p =>
      p.name.toLowerCase().includes(needle) ||
      p.category.toLowerCase().includes(needle) ||
      (p.providerRole || '').toLowerCase().includes(needle) ||
      (p.tags || []).some(t => t.toLowerCase().includes(needle)) ||
      synonymCategories.includes(p.category) ||
      // v105: a carpenter who also does plumbing is found by "plumber" too
      proStore.approvedSkills(p).some(sk => sk.toLowerCase().includes(needle) || synonymCategories.includes(sk)) ||
      // v183: Trothen's search engine: typos ("plumbr", "electrishan"), plurals and other names ("braids")
      (() => { const r = SEARCH.score(q, [{ text: `${p.name} ${p.category} ${p.providerRole || ''} ${(p.tags || []).join(' ')} ${proStore.approvedSkills(p).join(' ')}` }]); return r.of > 0 && r.matched === r.of; })()
    );
  }

  // Geographic scope expands outward the same way job matching does: exact
  // city first, then the same state/region, then the whole country —
  // never crossing into another country automatically. Searching
  // "Philadelphia" with no results there should show nearby Pennsylvania
  // pros before giving up, not just come back empty. Country alone (with
  // no city) is a fully real, supported case on its own — someone
  // selecting just their country to browse shouldn't require a city too.
  let locationScope = 'none';
  let suggestedCountry = null;
  if (city || country) {
    let scoped = providers;
    if (city) {
      let cityMatches = scoped.filter(p => p.city && p.city.toLowerCase() === city.toLowerCase() && (!country || p.country === country));
      // v183: a small typo in the town ("Monrovai") still finds it
      if (!cityMatches.length) { const fc = SEARCH.fold(city); cityMatches = scoped.filter(p => p.city && (!country || p.country === country) && SEARCH.dist(SEARCH.fold(p.city), fc, fc.length >= 8 ? 2 : 1) <= (fc.length >= 8 ? 2 : fc.length >= 4 ? 1 : 0)); }
      if (cityMatches.length) { providers = cityMatches; locationScope = 'city'; }
    }
    if (locationScope === 'none' && city && state) {
      const stateMatches = scoped.filter(p => p.state && p.state.toLowerCase() === state.toLowerCase() && (!country || p.country === country));
      if (stateMatches.length) { providers = stateMatches; locationScope = 'state'; }
    }
    if (locationScope === 'none' && country) {
      const countryMatches = scoped.filter(p => p.country === country);
      if (countryMatches.length) {
        providers = countryMatches;
        locationScope = 'country';
      } else {
        // The real extreme case: nothing anywhere in the whole country.
        // Never silently substitute another country's results — offer
        // the nearest real alternative as an explicit, separate
        // suggestion the customer can choose to look at or ignore.
        providers = [];
        locationScope = 'country_empty';
        const otherCountryProviders = scoped.filter(p => p.country && p.country !== country);
        if (otherCountryProviders.length) {
          const { regionForCountry } = require('../region-map');
          const myRegion = regionForCountry(country);
          const counts = new Map();
          for (const p of otherCountryProviders) counts.set(p.country, (counts.get(p.country) || 0) + 1);
          // Prefer a country in the same real-world region first (a
          // customer in Liberia gets a genuinely useful suggestion —
          // another West African country with real providers — rather
          // than just whichever country happens to have the most total
          // sellers on the platform, which might be on the other side of
          // the world and no more relevant to them than a random guess).
          const sameRegionCandidates = myRegion
            ? [...counts.entries()].filter(([c]) => regionForCountry(c) === myRegion)
            : [];
          const ranked = sameRegionCandidates.length ? sameRegionCandidates : [...counts.entries()];
          suggestedCountry = ranked.sort((a, b) => b[1] - a[1])[0][0];
        }
      }
    } else if (locationScope === 'none') {
      providers = [];
    }
  }

  let finalProviders = providers.map(publicProvider);
  const { distanceInMiles, isValidCoordinate } = require('../geo-distance');
  if (isValidCoordinate(customerLat, customerLng)) {
    finalProviders = finalProviders.map(p => ({
      ...p,
      distanceMiles: isValidCoordinate(p.latitude, p.longitude)
        ? Math.round(distanceInMiles(customerLat, customerLng, p.latitude, p.longitude) * 10) / 10
        : null,
    }));
    // A provider's own service radius only ever excludes them here when
    // there's a real distance to compare it against — a provider who set
    // a radius but hasn't shared their live location, or a customer who
    // hasn't shared theirs, means there's nothing real to filter on, so
    // they're never silently hidden based on a distance nobody actually
    // knows.
    finalProviders = finalProviders.filter(p => p.distanceMiles == null || p.serviceRadiusMiles == null || p.distanceMiles <= p.serviceRadiusMiles);
    // Nearest real distance first; providers who haven't shared GPS yet
    // (distanceMiles is null) sort after everyone who has, but are still
    // shown — not sharing a precise location isn't a reason to hide
    // someone who otherwise matches on city/category.
    finalProviders.sort((a, b) => {
      if (a.distanceMiles == null && b.distanceMiles == null) return 0;
      if (a.distanceMiles == null) return 1;
      if (b.distanceMiles == null) return -1;
      return a.distanceMiles - b.distanceMiles;
    });
  }

  // v204: the closest (or best) PROVIDERS_MAX at most, with the full count. A public list returning
  // every pro in a country at once was slow on phones and an open door to copying the whole directory.
  const PROVIDERS_MAX = 150;
  res.json({ providers: finalProviders.slice(0, PROVIDERS_MAX), total: finalProviders.length, locationScope, suggestedCountry });
});

// GET /api/providers/:id  (profile page: includes reviews and portfolio photos)
router.get('/providers/:id', async (req, res) => {
  const p = await db.find('users', u => u.id === req.params.id && u.role === 'provider' && u.verified && u.active !== false && !u.closedAt); // v156: not a suspended or closed account
  if (!p) return res.status(404).json({ error: 'Provider not found' });
  const reviews = await db.filter('reviews', r => r.providerId === p.id);
  const portfolio = await db.filter('portfolioPhotos', ph => ph.providerId === p.id);
  res.json({ provider: publicProvider(p), reviews, portfolio });
});

// ---- Jobs & AI matching -----------------------------------------------------

// Item 9 / Provider Score & Job Access: replaced the old binary
// NEW_MATCH_TRUST_SCORE_FLOOR (a flat cutoff at 40 — either unlimited new
// matches or none at all) with a graduated weekly cap by score band (see
// weeklyJobAccessCapForScore in src/provider-score.js for the actual
// tiers and the reasoning behind them). isEligibleForNewMatch below is
// the real enforcement point — checked once per candidate when a job is
// posted, using each provider's real match count over the trailing 7
// days, not a calendar-week reset (a rolling window can't be gamed by
// timing a request around a fixed reset moment the way a fixed weekly
// boundary could).
async function weeklyMatchCountsForProviders(providerIds) {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const recentMatches = await db.filter('matches', m => providerIds.includes(m.providerId) && m.createdAt >= sevenDaysAgo);
  const counts = new Map();
  for (const m of recentMatches) counts.set(m.providerId, (counts.get(m.providerId) || 0) + 1);
  return counts;
}

// POST /api/jobs — customer posts a job, triggers AI matching immediately
const { requireCurrentTerms } = require('../terms'); // v81: agreement checked on the server too

// v92: where the job is, for places without street addresses.
// A job or booking can carry a GPS pin taken on the customer's phone at
// the job site, plus a landmark in their own words ("blue gate behind the
// Total station"). In much of Liberia there is no street address to type,
// so until now a pro had nothing to navigate by.
//   - The pin is { latitude, longitude, accuracyM }. accuracyM is how many
//     metres the phone said it could be off by; it is kept so nobody
//     treats a rough fix as exact.
//   - The exact pin and landmark are only given to the pro who is HIRED.
//     Pros who are merely matched to a job see a rounded distance, not
//     the spot.
function readJobLocation(body) {
  const out = { jobLocation: null, landmark: null, error: null };
  const loc = body && body.jobLocation;
  if (loc !== undefined && loc !== null) {
    const { isValidCoordinate } = require('../geo-distance');
    if (typeof loc !== 'object' || !isValidCoordinate(loc.latitude, loc.longitude)) { out.error = 'The location pin isn\'t a valid position. Please pin it again.'; return out; }
    if (loc.latitude === 0 && loc.longitude === 0) { out.error = 'The location pin isn\'t a valid position. Please pin it again.'; return out; }
    const acc = Number(loc.accuracyM);
    out.jobLocation = {
      latitude: Math.round(loc.latitude * 1e6) / 1e6,
      longitude: Math.round(loc.longitude * 1e6) / 1e6,
      accuracyM: Number.isFinite(acc) && acc > 0 && acc < 100000 ? Math.round(acc) : null,
      source: ['gps', 'typed', 'map'].includes(loc.source) ? loc.source : 'gps', // v94: 'map' = chosen on the map picker
      capturedAt: new Date().toISOString(),
    };
  }
  const lm = body && body.landmark;
  if (lm !== undefined && lm !== null && String(lm).trim() !== '') {
    if (typeof lm !== 'string' || lm.trim().length > 200) { out.error = 'The landmark note must be under 200 characters'; return out; }
    { const r = require('../validators').cleanText(lm, { label: 'The landmark', min: 3, max: 200 }); if (r.error) { out.error = r.error; return out; } } // v187: words, not symbols
    out.landmark = lm.trim();
  }
  return out;
}
router.post('/jobs', requireAuth, require('../send').serviceGate('services'), requireRole('customer'), requireCurrentTerms, (req, res, next) => jobPostLimiter(req, res, next), async (req, res) => {
  const customer = await db.find('users', u => u.id === req.user.sub);
  if (!customer || customer.verified !== true) {
    // v75: say what's actually needed. "code" lets the page open the
    // verify-now prompt instead of only showing a message.
    const openId = customer && await db.find('verifications', v => v.userId === customer.id && ['pending', 'review_required'].includes(v.status));
    if (openId) return res.status(403).json({ error: 'Your ID is being reviewed. You\'ll be able to post a job as soon as it\'s approved, usually within 48 hours.' });
    return res.status(403).json({ code: 'VERIFY_IDENTITY', error: 'Please verify your identity first. Upload a government ID in the Verification section, and you can post a job once it\'s been reviewed.' });
  }
  if (customer.onHold) {
    return res.status(403).json({ error: 'Your account is temporarily paused pending a quick review. You\'ll be able to post a job again shortly. Contact support if you need this resolved sooner.' });
  }
  let { category } = req.body || {}; // v134: may be corrected to the listed name below
  const { description, materialsOnHand, materialsCost, budget, payCurrency, photoUrls } = req.body || {};
  // v141: "Describe the job and ask for a price" from one pro's profile. The
  // job goes to that pro only, who answers with their price the usual way.
  let askedPro = null;
  if ((req.body || {}).forProviderId !== undefined) {
    askedPro = await db.find('users', u => u.id === req.body.forProviderId);
    if (!askedPro || !isListedPro(askedPro)) return res.status(404).json({ error: 'That pro isn\'t taking requests right now.' });
    if (askedPro.country !== customer.country) return res.status(400).json({ error: 'You can only ask pros in your own country for a price.' });
    if (askedPro.acceptingBookings === false) return res.status(400).json({ error: `${String(askedPro.name || 'This pro').split(' ')[0]} isn't taking new work right now.` });
    if (!category) category = askedPro.category;
    const open = await db.filter('jobs', j => j.customerId === customer.id && j.forProviderId === askedPro.id && j.status === 'open');
    if (open.length >= 3) return res.status(429).json({ error: 'You already have 3 price requests waiting with this pro. Wait for an answer, or cancel one.' });
  }
  const preferredDate = typeof (req.body || {}).preferredDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.preferredDate) ? req.body.preferredDate : null;
  const preferredTime = typeof (req.body || {}).preferredTime === 'string' ? req.body.preferredTime.trim().slice(0, 20) || null : null;
  if (preferredTime) { const why = require('../booking-rules').timeError(preferredTime, 'The time you would like'); if (why) return res.status(400).json({ error: why }); } // v187
  if ((req.body || {}).preferredDate) { const why = require('../validators').dateError(req.body.preferredDate, { label: 'The date you would like it done', notPast: true, maxYearsAhead: 1 }); if (why) return res.status(400).json({ error: why }); } // v187
  const jobWhere = readJobLocation(req.body); // v92
  if (jobWhere.error) return res.status(400).json({ error: jobWhere.error });
  // v128: a job must say where it is. Without a pin or at least a landmark,
  // the pro who takes it has nowhere to go (a direct booking already needed this).
  if (!jobWhere.jobLocation && !(jobWhere.landmark && jobWhere.landmark.length >= 5)) {
    return res.status(400).json({ code: 'WHERE_NEEDED', error: 'Tell the pro where the job is: pin your location, choose the spot on a map, or describe a landmark (at least 5 characters).' });
  }
  const errors = validate([
    ['category', isNonEmptyString(category, { min: 2, max: 60 }), 'Category is required'],
    ['description', isNonEmptyString(description, { min: 5, max: 500 }), 'Description must be between 5 and 500 characters'],
    ['description', typeof description !== 'string' || looksLikeRealText(description), 'Please describe the job in words so we can match you correctly'],
  ]);
  if (materialsOnHand && !isNonEmptyString(materialsOnHand, { max: 300 })) {
    return res.status(400).json({ error: 'What you already have must be under 300 characters' });
  }
  if (materialsCost !== undefined && materialsCost !== null && (typeof materialsCost !== 'number' || materialsCost < 0 || materialsCost > 100000)) {
    return res.status(400).json({ error: 'Materials cost must be a positive number, or left blank' });
  }
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  const prohibitedHit = findProhibitedContent(category, category) || findProhibitedContent(description, category);
  if (prohibitedHit) {
    return res.status(400).json({ error: `This can't be posted on Trothen: jobs involving ${prohibitedHit} are never permitted on the platform.` });
  }
  const validPhotoUrls = validateJobPhotoUrls(photoUrls);
  if (validPhotoUrls === null) return res.status(400).json({ error: 'Invalid photo. Please re-upload your photos and try again' });

  const activeCategories = (await db.filter('categories', c => c.active)).map(c => c.name);
  // v134: "Land Scaping" is Landscaping. Without this, a category typed a
  // little differently was treated as a new kind of work and matched no pros.
  const canonical = require('../search-synonyms').canonicalCategory(category, activeCategories);
  if (canonical) category = canonical;
  const isKnownCategory = activeCategories.includes(category);
  // v135: a category the super admin has switched off in this country (local
  // rules or licensing) can't be booked here.
  if (isKnownCategory) {
    const catRow = await db.find('categories', c => c.name === category);
    if (catRow && !require('../category-groups').offeredIn(catRow, customer.country)) {
      return res.status(400).json({ code: 'CATEGORY_NOT_OFFERED', error: `${category} isn't offered in ${customer.country} yet. Choose another kind of work.` });
    }
  }
  // A job in a category we don't currently list is still a real request —
  // rejecting it here would mean "sorry, we can't help you" the moment a
  // customer's actual need doesn't match our current catalog. It posts
  // normally; AI matching just won't find anyone yet (no provider is tagged
  // to a category that doesn't exist), and the super admin is notified so
  // real demand for a new category is visible instead of silently lost.
  if (budget && !isNonEmptyString(budget, { max: 40 })) {
    return res.status(400).json({ error: 'Budget must be under 40 characters' });
  }
  // v187: a budget has a number in it ("$50", "LD 5,000", "50-80"), never a minus sign or only words
  if (budget && (typeof budget !== 'string' || !/\d/.test(budget) || /(^|[^\d])-\s*\d/.test(budget.replace(/\d\s*-\s*\d/g, '0')) || !/^[\p{L}\p{N}\p{Sc}\s.,\-–/]+$/u.test(budget))) {
    return res.status(400).json({ error: 'Budget: write an amount, like 50, $50 or 50-80.' });
  }
  // v144: when, materials and a structured price (src/job-details.js)
  const details = await require('../job-details').readJobDetails(req.body, customer);
  if (details.error) return res.status(400).json({ error: details.error });

  const job = {
    id: `job_${nanoid(10)}`,
    customerId: req.user.sub,
    category, description: description.trim(), materialsOnHand: materialsOnHand ? materialsOnHand.trim() : null, materialsCost: materialsCost != null ? materialsCost : null, budget: budget ? budget.trim() : null,
    // Captured now, used later — escrow isn't actually funded until a
    // provider accepts the match, but the customer's currency preference is
    // set at the moment they post, not re-asked for later.
    payCurrency: payCurrency === 'local' ? 'local' : 'usd',
    payMethod: require('../customer-payments').cleanPayMethod((req.body || {}).payMethod), // v119: protected (escrow) or cash
    photoUrls: validPhotoUrls,
    jobLocation: jobWhere.jobLocation, // v92: GPS pin of the job site, if the customer gave one
    landmark: jobWhere.landmark,
    forProviderId: askedPro ? askedPro.id : null, // v141: a price request to one pro
    preferredDate, preferredTime, // v141: when the customer would like it done
    ...details.fields, // v144: when, materials, price (and the machine-readable budget), and when it closes
    status: 'open',
    createdAt: new Date().toISOString(),
  };
  // v119: a cash job must be allowed in the customer's country.
  if (job.payMethod === 'protected' && (await require('../customer-payments').optionsFor(customer.country)).protectedMode === 'none') return res.status(400).json({ code: 'PROTECTED_UNAVAILABLE', error: require('../customer-payments').noProtectedError().message }); // v125
  if (job.payMethod === 'cash' && !(await require('../customer-payments').optionsFor(customer.country)).cashJobs) return res.status(400).json({ code: 'CASH_OFF', error: 'Cash jobs aren\'t available in your country right now. Choose a protected payment.' });
  await db.insert('jobs', job);

  if (!isKnownCategory) {
    const superAdmins = await db.filter('users', u => u.role === 'admin' && u.isSuperAdmin);
    for (const admin of superAdmins) {
      await notify(admin.id, '📋', `A customer requested "${category}", not a current category. Consider adding it if you're seeing repeat demand.`, null, { section: 'categories' });
    }
  }

  // --- Matching (deterministic scoring stand-in for a real ranking model) ---
  // Every verified provider in the resolved geographic scope gets notified
  // and can respond — this used to cut the list down to the top 3 scored
  // candidates, which meant most verified providers never even saw a job
  // in their own category and city. Score = base 70 + rating weight +
  // experience weight + community-proximity boost + small deterministic
  // jitter derived from the job id (stable per job, varies across jobs).
  // It's still computed and returned so the customer can sort/see who's
  // the strongest fit among everyone who responds — it just no longer
  // decides who gets left out.
  //
  // Geographic scope expands outward in real stages, never skipping ahead
  // and never crossing into another country: try the customer's exact city
  // first; if nothing verified is found there, widen to the same
  // state/region; only if THAT comes up empty does it widen to the whole
  // country. A customer in Lagos is never matched to a provider in Abuja
  // over one in a different country, no matter how good that provider is.
  const inCategoryUnfiltered = await db.filter('users', u => isListedPro(u) && proStore.hasSkill(u, category)); // v105: main skill or an approved extra one
  const weeklyCounts = await weeklyMatchCountsForProviders(inCategoryUnfiltered.map(u => u.id));
  // Lazy require — provider-score.js requires this file back (for
  // LICENSED_TRADE_CATEGORIES/hasValidLicense), so a top-level require
  // here would be circular; every other cross-reference in this route
  // handler already follows the same lazy-require pattern.
  const { weeklyJobAccessCapForScore } = require('../provider-score');
  const allInCategory = inCategoryUnfiltered.filter(u => {
    const cap = weeklyJobAccessCapForScore(u.trustScore, u.trustScoreProvisional === true);
    if (cap === 0) return false; // suspended — 0-19 band
    if (cap === null) return true; // unlimited — 90+ band
    return (weeklyCounts.get(u.id) || 0) < cap;
  });

  let candidates = [];
  let matchScope = 'city';
  if (askedPro) {
    candidates = [askedPro];
    matchScope = 'asked';
  } else if (!customer) {
    candidates = allInCategory;
    matchScope = 'none';
  } else {
    candidates = allInCategory.filter(p => p.city && p.city.toLowerCase() === customer.city.toLowerCase() && p.country === customer.country);
    if (!candidates.length && customer.state) {
      candidates = allInCategory.filter(p => p.state && p.state.toLowerCase() === customer.state.toLowerCase() && p.country === customer.country);
      matchScope = 'state';
    }
    if (!candidates.length && customer.country) {
      candidates = allInCategory.filter(p => p.country === customer.country);
      matchScope = 'country';
    }
  }

  const scored = candidates.map(p => {
    const jitter = (parseInt(job.id.slice(-4), 36) % 7);
    const sameCommunity = customer && p.zipCode && customer.zipCode && p.zipCode === customer.zipCode;
    const communityBoost = sameCommunity ? 8 : 0;
    // The Trust Score (see src/provider-score.js) already measures
    // exactly what "intelligent matching" needs beyond raw rating —
    // reliability, cancellation behavior, response rate, job history —
    // so this reuses it directly instead of inventing a second, competing
    // definition of the same idea. Blended at a modest weight (up to +6)
    // rather than dominating the score: a provider's average customer
    // rating is still the primary signal, this just tips close calls
    // toward the more reliable provider. A provider with no trust score
    // computed yet (brand new account, before the first daily sweep runs)
    // is unaffected — this term is simply zero, not treated as a penalty.
    // v91: a new pro gets a middle placement boost (3 of 6): not buried,
    // but not ranked above pros with a proven high score either.
    const trustBoost = p.trustScoreProvisional === true ? 3 : (p.trustScore != null ? Math.round((Math.min(p.trustScore, 99) / 99) * 6) : 0);
    const score = Math.min(99, Math.round(70 + p.rating * 4 + Math.min(p.jobs, 300) / 30 + communityBoost + trustBoost + jitter));
    return { provider: p, score, sameCommunity };
  }).sort((a, b) => b.score - a.score);

  const matches = [];
  for (const { provider, score, sameCommunity } of scored) {
    const match = {
      id: `match_${nanoid(10)}`,
      jobId: job.id,
      providerId: provider.id,
      customerId: req.user.sub,
      score,
      sameCommunity,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    await db.insert('matches', match);
    if (askedPro) await notify(provider.id, '💬', `${String(customer.name || 'A customer').split(' ')[0]} asked you for a price: "${job.description.slice(0, 60)}${job.description.length > 60 ? '…' : ''}". Open it in Job Matches and send your price.`, 'newMatches', { section: 'matches' });
    else await notify(provider.id, '🎯', `New job match: ${job.description.slice(0, 50)}${job.description.length > 50 ? '…' : ''} (${score}% fit)`, 'newMatches', { section: 'matches' });
    matches.push({ ...match, provider: publicProvider(provider) });
  }

  // v159: no pro for it: the team hears where customers are waiting (src/job-backfill.js), and the job is sent to new pros as they become available
  if (!matches.length && !askedPro && customer) { try { await require('../job-backfill').noteUnmet(job, customer, Date.now()); } catch (e) { console.error('[jobs] unmet:', e.message); } }
  res.status(201).json({ job, matches, isKnownCategory, matchScope });
});

// GET /api/jobs/mine — customer's posted jobs
router.get('/jobs/mine', requireAuth, requireRole('customer'), async (req, res) => {
  const jobs = await db.filter('jobs', j => j.customerId === req.user.sub);
  // v136: how many pros have answered each open job and their best price,
  // so the job card shows it without opening "View Responses".
  const open = new Set(jobs.filter(j => j.status === 'open').map(j => j.id));
  const matches = open.size ? await db.filter('matches', m => open.has(m.jobId)) : [];
  const out = jobs.map(j => {
    if (!open.has(j.id)) return j;
    const answered = matches.filter(m => m.jobId === j.id && (m.status === 'interested' || (m.price != null && m.status !== 'declined' && m.status !== 'not_selected')));
    const prices = answered.map(m => Number(m.price)).filter(n => n > 0);
    const latest = answered.map(m => m.priceAt || m.respondedAt || m.updatedAt || m.createdAt).filter(Boolean).sort().pop() || null;
    return { ...j, responses: { count: answered.length, priced: prices.length, bestPrice: prices.length ? Math.min(...prices) : null, latestAt: latest } };
  });
  res.json({ jobs: out });
});

// POST /api/jobs/:id/cancel — a customer can remove their own job request
// as long as it's still open (unmatched). Once a match is accepted it
// becomes a real contract, which has its own cancellation path — this is
// specifically for "I made a mistake" or "never mind" on a raw request
// that hasn't turned into a booking yet.
router.post('/jobs/:id/cancel', requireAuth, requireRole('customer'), async (req, res) => {
  const job = await db.find('jobs', j => j.id === req.params.id && j.customerId === req.user.sub);
  if (!job) return res.status(404).json({ error: 'Job request not found' });
  if (job.status !== 'open') {
    return res.status(400).json({ error: `This request is already ${job.status} and can't be cancelled here` });
  }
  const updated = await db.update('jobs', job.id, { status: 'cancelled', closedReason: 'cancelled_by_customer', closedAt: new Date().toISOString() });
  // v158: the pros it was sent to stop seeing it, and those who replied are told
  // (before, it stayed in their Job Matches and they could keep replying)
  for (const m of await db.filter('matches', x => x.jobId === job.id && ['pending', 'interested'].includes(x.status))) {
    await db.update('matches', m.id, { status: 'not_selected' });
    if (m.status === 'interested') { try { await notify(m.providerId, 'ℹ️', `The customer cancelled the job "${String(job.description).slice(0, 60)}", so it's closed. Thank you for replying.`, 'newMatches', { section: 'matches' }); } catch (e) { /* closed anyway */ } }
  }
  res.json({ job: updated });
});

// GET /api/matches/mine — a provider's own view of jobs matched to them:
// ones still awaiting their response, plus ones they've already expressed
// interest in (so the job doesn't disappear from their list the moment
// they respond — they can keep negotiating, or see it marked filled/not
// selected once the customer hires someone).
router.get('/matches/mine', requireAuth, requireRole('provider'), async (req, res) => {
  const matches = await db.filter('matches', m => m.providerId === req.user.sub && ['pending', 'interested'].includes(m.status));
  const meProvider = await db.find('users', u => u.id === req.user.sub);
  const withJob = await Promise.all(matches.map(async m => {
    const customer = await db.find('users', u => u.id === m.customerId);
    const fullJob = await db.find('jobs', j => j.id === m.jobId);
    // v92: a matched pro is not given the exact pin or the landmark, only
    // how far away the job is (rounded), worked out from their own shared
    // location. They get the spot itself once the customer hires them.
    let job = fullJob, distanceMiles = null, hasPin = false;
    if (fullJob) {
      const { jobLocation, landmark, ...rest } = fullJob;
      job = rest; hasPin = !!jobLocation;
      const { distanceInMiles, isValidCoordinate } = require('../geo-distance');
      if (jobLocation && meProvider && isValidCoordinate(meProvider.latitude, meProvider.longitude)) {
        distanceMiles = Math.max(0.5, Math.round(distanceInMiles(meProvider.latitude, meProvider.longitude, jobLocation.latitude, jobLocation.longitude) * 2) / 2);
      }
    }
    return { ...m, job, distanceMiles, jobHasPin: hasPin, customerName: customer ? customer.name : 'Customer' };
  }));
  res.json({ matches: withJob });
});

// POST /api/matches/:id/respond  { decision: 'accept' | 'decline' }
// Trades where accepting real work without a real, current license is a
// genuine safety issue, not just a policy formality — matches the
// Restricted/Documented tier distinction in the published category
// policy. Rather than deactivating these categories outright (which
// would remove real, valuable business from the platform), participation
// is gated behind an actual verified license on file, the same pattern
// real competitors (Thumbtack, Angi) use.
const LICENSED_TRADE_CATEGORIES = new Set([
  'Plumbing', 'Electrical', 'Roofing',
  // Added on the same reasoning: genuinely, near-universally licensed
  // professions in real jurisdictions, not just skilled trades.
  // Deliberately left out ambiguous ones — Accounting & Bookkeeping (plain
  // bookkeeping usually needs no license, only formal CPA work does),
  // Elder Care and Auto Repair (requirements vary too much by location to
  // treat as a universal rule the way these do).
  'HVAC & Air Conditioning', 'General Contracting', 'Legal Consulting',
  'Pest Control', 'Locksmith', 'Massage Therapy', 'Notary Services', 'Security Services',
]);

// The customer-side service fee — 9% with a $1.99 minimum, exactly
// matching the published Fees and Payment Policy. This is separate from
// (and in addition to) the Provider's commission: the Provider is still
// paid out based on the job amount alone, unaffected by this — this fee
// is pure, additional revenue on the customer side, shown to them
// itemized before they ever confirm a booking.
// The customer-side service fee — 9% with a $2.99 minimum and a $25
// maximum, exactly matching the current Master Reference and Fees and
// Payment Policy. This is separate from (and in addition to) the
// Provider's commission: the Provider is still paid out based on the job
// amount alone, unaffected by this — this fee is pure, additional revenue
// on the customer side, shown to them itemized before they ever confirm
// a booking.
const SERVICE_FEE_RATE = 0.09;
const MIN_SERVICE_FEE = 2.99;
const MAX_SERVICE_FEE = 25;
function computeServiceFee(amount) {
  const raw = Math.max(amount * SERVICE_FEE_RATE, MIN_SERVICE_FEE);
  return Math.round(Math.min(raw, MAX_SERVICE_FEE) * 100) / 100;
}

// v145: the licence a job needs follows the WORK, not the pro's main trade.
// A plumber who also drives a motorbike needs no plumbing licence to give a
// ride (the driving licence is checked when the team approves the driver),
// and a store order or a delivery needs no trade licence at all. A pro whose
// main trade isn't licensed still needs one for plumbing or electrical work.
function workCategoryOf(contract, job, provider) {
  if (contract && (contract.ride || contract.delivery || contract.storeOrder)) return null;
  if (job && job.category) return job.category;
  if (contract && contract.category) return contract.category;
  return provider ? provider.category : null;
}
function licenceBlocks(provider, workCategory) {
  return !!(provider && workCategory && LICENSED_TRADE_CATEGORIES.has(workCategory) && !hasValidLicense(provider));
}
function hasValidLicense(provider) {
  if (!provider.licenseExpiryDate) return false;
  // The Provider Agreement is explicit: "Expired documents block
  // acceptance automatically on the day they lapse. There is no grace
  // period and no override." That means the stated expiry date itself is
  // the first invalid day — not the day after. An earlier fix here (for
  // a genuine, different bug: a license briefly looking expired hours
  // before its actual day was over) had the side effect of granting a
  // full extra day of validity past the stated date, which is exactly
  // the grace period this policy explicitly rules out. This compares
  // against the start of the expiry date, not its end.
  const expiry = new Date(provider.licenseExpiryDate + 'T00:00:00.000Z');
  return expiry > new Date();
}

// POST /api/matches/:id/respond  { decision: 'accept' | 'decline' }
// 'accept' used to immediately create a contract and fund escrow — the
// first provider to click won the job outright, with no negotiation and
// no actual choice for the customer. That's not what the platform
// promises (see the handbook: customers review who responded and choose
// who to hire) and it meant a job could be taken before a customer even
// saw who else was interested. Accepting now just means "I'm interested
// and available" — it notifies the customer and shows up in their list of
// responses, but the job isn't filled until the customer actually hires
// someone via POST /jobs/:id/select-provider below.
router.post('/matches/:id/respond', requireAuth, requireRole('provider'), requireCurrentTerms, async (req, res) => {
  const { decision, coverLetter } = req.body || {};
  // v122: the pro's price for this job, shown to the customer on their response.
  const priceRaw = (req.body || {}).price;
  const price = priceRaw === undefined || priceRaw === null || priceRaw === '' ? null : Math.round(Number(priceRaw) * 100) / 100;
  if (price !== null && !(price >= 1 && price <= 1000000)) return res.status(400).json({ error: 'Your price must be at least $1, or leave it blank.' });
  const match = await db.find('matches', m => m.id === req.params.id && m.providerId === req.user.sub);
  if (!match) return res.status(404).json({ error: 'Match not found' });
  if (!['accept', 'decline'].includes(decision)) return res.status(400).json({ error: 'decision must be accept or decline' });
  // v158: only while the job is still open (it could be answered after it was cancelled, filled or closed)
  if (decision === 'accept') { const j0 = await db.find('jobs', j => j.id === match.jobId); if (!j0 || j0.status !== 'open' || !['pending', 'interested'].includes(match.status)) return res.status(409).json({ code: 'JOB_CLOSED', error: 'This job is no longer open, so it can\'t be answered.' }); }
  // Item 3 / Cover Letter: an optional short note a provider can attach
  // when expressing interest — genuinely optional (a provider who just
  // clicks "Interested" isn't blocked), but real and visible to the
  // customer in GET /jobs/:id/candidates below, not just accepted and
  // discarded.
  if (coverLetter !== undefined && coverLetter !== null && !isNonEmptyString(coverLetter, { max: 1000 })) {
    return res.status(400).json({ error: 'Cover letter must be under 1000 characters' });
  }

  if (decision === 'accept') {
    const provider = await db.find('users', u => u.id === req.user.sub);
    if (provider && provider.onHold) {
      return res.status(403).json({ error: 'Your account is temporarily paused pending a quick review. You\'ll be able to respond to jobs again shortly. Contact support if you need this resolved sooner.' });
    }
    const respJob = await db.find('jobs', j => j.id === match.jobId);
    const respCat = workCategoryOf(null, respJob, provider);
    if (licenceBlocks(provider, respCat)) {
      return res.status(403).json({ error: `${respCat} requires a current, verified license on file before you can respond to jobs. Add your license expiry date in Settings.` });
    }
  }

  const matchPatch = { status: decision === 'accept' ? 'interested' : 'declined' };
  if (decision === 'accept' && isNonEmptyString(coverLetter, { max: 1000 })) matchPatch.coverLetter = coverLetter.trim();
  if (decision === 'accept' && price !== null) { matchPatch.price = price; matchPatch.priceAt = new Date().toISOString(); }
  if (decision === 'accept' && typeof (req.body || {}).priceNote === 'string' && req.body.priceNote.trim()) matchPatch.priceNote = req.body.priceNote.trim().slice(0, 300);
  const updated = await db.update('matches', match.id, matchPatch);

  if (decision === 'accept') {
    const provider = await db.find('users', u => u.id === req.user.sub);
    const job = await db.find('jobs', j => j.id === match.jobId);
    await notify(match.customerId, '🙋', `${provider ? provider.name : 'A provider'} is interested in your job${job ? ` — "${job.description.slice(0, 50)}${job.description.length > 50 ? '…' : ''}"` : ''}${price !== null ? ` and asks $${price.toFixed(2)}` : ''}. Open Responses to see their price, message them, and agree on a price.`, 'newMatches', { section: 'bookings' });
  }

  res.json({ match: updated });
});

// POST /api/matches/:id/accept-budget (v127) — the pro reviews the posted
// job and accepts it at the customer's own budget. The first pro to accept
// gets the job (the others are told it's taken); the customer then pays to
// confirm (or, for cash, it's booked straight away).
router.post('/matches/:id/accept-budget', requireAuth, requireRole('provider'), requireCurrentTerms, async (req, res) => {
  const match = await db.find('matches', m => m.id === req.params.id && m.providerId === req.user.sub);
  if (!match) return res.status(404).json({ error: 'Match not found' });
  if (match.status === 'not_selected') return res.status(409).json({ code: 'JOB_TAKEN', error: 'Another pro has already taken this job.' });
  if (match.status === 'declined') return res.status(400).json({ error: 'You declined this job.' });
  const job = await db.find('jobs', j => j.id === match.jobId);
  if (!job || job.status !== 'open') return res.status(409).json({ code: 'JOB_TAKEN', error: 'Another pro has already taken this job, or the customer closed it.' });
  const amount = singleBudget(job.budget);
  if (!amount) return res.status(400).json({ code: 'NO_SINGLE_BUDGET', error: 'This job has no single budget to accept. Send your price instead.' });
  const provider = await db.find('users', u => u.id === req.user.sub);
  if (provider.onHold) return res.status(403).json({ error: 'Your account is temporarily paused pending a quick review.' });
  if (licenceBlocks(provider, workCategoryOf(null, job, provider))) return res.status(403).json({ error: `${job.category} requires a current, verified license on file before you can accept jobs.` });
  if (job.payMethod === 'cash') { // the pro's own words: what they need to accept a cash job
    const check = await require('../tokens').cashReady(provider, amount);
    if (!check.ok) return res.status(402).json({ code: 'TOKENS_SHORT', error: check.debt ? `You still owe ${check.debt} tokens of commission from an earlier cash job. Buy tokens on your Tokens page, then accept.` : `This is a cash job: Trothen's commission on $${amount.toFixed(2)} is ${check.need} tokens, taken from your tokens when you accept. You have ${check.have}. Buy tokens on your Tokens page, then accept it.` });
  }
  if (!contractStatusLocks.has('job:' + job.id)) contractStatusLocks.add('job:' + job.id); else return res.status(409).json({ code: 'JOB_TAKEN', error: 'Another pro is accepting this job right now. Try again in a moment.' });
  try {
    let built = await buildJobOffer(job.customerId, { job, match, provider, amount, note: null });
    let contract = built.contract;
    if (built.error) {
      // A price talk with this customer already exists: accept the customer's latest price there instead.
      if (built.existing && built.existing.status === 'pending_agreement' && (built.existing.waitingOn || 'provider') === 'provider') contract = built.existing;
      else return res.status(built.status).json(built.error);
    }
    if (match.status !== 'interested') await db.update('matches', match.id, { status: 'interested' });
    const out = await acceptAndStart(contract, provider, { isDirectBooking: false, isJobSelection: false });
    if (out.status !== 200) return res.status(out.status).json(out.body);
    return res.json({ ...out.body, accepted: true });
  } finally { contractStatusLocks.delete('job:' + job.id); }
});

// POST /api/matches/:id/price { price, note } (v122): the pro sets or changes
// their price for a job they're interested in, while the job is still open.
router.post('/matches/:id/price', requireAuth, requireRole('provider'), requireCurrentTerms, async (req, res) => {
  const match = await db.find('matches', m => m.id === req.params.id && m.providerId === req.user.sub);
  if (!match) return res.status(404).json({ error: 'Match not found' });
  if (!['interested', 'pending'].includes(match.status)) return res.status(400).json({ error: 'This job is no longer open to you.' }); // v127: sending a price is also saying you're interested
  const job = await db.find('jobs', j => j.id === match.jobId);
  if (!job || job.status !== 'open') return res.status(400).json({ error: 'This job is no longer open, so the price can\'t be changed.' });
  const price = Math.round(Number((req.body || {}).price) * 100) / 100;
  if (!(price >= 1 && price <= 1000000)) return res.status(400).json({ error: 'Your price must be at least $1.' });
  const note = typeof (req.body || {}).note === 'string' ? req.body.note.trim().slice(0, 300) : '';
  const before = match.price;
  const updated = await db.update('matches', match.id, { status: 'interested', price, priceAt: new Date().toISOString(), ...(note ? { priceNote: note } : {}) });
  const provider = await db.find('users', u => u.id === req.user.sub);
  await notify(match.customerId, '💬', `${provider ? provider.name : 'A pro'} ${before ? `changed their price from $${Number(before).toFixed(2)} to` : 'asks'} $${price.toFixed(2)} for "${job.description.slice(0, 50)}${job.description.length > 50 ? '…' : ''}".${note ? ` "${note}"` : ''} Open Responses to hire them at this price or message them.`, 'newMatches', { section: 'bookings' });
  res.json({ match: updated });
});

// GET /api/jobs/:id/candidates — a customer's own view of everyone who's
// responded to one of their open jobs: every match (whatever its status)
// with the provider's public profile and their message thread for this
// specific job, so the customer can compare responses and negotiate
// without extra round trips.
router.get('/jobs/:id/candidates', requireAuth, requireRole('customer'), async (req, res) => {
  const job = await db.find('jobs', j => j.id === req.params.id && j.customerId === req.user.sub);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const matches = (await db.filter('matches', m => m.jobId === job.id)).sort((a, b) => b.score - a.score);
  const candidates = await Promise.all(matches.map(async m => {
    const provider = await db.find('users', u => u.id === m.providerId);
    if (!provider) return null;
    const messages = (await db.filter('messages', msg => msg.jobId === job.id && (msg.fromId === m.providerId || msg.toId === m.providerId)))
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    // v121: on a cash job, whether this pro can take it at the job's budget (yes/no only).
    const cashReady = job.payMethod === 'cash' ? (await require('../tokens').cashReady(provider, m.price || require('../job-details').singlePriceUsd(job) || parseBudgetAmount(job.budget, 100))).ok : undefined;
    // v125: the price being agreed with this pro, if any (latest first).
    const offers = (await db.filter('contracts', c => c.jobId === job.id && c.providerId === m.providerId && c.customerId === req.user.sub)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const o = offers.find(c => ['pending_agreement', 'awaiting_payment', 'pending_provider_confirmation', 'active', 'completed'].includes(c.status)) || null;
    const offer = o ? { id: o.id, bookingNumber: o.bookingNumber, status: o.status, amount: o.amount, laborAmount: o.laborAmount, serviceFee: o.serviceFee, payMethod: o.payMethod, negotiation: o.negotiation || null, waitingOn: o.waitingOn || null, providerName: provider.name, customerName: null, service: o.service, providerResponseDeadline: o.providerResponseDeadline, paymentDueAt: o.paymentDueAt || null, createdAt: o.createdAt, storeGoodsTotal: o.storeGoodsTotal || 0, storeFee: o.storeFee || 0, storeFeePaidBy: o.storeFeePaidBy || null, loyaltyPointsRedeemed: o.loyaltyPointsRedeemed || 0 } : null;
    return { matchId: m.id, status: m.status, score: m.score, sameCommunity: m.sameCommunity, coverLetter: m.coverLetter || null, price: m.price || null, priceAt: m.priceAt || null, priceNote: m.priceNote || null, provider: publicProvider(provider), messages, cashReady, offer };
  }));
  res.json({ job, candidates: candidates.filter(Boolean) });
});

// POST /api/jobs/:id/select-provider — the actual "hire" action once a
// customer has reviewed responses and (optionally) negotiated a price by
// message. Creates the real contract at the agreed amount, funds escrow,
// snapshots the negotiation thread onto the contract for the record, and
// closes the job out for every other provider who'd responded.
router.post('/jobs/:id/select-provider', requireAuth, requireRole('customer'), async (req, res) => {
  const job = await db.find('jobs', j => j.id === req.params.id && j.customerId === req.user.sub);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.status !== 'open') return res.status(400).json({ error: `This job is already ${job.status}. It can't be hired out again.` });

  const { providerId, amount } = req.body || {};
  if (!isNonEmptyString(providerId)) return res.status(400).json({ error: 'A provider must be selected' });
  const match = await db.find('matches', m => m.jobId === job.id && m.providerId === providerId);
  if (!match) return res.status(404).json({ error: 'This provider hasn\'t responded to this job' });
  if (match.status === 'declined') return res.status(400).json({ error: 'This provider declined this job' });

  const provider = await db.find('users', u => u.id === providerId);
  if (!provider) return res.status(404).json({ error: 'Provider not found' });
  if (provider.onHold) return res.status(403).json({ error: 'This provider\'s account is temporarily paused. Choose another provider, or check back shortly.' });
  if (licenceBlocks(provider, workCategoryOf(null, job, provider))) {
    return res.status(403).json({ error: `${provider.name} doesn't have a current, verified license on file for ${job.category} and can't be hired for this job right now.` });
  }

  // v122: the pro's own price first; v144: then the customer's single price. Never a made-up amount.
  let finalAmount = match.price || require('../job-details').singlePriceUsd(job);
  if (amount !== undefined) {
    if (typeof amount !== 'number' || amount <= 0) return res.status(400).json({ error: 'Amount must be a positive number' });
    finalAmount = amount;
  }
  if (!(finalAmount > 0)) return res.status(400).json({ code: 'PRICE_NEEDED', error: `${String(provider.name || 'This pro').split(' ')[0]} hasn't sent a price yet. Type the price you want to offer, or ask them for theirs.` });

  // v125: one way to agree a price everywhere. Accepting the pro's own price
  // books and pays now (below). Any other amount, or a pro who hasn't given a
  // price, starts the same back-and-forth as a "Make an Offer" booking: the
  // pro can accept, suggest a price or decline, and nothing is paid until a
  // price is agreed.
  const acceptingQuote = !!match.price && (amount === undefined || Math.abs(amount - match.price) < 0.005);
  if (!acceptingQuote) return startJobOffer(req, res, { job, match, provider, amount: finalAmount, note: (req.body || {}).note });

  // The actual negotiation — every message either side sent about this
  // specific job — frozen onto the contract right now, exactly as it
  // happened. Anything said after this point (small talk, scheduling
  // logistics) is a normal message, not part of the negotiation record.
  const jobMessages = (await db.filter('messages', m => m.jobId === job.id && (m.fromId === providerId || m.toId === providerId)))
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const negotiationTranscript = jobMessages.map(m => ({
    from: m.fromId === req.user.sub ? 'customer' : 'provider',
    text: m.text,
    at: m.createdAt,
  }));

  // This used to go straight to 'active' with escrow already funded and
  // the job marked filled — meaning a job could sit "confirmed" on a
  // provider's calendar (and every other candidate turned away) before
  // that provider had actually agreed to the final price and terms a
  // customer picked. Selecting/expressing interest earlier isn't the same
  // as accepting a specific hire. Brought in line with the direct-booking
  // flow below (POST /contracts): funds are held immediately (the
  // customer is committing real money the moment they hire), but the
  // contract itself is real only once a human on the provider's side
  // actually confirms — same real deadline, same automatic-expiry
  // handling (src/booking-scheduler.js), and now also automatic
  // reassignment to the next candidate instead of leaving the customer's
  // job dead if this pick doesn't confirm (see attemptJobReassignment
  // below, used here and from the decline/expiry paths).
  const { getSetting, computeResponseWindowHours } = require('../platform-settings');
  const tiers = await getSetting('bookingResponseTiers');
  // Posted jobs have no fixed date/time (unlike a direct booking), so
  // jobDateTime is null — computeResponseWindowHours already handles that
  // by falling back to the middle tier rather than guessing wrong.
  const windowHours = computeResponseWindowHours({ now: new Date(), jobDateTime: require('../booking-rules').jobStartOf(job) /* v156 */, tiers, categoryOverrideHours: null });
  const responseDeadline = new Date(Date.now() + windowHours * 60 * 60 * 1000).toISOString();

  const contract = {
    id: `ct_${nanoid(10)}`,
    bookingNumber: await generateBookingNumber(),
    customerId: req.user.sub,
    providerId,
    jobId: job.id,
    service: job.description,
    jobLocation: job.jobLocation || null, // v92: now the hired pro can see where to go
    landmark: job.landmark || null,
    address: job.landmark || null,
    ...require('../booking-rules').jobWhen(job), // v156: the job's date and time, photos and materials come with it
    photoUrls: job.photoUrls || [],
    materialsOnHand: job.materialsOnHand || null,
    payCurrency: job.payCurrency === 'local' ? 'local' : 'usd',
    amount: finalAmount,
    serviceFee: job.payMethod === 'cash' ? 0 : computeServiceFee(finalAmount), // v119: no Trothen fee for the customer on a cash job
    payMethod: job.payMethod === 'cash' ? 'cash' : 'protected',
    status: 'pending_provider_confirmation',
    signedAt: null,
    providerResponseDeadline: responseDeadline,
    negotiationTranscript,
    createdAt: new Date().toISOString(),
  };
  // v119: cash jobs must be allowed in the customer's country; a protected
  // job paid by code waits for the customer's payment before the pro is asked.
  const custPay = require('../customer-payments');
  const payOpts = await custPay.optionsFor((await db.find('users', u => u.id === req.user.sub) || {}).country);
  if (contract.payMethod === 'cash' && !payOpts.cashJobs) return res.status(400).json({ code: 'CASH_OFF', error: 'Cash jobs aren\'t available in your country right now. Post the job again with a protected payment.' });
  if (contract.payMethod === 'cash') { // v121: same check as a direct cash booking
    const tokensMod = require('../tokens');
    const cashCheck = await tokensMod.cashReady(provider, finalAmount);
    if (!cashCheck.ok) {
      await tokensMod.nudgeCashNotReady(provider, cashCheck, finalAmount);
      return res.status(409).json({ code: 'PRO_CASH_NOT_READY', error: `${String(provider.name || 'This pro').split(' ')[0]} can't take cash jobs at the moment. Choose another pro, or post the job again with "Protected by Trothen".` });
    }
  }
  if (contract.payMethod === 'protected' && payOpts.protectedMode === 'none') return res.status(400).json({ code: 'PROTECTED_UNAVAILABLE', error: custPay.noProtectedError().message });
  if (contract.payMethod === 'protected' && ['code', 'card'].includes(payOpts.protectedMode)) { contract.statusAfterPayment = contract.status; contract.status = 'awaiting_payment'; }
  // Charging the customer happens FIRST, before this contract exists on
  // record — the same money-ordering fix applied to store orders in v110.
  // fundEscrowForContract can genuinely fail (today, only a Liberian
  // mobile-money collection request MTN's own API rejects). If it throws,
  // nothing about this hire should exist yet: no job marked "matched", no
  // other candidates implicitly tied up, no contract sitting in the
  // database for money that was never actually taken.
  const escrow = contract.payMethod === 'cash' ? null : await fundEscrowForContract(contract, req.user.sub, job.payCurrency); // v119: a cash job holds nothing
  if (escrow && escrow.status === 'awaiting_payment' && contract.status !== 'awaiting_payment') { contract.statusAfterPayment = contract.status; contract.status = 'awaiting_payment'; } // v147: waiting for the wallet PIN
  await db.insert('contracts', contract);
  await db.update('jobs', job.id, { status: 'matched' });
  await db.update('matches', match.id, { status: 'accepted' });
  if (contract.status === 'awaiting_payment') {
    await notify(req.user.sub, '💳', `To book "${job.description.slice(0, 50)}${job.description.length > 50 ? '…' : ''}", ${custPay.howToPayWords(escrow)}`, 'bookingUpdates', { section: 'bookings' }); // v125
    return res.status(201).json({ contract, escrow, payment: custPay.publicPayment(escrow) });
  }

  const { checkPriceAnomaly, checkNewAccountHighValue } = require('../fraud-detection');
  await checkPriceAnomaly(provider.category, contract.amount, contract.id, req.user.sub, providerId);
  await checkNewAccountHighValue(req.user.sub, contract.amount);

  const deadlineLabel = require('../booking-rules').whenFor(responseDeadline, provider); // v158: in the pro's own time zone
  await notify(providerId, '🎉', `You were selected for "${job.description.slice(0, 50)}${job.description.length > 50 ? '…' : ''}" at $${finalAmount}${contract.payMethod === 'cash' ? ' (CASH job: the customer pays you after the work; Trothen\'s commission comes from your tokens when you accept)' : ''}. Confirm by ${deadlineLabel} or it's automatically offered to the next candidate.`, null, { section: 'bookings' });
  await notify(req.user.sub, '⏳', `Your booking for "${job.description.slice(0, 50)}${job.description.length > 50 ? '…' : ''}" is awaiting the provider's confirmation.`, null, { section: 'bookings' });

  // NOTE: other candidates are deliberately NOT dismissed here — see
  // finalizeJobSelection below. They only get marked not_selected once
  // this specific hire is actually confirmed, so they're still available
  // as real fallback candidates if this one declines or times out.

  res.status(201).json({ contract, escrow });
});

// Called once a job-originated hire is actually confirmed (see
// handleRespondOffer): this is the real "job's filled" moment, so this is
// when other candidates who responded actually get dismissed and told.
// v125: the customer offers a price to a pro who answered their posted job.
async function startJobOffer(req, res, opts) {
  const out = await buildJobOffer(req.user.sub, opts);
  if (out.error) return res.status(out.status).json(out.error);
  await notify(opts.provider.id, '💬', out.proNotice, null, { section: 'contracts' });
  return res.status(201).json({ contract: out.contract, negotiating: true });
}
// v127: creates the price talk for a posted job at the customer's amount.
// Used when the customer offers a price, and when a pro accepts the job at
// the customer's posted budget (see POST /matches/:id/accept-budget).
async function buildJobOffer(customerId, { job, match, provider, amount, note }) {
  const providerId = provider.id;
  const err = (status, body) => ({ status, error: body });
  const open = await db.find('contracts', c => c.jobId === job.id && c.providerId === providerId && ['pending_agreement', 'awaiting_payment', 'pending_provider_confirmation', 'active'].includes(c.status));
  if (open) return { existing: open, ...err(409, { code: 'OFFER_OPEN', error: `You already have a price going with ${String(provider.name).split(' ')[0]} for this job. Answer it on their card.` }) };
  const customer = await db.find('users', u => u.id === customerId);
  const custPay = require('../customer-payments');
  const payOpts = await custPay.optionsFor(customer && customer.country);
  const payMethod = job.payMethod === 'cash' ? 'cash' : 'protected';
  if (payMethod === 'cash' && !payOpts.cashJobs) return err(400, { code: 'CASH_OFF', error: 'Cash jobs aren\'t available in your country right now. Post the job again with a protected payment.' });
  if (payMethod === 'protected' && payOpts.protectedMode === 'none') return err(400, { code: 'PROTECTED_UNAVAILABLE', error: custPay.noProtectedError().message });
  if (payMethod === 'cash') {
    const tokensMod = require('../tokens');
    const check = await tokensMod.cashReady(provider, amount);
    if (!check.ok) {
      await tokensMod.nudgeCashNotReady(provider, check, amount);
      return err(409, { code: 'PRO_CASH_NOT_READY', error: `${String(provider.name || 'This pro').split(' ')[0]} can't take cash jobs at the moment. Choose another pro, or post the job again with "Protected by Trothen".` });
    }
  }
  const { feeDiscountForTier } = require('../membership');
  const fee = payMethod === 'cash' ? 0 : Math.round(computeServiceFee(amount) * (1 - feeDiscountForTier(customer && customer.membershipTier)) * 100) / 100;
  const { getSetting, computeResponseWindowHours } = require('../platform-settings');
  const hours = computeResponseWindowHours({ now: new Date(), jobDateTime: require('../booking-rules').jobStartOf(job) /* v156 */, tiers: await getSetting('bookingResponseTiers'), categoryOverrideHours: null });
  const cleanNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 300) : null;
  const now = new Date().toISOString();
  const contract = {
    id: `ct_${nanoid(10)}`,
    bookingNumber: await generateBookingNumber(),
    customerId,
    providerId,
    jobId: job.id,
    service: job.description,
    jobLocation: job.jobLocation || null,
    landmark: job.landmark || null,
    address: job.landmark || null,
    ...require('../booking-rules').jobWhen(job), // v156
    amount, laborAmount: amount, serviceFee: fee,
    payMethod,
    payCurrency: job.payCurrency === 'local' ? 'local' : 'usd',
    photoUrls: job.photoUrls || [],
    materialsOnHand: job.materialsOnHand || null,
    status: 'pending_agreement',
    negotiation: [{ by: 'customer', amount, note: cleanNote, at: now }],
    waitingOn: 'provider',
    signedAt: null,
    providerResponseDeadline: new Date(Date.now() + hours * 60 * 60 * 1000).toISOString(),
    createdAt: now,
  };
  await db.insert('contracts', contract);
  await db.update('matches', match.id, { offerContractId: contract.id });
  return { contract, proNotice: `${customer ? customer.name : 'The customer'} offers $${amount.toFixed(2)} for "${job.description.slice(0, 50)}${job.description.length > 50 ? '…' : ''}"${match.price ? ` (you asked $${Number(match.price).toFixed(2)})` : ''}.${cleanNote ? ` "${cleanNote}"` : ''} Open My Contracts to accept it, suggest a different price, or decline.` };
}
// The customer's posted budget as one amount ("50", "$50"), or null for a range or nothing.
function singleBudget(budget) {
  const m = String(budget || '').replace(/,/g, '').match(/^\s*\$?\s*(\d+(?:\.\d{1,2})?)\s*\$?\s*$/);
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

// v125: when a price for a posted job is agreed, the job is taken: the other
// pros are told, and any other price still being discussed for it is closed.
async function settleJobAfterAgreement(contract) {
  if (!contract || !contract.jobId) return;
  const job = await db.find('jobs', j => j.id === contract.jobId);
  if (!job) return;
  const match = await db.find('matches', m => m.jobId === job.id && m.providerId === contract.providerId);
  if (job.status === 'open') await db.update('jobs', job.id, { status: 'matched' });
  if (match) await db.update('matches', match.id, { status: 'accepted' });
  await finalizeJobSelection(job, match ? match.id : null);
  const others = await db.filter('contracts', c => c.jobId === job.id && c.id !== contract.id && c.status === 'pending_agreement');
  for (const o of others) {
    await db.update('contracts', o.id, { status: 'cancelled', cancelledByRole: 'system', cancelReason: 'The customer agreed a price with another pro', cancelledAt: new Date().toISOString() });
    await notify(o.providerId, '📋', `The customer agreed a price with another pro for "${o.service}", so your price talk for it has closed.`, null, { section: 'contracts' });
  }
}

async function finalizeJobSelection(job, confirmedMatchId) {
  const otherMatches = await db.filter('matches', m => m.jobId === job.id && m.id !== confirmedMatchId && ['pending', 'interested'].includes(m.status));
  for (const other of otherMatches) {
    await db.update('matches', other.id, { status: 'not_selected' });
    await notify(other.providerId, '📋', `The customer hired another provider for "${job.description.slice(0, 50)}${job.description.length > 50 ? '…' : ''}". This job is no longer available.`, null, { section: 'matches' });
  }
}

// The real implementation behind item 10: when a job-originated hire
// declines or times out unconfirmed, this looks for the next real
// candidate — another provider who actually expressed interest in this
// same job and hasn't already been tried and failed — and automatically
// re-offers the job to them at the same amount, instead of just refunding
// and leaving the customer to start over. Only if nobody's left does it
// fall back to reopening the job for the customer to pick again.
// contractOrNull may be null (nothing to refund yet, e.g. called from a
// context that already handled that) — reassignment logic is identical
// either way.
async function attemptJobReassignment(job, failedProviderId, failedAmount) {
  const alreadyTried = (await db.filter('contracts', c => c.jobId === job.id)).map(c => c.providerId);
  const candidates = await db.filter('matches', m =>
    m.jobId === job.id && m.status === 'interested' && !alreadyTried.includes(m.providerId)
  );
  candidates.sort((a, b) => b.score - a.score);
  let next = candidates[0];
  if (job.payMethod === 'cash') { // v121: never hand a cash job to a pro who can't accept it
    next = null;
    const tokensMod = require('../tokens');
    for (const m of candidates) {
      const pro = await db.find('users', u => u.id === m.providerId);
      const check = await tokensMod.cashReady(pro, failedAmount);
      if (check.ok) { next = m; break; }
      await tokensMod.nudgeCashNotReady(pro, check, failedAmount);
    }
  }

  if (!next) {
    // Nobody left to offer it to — reopen the job so the customer can
    // pick again (or wait for new responses) rather than it dying silently.
    await db.update('jobs', job.id, { status: 'open' });
    await notify(job.customerId, '🔁', `Your provider for "${job.description.slice(0, 50)}${job.description.length > 50 ? '…' : ''}" didn't confirm in time and no other candidates are available. The job is reopened so you can choose again.`, null, { section: 'bookings' });
    return null;
  }

  const provider = await db.find('users', u => u.id === next.providerId);
  const { getSetting, computeResponseWindowHours } = require('../platform-settings');
  const tiers = await getSetting('bookingResponseTiers');
  const windowHours = computeResponseWindowHours({ now: new Date(), jobDateTime: require('../booking-rules').jobStartOf(job) /* v156 */, tiers, categoryOverrideHours: null });
  const responseDeadline = new Date(Date.now() + windowHours * 60 * 60 * 1000).toISOString();

  const contract = {
    id: `ct_${nanoid(10)}`,
    bookingNumber: await generateBookingNumber(),
    customerId: job.customerId,
    providerId: next.providerId,
    jobId: job.id,
    service: job.description,
    jobLocation: job.jobLocation || null, // v128: the next pro gets the location too (it used to be dropped here)
    landmark: job.landmark || null,
    address: job.landmark || null,
    ...require('../booking-rules').jobWhen(job), // v156
    photoUrls: job.photoUrls || [],
    materialsOnHand: job.materialsOnHand || null,
    payCurrency: job.payCurrency === 'local' ? 'local' : 'usd',
    amount: failedAmount,
    serviceFee: job.payMethod === 'cash' ? 0 : computeServiceFee(failedAmount), // v119
    payMethod: job.payMethod === 'cash' ? 'cash' : 'protected',
    status: 'pending_provider_confirmation',
    signedAt: null,
    providerResponseDeadline: responseDeadline,
    negotiationTranscript: [],
    createdAt: new Date().toISOString(),
  };
  // Same money-ordering fix as above: charge before the contract exists on
  // record, so a failed charge never leaves a phantom re-offered booking
  // with no real payment behind it.
  // v119: a cash job holds nothing. A job the customer already paid by code
  // keeps that money: it moves to the next pro's booking instead of being
  // refunded and paid again.
  let escrow = null;
  if (contract.payMethod !== 'cash') {
    escrow = await require('../customer-payments').transferToReassignment(job, contract);
    if (!escrow) escrow = await fundEscrowForContract(contract, job.customerId, job.payCurrency);
    if (escrow && escrow.status === 'awaiting_payment') { contract.statusAfterPayment = contract.status; contract.status = 'awaiting_payment'; }
  }
  await db.insert('contracts', contract);
  await db.update('matches', next.id, { status: 'accepted' });

  const deadlineLabel = require('../booking-rules').whenFor(responseDeadline, await db.find('users', u => u.id === next.providerId)); // v158
  await notify(next.providerId, '🎉', `You were selected for "${job.description.slice(0, 50)}${job.description.length > 50 ? '…' : ''}" at $${failedAmount}. Confirm by ${deadlineLabel} or it's automatically offered to the next candidate.`, null, { section: 'bookings' });
  await notify(job.customerId, '🔁', `Your first pick didn't confirm in time, so your job for "${job.description.slice(0, 50)}${job.description.length > 50 ? '…' : ''}" was automatically offered to the next candidate${provider ? `, ${provider.name},` : ''} at the same price.`, null, { section: 'bookings' });

  return contract;
}

// ---- Contracts / bookings ----------------------------------------------------

// POST /api/contracts — direct booking of a specific provider (skips matching)
// v158: a customer can make plenty of bookings and post plenty of jobs, but not
// hundreds an hour: each one notifies (and now emails) a pro, so a flood
// would be harassment. Refused requests don't count.
const bookingLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 40, skipFailedRequests: true, keyGenerator: (req) => (req.user && req.user.sub) || 'anon', validate: false, standardHeaders: true, legacyHeaders: false, message: { error: 'You have made a lot of bookings in the last hour. Please wait a while before making more.' } });
const jobPostLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, skipFailedRequests: true, keyGenerator: (req) => (req.user && req.user.sub) || 'anon', validate: false, standardHeaders: true, legacyHeaders: false, message: { error: 'You have posted a lot of jobs in the last hour. Please wait a while before posting more.' } });
router.post('/contracts', requireAuth, require('../send').serviceGate('services'), requireRole('customer'), requireCurrentTerms, bookingLimiter, async (req, res) => {
  const customer = await db.find('users', u => u.id === req.user.sub);
  if (!customer || customer.verified !== true) {
    // v75: say what's actually needed. "code" lets the page open the
    // verify-now prompt instead of only showing a message.
    const openId = customer && await db.find('verifications', v => v.userId === customer.id && ['pending', 'review_required'].includes(v.status));
    if (openId) return res.status(403).json({ error: 'Your ID is being reviewed. You\'ll be able to book a pro as soon as it\'s approved, usually within 48 hours.' });
    return res.status(403).json({ code: 'VERIFY_IDENTITY', error: 'Please verify your identity first. Upload a government ID in the Verification section, and you can book a pro once it\'s been reviewed.' });
  }
  if (customer.onHold) {
    return res.status(403).json({ error: 'Your account is temporarily paused pending a quick review. You\'ll be able to book again shortly. Contact support if you need this resolved sooner.' });
  }
  const { providerId, date, time, amount, payCurrency, materialsAdvance, photoUrls, isOffer, useLoyaltyPoints, materialsOnHand } = req.body || {};
  let { service } = req.body || {};
  // v105: goods picked in the pro's store, and whether this is goods only (no job).
  const goodsOnly = (req.body || {}).goodsOnly === true;
  const basket = await proStore.priceBasket(providerId, (req.body || {}).storeItems);
  if (basket.error) return res.status(400).json({ error: basket.error });
  if (goodsOnly && !basket.items.length) return res.status(400).json({ error: 'Pick at least one good from the store, or book the pro for a job.' });
  // v109: the goods total charged must be the one the customer saw.
  if (basket.items.length && (req.body || {}).expectedGoodsTotal !== undefined && Math.abs(Number(req.body.expectedGoodsTotal) - basket.total) > 0.009) {
    return res.status(409).json({ code: 'PRICE_CHANGED', goodsTotal: basket.total, error: `The goods now come to $${basket.total.toFixed(2)}. A price changed since you picked them. Check it and book again.` });
  }
  if (goodsOnly && (typeof service !== 'string' || service.trim().length < 3)) {
    service = ('Store order: ' + basket.items.map(i => `${i.qty} x ${i.name}`).join(', ')).slice(0, 200);
  }
  // v92: a street address is no longer the only way to say where the job
  // is. A GPS pin or a landmark is enough, because many places have no
  // street address. At least one of the three is still required.
  const bookWhere = readJobLocation(req.body);
  if (bookWhere.error) return res.status(400).json({ error: bookWhere.error });
  let address = typeof (req.body || {}).address === 'string' ? req.body.address : '';
  if (address.trim().length < 5 && (bookWhere.landmark || bookWhere.jobLocation)) address = bookWhere.landmark || 'Location pinned on the map';
  if (materialsOnHand && !isNonEmptyString(materialsOnHand, { max: 300 })) {
    return res.status(400).json({ error: 'What you already have must be under 300 characters' });
  }
  const errors = validate([
    ['providerId', isNonEmptyString(providerId), 'A provider must be selected'],
    ['service', isNonEmptyString(service, { min: 3, max: 200 }), 'Describe the service in at least 3 characters'],
    ['service', typeof service !== 'string' || looksLikeRealText(service), 'Please describe the job in words so we can match you correctly'],
    ['date', isNonEmptyString(date), 'Pick a date for the job'],
    ['time', isNonEmptyString(time), 'Pick a time for the job'],
    ['address', isNonEmptyString(address, { min: 5, max: 200 }), 'Tell the pro where the job is: pin the location, describe a landmark, or type an address'],
  ]);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  // v156: a real date from today up to a year ahead, and the time kept as 24-hour "HH:MM"
  const rules = require('../booking-rules');
  const dateError = rules.bookingDateError(date);
  if (dateError) return res.status(400).json({ error: dateError });
  { const why = rules.timeError(time, 'The time of the job'); if (why) return res.status(400).json({ error: why }); } // v187: "25:00" was saved
  const timeHM = rules.clockHM(time); // a clock time becomes "HH:MM"; "Morning" stays as words (v159 review)
  const provider = await db.find('users', u => u.id === providerId && u.role === 'provider');
  if (!provider) return res.status(404).json({ error: 'Provider not found' });
  if (providerId === req.user.sub) return res.status(400).json({ error: 'You can\'t book yourself.' });
  // v156: a suspended, closed, paused or not-yet-verified pro can't be booked
  // v158: the customer's time zone, so the booked time is read correctly for reminders
  { const zone = require('../arrival-time').validTimeZone(req.body && req.body.tz); if (zone && customer.timeZone !== zone) { try { await db.update('users', req.user.sub, { timeZone: zone }); customer.timeZone = zone; } catch (e) { /* not needed to book */ } } }
  const notBookable = rules.whyNotBookable(provider);
  if (notBookable) return res.status(provider.acceptingBookings === false && !provider.closedAt && provider.active !== false ? 400 : 403).json({ code: 'PRO_NOT_BOOKABLE', error: notBookable });
  const prohibitedHit = findProhibitedContent(service, provider.category);
  if (prohibitedHit) {
    return res.status(400).json({ error: `This can't be booked on Trothen: jobs involving ${prohibitedHit} are never permitted on the platform.` });
  }
  if (amount !== undefined && (typeof amount !== 'number' || amount <= 0)) {
    return res.status(400).json({ error: 'Amount must be a positive number' });
  }
  if (materialsAdvance !== undefined && (typeof materialsAdvance !== 'number' || materialsAdvance < 0)) {
    return res.status(400).json({ error: 'Materials advance must be zero or a positive number' });
  }
  if (materialsAdvance && amount && materialsAdvance > amount) {
    return res.status(400).json({ error: 'The materials advance can\'t be more than the total job amount' });
  }
  if (goodsOnly && materialsAdvance) {
    return res.status(400).json({ error: 'A materials advance is for a job. This order is for goods only.' });
  }
  const validPhotoUrls = validateJobPhotoUrls(photoUrls);
  if (validPhotoUrls === null) return res.status(400).json({ error: 'Invalid photo. Please re-upload your photos and try again' });

  // A provider can pause new bookings without deleting their profile or
  // going through the confirm/decline dance on every request — the
  // "vacation mode" pattern TaskRabbit and Thumbtack both have. Checked
  // before anything else so a customer isn't left holding a pending
  // request the provider was never going to see.

  // v141: what the job costs is worked out here from the pro's own prices
  // (a fixed price from their list, hours/days/trips at their rate, or the
  // customer's offer). The amount the page sends is only used as an offer.
  const pricingLib = require('../pricing');
  const priced = goodsOnly ? { amount: 0, isOffer: false, detail: null } : pricingLib.bookingAmount(provider, { ...(req.body || {}), isOffer: isOffer === true });
  if (priced.error) return res.status(400).json({ error: priced.error });
  const isNegotiable = !goodsOnly && priced.isOffer; // v105: goods have a fixed price, so a goods-only order is never an offer
  if (materialsAdvance && !goodsOnly && materialsAdvance > priced.amount) return res.status(400).json({ error: 'The materials advance can\'t be more than the total job amount' });
  // v156: the same booking sent twice (a double tap, or a slow connection
  // that retried) is made once, not twice with two payments.
  {
    const twoMinAgo = Date.now() - 2 * 60 * 1000;
    const sameTime = timeHM || String(time).trim().slice(0, 40);
    const dup = await db.find('contracts', c => c.customerId === req.user.sub && c.providerId === providerId && c.date === date && c.time === sameTime
      && String(c.service || '').trim() === String(service || '').trim() && Date.parse(c.createdAt) > twoMinAgo
      && Math.abs(Number(c.laborAmount != null ? c.laborAmount : c.amount) - Number(priced.amount)) < 0.005 && (c.storeItems || []).length === basket.items.length
      && ['pending_agreement', 'pending_provider_confirmation', 'awaiting_payment', 'active'].includes(c.status));
    if (dup) return res.status(409).json({ code: 'DUPLICATE_BOOKING', contractId: dup.id, next: { action: 'section', section: 'bookings', label: 'Open My Bookings' }, error: 'You have just made this booking. It\'s in My Bookings.' });
  }

  // Every new booking — direct or a Mutual Agreement offer — now genuinely
  // requires the provider to accept before it's a real, confirmed job.
  // Previously a direct (non-negotiable) booking skipped this entirely and
  // went straight to 'active' with escrow already funded, meaning a
  // provider could have a job "confirmed" on their calendar that they
  // never actually agreed to take. Funds are still held immediately either
  // way (the customer is committing real money the moment they book) —
  // what changed is that the job itself isn't real until a human on the
  // provider's side says yes, and that decision has a real deadline
  // instead of being able to sit unanswered forever (see
  // src/booking-scheduler.js for what happens if they don't respond).
  //
  // The deadline itself is tiered by how soon the job actually is (see
  // src/platform-settings.js), not a flat number — an emergency plumbing
  // job booked for this afternoon needs a fast response; a mover booked
  // for next month doesn't. A category can override this entirely (e.g.
  // "Emergency Plumbing" always needs a 30-minute response regardless of
  // lead time), set in Categories & Countries.
  const { getSetting, computeResponseWindowHours } = require('../platform-settings');
  const tiers = await getSetting('bookingResponseTiers');
  const categoryRecord = await db.find('categories', c => c.name === provider.category);
  const jobDateTime = rules.jobStart(date, time, customer.timeZone || null); // v156: "9:00 AM", "14:30" and "Morning" all read correctly
  const windowHours = computeResponseWindowHours({
    now: new Date(),
    jobDateTime,
    tiers,
    categoryOverrideHours: categoryRecord ? categoryRecord.responseWindowOverrideHours : null,
  });
  const responseDeadline = new Date(Date.now() + windowHours * 60 * 60 * 1000).toISOString();

  // Loyalty points redemption — waives the platform's own service fee,
  // never the provider's payment (the provider is always paid the full
  // agreed amount regardless). Re-checks the customer's real point
  // balance server-side rather than trusting the client's flag — a
  // request claiming a discount it hasn't actually earned is silently
  // ignored rather than honored.
  const { awardLoyaltyPoint, POINTS_FOR_FREE_BOOKING } = require('../loyalty');
  const customerForPoints = await db.find('users', u => u.id === req.user.sub);
  const canRedeemPoints = !goodsOnly && !!useLoyaltyPoints && customerForPoints && (customerForPoints.loyaltyPoints || 0) >= POINTS_FOR_FREE_BOOKING; // v105: points waive the fee on a job; a goods-only order has no such fee
  // v105: the booking amount is the job plus any goods from the pro's
  // store. The 9% service fee is worked out on the job only. Goods carry
  // one flat purchase fee instead (set by the super admin), and no
  // commission is taken on them when the pro is paid.
  const laborAmount = goodsOnly ? 0 : priced.amount;
  const goodsTotal = basket.total;
  const finalContractAmount = proStore.money(laborAmount + goodsTotal);
  const storeSettingsNow = await proStore.storeSettings();
  // v139: Trothen's fee on goods: by default a share of the goods total paid
  // by the pro at payout (the customer pays nothing extra), or the flat fee.
  const gf = proStore.goodsFeeFor(goodsTotal, storeSettingsNow);
  const storeFee = basket.items.length ? gf.fee : 0;
  const storeFeePaidBy = gf.paidBy;
  const storeFeeFromCustomer = storeFeePaidBy === 'customer' ? storeFee : 0;
  const { feeDiscountForTier } = require('../membership');
  const realServiceFee = laborAmount > 0 ? Math.round(computeServiceFee(laborAmount) * (1 - feeDiscountForTier(customerForPoints && customerForPoints.membershipTier)) * 100) / 100 : 0;

  const contract = {
    id: `ct_${nanoid(10)}`,
    bookingNumber: await generateBookingNumber(),
    customerId: req.user.sub,
    providerId,
    service: service.trim(),
    date, time: timeHM || String(time).trim().slice(0, 40), address: address.trim(), // v156: 24-hour "HH:MM" when it is a clock time
    jobLocation: bookWhere.jobLocation, // v92
    landmark: bookWhere.landmark,
    amount: finalContractAmount,
    serviceFee: proStore.money((canRedeemPoints ? 0 : realServiceFee) + storeFeeFromCustomer),
    // v105: what the amount is made of
    laborAmount,
    pricing: priced.detail, // v141: a fixed price, hours/days/trips × rate, or an offer
    storeItems: basket.items,
    storeGoodsTotal: goodsTotal,
    storeFee,
    storeFeePaidBy: basket.items.length ? storeFeePaidBy : null,
    goodsOnly,
    materialsCost: goodsTotal > 0 ? goodsTotal : null,
    storeStockHeld: basket.items.length > 0,
    loyaltyPointsRedeemed: canRedeemPoints ? POINTS_FOR_FREE_BOOKING : 0,
    materialsAdvance: materialsAdvance || 0,
    materialsOnHand: materialsOnHand ? materialsOnHand.trim() : null,
    photoUrls: validPhotoUrls,
    status: isNegotiable ? 'pending_agreement' : 'pending_provider_confirmation',
    payCurrency: payCurrency === 'local' ? 'local' : 'usd',
    payMethod: require('../customer-payments').cleanPayMethod((req.body || {}).payMethod), // v119: protected (escrow) or cash
    signedAt: null,
    providerResponseDeadline: responseDeadline,
    createdAt: new Date().toISOString(),
  };
  // v119: cash and payment-code rules.
  const custPay = require('../customer-payments');
  const payOpts = await custPay.optionsFor(customer.country);
  if (contract.payMethod === 'cash') {
    if (!payOpts.cashJobs) return res.status(400).json({ code: 'CASH_OFF', error: 'Cash jobs aren\'t available in your country right now. Choose a protected payment.' });
    // Trothen holds nothing on a cash job, so there is nothing to advance,
    // no store goods to hold money for, and no customer service fee.
    if (basket.items.length || goodsOnly) return res.status(400).json({ code: 'CASH_NO_GOODS', error: 'Goods from a pro\'s store must be paid through Trothen. Choose a protected payment, or book the job without the goods.' });
    if ((materialsAdvance || 0) > 0) return res.status(400).json({ code: 'CASH_NO_ADVANCE', error: 'A materials advance needs a protected payment, because Trothen pays it to the pro. Remove the advance or choose a protected payment.' });
    if (canRedeemPoints) return res.status(400).json({ error: 'Loyalty points waive Trothen\'s service fee, and a cash job has none. Untick the points to book a cash job.' });
    // v121: the pro pays Trothen's commission on a cash job from their tokens
    // when they accept. If they can't cover it, say so now, not hours later.
    const tokensMod = require('../tokens');
    const cashCheck = await tokensMod.cashReady(provider, contract.laborAmount != null ? contract.laborAmount : contract.amount);
    if (!cashCheck.ok) {
      await tokensMod.nudgeCashNotReady(provider, cashCheck, contract.laborAmount != null ? contract.laborAmount : contract.amount);
      return res.status(409).json({ code: 'PRO_CASH_NOT_READY', error: `${String(provider.name || 'This pro').split(' ')[0]} can't take cash jobs at the moment. Choose "Protected by Trothen", or book another pro.` });
    }
    contract.serviceFee = 0;
  } else if (payOpts.protectedMode === 'none') {
    return res.status(400).json({ code: 'PROTECTED_UNAVAILABLE', error: custPay.noProtectedError().message }); // v125: no pretend payments
  } else if (['code', 'card'].includes(payOpts.protectedMode) && !isNegotiable) {
    contract.statusAfterPayment = contract.status; contract.status = 'awaiting_payment';
  }
  // v110: money-ordering fix — the same class of bug fixed in store orders
  // and job-matching above. A direct (non-negotiable) booking charges the
  // customer immediately, so that charge must happen BEFORE this contract
  // exists on record and before any goods from the pro's store are held
  // off the shelf — otherwise a failed charge (reachable today only via
  // the still-gated Liberia mobile-money collection) would leave a
  // phantom "active-looking" booking with stock already taken for a job
  // nobody actually paid for. A negotiable Mutual Agreement offer has
  // nothing to charge yet (funds aren't held until the provider actually
  // accepts a price — see /respond-offer below), so for that case this
  // stays null and nothing else here changes.
  let escrow = null;
  // v110: goods are reserved first (one buyer at a time) so two customers can't
  // both get the last unit; undone if the charge or the save fails.
  if (basket.items.length) {
    const held = await proStore.reserveStock(basket.items);
    if (held.error) return res.status(400).json({ error: held.error });
  }
  try {
    if (!isNegotiable && contract.payMethod !== 'cash') escrow = await fundEscrowForContract(contract, req.user.sub, payCurrency); // v119: a cash job holds nothing
    if (escrow && escrow.status === 'awaiting_payment' && contract.status !== 'awaiting_payment') { contract.statusAfterPayment = contract.status; contract.status = 'awaiting_payment'; } // v147: waiting for the wallet PIN
    await db.insert('contracts', contract);
  } catch (e) {
    if (basket.items.length) await proStore.releaseStock(basket.items);
    console.error('[booking] payment or save failed, stock put back:', e.message);
    return res.status(402).json({ code: 'PAYMENT_FAILED', error: 'Your payment could not be completed, so you were not charged and nothing was booked. Please try again or use another payment method.' });
  }
  if (basket.items.length) await require('../cart').removeOrdered(req.user.sub, providerId, basket.items); // v162: goods booked with the pro leave the cart


  if (canRedeemPoints) {
    await db.update('users', customerForPoints.id, { loyaltyPoints: (customerForPoints.loyaltyPoints || 0) - POINTS_FOR_FREE_BOOKING });
    await notify(req.user.sub, '🎁', `Free booking credit applied: $${realServiceFee.toFixed(2)} service fee waived on "${contract.service}".`, null, { section: 'bookings' });
  }
  // v109: the booking point is now given when the job is completed (see
  // completeContractCore). Giving it here let anyone collect points by
  // booking and cancelling.

  // Real fraud/safety screening on every booking — this is what actually
  // backs the "every job screened automatically" claim. Never blocks the
  // booking itself; just creates a real, reviewable flag when something's
  // genuinely off.
  const { checkPriceAnomaly, checkNewAccountHighValue } = require('../fraud-detection');
  if (laborAmount > 0) await checkPriceAnomaly(provider.category, laborAmount, contract.id, req.user.sub, providerId); // v105: goods don't count as an unusual job price
  await checkNewAccountHighValue(req.user.sub, contract.amount);

  // Funds are held immediately regardless of pricing model — a direct
  // booking is a firm request at a firm price, so there's no reason to
  // wait on escrow the way a negotiable offer has to wait on the price
  // itself being agreed. If the provider declines or doesn't respond in
  // time, this gets refunded automatically (see /respond-offer and
  // src/booking-scheduler.js). (The actual charge now happens earlier,
  // above, before the contract is inserted — `escrow` here is just the
  // result already computed there.)
  const deadlineLabel = require('../booking-rules').whenFor(responseDeadline, provider); // v158: in the pro's own time zone

  // This app's booking form uses free-text time slots ("Morning (8–12pm)",
  // "10:00 AM"), not precise start/end timestamps — so there's no reliable
  // way to detect a genuine minute-by-minute schedule conflict the way a
  // real calendar system would. What IS reliably checkable: whether this
  // provider already has another active or pending job on the exact same
  // date. Rather than silently letting a provider get double-booked with
  // no warning, that's surfaced directly in the notification so they can
  // make an informed accept/decline decision instead of finding out later.
  const sameDayConflict = await db.find('contracts', c =>
    c.id !== contract.id && c.providerId === providerId && c.date === date &&
    ['active', 'pending_provider_confirmation', 'pending_agreement'].includes(c.status)
  );
  const conflictNote = sameDayConflict ? ` Note: you already have another job on ${date}: double check your schedule before confirming.` : '';

  // v119: paying by code: the pro is only asked once the money has arrived.
  if (contract.status === 'awaiting_payment' && escrow) {
    await notify(req.user.sub, '💳', `To book "${contract.service}", ${custPay.howToPayWords(escrow)}`, 'bookingUpdates', { section: 'bookings' }); // v125
    return res.status(201).json({ contract, escrow, payment: custPay.publicPayment(escrow), sameDayConflict: !!sameDayConflict });
  }
  const cashNote = contract.payMethod === 'cash' ? ' CASH job: the customer pays you directly after the work. Trothen\'s commission is taken from your tokens when you accept.' : '';
  if (isNegotiable) {
    await notify(providerId, '🤝', `${customer ? customer.name : 'A customer'} sent an offer of $${contract.amount} for "${contract.service}": respond by ${deadlineLabel} or it expires automatically.${cashNote}${conflictNote}`, null, { section: 'bookings' });
  } else {
    const goodsNote = basket.items.length ? ` It includes ${basket.items.reduce((n, i) => n + i.qty, 0)} good${basket.items.reduce((n, i) => n + i.qty, 0) === 1 ? '' : 's'} from your store ($${goodsTotal}); they are held for this customer.` : ''; // v106
    await notify(providerId, '📋', `${customer ? customer.name : 'A customer'} booked you for "${contract.service}" on ${date}${timeHM ? ' at ' + rules.time12(timeHM) : ''}. Confirm by ${deadlineLabel} or the booking is automatically cancelled${contract.payMethod === 'cash' ? '' : ' and refunded'}.${cashNote}${goodsNote}${conflictNote}`, null, { section: 'bookings' });
  }
  res.status(201).json({ contract, escrow, sameDayConflict: !!sameDayConflict });
});

// POST /api/contracts/:id/respond-offer — provider accepts or declines a
// pending booking: either a Mutual Agreement offer (pending_agreement) or
// a direct booking awaiting confirmation (pending_provider_confirmation).
// For an offer, accepting is the moment the fund amount becomes agreed and
// escrow gets funded at exactly that number. For a direct booking, escrow
// is already funded (see POST /contracts above) — accepting just confirms
// a human on the provider's side actually agreed to do the job; declining
// refunds it, same as a cancellation.
router.post('/contracts/:id/respond-offer', requireAuth, requireRole('provider'), requireCurrentTerms, async (req, res) => {
  if (contractStatusLocks.has(req.params.id)) {
    return res.status(409).json({ error: 'This booking is already being updated. Please try again in a moment.' });
  }
  contractStatusLocks.add(req.params.id);
  try {
    return await handleRespondOffer(req, res);
  } finally {
    contractStatusLocks.delete(req.params.id);
  }
});

// ---- v122: agreeing one final price -----------------------------------
// A Mutual Agreement offer can go back and forth. The customer makes an
// offer; the pro can accept it, suggest a different price, or decline. If
// the pro suggests a price, the customer can accept it, suggest another,
// or cancel. Whoever's turn it is answers the other side's latest price.
// Nothing is charged or held until one side accepts; then it starts
// exactly like an accepted offer always has (acceptAndStart).
const MAX_PRICES_EACH = 5; // like eBay's counter-offers: at most 5 prices from each side, so it can't go on forever
function negotiationOf(c) {
  if (Array.isArray(c.negotiation) && c.negotiation.length) return c.negotiation;
  const first = c.laborAmount != null ? c.laborAmount : c.amount;
  return [{ by: 'customer', amount: Number(first) || 0, note: null, at: c.createdAt }];
}
async function priceLock(id, fn) {
  if (contractStatusLocks.has(id)) return { status: 409, body: { error: 'This booking is already being updated. Please try again in a moment.' } };
  contractStatusLocks.add(id);
  try { return await fn(); } finally { contractStatusLocks.delete(id); }
}

// POST /api/contracts/:id/propose { amount, note } — either side suggests a price.
router.post('/contracts/:id/propose', requireAuth, requireCurrentTerms, async (req, res) => {
  const out = await priceLock(req.params.id, async () => {
    // v166: the side is the person's place in the booking, not their account type
    // (a pro can be the customer: a ride, or goods from another pro's store).
    const found = await db.find('contracts', c => c.id === req.params.id && (c.customerId === req.user.sub || c.providerId === req.user.sub));
    const role = found ? (found.customerId === req.user.sub ? 'customer' : 'provider') : null;
    const contract = found;
    if (!contract) return { status: 404, body: { error: 'Booking not found' } };
    if (contract.status !== 'pending_agreement') return { status: 400, body: { error: 'The price on this booking is already agreed or it has ended, so it can\'t be changed.' } };
    const waitingOn = contract.waitingOn || 'provider';
    if (waitingOn !== role) return { status: 409, body: { error: role === 'customer' ? 'Your price is with the pro. Wait for their answer.' : 'Your price is with the customer. Wait for their answer.' } };
    const amount = Math.round(Number((req.body || {}).amount) * 100) / 100;
    if (!(amount >= (contract.ride ? 0.25 : 1)) || amount > 1000000) return { status: 400, body: { error: `Enter a price of at least $${contract.ride ? '0.25' : '1'}.` } }; // v142: short rides in L$ can be under $1
    const note = typeof (req.body || {}).note === 'string' ? req.body.note.trim().slice(0, 300) : '';
    const history = negotiationOf(contract);
    if (history.filter(h => h.by === role).length >= MAX_PRICES_EACH) return { status: 400, body: { code: 'PRICE_LIMIT', error: `You've suggested ${MAX_PRICES_EACH} prices already, which is the most each side can. Accept the last price, or ${role === 'customer' ? 'cancel and book someone else' : 'decline'}.` } };
    const last = history[history.length - 1];
    if (Math.abs(last.amount - amount) < 0.005) return { status: 400, body: { error: `$${amount.toFixed(2)} is already the price on the table. Press Accept instead.` } };
    if ((contract.materialsAdvance || 0) > amount) return { status: 400, body: { error: `The price can't be less than the materials advance of $${Number(contract.materialsAdvance).toFixed(2)}.` } };
    const provider = await db.find('users', u => u.id === contract.providerId);
    const customer = await db.find('users', u => u.id === contract.customerId);
    if (contract.ride && role === 'customer' && contract.driverFare) { // v142: a rider's offer can't be far below the fare
      const floor = await require('../ride-fares').offerFloor(provider && provider.country, contract.driverFare);
      if (floor != null && amount < floor) return { status: 400, body: { code: 'OFFER_TOO_LOW', error: `Offer at least $${floor.toFixed(2)} for this trip. Lower offers aren't fair to drivers.` } };
    }
    if (contract.ride && history.filter(h => h.by === role).length >= 3) return { status: 400, body: { code: 'PRICE_LIMIT', error: 'A ride fare can go back and forth only a few times. Accept the last fare, or cancel.' } }; // v125
    if (contract.payMethod === 'cash' && role === 'provider' && !contract.ride) {
      const check = await require('../tokens').cashReady(provider, amount);
      if (!check.ok) return { status: 402, body: { code: 'TOKENS_SHORT', error: check.debt ? `You still owe ${check.debt} tokens of commission from an earlier cash job. Buy tokens on your Tokens page first.` : `At $${amount.toFixed(2)} Trothen's commission on this cash job is ${check.need} tokens and you have ${check.have}. Buy tokens on your Tokens page first, so you can accept if the customer agrees.` } };
    }
    // Same fee rule as booking: 9% ($2.99-$25), the member discount, none on cash or with points.
    const { feeDiscountForTier } = require('../membership');
    const storeFeeFromCustomer = contract.storeFeePaidBy === 'customer' ? (contract.storeFee || 0) : 0;
    const { getSetting, computeResponseWindowHours } = require('../platform-settings');
    let laborFee = contract.payMethod === 'cash' || contract.loyaltyPointsRedeemed ? 0 : Math.round(computeServiceFee(amount) * (1 - feeDiscountForTier(customer && customer.membershipTier)) * 100) / 100;
    let hours = computeResponseWindowHours({ now: new Date(), jobDateTime: null, tiers: await getSetting('bookingResponseTiers'), categoryOverrideHours: null });
    if (contract.ride) { // v125: rides use the ride fee and answer in minutes
      const pct = Number(await getSetting('rideFeePercent'));
      laborFee = contract.payMethod === 'cash' ? 0 : Math.round(Math.max(0.25, amount * (Number.isFinite(pct) ? pct : 9) / 100) * 100) / 100;
      hours = (Number(await getSetting('rideAnswerMinutes')) || 5) / 60;
    }
    const entry = { by: role, amount, note: note || null, at: new Date().toISOString() };
    const updated = await db.update('contracts', contract.id, {
      negotiation: [...history, entry],
      waitingOn: role === 'customer' ? 'provider' : 'customer',
      laborAmount: amount,
      amount: proStore.money(amount + (contract.storeGoodsTotal || 0)),
      serviceFee: proStore.money(laborFee + storeFeeFromCustomer),
      providerResponseDeadline: new Date(Date.now() + hours * 60 * 60 * 1000).toISOString(),
    });
    if (role === 'provider') await notify(contract.customerId, '💬', `${provider ? provider.name : 'Your pro'} suggests $${amount.toFixed(2)} for "${contract.service}" (you offered $${Number(last.amount).toFixed(2)}).${note ? ` "${note}"` : ''} Open the booking to accept it or suggest another price.`, 'bookingUpdates', { section: 'bookings' });
    else await notify(contract.providerId, '💬', `${customer ? customer.name : 'The customer'} suggests $${amount.toFixed(2)} for "${contract.service}" (you asked $${Number(last.amount).toFixed(2)}).${note ? ` "${note}"` : ''} Open the booking to accept it, suggest another price, or decline.`, null, { section: 'bookings' });
    return { status: 200, body: { contract: updated } };
  });
  res.status(out.status).json(out.body);
});

// POST /api/contracts/:id/pay (v125) — the customer pays a price the pro
// accepted. In a test-mode country this is the test payment; real card or
// mobile money payments plug in here when they're switched on.
router.post('/contracts/:id/pay', requireAuth, requirePayer, requireCurrentTerms, async (req, res) => {
  const out = await priceLock(req.params.id, async () => {
    const contract = await db.find('contracts', c => c.id === req.params.id && c.customerId === req.user.sub);
    if (!contract) return { status: 404, body: { error: 'Booking not found' } };
    if (contract.status !== 'awaiting_payment') return { status: 400, body: { error: 'This booking isn\'t waiting for a payment.' } };
    const existing = await db.find('escrowTransactions', e => e.contractId === contract.id);
    if (existing && existing.paidBy === 'code') return { status: 400, body: { code: 'USE_CODE', next: { action: 'section', section: 'bookings', label: 'Open My Bookings' }, error: 'Pay this booking with your payment code (Pay now in My Bookings).' } };
    // v125: a card page that was opened but not finished: send the customer back to it.
    if (existing && (existing.paidBy === 'card' || existing.paidBy === 'momo') && existing.status === 'awaiting_payment') return { status: 200, body: { contract, escrow: null, payment: require('../customer-payments').publicPayment(existing) } };
    if (existing) return { status: 400, body: { error: 'This booking is already paid.' } };
    const expected = Number((req.body || {}).total);
    const total = Math.round(((contract.amount || 0) + (contract.serviceFee || 0)) * 100) / 100;
    if (expected && Math.abs(expected - total) > 0.005) return { status: 409, body: { code: 'PRICE_CHANGED', error: `The total is now $${total.toFixed(2)}. Check it and pay again.` } };
    if (contract.paymentDueAt && new Date(contract.paymentDueAt) < new Date()) {
      await require('../customer-payments').expireUnpaid();
      return { status: 400, body: { error: 'The time to pay for this booking ran out, so it was cancelled. Book again if you still need it.' } };
    }
    const escrow = await fundEscrowForContract({ ...contract, status: 'active' }, contract.customerId, contract.payCurrency);
    if (escrow && escrow.status === 'awaiting_payment') {
      return { status: 200, body: { contract, escrow: null, payment: require('../customer-payments').publicPayment(escrow) } };
    }
    const updated = await db.update('contracts', contract.id, { status: contract.statusAfterPayment || 'active', signedAt: new Date().toISOString().slice(0, 10), paymentDueAt: null, paidAt: new Date().toISOString() });
    const customer = await db.find('users', u => u.id === contract.customerId);
    await notify(contract.providerId, '✅', `${customer ? customer.name : 'The customer'} paid for "${contract.service}" ($${Number(contract.laborAmount != null ? contract.laborAmount : contract.amount).toFixed(2)}). Trothen holds it until the job is done. The booking is confirmed.`, null, { section: 'contracts' });
    return { status: 200, body: { contract: updated, escrow } };
  });
  res.status(out.status).json(out.body);
});

// POST /api/contracts/:id/agree — the customer accepts the pro's suggested price.
router.post('/contracts/:id/agree', requireAuth, requirePayer, requireCurrentTerms, async (req, res) => {
  const out = await priceLock(req.params.id, async () => {
    const contract = await db.find('contracts', c => c.id === req.params.id && c.customerId === req.user.sub);
    if (!contract) return { status: 404, body: { error: 'Booking not found' } };
    if (contract.status !== 'pending_agreement') return { status: 400, body: { error: 'This booking is no longer waiting for a price.' } };
    if (contract.waitingOn !== 'customer') return { status: 409, body: { error: 'Your price is with the pro. Wait for their answer.' } };
    const expected = Number((req.body || {}).amount);
    const price = Number(contract.laborAmount != null ? contract.laborAmount : contract.amount);
    if (expected && Math.abs(expected - price) > 0.005) return { status: 409, body: { code: 'PRICE_CHANGED', error: `The price is now $${price.toFixed(2)}. Check it and accept again.` } };
    if (contract.providerResponseDeadline && new Date(contract.providerResponseDeadline) < new Date()) {
      await require('../booking-scheduler').expireOneBooking(contract);
      return { status: 400, body: { error: 'This price ran out of time, so the booking expired. Book again if you still need the job done.' } };
    }
    const provider = await db.find('users', u => u.id === contract.providerId);
    if (contract.payMethod === 'cash' && !contract.ride) { // v125: rides use the driver's pass, not tokens
      const check = await require('../tokens').cashReady(provider, price);
      if (!check.ok) {
        await require('../tokens').nudgeCashNotReady(provider, check, price);
        return { status: 409, body: { code: 'PRO_CASH_NOT_READY', error: `${String(provider && provider.name || 'The pro').split(' ')[0]} can't take cash jobs at the moment, so this can't start as a cash job yet. Cancel and book again with "Protected by Trothen", or wait and try again later.` } };
      }
    }
    await db.update('contracts', contract.id, { agreedBy: 'customer', waitingOn: null });
    try {
      return await acceptAndStart({ ...contract, agreedBy: 'customer', waitingOn: null }, provider, { isDirectBooking: false, isJobSelection: false, customerAgreed: true });
    } catch (e) {
      if (e && e.status) return { status: e.status, body: { code: e.code, error: e.message } };
      throw e;
    }
  });
  res.status(out.status).json(out.body);
});

async function handleRespondOffer(req, res) {
  const { decision } = req.body || {};
  if (!['accept', 'decline'].includes(decision)) return res.status(400).json({ error: 'decision must be accept or decline' });
  const contract = await db.find('contracts', c => c.id === req.params.id && c.providerId === req.user.sub);
  if (!contract) return res.status(404).json({ error: 'Offer not found' });
  if (!['pending_agreement', 'pending_provider_confirmation'].includes(contract.status)) {
    return res.status(400).json({ error: `This booking is already ${contract.status} and can't be responded to again` });
  }
  // v168: a driver can't take a second ride while one is under way.
  // v202: on a shared trip, the other seats being under way is the point (every one of them a shared seat)
  if (decision === 'accept' && contract.ride && await db.find('contracts', c => c.id !== contract.id && c.providerId === contract.providerId && c.ride && c.status === 'active' && !(contract.ride.shared && c.ride.shared))) {
    return res.status(409).json({ code: 'RIDE_BUSY', error: 'Finish the ride you are on before accepting another.' });
  }

  // Lazy safety net: the scheduled sweep (src/booking-scheduler.js) should
  // have already caught this, but if it somehow hasn't run yet, don't let
  // a provider accept something past its own deadline — expire it right
  // now instead, with the same refund treatment.
  if (contract.providerResponseDeadline && new Date(contract.providerResponseDeadline) < new Date()) {
    const { expireOneBooking } = require('../booking-scheduler');
    await expireOneBooking(contract);
    return res.status(400).json({ error: 'The response window for this booking has already passed. It was automatically cancelled and refunded.' });
  }

  // Three real shapes share this endpoint: a negotiable Mutual Agreement
  // offer (pending_agreement, escrow funded on accept), a direct booking
  // (pending_provider_confirmation with no jobId, escrow already funded at
  // booking time), and a job-board hire (pending_provider_confirmation
  // WITH a jobId, escrow also already funded at selection time — see
  // POST /jobs/:id/select-provider). The job-board case is the only one
  // with real fallback candidates to reassign to if it falls through.
  const isJobSelection = contract.status === 'pending_provider_confirmation' && !!contract.jobId;
  const isDirectBooking = contract.status === 'pending_provider_confirmation' && !contract.jobId;

  if (decision === 'decline') {
    // v226: a courier said no to a Delivery request: it goes to the next nearest courier, with the money still held
    if (contract.delivery && contract.delivery.send) { const moved = await require('../send').passOn(contract, 'declined'); if (moved) return res.json({ contract: moved, escrow: null, passedOn: true }); }
    if (isDirectBooking || isJobSelection) {
      // Escrow was already funded at booking/selection time — declining
      // refunds it, same treatment as a cancellation.
      const escrow = await db.find('escrowTransactions', e => e.contractId === contract.id);
      if (escrow) await db.update('escrowTransactions', escrow.id, { status: 'refunded' });
    }
    const updated = await db.update('contracts', contract.id, { status: 'declined' });
    if (contract.ride && contract.ride.autoMatch) { await require('./rides.routes').passOnAutoMatch(updated); return res.json({ contract: updated, escrow: null, passedOn: true }); } // v197
    await proStore.giveBackStock(contract); // v105: goods go back on the shelf
    await require('../loyalty').givePointsBack(contract); // v109

    if (isJobSelection) {
      const job = await db.find('jobs', j => j.id === contract.jobId);
      if (job) await attemptJobReassignment(job, contract.providerId, contract.amount);
      return res.json({ contract: updated, escrow: null });
    }

    const provider = await db.find('users', u => u.id === req.user.sub);
    if (contract.delivery) { // v108: a driver said no to a delivery
      await require('../store-orders').deliveryEvent(contract, 'declined');
      return res.json({ contract: updated, escrow: null });
    }
    await notify(contract.customerId, '❌', `${provider ? provider.name : 'The provider'} can't take "${contract.service}" and declined the booking. Any held funds have been refunded. Try another provider.`, null, { section: 'bookings' });
    return res.json({ contract: updated, escrow: null });
  }

  const acceptingProvider = await db.find('users', u => u.id === req.user.sub);
  // v122: while the pro's own suggested price is waiting for the customer,
  // the pro can't also accept: the customer answers next.
  if (contract.status === 'pending_agreement' && contract.waitingOn === 'customer') {
    return res.status(409).json({ code: 'WAITING_ON_CUSTOMER', error: `You suggested $${Number(contract.laborAmount != null ? contract.laborAmount : contract.amount).toFixed(2)}. The customer answers next: they can accept it or suggest another price.` });
  }
  const out = await acceptAndStart(contract, acceptingProvider, { isDirectBooking, isJobSelection });
  return res.status(out.status).json(out.body);
}

// v122: the moment a price is agreed and the booking starts. Used when the
// pro accepts (a direct booking, a job-board hire, or the customer's latest
// offer) AND when the customer accepts the pro's suggested price, so both
// go through exactly the same payment steps. Returns { status, body }.
async function acceptAndStart(contract, acceptingProvider, { isDirectBooking, isJobSelection, customerAgreed }) {
  const reply = (status, body) => ({ status, body });
  const agreedWords = customerAgreed ? `You agreed ${acceptingProvider ? acceptingProvider.name.split(' ')[0] + '\'s' : 'the pro\'s'} price of $${contract.amount} for "${contract.service}".` : `Your offer of $${contract.amount} for "${contract.service}" was accepted.`;
  if (acceptingProvider && acceptingProvider.onHold) {
    return reply(403, { error: 'Your account is temporarily paused pending a quick review. You\'ll be able to accept new jobs again shortly. Contact support if you need this resolved sooner.' });
  }
  const workJob = contract.jobId ? await db.find('jobs', j => j.id === contract.jobId) : null;
  const workCat = workCategoryOf(contract, workJob, acceptingProvider);
  if (licenceBlocks(acceptingProvider, workCat)) {
    return reply(403, { error: `${workCat} requires a current, verified license on file before you can accept jobs. Add your license expiry date in Settings.` });
  }

  // v110: money-ordering fix. For a direct booking or a job-board hire,
  // escrow was already funded earlier (at booking/selection time) — the
  // work below just releases a held-back materials advance or looks the
  // existing escrow up, neither of which can newly fail, so marking the
  // contract active first is harmless. A NEGOTIABLE offer is different:
  // this is the very first charge attempt, made only now that the
  // provider has agreed to a price. That charge must happen BEFORE the
  // contract is written as 'active' in the database — otherwise a failed
  // charge (today, only a still-gated Liberia mobile-money collection)
  // would leave a booking that looks live and accepted with no payment
  // behind it at all.
  // v119: on a CASH job Trothen's commission (the pro's plan rate x the job
  // price) is taken from the pro's tokens now, before anything changes. If
  // they don't have enough the booking stays exactly as it was and they
  // are told how to top up. It never touches the customer's money.
  const tokens = require('../tokens');
  const cashLine = await tokens.chargeCashCommission(acceptingProvider, contract);
  let escrow;
  // v125: when the PRO accepts the customer's price, the customer pays next,
  // as a step they can see ("Pay $X"), instead of money moving silently. In
  // a payment-code country the code below is that step; in a test-mode
  // country the customer presses Pay in the app.
  if (!isDirectBooking && !isJobSelection && contract.payMethod !== 'cash' && !customerAgreed) {
    const customerNow = await db.find('users', u => u.id === contract.customerId);
    const opts = await require('../customer-payments').optionsFor(customerNow && customerNow.country);
    if (opts.protectedMode === 'simulated' || opts.protectedMode === 'card') {
      // v201: a ride can't hold the driver for a day: the rider has a few minutes to pay (ridePayMinutes)
      const payMin = contract.ride ? (Number(await require('../platform-settings').getSetting('ridePayMinutes')) || 5) : null;
      const due = new Date(Date.now() + (payMin ? payMin * 60 * 1000 : 24 * 60 * 60 * 1000)).toISOString();
      const waiting = await db.update('contracts', contract.id, { status: 'awaiting_payment', statusAfterPayment: 'active', paymentDueAt: due, waitingOn: null, agreedBy: 'provider', agreedAt: new Date().toISOString() });
      await settleJobAfterAgreement(waiting);
      const total = Math.round(((contract.amount || 0) + (contract.serviceFee || 0)) * 100) / 100;
      await notify(contract.customerId, '💳', `${acceptingProvider ? acceptingProvider.name : 'Your pro'} accepted your price of $${Number(contract.laborAmount != null ? contract.laborAmount : contract.amount).toFixed(2)} for "${contract.service}". Pay $${total.toFixed(2)} in My Bookings to confirm it. Nothing is booked until you pay.`, 'bookingUpdates', { section: 'bookings' });
      return reply(200, { contract: waiting, escrow: null, needsPayment: true });
    }
  }
  if (!isDirectBooking && !isJobSelection && contract.payMethod !== 'cash') {
    // Pass a would-be-active copy (not yet written) so fundEscrowForContract
    // sees the right status for its materials-advance-release check.
    escrow = await fundEscrowForContract({ ...contract, status: 'active' }, contract.customerId, contract.payCurrency);
    // v119: in a payment-code country the accepted offer waits for the customer's payment.
    if (escrow && escrow.status === 'awaiting_payment') {
      const waiting = await db.update('contracts', contract.id, { status: 'awaiting_payment', statusAfterPayment: 'active', waitingOn: null });
      await settleJobAfterAgreement(waiting); // v125
      await notify(contract.customerId, '💳', `${agreedWords} To start, ${require('../customer-payments').howToPayWords(escrow)}`, 'bookingUpdates', { section: 'bookings' }); // v125
      return reply(200, { contract: waiting, escrow: null, payment: require('../customer-payments').publicPayment(escrow) });
    }
  }
  const updated = await db.update('contracts', contract.id, { status: 'active', signedAt: new Date().toISOString().slice(0, 10), ...(contract.status === 'pending_agreement' ? { waitingOn: null } : {}) });
  if (contract.status === 'pending_agreement') await settleJobAfterAgreement(updated); // v125: a price agreed for a posted job
  // v160: a Driver Pass or a free credit takes no tokens, so there is nothing to report (it said "NaN tokens" for a pass)
  if (cashLine && !cashLine.free && !cashLine.pass && Number.isFinite(Number(cashLine.tokens))) await notify(acceptingProvider.id, '🪙', `${-cashLine.tokens} tokens of commission were taken for cash job "${contract.service}". Balance: ${cashLine.balanceAfter} tokens. Collect the agreed price from the customer after the work.`, null, { section: 'tokens' });
  if (isDirectBooking) {
    // Already funded at booking time — but the materials advance was
    // deliberately held back until now (see fundEscrowForContract). This
    // is the actual confirmation moment, so release it now if one exists.
    escrow = await db.find('escrowTransactions', e => e.contractId === contract.id);
    if (escrow && escrow.materialsAdvanceAmount > 0 && !escrow.materialsAdvanceReleased) {
      await db.update('escrowTransactions', escrow.id, { materialsAdvanceReleased: true });
      escrow = { ...escrow, materialsAdvanceReleased: true };
    }
  } else if (isJobSelection) {
    // Already funded at selection time — this is the actual confirmation
    // moment. This is also the real "job's filled" moment: only now do
    // the other candidates who responded actually get dismissed.
    escrow = await db.find('escrowTransactions', e => e.contractId === contract.id);
    const match = await db.find('matches', m => m.jobId === contract.jobId && m.providerId === contract.providerId);
    const job = await db.find('jobs', j => j.id === contract.jobId);
    if (job) await finalizeJobSelection(job, match ? match.id : null);
  }
  const confirmMessage = (isDirectBooking || isJobSelection)
    ? `Your booking for "${contract.service}" was confirmed by the provider.`
    : contract.payMethod === 'cash' ? `${agreedWords} This is a cash job: pay the pro directly once the work is done.` : `${agreedWords} Your payment is held by Trothen and the booking is confirmed.`;
  if (customerAgreed && acceptingProvider) await notify(acceptingProvider.id, '🤝', `The customer accepted your price of $${contract.amount} for "${contract.service}". The booking is confirmed${contract.status === 'awaiting_payment' ? ' once they pay' : ''}.`, null, { section: 'bookings' });
  if (contract.delivery) await require('../store-orders').deliveryEvent(contract, 'accepted'); // v108: tells the customer and the seller
  else await notify(contract.customerId, '🤝', confirmMessage, null, { section: 'bookings' });
  return reply(200, { contract: updated, escrow });
}

// v128: PATCH /api/contracts/:id/job-location { jobLocation, landmark }
// The customer sets or corrects where the job is, any time before the pro
// arrives. Many bookings were made with no pin at all, which left the pro
// with nowhere to navigate to. The pro is told straight away, and the trip
// map uses the new spot on its next refresh.
router.patch('/contracts/:id/job-location', requireAuth, requireRole('customer'), async (req, res) => {
  const contract = await db.find('contracts', c => c.id === req.params.id && c.customerId === req.user.sub);
  if (!contract) return res.status(404).json({ error: 'Booking not found' });
  if (contract.ride) return res.status(400).json({ error: 'Rides set their pick-up when they are requested.' });
  if (contract.arrivedAt || !['pending_agreement', 'pending_provider_confirmation', 'awaiting_payment', 'active'].includes(contract.status)) {
    return res.status(400).json({ error: 'The location can only be changed before the pro arrives.' });
  }
  const where = readJobLocation(req.body);
  if (where.error) return res.status(400).json({ error: where.error });
  if (!where.jobLocation && !(where.landmark && where.landmark.length >= 5)) {
    return res.status(400).json({ error: 'Pin the location, choose it on a map, or describe a landmark (at least 5 characters).' });
  }
  const patch = {
    jobLocation: where.jobLocation || contract.jobLocation || null, // a landmark alone keeps an existing pin
    landmark: where.landmark || contract.landmark || null,
    locationUpdatedAt: new Date().toISOString(),
  };
  // The address shown on the booking follows the new landmark when there was no real street address.
  if (where.landmark && (!contract.address || contract.address === contract.landmark || contract.address === 'Location pinned on the map')) patch.address = where.landmark;
  if (!patch.address && !contract.address) patch.address = patch.landmark || 'Location pinned on the map';
  const updated = await db.update('contracts', contract.id, patch);
  if (contract.jobId) { try { await db.update('jobs', contract.jobId, { jobLocation: patch.jobLocation, landmark: patch.landmark }); } catch (e) { /* the booking is what counts */ } }
  if (!['pending_agreement', 'awaiting_payment'].includes(contract.status) || contract.statusAfterPayment === 'active') {
    const customer = await db.find('users', u => u.id === req.user.sub);
    await notify(contract.providerId, '📍', `${require('../arrival-time').personName(customer, 'The customer')} ${contract.jobLocation ? 'updated' : 'set'} the job location for "${contract.service}". Open My Contracts or the trip to view it.`, 'bookingUpdates', { section: 'contracts' });
  }
  res.json({ contract: updated });
});

// GET /api/contracts/mine — works for both customers and providers
router.get('/contracts/mine', requireAuth, async (req, res) => {
  const field = req.user.role === 'provider' ? 'providerId' : 'customerId';
  const contracts = await db.filter('contracts', c => c[field] === req.user.sub && !c.rental /* v180: rentals are in Market → Rentals */ && !(field === 'providerId' && c.status === 'awaiting_payment' && (c.statusAfterPayment !== 'active' || c.storeOrder))
    && !(c.topUpFor && (field === 'providerId' || c.status !== 'awaiting_payment'))); // v157: an extra or a tip shows only to the customer, only while it waits to be paid  // v148 audit: an unpaid goods order stays hidden from the seller // v119: a pro sees a new booking once it is paid (an offer they already accepted stays in view)
  const withNames = await Promise.all(contracts.map(async c => {
    const customer = await db.find('users', u => u.id === c.customerId);
    const provider = await db.find('users', u => u.id === c.providerId);
    const escrow = await db.find('escrowTransactions', e => e.contractId === c.id);
    const reviewed = !!(await db.find('reviews', r => r.contractId === c.id));
    return { ...c, customerName: customer ? customer.name : 'Customer', providerName: provider ? provider.name : 'Provider', escrow, reviewed };
  }));
  res.json({ contracts: withNames });
});

// GET /api/contracts/:id/pdf — a real, downloadable record of the contract,
// meant to actually work if someone needs to hand it to a lawyer or a court
// over a dispute — not a screenshot, and not a bare data dump either. That
// means: a plain-language declaration of what the document is, full
// identification of both parties, a real chronological timeline (not just
// a snapshot), a short explanation of how Trothen's escrow/dispute process
// works (a reader outside the platform won't know this), the review if one
// exists, and a verification ID so the document can't be casually altered
// without it being obvious.
router.get('/contracts/:id/pdf', requireAuth, async (req, res) => {
  let contract = await db.find('contracts', c => c.id === req.params.id && (c.customerId === req.user.sub || c.providerId === req.user.sub));
  // v109: an admin used to be able to download ANY contract, whatever place
  // or team they look after. Now only the teams that handle bookings
  // (disputes, finance, legal, customer service) or the admin for the
  // customer's or the pro's area can.
  if (!contract && req.user.role === 'admin') {
    const c = await db.find('contracts', x => x.id === req.params.id);
    const admin = await db.find('users', u => u.id === req.user.sub);
    if (c && admin) {
      const okTeam = admin.isSuperAdmin || !admin.adminDepartment || ['disputes', 'financial', 'legal', 'customer_service'].includes(admin.adminDepartment);
      const covers = require('../admin-scope').adminScopeFor(admin);
      const [cu, pr] = [await db.find('users', u => u.id === c.customerId), await db.find('users', u => u.id === c.providerId)];
      if (okTeam && (covers(cu) || covers(pr))) contract = c;
    }
  }
  if (!contract) return res.status(404).json({ error: 'Contract not found' });

  const customer = await db.find('users', u => u.id === contract.customerId);
  const provider = await db.find('users', u => u.id === contract.providerId);
  const escrow = await db.find('escrowTransactions', e => e.contractId === contract.id);
  const dispute = await db.find('disputes', d => d.contractId === contract.id);
  const review = await db.find('reviews', r => r.contractId === contract.id);

  const PDFDocument = require('pdfkit');
  const path = require('path');
  const fs = require('fs');
  const crypto = require('crypto');
  const logoPath = path.join(__dirname, '..', 'assets', 'trothen-logo.png');

  const doc = new PDFDocument({ size: 'LETTER', margin: 0, bufferPages: true });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="Trothen-Contract-${contract.bookingNumber || contract.id}.pdf"`);
  doc.pipe(res);

  const navy = '#12161F';
  const slate = '#5A5F6C';
  const gold = '#B08A3E';
  const cream = '#F5F3ED';
  const pageWidth = 612; // LETTER width in points
  const pageBottom = 700; // leave room for the footer below this
  const margin = 56;
  const contentWidth = pageWidth - margin * 2;
  const generatedAt = new Date();

  // A short, stable checksum tying this document's content to a specific
  // moment — not cryptographic proof of anything, but enough that a
  // casually altered copy (a changed amount, a swapped name) won't match
  // if someone checks it against Trothen's own records.
  const verificationId = crypto.createHash('sha256')
    .update(`${contract.id}|${contract.status}|${contract.amount}|${escrow ? escrow.status : 'none'}|${generatedAt.toISOString()}`)
    .digest('hex').slice(0, 16).toUpperCase();

  function drawLetterhead() {
    doc.rect(0, 0, pageWidth, 118).fill(navy);
    if (fs.existsSync(logoPath)) doc.image(logoPath, margin, 28, { width: 56, height: 56 });
    doc.fillColor('#FFFFFF').fontSize(22).font('Helvetica-Bold').text('TROTHEN', margin + 70, 36);
    doc.fillColor(gold).fontSize(10).font('Helvetica-Bold').text('SERVICE CONTRACT & ESCROW RECORD', margin + 70, 62, { characterSpacing: 1.2 });
    doc.fillColor('#B7BAC2').fontSize(8.5).font('Helvetica').text('AI-Matched · Identity-Verified · Escrow-Protected', margin + 70, 78);
    doc.fillColor('#B7BAC2').fontSize(8).font('Helvetica').text(`Generated ${generatedAt.toLocaleString('en-US')}`, margin, 96, { width: contentWidth - 140 });
    doc.fillColor('#FFFFFF').fontSize(13).font('Helvetica-Bold').text(`#${contract.bookingNumber || contract.id}`, pageWidth - margin - 150, 90, { width: 150, align: 'right' });
  }

  function drawContinuationHeader() {
    doc.fillColor(slate).fontSize(8).font('Helvetica-Bold').text(`TROTHEN — CONTRACT #${contract.bookingNumber || contract.id} (CONTINUED)`, margin, 32, { characterSpacing: 0.5 });
    doc.strokeColor('#D8D3C8').lineWidth(0.5).moveTo(margin, 48).lineTo(pageWidth - margin, 48).stroke();
  }

  let y;
  drawLetterhead();
  y = 148;

  // Ensures a section never gets split awkwardly across a page break — if
  // there isn't room left for what's coming, start a fresh page first.
  function ensureSpace(neededHeight) {
    if (y + neededHeight > pageBottom) {
      doc.addPage();
      drawContinuationHeader();
      y = 66;
    }
  }

  function sectionHeader(title) {
    ensureSpace(50);
    doc.rect(margin, y, contentWidth, 20).fill(cream);
    doc.fillColor(navy).fontSize(10).font('Helvetica-Bold').text(title.toUpperCase(), margin + 10, y + 5, { characterSpacing: 0.8 });
    y += 30;
  }

  function row(label, value) {
    ensureSpace(38);
    doc.fillColor(slate).fontSize(8.5).font('Helvetica-Bold').text(label.toUpperCase(), margin, y, { characterSpacing: 0.4 });
    doc.fillColor(navy).fontSize(11.5).font('Helvetica').text(value || '—', margin, y + 12, { width: contentWidth });
    y += 38;
  }

  function twoColumnRow(labelA, valueA, labelB, valueB) {
    ensureSpace(38);
    const colWidth = contentWidth / 2 - 10;
    doc.fillColor(slate).fontSize(8.5).font('Helvetica-Bold').text(labelA.toUpperCase(), margin, y, { characterSpacing: 0.4 });
    doc.fillColor(navy).fontSize(11.5).font('Helvetica').text(valueA || '—', margin, y + 12, { width: colWidth });
    doc.fillColor(slate).fontSize(8.5).font('Helvetica-Bold').text(labelB.toUpperCase(), margin + colWidth + 20, y, { characterSpacing: 0.4 });
    doc.fillColor(navy).fontSize(11.5).font('Helvetica').text(valueB || '—', margin + colWidth + 20, y + 12, { width: colWidth });
    y += 38;
  }

  function paragraph(text, opts = {}) {
    const height = doc.heightOfString(text, { width: contentWidth, lineGap: 2 });
    ensureSpace(height + 8);
    doc.fillColor(opts.color || slate).fontSize(opts.size || 9).font(opts.font || 'Helvetica').text(text, margin, y, { width: contentWidth, lineGap: 2 });
    y += height + (opts.gapAfter ?? 10);
  }

  // ── OPENING DECLARATION ─────────────────────────────────────────────────
  // States plainly, in the first thing anyone reads, what this document is
  // and what it's for — a lawyer or clerk unfamiliar with Trothen should not
  // have to guess.
  paragraph(
    `This document certifies the terms and current status of a service engagement facilitated through the Trothen platform between the customer and service provider identified below. It is generated on request directly from Trothen's records and reflects the state of the booking as of the date and time shown above.`,
    { color: navy, size: 9.5, gapAfter: 14 }
  );

  sectionHeader('Booking Summary');
  twoColumnRow('Booking Number', contract.bookingNumber || contract.id, 'Current Status', contract.status.charAt(0).toUpperCase() + contract.status.slice(1));
  row('Internal Reference ID', contract.id);

  sectionHeader('Parties to This Agreement');
  // v147: phone and email appear on the agreement only once the booking is
  // confirmed (or was completed); before that it says how to reach them.
  const showContact = ['active', 'disputed', 'completed', 'released'].includes(contract.status);
  const reach = (u) => showContact ? `  ·  ${u.email}${u.phone ? '  ·  ' + u.phone : ''}` : '  ·  contact details shared once the booking is confirmed';
  row('Customer', customer
    ? `${customer.name}${reach(customer)}${customer.city ? '  ·  ' + customer.city + (customer.country ? ', ' + customer.country : '') : ''}`
    : 'Account no longer available');
  row('Service Provider', provider
    ? `${provider.name}${reach(provider)}${provider.city ? '  ·  ' + provider.city + (provider.country ? ', ' + provider.country : '') : ''}`
    : 'Account no longer available');

  sectionHeader('Service Details');
  row('Service Requested', contract.service);
  if (contract.date) row('Scheduled Date & Time', `${contract.date}${contract.time ? '  ·  ' + require('../booking-rules').time12(require('../booking-rules').clockHM(contract.time) || contract.time) : ''}`); // v156: "2:30 PM", whatever form the time was saved in
  if (contract.address) row('Service Address', contract.address);
  // v96: for places with no street address, the agreement names the spot.
  if (contract.landmark && contract.landmark !== contract.address) row('Landmark', contract.landmark);
  if (contract.jobLocation && typeof contract.jobLocation.latitude === 'number') {
    const A = '23456789CFGHJMPQRVWX';
    let a = Math.floor((Math.min(Math.max(contract.jobLocation.latitude, -90), 90 - 1e-9) + 90) * 8000);
    let b = Math.floor(((((contract.jobLocation.longitude + 180) % 360) + 360) % 360) * 8000);
    let code = '';
    for (let i = 0; i < 5; i++) { code = A[a % 20] + A[b % 20] + code; a = Math.floor(a / 20); b = Math.floor(b / 20); }
    row('Location pin', `Plus Code ${code.slice(0, 8)}+${code.slice(8)}  (${contract.jobLocation.latitude}, ${contract.jobLocation.longitude})`);
  }
  twoColumnRow('Agreed Amount (USD)', `$${contract.amount}`, 'Contract Signed', contract.signedAt || new Date(contract.createdAt).toLocaleDateString());
  // v105: goods bought from the pro's store as part of this booking.
  if (Array.isArray(contract.storeItems) && contract.storeItems.length) {
    sectionHeader('Goods From the Pro\'s Store');
    for (const i of contract.storeItems) row(String(i.name).slice(0, 80), `${i.qty} x $${Number(i.unitPrice).toFixed(2)}${i.unit ? ' per ' + i.unit : ''}  =  $${Number(i.lineTotal).toFixed(2)}`);
    twoColumnRow('Goods Total', `$${Number(contract.storeGoodsTotal || 0).toFixed(2)}`, contract.goodsOnly ? 'Job' : 'Job Amount', contract.goodsOnly ? 'Goods only, no job' : `$${Number(contract.laborAmount || 0).toFixed(2)}`);
    row('Store Purchase Fee', `$${Number(contract.storeFee || 0).toFixed(2)} (a flat fee to Trothen, paid by ${contract.storeFeePaidBy === 'pro' ? 'the pro out of the goods money' : 'the customer'}; no commission is taken on goods)`);
  }
  if (contract.handover && ((contract.handover.pickup || []).length || (contract.handover.dropoff || []).length)) {
    sectionHeader('Pick-up and Drop-off Record');
    const who = (e) => e.by === 'provider' ? 'the pro' : 'the customer';
    const where = (e) => e.location ? `  ·  at ${e.location.latitude}, ${e.location.longitude}` : '  ·  no location recorded';
    for (const e of (contract.handover.pickup || [])) row('Pick-up', `${new Date(e.at).toLocaleString('en-US')}  ·  ${e.photoUrls.length} photo${e.photoUrls.length === 1 ? '' : 's'} by ${who(e)}${where(e)}${e.note ? '  ·  ' + e.note : ''}`);
    for (const e of (contract.handover.dropoff || [])) row('Drop-off', `${new Date(e.at).toLocaleString('en-US')}  ·  ${e.photoUrls.length} photo${e.photoUrls.length === 1 ? '' : 's'} by ${who(e)}${where(e)}${e.note ? '  ·  ' + e.note : ''}`);
    if ((contract.handover.trail || []).length > 1) row('Route recorded', `${contract.handover.trail.length} positions from the pro's phone between pick-up and drop-off`);
  }

  sectionHeader('Escrow & Payment');
  if (escrow) {
    twoColumnRow('Escrow Amount (USD)', `$${escrow.amount}`, 'Escrow Status', escrow.status.charAt(0).toUpperCase() + escrow.status.slice(1));
    if (escrow.materialsAdvanceAmount > 0) {
      twoColumnRow('Materials Advance', `$${escrow.materialsAdvanceAmount} (released ${escrow.materialsAdvanceReleased ? 'immediately upon booking' : 'pending'})`, 'Remaining Held in Escrow', `$${(escrow.amount - escrow.materialsAdvanceAmount).toFixed(2)}`);
    }
    // Real local-currency payment record, when the customer chose to pay
    // in their own currency rather than USD — the USD figure above always
    // stays the accounting figure of record; this shows what the customer
    // actually paid.
    if (escrow.paidCurrency && escrow.paidCurrency !== 'USD' && escrow.paidAmountLocal) {
      row('Amount Charged to Customer', `${escrow.paidAmountLocal} ${escrow.paidCurrency}  (${escrow.exchangeRateNote || 'converted at time of payment'})`);
    }
  } else {
    row('Escrow Status', 'No escrow was funded for this booking. See status above');
  }

  // ── NEGOTIATION RECORD ────────────────────────────────────────────────
  // Only present for jobs where the customer picked a provider out of
  // several who responded to an open job post — a snapshot of the actual
  // chat that led to this price and terms, taken at the moment the
  // customer hired this provider (see POST /jobs/:id/select-provider).
  // Frozen at that point on purpose: later messages between the same two
  // people (about a different job, or just chit-chat) shouldn't quietly
  // become part of this contract's record.
  if (Array.isArray(contract.negotiationTranscript) && contract.negotiationTranscript.length) {
    sectionHeader('Negotiation Record');
    paragraph(
      `The messages below were exchanged between the customer and provider before this booking was confirmed, and are preserved here exactly as sent. This is the actual conversation that led to the terms above, not a summary.`,
      { gapAfter: 10 }
    );
    for (const msg of contract.negotiationTranscript) {
      const who = msg.from === 'customer' ? (customer ? customer.name : 'Customer') : (provider ? provider.name : 'Provider');
      const when = new Date(msg.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      row(`${who} — ${when}`, msg.text);
    }
  }

  // ── TIMELINE ─────────────────────────────────────────────────────────────
  // A dispute or legal review cares about sequence as much as current
  // state — when was this actually booked, completed, contested. Built
  // only from events that genuinely happened for this contract, never a
  // fabricated or assumed step.
  const timelineEvents = [];
  timelineEvents.push({ date: new Date(contract.createdAt), label: 'Booking created and contract formed' });
  if (escrow) timelineEvents.push({ date: new Date(escrow.createdAt), label: `Escrow funded ($${escrow.amount})` });
  if (contract.onMyWayAt) timelineEvents.push({ date: new Date(contract.onMyWayAt), label: `Provider marked on the way${contract.onMyWayLocation ? ' (GPS location recorded)' : ''}` });
  if (contract.arrivedAt) timelineEvents.push({ date: new Date(contract.arrivedAt), label: `Provider marked arrived${contract.arrivedLocation ? ' (GPS location recorded)' : ''}` });
  if (dispute) timelineEvents.push({ date: new Date(dispute.createdAt), label: `Dispute opened: "${dispute.reason}"` });
  if (dispute && dispute.status === 'resolved') timelineEvents.push({ date: new Date(dispute.resolvedAt || dispute.createdAt), label: 'Dispute resolved and escrow released' });
  if (contract.status === 'completed' && escrow && escrow.status === 'released') timelineEvents.push({ date: generatedAt, label: 'Marked complete. Escrow released to provider' });
  timelineEvents.sort((a, b) => a.date - b.date);

  sectionHeader('Timeline');
  for (const ev of timelineEvents) {
    row(ev.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }), ev.label);
  }

  if (review) {
    sectionHeader('Customer Review');
    row('Rating Given', `${review.stars} out of 5 stars`);
    if (review.text) row('Review Text', review.text);
  }

  if (dispute) {
    sectionHeader('Dispute Record');
    row('Reason Filed', dispute.reason);
    twoColumnRow('Dispute Status', dispute.status.charAt(0).toUpperCase() + dispute.status.slice(1), 'Opened', new Date(dispute.createdAt).toLocaleDateString());
  }

  // ── HOW ESCROW & DISPUTES WORK ───────────────────────────────────────────
  // Written for a reader who has never used Trothen — a lawyer, a judge, a
  // bank — so the record above makes sense without needing to ask the
  // parties to explain the platform first.
  sectionHeader("How Trothen's Escrow & Dispute Process Works");
  paragraph(
    `Under Trothen's terms of service, payment for a booking is collected from the customer and held in escrow, not released to the provider until the customer confirms the work was completed. Either party may raise a dispute before that confirmation, which freezes the contract and holds escrow in place pending review. A resolved dispute results in escrow being released to the provider, refunded to the customer, or otherwise apportioned according to Trothen's review of the matter. This structure is designed so that no party is paid, or loses funds, before the outcome of the booking is settled.`,
    { gapAfter: 14 }
  );

  ensureSpace(70);
  doc.strokeColor('#D8D3C8').lineWidth(1).moveTo(margin, y).lineTo(pageWidth - margin, y).stroke();
  y += 16;
  doc.fillColor(navy).fontSize(9).font('Helvetica-Bold').text('RECORD OF AGREEMENT', margin, y, { characterSpacing: 0.6 });
  y += 16;
  paragraph(
    `This contract was formed electronically when both parties confirmed the booking through the Trothen platform, and constitutes the agreement between the customer and provider named above for the service described. No physical signature is required for a Trothen contract to be valid. This printout reflects Trothen's records as of the moment it was generated; the authoritative, continuously updated record remains within Trothen's systems and may be requested again at any time by either party to this agreement.`,
    { size: 8.5 }
  );

  // ── FOOTER (every page) ──────────────────────────────────────────────
  const pageRange = doc.bufferedPageRange();
  for (let i = pageRange.start; i < pageRange.start + pageRange.count; i++) {
    doc.switchToPage(i);
    const footerY = 740;
    doc.strokeColor('#D8D3C8').lineWidth(0.5).moveTo(margin, footerY).lineTo(pageWidth - margin, footerY).stroke();
    doc.fillColor(slate).fontSize(7.5).font('Helvetica').text(
      `Verification ID ${verificationId} · This document is a system-generated record reflecting the state of the contract, escrow, and any dispute at the time of generation. Provided for the parties' own recordkeeping.`,
      margin, footerY + 8, { width: contentWidth - 90 }
    );
    doc.fillColor(slate).fontSize(7.5).font('Helvetica').text(
      `Page ${i - pageRange.start + 1} of ${pageRange.count}`,
      pageWidth - margin - 90, footerY + 8, { width: 90, align: 'right' }
    );
    doc.fillColor(gold).fontSize(7.5).font('Helvetica-Bold').text(require('../platform-settings').supportEmailCached(), margin, footerY + 26); // v95
  }

  doc.end();
});

// POST /api/reviews — leave a review for a completed contract (customer only,
// once per contract). Recomputes the provider's average rating from every
// real review on file, so the rating shown across the app becomes genuine
// customer feedback instead of a static seeded number.
router.post('/reviews', requireAuth, requireRole('customer'), async (req, res) => {
  const { contractId, stars, text, trusted } = req.body || {};
  const errors = validate([
    ['stars', Number.isInteger(stars) && stars >= 1 && stars <= 5, 'Rating must be between 1 and 5 stars'],
    ['text', isNonEmptyString(text, { min: 5, max: 500 }), 'Review must be between 5 and 500 characters'],
  ]);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  { const r = require('../validators').cleanText(text, { label: 'Your review', min: 3, max: 500, multiline: true }); if (r.error) return res.status(400).json({ error: r.error }); } // v187: words, not only symbols or emoji
  if (trusted !== undefined && trusted !== null && typeof trusted !== 'boolean') {
    return res.status(400).json({ error: 'trusted must be true, false, or omitted' });
  }

  const contract = await db.find('contracts', c => c.id === contractId && c.customerId === req.user.sub);
  if (!contract) return res.status(404).json({ error: 'Contract not found' });
  if (contract.status !== 'completed') {
    return res.status(400).json({ error: 'You can only review a job after it is marked complete' });
  }
  const existing = await db.find('reviews', r => r.contractId === contractId);
  if (existing) return res.status(409).json({ error: "You've already reviewed this job" });

  const customer = await db.find('users', u => u.id === req.user.sub);
  const review = {
    id: `rev_${nanoid(10)}`,
    contractId,
    providerId: contract.providerId,
    authorName: customer ? customer.name : 'Customer',
    stars,
    text: text.trim(),
    trusted: trusted === undefined ? null : trusted,
    createdAt: new Date().toISOString(),
  };
  await db.insert('reviews', review);

  // Recompute the provider's average rating from every review on file.
  const allReviews = await db.filter('reviews', r => r.providerId === contract.providerId);
  const avg = allReviews.reduce((s, r) => s + r.stars, 0) / allReviews.length;
  // Trust rate: the real % of customers who answered the trust question
  // and said yes — only counted among reviews that actually answered it
  // (trusted !== null), since this is deliberately optional and an
  // unanswered question shouldn't silently count against (or for)
  // anyone. Feeds into the Trust Score as its own component — see
  // src/provider-score.js.
  const answeredTrust = allReviews.filter(r => r.trusted !== null && r.trusted !== undefined);
  const trustRatePercent = answeredTrust.length ? Math.round((answeredTrust.filter(r => r.trusted).length / answeredTrust.length) * 100) : null;
  await db.update('users', contract.providerId, { rating: Math.round(avg * 10) / 10, trustRatePercent, trustRatingSampleSize: answeredTrust.length });

  await notify(contract.providerId, '⭐', `New ${stars}-star review: "${text.trim().slice(0, 60)}${text.length > 60 ? '…' : ''}"`, null, { section: 'bookings' });
  if (trusted === false) {
    await notify(contract.providerId, '⚠️', `A customer indicated they didn't fully trust you on a recent job. Your trust rate is now ${trustRatePercent}%.`, null, { section: 'verification' });
  }
  const { awardLoyaltyPoint } = require('../loyalty');
  await awardLoyaltyPoint(req.user.sub, 'review');

  res.status(201).json({ review });
});

// POST /api/disputes — customer or provider raises a real dispute against a
// contract they're actually party to. Previously the UI claimed "customer/
// provider-raised disputes" but no such endpoint existed at all — only
// admins could resolve pre-existing (seeded) disputes.
router.post('/disputes', requireAuth, disputeLimiter, async (req, res) => {
  const { contractId, reason } = req.body || {};
  const errors = validate([
    ['contractId', isNonEmptyString(contractId), 'A booking must be selected'],
    ['reason', isNonEmptyString(reason, { min: 10, max: 500 }), 'Describe the issue in at least 10 characters'],
  ]);
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  { const r = require('../validators').cleanText(reason, { label: 'What went wrong', min: 10, max: 500, words: true, multiline: true }); if (r.error) return res.status(400).json({ error: r.error }); } // v187: in words

  const contract = await db.find('contracts', c =>
    c.id === contractId && (c.customerId === req.user.sub || c.providerId === req.user.sub)
  );
  if (!contract) return res.status(404).json({ error: 'Booking not found' });
  if (contract.ride && contract.ride.cash) { // v113: a cash ride has no held money to refund or release
    return res.status(400).json({ code: 'USE_RIDE_REPORT', next: { action: 'section', section: 'rides', label: 'Open my rides' }, error: 'This ride was paid in cash, so there is no held payment to dispute. Use the problem button on the ride to tell the Trothen team what happened.' });
  }
  if (contract.status === 'disputed') {
    return res.status(409).json({ error: 'There is already an open dispute on this booking' });
  }
  if (contract.status !== 'active') {
    return res.status(400).json({ error: `This booking is ${contract.status} and can no longer be disputed` });
  }
  const existing = await db.find('disputes', d => d.contractId === contractId && d.status !== 'resolved');
  if (existing) return res.status(409).json({ error: 'There is already an open dispute on this booking' });

  const customer = await db.find('users', u => u.id === contract.customerId);
  const provider = await db.find('users', u => u.id === contract.providerId);
  const dispute = {
    id: `dp_${nanoid(10)}`,
    contractId,
    reason: reason.trim(),
    amount: contract.amount,
    status: 'open',
    parties: `${provider ? provider.name : 'Provider'} ↔ ${customer ? customer.name : 'Customer'}`,
    createdAt: new Date().toISOString(),
  };
  await db.insert('disputes', dispute);
  await db.update('contracts', contractId, { status: 'disputed' });

  // Notify whichever party didn't raise the dispute.
  const otherPartyId = req.user.sub === contract.customerId ? contract.providerId : contract.customerId;
  await notify(otherPartyId, '⚠️', `A dispute was opened on "${contract.service}". Our team is reviewing it.`, 'bookingUpdates', { section: 'bookings' });

  // Real fraud/safety screening — checks both parties for an unusual
  // pattern of repeat disputes, not just this one.
  const { checkRapidDisputes } = require('../fraud-detection');
  await checkRapidDisputes(contract.customerId);
  await checkRapidDisputes(contract.providerId);

  res.status(201).json({ dispute });
});

// Item: disputes had no way to actually attach evidence — a photo of bad
// work, a screenshot, a receipt — the dispute team only ever had the
// typed reason to go on. Storage/validation reuse the exact same private,
// magic-byte-verified pattern already used for identity documents (see
// verificationDocStorage in src/routes/misc.routes.js) — evidence is
// just as sensitive as an ID document and gets the same protection.
const disputeEvidenceStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, require('../uploads').PRIVATE_UPLOADS_DIR),
  filename: (req, file, cb) => {
    const ext = file.mimetype === 'application/pdf' ? '.pdf' : (path.extname(file.originalname).toLowerCase() || '.jpg');
    cb(null, `dispute_ev_${req.params.id}_${nanoid(16)}${ext}`);
  },
});
const disputeEvidenceFileFilter = (req, file, cb) => {
  const allowed = ['image/jpeg', 'image/png', 'application/pdf'];
  if (!allowed.includes(file.mimetype)) return cb(new Error('Evidence must be a JPEG, PNG, or PDF file'));
  cb(null, true);
};
const uploadDisputeEvidence = multer({ storage: disputeEvidenceStorage, fileFilter: disputeEvidenceFileFilter, limits: { fileSize: 10 * 1024 * 1024 } });

// Real permission check shared by all three routes below: a caller may
// touch a dispute's evidence only if they're one of its two actual
// parties (customer or provider on the underlying contract), OR they're
// an admin whose department can already see disputes at all
// (disputes/customer_service/legal — the same list GET /admin/disputes
// itself uses — or a super admin). Everyone else gets a flat 404 rather
// than a 403, so a dispute's existence isn't confirmable by a stranger
// probing IDs.
async function canAccessDisputeEvidence(req, dispute) {
  const contract = await db.find('contracts', c => c.id === dispute.contractId);
  if (contract && (contract.customerId === req.user.sub || contract.providerId === req.user.sub)) return true;
  const me = await db.find('users', u => u.id === req.user.sub);
  if (!me || me.role !== 'admin') return false;
  if (me.isSuperAdmin) return true;
  return ['disputes', 'customer_service', 'legal'].includes(me.adminDepartment);
}

// POST /api/disputes/:id/evidence — upload one piece of evidence.
router.post('/disputes/:id/evidence', requireAuth, (req, res, next) => {
  uploadDisputeEvidence.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Evidence upload failed' });
    next();
  });
}, async (req, res) => {
  const dispute = await db.find('disputes', d => d.id === req.params.id);
  const { PRIVATE_UPLOADS_DIR, verifyImageMagicBytes, verifyPdfMagicBytes } = require('../uploads');
  const cleanup = () => { if (req.file) { try { fs.unlinkSync(path.join(PRIVATE_UPLOADS_DIR, req.file.filename)); } catch (e) {} } };
  if (!dispute) { cleanup(); return res.status(404).json({ error: 'Dispute not found' }); }
  if (!(await canAccessDisputeEvidence(req, dispute))) { cleanup(); return res.status(404).json({ error: 'Dispute not found' }); }
  if (!req.file) return res.status(400).json({ error: 'A file is required' });

  const filePath = path.join(PRIVATE_UPLOADS_DIR, req.file.filename);
  const bytesValid = req.file.mimetype === 'application/pdf' ? verifyPdfMagicBytes(filePath) : verifyImageMagicBytes(filePath, req.file.mimetype);
  if (!bytesValid) { cleanup(); return res.status(400).json({ error: "That file doesn't look like a genuine document of the type it claims to be. Please re-upload" }); }

  const uploader = await db.find('users', u => u.id === req.user.sub);
  // v83: evidence gets the same optional encryption as ID files.
  const evidenceEncrypted = require('../file-crypto').isEnabled()
    ? require('../file-crypto').encryptFileInPlace(path.join(PRIVATE_UPLOADS_DIR, req.file.filename)) : false;
  const record = {
    encrypted: evidenceEncrypted,
    id: `dpev_${nanoid(10)}`,
    disputeId: dispute.id,
    uploadedBy: req.user.sub,
    uploadedByName: uploader ? uploader.name : 'Unknown',
    filename: req.file.filename,
    originalName: (req.file.originalname || 'evidence').slice(0, 200),
    mimeType: req.file.mimetype,
    createdAt: new Date().toISOString(),
  };
  await db.insert('disputeEvidence', record);

  // Whoever didn't upload this gets told something was added — the same
  // "the other side should know" pattern the dispute notification itself
  // already uses.
  const contract = await db.find('contracts', c => c.id === dispute.contractId);
  if (contract) {
    const otherPartyId = req.user.sub === contract.customerId ? contract.providerId : contract.customerId;
    await notify(otherPartyId, '📎', `New evidence was added to the dispute on "${contract.service}".`, 'bookingUpdates', { section: 'bookings' });
  }
  const { uploadedBy, ...publicRecord } = record;
  res.status(201).json({ evidence: publicRecord });
});

// GET /api/disputes/:id/evidence — list, metadata only (no raw file
// bytes here — see the dedicated download route below for that).
router.get('/disputes/:id/evidence', requireAuth, async (req, res) => {
  const dispute = await db.find('disputes', d => d.id === req.params.id);
  if (!dispute) return res.status(404).json({ error: 'Dispute not found' });
  if (!(await canAccessDisputeEvidence(req, dispute))) return res.status(404).json({ error: 'Dispute not found' });
  const list = (await db.filter('disputeEvidence', e => e.disputeId === dispute.id))
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
    .map(({ uploadedBy, ...rest }) => rest);
  res.json({ evidence: list });
});

// GET /api/disputes/:id/evidence/:evidenceId/file — the actual file.
router.get('/disputes/:id/evidence/:evidenceId/file', requireAuth, async (req, res) => {
  const dispute = await db.find('disputes', d => d.id === req.params.id);
  if (!dispute) return res.status(404).json({ error: 'Dispute not found' });
  if (!(await canAccessDisputeEvidence(req, dispute))) return res.status(404).json({ error: 'Dispute not found' });
  const record = await db.find('disputeEvidence', e => e.id === req.params.evidenceId && e.disputeId === dispute.id);
  if (!record) return res.status(404).json({ error: 'Evidence not found' });
  const { PRIVATE_UPLOADS_DIR } = require('../uploads');
  const filePath = path.join(PRIVATE_UPLOADS_DIR, path.basename(String(record.filename)));
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File is missing on disk' });
  // v83: decrypted if it was stored encrypted; never cached; type taken
  // from what was recorded at upload, limited to the three allowed kinds.
  let buf;
  try { buf = require('../file-crypto').readPossiblyEncrypted(filePath); }
  catch (e) { console.error('[private-file] could not open:', e.message); return res.status(500).json({ error: 'This file could not be opened. Please try again, or contact support.' }); }
  const type = ['image/jpeg', 'image/png', 'application/pdf'].includes(record.mimeType) ? record.mimeType : 'application/octet-stream';
  res.set('Cache-Control', 'no-store, private');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Type', type);
  res.send(buf);
});

module.exports = router;
// Attached rather than replacing the export — a router is a function, so
// it can carry extra named properties without affecting its use as
// Express middleware. Lets src/provider-score.js reuse the exact same
// license-validity rule instead of a second, possibly-drifting copy of it.
module.exports.LICENSED_TRADE_CATEGORIES = LICENSED_TRADE_CATEGORIES;
module.exports.hasValidLicense = hasValidLicense;
module.exports.publicProvider = publicProvider;
// Lets src/booking-scheduler.js trigger the same automatic-reassignment
// logic when a job-originated hire expires unconfirmed, not just when it's
// actively declined — one real implementation, not two copies that could
// drift apart.
module.exports.attemptJobReassignment = attemptJobReassignment;
// v108: store orders are made in src/routes/orders.routes.js with the same
// booking number, payment hold and location rules as every other booking.
module.exports.generateBookingNumber = generateBookingNumber;
module.exports.fundEscrowForContract = fundEscrowForContract;
module.exports.readJobLocation = readJobLocation;
module.exports.computeServiceFee = computeServiceFee; // v111: rides
module.exports.weeklyMatchCountsForProviders = weeklyMatchCountsForProviders; // v159: job backfill
