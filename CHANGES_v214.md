# Trothen v214: the right logo everywhere

## Why I made these changes

You said the logo on the advertisement was not right, and asked me to fix all the logos. I checked every place the Trothen logo appears and found four bad copies:

1. **The promo video's end card**, which is the video in the live ad. That logo had been cut out of its background, which left jagged, stair-stepped edges.
2. **The browser tab icon.** It used a damaged copy with white specks and broken edges.
3. **The PDF reports** (letterhead). They used the same damaged copy.
4. **The icons for installing Trothen on a phone or computer.** They showed the logo small, in the middle of a large black square.

On the ads themselves, every business (Trothen included) showed only its first letter in a gold-and-navy badge, where a logo should be.

## What I changed

### One clean logo, from the original
I made every new copy from the original Trothen logo, the same file the site's menu bar uses. I only trimmed the black margin around it. Nothing is redrawn, recoloured or cut out. Where rounded corners show, the page or the phone rounds them as it displays the logo; the files themselves are unchanged.

- **Browser tab icon:** the clean logo.
- **Install icons:** the logo now fills the icon (icon-192.png, icon-512.png and apple-touch-icon.png). The old padded icons are kept as icon-maskable-192.png and icon-maskable-512.png. Android uses those for its round and shaped icons, where the logo must sit inside a safe area.
- **PDF reports:** the clean logo with rounded corners in the letterhead.
- **Ads:** Trothen's own ads (business name "Trothen") now show the Trothen logo.

### Logos for every business that advertises
- In Admin → Advertising → the ad → Details → **Edit the ad**, there is a new **Logo** row with Upload, Replace and Remove.
- The logo must be a PNG, JPEG or WebP picture, at least 96 × 96 pixels, roughly square, up to 1 MB. Trothen checks that the file is really a picture, reads its size, and removes any GPS or phone details from it.
- The logo is saved as soon as it is chosen. The preview shows it straight away, and anything already typed in the window is kept.
- Visitors see it at the top of the ad, on the home page and the Market, and in the Featured slides on computers.
- With no logo, the business's first letter is still shown.
- System Check turns red if a live ad's logo file goes missing.
- Custom admins need the ads permission. It is now called "Add ads, edit them, and add their logos, pictures and videos".

### The promo video
I rebuilt the end card with the clean logo: **Trothen_Promo_30s_v3.mp4**. The rest of the video, the voice and the music are unchanged.

**You need to put it in the live ad.** After this version is live:
1. Go to Admin → Advertising and open the ad's Details.
2. Under Picture or video, press **Replace**.
3. Choose Trothen_Promo_30s_v3.mp4.

### Smaller things
- On an iPhone, once a video ad was played, Trothen's own "0:30" label stayed in the bottom-left corner on top of the phone's timer (as in your screenshot). It now hides as soon as the video plays or the phone's own controls show. At the end of the video, Trothen's play button no longer appears on top of the phone's own.
- On phones, "1 of 3" above the ads no longer breaks onto two lines.
- The help-video script that draws the animated explainers now takes its logo from icon-maskable-512.png. That is the same picture it used before, so future recordings look the same. The 132 existing explainer videos already show a clean logo and did not need recording again.
- The Advertising manual has a new section on logos.

## What I did not change
- The logo in the site's menu bar and footer was already the original, unchanged.
- Help videos and decks did not need changes.

## Files
- public/icon-192.png, public/icon-512.png, public/apple-touch-icon.png (new pictures)
- public/icon-maskable-192.png, public/icon-maskable-512.png (the old icons, renamed)
- public/img/trothen-logo.png (new)
- public/manifest.json
- public/index.html
- public/app/trothen.js
- public/app/ad-media.js
- src/assets/trothen-logo.png
- src/pdf-report-builder.js
- src/ad-media.js
- src/ads.js
- src/routes/admin.routes.js
- src/admin-permissions.js
- src/system-check.js
- scripts/help-videos/explain.js
- help-admin/manuals/advertising.md
- CHANGES_v214.md

## Render
Nothing to change. No new settings and no new packages.

## Tests
- Server: 69 checks pass (55 from v213 plus 14 new). The new ones cover:
  - a logo that is too small, too wide, not a picture, or a video is refused;
  - a customer, or a custom admin without permission, cannot add one;
  - JPEG, WebP and PNG logos are kept with their size read;
  - visitors get the logo and the file is served;
  - replacing a logo deletes the old file;
  - System Check turns red when a logo file is missing;
  - removing a logo clears it;
  - the permission rule.
- Browser: 30 checks pass (24 from v213 plus 6 new). The new ones cover:
  - Trothen's ad shows Trothen's logo;
  - every icon is served and the tab icon is set;
  - the admin is told when a logo is too small;
  - an uploaded logo appears in the preview, with typed words kept;
  - visitors see the business's logo on a phone;
  - the length label hides once a video is played.
- I also looked at the new logo on the ad, the PDF letterhead and the video's end card.
