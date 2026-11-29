# Trothen v193: rides and deliveries look like the ride apps people know

You sent screens from a ride app and asked whether Trothen's rides and deliveries could look like that. They now work the same way. The design is Trothen's own: its colours, its words, and icons drawn for Trothen. Nothing is copied from that app (no logo, name, pictures or colours).

## 1. The live trip screen (rides and deliveries)

When a ride or a delivery is under way, "Full screen map" and "Track the delivery live" now open one full screen.

- **The map fills the screen.** It shows:
  - the road to where the driver goes next, in black;
  - the driver's vehicle moving and turning with the road (a car or van drawn from above, or a motorbike, keke or bicycle icon);
  - a label on the meeting point: "**3 min away**", then "**Driver is here**".
- **A sheet at the bottom** shows:
  - **what is happening, in a few words:**
    - for a ride: "Heading your way…", "Your driver is here", "Heading to your destination…";
    - for a delivery: "Finding your driver…", "Picking up your order…", "Delivered";
  - **when they arrive, as a clock time:** "Live · Arrives 10:37 AM · 0.3 mi". If the driver's phone stops sending its position, it says "Last seen 3 min ago" instead, so nobody is misled;
  - **a 5-step bar:**
    - ride: accepted, coming to you, driver is here, on the way, arrived;
    - delivery: accepted, collecting your order, picked up, heading your way, delivered.

    The current step fills as the driver gets closer;
  - **the driver:**
    - photo (or initials);
    - star rating;
    - first name;
    - **plate number**;
    - vehicle and model;
    - "Top-rated driver" when the rating is 4.8 or more over 20 trips or more;
  - **one tap to call, one to send a message,** and "Share trip" for a ride;
  - **the details,** opened with one tap:
    - the rider's **PIN**, or the customer's **drop-off code**, in large digits;
    - the pick-up and the destination;
    - the ride or order number;
    - the other ways to reach the driver (quick replies, phone call through Trothen);
    - the Emergency button.
- **Help** (top right) offers, in one place:
  - the emergency alert;
  - reporting a problem with the ride;
  - Messages;
  - Trothen support.
- If the person moves the map, it stops following the driver, and a button brings it back. Escape or ✕ closes the screen.
- **On a laptop,** the same screen opens as a tall panel in the middle of the page.

## 2. Booking a ride

- **"Where to?"** is now one box, as in the ride apps:
  - a **dot** for the pick-up and a **square** for the destination, joined by a line;
  - the places you **saved** and **used last** are a list under each one;
  - "Use my location", "Choose on a map" and "Save this place" are small links.
- **Chips** at the top: "Now", and the number of passengers.
- **Choosing a ride:**
  - the map shows the pick-up and the destination in a bubble at the top;
  - the vehicle choices are cards, with the chosen one outlined;
  - "**Choose Motorbike · L$205**" stays at the bottom of the phone screen while you look through the choices.

## 3. The streets on the map

You asked whether the streets could be drawn the same way. The ride and delivery maps now use a **quiet street map**: light grey land, white roads, soft grey street names, and no shop or bus icons, so the route and the vehicle stand out. It is used on:
- the trip screen;
- choosing a ride;
- the rider's live map;
- the driver's maps.

The other maps in Trothen (jobs, rentals, the Market) keep the normal colourful map, where shops and landmarks help.

How it looks depends on the map service set on Render:
- **Google Maps** (`GOOGLE_MAPS_API_KEY`): Google draws the quiet style itself (Google's own map styling). This looks the most like the app you showed.
- **Mapbox** (`MAPBOX_TOKEN`): Mapbox's "Light" map.
- **Neither (today):** the OpenStreetMap streets, shown in soft greys. It is close, but not as clean, because OpenStreetMap's pictures can't be restyled, only toned down. Another provider's light map can be named with `MAP_TILE_URL_QUIET`.

## 3. Also fixed

- **"Watch how it works" appeared twice on Rides.** The Home page's video button stayed when you moved to Rides. A page now only keeps its own button.
- **The delivery screen now shows the drop-off code and the driver's details.** These are the rating, the vehicle model and, once they have accepted, the plate, the same as for a ride.
- All the new words are in Spanish too.

## What I checked

- **The new screens** on a phone and a laptop (18 checks):
  - the ride on its way;
  - the driver arrived;
  - a delivery;
  - Help;
  - closing;
  - no page errors.
- **The booking:** the choices, and the Choose button.
- **The "Book a ride" help video** was recorded again (phone and laptop), because the booking screen looks different. Every other video still matches the app.
- **Everything from before,** on a clean copy.

## What needs you, not code

- **The map service.** For the cleanest street map, and because OpenStreetMap's own servers are not meant for a busy business app (Admin → System check already says so), connect Google Maps or Mapbox on Render. Both have a free monthly allowance that covers a young app. After that you pay for what you use. This is a contract and cost decision for you.

- **Tipping during a ride.** That app has a Tip button on the trip screen. Trothen has tips for jobs (when the customer marks the job done), but not for rides or deliveries. Adding them is a business decision:
  - is it 100% to the driver, as tips for jobs are?
  - is it paid in the app only, or in cash too?

  Tell me and I'll add the button.
- **"On time" / "Late".** That app compares the arrival with a promised time. Trothen promises no arrival time, so it shows only the expected time. If you want a promise (for example "a driver within 10 minutes"), that is a business rule to decide first.
- **The home page** with "For you" and offers would be a redesign of the whole app, not only rides. Tell me if you want it next.
