# Trothen v203: the whole system checked again

You asked me to re-verify the whole system. I checked the version on GitHub (v199, which you pushed) together with the v200 to v202 changes not yet sent. My copy and GitHub plus the package are identical, file for file.

## What I checked, on a clean copy

- **Every feature check (about 400 checks in 24 groups):**
  - shared rides (29);
  - the pinned place and the 5 minutes to pay (18);
  - Driver Passes (17);
  - the ride request card, rating and booking for someone else (33);
  - drivers near me and automatic matching (21);
  - the trip screen (21) and the ride form (8);
  - email change (8), and the earlier rounds (11, 26, 14, 28, 30);
  - money (24), accounts and sign-in (20), typing checks (12), departments, logic (8).
- **Security:**
  - other people's things: 37 attempts, none got through;
  - hidden code (XSS): none;
  - known weaknesses in the libraries Trothen uses (npm audit): none.
- **Double taps and many people at once:**
  - the earlier 12 checks;
  - a new one: 6 riders pressing "Book a seat" at the same moment on a car with 3 free seats gives exactly 3 booked and 3 told it's full. A trip is never overbooked.
- **Accessibility (WCAG 2.1 AA):** no problems.
- **Phones:**
  - all 69 pages at 360 px (small Android) and 390 px (iPhone): nothing wider than the screen, no small text, nothing under the bottom menu;
  - the 10 windows checks (pop-up windows and the trip screen): all fit, and every button can be reached.
- **The help videos:** every step still matches the app.
- **The code itself:**
  - every server file starts cleanly;
  - every screen file loads;
  - every page asks for the newest copy of each screen file, so phones don't keep old ones.
- **Bad input:**
  - no server errors;
  - the same 73 lenient fields as on the live site (for example, a ZIP code that is letters is accepted). Nothing new came in with v198 to v202.

## One small thing fixed

**Two riders booking the same shared trip at the same second:** the second was told "That driver has just taken another ride. Choose another", which was wrong on a shared trip. It now says "Another rider is booking a seat on this trip at this moment. Try again in a few seconds."

## What I couldn't check from here

**The live site itself** (trothenpro.com). My tools aren't allowed to open it. After you run the bat and Render finishes, open Admin → System check, which tests the live set-up (email, payments, maps, routing).

## Still waiting on you

These are business and set-up items, not code:
- `MAPBOX_TOKEN` on Render, for road routes;
- email (SMTP) on Render;
- the postal address for offer emails;
- the open business decisions:
  - tips;
  - drivers rating riders;
  - women-only seats;
  - pass expiry and refunds;
  - insurance for shared rides.

## This package includes v200 to v202

Run only finish_v203.bat.
