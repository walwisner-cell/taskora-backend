// v107: advertising, in one place.
//
// What was wrong before:
//   - Only ONE live ad was ever shown, the first one found. A second
//     advertiser who paid was never seen.
//   - A city ad was only shown to a visitor whose city was typed exactly
//     the same way, and never to someone who wasn't signed in. Most
//     visitors are not signed in, so most city ads were shown to nobody.
//   - An ad never ended. One payment bought the slot for good.
//   - Nobody could see whether an ad was being looked at.
//
// Now: every live ad takes its turn. An ad runs for a set number of days
// and then comes down by itself. Who sees which ad:
//   1. ads for the visitor's own city (capital letters and spaces ignored)
//   2. ads for another city in the visitor's country
//   3. platform-wide ads
//   and a visitor whose place isn't known sees platform-wide ads first,
//   then city ads, so a paid ad is never shown to nobody.
const db = require('./db');

const DEFAULT_RUN_DAYS = 30;
const MAX_ADS_SHOWN = 6;
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

// v220: an ad is shown only once it is paid for. 'paid': the payment was
// recorded (tokens, Mobile Money, bank, cash, card). 'house': Trothen's own
// ad, no charge (a super admin says so, with a reason). 'unpaid': nothing
// recorded. Before v220 nothing recorded payment, so an older ad counts as
// paid only if it was paid with tokens, and as Trothen's own if the business
// is Trothen itself.
const HOUSE_NAME = /^trothen(\s+(pro|tech group|tech|inc|llc))?$/i;
function paymentOf(ad) {
  if (!ad) return 'unpaid';
  if (ad.paymentStatus === 'paid' || ad.paymentStatus === 'house' || ad.paymentStatus === 'unpaid') return ad.paymentStatus;
  if (ad.paidWith === 'tokens') return 'paid';
  if (HOUSE_NAME.test(String(ad.companyName || '').trim()) && !ad.providerId) return 'house';
  return 'unpaid';
}
const isPaid = (ad) => paymentOf(ad) !== 'unpaid';

// Switched on, not past its end date, and paid for.
function isRunning(ad, now = new Date()) {
  return ad.isLive === true && (!ad.liveUntil || new Date(ad.liveUntil) > now) && isPaid(ad);
}

// Takes down ads whose time is up, and tells the pro who placed them.
async function endExpiredAds(now = new Date()) {
  let ended = 0;
  for (const ad of await db.filter('advertisingInquiries', a => a.isLive === true && a.liveUntil && new Date(a.liveUntil) <= now)) {
    await db.update('advertisingInquiries', ad.id, { isLive: false, status: 'closed', endedAt: now.toISOString(), endedReason: 'time_up' });
    ended += 1;
    if (ad.providerId) {
      try { await require('./notify').notify(ad.providerId, '📣', `Your ad "${ad.displayHeadline || ad.companyName}" has finished its run and is no longer showing. It was seen ${ad.views || 0} time${(ad.views || 0) === 1 ? '' : 's'}. You can place a new one from the home page.`, null, { section: 'overview' }); } catch (e) { /* the ad still ends */ }
    }
  }
  return ended;
}

// Every city name we know of in a country: the cities list, plus the
// cities people in that country have signed up from. Lower case.
async function citiesInCountry(country) {
  return new Set([
    ...(await db.filter('cities', c => same(c.country, country))).map(c => String(c.name || '').trim().toLowerCase()),
    ...(await db.filter('users', u => same(u.country, country) && u.city)).map(u => String(u.city).trim().toLowerCase()),
  ]);
}

// v213: a headline that says nothing about the business ("Advertisement",
// "Ad", "Sponsored", "Test") is refused when an ad is written or approved.
// Trothen marks every ad "Sponsored" itself, so those words add nothing.
const WEAK_HEADLINE = /^\s*(an?\s+)?(advert|adverts|advertisement|advertisements|advertising|ad|ads|sponsored|sponsor|promo|promotion|commercial|banner|test|test ad|testing|headline|title|new ad|my ad)\s*[.!]*\s*$/i;
const weakHeadline = (h) => WEAK_HEADLINE.test(String(h || ''));
const WEAK_HEADLINE_MESSAGE = 'Write what the business offers in the headline, for example "Same-day building supplies". Trothen already marks every ad "Sponsored", so words like "Advertisement" are not needed.';

function publicAd(ad) {
  const h = String(ad.displayHeadline || '').trim();
  return {
    id: ad.id,
    companyName: ad.companyName,
    // An ad saved before v213 with a weak headline shows the business name instead.
    displayHeadline: h && !weakHeadline(h) ? h : ad.companyName,
    // v213: nothing is filled in. Before, an empty line showed a sales line
    // meant for advertisers ("Reach customers browsing Trothen right now").
    displaySubtext: String(ad.displaySubtext || '').trim(),
    // v214: the business's logo, if one was added (otherwise the page shows
    // Trothen's own logo on Trothen's ads, or the business's first letter).
    logoUrl: require('./ad-media').publicLogoUrl(ad.logo),
    displayLink: ad.displayLink || null,
    targetCity: ad.targetCity || null,
    providerId: ad.providerId || null, // so a pro's ad can open their Trothen profile
    // v212: a picture or a short video, the button's words, and where it shows
    media: require('./ad-media').publicMedia(ad.media),
    ctaLabel: ad.ctaLabel || null,
    placements: hasMedia(ad) ? placementsOf(ad) : [],
  };
}

// v212: an ad with a picture or video shows in the "From businesses near
// you" section of the pages it was placed on (the home page unless an admin
// chose otherwise). An ad with words only stays in the Featured slides.
const hasMedia = (ad) => !!(ad && ad.media && ad.media.file);
const placementsOf = (ad) => (Array.isArray(ad.placements) && ad.placements.length ? ad.placements : ['home']);

// The ads to show this visitor, in order. With a placement ('home' or
// 'market'): only ads with a picture or video placed there. Without: only
// ads with words alone, for the Featured slides.
async function adsForVisitor({ city, country, placement } = {}) {
  await endExpiredAds();
  const live = (await db.filter('advertisingInquiries', a => isRunning(a) && (placement ? hasMedia(a) && placementsOf(a).includes(placement) : !hasMedia(a)))).sort((a, b) => String(a.approvedAt || '').localeCompare(String(b.approvedAt || '')));
  if (!live.length) return [];
  const wide = live.filter(a => !a.targetCity);
  const local = city ? live.filter(a => a.targetCity && same(a.targetCity, city)) : [];
  let nearby = [];
  if (country) {
    // which cities are in this country: the cities list, plus the advertiser's own country
    const citiesHere = await citiesInCountry(country);
    const pros = new Map((await db.filter('users', u => u.role === 'provider')).map(u => [u.id, u]));
    nearby = live.filter(a => a.targetCity && !local.includes(a) && (citiesHere.has(String(a.targetCity).trim().toLowerCase()) || (a.providerId && pros.get(a.providerId) && same(pros.get(a.providerId).country, country))));
  }
  let chosen;
  if (city || country) chosen = [...local, ...nearby, ...wide];
  else chosen = [...wide, ...live.filter(a => a.targetCity)];
  return chosen.slice(0, MAX_ADS_SHOWN).map(publicAd);
}

module.exports = { paymentOf, isPaid, weakHeadline, WEAK_HEADLINE_MESSAGE, DEFAULT_RUN_DAYS, MAX_ADS_SHOWN, isRunning, endExpiredAds, adsForVisitor, publicAd, citiesInCountry, hasMedia, placementsOf };
