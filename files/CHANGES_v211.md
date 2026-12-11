# Trothen v211: System check finds errors and gaps by itself

You asked for System check to find the gaps and errors that need fixing. It already watched money, messages, payments and server errors. But it only saw server errors from the last hour, without saying what went wrong, and forgot them at every deploy. It never saw what breaks on people's own phones. Now it watches six more things.

## The new and improved lines

**1. No server errors (improved).**
- It now covers the **last 24 hours**, and is kept across deploys.
- For each problem it says **which address failed, what the error said, how many times, and when it last happened**. For example: `POST /api/rides: "Cannot read properties of null" (3×, last 20 min ago)`.

**2. No errors on people's screens (new).**
- **The app now tells Trothen when something breaks on someone's phone or computer**: a button whose code fails, or a section that shows "could not be loaded".
- The line lists **what broke, on which page, on a phone or a computer, and the file and line in the code**, so the developer can fix it straight away.
- **The same error a thousand times is one line, with a count.**
- Left out: browser add-ons, other sites' scripts and harmless browser notices.
- No names, emails or internet addresses are sent: only what broke and where.

**3. Pages answer quickly (new).** Any answer that took **over 3 seconds** in the last day, with the address, how often, and the slowest time. It shows early when Trothen needs a bigger server or a database.

**4. There is room on the disk (new).**
- It shows the free space on Render's disk, for example "4.2 GB free of 10 GB".
- It turns **orange under 20%** and **red under 10%**, before photos and data stop saving.

**5. A backup was taken in the last 2 days (new).** It turns red if the nightly copy of the data stopped.

**6. Records point to people and bookings that exist (new).** It finds:
- bookings that name a customer or pro who no longer exists;
- **unpaid payouts to a pro who no longer exists** (red: money);
- **held payments for a booking that no longer exists** (red: money);
- two accounts sharing an email.

**7. No one is trying passwords on many accounts (new).** It turns orange when 5 accounts are locked by wrong passwords in an hour, and red at 20: someone is trying passwords. The locks hold them off; this tells you it's happening.

As before:
- a red line alerts the super admins at once, and again every 6 hours while it lasts;
- **Copy report** gives the whole list as text to send to the developer.

## What it can't do

System check finds what goes wrong **while Trothen runs**: errors, slow pages, stuck money, missing settings. It can't find a feature that works as written but isn't what you wanted, or a decision that hasn't been made. For those, keep reading "Report a Problem" and telling me what you see.

## What I checked (15 new)

- **What is kept:**
  - a screen error is kept, and the same one twice is counted once;
  - add-ons and other sites' scripts are left out;
  - a server error with its message, and long numbers hidden;
  - slow answers.
- **Each new line**, turning orange or red and then green:
  - the screen errors with page, file and line;
  - server errors over 24 hours;
  - slow pages;
  - disk;
  - backup, missing and then taken;
  - records pointing to a missing person and a missing booking;
  - accounts locked.
- **A real browser on a phone:** it reports an error and an uncaught promise.
- **Everything from v205, v209 and v210.**

## This package includes v209 and v210

Run only finish_v211.bat.
