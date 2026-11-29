# Trothen v191: one more pass, and more gaps closed

## What I looked at this time

The earlier rounds covered pages, forms, permissions, money, logic, photos and files. This round I looked at the parts an attacker would try first, and at the settings where one typing slip costs real money:

- the **links in emails** (password reset, receipts, offers): where does the address in them come from?
- **hidden tricks inside the data** sent to the server;
- **exchange rates and plan prices** typed by an admin;
- the **typing hints in Spanish**;
- **taking over an account**: what does it take to change the sign-in email or the password, and is the owner told?

## What I found and fixed

1. **A password-reset link could point to someone else's website.** The server built the address in some email links from the "Host" the browser sent, and an attacker can fake that. Someone could ask for a reset of *your* account, with a fake host. You would get a genuine Trothen email whose link opened *their* site, and clicking it would hand them the reset code. This is known as "Host header poisoning" (OWASP). Now **every link** comes from one fixed site address, set on Render (`APP_URL`), and never from the request. This covers:
   - password reset;
   - receipts;
   - offer emails and their stop link;
   - verification messages;
   - card payments;
   - the sitemap and robots file.
2. **Hidden "prototype" keys were accepted.** A request carrying a special key (`__proto__`, `constructor`, `prototype`) can, in JavaScript servers, quietly change how the whole server behaves. One known use is to make every account look like an admin. This is known as "prototype pollution" (OWASP). Trothen now refuses any request with such a key ("That request is not allowed.").
3. **One typing slip in an exchange rate or a plan price went straight through.** Examples:
   - an exchange rate typed with an extra zero (1900 instead of 190) would have changed every price in that currency at once;
   - a plan price typed as $1,999,990.

   Now:
   - a new rate more than **3 times** higher or lower than the current one is stopped and must be confirmed;
   - a rate must be a real, positive number;
   - a plan price must be between $0 and $10,000, with cents only;
   - a local price must be between 0 and 100,000,000.
4. **The typing hints were only in English.** When Trothen was set to Spanish, the hints under the boxes (from v187) still showed in English. They are now in Spanish too.
5. **Changing the sign-in email needed no password.** Anyone who found a phone or computer left signed in could change the email, then reset the password. That would take the account for good. Now:
   - changing the email asks for the **current password** (the box hides it as it is typed);
   - the **old** address gets an email saying the email was changed, with what to do if it wasn't them;
   - an in-app notification says the same;
   - accounts made with Google Sign-In may never have set a Trothen password, so they can type **CHANGE** instead (the same way the data download works).
6. **A changed password was not reported.** Changing or resetting the password already signed out every other device, but the owner wasn't told. Now an email and an in-app notification say the password was changed or reset, and what to do if it wasn't them. This follows OWASP ASVS 2.5 and NIST SP 800-63B.

## What I checked again (all on a clean copy)

- **The new checks (25):**
  - fake hosts are ignored, and sign-out really ends the session;
  - prototype keys are refused;
  - rate and price slips are caught, and normal changes still go through;
  - the Spanish hints show;
  - the email change needs the right password, tells the person, and can be cancelled;
  - a password change is reported.
- **The 40 help videos:** every step still matches the app.
- **The earlier tests:**
  - v190, v185, v184, money, accounts, typing;
  - other people's things, departments, double clicks, logic;
  - bad input, hidden code in old data, and accessibility.

## What needs you, not code

- **Set `APP_URL` on Render** to your real address (for example `https://trothenpro.com`). If it isn't set, Trothen uses Render's own address, then `https://trothenpro.com`.
- **Your postal address in offer emails** (CAN-SPAM): tell me which address to use.
- **Email (SMTP) on Render.** Without it, the new "your email/password was changed" messages appear only inside Trothen, and the live site refuses sign-ups.
- **The call-out fee:** decide whether a customer who cancels after the pro has arrived pays something, and how much.
- **Pages for very large lists:** tell me when you get close to tens of thousands of accounts.
- The other items still apply:
  - live payment accounts;
  - backups of the database;
  - removing the demo accounts;
  - a lawyer's review of the legal pages;
  - cloud storage for the videos and photos.
