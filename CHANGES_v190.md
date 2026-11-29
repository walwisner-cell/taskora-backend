# Trothen v190: more gaps found and closed

## What I looked at this time

The earlier rounds covered pages, forms, permissions, money and logic. This round I looked where those didn't reach:

- the **photos** people upload, and what is hidden inside them;
- **files sent to Trothen**, such as the C.V.s from job applications;
- **offer emails**, and the laws on stopping them;
- **closing and erasing an account**: is everything really removed?
- **accessibility** for people who use screen readers (WCAG 2.1 AA);
- **spreadsheets** exported from Trothen;
- **long lists**, as accounts grow.

## What I found and fixed

1. **Photos showed where people live.** A photo taken on a phone usually carries hidden information: the exact GPS position where it was taken (often the person's home), the date and time, and the phone's make and model. Anyone who saved one of these photos could read it:
   - a profile photo;
   - a portfolio, Store, Market or rental photo;
   - the photos on a job request;
   - the photos taken when a parcel is handed over;
   - a receipt photo;
   - an admin homepage or promotion image.

   Now that information is taken out of every photo **as it is uploaded**. The one detail needed to show the picture **the right way up** stays. Photos **already on the server** are cleaned once, automatically, about 30 seconds after the first start. This follows the GDPR principle of "data minimisation". Identity documents and dispute evidence are private files only the team sees, so they are kept exactly as sent.
2. **C.V.s were in the public folder.** A C.V. holds a person's address, phone number and work history. Anyone who had the link could open it, without signing in. Now:
   - C.V.s are kept in the **private** folder;
   - only HR, regional managers and super admins can open them (a regional manager only for their area), from Admin → Job Applications;
   - each opening is written in Access Logs;
   - C.V.s sent before v190 are moved to the private folder automatically at the first start.
3. **Offer emails had no way to stop them.** The US CAN-SPAM law requires every promotional email to say how to stop them. Since 2024, Gmail and Yahoo also require a **one-click "unsubscribe"** (RFC 8058), or they may treat the emails as spam. Now every offer email ends with a link that stops offers, and carries the one-click header.
   - The link is signed, so nobody can turn off someone else's emails by guessing it.
   - It stops **offers only**. Messages about bookings, payments and the account keep coming.
4. **Erasing an account left some things behind.** The super admin's "erase" removed the profile, ID files, Store, Market listings and portfolio, but not these. Now it removes them too:
   - the person's **rental places**, with their photos, exact address and map pin;
   - the **photos on their job requests** (often inside their home);
   - a driver's **licence, insurance and vehicle papers**;
   - a **C.V.** they sent with the same email.
5. **Screen readers couldn't name 258 switches and boxes on the admin pages,** including the on/off switches for categories and countries, and the fare boxes in Rides. Each one now gets a name from its column and row ("Per km, Motorbike") or from the words next to it. One button ("Remove all demo data") was slightly too faint for the contrast rule. The automatic accessibility check (axe-core, WCAG 2.1 AA) now finds **no problems** on the public home page or on any page for a pro, a customer or the super admin.
6. **The admin report spreadsheet could run formulas.** A value starting with = + - or @ (for example a service typed as "=HYPERLINK(…)") would run as a formula when opened in Excel. This is known as "CSV injection" (OWASP). The other exports were already protected; this one now is too.
7. **A busy account could make Notifications slow to open.** The list now shows the newest 500, and still says how many there are.

## What I checked again (all on a clean copy)

- **The new checks (14):** photos lose their GPS but keep their orientation; C.V.s are private; the stop link works, can't be forged, and works with one click.
- **The 40 help videos:** every step still matches the app.
- **The earlier tests:**
  - money (24), accounts (20), v184 (30), v185 (28), typing (12);
  - other people's things (37 attempts, none got through);
  - departments, double clicks (12), logic (8).
- **Bad input:** over 1,000 wrong entries never crashed the server.
- **Accessibility:** no problems left.
- **Hidden code in old data:** it runs nowhere.
- **Every page for every role,** on laptop and phone.

## What needs you, not code

- **Your postal address in offer emails.** CAN-SPAM also asks for the sender's physical postal address in every promotional email. Tell me which address to use (a company address or a P.O. box) and I'll add it to the offer emails.
- **Very large numbers of users.** Admin → Customers & Providers loads every account at once. That is fine for thousands, but with tens of thousands it will need pages. Tell me when you get close and I'll add pages.
- The items from v188 and v189 still apply: connect email (SMTP), the live payment accounts, removing the demo accounts, a lawyer's review of the legal pages, a call-out fee decision, and cloud storage for the videos.
