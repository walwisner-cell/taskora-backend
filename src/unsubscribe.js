// v190: a one-click way to stop promotional emails, as the law and the big email providers require:
//  - US CAN-SPAM: every promotional email must say how to stop them, and it must work for 30 days;
//  - Gmail and Yahoo (2024 bulk-sender rules, RFC 8058): a "List-Unsubscribe" header with one-click.
// The link carries the person's id and a signature (HMAC-SHA256 with the server's secret), so nobody
// can turn off someone else's emails by guessing a link. Only offers stop; booking, payment and
// security emails keep coming.
'use strict';
const crypto = require('crypto');
function secret() { return require('./auth').JWT_SECRET; } // the server's own secret (never a fixed word)
function sign(userId) { return crypto.createHmac('sha256', secret()).update('unsubscribe:promotions:' + userId).digest('base64url').slice(0, 32); }
function valid(userId, sig) {
  const a = Buffer.from(String(sig || '')), b = Buffer.from(sign(String(userId || '')));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function siteBase() { return require('./site-url').siteUrl(); }
function link(userId) { return `${siteBase()}/api/email/unsubscribe?u=${encodeURIComponent(userId)}&s=${sign(userId)}`; }
// The extra lines and headers for one promotional email.
function forPromotion(userId) {
  const url = link(userId);
  return {
    footer: `\n\n—\nYou get offers from Trothen because offers are turned on in your settings.\nTo stop them: ${url}\n(or Settings → Notifications → Offers and promotions). Messages about your bookings, payments and account keep coming.`,
    headers: { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}
module.exports = { sign, valid, link, forPromotion };
