# Trothen v210: see how many people visit, and the DKIM check fixed

## 1. Admin → Reports → Visitors

You asked whether you can tell how many people have visited the site. Until now Trothen counted sign-ups, bookings and payments, but not visitors.

**Reports & Analytics now starts with a Visitors panel:**
- **People today**, visits in the last 7 days and in the last 30 or 90 days (buttons switch the period).
- **Pages opened**, and **sign-ups** over the same period.
- **The share of visits that ended in a sign-up.** It shows once there are at least 10 visits, so the first few days don't give a silly number.
- **People a day**, as a bar chart. Hold a bar to see that day's people, pages and sign-ups.
- **Countries**, from each browser's time zone and language (not its location): Liberia, Nigeria, Ghana, the United States and others.
- **Phone or computer.**
- **Pages opened most**: the home page, Find a pro, Pricing, and the customer and pro screens.
- **Where they came from**: Facebook, Google, WhatsApp links, or direct.

**It is counted the privacy-friendly way**, as Plausible and Fathom do:
- **No cookie, and nothing stored on the visitor's phone**, so no cookie banner is needed.
- **A visitor is told apart by a code that changes every day.** It is made from their internet address and browser, mixed with a random value that is thrown away daily. The internet address itself is never stored, and the code can't be traced back to a person or linked across days.
- **Only daily totals are kept.** The day's codes are deleted once the day is over, and the totals are kept 13 months.
- **Not counted:** browsers that ask not to be tracked (Global Privacy Control, Do Not Track), search engine robots and link previews, and your team's own visits.

A person is counted once a day. "Visits" over several days adds the days up, so someone who comes back on 3 days counts 3 times.

**Counting starts with this version.** The panel fills up from the moment it is live: the first visits appear within a minute.

**The Privacy Policy's default text now says this in one sentence**, under "Technical information". If you edited your Privacy Policy in Admin, your text is kept: add that sentence yourself if you want it there.

## 2. The DKIM check, for newer Private Email plans

Your System check said there was no DKIM record at default._domainkey.trothenpro.com. Namecheap changed the name: **Private Email plans bought on or after June 2, 2026 use `privateemail._domainkey`**; older plans use `default._domainkey`. The check now accepts both. Its advice gives Namecheap's own steps: Private Email menu → Manage → under DKIM, **Generate** (or Show DKIM), then copy the Host and the whole Value into Advanced DNS as a TXT record.

## What I checked

- **Visitors (11):**
  - 3 people and 4 pages counted;
  - a robot, a "don't track" browser and the team not counted;
  - countries and devices;
  - where people came from;
  - no internet address stored;
  - odd page names refused;
  - the same person later in the day counted once;
  - codes deleted after the day, totals deleted after 13 months;
  - the report in Admin;
  - a customer can't open it;
  - a visitor's phone gets no cookie;
  - the panel on a phone, with no page errors.
- **The email checks (14)**, including a newer Private Email plan's DKIM name.
- **Sign-up and sign-in (20).**

## This package includes v209

If you already ran finish_v209.bat, this one simply adds v210. Run only finish_v210.bat.
