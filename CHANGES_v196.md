# Trothen v196: Rides menu, clearer ride form, help videos in the new look

1. **The Rides menu could go missing.** The menu is added once the page has loaded the ride settings. If that loading failed once (for example while Render was switching to a new version), Rides stayed hidden until the page was reloaded. Now the page tries again up to 6 times, a few seconds apart.
2. **The ride form follows best practice for labels:**
   - The two main boxes (pick-up and where to) stay as in the ride apps: the dot and the square show which is which.
   - "Name of the place" and "Note for the driver" now have a **visible label above the box**. The grey text inside is only an example, because it disappears as you type. This follows WCAG 2.1 and the usability guidance on forms.
   - Those fields appear only once a place is chosen, so the empty form is just the two boxes.
   - The example text is darker, easier to read.
   - **"Use my location" is only on the pick-up.** You are going somewhere else, so it made no sense for the destination. There you search the place, or choose it on the map.
3. **Help videos recorded again in the new look (v195):**
   - all 30 public videos, phone and laptop;
   - 2 of the 25 admin videos (Verification, Approvals).

   The other 23 admin videos still work step by step, but show the old colours; I can record them when you want.

## What I checked (on a clean copy)

- The ride form: 8 checks.
- The trip screen: 21 checks.
- Every page for every role: 28 checks.
- Typing checks: 12.
- Accessibility: no problems.
- The Rides menu shows for a driver in Liberia.
