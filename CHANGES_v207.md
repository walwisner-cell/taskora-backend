# Trothen v207: shared rides on a set route, and every help video recorded again

You asked for two things:
- **update all the help videos** (there was no video for shared rides);
- **perfect shared rides**, for example by letting the driver say where he runs.

## 1. Shared rides: the driver sets the route he runs

Shared taxis and kekes in Monrovia run a route ("Broad Street to Red Light, through ELWA Junction"), often back and forth, picking people up anywhere along it. Until now a driver could only say where they were heading, and riders were matched by direction alone.

### The driver now says where they run

In Rides → Shared rides, under **"Where do you run?"**:
- **Where the run starts.** Leave it empty to start where you are now.
- **Up to 3 places on the way** ("+ Add a place on the way"), so the route follows the driver's road.
- **Where the run ends.**
- **"I run back the same way (back and forth)".** Riders going back can book too.
- **One map of the whole run**, from start to end.
- The free seats and the price of a seat, as before. The highest price allowed is now a whole private ride over the run.

**Other things for the driver:**
- **"Your last run … Use it":** a driver who runs the same route every day switches on with one tap, with the same places, seats and price.
- **"Change the run, seats or price"** while shared rides are on. Riders already booked carry on.
- **What was typed is kept** if the page refreshes while the driver is filling in the run.

### Which riders see the trip

A rider sees the trip only when all of these are true:
- **their pick-up and their drop-off are both close to the route** (within about a kilometre);
- the drop-off **comes after the pick-up**, in the direction the driver runs;
- **the driver hasn't already passed their pick-up.** On a back-and-forth run, a rider behind the driver who is going the other way is picked up on the way back.

The minutes until the driver arrives are counted along the route.

**Riders see:** "Runs Broad Street → ELWA Junction → Red Light, and back".

**If a rider tries to book a seat off the route**, they are told the route, and that their pick-up and drop-off must both be on it, in that direction.

### A gap I found and fixed

**When the only drivers near a rider were giving shared rides**, the rider was told "No drivers are online near you right now", and the shared trips going their way were never shown. They now show, with "No private rides near you right now" underneath.

## 2. The help videos

- **New: "Give shared rides"**, a step-by-step video for drivers on a phone and a laptop: setting the run, the places on the way, back and forth, seats, price, switching on, changing the run, and "Use it" the next day.
- **New: "Shared rides"**, an animated explainer for riders and drivers: how it works, booking a seat, safety in a shared car (give your PIN only to your own driver), and setting a run.
- **"Book a ride" (step by step and explainer), updated:**
  - booking for someone else, whom Trothen texts the driver, plate and PIN;
  - shared rides going your way, shown first;
  - five minutes to pay once the driver accepts;
  - rating 1 to 5 stars, for 7 days after the trip.
- **"Drive for Trothen" (explainer), updated:**
  - "Set to available", which replaced "Go online" in the app;
  - the ride request with its countdown;
  - "don't set off until the rider has paid (up to 5 minutes)";
  - the Driver Pass starts when you do;
  - shared rides;
  - stars.
- **Every other step-by-step video recorded again**, the public ones on a phone and a laptop and your team's Admin videos (57 in all), so they show the screens as they are now: the phone layout, the pinned-place box with its map, the help buttons, and the new System check lines.
- **The "Watch how it works" button** now also sits on the Shared rides card (for drivers) and above "Shared rides going your way" (for riders).

Before recording, all 57 videos (phone and laptop, public and team) were run step by step against the app. They all match.

## What I checked

- **The new checks (27):**
  - the route itself:
    - on the route and in the direction: offered;
    - the other way: not offered, unless back and forth;
    - off the route: not offered;
    - already passed: not offered;
    - without a destination;
  - setting a run: the same place twice, more than 3 places, a run over 80 km;
  - the run remembered, and riders on and off the route;
  - booking off the route;
  - the rider's card and the driver's form on a phone: Change, "+ Add a place", "Use it", and what was typed kept;
  - no page errors.
- **Everything from before, on a clean copy.**

## What needs you

- **Shared ride insurance.** Check that drivers' insurance covers several paying riders at once.
- **The kilometre.** Riders up to about a kilometre from the route are offered the trip. Tell me if you want it tighter or wider.

## This package includes v200 to v206

Run only finish_v207.bat.
