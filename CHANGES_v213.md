# Trothen v213: ads that look professional

## Why I made these changes

The first live video ad looked unfinished. Its headline was "Advertisement", and under it Trothen showed "Reach customers browsing Trothen right now". That line is meant for advertisers, not for customers. Trothen added it whenever an ad had no line of its own, which was a fault in my code. The ad also had no button, because it had no link. To fix the words, an admin had to take the ad down, reopen it and approve it again.

## What I changed

### How every ad looks to visitors ("From businesses near you")
- I laid each ad out the way the big platforms do:
  - At the top: the business's initial in a round badge (where a logo would go), the business name, and "Sponsored" with the city.
  - Then the picture or video.
  - Then the headline, the line under it, and the button. On a computer the button sits to the right of the words. On a phone it runs the full width under them.
- The yellow "Sponsored" sticker no longer covers the picture or the video.
- The arrows and "1 of 2" are now at the top right of the section, not under the ad.
- "Why this ad?" and "Report this ad" are now behind one ⓘ button at the top right of the ad. It opens "About this ad", which explains why the person sees it and has a "Report this ad" button.
- "Advertise your business here" is now a quiet "Advertise with Trothen" link under the ad.
- The play button is larger and white, and the length and sound buttons are cleaner.
- If an ad has no words of its own, nothing empty or repeated shows. Visitors see the business, "Sponsored" and the picture or video, and nothing else.
- It reads properly in dark mode.

### The Featured slides (ads with words only)
- In place of the grey ✦ circle, a paid ad shows the business's initial in a gold badge.
- The ad shows "Sponsored" in gold, then the business name, then the headline.
- The line under the headline shows only if the advertiser wrote one.
- The button uses the words the admin chose (for example "Call now"). Before, it always said "Learn more".
- The "Your business could be here" slide still invites businesses to advertise. That is where the advertisers' line belongs.

### Words that say nothing are refused
- A headline such as "Advertisement", "Ad", "Sponsored", "Promo" or "Test" is refused, with this message: "Write what the business offers in the headline, for example "Same-day building supplies". Trothen already marks every ad "Sponsored"." This applies everywhere an ad is written: + New ad, Approve, Edit the ad, and a pro's own ad.
- An ad saved before v213 with one of those headlines shows the business name in its place. Its Details in Admin say why, in red.
- An empty line under the headline shows nothing. Trothen no longer fills it in.

### For admins: "Edit the ad"
- Every ad's Details now has an "Edit the ad" button. It opens a window where you can change:
  - the headline;
  - the line under it;
  - the link;
  - what the button says;
  - the pages a picture or video ad shows on.
- It works on a live ad. Changes show straight away, so there is no need to take the ad down and approve it again.
- At the top of the window, a preview shows the ad exactly as visitors will see it. It changes as you type.
- The preview warns you if the headline says nothing about the business. It also warns you if there is no link, and so no button.
- The Approve window has the same preview.
- Details now say "no link, so no button" when an ad has no link.
- The "Button says" and "Shows on" boxes moved from the Picture or video box into Edit the ad. The Picture or video box now just says what they are set to.
- A custom admin needs the "Put ads live or take them down" permission to change the words of a live ad. The "media" permission is now called "Add ads, edit them, and add their pictures and videos".

### Help for the team
- I added two sections to the Advertising manual: "Writing an ad that looks professional" and "Edit the ad". I also changed the parts on Approve, buttons and reports to match.
- I recorded the Advertising help video again, so it shows Edit the ad and its preview.

## Fixing the ad that is live now
After this version is live:
1. Go to Admin → Advertising and open the ad's Details.
2. Press **Edit the ad**.
3. Type a real headline, a line under it, and the link https://trothenpro.com.
4. Choose a button, for example "Learn more".
5. Press **Save changes**.

You do not need to take the ad down.

## What I did not change
- An ad still has no real logo, only the business's initial. Adding a logo upload would be a next step.
- Prices, how long ads run, and what may be advertised are unchanged. Those are business decisions.

## Files
- src/ads.js
- src/routes/admin.routes.js
- src/routes/misc.routes.js
- src/admin-permissions.js
- public/app/ad-media.js
- public/app/trothen.js
- public/index.html (new cache stamps)
- help-admin/manuals/advertising.md
- help-admin/help-admin-advertising.mp4 and .jpg
- admin-help-videos.json
- scripts/help-videos/flows-admin-2.js
- CHANGES_v213.md

## Render
Nothing to change on Render. No new settings and no new packages.

## Tests
- Server: 55 checks pass. They cover the 42 from v212 plus 13 new ones: weak headlines are refused in every place, an empty line stays empty, a live ad is edited in place, the line or link can be cleared, bad links and over-long lines are refused, a customer cannot edit an ad, an older weak headline shows the business name, a custom admin without the live permission is refused, and a pro's own ad follows the same rule.
- Browser: 24 checks pass. They cover the 17 from v212 plus 7 new ones: the new layout, an ad with no words, the Featured slides, the admin's warning, the Edit window's preview and warnings, and saving a live ad. I also checked the layout on a computer, on a phone and in dark mode.
