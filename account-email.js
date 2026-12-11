// v209: the emails people get when they sign up, sign in or change their email.
//
// Walter: "when people are trying to sign up the emails are going to spam from Liberia and others".
// The sign-up email was one bare line ("Your Trothen email verification code is 123456."), in plain
// text only, with no greeting, no word on why it came, and no way to reply. Spam filters distrust
// exactly that from a young domain. Each of these emails now has what a genuine account email has:
//   - a subject that says what it is, with the code first, as banks and big apps do;
//   - who it is for, why it came, the code, how long it works, and what to do if you didn't ask;
//   - a plain-text part AND a simple HTML part (no pictures, no tracking, nothing hidden);
//   - a footer with the site and where to get help;
//   - "Reply-To" the support address, so a reply reaches a person instead of bouncing off noreply@.
// The rest of reaching the inbox is the domain's email records (SPF, DKIM, DMARC), which only the
// domain's owner can set: Admin → System check now checks them (src/system-check.js).
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function compose({ name, intro, code, minutes, ignore, closing }) {
  const site = require('./site-url').siteUrl().replace(/\/$/, '');
  const host = site.replace(/^https?:\/\//, '');
  let support = ''; try { support = await require('./platform-settings').publicSupportEmail(); } catch (e) { support = ''; }
  const hello = name ? `Hello ${String(name).trim().split(/\s+/)[0]},` : 'Hello,';
  const works = minutes ? `It works for ${minutes} minutes.` : '';
  const help = support ? `Questions? Reply to this email, or write to ${support}.` : `Questions? Open ${host} and tap Help.`;
  const text = [hello, '', intro, '', code ? `    ${code}` : null, code ? '' : null, [works, ignore].filter(Boolean).join(' '), closing ? '' : null, closing || null, '', 'Trothen', `${site}`, help]
    .filter(x => x !== null).join('\n');
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Trothen</title></head>
<body style="margin:0;padding:0;background:#F4F6F9;font-family:Arial,Helvetica,sans-serif;color:#1C2430;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F9;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border-radius:12px;border:1px solid #E2E6EC;">
<tr><td style="padding:24px 24px 8px;font-size:20px;font-weight:bold;color:#0F2640;">Trothen</td></tr>
<tr><td style="padding:8px 24px;font-size:16px;line-height:1.5;">${esc(hello)}</td></tr>
<tr><td style="padding:0 24px 8px;font-size:16px;line-height:1.5;">${esc(intro)}</td></tr>
${code ? `<tr><td style="padding:8px 24px 12px;"><div style="font-size:32px;font-weight:bold;letter-spacing:6px;color:#0F2640;background:#F4F6F9;border-radius:8px;padding:12px 16px;display:inline-block;">${esc(code)}</div></td></tr>` : ''}
${works || ignore ? `<tr><td style="padding:0 24px 8px;font-size:15px;line-height:1.5;color:#4A5568;">${esc([works, ignore].filter(Boolean).join(' '))}</td></tr>` : ''}
${closing ? `<tr><td style="padding:0 24px 8px;font-size:15px;line-height:1.5;">${esc(closing)}</td></tr>` : ''}
<tr><td style="padding:16px 24px 24px;font-size:13px;line-height:1.5;color:#4A5568;border-top:1px solid #E2E6EC;">Trothen · <a href="${esc(site)}" style="color:#1A56DB;">${esc(host)}</a><br>${esc(help)}</td></tr>
</table></td></tr></table></body></html>`;
  return { text, html, replyTo: support || null };
}

const SAFETY = 'Never share this code with anyone. Trothen staff will never ask you for it.';

async function signupCode(code, name) {
  const m = await compose({ name, intro: 'Here is your code to finish creating your Trothen account. Type it on the sign-up page.', code, minutes: 15, ignore: `${SAFETY} If you did not try to sign up, ignore this email: no account is made.` });
  return { subject: `${code} is your Trothen sign-up code`, ...m };
}
async function signinCode(code, name) {
  const m = await compose({ name, intro: 'Here is your code to sign in to Trothen.', code, minutes: 10, ignore: `${SAFETY} If you did not try to sign in, ignore this email and change your password.` });
  return { subject: `${code} is your Trothen sign-in code`, ...m };
}
async function newEmailCode(code, name) {
  const m = await compose({ name, intro: 'Here is your code to make this your Trothen email address.', code, minutes: 15, ignore: `${SAFETY} If you did not ask for this, ignore this email: nothing changes.` });
  return { subject: `${code} is your code to confirm your Trothen email`, ...m };
}
module.exports = { compose, signupCode, signinCode, newEmailCode };
