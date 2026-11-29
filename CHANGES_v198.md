# Trothen v198: rides perfected, booking for someone else, and the phone view

You said rides work well and asked me to make them perfect, to best practice and international standards. You also asked two more things:
- make the phone view perfect, because most people will use Trothen on a phone;
- let someone book a ride for another person.

All three are in this package.

## 1. The driver's request card

A new request (or a rider's fare offer) now opens as one clear card, the way ride apps do it:
- **the fare in large type** (L$472), with the US$ under it;
- **a countdown** of the time left to answer ("4:42 to answer"), and a bar that empties and turns red in the last minute;
- **how far the pick-up is from you** ("0.3 mi from you"), and where the rider is going (or "The rider tells you when you arrive");
- cash or paid in the app, the number of passengers, and the rider's first name;
- **one big green Accept button** (58 px high on a phone), with "Suggest a fare" and "Decline" under it.

**It rings and vibrates** when a request comes in, like an incoming call, until the driver answers, presses "Silence", or 45 seconds pass. The ringtone is the one the driver chose in their call settings.

## 2. The rider's waiting card

While the rider waits for a driver, they see one calm card:
- **"Waiting for Emeka to answer"**, with a pulsing dot;
- the driver's photo, rating and vehicle;
- their offer, and a bar showing the time left;
- with "Send to the nearest driver": **"Driver 2 of up to 5"**, so the rider knows Trothen is passing it on by itself;
- **when the driver suggests another fare**, it is shown large ("Emeka suggests a fare: L$520. You offered L$472.") with Accept, Suggest another fare, and Cancel;
- **when the fare is agreed and must be paid**, "Pay" is the main button, with the time left to pay;
- **Cancel is always there**.

## 3. Rating the driver after the ride

When a ride ends, the rider sees **"How was your ride with Marcus?"**:
- **1 to 5 stars**, as large buttons;
- **one tap on what stood out.** For a good ride: Safe driving, Friendly, Clean vehicle, On time, Knew the way. For a bad one: Unsafe driving, Rude, Late, Dirty vehicle, Wrong route, Asked for more money;
- an optional comment.

How it works:
- **"Not now"** puts it away; "Rate this ride" stays on the ride in Past rides.
- A ride can be rated once, for 7 days after it ends.
- The rating counts in the driver's average, and the driver is told.
- The driver sees the rider's first name only.
- **A 1 or 2-star rating for "Unsafe driving" or "Asked for more money" goes straight to the Trothen team**, as the ride apps do for safety.

## 4. Booking a ride for someone else

You asked: "what if I am booking a ride for another person". The ride form now has **"For me / For someone else"**, as on Uber and Bolt. With "For someone else", you fill in three things:
- the rider's name;
- their phone number;
- a box to tick that they agreed (privacy law needs this, because their number goes to the driver).

Then:
- **The driver sees the rider's name** ("Mary Kollie (booked by Jordan)"). They can call or text Mary on her phone, and message you in the app.
- **You get the PIN and the driver's details,** with one tap to **send them to Mary by SMS or WhatsApp**. The message is already written: the driver, the vehicle, the plate, the PIN, and a link to follow the trip.
- **You pay, and the ride stays on your account,** so you are responsible for it. You follow the trip live as usual.
- A "Phone call via Trothen" from the driver rings Mary, not you.

## 5. The phone view, on every page

I checked every page (69 of them: public, customer, pro and admin) and every window (confirm, report, suggest a fare, review, the More menu, the live trip screen, the map picker, paying) on a small Android (360 px wide) and an iPhone (390 px wide).

**Already right (no change needed):**
- nothing on any page was wider than the screen;
- every field was already large enough that iPhones don't zoom in when you tap it.

**Fixed:**
1. **Installed on a home screen, the top of the app went under the phone's clock and battery** (the "notch" on iPhones and many Androids). That space is now kept navy, and the top bar stops just below it. On its side (landscape), nothing goes under the rounded corners or the camera.
2. **While typing, the bottom menu now steps aside,** so the field and the keyboard have the whole screen. The same goes for the "Choose" bar, the location-sharing bar and the install banner. They come back when you finish typing.
3. **Small text** (11.5 px on some labels, chart labels and the pricing badge) is now at least 12 px.
4. **Tap targets** are at least 44 px high on a phone (Apple's and Google's guidance, WCAG 2.5.5). This includes small buttons, "Sign in to buy or sell", and file "Choose" buttons.
5. **Windows and sheets** no longer scroll the page behind them when you reach their end.
6. **The live trip screen:**
   - the handle to open the sheet is easier to hit;
   - the "Send a me…" button, which was cut off, is now "Message".
7. **The ride form's search boxes** said "Pick-up: search a place, e.g. ELW…", cut off on a phone. They now say "Search your pick-up place" and "Where to? (optional)". The examples are still under the boxes.

## 6. Mistakes I found and fixed

1. **On the "Choose a ride" screen, "Cash" / "In the app" did nothing.** Two parts of the code used the same name, so the button to pay for an agreed fare had replaced the cash / app switch. Each now has its own name.
2. **Opening Rides from the home page or a notification left "Home" marked** in the menu and the bottom bar. Home's "Watch how it works" button also stayed on Rides beside its own, so there were two. The menu now remembers the page that is really open.

## What I checked

- **The new checks (33):**
  - booking for someone else: agreement, phone and name checked; the driver sees Mary's name and calls her number; the booker gets the PIN;
  - rating: only finished rides; only the rider; once; within 7 days; only fitting tags; low safety ratings reach the team;
  - the request card and the waiting card on 360 px and 390 px phones: the countdown, the distance, the big Accept, nothing wider than the screen;
  - rating and "For someone else" on screen;
  - one "Watch how it works" on Rides;
  - no page errors.
- **The phone check** of all 69 pages and the 9 windows, at 360 px and 390 px.
- Everything from before, on a clean copy.
- The help videos: every step still matches the app.

## What needs you, not code

1. **Tips for drivers.** Ride apps offer a tip on the rating screen. Trothen has tips for jobs, not rides. If you want them, tell me:
   - are tips 100% to the driver?
   - in the app only, or in cash too?
2. **Drivers rating riders.** Uber and Bolt let drivers rate riders too. Trothen has no rider ratings yet. Do you want them, and should a low-rated rider be paused, as no-shows already are?
3. **Booking for someone else.** The rider (Mary) is not ID-verified, only the person who booked. Uber and Bolt allow this, with the booker responsible, and that is how it works now. If you want only verified people to ride, tell me and I'll limit it.
