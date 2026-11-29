# Trothen v184: a "Watch how it works" button on every page that has a video

v184 goes on top of v183.

## What you asked
"I did not see videos about tokens." "Also check for videos that were not done." And: "Make sure all the videos are linked."

## What was wrong
The Tokens video was made in v182 and is on the live site. But you could only reach it from your name in the top corner, then **Help videos**. The Tokens page had no button for it.

The "Watch how it works" button was only on the 9 pages from v178: Rides, Post a Job, My Store, the Market, Deliveries, Verification, the cart, selling an item and adding a good. When I made the 17 new module videos in v182, I didn't add the button to their pages. That was my mistake. The Admin pages had no buttons at all: the team's videos were only in Admin → Help videos.

## What I changed
**The button is now under the heading of every page that has a video:**
- **for pros:**
  - Overview (two buttons: Get ready to take work, and Your Trothen Score and plan)
  - Job Matches
  - My Contracts
  - Earnings & Payouts (two buttons: Earnings and cash out, and Add Mobile Money)
  - **Tokens**
  - Portfolio (your profile, prices and portfolio)
  - Business Tools
  - Receipts
  - Settings (your account and data)
  - Rides (Drive for Trothen; the Rides page also has the ride-booking video)
- **for customers:**
  - Overview (Find and book a pro)
  - My Bookings (two buttons: My Bookings, and Report a problem)
  - Favorite Pros
  - Payments (two buttons: Protected or cash, and Add Mobile Money)
  - Store Orders
  - Quotes & Invoices
  - Receipts
  - Saved
  - Settings
- **for everyone:**
  - Verification
  - Rentals ("Book a place to stay"), which changes to "Rent out your place" in Hosting
  - Messages, on a laptop only. On a phone the chat needs the whole screen, so the video is in Help videos there.
  - **Create an account:** the sign-up form plays "Create your account". It isn't shown on the sign-in form.
  - **Contact us:** plays "Get help".
- **the Admin team:** every one of the 31 Admin pages. On Admin → Tokens, the button opens Help videos and plays the Tokens video for the team. Each admin sees the button only on the pages they can open.

One tap plays the right video: the phone version on a phone, the laptop version on a laptop, in English or Spanish. The button appears once, however often the page is opened. It is at least 44 pixels tall and never wider than the screen.

Where a page has two videos, each button says which one it plays, for example "Report a problem" next to "My Bookings: from booking to done".

## Videos that were not done: the check
I opened every page in the menus, as a pro, a customer and the super admin, and compared each page with the videos:
- **Pros:** every page has a video.
- **Customers:** every page has a video. Saved uses the Market video, since saved goods are bought in the Market.
- **Admin:** all 31 pages have a team video. Help videos is the list itself, so it needs none.

No video is missing. What was missing was the buttons.

**Every one of the 32 help videos now has a button on a page that leads to it.** The test checks this against the list of videos, so a new video can't be left without one. All 25 team videos are linked from their Admin pages. If there is a subject you want a video for that isn't a page in the menu (for example how Trothen Points work, or calls), tell me and I'll make it.

## Tests
- **`t184` (new, 30 checks):**
  - the button on every pro, customer and Admin page that has a video;
  - it plays the right video on Tokens, on a phone and a laptop, and for the team;
  - shown once;
  - none above the chat on a phone;
  - Spanish;
  - customers never get a pro video;
  - Rentals and Hosting;
  - the pages with two buttons;
  - sign-up and Contact us;
  - every one of the 32 videos has a button, and all 25 team videos are reached from an Admin page;
  - no public buttons in Admin.
- Every earlier suite, on the file store and on Postgres.

## Files
**Changed:**
- `public/app/help-videos.js` (the buttons)
- `public/index.html` (the new version number, so phones load the new file)

Nothing to install, no database changes, and no videos re-made.
