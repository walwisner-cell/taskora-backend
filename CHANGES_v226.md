# Trothen v226: Delivery, as its own service

Walter asked on 19 December 2026: "Can we create delivery as a separate service, using the same concept" as Rides. He then decided:

- **What can be sent:** small, medium and large items, plus food and shopping runs.
- **Who carries it:** both kinds of courier ("can we have both").
- **The plan:** he approved a declared-value limit of US$200, shopping runs paid in the app with a receipt photo and a refund of unspent money, a photo at pick-up, a code for the receiver, a list of things couriers can't carry, and the vehicle matched to the size.

## What people see

**Senders (customers, and pros sending for themselves)**

- The Delivery line on the home page now opens Delivery where it is switched on. Delivery is on in Liberia from the start. Anywhere else, the line still says "Soon".
- **Send a parcel:**
  1. Pin where the courier collects it and where it is going.
  2. Choose small, medium or large.
  3. Say what it is and what it is worth (up to US$200, or the same in L$).
  4. Give the receiver's name and phone number, and confirm they agreed to it being shared.
  5. Choose how it is paid.
  6. Tick that it is nothing on the list of things couriers can't carry.
  7. Tap "See couriers and prices". Couriers near the pick-up are listed with their price in L$ and how far away they are.
  8. Choose a courier, or tap "Send to the nearest courier".
- **Shopping run:** pin the shop or market and where the shopping should be brought, then write the list and the most the courier may spend. The delivery price and that budget are paid in the app up front.
- **Paying:** in the app (Trothen holds the money until the parcel is handed over), or in cash where the team has cash switched on, either from the sender at pick-up or from the receiver at drop-off. A shopping run is paid in the app only.
- **The receiver's code:** after sending, the sender sees a 4-digit code and passes it on to the receiver. Where text messages are set up, Trothen also texts the code to the receiver when the courier accepts. The courier hands the parcel over only for that code.
- **Following it:** each delivery shows its step: waiting for a courier, going to collect, collected, bought, handed over. The sender can see the pick-up and drop-off photos, message or call the courier, cancel before collection, and report a problem.

**Couriers (in Deliveries, next to store-order deliveries)**

- Ride drivers the team has approved carry deliveries unless they switch it off. Pros with the "Pick & Drop" skill are couriers only and never carry passengers.
- **Accepting a request:** a courier has 10 minutes to accept. If they decline or don't answer, Trothen offers it to the next nearest courier at the same price, up to 3 couriers. The money already paid stays held throughout.
- **Collecting:** the courier records the pick-up with a photo.
- **Handing over:** the courier types the receiver's code and the delivery is complete, so the courier is paid at once. If there is no code, the courier must write why. The sender is then asked to confirm it arrived.
- **Shopping run:** the courier pays at the shop and adds a photo of the receipt with what was spent (never more than the budget). The unspent budget goes back to the customer straight away. When the shopping is handed over, the courier is paid back what was spent, plus the delivery price. Trothen's commission is on the delivery price only, never on the shopping.
- **Cash deliveries:** Trothen's commission comes from the courier's tokens when they accept, the same as for cash rides.

**The team (Admin → Delivery)**

- Counts of deliveries on the way, delivered, and dropped off without the code.
- A switch for each live country (super admin only), with how many couriers each country has.
- The rules: the most a parcel can be worth or a shopping run can spend, cash on or off, and the list of things couriers can't carry.
- The latest 40 deliveries, with notes.
- Two new System Check items:
  - "Delivery countries have couriers";
  - "Deliveries handed over without the code are checked", which flags any waiting more than a day.

## Safety and checks

- Only ID-verified accounts can send. An account can have at most 3 deliveries open at a time and send at most 10 requests an hour.
- Weapons, drugs and the other goods banned in the Market are refused in the description or the shopping list.
- Only couriers whose vehicle can carry the size are offered, within the distance they have set and within 15 km of the pick-up.
- Phone numbers stay inside the delivery: the courier sees the receiver's number only once they have accepted.

## Help video

There is a new video, "Send a parcel, or a shopping run", for phone and laptop.

## Files

- New: `src/send.js`, `src/routes/send.routes.js` and `public/app/send.js`.
- Changed:
  - `server.js` and `src/platform-settings.js`: the new address and its settings;
  - `src/store-orders.js`, `src/booking-scheduler.js`, `src/routes/marketplace.routes.js`, `src/routes/orders.routes.js` and `src/routes/store.routes.js`: passing a request to the next courier, the payment step, the receipt before drop-off, and completing on the code;
  - `src/system-check.js`;
  - `public/app/home.js`, `public/app/trothen.js`, `public/app/polish.js` and `public/index.html`;
  - `scripts/help-videos/flows.js`.
