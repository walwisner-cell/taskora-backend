# Trothen v228: gaps closed in Delivery

Walter asked on 19 December 2026: "ok please check for gaps and fix all".

I checked the whole app first: the code checker, the server logs from every test run, every button, and every help video. All were clean. The gaps I found were all in the new Delivery service.

## What I fixed

1. **A shopping run already bought could be cancelled for a full refund.** The courier had paid for the shopping with their own money, so cancelling would have left them out of pocket. Once the receipt is added, the run can't be cancelled for a refund; the customer is offered "Report a problem" instead.
2. **The sender couldn't see where the courier was.** While a parcel is being carried, the sender now sees "The courier was here, 3 min ago", with a link to open the place in Maps. This is the same idea as a rider seeing their driver. It uses the route the courier's phone already records between pick-up and drop-off, and only the sender sees it.
3. **There was no way to rate the courier.** A finished delivery now has "Rate the courier", using the same reviews as every booking.
4. **A delivery dropped off without the code could wait for ever.** If the sender never confirms, the courier is never paid. Admin → Delivery now shows "Mark delivered" on these deliveries, to use after calling the sender or the receiver. The courier is then paid, both people are told, and the action is logged. The System Check item that flags these now points to that button.

## Checked and already working

- A guarantor with the pro's own phone number is refused. This was saved as a to-do earlier, but it was already built.
- Pros can choose "Pick & Drop" when they sign up, to become couriers only.

## Still waiting on Walter

- **Featured pros while plan fees aren't charged.** At the moment, nobody is featured. Do you want Pro and Super Pro featured free in the meantime?
- **Help videos in the new look.** There are 42 videos, and re-recording them takes about 4 hours. Every video's steps still match the app.

## Files

- `src/send.js`
- `src/routes/send.routes.js`
- `src/routes/payments.routes.js`
- `src/system-check.js`
- `public/app/send.js`
- `public/index.html`
- Test `tb226`, now with 38 checks.
