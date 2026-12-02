# Trothen v205: the gaps between the flows

You said there seemed to be several gaps, and asked me to fix everything at once rather than round after round.

This time I didn't recheck screen by screen. I looked for what falls **between** the parts of Trothen:
- what happens when **nobody presses the next button**;
- what happens when **a message can't be sent**;
- what is **left behind when an account is erased**;
- what is **kept longer than it needs to be**.

That is where the gaps were. I fixed 7.

## 1. A job that stopped after the pro arrived

Every kind of booking already had its own clock:
- not paid: cancelled;
- not answered: expired;
- not started a week after the day: cancelled and refunded;
- finished but not confirmed: completed by itself.

**The gap:** the pro set off or arrived, and then **neither person pressed anything**. No "I've finished", no Mark Complete, no problem reported. The customer's money stayed held, and nobody was told.

Now:
- **a week after the last step, both are asked once:** "Is the job finished?", with what to press;
- **nothing is cancelled or paid by itself here**, because the work may well have been done.

## 2. A safety net in System check

**New line in Admin → System check: "No money is held on a booking that has stopped moving".** It lists:
- **any booking with money held and nothing happening for 30 days**, whatever kind it is;
- **any problem report left 14 days without a decision.**

It catches whatever falls between the clocks, including cases nobody has thought of yet, and tells the team where to look. Monthly rentals and rides are left out: rentals run for months on purpose, and rides have their own checks.

## 3. The person a ride is booked for is now texted

**Before:** when someone booked a ride for another person, the rider heard nothing from Trothen. The person who booked had to forward the driver, the plate and the PIN by hand, and might be busy or offline.

**Now**, as ride apps do, Trothen texts the rider directly, the moment it happens:
- **when the ride is confirmed:** who booked it, the driver, the vehicle and plate, **the PIN**, and **a link to follow the trip**;
- **when the driver taps "I have arrived":** "your driver is here, check the plate, give the PIN".

Each text is sent once. The person who booked sees "✓ Trothen texted them…" and can still send it themselves.

The box they tick now says the rider also agreed that **Trothen texts them the trip details**.

## 4. Emails and texts that fail are no longer lost

In v204, a failed email or text was tried again after 20 seconds and after 2 minutes, from memory. **If the server restarted in between** (every deploy does), or the service was down for longer, the message was lost.

Now a failed message goes into an **outbox** that is kept, and is tried again every 5 minutes:
- **emails** for up to a day;
- **texts** for 30 minutes. A text saying "your driver is here" is no use hours later, so it is dropped rather than sent late.

A wrong email address or phone number is not tried again.

**New line in System check: "Emails and texts are not piling up".** It turns red if 5 or more messages have been stuck for over 15 minutes, which usually means the email or Twilio account has a problem (keys, or no credit left).

## 5. Erasing an account now covers rides and maps

When a super admin erases a closed account, Trothen now also removes:
- **from that person's rides:**
  - the pick-up and drop-off points (often their home);
  - the photo of the pick-up spot;
  - the route driven;
  - the live position;
  - the points the pick-up was moved through;
  - the phone number of anyone they booked for;
- **as a driver:** their routes;
- **their pins** that taught Trothen where places are (the place itself stays if others pinned it too);
- **their shared-ride trips;**
- **their basket and saved goods;**
- **any message still waiting to be re-sent to them.**

The rides themselves (fare, date, times) stay as the record, as with every other booking.

## 6. The pick-up photo is no longer kept forever

A rider can add a photo of the pick-up spot, which is often their door or gate. The trip's route was already deleted after 30 days (Admin → Rides), but the photo was kept for good.

Now it is deleted at the same time, together with the points the pick-up was moved through. How far it was moved is kept.

## 7. Two lists that only grew

- **Sign-in sessions** whose sign-in had run out (after 7 days) were never removed. They are now cleared daily.
- **Notifications** were kept forever unless the person cleared them. Now:
  - **read ones are kept 180 days;**
  - **unread ones a year.**

  The bookings, payments, receipts and messages themselves are the record; a notification is only the alert about them.

  Both lists slow every page that reads them as Trothen grows.

## Also checked, and fine

- **Every upload** has a size limit and accepts only the right file types.
- **Every other unfinished state** has a way out:
  - a ride never started;
  - a ride never ended;
  - a ride not confirmed;
  - an unpaid booking;
  - an unanswered request;
  - an unpacked store order;
  - a market order;
  - a stay.
- **Backups** keep 14 days and remove older ones.
- **Losing connection:** when the phone loses its connection, pages retry by themselves and show "Reconnecting…". Bookings and payments are never sent twice.

## What I checked

- **The new checks (28):**
  - erasing an account (10);
  - the stopped job and the System check net (6);
  - housekeeping (2);
  - texting the person a ride is for (5);
  - the outbox (4);
  - the pick-up photo (1).
- **Everything from before, on a clean copy:**
  - rides, shared rides, passes, money, accounts;
  - other people's records;
  - hidden code (XSS), accessibility, double taps, bad input;
  - the help videos.

## Being honest about "no gaps"

No review, by me or anyone, can promise zero gaps in a system this size (about 570 server addresses and 70 pages). Three things give real confidence over time:
1. **System check**, which now watches money, messages and stuck bookings by itself, and tells your team.
2. **An outside security and code audit before you grow**, by a firm that has never seen the code. Fresh eyes find different things.
3. **A simple way for users to report a problem.** "Report a Problem" exists on bookings. Keep reading what comes in, and send me anything odd.

## Still waiting on you

- Twilio (texts), SMTP (email) and `MAPBOX_TOKEN` (road routes) on Render. **The texts in point 3 only go once Twilio is set up.**
- The postal address for offer emails.
- The open business decisions:
  - tips;
  - drivers rating riders;
  - women-only seats;
  - pass expiry and refunds;
  - insurance for shared rides.
- **The retention times** I chose (notifications 180 days and a year, stopped jobs asked after 7 days, flagged after 30). Tell me if your lawyer or your team wants different ones.

## This package includes v200 to v204

Run only finish_v205.bat.
