// Shared input validation helpers used across every route that accepts
// user-provided data. Centralized here so every endpoint enforces the same
// rules consistently, rather than each route re-implementing its own ad hoc
// checks (which is how the app ended up with signup accepting a 1-character
// password while change-password required 6 — inconsistencies like that are
// exactly what this module exists to prevent).

// Closer to the WHATWG HTML5 living-standard email pattern than a naive
// "has an @ and a dot" check — catches things like leading/trailing dots,
// consecutive dots, and missing a real domain segment, without going all
// the way to a full RFC 5322 grammar (which rejects some real-world
// addresses people actually use). Combined with a practical max length
// (RFC 5321 caps a full email address at 254 characters).
// v79: also accepts addresses written in other alphabets or with accented
// letters (josé@correo.es, user@münchen.de). Any provider and any domain
// ending were already accepted; this was the one kind of real address
// being turned away. \p{L} is "any letter", \p{N} is "any digit".
const EMAIL_RE = /^[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-]+@[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?(?:\.[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?)*\.(?:\p{L}{2,63}|xn--[a-z0-9-]{2,59})$/u; // v186: the last part (.com, .lr) is at least 2 letters

function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (trimmed.length === 0 || trimmed.length > 254) return false;
  if (trimmed.includes('..')) return false; // consecutive dots are never valid
  const atIndex = trimmed.indexOf('@');
  if (atIndex === -1) return false;
  const localPart = trimmed.slice(0, atIndex);
  if (localPart.startsWith('.') || localPart.endsWith('.')) return false; // leading/trailing dot in local part
  return EMAIL_RE.test(trimmed);
}

function isNonEmptyString(value, { min = 1, max = 500 } = {}) {
  return typeof value === 'string' && value.trim().length >= min && value.trim().length <= max;
}

// A simple, honest heuristic for "does this look like real language" —
// not true gibberish detection (that's a much bigger, fuzzier problem),
// just catching the obvious keyboard-mashing case: real descriptions,
// even short ones ("AC repair", "fix leaky sink"), almost always have at
// least a couple of actual word-like tokens with a vowel in them.
// Something like "dghhjnjjjkkll;;''''''''" never does. A false rejection
// here is a minor annoyance (re-word your description); a false
// acceptance means a nonsense job sits in the system generating
// nonsense "AI match" notifications for real providers, which is worse.
function looksLikeRealText(str) {
  if (typeof str !== 'string') return false;
  const words = str.trim().split(/\s+/).filter(w => w.length > 0);
  if (words.length < 2) return false;
  // v187: words in any alphabet count (Arabic, Chinese...); a Latin word still needs a vowel
  const wordLikeCount = words.filter(w => /\p{L}{3,}/u.test(w) && (!/^[\x00-\x7F]+$/.test(w) || /[aeiouyAEIOUY]/.test(w))).length;
  return wordLikeCount >= 2;
}

// v147: a NAME (a good, a store) can be one word: "Hammer", "Rice",
// "Generator", "Grace's". It needs at least two letters together (any
// language) and can't be one character repeated ("aaaa"). Descriptions
// still use looksLikeRealText above, which wants two real words.
function looksLikeName(str) {
  const s = String(str || '').trim();
  if (!/\p{L}{2,}/u.test(s)) return false;
  return !/^(.)\1+$/u.test(s.replace(/\s+/g, ''));
}

// A short, well-known list of the most common breached/weak passwords
// (per guidance like NIST 800-63B, which recommends checking against known-
// compromised passwords over arbitrary complexity rules). This is not
// exhaustive — it exists to catch the most obvious "password123"-style
// choices, not to replace a real breached-password database at scale.
const COMMON_WEAK_PASSWORDS = new Set([
  // This app's own published demo passwords (current and Taskora-era) —
  // written in the source code, so never acceptable as a real password.
  'trothen123', 'taskora123',

  'password', 'password1', 'password123', '12345678', '123456789', '1234567890',
  'qwerty123', 'qwertyuiop', 'letmein123', 'welcome123', 'admin1234', 'iloveyou1',
  'abc123456', '11111111', '00000000', 'trothen123', // yes, even our own demo password shouldn't be reused for a real account
]);

// NIST 800-63B-aligned: length is the real signal, not forced composition
// (a long passphrase like "correct horse battery staple" is stronger than
// "Aa1!aaaaa" but would fail an old digit/letter/symbol quota). The only
// thing this still actively rejects, besides length, is a known-weak
// password — never an arbitrary character-mix rule that mostly just
// locks legitimate accounts out of the very passwords they're used to.
function isValidPassword(password) {
  if (typeof password !== 'string') return false;
  if (password.length < 8 || password.length > 72) return false;
  if (COMMON_WEAK_PASSWORDS.has(password.toLowerCase())) return false;
  if (/^(.)\1+$/su.test(password)) return false; // v187: one character repeated (8 spaces, "aaaaaaaa") is not a password
  return true;
}

// Deliberately permissive on exact format — Trothen operates across the US,
// Nigeria, Ghana, and Liberia, and phone formats vary a lot by country. This
// checks for "plausible," not one country's exact pattern: digits (with
// optional +, spaces, dashes, parens), a realistic length, and rejects
// obvious junk like every digit being the same.
function isValidPhone(phone) {
  if (typeof phone !== 'string') return false;
  const trimmed = phone.trim();
  if (!/^[0-9+()\-\s]+$/.test(trimmed)) return false;
  const digitsOnly = trimmed.replace(/[^0-9]/g, '');
  if (digitsOnly.length < 8 || digitsOnly.length > 15) return false;
  if (/^(\d)\1+$/.test(digitsOnly)) return false; // e.g. "0000000000" or "1111111111"
  return true;
}

// Same "plausible across many countries" philosophy as phone — supports US
// ZIP (5 or 9 digit), Canadian/UK-style alphanumeric postcodes, and simpler
// numeric postal codes (Nigeria, Ghana, etc.), while rejecting obvious junk
// like a single character repeated the whole way through.
// Real, strict postal code formats — one entry per country that actually
// has a formal, standardized postal code system. Sources: the standard,
// publicly documented national postal formats (USPS, Royal Mail, Canada
// Post, India Post, Universal Postal Union country profiles, etc.) — the
// same references most real-world address-validation libraries use.
const POSTAL_CODE_PATTERNS = {
  'United States': /^\d{5}(-\d{4})?$/,
  'Canada': /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/,
  'United Kingdom': /^[A-Za-z]{1,2}\d[A-Za-z\d]?\s?\d[A-Za-z]{2}$/,
  'Nigeria': /^\d{6}$/,
  'Liberia': /^\d{4}$/,
  'India': /^\d{6}$/,
  'Germany': /^\d{5}$/,
  'France': /^\d{5}$/,
  'Australia': /^\d{4}$/,
  'Brazil': /^\d{5}-?\d{3}$/,
  'Japan': /^\d{3}-?\d{4}$/,
  'China': /^\d{6}$/,
  'South Africa': /^\d{4}$/,
  'Mexico': /^\d{5}$/,
  'Kenya': /^\d{5}$/,
  'Italy': /^\d{5}$/,
  'Spain': /^\d{5}$/,
  'Netherlands': /^\d{4}\s?[A-Za-z]{2}$/,
  'Sweden': /^\d{3}\s?\d{2}$/,
  'Switzerland': /^\d{4}$/,
  'Poland': /^\d{2}-\d{3}$/,
  'Portugal': /^\d{4}-\d{3}$/,
  'Russia': /^\d{6}$/,
  'South Korea': /^\d{5}$/,
  'Singapore': /^\d{6}$/,
  'Indonesia': /^\d{5}$/,
  'Philippines': /^\d{4}$/,
  'Vietnam': /^\d{6}$/,
  'Thailand': /^\d{5}$/,
  'Turkey': /^\d{5}$/,
  'Egypt': /^\d{5}$/,
  'Chile': /^\d{7}$/,
  'Colombia': /^\d{6}$/,
  'Peru': /^\d{5}$/,
  'New Zealand': /^\d{4}$/,
  'Ireland': /^[A-Za-z]\d{2}\s?[A-Za-z0-9]{4}$/, // Eircode
  'Israel': /^\d{5,7}$/,
  'Saudi Arabia': /^\d{5}$/,
  'Austria': /^\d{4}$/,
  'Belgium': /^\d{4}$/,
  'Denmark': /^\d{4}$/,
  'Norway': /^\d{4}$/,
  'Finland': /^\d{5}$/,
  'Czechia': /^\d{3}\s?\d{2}$/,
  'Romania': /^\d{6}$/,
  'Hungary': /^\d{4}$/,
  'Greece': /^\d{3}\s?\d{2}$/,
  'Malaysia': /^\d{5}$/,
  'Bangladesh': /^\d{4}$/,
  'Pakistan': /^\d{5}$/,
  'Sri Lanka': /^\d{5}$/,
  'Morocco': /^\d{5}$/,
  'Tunisia': /^\d{4}$/,
  'Ecuador': /^\d{6}$/,
  'Venezuela': /^\d{4}$/,
  'Ukraine': /^\d{5}$/,
  'Argentina': /^([A-Za-z]\d{4}[A-Za-z]{3}|\d{4})$/,
  // Extended coverage — every other country with a real, standardized format:
  'Afghanistan': /^\d{4}$/,
  'Albania': /^\d{4}$/,
  'Algeria': /^\d{5}$/,
  'Andorra': /^AD\d{3}$/i,
  'Armenia': /^\d{4}$/,
  'Azerbaijan': /^AZ\d{4}$/i,
  'Bahrain': /^\d{3,4}$/,
  'Barbados': /^BB\d{5}$/i,
  'Belarus': /^\d{6}$/,
  'Bhutan': /^\d{5}$/,
  'Bosnia and Herzegovina': /^\d{5}$/,
  'Brunei': /^[A-Za-z]{2}\d{4}$/i,
  'Bulgaria': /^\d{4}$/,
  'Cabo Verde': /^\d{4}$/,
  'Cambodia': /^\d{5}$/,
  'Costa Rica': /^\d{5}$/,
  'Croatia': /^\d{5}$/,
  'Cuba': /^\d{5}$/,
  'Cyprus': /^\d{4}$/,
  'Dominican Republic': /^\d{5}$/,
  'El Salvador': /^\d{4}$/,
  'Estonia': /^\d{5}$/,
  'Eswatini': /^[A-Za-z]\d{3}$/i,
  'Ethiopia': /^\d{4}$/,
  'Georgia': /^\d{4}$/,
  'Guatemala': /^\d{5}$/,
  'Haiti': /^(HT)?\d{4}$/i,
  'Honduras': /^\d{5}$/,
  'Iceland': /^\d{3}$/,
  'Iran': /^\d{5}-?\d{5}$/,
  'Iraq': /^\d{5}$/,
  'Jordan': /^\d{5}$/,
  'Kazakhstan': /^\d{6}$/,
  'Kosovo': /^\d{5}$/,
  'Kuwait': /^\d{5}$/,
  'Kyrgyzstan': /^\d{6}$/,
  'Laos': /^\d{5}$/,
  'Latvia': /^LV-?\d{4}$/i,
  'Lebanon': /^\d{4}\s?\d{4}$/,
  'Lesotho': /^\d{3}$/,
  'Liechtenstein': /^\d{4}$/,
  'Lithuania': /^LT-?\d{5}$/i,
  'Luxembourg': /^\d{4}$/,
  'Madagascar': /^\d{3}$/,
  'Maldives': /^\d{5}$/,
  'Malta': /^[A-Za-z]{3}\s?\d{4}$/i,
  'Marshall Islands': /^\d{5}$/,
  'Mauritius': /^\d{5}$/,
  'Micronesia': /^\d{5}$/,
  'Moldova': /^MD-?\d{4}$/i,
  'Monaco': /^980\d{2}$/,
  'Mongolia': /^\d{5}$/,
  'Montenegro': /^\d{5}$/,
  'Myanmar': /^\d{5}$/,
  'Nepal': /^\d{5}$/,
  'Nicaragua': /^\d{5}$/,
  'Niger': /^\d{4}$/,
  'North Macedonia': /^\d{4}$/,
  'Oman': /^\d{3}$/,
  'Palau': /^\d{5}$/,
  'Panama': /^\d{4}$/,
  'Papua New Guinea': /^\d{3}$/,
  'Paraguay': /^\d{4}$/,
  'Saint Vincent and the Grenadines': /^VC\d{4}$/i,
  'San Marino': /^4789\d$/,
  'Senegal': /^\d{5}$/,
  'Serbia': /^\d{5,6}$/,
  'Slovakia': /^\d{3}\s?\d{2}$/,
  'Slovenia': /^(SI-)?\d{4}$/i,
  'Somalia': /^[A-Za-z]{2}\s?\d{5}$/i,
  'Sudan': /^\d{5}$/,
  'Taiwan': /^\d{3}(\d{2})?$/,
  'Tajikistan': /^\d{6}$/,
  'Turkmenistan': /^\d{6}$/,
  'Uruguay': /^\d{5}$/,
  'Uzbekistan': /^\d{6}$/,
  'Vatican City': /^00120$/,
  'Zambia': /^\d{5}$/,
};

// Countries with no formal, standardized postal code system in wide use.
// Requiring a made-up format here would just block real people who
// genuinely have nothing to enter — so for these, the zip/postal code
// field is treated as optional rather than validated against a pattern
// that doesn't really exist. (Ghana is deliberately here too: GhanaPostGPS
// digital addresses exist but aren't universally adopted yet, so enforcing
// that format would incorrectly block real users who don't have one.)
const NO_POSTAL_CODE_COUNTRIES = new Set([
  'Angola', 'Antigua and Barbuda', 'Bahamas', 'Belize', 'Benin', 'Bolivia', 'Botswana',
  'Burkina Faso', 'Burundi', 'Cameroon', 'Central African Republic', 'Chad', 'Comoros',
  "Congo (Brazzaville)", 'Congo (DRC)', "Cote d'Ivoire", 'Djibouti', 'Dominica',
  'Equatorial Guinea', 'Eritrea', 'Fiji', 'Gabon', 'Gambia', 'Ghana', 'Grenada', 'Guinea',
  'Guinea-Bissau', 'Guyana', 'Jamaica', 'Kiribati', 'Libya', 'Malawi', 'Mali', 'Mauritania',
  'Mozambique', 'Namibia', 'Nauru', 'North Korea', 'Palestine', 'Qatar', 'Rwanda',
  'Saint Kitts and Nevis', 'Saint Lucia', 'Samoa', 'Sao Tome and Principe', 'Seychelles',
  'Sierra Leone', 'Solomon Islands', 'South Sudan', 'Suriname', 'Syria', 'Tanzania',
  'Timor-Leste', 'Togo', 'Tonga', 'Trinidad and Tobago', 'Tuvalu', 'Uganda',
  'United Arab Emirates', 'Vanuatu', 'Yemen', 'Zimbabwe',
  // v167: Liberia has 4-digit codes on paper, but they aren't used in daily
  // life (post goes to P.O. boxes), so Trothen doesn't ask for one.
  'Liberia',
]);

// v167: countries where the post office has codes but most people don't use
// them: the box is shown, may be left empty, and is checked when filled in.
const POSTAL_CODE_OPTIONAL_COUNTRIES = new Set(['Nigeria', 'Kenya', 'Ireland', 'Hong Kong', 'Panama', 'Sri Lanka', 'Lebanon', 'Iraq', 'Jordan', 'Bahrain', 'Oman', 'Kuwait', 'Saudi Arabia', 'Philippines', 'Egypt', 'Ethiopia', 'Senegal', 'Zambia', 'Madagascar', 'Morocco', 'Tunisia', 'Algeria', 'Sudan', 'Somalia', 'Haiti', 'Dominican Republic', 'Guatemala', 'Honduras', 'El Salvador', 'Nicaragua', 'Costa Rica', 'Colombia', 'Peru', 'Ecuador', 'Paraguay', 'Uruguay', 'Chile', 'Venezuela']);

// A country genuinely having no formal postal system is different from a
// country whose format we simply haven't verified — for the former,
// requiring the field at all would be asking for something that doesn't
// exist, so an empty value is valid there. Everywhere else, a specific
// pattern is checked if we have one; otherwise the permissive generic
// check still guards against obvious junk.
function isValidPostalCode(code, country) {
  const trimmed = typeof code === 'string' ? code.trim() : '';

  if (country && NO_POSTAL_CODE_COUNTRIES.has(country)) {
    // Optional here: empty is fine, but if they did enter something, it
    // should at least be reasonable free text, not garbage.
    if (!trimmed) return true;
    return trimmed.length <= 20 && /^[a-zA-Z0-9\s-]*$/.test(trimmed);
  }

  if (country && POSTAL_CODE_OPTIONAL_COUNTRIES.has(country) && !trimmed) return true; // v167

  if (typeof code !== 'string') return false;

  if (country && POSTAL_CODE_PATTERNS[country]) {
    return POSTAL_CODE_PATTERNS[country].test(trimmed);
  }

  // Generic fallback for countries without a listed strict format (or when
  // no country was supplied): permissive but still rejects obvious junk.
  if (trimmed.length < 3 || trimmed.length > 10) return false;
  if (!/^[a-zA-Z0-9\s-]+$/.test(trimmed)) return false;
  const alnumOnly = trimmed.replace(/[\s-]/g, '');
  if (/^(.)\1+$/.test(alnumOnly)) return false; // e.g. "00000" or "AAAAA"
  return true;
}

function postalCodeIsOptionalFor(country) {
  return !!(country && (NO_POSTAL_CODE_COUNTRIES.has(country) || POSTAL_CODE_OPTIONAL_COUNTRIES.has(country)));
}

// Human-readable format hints for the countries with a strict pattern above
// — telling someone "enter 5 digits" is a lot more useful than a generic
// "invalid postal code" when we actually know the real expected format.
const POSTAL_CODE_HINTS = {
  'United States': '5 digits (e.g. 30301), optionally +4 (30301-1234)',
  'Canada': 'the format A1A 1A1 (letter-digit-letter, space, digit-letter-digit)',
  'United Kingdom': 'a valid UK postcode (e.g. SW1A 1AA)',
  'Nigeria': '6 digits',
  'India': '6 digits (PIN code)',
  'Germany': '5 digits',
  'France': '5 digits',
  'Australia': '4 digits',
  'Brazil': '8 digits (CEP), optionally as 12345-678',
  'Japan': '7 digits, optionally as 123-4567',
  'China': '6 digits',
  'South Africa': '4 digits',
  'Mexico': '5 digits',
  'Kenya': '5 digits',
  'Ireland': 'a valid Eircode (e.g. D02 AF30)',
};

function postalCodeErrorMessage(country) {
  const hint = POSTAL_CODE_HINTS[country];
  return hint ? `Enter a valid postal/zip code: ${country} uses ${hint}` : 'Enter a valid postal/zip code';
}

// Real people's names: letters (Unicode-aware, so "José", "Chidinma", "Åsa"
// all work), spaces, hyphens, apostrophes, and periods (for "Jr.", "St."),
// but never digits or other symbols.
const NAME_RE = /^[\p{L}][\p{L}\s'.\-]*$/u;

function isValidName(name, { min = 2, max = 100 } = {}) {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (trimmed.length < min || trimmed.length > max) return false;
  return NAME_RE.test(trimmed);
}

// MM/YY card expiry format, with a plausible (not-already-expired,
// not-absurdly-far-future) year range. This validates the FORMAT and basic
// plausibility of what was entered — not whether it's a real card, which is
// out of scope until a real payment processor is wired in.
function isValidCardExpiry(expiry) {
  if (typeof expiry !== 'string') return false;
  const match = expiry.trim().match(/^(\d{2})\s*\/\s*(\d{2})$/);
  if (!match) return false;
  const month = parseInt(match[1], 10);
  const year = parseInt('20' + match[2], 10);
  if (month < 1 || month > 12) return false;
  const now = new Date();
  const currentYear = now.getFullYear();
  if (year < currentYear || year > currentYear + 20) return false;
  if (year === currentYear && month < now.getMonth() + 1) return false; // already expired this year
  return true;
}

// Category/country/plan names: real words, not "123" or "!!!" — allows
// letters, digits (e.g. "24/7 Support" as a plan feature), spaces, and a
// small set of common punctuation (&, /, -) without being so permissive
// that pure symbol/number spam gets through.
function isValidLabel(value, { min = 2, max = 60 } = {}) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) return false;
  if (!/[a-zA-Z]/.test(trimmed)) return false; // must contain at least one real letter
  return /^[\p{L}0-9\s&/'.\-]+$/u.test(trimmed);
}

// Collects every failing rule instead of stopping at the first one, so the
// client can show all problems at once rather than one at a time.
function validate(rules) {
  const errors = [];
  for (const [field, check, message] of rules) {
    if (!check) errors.push(message || `${field} is invalid`);
  }
  return errors;
}

// Item 7 / ID Name Matching — a real, honest comparison, not exact-string
// equality (which would falsely flag "Jon Smith Jr." vs "Jon Smith" or a
// stray extra space as a mismatch). Normalizes case, punctuation, and
// whitespace, then checks whether one name's words are a subset of the
// other's — genuine legal-name variations (middle name present on one but
// not the other, a suffix, a hyphenated surname split differently) pass;
// a name that's actually a different person doesn't share enough words to
// pass. This is deliberately permissive toward false negatives over false
// positives — flagging a legitimate difference for a human's controlled
// manual review (see the country-aware docType flow in misc.routes.js) is
// the right failure mode, not silently auto-rejecting a real applicant.
function normalizeNameForMatch(name) {
  return (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 0 && !['jr', 'sr', 'ii', 'iii', 'iv'].includes(w));
}

function namesLikelyMatch(accountName, idLegalName) {
  const a = new Set(normalizeNameForMatch(accountName));
  const b = normalizeNameForMatch(idLegalName);
  if (a.size === 0 || b.length === 0) return false;
  const overlap = b.filter(w => a.has(w)).length;
  // At least half of the ID name's words need to show up in the account
  // name (or vice versa isn't required — a full legal name on an ID
  // reasonably has more words than a casual account display name).
  return overlap / b.length >= 0.5;
}


// ── v187: one set of rules for dates, times, text, numbers and codes ─────────
// Used by every form, so the same mistake gets the same answer everywhere.

// A real calendar date written YYYY-MM-DD (ISO 8601). "2026-02-30" is NOT a
// date: JavaScript would quietly turn it into 2 March, so it is checked by
// writing it back out.
function isRealDate(d) {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = Date.parse(d + 'T00:00:00Z');
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d;
}
// "Today" depends on where you are. A date is not "in the past" while it is
// still that day somewhere on Earth (UTC-12), and not "in the future" once it
// has started somewhere (UTC+14).
const DAY_MS = 864e5;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
function earliestToday() { return isoDay(Date.now() - 12 * 3600e3); }
function latestToday() { return isoDay(Date.now() + 14 * 3600e3); }
function addYears(day, years) { const d = new Date(day + 'T00:00:00Z'); d.setUTCFullYear(d.getUTCFullYear() + years); return d.toISOString().slice(0, 10); }
// The one date check every form uses. Returns an error sentence, or null.
//   notPast / notFuture: the date can't be before today / after today
//   minDay / maxDay: other limits (YYYY-MM-DD), e.g. "not before the invoice date"
//   maxYearsAhead / maxYearsBack: how far from today it may be (defaults: 30 years either way)
function dateError(d, { label = 'The date', required = true, notPast = false, notFuture = false, minDay = null, maxDay = null, maxYearsAhead = 30, maxYearsBack = 30, minLabel = null, maxLabel = null } = {}) {
  if (d === undefined || d === null || d === '') return required ? `${label}: choose a date.` : null;
  if (!isRealDate(d)) return `${label}: choose a real date from the calendar (year-month-day).`;
  const lo = earliestToday(), hi = latestToday();
  if (notPast && d < lo) return `${label} has already passed. Choose today or a later day.`;
  if (notFuture && d > hi) return `${label} can't be in the future.`;
  if (d > addYears(lo, maxYearsAhead)) return `${label} is too far ahead: choose a date within ${maxYearsAhead} year${maxYearsAhead === 1 ? '' : 's'}.`;
  if (d < addYears(hi, -maxYearsBack)) return `${label} is too long ago: choose a date within the last ${maxYearsBack} years.`;
  if (minDay && d < minDay) return `${label} can't be before ${minLabel || minDay}.`;
  if (maxDay && d > maxDay) return `${label} can't be after ${maxLabel || maxDay}.`;
  return null;
}
// A clock time "HH:MM", 24-hour (ISO 8601): 00:00 to 23:59.
function isRealTime(t) { return typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t.trim()); }
// A date and time: "2026-12-01T09:30" (from a date-and-time picker) or a full ISO 8601 time with zone.
function isRealDateTime(v) {
  if (typeof v !== 'string') return false;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/.exec(v.trim());
  return !!(m && isRealDate(m[1]) && isRealTime(m[2]) && Number.isFinite(Date.parse(v)));
}

