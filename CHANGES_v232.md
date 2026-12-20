# Trothen v232: a full check of the whole app

Walter, 19 December 2026: "please go through everything the whole app and fix all gaps let everything align and all codes be near perfect. Please check for all errors and make sure we fix all the remaining gaps".

## What I checked, and what it found

| Check | Result |
|---|---|
| Syntax of every file (server and app, 120+ files) | No errors |
| Code checker on the server | 1 warning: a hidden character inside code. Fixed |
| Code checker on the app | 3 duplicate entries in the wording lists and 5 pieces of dead code (switched off long ago, left behind). All fixed |
| Every address the app calls on the server | All exist |
| Every on-screen wording key | All have English wording |
| Duplicate ids on the page | None |
| Security of the packages Trothen uses | 1 moderate issue (in a library used by the sign-in tokens). Updated; 0 issues left |
| All 16 test suites (379 checks) | All pass |
| Accessibility, layout and page errors on 150 screens (phone and computer, every role) | 0 problems |
| Every button calls something that exists (visitor, customer, pro, admin) | All do |
| Server logs from every test run | No errors |
| Every help video against the app | All match |

## Fixed

- **Duplicate wording entries:** "Cancel", "Not now", and a Tokens sentence were each entered twice in the wording lists. One copy of each is removed; the wording itself is unchanged.
- **Dead code removed:** the old fade-in on scroll (switched off in v57), the old rotating headline word (switched off in v217), the old map-provider patch (replaced in v148), and an old ride card that could never show (replaced in v201).
- **The hidden character:** it is in the server code that reads uploaded files. It is now written as a visible code (`\uFEFF`), so editors can't break it.
- **Package update:** the `semver` library is updated (a moderate denial-of-service issue).
- **The "Skip to main content" link** sometimes appeared over the page after a tap. It now shows only for keyboard users, as intended.
- **No yellow left in focus outlines:** every keyboard focus outline in the code now uses Trothen blue. v227 already showed them blue on screen; the code now says so everywhere too.

## Still open, waiting on Walter

1. **Featured pros while plan fees aren't charged:** nobody is featured now. Do you want Pro and Super Pro featured free in the meantime?
2. **Help videos in the new look:** 40 videos still show the old look (their steps all match the app). Re-recording them takes about 4 hours.
3. **The couriers' "Explained simply" cartoon** still talks only about store orders.
