# Trothen v225: the new look

Walter asked on 19 December 2026: "I don't want it to look like other AI-generated apps. I want mine to look very different in look and feel, but nothing should change, just the designs, and the emojis should look very professional and international standards. Can we include Delivery here too." Then he added: "glossy feel". He approved the sample, saying: "Presentation matters for the app to look appealing to the customers."

This version changes only how Trothen looks. Every button, field, page and step works the same way as before.

## What I changed

- **One typeface: Public Sans.** It is an open typeface made for public services, and it replaces Barlow everywhere.
- **A glossy finish.**
  - The header and footer are lacquered navy.
  - Buttons have an enamel finish with a light top edge, and they press in when tapped.
  - Panels, tables, dialogs and cards are white with soft, layered depth.
  - The dashboard band at the top of each page uses the same lacquered navy.
- **One colour for each service, like transit lines.** Services are blue, Rides amber, Market green, Rentals violet, Delivery red-orange and Favourites rose. Each service shows on a glossy "enamel plate".
- **Home: "What do you need?" is now one list of lanes.** Each lane has its plate, its name, a one-line description underneath and an arrow. This works the same on a phone and a computer.
- **Delivery is on the home page.** It shows "Coming soon", and tapping it explains what is on the way: parcels of any size, and shopping runs. Delivery itself is the next version (v226).
- **Plans and pricing is now one comparison table.**
  - It replaces the four separate cards.
  - It has a column for each plan, ticks or a dash for each feature, and no "Most Popular" label.
  - It keeps the same prices, ids, buttons and wording, and the wording can still be edited in Admin → Settings.
  - On a phone, the feature names stay in place while the plans scroll sideways.
- **Emojis are now line icons.**
  - Every emoji that Trothen itself writes (1,124 of them, in 150 kinds) now shows as a line icon from one consistent set (Lucide, ISC licence).
  - Star ratings show as filled amber stars.
  - A button that was only an emoji keeps a spoken name for screen readers.
- **Dark mode is supported** throughout.

## What I deliberately did not change

- What people write themselves stays exactly as typed, including any emojis. That covers messages, reviews, notes, ad and listing words, and anything typed into a field.
- Behaviour: no flow, permission, price or rule has changed.

## Files

- `public/app/look.js` (new): the styles, kept last on the page so they take priority; the icon set; and the emoji-to-icon swap.
- `public/index.html`: the Public Sans font, the plans comparison table and the new script.
- `public/app/home.js`: the Delivery "Coming soon" lane, and each lane's name and description stacked together.
- `public/app/trothen.js`: the English and Spanish wording for the comparison table.
