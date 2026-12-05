// v209: are Trothen's emails allowed to reach inboxes? Gmail, Yahoo, Outlook and the rest check three
// records in the DNS of the sending domain (trothenpro.com). Without them, sign-up codes land in spam,
// or are refused, wherever the person lives:
//   SPF   says which servers may send for the domain   (TXT on the domain: v=spf1 ... include:...)
//   DKIM  signs each email so it can't be forged        (TXT on <selector>._domainkey.<domain>)
//   DMARC says what to do when the two fail             (TXT on _dmarc.<domain>; Gmail and Yahoo require it)
// This looks them up as a receiving mail server would, and says exactly which one is missing.
const dns = require('dns').promises;

function sender() {
  const from = process.env.SMTP_FROM || process.env.SMTP_USER || process.env.SENDGRID_FROM_EMAIL || '';
  const domain = String(from).split('@')[1] || '';
  const host = String(process.env.SMTP_HOST || '').toLowerCase();
  const via = /privateemail\.com$/.test(host) ? 'privateemail' : process.env.SMTP_HOST ? 'smtp' : process.env.SENDGRID_API_KEY ? 'sendgrid' : null;
  return { from, domain: domain.toLowerCase(), via, alsoSendgrid: !!(process.env.SENDGRID_API_KEY && process.env.SENDGRID_FROM_EMAIL && process.env.SMTP_HOST) };
}
const txt = async (name) => { try { return (await dns.resolveTxt(name)).map(r => r.join('')); } catch (e) { return e.code === 'ENOTFOUND' || e.code === 'ENODATA' ? [] : null; } };
const SPF_FOR = { privateemail: 'spf.privateemail.com', sendgrid: 'sendgrid.net' };
const DKIM_SELECTORS = { privateemail: ['privateemail', 'default'], // v210: Private Email plans bought from June 2, 2026 use privateemail._domainkey; older ones default._domainkey
  sendgrid: ['s1', 's2'], smtp: ['default', 'google', 'selector1', 'selector2', 'mail', 'k1', 's1'] };

async function check() {
  const s = sender();
  if (!s.domain || !s.via) return { configured: false };
  const out = { configured: true, ...s, problems: [], advice: [] };
  const root = await txt(s.domain);
  if (root === null) return { ...out, lookupFailed: true };
  const spf = root.filter(r => /^v=spf1\b/i.test(r));
  if (!spf.length) out.problems.push(`no SPF record on ${s.domain}`);
  else if (spf.length > 1) out.problems.push(`${spf.length} SPF records on ${s.domain} (there must be exactly one; merge them)`);
  else {
    const need = [SPF_FOR[s.via], s.alsoSendgrid ? SPF_FOR.sendgrid : null].filter(Boolean);
    for (const n of need) if (!spf[0].toLowerCase().includes('include:' + n)) out.problems.push(`the SPF record doesn't include ${n}`);
    if (/\+all\b/.test(spf[0])) out.problems.push('the SPF record ends in +all, which lets anyone send as you');
  }
  out.spf = spf[0] || null;
  let dkim = null;
  for (const sel of DKIM_SELECTORS[s.via] || []) {
    const r = await txt(`${sel}._domainkey.${s.domain}`);
    if (r && r.some(x => /v=DKIM1|k=rsa|p=/i.test(x))) { dkim = sel; break; }
  }
  out.dkim = dkim;
  if (!dkim) out.problems.push(s.via === 'privateemail' ? `no DKIM record (privateemail._domainkey.${s.domain} or, on older plans, default._domainkey.${s.domain})` : `no DKIM record (${(DKIM_SELECTORS[s.via] || ['default'])[0]}._domainkey.${s.domain})`);
  const dm = (await txt(`_dmarc.${s.domain}`)) || [];
  out.dmarc = dm.find(r => /^v=DMARC1/i.test(r)) || null;
  if (!out.dmarc) out.problems.push(`no DMARC record (_dmarc.${s.domain}); Gmail and Yahoo now require one`);
  if (/^noreply@|^no-reply@/i.test(s.from)) out.advice.push('a noreply@ address');
  return out;
}

// The records to add, in the words of Namecheap's Advanced DNS page.
function fixWords(r) {
  const lines = [];
  if (r.problems.some(p => /SPF/.test(p))) lines.push(`SPF: one TXT record, Host "@", Value "v=spf1 include:${r.via === 'privateemail' ? 'spf.privateemail.com' : r.via === 'sendgrid' ? 'sendgrid.net' : 'your-mail-provider'}${r.alsoSendgrid ? ' include:sendgrid.net' : ''} ~all"`);
  if (r.problems.some(p => /DKIM/.test(p))) lines.push(r.via === 'privateemail' ? 'DKIM: in Namecheap open the Private Email menu → Manage next to the domain → under DKIM press Generate (or Show DKIM). Copy the Host it shows (privateemail._domainkey, or default._domainkey on plans bought before June 2, 2026) and the whole Value. Then Domain List → the domain → Advanced DNS → Add New Record → TXT Record, paste the Host and the whole Value in one field, and save' : 'DKIM: add the DKIM record your mail provider gives you');
  if (r.problems.some(p => /DMARC/.test(p))) lines.push(`DMARC: TXT record, Host "_dmarc", Value "v=DMARC1; p=none; rua=mailto:postmaster@${r.domain}"`);
  return lines.join('. ');
}
module.exports = { check, fixWords, sender };
