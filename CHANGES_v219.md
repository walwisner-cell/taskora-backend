# Trothen v219: compact Market cards, accessibility across the whole app, and "Before launch" in System Check

## Why I made this change
Walter asked for three things:
- smaller Market cards on the phone;
- best practice and international standards applied to every module, with the open gaps and errors fixed;
- the critical to-dos put in System Check.

To find the gaps I scanned the whole app. The scan covered 146 screens: every visitor page and every section of the customer, pro and admin dashboards, each on a phone (390 px) and a computer (1366 px). On each screen it ran the axe accessibility checker against WCAG 2.2 AA, and also looked for page errors, content wider than the screen and tap targets under 24 px.

Before the fixes, the scan found these accessibility faults (there were no page errors and no screens wider than the phone):
- the language button's spoken name did not match what it shows (73 screens);
- the password eye button had no name and could not be reached with Tab;
- a scrolling admin Reports panel could not be scrolled with the keyboard;
- tick boxes were 13 px;
- the "Early access" notice's ✕ could not be reached with the keyboard.

Checking by hand found more:
- pop-ups did not move the focus in, keep it in, or give it back when they closed;
- many menu items were plain boxes that only work with a finger or mouse (language choices, account menu, choice cards);
- there was no "Skip to main content" link;
- the help chat showed a made-up phone number, "+1 (555) 123-4567", as Trothen's real support line.

After the fixes, the same scan finds **no faults on any of the 146 screens**. The only small targets left are links inside sentences, which WCAG 2.5.8 allows.

## 1. Market cards (phone)
- **Height:** each card is about 15% shorter, from about 380 px to about 327 px on a test phone, and more on phones with larger text.
- **Store name:** a plain grey line ("NAJ Fashion House"), not a "Store:" box.
- **Cart button:** a round 40 × 40 px cart button sits next to the price, as on Jumia and Amazon, instead of a full-width "Add to cart" bar. Screen readers hear "Add to cart: [item name]". Goods with sizes or colours show an outlined button that opens the choices.
- **Seller line:** town, seller, ✓, rating and "New seller" share up to two lines.
- **Keyboard:** the item's name is now a real button. The card used to be a button containing another button, which screen readers cannot handle (WCAG 4.1.2). A tap anywhere on the card still opens the item.
- **Dark mode:** colours added.

## 2. Accessibility across the app (WCAG 2.2 AA)
New file public/app/a11y-v219.js works on every screen, alongside a11y.js (v151):
- **Skip to main content:** the first thing Tab reaches, so keyboard and screen-reader users can jump past the menu (2.4.1). It is in Spanish too.
- **Pop-ups (all of them):**
  - the focus moves into the pop-up and Tab stays inside it;
  - Escape closes it, except the Terms step, which must be answered;
  - the focus returns to the button that opened it;
  - each pop-up is named by its heading, and every ✕ is called "Close" (2.1.2, 2.4.3, 4.1.2, following the WAI-ARIA dialog pattern).
- **Anything tappable works with the keyboard:** menu items, language choices and choice cards drawn as plain boxes become buttons that Tab reaches and Enter or Space presses (2.1.1).
- **Boxes that scroll** (wide tables, long lists) can be reached and scrolled with the keyboard, and have a name.
- **Tap sizes:** tick boxes and round choices are 20 px, and every button is at least 24 × 24 px (2.5.8).
- **Language button:** says what it shows ("EN" on a phone, "English" on a computer), then "change language", and whether its menu is open (2.5.3).
- **Password eye button:** called "Show password" or "Hide password", says whether the password is showing, and can be reached with Tab.
- **"Early access" notice:** closes with a real button called "Close this notice".

## 3. No made-up phone number
Until the real support number is set, the help chat sends people to "Send us a message" (the contact form) and the support email, instead of showing +1 (555) 123-4567.

## 4. System Check: "Before launch"
System Check (Admin → System Check) now has a **Before launch** list, showing in one place everything critical that code cannot do. Each open item says the likely cause and what to do. These are to-dos, not breakdowns, so they don't send alerts.
- **From the Go-live checklist** (required steps are red, recommended steps are amber; email and backups are left out because System Check already checks them):
  - a real super admin;
  - no demo accounts;
  - sign-in secret;
  - production mode;
  - data, photos and ID documents on the permanent disk;
  - web address;
  - only the countries you serve marked live;
  - a relay server so calls work on every network;
  - Google sign-in;
  - push notifications;
  - support email;
  - Privacy Policy reviewed by a lawyer;
  - ID file encryption;
  - automated ID checks;
  - real payments.
- **New checks:**
  - **No country under sanctions is marked live.**
    - Red if Cuba, Iran or North Korea is live (full US sanctions; UN or EU measures also apply).
    - Amber for countries under wide sanctions (Russia, Belarus, Syria, Venezuela, Myanmar, Sudan).
    - Fix: keep only the countries Trothen serves, and ask a lawyer before adding any of these.
  - **The support phone number is real.** Red while it is still +1 (555) 123-4567.
  - **The company name and address match the business registration.** Amber while the footer still says "Trothen Tech Group, Atlanta, GA", the starting values. Fix: enter the registered name and address, as on the registration and TIN papers.

## 5. Help videos
"Find and buy in the Market" and "Your cart and checkout" are recorded again with the new cards. The cart video now says "Tap the cart button next to the price".

## Files
- public/app/market.js (the card)
- public/app/a11y-v219.js (new)
- public/app/trothen.js (language button, password button, support contact)
- public/index.html (password button, notice close button, a11y-v219.js, cache stamps)
- src/system-check.js ("Before launch")
- scripts/help-videos/flows.js, and the Market and cart help videos
- CHANGES_v219.md

## Tests
- **28 new checks:**
  - 18 for the app (Market cards, skip link, language button, password button, pop-ups, keyboard menus, no made-up number);
  - 10 for System Check (each new item, no alerts, items turn green once fixed).
- **The whole-app scan:** no faults on any of the 146 screens.
- **Earlier tests still pass:** v214 (69 server and 30 browser checks), v216 (27), v217 (10) and v218 (12).
