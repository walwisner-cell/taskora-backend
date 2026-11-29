# Trothen v185: a full video and a protected manual for every part of Admin

v185 goes on top of v184.

## What you asked
"Can you really create full and well detailed videos for the administration?" Then: "Every single one of the modules. Also, if you can, place a manual there too, very detailed, that opens up but can't be downloaded." "Yes, but it should be only in the administration page." "That's only for Administration videos; all the others are OK where they are."

## What I built

### 1. A manual for every part of Admin (30 manuals)
Under the heading of every Admin page there is now a **📘 Manual** button, next to "Watch how it works". Every manual is also listed in **Admin → Help videos → Manuals**.

Each manual says, in plain words:
- what the page is for;
- who can do what (which team, super admin, custom permissions);
- every part of the screen, and every button;
- step-by-step checks before deciding;
- what each result does, and who is told;
- examples of good reasons and notes;
- common mistakes;
- a quick checklist.

Everything was checked against the code: the button names, the messages, the limits (for example 3 days to check work, 48 hours to check an ID, 2 hours for a high fraud flag), and who is allowed to do what.

The longest manuals are where money or safety is at stake:

| Manual | Words |
|---|---|
| Disputes | 2,300 |
| Verification | 1,800 |
| Payments | 1,700 |
| Tokens | 1,400 |
| Rides | 1,400 |
| Fraud & Safety | 1,200 |
| Customers & Providers | 1,200 |

The other manuals cover:
- Your first day in Admin (Overview), User Approvals, Stores & Skills, Market;
- Provider Scores, Customer Payments, Plans & Pricing;
- Advertising, Promotions, Announcements, Contact messages, Job Applications;
- Reports, Referrals, Categories & Countries, Locations & Admins (with My team), Access Logs;
- Sales & Organizations, Go-Live, Data Cleanup, Settings, System Check, Call health.

**Inside a manual:**
- the contents on the left (a list on a narrow screen), and a click goes to that chapter;
- **Find in this manual**, which counts and highlights every place a word appears;
- **Watch the video**, which plays the video on the same subject;
- it can be read with the keyboard, and Escape closes it.

### 2. Read, never taken away
No web page can stop someone photographing a screen. So I did what can be done, to best practice:
- **Only for the Admin team.** A manual is sent only to a signed-in admin. A custom admin gets only the manuals for the parts of Admin they can open. Customers, pros and visitors are refused, even if they try the address directly. The manuals are not on the public site.
- **No file.** There is no download, save or print button. The manual is drawn inside the page, and the server tells the browser not to keep a copy ("no-store").
- **Copying, saving and printing are turned off** while a manual is open: selecting text, the right-click menu, Ctrl+C, Ctrl+S, Ctrl+P, and printing (it prints nothing).
- **The reader's name, email and the time are drawn across every page.** A photo of the screen shows who took it.
- **Every opening is written in the Access Logs:** who, which manual, and when.
- **The Admin videos are protected the same way:** no download button and no picture-in-picture, the viewer's name on the video, and private links that expire after 30 minutes (as before).

### 3. A detailed video for every part of Admin (25 videos)
Each one is recorded on the real Admin screens, with the narrator, using invented demo cases, never real people. Examples of the demo cases:
- a painting dispute with photos from both sides;
- an ID to check, and one with an expired card;
- payouts, one to an account in someone else's name;
- a fraud flag;
- a token code waiting to be confirmed.

The 25 videos run from under a minute to 5½ minutes each, 48 minutes in all. The longest are where money or safety is at stake: Disputes (5½ min), Verification (4 min) and Payments (3½ min). Each video does the work for real, step by step, with the button circled. The narration is made before the recording, so there are no silent gaps, and the caption moves to the top when what it explains is low on the screen. It's in chapters (for example "Open a dispute and read everything", "Decide: release, refund or split"). The chapters are listed next to the video, and a click jumps there. The animated videos from v182 are still there; the "Explained simply / Step by step on the screen" switch changes between them.

Only the Admin videos changed. The videos for customers and pros are as they were.