// HTML tags, scripts and invisible direction-changing characters are never
// part of what a person types into a form. They are refused, not removed, so
// nothing is changed behind the person's back.
const MARKUP_RE = /<\/?[a-z][a-z0-9-]*(\s[^<>]*)?\/?>|<[!?][^<>]*>|<\s*\/?\s*(script|iframe|object|embed|svg|img|style|link|meta|form|input|a)\b|javascript\s*:|\bon[a-z]+\s*=\s*["']?[^"'\s>]*\(/i;
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/;
function hasMarkup(s) { return typeof s === 'string' && MARKUP_RE.test(s); }
function hasControlChars(s) { return typeof s === 'string' && CONTROL_RE.test(s); }
// Has at least one letter (any alphabet).
function hasLetters(s, n = 1) { return typeof s === 'string' && new RegExp(`(\\p{L}.*){${n}}`, 'u').test(s); }

// The one text check. Returns { value } (trimmed, spaces tidied) or { error }.
//   min/max: length; optional: may be left empty; words: needs real words
//   (two or more, like a description); letters: needs at least 2 letters
//   (not only numbers, symbols or emoji); multiline: keeps line breaks.
function cleanText(v, { label = 'This field', min = 1, max = 200, optional = false, words = false, letters = true, multiline = false } = {}) {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return optional ? { value: '' } : { error: `${label}: please fill this in.` };
  if (typeof v !== 'string') return { error: `${label}: please type it as text.` };
  let s = v.normalize('NFC');
  if (hasControlChars(s)) return { error: `${label} contains hidden characters. Please type it again.` };
  if (hasMarkup(s)) return { error: `${label}: please use plain text, without < > tags or code.` };
  s = multiline ? s.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim() : s.replace(/\s+/g, ' ').trim();
  if (s.length < min) return { error: `${label} is too short: at least ${min} characters.` };
  if (s.length > max) return { error: `${label} is too long: at most ${max} characters (now ${s.length}).` };
  if (letters && !hasLetters(s, 2)) return { error: `${label}: please use words, not only numbers, symbols or emoji.` };
  if (/^(.)\1{3,}$/u.test(s.replace(/\s/g, ''))) return { error: `${label}: please type something real.` };
  if (words && !looksLikeRealText(s)) return { error: `${label}: please describe it in a few real words.` };
  return { value: s };
}
// A person's name (see isValidName), tidied. Returns { value } or { error }.
function cleanPersonName(v, { label = 'Name', optional = false, max = 100 } = {}) {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return optional ? { value: '' } : { error: `${label}: please fill this in.` };
  if (typeof v !== 'string') return { error: `${label}: please type it as text.` };
  const s = v.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!isValidName(s, { min: 2, max })) return { error: `${label}: use letters only (spaces, hyphens and apostrophes are fine), 2 to ${max} characters.` };
  if (!/\p{L}{2,}/u.test(s) || /^(.)\1+$/u.test(s.replace(/[\s'.\-]/g, ''))) return { error: `${label}: please enter a real name.` };
  return { value: s };
}
// A business, company or store name: needs letters; digits and & . , ' - / ( ) + are fine ("24/7 Plumbing").
function cleanBusinessName(v, opts = {}) {
  const r = cleanText(v, { max: 80, ...opts, label: opts.label || 'Name' });
  if (r.error || !r.value) return r;
  if (!/^[\p{L}\p{N}\s&.,'’\-/()+#@!:]+$/u.test(r.value)) return { error: `${opts.label || 'Name'}: letters, numbers, spaces and & . , ' - / ( ) only.` };
  return r;
}
// A code people copy from a document: a registration, licence, plate, serial or tax number.
function cleanCode(v, { label = 'Number', min = 2, max = 40, optional = false } = {}) {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return optional ? { value: '' } : { error: `${label}: please fill this in.` };
  if (typeof v !== 'string' && typeof v !== 'number') return { error: `${label}: please type it as text.` };
  const s = String(v).replace(/\s+/g, ' ').trim().toUpperCase();
  if (s.length < min || s.length > max || !/^[A-Z0-9][A-Z0-9 ./\-]*$/.test(s) || !/[A-Z0-9]{2,}/.test(s.replace(/[ ./\-]/g, ''))) return { error: `${label}: letters, numbers, spaces, dots, dashes and slashes only, ${min} to ${max} characters.` };
  if (/^(.)\1+$/.test(s.replace(/[ ./\-]/g, ''))) return { error: `${label}: please enter the real number.` };
  return { value: s };
}
// Money or another amount. Returns { value } (rounded) or { error }.
function cleanAmount(v, { label = 'The amount', min = 0.01, max = 10000000, decimals = 2, optional = false, integer = false } = {}) {
  if (v === undefined || v === null || v === '') return optional ? { value: null } : { error: `${label}: please enter it.` };
  const n = typeof v === 'number' ? v : (typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : NaN);
  if (!Number.isFinite(n)) return { error: `${label} must be a number.` };
  if (integer && !Number.isInteger(n)) return { error: `${label} must be a whole number.` };
  if (n < min) return { error: min <= 0.01 && min > 0 ? `${label} must be more than zero.` : `${label} must be at least ${min}.` };
  if (n > max) return { error: `${label} is too large: at most ${max.toLocaleString('en-US')}.` };
  const f = Math.pow(10, decimals);
  return { value: Math.round(n * f) / f };
}
// A card number: 12 to 19 digits that pass the Luhn check (ISO/IEC 7812).
function isValidCardNumber(v) {
  const d = String(v || '').replace(/[\s-]/g, '');
  if (!/^\d{12,19}$/.test(d) || /^(\d)\1+$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) { let x = Number(d[d.length - 1 - i]); if (i % 2) { x *= 2; if (x > 9) x -= 9; } sum += x; }
  return sum % 10 === 0;
}
// An IBAN (ISO 13616): country letters, check digits, then the account, checked with mod 97.
function isValidIban(v) {
  const s = String(v || '').replace(/[\s-]/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const r = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55));
  let m = 0; for (const ch of r) m = (m * 10 + Number(ch)) % 97;
  return m === 1;
}
// A bank account number: an IBAN, or 5 to 20 digits (spaces and dashes allowed).
function isValidAccountNumber(v) {
  const s = String(v || '').replace(/[\s-]/g, '');
  if (/^[A-Za-z]{2}\d{2}/.test(s)) return isValidIban(s);
  return /^\d{5,20}$/.test(s) && !/^(\d)\1+$/.test(s);
}
// A US bank routing (ABA) number: 9 digits with the ABA checksum.
function isValidAbaRouting(v) {
  const d = String(v || '').replace(/\D/g, '');
  if (!/^\d{9}$/.test(d)) return false;
  const n = d.split('').map(Number);
  return (3 * (n[0] + n[3] + n[6]) + 7 * (n[1] + n[4] + n[7]) + (n[2] + n[5] + n[8])) % 10 === 0;
}
// A SWIFT/BIC code (ISO 9362): 8 or 11 letters and numbers.
function isValidSwift(v) { return /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(String(v || '').replace(/\s/g, '').toUpperCase()); }

module.exports = {
  isRealDate, dateError, earliestToday, latestToday, addYears, isRealTime, isRealDateTime, hasMarkup, hasControlChars, hasLetters,
  cleanText, cleanPersonName, cleanBusinessName, cleanCode, cleanAmount, isValidCardNumber, isValidIban, isValidAccountNumber, isValidAbaRouting, isValidSwift,
  looksLikeName,
  isValidEmail, isNonEmptyString, isValidPassword, isValidPhone, isValidPostalCode,
  isValidName, isValidCardExpiry, isValidLabel, validate, EMAIL_RE, postalCodeErrorMessage,
  postalCodeIsOptionalFor, looksLikeRealText, namesLikelyMatch, NO_POSTAL_CODE_COUNTRIES, POSTAL_CODE_OPTIONAL_COUNTRIES,
};
