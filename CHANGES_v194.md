# Trothen v194: another round of gaps

## What I found and fixed

1. **A new email address was used before anyone proved it was real.** Changing the sign-in email (since v191 it needs the current password) switched straight away. A typo would lock the person out, because the password-reset emails would go to the wrong address. Typing someone else's address would also stop that person opening an account with it. Now:
   - a 6-digit code goes to the **new** address;
   - the email only changes once that code is typed;
   - until then, the old email stays and works;
   - after 5 wrong codes, or 15 minutes, a new code is needed;
   - the old address is told when the change happens.

   This follows OWASP ASVS 2.5 and NIST SP 800-63B.
2. **"Share my trip" links of cancelled rides never closed.** A finished ride's link closes an hour after the end. A ride that was cancelled, declined or ran out had no end time, so its link kept showing the rider's and driver's first names, the plate and both addresses for ever. Now every ended ride's link closes an hour after it ended.
3. **A public map address could be used to run up Google costs.** The address that gives the map's copyright line needs no sign-in. Anyone could call it with made-up map views, and each call could go to Google. It is now limited to 60 calls a minute per connection, and impossible map views are refused.

## What I checked (on a clean copy)

- The new checks: 8.
- Everything from before, all passing:
  - v193 screens (21), booking (4);
  - v192 (11), v191 (26), v190 (14), v185 (28), v184 (30);
  - money (24), accounts (20), typing (12), double clicks (12), logic (8), departments;
  - other people's things: 37 attempts, 0 got through;
  - hidden code: 0;
  - accessibility: 0 problems;
  - bad input: no server errors.
- All help videos still match the app.

## What needs you, not code

- **Email (SMTP) must be connected on the live site.** Without it, changing an email now waits with a clear message, because the code can't be sent. The steps are in the "Trothen: going live on Render" guide.
- The other items are in the same guide, under "Business and legal items".
