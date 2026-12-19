// v220: countries Trothen must not serve, or may serve only after legal advice.
//
// "full": the United States has full (comprehensive) sanctions on the
// whole country, and UN or EU measures apply too. Trothen, its bank,
// Stripe and its Mobile Money partners cannot take payments from, or
// provide services to, people there. These can never be made live in the
// app.
//
// "wide": wide or targeted sanctions (US, UN or EU). Some business may be
// allowed, much is not, and it changes. A super admin can make one of these
// live only after confirming in writing that a lawyer has advised it is
// allowed; the confirmation is kept with the country.
//
// The lists follow the US Treasury (OFAC) sanctions programmes as of
// December 2026. They should be checked against https://ofac.treasury.gov
// and the UN and EU lists before any new country goes live.
const FULL = [
  { name: 'Cuba', aliases: ['cuba'] },
  { name: 'Iran', aliases: ['iran', 'islamic republic of iran'] },
  { name: 'North Korea', aliases: ['north korea', 'korea, north', 'democratic people\'s republic of korea', 'dprk'] },
];
const WIDE = [
  { name: 'Russia', aliases: ['russia', 'russian federation'] },
  { name: 'Belarus', aliases: ['belarus'] },
  { name: 'Syria', aliases: ['syria', 'syrian arab republic'] },
  { name: 'Venezuela', aliases: ['venezuela'] },
  { name: 'Myanmar', aliases: ['myanmar', 'burma'] },
  { name: 'Sudan', aliases: ['sudan'] },
];

const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

// { level: 'full' | 'wide', words } or null
function sanctionOf(country) {
  const n = norm(country);
  if (!n || n === 'south sudan') return null; // South Sudan is a separate country, not under the Sudan programme
  if (FULL.some(c => c.aliases.includes(n))) return { level: 'full', words: 'Under full US sanctions (UN or EU measures also apply). Trothen cannot serve people here.' };
  if (WIDE.some(c => c.aliases.includes(n))) return { level: 'wide', words: 'Under wide US, UN or EU sanctions. Serve people here only after a lawyer confirms it is allowed.' };
  return null;
}

// The reason a country cannot be made live right now, or null.
//   override: { confirmLegal: true, reason } from a super admin, for "wide"
function goLiveBlock(country, override) {
  const s = sanctionOf(country);
  if (!s) return null;
  if (s.level === 'full') return `${country} is under full sanctions, so it cannot be made live on Trothen.`;
  const o = override || {};
  if (o.confirmLegal === true && String(o.reason || '').trim().length >= 10) return null;
  return `${country} is under sanctions. To make it live, a super admin must confirm that a lawyer has advised it is allowed, and say who advised and when.`;
}

module.exports = { FULL, WIDE, sanctionOf, goLiveBlock };
