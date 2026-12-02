# Trothen v201: the pinned place, the driver's waiting card, the vehicle on the map

## 1. The pinned place is clearer, with a map

You said people could get confused when they want to remove a place and choose a different address. The box under a pinned place now reads from top to bottom, as in ride and delivery apps:
- **what was pinned:** "Pick-up place" (or "Destination"), with a label saying **Exact** or **Rough**, and the address in words;
- **a small map** with the pin. When the phone only knows roughly where it is, the map shows the circle the person could be in. Tapping the map opens the larger one to move the pin;
- how exact it is, and the Plus Code, in small type;
- **three clear buttons:**
  - **Change address:** clears it and puts you straight back in the search box to type another;
  - **Move the pin:** opens the map;
  - **Remove:** takes it away.

It also now says "so **your driver** can find you" on Rides, instead of "your pro".

## 2. The driver's card while the rider pays

You asked how long the driver should wait. Before, the rider had **24 hours** to pay after the fare was agreed, and the driver couldn't take other riders while they waited. Now:
- **The rider has 5 minutes to pay.** You can change this in Admin → Rides → "Minutes for the rider to pay", from 2 to 30.
- **The driver sees one card:**
  - the fare;
  - **a countdown of the time left to pay**;
  - **the pick-up on a map**, with the driver's own position;
  - in plain words: "**Don't set off yet.** You'll be told the moment the rider pays. If they haven't paid by 6:44 PM, the ride is cancelled and you're free for other riders."
- **If the rider doesn't pay in time:**
  - within a minute the ride is cancelled and nothing is charged;
  - the driver is told: "Don't go to the pick-up. You're free for other riders";
  - the rider is told why.
- A ride that was paid is never cancelled by the timer.

At the pick-up, the waiting time is unchanged: the driver taps "I have arrived". After the "rider wait minutes" (10 by default, in Admin → Rides), they can mark the rider as a no-show.

## 3. The vehicle on the maps

You said the car icon didn't look professional. Every ride map now shows the driver as ride apps do:
- **a car or van drawn from above**, turned the way it is driving;
- **a motorbike, keke or bicycle** as a white icon on a navy disc.

This covers the driver's map, the rider's live map, "Find drivers near me" and choosing a ride. The live trip screen already worked this way.

## 4. The straight line on the map, and following the driver

The rider already follows the driver live: the driver's phone sends its position every few seconds, and the vehicle moves on the rider's map and trip screen.

**The straight dashed line appears because no routing service is set on Render.** Without one, Trothen can't know the roads, so it draws a straight line, and trip times and fares are estimates (the straight distance × 1.3). Admin → System check now shows this as a warning: "Maps show the road route".

**This needs you:** add **`MAPBOX_TOKEN`** on Render (Environment). Mapbox's free tier covers a young app and allows business use. With it:
- the line follows the roads;
- times and distances come from the roads, so fares are fairer;
- the maps are also on a provider that allows a business app.

Google Maps (`GOOGLE_MAPS_API_KEY`) works too, but costs more.

## 5. Also fixed

- **The driver's screen said "Where you tell the driver"** for a trip without a destination. It now says "The rider tells you when you arrive".
- **"1 passenger(s)" now reads "1 passenger"** (or "2 passengers").

## This package includes v198, v199 and v200

Run only finish_v201.bat.

## What I checked

- **The new checks (18):**
  - the 5 minutes to pay;
  - the driver's card on a phone and a laptop: the countdown, the map, what to do;
  - an unpaid ride cancelled with both people told, and a paid one left alone;
  - the Admin setting;
  - the pinned place: its map, the three buttons, Change address returning to the search box, and Remove;
  - the vehicle drawn from above on the driver's and the rider's maps;
  - the driver's wording;
  - no page errors.
- **The checks from before:** v200 (17), v198 (33), v197 (21), the trip screen (21), the ride form (8), money (24), the full review (28), typing (12).
