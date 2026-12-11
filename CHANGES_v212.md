# Trothen v212: ads with a picture or a short video

## What I changed

### On the home page and in the Market
- I added a new section, "From businesses near you". It shows ads that have a picture or a short video, one at a time, with arrows to move to the next one. Nothing moves by itself.
- Every ad is marked "Sponsored". Each one has a button (for example "Visit store"), "Why this ad?" and "Report this ad".
- Videos start with the sound off. On mobile data, and on any phone that does not say what connection it is on (iPhones), a video waits for the person to press play and downloads nothing until then. It says so under the ad: "To save your data, videos wait for you to press play." A video plays by itself only on Wi-Fi or a computer, only while it is on the screen, and never for someone who asked their device for less motion.
- Once someone presses play, the phone's own controls appear, for sound, captions, full screen and skipping.
- Captions show when the advertiser supplied them.
- Ads with words only stay in the Featured slides, as before. An ad is never shown in both places.
- In the Market, the section shows the ads an admin placed there.

### For admins (Admin → Advertising)
- "+ New ad": add an ad for a business that asked by phone, WhatsApp or in person. A city admin can add one for their own city; only a super admin can add one for everyone.
- In each ad's Details there is now "Picture or video":
  - Add, replace or remove one picture or one video.
  - Choose what the button says: Learn more, Visit store, Call now, Book now, Shop now or See this pro.
  - Choose where it shows: the home page, the Market, or both.
  - See how often a video was played and watched to the end.
  - See any reports from visitors, with their reason and note.
- When you choose a file, the browser checks it before uploading:
  - its type, size and length;
  - its picture size;
  - for a video, it takes a cover picture from about one second in.
  - You can also choose your own cover picture and a captions file (.vtt).
  - A bar shows the upload's progress.
- The rules:
  - **Picture:** JPEG, PNG or WebP, up to 5 MB, best at 1200 × 675. It needs a few words describing it for people who cannot see it.
  - **Video:** MP4 (H.264) or WebM, 6 to 30 seconds, up to 25 MB, at least 640 pixels wide (1280 × 720 is best).
  - **Videos that are turned away, with how to fix them:**
    - an iPhone .mov file;
    - a video in H.265 (HEVC), which many Android phones and Chrome cannot play. I tell the admin to set the iPhone to Settings, Camera, Formats, Most Compatible, or to export as MP4 H.264.
  - **The server checks every file again** before keeping it. It reads the real length and format from inside the MP4, so a wrong length sent by a browser cannot get through. It also strips location and phone details from pictures.
  - **Files that are no longer needed:** files that were turned away, replaced or removed are deleted from the disk.
- Custom admins need a new permission to do this: Advertising, "Add ads, and their pictures and videos".
- Admin → System Check has a new line, "Ad pictures and videos are in place". It turns red if a live ad's file is missing from the disk, and yellow if visitors have reported an ad.

### Help for the team
- I recorded a new Admin help video, "Advertising: requests, pictures and videos" (about 3 and a half minutes, with narration and captions). It replaces the old Advertising video in Admin → Help videos and behind "Watch how it works" on the Advertising page. It shows:
  - checking a request and replying;
  - "+ New ad" for a business that called;
  - uploading a video, with the checks and the cover picture;
  - choosing where it shows;
  - approving it;
  - what to do with reports.
- I updated the Advertising Manual to match. It has a table of the picture and video rules, how to fix iPhone videos, how videos play for visitors, and reports.

### Privacy Policy
- I added one sentence about ads:
  - ads are chosen only by city, never by what people do on other websites;
  - only totals are counted;
  - a report keeps the reason and the note, not who sent it.

## What I did not do
- Ads on the rides waiting screen: not in this version. Pictures and videos show on the home page and in the Market.
- A smaller copy of each video for phones: Render has no video converter, so the upload rules keep videos small (25 MB at most) instead, and phones on mobile data download nothing until someone presses play.

## Files
- New: `src/ad-media.js` (the checks and file handling), `public/app/ad-media.js` (the section on the page and the admin screens), `CHANGES_v212.md`.
- Help: `help-admin/help-admin-advertising.mp4` and `.jpg` (the new video), `help-admin/admin-help-videos.json` (its title, chapters and words), `help-admin/manuals/advertising.md`, `scripts/help-videos/flows-admin-2.js` (the video's steps, so it can be recorded again), `scripts/help-videos/film.js` (alerts from the recording computer, such as System Check about its own disk, no longer appear in videos).
- Changed: `src/ads.js`, `src/routes/admin.routes.js`, `src/routes/marketplace.routes.js`, `src/admin-permissions.js`, `src/system-check.js`, `src/platform-settings.js`, `public/app/trothen.js`, `public/app/market.js`, `public/index.html`.

## Render
- Nothing to change. Pictures and videos are saved in UPLOADS_DIR, under a new folder called `ads`, which is already on the persistent disk.
- Watch the disk space in System Check as video ads grow. Each video can be up to 25 MB.

## Tests I ran
- Server: 42 checks passed. They cover:
  - who can add ads and files;
  - every kind of file that is turned away;
  - a good video with its cover and captions;
  - the video being sent in parts, so phones can start playing early;
  - placements and the button's words;
  - what visitors receive, with nothing private in it;
  - counts and reports;
  - replacing and removing files, and the old files being deleted;
  - permissions;
  - System Check.
- Browser: 17 checks passed, run three times. They cover:
  - a computer playing the video by itself with the sound off;
  - a phone waiting for a tap and loading nothing;
  - pressing play;
  - the arrows;
  - "Why this ad?" and "Report this ad";
  - the Market;
  - "+ New ad";
  - uploading a video with the checks;
  - a .mov being stopped;
  - the details screen;
  - no errors on any screen.
- Earlier suites still pass: v211 (15), v210 (11), v209 (14), v205 (28), sign-in (20) and the safety test for unsafe text (17).
