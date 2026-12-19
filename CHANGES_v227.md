# Trothen v227: switch each service on or off, Settings fixed, no yellow

Walter asked on 19 December 2026, sending three screenshots: "allow me to turn it off and on and when i do it should say coming soon. also when you click settings its not working. dont let the yellow show". He then added: "add the others too".

## 1. An on/off switch for each service

Admin → Settings now starts with a **Services** panel. It has one switch for each service: Hiring pros, Rides, Market, Rentals and Delivery. Only a super admin can change them. The other admins see the switches but can't use them.

- **Off:**
  - Nobody can start anything new in that service.
  - Its line on the home page says "Coming soon", with a "Soon" badge. Tapping it says that the service is coming soon.
  - What is already under way (a booking, an order, a delivery) carries on to the end.
  - The server refuses new use too, so the switch can't be got round. The following are refused when their service is off:
    - Hiring pros: posting a job, and booking a pro.
    - Rides: requesting a ride. Drivers also can't go online.
    - Market: buying, and listing something to sell.
    - Rentals: listing a place, and booking one.
    - Delivery: sending a delivery.
  - Opening the Market or Rentals from anywhere else in the app also says "coming soon".
- **On:** the service works as before. Rides and Delivery open in the countries chosen in Admin → Rides and Admin → Delivery. The panel shows those countries, with a link to each page.
- **Logging:** every switch is recorded in the access log.

**Why Rides and Delivery showed "Soon" for you:** the home page judged them by the admin account's own country. The team now sees the home page as a visitor does, and tapping Rides or Delivery opens their admin page.

## 2. Settings in the account menu

From the home page, an admin's or a pro's Settings was drawn inside the dashboard that wasn't on screen, so nothing seemed to happen. It now opens the dashboard first, then Settings. For pros and admins, the menu also has a new **Dashboard** item, to get back from the home page.

## 3. No yellow

- Selected text was yellow. It is now a light Trothen blue.
- The keyboard focus ring was yellow. It is now Trothen blue (#3A7BD0), which still has enough contrast on both white and navy.
- The bell, cart and language icons in the header bar are white.
- The "Saved to your account" label in the Settings header is readable on the navy band.

## Files

- `src/send.js`: the switches.
- `src/routes/send.routes.js`: the admin addresses for the switches.
- The server refusals: `src/routes/rides.routes.js`, `marketplace.routes.js`, `market.routes.js`, `orders.routes.js` and `rentals.routes.js`.
- `public/app/home.js`: the "Coming soon" lines.
- `public/app/send.js`: the Services panel, and "coming soon" when opening the Market or Rentals.
- `public/app/trothen.js`: Settings and Dashboard in the account menu.
- `public/app/look.js` and `public/index.html`: no yellow.
- Test: `tb227` (23 checks).

## 4. Plans and pricing now match what the system does

Walter asked for the plans table to be checked "to match what the system is". I checked each line against the code:

- **Added:** Trothen's commission per job: 13% (Starter), 12% (Pro), 10% (Super Pro), and a lower rate agreed for a team on Custom. These are the live rates, and they update if they change.
- **Corrected:**
  - The Super Pro requirements now also say "under 2% cancellations", which the system already checks.
  - "Placement in search" is replaced by "Shown in Featured pros on the home page". In the code, the plan affects only the Featured pros: Pro and Super Pro are featured once their plan fee is paid, and Super Pro twice as often. Search results are ordered the same way for every plan.
  - Listing in more than one kind of work is open to every plan (up to 10), so it is now ticked for every plan.
  - "Payment held until the job is done" now adds "(when paid in the app)", because a cash job isn't held.
- **Removed, because nothing in the system does them yet:** "Same-day payout", "Portfolio and review highlights", and "Support line".
- **Kept for Custom:** several staff on one account with one billing contact, and an account manager. Both exist under Admin → Organizations.
- **The price:** a country whose plan fee is 0 now shows "Free, no monthly fee" instead of "L$0/month (≈ $0 USD)".
