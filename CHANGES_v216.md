# Trothen v216: a simpler home page

## Why I made this change
Walter said the front page repeated itself and was hard to find your way around. I counted the repeats:
- the promise ("ID checked, written agreement, payment held") was said five times;
- there were four "Post a job" buttons;
- it listed all 61 kinds of work.

A signed-in customer had to scroll past the same sales page before reaching anything of their own.

I built the version Walter approved from the sample. It follows WCAG 2.2 AA:
- tap targets of at least 44 px;
- readable contrast in light and dark mode;
- one h1 per page;
- every button can be reached by keyboard.

## What a visitor sees now
- **Top of the page:**
  - the headline and the search box;
  - the promise once, as three short ticked lines (the long paragraph under the headline is no longer shown);
  - four "Often booked" links, then "Show all kinds of work", which opens the All categories page.
- **"What can we help with?"**: four tiles, Services, Rides, Market and Rentals.
  - Rides shows only when rides run in at least one country.
  - Tapping Rides asks a visitor to sign in.
- **How booking works**: four short steps, replacing the job ticket picture.
  - "See exactly what we check" opens the four checks, which are now closed by default.
- **Top-rated pros** is hidden when there are no pros to show.
- **The numbers row** has moved below the featured slides.
- **Kept as Walter asked:**
  - the gamble story;
  - the numbers row;
  - the "Your business here" slide.
- **Removed:** the list of all 61 kinds of work. The full list is still on the All categories page, and the footer now links to it ("All services"). The footer also links to Advertise.
- **Result:** the visitor page on a phone is about 23% shorter (5,724 px down to 4,427 px).

## What a signed-in customer sees now (their own home)
- A greeting with their first name: "Good morning, Jordan".
- **Their next booking**: date, pro and status, with Track (when the pro is on the way) or Open booking, and Message.
- **The search box and "Start something new"**: Post a job, Book a ride (only if rides run in their country), Market and Rentals.
- **"Needs you"**: up to three things waiting on them:
  - an agreement to sign;
  - a payment to make;
  - work to confirm;
  - a pro to review.
- **No sales sections.** How booking works, questions, the story, the closing band and the numbers are hidden.
- **Phone tab bar.** It now shows on their home, with Home selected. The Home tab inside the dashboard brings them back here.
- **Result:** the customer page on a phone went from 5,941 px to 2,078 px.

## Wording (Admin → Front page wording)
- **New groups:**
  - "Service tiles (top of the page)";
  - "How booking works";
  - the footer's "All services" and "Advertise".
- **Removed group:** "Job ticket", because the ticket is gone.
- **Languages:** every new word has English and Spanish.

## Help videos
- "Create your account" starts on the home page, so I recorded it again on phone and laptop.
- Every other help video still matches the app. I checked all of them.

## Files
- public/index.html
- public/app/home.js (new)
- public/app/mobile.js
- public/app/trothen.js
- src/platform-settings.js
- src/routes/marketplace.routes.js (the home settings now say which countries have rides)
- public/help/help-accounts.mp4, help-accounts.jpg, help-accounts-computer.mp4, help-accounts-computer.jpg, help-videos.json
- CHANGES_v216.md

## Tests
- 27 new browser and server checks:
  - visitor: the layout, tiles, tap sizes, the checks toggle, All categories, Market and Rides;
  - customer: their home, next booking, "Needs you", tiles, the tab bar, Spanish, signing out.
- The 69 server checks and 30 browser checks from v214 still pass.
- No page errors.
