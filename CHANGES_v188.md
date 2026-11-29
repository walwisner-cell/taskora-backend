# Trothen v188: the full review before going live

## What I did

You asked me to go through everything again before you deploy. This is what I ran.

1. **All of the code, checked by machine.**
   - Every one of the 239 program files compiles.
   - An automatic code checker (ESLint) looked for undefined names, unreachable code, duplicate keys, wrong comparisons and similar mistakes, in the server and in the app. It found nothing that breaks Trothen; the details are below.
2. **The libraries Trothen is built on** (npm audit): 0 known security problems.
3. **Passwords and keys:** I searched every file for real keys (Stripe, Google, AWS, SendGrid, GitHub, private keys, database passwords). None were found.
4. **Who can reach what.** A stranger (another customer, another pro) tried 37 times to read or change someone else's things: bookings, invoices, expenses, tools, payment cards, Market listings, Store goods, rental places, ID documents, notifications, disputes, and the admin pages. They also tried to make themselves an admin or a super admin, or to give themselves tokens. **None got through.**
5. **Old data with hidden code in it.** v187 stops anyone from typing HTML or scripts from now on, but older data in the database could still contain some. To check, I put a harmless test script into every text field of every record (186 records). Then I opened every page and tab, and the first View/Details windows, as a pro, a customer, a Store owner, a Liberian customer and the super admin, and recorded which test scripts ran. **Two places ran them; both are fixed. Now none do.**
6. **Everything from before, run again on a clean copy:**
   - all 40 recorded help videos still match the app step by step;
   - money (24 of 24), accounts (20 of 20), v184 (30 of 30), v185 (28 of 28);
   - the typing checks in the browser (12 of 12);
   - over 1,000 bad entries against 32 forms: the server never crashed;
   - every page as every role, on laptop and phone.

## What I found and fixed

1. **Two places showed text without making it safe.** Each could have let old, hidden code run in someone's browser.
   - **The round picture with a person's initials** (used across the app) showed the initials, colour and photo address as they were stored. They are now escaped, so they always show as plain text and can't run as code.
   - **The lists of categories and countries in drop-down menus** showed the names as stored. Now they are escaped as well.
   - **For safety, also escaped:** the name of a payment method (it can include the account holder's name), the card's last 4 digits and expiry date, and the plan names in Admin → Pricing.
2. **Any admin department could suspend an account, or put it on hold.** That included Finance, HR and Marketing. Now only these can:
   - super admins;
   - regional managers;
   - the Customer Service, Verification and Disputes teams.

   This is the "least privilege" rule (ISO 27001): each team gets only the powers its job needs.
3. **Suspensions and holds left no trace of who did them.** Each one now appears in Admin → Access Logs, with the admin's name and the time. The account also keeps who last changed its status, and when.
4. **A hold reason could be anything.** Now it must be written in words, 5 to 300 characters, like the other reasons in Trothen.

## Checked and found fine (no change needed)

The automatic checker flagged some things that turned out to be deliberate:

- the help-video scripts run inside the browser, so names like "window" are correct there;
- some old features are switched off on purpose (they return before running);
- the Spanish word list has a few words twice, with the same translation;
- a few values are taken out of a record on purpose, so they are never sent to the app.

Some other things I checked:

- **Admin permissions:** every admin route is either in the permission list or refused by default for custom admins.
- **Old payout settings code:** a block with a sample bank ("Chase •••• 1123") is still in the code, but it is never shown to anyone. It was replaced by the payout details screen in v147.
- **Rate limits** on sign-in, sign-up, codes and the public forms are in place.

## The videos

No step in any video changed, so none were recorded again.

## What needs you, not code (before you go live)

- **On Render, set:**
  - the email settings (SMTP);
  - the call relay (TURN);
  - phone notification keys (VAPID);
  - APP_URL=https://trothenpro.com.

  Admin → Go-Live lists each one.
- **Payments:** live card and Mobile Money payments need your provider accounts (Stripe, and the Mobile Money provider), with their live keys set on Render. Until then, payments run in test mode.
- **Demo accounts:** remove them with Admin → Data Cleanup.
- **The legal pages:** the Terms and the Privacy Policy should be read by a lawyer for each country you open in (the US and Liberia have different consumer and data-protection laws).
- **Storage:** move the help videos (about 300 MB) to cloud storage (R2 or S3) when you can.
