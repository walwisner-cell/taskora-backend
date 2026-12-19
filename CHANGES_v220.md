# Trothen v220: Liberia only, sanctioned countries blocked, only paid advertising, a better System Check

## Why I made this change
Walter asked four things:
- disable or grey out sanctioned countries;
- make System Check better;
- explain why the app was advertising pros who had not paid, and stop it;
- put all of this in System Check.

He also said Trothen is live only in Liberia for now.

## 1. Live in Liberia only
- **First start after this update:** Trothen goes live in Liberia only. Every other country becomes "planned".
  - Nothing is deleted. Accounts, bookings and prices in other countries stay.
  - Each country can be switched back on in Admin → Go live or Categories & Countries.
  - Rides stay on only in countries that are still live.
- **A remembered list:** the live countries are kept as a setting ("launchCountries") that follows every change an admin makes.
- **No more forced countries:** before, every server start switched the United States, Nigeria, Ghana and Liberia back on (v86), and so did "Sync reference data". Both now protect only the countries the team chose.
- **Demo and test servers** keep their countries with `TROTHEN_KEEP_DEMO_COUNTRIES=1`.
- File: src/launch-countries.js (new).

## 2. Countries under sanctions
One shared list, src/sanctions.js, based on the US Treasury (OFAC) programmes as of December 2026. Check it against the OFAC, UN and EU lists before any new country goes live.
- **Full sanctions: Cuba, Iran, North Korea.**
  - They can never be made live, from any screen or route.
  - In Admin → Categories & Countries their switch is greyed out and marked "Sanctioned: blocked".
  - Nobody can sign up from there, or change their account to one of them.
  - One found live is switched off at startup.
- **Wide sanctions: Russia, Belarus, Syria, Venezuela, Myanmar, Sudan.**
  - Marked "Sanctions: lawyer first".
  - A super admin can make one live only by writing who gave legal advice and when. That record is kept with the country.
  - Go live's country list refuses them.
  - South Sudan is a separate country and is not on the list.

## 3. Only paid advertising
**Why unpaid pros were advertised:**
- **Featured slides:** they showed every pro on the Pro or Super Pro plan. But Pro is also a tier pros earn for free by doing good work, and plan fees are not charged yet (plan billing is off). So pros who had paid nothing were promoted as paying.
- **Pro adverts:** a pro's own advert was saved as unpaid unless they paid with tokens, while the admins were told it was "already paid".
- **Admin-approved adverts:** any advert went live as soon as an admin typed a price. Nothing recorded that the money arrived.

**Now:**
- **Featured pros:** only pros whose Pro or Super Pro plan is paid up. Plan billing must be on, this or last month's plan invoice must be paid, and no older invoice may be open. While plan fees are off, no pro is featured, and the slides show paid adverts only.
- **"Sponsored" label:** pro slides now carry it, like adverts, as advertising rules require (FTC, ICC Advertising Code).
- **Payment records:** every advert has one. "Paid" is set by tokens, Mobile Money, bank transfer, cash or card, and records the amount, currency, reference, who recorded it and when. "Trothen's own ad, no charge" is set by a super admin, with a reason.
- **No live advert without payment:**
  - An advert cannot go live until it is paid, and an unpaid advert is never shown.
  - Adverts switched on before v220 with no payment are hidden until one is recorded.
  - Trothen's own adverts count as Trothen's own and keep showing.
- **Admin → Advertising:**
  - each advert shows "Paid", "Not paid" or "Trothen's own ad";
  - a "Record payment" button asks for how it was paid, the amount and the reference (required for everything except cash);
  - Approve on an unpaid advert opens Record payment instead;
  - a super admin can remove a payment recorded by mistake, with a reason.
  - Each payment change is written to the Access Logs.
- **Pro self-service adverts:**
  - The pro is told plainly whether the advert is paid: "Paid with tokens", or "not paid yet: the Trothen team will contact you to take the payment".
  - Their advert status shows "Not paid yet" or "Paid. Waiting for a quick check."
  - Admins are told "It is NOT paid yet", instead of "already paid".
  - The pro is notified when the payment is recorded.

## 4. A better System Check
- **Before launch progress bar:** "Before launch: X of Y done", with the number of critical steps left.
- **Grouped by area:** Before launch, Money, Advertising, Sign-in and email, Rides, Calls, System. Each group shows its counts.
- **Filters:** All, Problems, To watch, Before launch not done, Working. There is also a search box.
- **"Open" buttons:** every open item has a button that goes straight to the admin page where it is fixed (Go live, Advertising, Payments, Settings, Categories & Countries…). Items fixed on the server say "Fixed on the server".
- **Working items** take one line each.
- **New checks:**
  - **Trothen is live only where it operates:** lists the live countries (Liberia), and warns if the saved list and the countries differ.
  - **No country under sanctions is marked live:** now uses the shared list, which also fixes v219 counting South Sudan as Sudan, and accepts a "wide" country with legal advice recorded.
  - **Every ad switched on is paid for:** red if an advert is on without payment (it is hidden), amber if pro adverts are waiting for payment.
  - **Only pros who paid are promoted:** says whether plan fees are charged and how many pros may be featured.
- **Alert pop-ups no longer cover the screen.**
  - On the System Check page, new alerts refresh the page instead of popping up.
  - Elsewhere, several alerts at once become one short card ("3 System Check alerts") that opens System Check.

## 5. Help video
"Advertising: requests, pictures and videos" now shows Record payment before Approve, and is recorded again.

## Files
- src/sanctions.js (new)
- src/launch-countries.js (new)
- server.js
- src/sync-reference-data.js
- src/seed.js
- src/go-live.js
- src/routes/admin.routes.js (countries, advert payments)
- src/routes/auth.routes.js (sign-up)
- src/routes/misc.routes.js (pro adverts)
- src/routes/marketplace.routes.js (featured pros)
- src/ads.js
- src/plan-billing.js
- src/system-check.js
- public/app/trothen.js
- public/app/checks.js
- public/app/instant.js
- public/index.html
- scripts/help-videos/film.js and flows-admin-2.js, and the advertising help video
- CHANGES_v220.md

## Tests
- **34 new server checks:**
  - Liberia only at first start, remembered, rides, home page, accounts kept;
  - every sanctions rule, including sign-up;
  - the advert payment rules, including older and Trothen's own adverts, removing a payment, and pro adverts;
  - featured pros with plan fees off, then on with one paid and one unpaid pro;
  - System Check progress, links and new items.
- **17 new browser checks:**
  - the greyed and marked countries, and the legal-advice question;
  - Record payment from Approve;
  - System Check groups, filters, search and Open buttons;
  - the alert pop-ups.
- **Earlier tests still pass:** v214, v216, v217, v218 and v219. The v214 advert tests now record a payment before approving, and the v219 System Check test switches Iran back on before checking, because startup now switches it off.
- **Help videos:** every one still matches the app.
