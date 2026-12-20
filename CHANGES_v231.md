# Trothen v231: Delivery, made to best practice

Walter, 19 December 2026: "Can you fix the deliver, please make it best practice what's not supposed to be there please remove and add what's supposed to be there best practice and international standards. Please fix all the gaps".

I measured Delivery against how the well-known delivery services work (Uber Connect, Bolt Delivery, Glovo, Lalamove).

## Removed

- **Choosing a courier by name from a list.** Delivery services don't do this: you see one price and request, and the nearest courier is asked. The sender now sees one price and a "Request delivery" button.
- **The courier's name before they accept.** "Asking James Roberts (courier 1 of up to 3)" now reads "Finding a courier". The sender sees who is coming only once a courier has accepted.
- **What a parcel is worth, shown to the courier.** A courier shouldn't know which parcels are valuable. Only the sender sees the declared value.
- **Sales talk on the sender's form.** The "Want to earn by delivering?" line is gone from the form.

## Added

- **A price breakdown before requesting.** It shows the vehicle, the distance, and how far away the nearest courier is. Then it lists the delivery price, Trothen's service fee, the shopping budget (on a shopping run), and the total paid now and held until delivery. On a cash delivery, it says who pays the courier in cash.
- **A progress line on each delivery.** It shows Requested, Courier accepted, Collected (or Shopping bought, then On the way to you), and Delivered, each with the time it happened.
- **The courier's vehicle plate**, once they accept, as ride apps show it.
- **Sizes with the most each may weigh and its rough size:**
  - Small: up to 5 kg, about 40 × 30 × 20 cm;
  - Medium: up to 20 kg, about 60 × 40 × 40 cm;
  - Large: up to 50 kg, about 100 × 60 × 60 cm.
- **A place name or directions is now required** for the pick-up and the drop-off. A pin alone isn't enough for a courier in a city without street numbers, and the delivery used to say "Pick-up pinned on the map".
- **The cancellation and problem rules, stated on the form:** free to cancel until the courier collects it, and report anything lost or damaged within 24 hours (the team looks at the pick-up and drop-off photos).
- **Couriers see how far the pick-up is from them,** with the trip distance and the size, before they accept.

## Gap fixed

- **A courier who dropped an accepted delivery ended it.** Now the delivery goes to the next nearest courier, with the sender's money still held, the same as a decline. The sender and the courier are both told. It ends and is refunded only if no other courier can take it (up to 3 couriers in all).

## Help video

"Send a parcel, or a shopping run" has been recorded again with the new steps, for phone and laptop.

## Tests

- tb226 (40 checks), tb227 (24 checks) and tb229 (19 checks) all pass.
- Both Delivery help videos match the app.
