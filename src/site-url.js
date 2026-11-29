// v191: the ONE public address of Trothen, for every link Trothen writes (emails, receipts,
// password resets, payment pages, the sitemap). It is never taken from the request: a request can
// say any "Host" it likes, and before v191 a password-reset email could be made to point to
// someone else's website, carrying a real reset link (known as "host header poisoning").
// Order: APP_URL (set it on Render), then PUBLIC_BASE_URL (older name, for payments), then the
// address Render itself gives the service, then trothenpro.com.
'use strict';
function siteUrl() {
  const v = process.env.APP_URL || process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL || 'https://trothenpro.com';
  return String(v).trim().replace(/\/+$/, '');
}
module.exports = { siteUrl };