## Real problems I found and fixed along the way
- **Every new admin account started with the same password, "Welcome123456!".** Anyone who knew it could try it on a new account before its owner signed in. Now the form makes a **different random password for each admin**, and the server refuses the old one. (New admins still must choose their own at first sign-in.)
- **Promotion emails went to people who had switched Promotions off** in their notification settings. That goes against their choice, and against marketing-consent rules. They are not emailed now.
- **A country-wide admin's promotion emailed nobody** (it was matched against the city only). Fixed.
- **After a dispute was split**, the dispute window said "Resolved: payment released to provider". It now says it was split, with both amounts.
- **The dispute window ran the label into the text** ("ReasonOnly two of…"). Fixed.
- **Provider Scores said "New matches paused (automatic)" for scores of 40 or below.** The real rule pauses new matches only **below 20**; from 20 to 40 a pro still gets 1 to 3 a week. The labels now say what really happens: "Few new matches (automatic)" from 20 to 40, and "paused" only below 20.
- **The ▶ and 📘 icons on the buttons are now drawn icons.** The emoji didn't show on every device.

## What is business, not code
Every manual marks the points that are **Trothen's policy**, not the app's rules, with a "Policy" box and a sensible interim rule. Please decide these (most are one line each):
- **Disputes:** how fast the team must answer and decide (interim: first contact in 1 working day, decision in 5).
- **Payouts and refunds:** how fast they must be sent (interim: 2 working days).
- **Fraud:** what is enough to suspend someone, and who decides (interim: a super admin agrees, and the reason is written down).
- **Accounts:** who may be refused an account; how long closed accounts' details are kept.
- **Sellers:** how many warnings before a seller is stopped, and for how long.
- **Verification:** whether to remove "Verified" from accounts with no reviewed ID, and by when.
- **Advertising:** prices, sizes, what may be advertised, and the ad terms (needs a lawyer).
- **Hiring:** how long job applications are kept (data protection).
- **Access Logs:** how long they are kept, and who reviews them (interim: weekly, kept 1 year).
- **Safety alerts:** who is on call, and at what hours. An SOS must never wait until the next day.
- **Admin accounts:** who approves new ones, and how often access is reviewed (interim: every 3 months).

**Storage:** the new Admin videos add about 50 MB. The help videos are now about 300 MB in GitHub. Cloud storage (R2 or S3) is now overdue.

## Tests
- **`t185` (new, 28 checks):**
  - the manuals: detailed where it matters, and every Admin page has one;
  - only admins can open them, and custom admins only their own parts;
  - "no-store", never sent as a file, not on the public site, and every opening logged;
  - in the browser: the contents, the name across the page, no selecting, copying, saving or printing, find a word, jump to a chapter, Escape;
  - the team videos have no download, and show "Read the manual";
  - a narrow screen; and a customer can't open one.
- **`t184`** still passes: every video linked from its page.
- Every earlier suite, on the file store and on Postgres.

## Files
**New:**
- `help-admin/manuals/*.md` (30 manuals; private, never on the public site)
- `src/admin-manuals.js` (reads a manual and sends it as a page)
- `public/app/admin-manuals.js` (the Manual button and the protected reader)
- `scripts/help-videos/flows-admin.js`, `flows-admin-2.js` (the 25 Admin videos, step by step)
- `help-admin/help-admin-*.mp4` and `.jpg` (the recorded Admin videos)

**Changed:**
- `src/routes/admin.routes.js`:
  - the manuals, for admins only;
  - the random starting password;
  - promotion emails respect Promotions off, and reach a whole country.
- `src/admin-permissions.js` (custom admins may ask for the manual list; the route checks each manual)
- `src/provider-score.js` (the honest score labels)
- `public/app/trothen.js`:
  - the dispute window: the split shown, and the gap fixed;
  - the score badges;
  - the random starting password in the form.
- `public/app/help-videos.js`:
  - the Admin player: chapters, the viewer's name, no download, "Read the manual";
  - drawn icons.
- `public/index.html` (the new file, and new version numbers)
- `help-admin/admin-help-videos.json` (the Admin video list)
- `scripts/help-videos/film.js` (chapters; captions that move clear of what they explain; `admin:` to record only a team video; `--voice-only` to make the narration first; frames freed and the video lists saved after every video), `demo.js` (the invented demo cases), `flows.js` (the old short Admin recordings replaced)

Nothing new to install on Render, and no database changes.
