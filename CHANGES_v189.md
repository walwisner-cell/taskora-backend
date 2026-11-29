# Trothen v189: does the logic hold, from start to finish?

## What I did

The earlier rounds checked pages, forms and permissions. This round I checked whether the **business rules make sense and hold up**: that money always adds up, that nothing happens twice, and that what the server, the pages, the manuals and the videos say all agree.

1. **Double clicks and two people at the same moment.** Each important action was sent 3 to 5 times at once:
   - "Job is complete" (5 times): the money was released **once**.
   - "Request payout" (5 times): **one** payout, and the balance never went below zero.
   - A review (5 times): **one** review.
   - The **last item** in a store, bought by 4 people at once: **one** order. The others were told it is sold out, and the stock never went below zero.
   - One **Market** item, bought by 3 people: **one** buyer. The others were told someone else is buying it.
   - The **same nights** at a rental, booked by 3 guests: **one** booking. The others were told those dates are taken.
   - A **dispute decision** by an admin (3 times): decided **once**, and the money moved once.
   - Across all bookings, no booking was paid out twice, or both paid out and refunded.
2. **The rules themselves** (splits, refunds, automatic completion, expiry dates, licences, sign-up on the live site, money totals), read in the code and tested.
3. **The manuals and videos**, compared with what Trothen now does.
4. **Everything from before, on a clean copy:**
   - all 40 recorded help videos still match the app step by step;
   - money, accounts, v184, v185, the typing checks, the permission checks, the department check;
   - over 1,000 wrong entries never crashed the server;
   - old data with hidden code in it doesn't run anywhere;
   - every page as every role, on laptop and phone.

## What I found and fixed

1. **Expired goods could still be sold.** A Store good with an expiry date that had passed stayed on the shelf, and customers could buy it (food, medicine, cosmetics). Now:
   - it leaves the shelf by itself the day after its expiry date;
   - it can't be bought ("…has passed its expiry date, so it can't be sold");
   - the seller sees it marked **"Expired: not shown to customers"**.
2. **On the live site, with no email service connected, the sign-up code was shown on the screen.** Anyone could open an account with **someone else's email address**. The same was true of the code that checks a phone number. Now, on the live site:
   - codes are only ever sent by email or text message;
   - if no email service is connected, sign-up says so and stops.

   For your own testing, setting `TROTHEN_SHOW_CODES_ON_SCREEN=yes` on Render shows them on the screen again. Admin → Go-Live has a new line that turns red while it is set, so it can't be forgotten. (The password-reset link was already never shown on the live site.)
3. **Personal answers could be kept in the browser's cache.** These are a person's profile, payments, receipts and PDFs. On a shared computer, the next person could bring some of them back. Now every answer sent to a signed-in person is marked "do not store" (an OWASP standard).
4. **Money totals for the admin could show floating-point leftovers,** like $360.00000000004, because amounts were added up without rounding. The totals on the Payments page and in the by-region figures are now rounded to cents.
5. **A pro whose licence or insurance had lapsed couldn't save any setting** (name, business name, radius) until they entered a new expiry date. The v187 check refused the old, already-saved date every time. Now:
   - a date that is already saved isn't checked again;
   - a new date in the past is still refused;
   - the expiry reminders and the profile badge still deal with the lapsed licence.
6. **The manuals and the Go-Live video now match:**
   - **Customers & Providers** says who can suspend or hold an account (since v188), and that each one is written in Access Logs;
   - **Access Logs** lists suspensions and holds among what it records;
   - **Go-Live** has the new line about codes, and says that sign-up needs email on the live site;
   - **the Go-Live video was recorded again**, because its checklist gained the new line. It also shows the new icons from v186.

## Checked and found right (no change needed)

- **Splits in a dispute:** the refunded part and the released part always add up to what was held. Commission is worked out on the released part only.
- **Cancelling:** a booking can be cancelled for a full refund until the pro says the work is finished. After that, it goes to Report a Problem, so a person looks at it.
- **Automatic completion:** if the customer doesn't answer, a finished job completes by itself. A reminder comes a day before. A job under dispute never completes by itself.
- **Password reset** on the live site is never shown on the screen; it was already protected.

## What needs you, not code

- **Email must be connected on Render before real people sign up** (SMTP). Without it, the live site now refuses new sign-ups instead of showing the code on screen.
- **A business rule to decide: cancelling after the pro has arrived.** Today a customer can still cancel for a full refund after the pro has arrived, up to the moment the pro says the work is finished. Many platforms charge a call-out fee once the pro has travelled. If you want that, tell me the amount or the percentage and I'll add it.
- **Two-factor sign-in codes on the live site:** if no email or SMS service is connected, the code is shown to the person signing in. This keeps you from being locked out, but it means two-factor adds nothing until email is connected. Connecting email fixes it.
- The items from v188 still apply: live payment accounts, removing the demo accounts, a lawyer's review of the legal pages, and cloud storage for the videos.
