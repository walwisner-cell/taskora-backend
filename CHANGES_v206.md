# Trothen v206: checked file by file, and the parts checked against each other

You asked me to look deeper and everywhere, test every scenario, and check each piece of code so everything lines up.

## How I checked

1. **Every file, line by line, by machine:**
   - all 113 server files and all app files were run through a code checker;
   - it looks for names that don't exist, typing mistakes, code that can never run, and the same thing defined twice.
2. **Every screen against the server:** I listed all 488 places where a screen asks the server for something, and checked each one against the server's 565 addresses, including whether it reads or changes something. They all match.
3. **Everything the server tells people against what the screens can open:**
   - every place a notification, email or text sends someone (33 places);
   - tried for a customer, a pro and an admin, in a real browser.
4. **The stored data against the code:**
   - every setting the code reads has a value to fall back on;
   - every status the code tests for is one that is really set;
   - every list the code reads is one that is written;
   - nothing in the test data reads "undefined", "NaN" or "Invalid Date".
5. **Every screen opened, for every kind of account, on a phone and a laptop**, looking for errors, broken pictures, text that reads "undefined", and screens that never finish loading.
6. **Every call to an outside service** (MTN, Twilio, SendGrid, Stripe, the exchange rate, the help assistant): what happens when it is slow or doesn't answer.

## What I found and fixed (8)

### 1. A video on a job was refused when the job was posted
The photo box on a job or booking lets the customer add a short video (MP4, MOV, WEBM), and the upload worked. But when they pressed Post, the server refused it with "Invalid photo", because its check still accepted photos only. **Videos are now accepted.** Other files and outside links are still refused.

### 2. The link in every email and text opened the home page
Every email and text has a link to the right place in Trothen (for example the ride). Nothing in the app read that part of the link, so it always opened the home page. **Now the link opens that screen**, straight away if the person is signed in, or right after they sign in.

### 3. A few notifications opened "This section could not be loaded"
For example, a pro told that a friend joined with their invitation link was sent to a "referrals" screen that only exists elsewhere. **A notification now opens the nearest real screen** (invitations are in Settings), or Overview, never an error.

### 4. A paid payout could be sent twice
When an admin pressed "Send by MTN MoMo" and MTN took the money order but its answer was lost (a slow network, a dropped connection), Trothen said it failed and left the payout "waiting to be sent". **Pressing Send again would have paid the pro twice.**

Now:
- the payout is marked "sending", with its MTN reference, **before** MTN is asked;
- if no answer comes, it stays "sending" with the note "Don't send it again";
- Trothen asks MTN every few minutes;
- only if MTN says it never received it (after 15 minutes) does it go back to "waiting to be sent".

The same applies to customer payments: no answer means "still waiting", so the customer is not asked to pay a second time while the first request may still be on their phone.

### 5. Outside services could hang a person's account for minutes
Trothen did not set a time limit when calling MTN, Twilio, SendGrid, Stripe, the exchange rate service or the help assistant. Because each account's changes are handled one at a time (so a double tap can't pay twice), **one slow answer could freeze that person's account for up to 5 minutes**. Each call now gives up after 15 to 45 seconds and is handled like any other failure.

### 6. No limit on uploads
Most upload addresses had no limit of their own, and job videos may be 50 MB each. One account could fill the server's disk and stop Trothen for everyone. **There is now a ceiling of 120 uploads per 10 minutes per account**, far above what anyone adding photos needs. Everything else keeps working for that person.

### 7. Erasing an account missed favourites, names on reviews, and sign-in codes
- **Favourite pros** were kept, because the erase step looked in a list that was never used. They are now removed, and an erased pro also leaves other customers' favourites.
- **Reviews of goods, stays and Market orders** kept a copy of the writer's name ("Mary K."). The stars and words stay, as with every review; the name now reads "Former customer".
- **Sign-in and reset codes** still waiting are removed.

### 8. Old copies of 21 functions in the app
The main app file held two versions of 21 functions (store, carousel, chat bubble, go-live and others). Only the later one ever ran, so this caused no error, but it was 44 KB of dead code on every phone, and a trap for whoever edits the wrong copy next. **The old copies are removed.** The phone downloads less.

## What was fine

- **Every screen** asks for a server address that exists, the right way.
- **No code** uses a name that doesn't exist.
- **Every change to stored data** is waited for, and every notification is sent safely.
- **Every error code** a screen looks for is one the server really sends.
- **Every place a notification can send someone** opens a real screen for customers, pros and admins (99 combinations).
- **Every screen** opens without errors on a phone and a laptop. The only messages left are deliberate ones (for example, a pro without a profile photo is asked to add one).

## What I checked

- **The new checks:**
  - v206 (17): video on a job, the upload ceiling, erasure, MTN without an answer, the payout not sent twice;
  - every notification place for 3 kinds of account (99);
  - links from emails and texts (5).
- **Everything from before, on a clean copy:**
  - rides, shared rides, passes, money, accounts;
  - other people's records (37 attempts, none got through);
  - hidden code (XSS), accessibility, double taps, bad input;
  - every screen on a phone and a laptop;
  - the help videos.

## Being honest

I checked every file by machine and every connection between the parts, and read by hand the payment, payout and erasure code around every change. No check can prove a system of this size has no remaining gaps. What protects you over time:
- System check, which now watches money, messages and stuck bookings;
- an outside audit before you grow;
- reading every "Report a Problem".

## Still waiting on you

- Twilio (texts), SMTP (email) and `MAPBOX_TOKEN` (road routes) on Render.
- The postal address for offer emails.
- The open business decisions:
  - tips;
  - drivers rating riders;
  - women-only seats;
  - pass expiry and refunds;
  - insurance for shared rides.

## This package includes v200 to v205

Run only finish_v206.bat.
