# Trothen v229: one switch decides "Soon", and the home page keeps up

Walter, 19 December 2026: "look like the switching off is not working and also ride is not working", then, sending a phone screenshot with Rides and Delivery both on "Soon": "Soon is still there, I want when I switch it off then it says soon".

## What was wrong

1. **The switch wasn't the only thing deciding.** Rides and Delivery are also opened country by country, in Admin → Rides and Admin → Delivery. On the live site they were open in no country, so the home page said "Soon" while the switch showed On.
2. **The home page didn't keep up.** It asked the server which services are open only once, when the page loaded. After switching, the same page kept the old answer until it was reloaded.
3. **A slow start showed "Soon" by mistake.** If the server took more than 10 seconds to answer (Render waking up), the home page treated Rides and Delivery as closed and showed "Soon". It stayed that way.

## What I changed

- **The switch decides.**
  - Switching Rides or Delivery on opens it in every live country (Liberia), if it was open in none.
  - The switch now shows Off whenever the home page would say "Soon", so the two always agree.
  - Switched off, both say "Soon" and "Coming soon".
- **The home page asks again** each time it is opened, when the phone or tab comes back to the screen, and straight after a switch. A change shows without reloading.
- **Until the server answers, nothing says "Soon",** and the page keeps asking, for up to about 4 minutes.

## Rides

I tested a rider in Liberia from start to finish, with the same steps on the live site:
1. The Rides line opens the Rides page.
2. "Use my location" sets the pick-up, and a destination is pinned.
3. "Find drivers near me" shows the nearby driver with the price in L$ ("Choose Car · L$410").
4. The request reaches the driver.

All of it works. "Ride not working" was the stale "Soon" (points 1 to 3 above).

## Files

- `src/routes/send.routes.js`
- `public/app/home.js`
- `public/app/send.js`
- `public/index.html`
- New test `tb229`, with 19 checks.
