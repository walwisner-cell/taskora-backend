# Trothen v223: Rides open in Liberia, and taps that always open

## Why I made this change
Walter said: "please allow everything to open. Sometimes when you click on it, it does not open."

## 1. Rides are on in Liberia
- **What happens:** on the first start after this update, Rides is switched on for Liberia. The Rides tile on the home page becomes a normal tile again, with no "Soon".
- **Fares:** rides use Liberia's starter fares, in Liberian dollars:
  - motorbike: L$50 to start, L$25 a km, L$2 a minute, at least L$75;
  - keke: L$60, L$25 a km, L$2 a minute, at least L$100;
  - car: L$150, L$50 a km, L$4 a minute, at least L$250;
  - van: L$250, L$70 a km, L$5 a minute, at least L$400.
  - They show as "starter fares: check them" in Admin → Rides → Fares until the team saves its own.
- **It happens once.** If the team later switches Rides off in Admin → Rides, it stays off.
- File: src/launch-countries.js.

## 2. Taps that sometimes opened nothing
**Why it happened:** many screens redraw themselves on a timer:
- the home page every half-second for its first 10 seconds while it settles;
- live updates every 10 seconds;
- rides every 8 to 10 seconds;
- trip tracking every 6 seconds.

If a redraw happened between finger down and finger up, the button touched was swapped for an identical new one, and the phone dropped the tap.

**What I changed:**
- **Home page:** the tiles, the next-booking card and the "Needs you" list are only rewritten when something in them actually changed.
- **Everywhere** (public/app/a11y-v219.js): if the button you pressed is replaced while your finger is on it, the same button now under your finger is pressed instead, exactly once.
  - A scroll that starts on a button does not press it.
  - A long press (over 1.5 seconds) does not press it.
  - A tap the phone does deliver is not counted twice.
- **The "Manual" button on admin pages:** a page that draws its content a moment after opening (Organizations, for one) could wipe the button out. It is now put back. This is also why the "sales" help video check failed in the full v222 run.

## 3. The Rides tile could stay on "Soon"
If the home page asked which countries have rides before the app was ready, it remembered "no rides anywhere" and never asked again, so the tile could stay on "Soon" where rides are open. It now asks again until the server answers. Pushed as a follow-up commit; three test runs in a row pass.

## Files
- src/launch-countries.js
- public/app/home.js
- public/app/a11y-v219.js
- public/app/admin-manuals.js
- public/index.html (cache stamps)
- CHANGES_v223.md

## Tests
- **10 new checks:**
  - Rides on in Liberia (once), and the home page knows it;
  - the Rides tile is a normal tile;
  - the home tiles are not rebuilt while nothing changes;
  - a home tile replaced while pressed still opens the Market;
  - any button replaced while pressed is pressed exactly once;
  - a normal tap and a finger tap still count once;
  - a scroll that starts on a button does not press it;
  - no page errors.
- **Earlier tests still pass:** v214, v216, v217, v218, v219, v220, v221 and v222.
- **Help videos:** every one matches the app, "sales" included.
