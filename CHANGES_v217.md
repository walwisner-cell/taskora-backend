# Trothen v217: a home page that looks finished, not generated

## Why I made this change
Walter liked the v216 layout and asked for it to look very professional, not AI-generated. I kept the layout and removed the details that make a site look like a template:
- moving or blinking parts;
- a highlighted word in the headline;
- pastel icon squares;
- decorative stripes and sparkles;
- numbers too small to reassure anyone.

## What I changed
- **Headline:** it holds still and reads "Local pros you can check before you hire."
  - Before, one word changed every 3 seconds under a thick yellow highlight.
  - Moving text that nobody can pause also falls short of WCAG 2.2.2.
  - The admin word list still works; the first word on it is the one shown.
- **Countries band:** one plain sentence, "Available in Liberia, Ghana, Nigeria, United States and 193 more countries".
  - Before, it was a pulsing green dot and blinking yellow and outlined pills, starting with Afghanistan, Albania and Algeria.
  - "193 more countries" opens the full list.
  - The label changed from "Live now in" to "Available in" (Spanish "Disponible en"). A wording set in Admin still takes priority.
- **Service tiles:** one plain navy icon each (yellow in dark mode) instead of four pastel squares. The corners are tighter.
- **How booking works:** the four steps are an open row with a rule above each, instead of four boxed cards.
- **Logo:** the header, footer and sign-in screen use the clean rounded mark. The black box around it is gone.
- **Advert slide:** "Your business could be here" shows the Trothen mark instead of a ✦ sparkle.
- **The story** ("Hiring someone local shouldn't be a gamble"): the thick yellow stripe down its side is gone.
- **The numbers row:** a count is shown only once it reassures.
  - Pros with a checked ID appear from 25, and jobs completed from 50 (STAT_MIN_PROS and STAT_MIN_JOBS in trothen.js).
  - Until then the row shows the average rating and the $0 booking fee, and fills its width with what is shown.

## Files
- public/app/trothen.js
- public/app/home.js
- public/index.html (cache stamps)
- CHANGES_v217.md

## Tests
- 10 new checks:
  - the headline holds still;
  - no highlight under the headline word;
  - the countries sentence, with nothing moving, and its "more countries" link;
  - tile icons have no coloured square;
  - small counts are left out;
  - the header logo;
  - no sparkle on the advert slide;
  - dark mode;
  - no page errors.
- The 27 checks from v216, and the 69 server and 30 browser checks from v214, still pass.
