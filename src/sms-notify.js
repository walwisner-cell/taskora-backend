// v204: Walter: "make sure all emails and text messages are sent in real time".
//
// Time-critical updates also go as a text message (SMS), the moment they happen, because in Liberia
// many people are often without mobile data and a text always arrives:
//   - booking and ride updates (a request, accepted, the driver is here, paid, cancelled, refunded);
//   - payout alerts;
//   - notices that can't be switched off, when they are about a booking, a ride, money, a dispute or
//     verification (not welcomes, scores or stock alerts).
// Never chat, promotions or job leads (those stay in the app, by push and by email).
//
// So it never becomes costly noise for the person or for Trothen:
//   - only when a text service is set up (Twilio on Render: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN,
//     TWILIO_FROM_NUMBER); the platform setting smsAlertsEnabled (on by default) can stop them all;
//   - "Text me urgent updates" in Settings → Notifications turns them off for that person;
//   - at most 6 texts an hour per person, and never the same text twice within 10 minutes;
//   - kept to two text-message parts (306 characters), with a link to open Trothen.
// A text that fails to send is tried again after 20 seconds and after 2 minutes.
const db = require('./db');
const SMS_CATEGORIES = new Set(['bookingUpdates', 'payoutAlerts']);
const URGENT_SECTIONS = new Set(['bookings', 'contracts', 'rides', 'orders', 'earnings', 'payments', 'disputes', 'verification']);
const PER_HOUR = 6;
const SAME_TEXT_MS = 10 * 60 * 1000;
const MAX_CHARS = 306;
const sentLog = new Map();

function smsText(text, linkTo) {
  const site = require('./site-url').siteUrl().replace(/^https?:\/\//, '');
  const link = `${site}${linkTo && linkTo.section ? `/?section=${encodeURIComponent(linkTo.section)}` : ''}`;
  const plain = String(text || '').replace(/\s+/g, ' ').trim();
  const room = MAX_CHARS - 'Trothen: '.length - link.length - 1;
  const body = plain.length > room ? plain.slice(0, room - 1).replace(/\s+\S*$/, '') + '…' : plain;
  return `Trothen: ${body} ${link}`;
}

async function maybeSms(userId, text, category, linkTo) {
  try {
    const { isSmsConfigured, sendSms } = require('./delivery');
    if (!isSmsConfigured()) return { sent: false, why: 'not_configured' };
    if (category && !SMS_CATEGORIES.has(category)) return { sent: false, why: 'category' };
    // notices that can't be switched off are texted only when they are about a booking, a ride, money or
    // the account's safety (not welcomes, scores or stock alerts)
    if (!category && !(linkTo && URGENT_SECTIONS.has(linkTo.section))) return { sent: false, why: 'not_urgent' };
    if ((await require('./platform-settings').getSetting('smsAlertsEnabled')) === false) return { sent: false, why: 'off' };
    const user = await db.find('users', u => u.id === userId);
    if (!user || !user.phone || user.active === false || user.closedAt || user.role === 'admin') return { sent: false, why: 'no_user' };
    if (user.notifPrefs && user.notifPrefs.smsUpdates === false) return { sent: false, why: 'opted_out' };
    const to = String(user.phone).replace(/[^\d+]/g, '');
    if (!/^\+?\d{7,15}$/.test(to)) return { sent: false, why: 'bad_phone' };
    const now = Date.now();
    const log = (sentLog.get(userId) || []).filter(x => now - x.at < 3600e3);
    if (log.length >= PER_HOUR) return { sent: false, why: 'cap' };
    if (log.some(x => x.text === text && now - x.at < SAME_TEXT_MS)) return { sent: false, why: 'same' };
    log.push({ at: now, text }); sentLog.set(userId, log);
    const num = to.startsWith('+') ? to : '+' + to, msg = smsText(text, linkTo);
    const r = await require('./email-notify').withRetry(() => sendSms(num, msg), 'sms', { to: num, body: msg });
    return { sent: !!(r && r.sent), why: r && r.sent ? null : (r && r.error) || 'failed' };
  } catch (e) {
    console.error('[sms-notify]', e.message);
    return { sent: false, why: 'error' };
  }
}
module.exports = { maybeSms, smsText, SMS_CATEGORIES, _sentLog: sentLog };
