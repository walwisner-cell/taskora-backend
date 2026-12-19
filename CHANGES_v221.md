# Trothen v221: no more dead-end Delete buttons

## Why I made this change
Walter tried to delete Joseph Kollie's location-admin account (Paoli) in Admin → Locations & Admins. The app asked "Delete joseph kollie's account? This can't be undone.", and after he confirmed, it refused: "Can't delete — joseph kollie is still the assigned admin for Paoli. Assign a new admin to that city first." Nothing on the page let him do that. Walter asked me to fix this and every similar issue.

I looked for every Delete in the app that asks first and refuses afterwards, or refuses with no way forward. There were four:
- an admin who runs a city;
- a category with pros listed under it;
- a country with accounts registered in it;
- a pro's rental place with open bookings.

Market listings someone is buying were already handled: their Delete button is hidden.

While testing I also found a bug in my own v221 work: pressing "Keep it on" in the new windows turned the category off. A window with a named second button returns "alt", and my code took that as yes. It now checks for a real yes. Every other window with a named second button already did this correctly.

## What changed
Each of these deletes now checks first, before anyone confirms anything, then offers the choice that works, in one window.

- **Deleting an admin who runs a city** opens one window with two choices:
  - **Keep the city on the list with no admin for now.** Super admins look after it. The row shows "No admin" with two buttons:
    - "Assign an admin" opens the add-admin form with the city and country filled in;
    - "Take off the list" removes the city.
  - **Take the city off the Locations list.** People who live there keep their accounts and their city. It can be added again any time with "+ Add Admin".
- **An admin who runs no city:** the usual "can't be undone" confirmation.
- **A category with pros listed under it:** "N pros are listed under it, so it can't be deleted. Turn it off instead?" with **Turn it off** or **Keep it on**. If it is already off, the window says so and what to do (move those pros first).
- **A country with accounts in it:** "N accounts are registered in it. Set it to Planned instead?" with **Set to Planned** or **Keep it live**. If it is already Planned, the window says so.
- **A rental place with open bookings:** "Pause it instead?". If it is already paused, the window says so.
- **The confirm window** can now show a message with only an OK button (used for the "already off" cases).

## Server
- **`?check=1`:** the delete routes for admins, categories, countries and rental places answer what deleting would do, without deleting anything.
- **`DELETE /api/admin/sub-admins/:id?city=unassign|remove`:** deletes an admin who runs a city, and says what happens to the city. Without a choice, the answer asks for one instead of saying "assign a new admin first".
- **`DELETE /api/admin/cities/:id` (new):** takes a city with no admin off the Locations list. A city that has an admin says how to remove it.

## Files
- src/routes/admin.routes.js
- src/routes/rentals.routes.js
- public/app/trothen.js
- public/app/rentals.js
- public/index.html (cache stamps)
- CHANGES_v221.md

## Tests
- **13 new checks:**
  - check-first tells which city an admin runs;
  - a delete with no choice asks for one;
  - "take it off the list" removes both admin and city;
  - the one-window choice on the Locations page;
  - "No admin" with Assign an admin (form filled in) and Take off the list;
  - a city with an admin can't be removed directly;
  - the category and country windows offer the working choice, and Cancel changes nothing;
  - no page errors.
- **Earlier tests still pass:** v219 and v220.
- **Help videos:** every one still matches the app.
