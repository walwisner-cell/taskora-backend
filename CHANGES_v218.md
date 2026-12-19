# Trothen v218: a shorter home page on a phone

## Why I made this change
Walter said the home page was too long on a phone. A visitor had about five screens to scroll. Most of the length came from things stacking one under another: four tall tiles, four boxed steps, six questions, two closing panels and the footer. The computer layout does not change.

## What changed on a phone (screens up to 760 px wide)
- **Shortcuts:** "Often booked" is one row you can swipe (Plumbing, Cleaning, Electrical, Tutoring, Show all kinds of work), not two rows.
- **Tiles:** the four tiles are compact (icon and name only) and still at least 44 px tall to tap. The descriptions show on a computer.
- **How booking works:** a tight numbered list, without the extra paragraph above it.
- **Common questions:** three questions show first, and "More questions" opens the other three.
- **Closing panels:** both stay, with only the heading and the button.
- **Less space** above and below the story, questions and footer. The footer links sit in two columns.

## Accessibility (WCAG 2.2 AA)
- **Questions:** each one is now a real button. It works with the keyboard, and screen readers hear whether it is open. Before, the questions could not be reached with the keyboard.
- **"More questions"** says whether the list is open.
- **Width:** nothing runs off the right edge of the screen.

## Result
The visitor page on a phone went from about 4,200 px to about 3,400 px, roughly a fifth shorter. A signed-in customer's home is shorter too.

## Files
- public/app/home.js
- public/app/trothen.js (the questions are buttons; "More questions" wording in English and Spanish)
- public/index.html ("More questions" button, cache stamps)
- CHANGES_v218.md

## Tests
- 12 new checks: phone width, length, the swipe row, tile size, three questions then six, keyboard, the closing panels, and the computer layout unchanged.
- The checks from v214, v216 and v217 still pass.
