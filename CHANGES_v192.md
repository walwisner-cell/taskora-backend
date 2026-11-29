# Trothen v192: another full pass

## What I looked at this time

I looked where the earlier rounds didn't:

- how Trothen checks a sign-in on every request;
- what happens if the server is set up without one setting;
- guessing a password from a device that is already signed in;
- card payments that are reported twice at the same moment;
- the messages shown when something goes wrong.

I also checked these again and found them already right:

- uploads are checked by their real content, not their name;
- payment webhooks are signed and recorded once;
- there are no unsafe redirects;
- the security headers and the rules on which websites may call Trothen;
- request sizes;
- how the data file is written (it can't be left half-written);
- the sign-in and form limits;
- the codes shown on the screen.

## What I found and fixed

1. **The live site depended on one setting.** On the live site, Trothen never shows sign-up codes or reset links on the screen, and never creates demo accounts. But it only knew it was live through the setting `NODE_ENV=production`. That setting is in the Render blueprint, but a service set up by hand can miss it. Then anyone could:
   - reset any account's password from the screen;
   - open accounts with other people's email addresses.

   Now Trothen also knows it is live when it runs on Render. Only an explicit `NODE_ENV=development` on Render turns that off.
2. **A signed-in device could guess the password without limit.** Since v191, changing the email needs the current password, and changing the password always did. But someone holding a phone left signed in could try password after password. Now, after **5 wrong passwords in 15 minutes**, Trothen waits. Even the right password waits until the 15 minutes are over. This follows OWASP ASVS 2.2.1.
3. **If the database had a hiccup, the sign-in check let requests through.** Every request checks that the account isn't suspended and the device isn't signed out. If that check couldn't reach the database, the request went through on the sign-in token alone. Now it waits and says "Trothen is busy for a moment. Please try again." This is called "failing closed" (OWASP).
4. **The role came from the sign-in token, not the account.** Trothen now reads the role (customer, pro, admin) and the email from the account as it is now. A change takes effect at once, not at the next sign-in.
5. **Sign-in tokens now accept only the one kind of signature Trothen makes.** This follows RFC 8725, the standard's own best-practice guide. Tokens that are unsigned, or signed another way, are refused.
6. **One card payment could be recorded twice.** Stripe's message and the customer's return to Trothen could arrive at the same moment. Both would record the payment, which sent double notifications and receipts. The money was never taken twice, but now the payment is recorded once.
7. **Three error messages showed the server's own technical text.** These were for an ID document, dispute evidence, or a driver's paper that couldn't be opened. Now they say "This file could not be opened. Please try again, or contact support." The details go to the server log only.

## What I checked again (all on a clean copy)

- **The new checks (11):** password guessing waits, live mode works without the setting, other kinds of token are refused, and a token that claims "admin" opens nothing.
- **Everything from before:**
  - v191, v190, v185, v184, money, accounts, typing;
  - other people's things, departments, double clicks, logic;
  - hidden code, accessibility, bad input;
  - all 40 help videos.

## An honest note

Each round finds less, and what it finds is narrower. This round found nothing in the forms, the pages or the money rules. What was left was in the "plumbing": how the server is started, and what happens at rare moments. No review can promise nothing is ever left. Beyond this point, the most valuable checks are a professional security test (a "penetration test") before you take real money at scale, and watching the real site once people use it.

## What needs you, not code

- On Render, check that `NODE_ENV` is `production` (Admin → Go-Live shows it). It is now safe even if it is missing, but it should be set.
- Set `APP_URL` to `https://trothenpro.com`.
- Connect email (SMTP).
- Choose the postal address for offer emails.
- Decide on the call-out fee.
- **Still to do from before:**
  - live payment accounts;
  - database backups;
  - removing the demo accounts;
  - a lawyer's review of the legal pages;
  - cloud storage.
- **Consider a professional penetration test** before going live at scale.
