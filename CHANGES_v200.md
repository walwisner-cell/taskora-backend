# Trothen v200: drivers choose when their pass starts

You asked whether drivers could start their pass themselves, and asked for the best option. Until now, a pass started the moment it was bought: a driver who bought a Daily pass at 6 AM and started driving at 2 PM had already lost 8 hours.

## How it works now

1. **A pass bought while the driver is not working waits, "ready".** The Driver Pass card says "Your Daily pass is ready", with a large **Start my pass now** button.
2. **It starts on whichever comes first:**
   - the driver taps **Start my pass now**;
   - the driver taps **Set to available**. This way a driver who forgets can't lose commission on a ride. They are told: "Your Daily pass has started because you set yourself Available."
3. **Bought while Available:** the driver is already working, so it starts at once.
4. **Bought while another pass is running:** it starts when the first one ends, as before, so no days are lost.
5. **The card shows the time left** while a pass runs ("14 h left", or "5 days left").
6. **An unstarted pass can be started for 90 days.** The driver is reminded 7 days before. After 90 days it lapses, as gift cards and transit passes do. The payment and its receipt stay on record.
7. The free first week works as before: the driver starts it when they are ready.

A pass can't be paused once it runs. Most ride apps don't allow pausing either, because a driver could pause between rides and keep the pass for ever.

## Also in this package

- **The rider's messages during automatic matching now give the offer in L$,** as the rider typed it (it showed US$).
- **They also say which driver it is on:** "…sent your offer to the next nearest driver, Marcus (driver 3 of up to 5)". It used to say "the first driver" every time.
- **Everything from v198 and v199** (the ride maps in colour; the ride request card, rating, booking for someone else, the phone view). If you haven't run finish_v198.bat or finish_v199.bat, you don't need to: run only finish_v200.bat.

## What I checked

- The new checks (17):
  - ready when bought offline;
  - started by the button;
  - started by going Available, with the message;
  - starts at once when Available;
  - booked after a running pass;
  - the 7-day reminder and the lapse after 90 days, with the receipt kept;
  - the card on a phone;
  - no page errors.
- The checks from before: rides (v198: 33, v197: 21), money (24), the full review (28).

## What needs you, not code

- **The 90 days.** I chose 90 days, as is common for prepaid passes. If you want a different number, or no limit, tell me. Check with your lawyer whether Liberia or your other countries have rules on prepaid expiry.
- **Refunds of a pass never started.** Today there are none. Some apps refund an unstarted pass on request. That's a business decision.
