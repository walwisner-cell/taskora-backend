# Trothen v197: "Find drivers near me" with only your pick-up

You asked that, the way Liberia is, a customer could just tap "Find drivers near me" and see a live map of the drivers around them. Drivers would set themselves as available, and the customer could book one and share their location. That is how it works now.

## For the customer

1. **Where you are going is now optional.** Tap "Find drivers near me" with only your pick-up. If you haven't pinned it, Trothen asks your phone where you are.
2. **A live map of the drivers near you:**
   - "2 drivers near you" in a bubble on the map;
   - each driver as a small vehicle on the map;
   - the map updates every 10 seconds, so drivers move, arrive and leave on the map.

   Each driver is shown to about 300 m, never their exact spot, for the drivers' safety (as Uber and Bolt do). Tapping a vehicle on the map takes you to that driver.
3. **Each driver has a card:**
   - first name and rating;
   - vehicle and model;
   - how many minutes away;
   - a box for **your fare offer** (in L$), with the lowest offer allowed shown beside it;
   - "Offer and request", and "Offer, pay cash" when the driver takes cash.
4. **The driver accepts your offer, or suggests another fare,** the way inDrive and Yango work in West Africa. This uses Trothen's existing offer and counter-offer, so the price is agreed before the ride starts. Then everything works as for any ride:
   - the PIN;
   - the live trip screen with the driver coming;
   - paying in the app or in cash;
   - the share link.
5. **Tell the driver where you are going when they arrive.** The trip shows "Where you tell the driver". The driver is told, and their page says "The rider did not pin a destination: ask them where they are going".
6. For a **fixed fare** before you book, add where you are going, as before. The box now says "(optional)".

## Automatic: "Send to the nearest driver"

You asked whether this could be automatic once a driver is available. At the top of the drivers-near-me list there is now **"Send to the nearest driver"**:

1. Choose "Any vehicle", or a kind (Motorbike, Keke, Car…).
2. Type one fare offer, and send it.

Trothen sends it to the **nearest available driver** whose lowest fare your offer meets. If that driver **declines, or doesn't answer within the answer time** (the "ride answer minutes" setting, 5 by default), Trothen passes it **by itself to the next nearest driver**, for up to 5 drivers and 20 minutes. You get a message at each step ("sent to the next nearest driver, Marcus"). If no driver takes it, you are told to try a higher offer, or a little later. You can still pick a driver yourself below it.

## When two customers want the same driver

A driver handles **one request at a time**, as on Uber and Bolt. While a driver is answering an offer, or is on a ride:
- they disappear from other customers' maps and lists;
- a customer booking the normal way (with a destination and a fixed fare) can't send them a second request ("That driver has just taken another ride. Choose another");
- the automatic matching skips them.

If they decline, or the answer time runs out, they are available again straight away. Two customers pressing at the same second can't both get the same driver: only one request per driver is processed at a time.

## For the driver

- **A clear status:** **Available** (green), **Not available** (grey), or **Busy: on a ride** (gold), with one button to switch between Available and Not available.
- Available drivers appear on riders' maps. A driver on a ride gets no new requests until it ends.
- A trip booked without a destination records **where it ended** when the driver ends it, for the receipt and the distance.

## Rules kept

- An offer can't be below the fare of a short trip (1 km) for that driver, so drivers aren't offered unfair fares.
- A fare can go back and forth only a few times.

## What I checked

- The new checks (21), including the automatic matching: the nearest driver first; that driver hidden from others while answering; passed on when they decline; the rider told at each step; nothing more sent when no driver is left.
- The first 13 of them:
  - drivers near me without a destination;
  - only rough positions;
  - an offer is required, and a tiny offer is refused;
  - the driver is told, accepts, and the ride goes on at the offered fare;
  - the share link works;
  - the live map on phone and laptop;
  - the driver's status;
  - no page errors.
- Everything from before, on a clean copy.
