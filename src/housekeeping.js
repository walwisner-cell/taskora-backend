// v205: records that only grow. Without this, two lists grow for ever and slow every page that reads them:
//   - sign-in sessions whose token has expired (a token lasts 7 days, so a session row older than
//     8 days can never be used again);
//   - notifications: read ones are kept 180 days, unread ones a year. Bookings, payments, receipts
//     and messages are the record; a notification is only the alert about them.
const db = require('./db');
const DAY = 86400e3;
const SESSION_DAYS = 8, READ_DAYS = 180, UNREAD_DAYS = 365;
async function sweepHousekeeping(now = Date.now()) {
  let sessions = 0, notifications = 0;
  try {
    for (const s of await db.filter('sessions', s => s.createdAt && now - Date.parse(s.createdAt) > SESSION_DAYS * DAY)) {
      try { await db.remove('sessions', s.id); sessions++; } catch (e) { /* next time */ }
    }
  } catch (e) { /* no sessions list */ }
  try {
    const old = await db.filter('notifications', n => n.createdAt && now - Date.parse(n.createdAt) > (n.read ? READ_DAYS : UNREAD_DAYS) * DAY);
    for (const n of old) { try { await db.remove('notifications', n.id); notifications++; } catch (e) { /* next time */ } }
  } catch (e) { /* no notifications list */ }
  return { sessions, notifications };
}
module.exports = { sweepHousekeeping, SESSION_DAYS, READ_DAYS, UNREAD_DAYS };
