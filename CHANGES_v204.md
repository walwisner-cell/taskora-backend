# Trothen v204: everything checked again, messages in real time, places learned by themselves

You asked for three things:
- recheck every module and all the code for gaps;
- make sure all emails and text messages go in real time;
- make the system more intelligent, so it keeps maps and coordinates.

## 1. Emails and text messages, in real time

**Emails** were sent at once, but **held back while the person had Trothen open**, on the idea that they would see it in the app. Now:
- every booking, ride, payment and payout email goes **the moment it happens**, open or not, as banks and ride apps do. The inbox becomes a full record;
- up to 20 an hour per person (was 8). The same text is never sent twice within 10 minutes;
- **a failed email is tried again** after 20 seconds and after 2 minutes. Before, it was tried only once.

**Text messages (SMS)** were only used for sign-in codes, receipts and a few reminders. Now **urgent updates also go by text, in real time**, because in Liberia many people are often without data, and a text always arrives:
- bookings and rides: a request, accepted, the driver is here, paid, cancelled, refunded;
- payments and payouts;
- disputes and verification.

Never chat messages, promotions, job leads, welcomes or scores, so texts stay rare and cheap. Each text is at most two parts long, with a link to open Trothen. A failed text is tried again in the same way as an email.

Everyone has a new switch, **"Text me urgent updates"**, in Settings → Notifications (on by default).

**This needs you:** texts go only once a text service is connected on Render: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM_NUMBER` (a number that can text Liberia). Each text costs a few US cents. Admin → System check has a new line, "Urgent updates go by text message", that tells you whether it is working. The same goes for email: SMTP must be set on Render.

## 2. Trothen learns places and their coordinates by itself

Liberia has few street addresses, so Trothen keeps its own map of places ("ELWA Junction", "Red Light"). Until now a new place went on that list only when your team added it by hand. Now it learns:

- **A name that 5 different people pinned in the same spot** (at least 4 of the pins within about 300 m of each other) goes on the list by itself, at the middle of those pins. From then on everyone finds it in the search.
- **A place on the starter list without a pin yet** (for example "Red Light") gets its pin the same way, once 3 people's pins agree. A pin far from the others is left out.
- **Where a driver really stopped** when they tapped "I have arrived" counts as a pin for that pick-up's name, because it is where the place actually is.
- **Rough pins don't count:** if the phone itself said it was more than 150 m out, the pin is ignored.
- The team still has the last word. In Admin → Rides → Places, a learned place says "learned from N pins" and can be moved, renamed or removed like any other.

The maps themselves are kept by each phone's browser after the first visit, so a street already seen loads faster and uses less data. I left Trothen's service worker as it is, because making it store map pictures would mean loosening the site's security policy.

## 3. The recheck: what I looked at and what I fixed

**How I looked:**
- **Every one of the 566 addresses** (routes) of the server, checked for who may call it.
- **Every address that takes another person's record,** checked to be limited to its owner.
- **The scheduled jobs**, checked for errors being caught.
- **The security headers.**
- **The bad-input findings.**
- **The money, rides and passes code** of the last rounds, read line by line.

**What was fine:**
- Every private address needs sign-in.
- Every admin address is limited to the right team.
- No address lets anyone open another person's records: the automated check made 37 attempts and none got through, and I also read the code of the 22 addresses that check ownership in a less obvious way.
- Every webhook is either signed (Stripe, Persona) or checked with MTN.
- Every scheduled job catches its errors and runs only once at a time.
- The security headers are in place.
- The 73 lenient fields from the bad-input test are deliberate. For example, a postal code is free text in countries without postal codes, and a name like "John123" on a payout account is allowed but flagged for finance.

**Gaps found and fixed:**
1. **There was no overall limit on requests to the API.** Sign-in, forms and bookings had their own limits, but anyone could, for example, copy every pro's profile or flood the search. There is now a ceiling of 1,200 requests a minute per account, and 3,000 a minute per internet address for visitors. The visitor limit is high on purpose: Liberian mobile networks put many phones behind one address. A person over the limit is asked to wait a minute. (OWASP API4:2023.)
2. **The public list of pros returned every pro at once.** It now returns the nearest 150, with the full count ("320 pros found, the 150 nearest shown"). It is faster on phones and harder to copy in bulk.
3. **A Driver Pass paid by MTN MoMo counted before the driver approved the payment.** The pass now waits:
   - it is added only once the payment is approved on the phone;
   - if it is declined, or still not approved after an hour, it is dropped, and the driver is told nothing was charged;
   - it is checked when the driver opens Rides, when MTN reports back, and every 10 minutes;
   - pass income in Admin now counts only passes actually paid.
4. **The phone number of someone a ride was booked for was kept forever.** It is now removed together with the trip's locations, after the set number of days. Their name stays on the record.
5. **Notification settings accepted any made-up setting name,** and stored it. Only the real switches are accepted now.

## What I checked

- **The new checks (26):**
  - MoMo passes (10);
  - learning places (6);
  - real-time emails and texts (6);
  - the request limit (4).
- **Everything from before, on a clean copy:**
  - rides, shared rides, passes, money, accounts;
  - other people's records: 37 attempts, none got through;
  - hidden code (XSS), accessibility, double taps;
  - all 69 pages on phones;
  - the help videos.

## Still waiting on you

- Twilio (texts), SMTP (email) and `MAPBOX_TOKEN` (road routes) on Render.
- The postal address for offer emails.
- The open business decisions:
  - tips;
  - drivers rating riders;
  - women-only seats;
  - pass expiry and refunds;
  - insurance for shared rides.

## This package includes v200 to v203

Run only finish_v204.bat.
