# Trothen v222: a way forward everywhere, and Rides on the home page

## Why I made this change
After v221 fixed the Delete buttons, Walter asked me to fix the same kind of problem in every other part of the app. He then asked for Rides to be added back to the "What do you need?" tiles on the home page.

## 1. How I looked
I listed every action that asks "Are you sure?" and then calls the server: 109 of them. For each one I read the refusals its server route can give.

Most refusals are correct and need nothing: someone else acted first, or the words already say what to correct. I also checked that every pop-up with a named second button ("Keep it", "Go back") treats that button as No; all of them do.

I fixed the ones where you could only find out after confirming, or that told you to go somewhere with no way to get there.

## 2. Cancelling a booking checks first
- **Six Cancel buttons now check first:** a service booking (customer or pro), a ride, a Market order, a store order, and a delivery driver request.
- **If a booking can't be cancelled,** you're told why, with a button for what to do instead:
  - **Report a problem:** when the pro has arrived or said the work is finished, the trip has started, the goods were handed over, or the materials advance was paid. The button opens the problem form for that booking.
  - **Open Rentals:** for a rental booking, which is cancelled under its own rule.
  - **Contact support:** after you said you had sent the payment.
- **Before,** you confirmed "Cancel this booking?" and were then refused with only a message.
- **Server:** `POST /api/contracts/:id/cancel?check=1` answers whether it can be cancelled, and changes nothing.

## 3. A button for the next step, app-wide
When the server refuses something and knows what you should do instead, the refusal now carries that next step. The app shows it in a window with a button that does it (the same words are not repeated as a pop-up message). Added for:
- **Report a problem:** a booking past the point of cancelling; a rental booking whose cancellation rule sends it to the Trothen team.
- **Open Rentals:** cancelling a rental from the wrong place.
- **Contact support:** after saying you sent the payment; when you are stopped from selling in the Market; when your ride requests are paused.
- **Open Settings:** a ride call when you have no phone number on your account; calling someone you blocked.
- **Open My Bookings:** a booking you just made twice; a booking that must be paid with your payment code.
- **Open my rides:** when you already have a ride open; when a cash ride's problem must be reported on the ride.
- **Open Earnings:** cashing out before your payout details are complete.
- **Admin, Open Market:** closing a store, or deciding a Market listing, when the seller is stopped from selling.
- **Admin, Open Disputes:** deciding a Market listing someone is buying.

## 4. Buttons shown before they can be used
- **"Leave now" for a pro:** the trip screen showed it at any time, though the server only allows it from 12 hours before the job. It now follows the same rule as the jobs list.
- **Checked and already correct:**
  - the ride no-show button waits for the full time;
  - "Ask Trothen to decide" on a return appears after the seller's 3 days;
  - "All good" on a rental appears from check-in;
  - a Market listing someone is buying has no Delete;
  - rating a seller twice is not offered.

## 5. Rides on the home page
The Rides tile disappeared because rides are switched off in Liberia. In v220, rides stayed on only in countries that are still live, and Liberia's rides switch was off. The tile now always shows:
- **Where rides are on:** as before. Visitors are asked to sign in; customers go to Rides.
- **Where rides are not on yet:**
  - on a computer it reads "Coming soon to Liberia" (the person's own country, or where Trothen is live);
  - on a phone it shows a small "Soon" badge;
  - a tap says plainly that rides are not open there yet, with an OK button.
- **To open rides in Liberia:** Admin → Rides → switch on Liberia, and check that Liberia's fares are set. The tile then works as normal.

## Files
- src/routes/payments.routes.js
- src/routes/rentals.routes.js
- src/routes/rides.routes.js
- src/routes/store.routes.js
- src/routes/market.routes.js
- src/routes/marketplace.routes.js
- src/routes/calls.routes.js
- public/app/trothen.js
- public/app/rides.js
- public/app/market.js
- public/app/where.js
- public/app/home.js
- public/index.html (cache stamps)
- CHANGES_v222.md

## Tests
- **12 new checks:**
  - check-first on a booking that can and one that can't be cancelled (nothing changes either way);
  - Report a problem, Open Rentals and Contact support answers;
  - the real cancel still works;
  - in the app, Cancel on a booking under way goes straight to "Report a problem", which opens the problem form;
  - "I have sent the payment" offers Contact support;
  - a normal booking still shows the usual question, and Cancel leaves it alone;
  - no message is shown twice.
- **The v216 home-page test** now expects the Rides tile with "Coming soon" (or "Soon" on a phone) while rides are off, and a tap that explains it.
- **Earlier tests still pass:** v214, v217, v218, v219, v220 and v221.
- **Help videos:** every one still matches the app. The "sales" video failed once in the full run and passed on its own, so it was a one-off.
