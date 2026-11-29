# Trothen v186: every module checked as a real user would use it

## What I did

I used Trothen the way people do, in a real browser, on a laptop and on a phone. I signed in as:

- a pro (Marcus, Atlanta);
- a customer (Jordan, Atlanta);
- a pro and a customer in Liberia;
- the super admin;
- a regional admin (Amara, Atlanta only).

I opened every page in every menu, and every tab inside each page. For each one I recorded:

- any error the page showed or hid;
- any request the server refused or failed;
- broken pictures;
- text such as "undefined" or "NaN";
- anything stuck on "Loading";
- anything wider than the screen;
- buttons with no name for screen readers.

I also ran every step of all 40 help videos made from the real screens (15 for everyone, 25 for the Admin team). I added two new end-to-end checks through the real server:

- **Money:** a job is finished, the money is released, the pro asks for a payout, Trothen takes 13%, Finance sends it, and the receipt is issued. The admin totals match all the way through.
- **Accounts:** sign up with the email code, sign in, wrong passwords, forgot password, reset only once, old sessions signed out, and too many wrong tries slowed down.

## What I found and fixed

1. **v184 and v185 had only partly reached GitHub.** The commit of 27 November had the manuals, the Admin videos and some fixes. It did not have the 10 files that switch them on:
   - the "Watch how it works" buttons;
   - the manual reader and its server routes;
   - the permission for the manuals;
   - the list of Admin videos;
   - CHANGES_v184 and CHANGES_v185.

   On the live site the Admin manuals did not open yet. This package brings all of it in.
2. **The "Verify your identity" help video could no longer be re-recorded.** My own v185 work caused this. The Admin videos gave the demo customer Chioma an ID waiting for review, so the "Verify Now" prompt (rightly) stopped appearing for her. That video now uses its own demo person, with the same name, so the video stays exactly the same. The video you have is still correct.
3. **Two menu items had a blank circle instead of an icon:** "Cart" for customers and "System Check" for the super admin. They now have a basket and a stethoscope. The Admin item "Help videos" also has a play icon now.
4. **Receipts at the very first start.** A payment made in the first few seconds after the server's very first start could miss its receipt, because the start time was only fixed later. It is fixed at start now. Nothing else changes.
5. **The demo data contradicted itself.** The admin's Payments page showed Commission Revenue $0 next to $1,235 paid out to Marcus. The disputes named people who were not on those bookings ("Sofia M. ↔ Malik Owens" on Jordan's booking). The demo payouts now carry their 13% commission. The demo disputes name the right pro and customer, with the right amounts and reasons.
6. **Standard web files were missing.** Search engines, link previews and security researchers look for these, and each came back as the app's page:
   - **robots.txt:** search engines stay out of the API, uploads and ride-share links.
   - **sitemap.xml**
   - **security.txt:** how to report a security problem, to the RFC 9116 standard.
7. **Link previews.** A Trothen link shared on WhatsApp or Facebook now shows a title, a description and the logo. Before, it showed nothing.
8. **A missing picture or file now answers "not found"** (404), instead of sending the app's page back.
9. **On a laptop, the chat button could cover the last button on a page.** There is now room under it.
10. **The repository was cleaned up.** On 15 November, 2,951 files were added to GitHub by accident: Windows Explorer copies such as "src - Copy", "node_modules - Copy" and a copied ".git - Copy" folder, plus 15 old loose copies of program files at the top of the folder. None of them are used by Trothen.
    - I checked them: there were no passwords or keys in them, and only demo data.
    - The repository is public, so they should not be there.
    - They are removed from GitHub only. **Your copies on your computer are not touched.**
    - A new rule in .gitignore stops "- Copy" files from being added again.

## What I checked and found working

- Every page, for every role above, on a laptop and a phone: no page errors, no failed requests and no broken pictures.
- All 40 screen-recorded help videos still match the app step by step.
- Money: escrow, release, payout, 13% commission, payout sent, receipt, PDFs (payments, payouts, contract), and one review per job.
- Accounts: all 20 account checks pass.
- Security headers are in place: a content security policy, HSTS, a frame block, nosniff, the referrer policy and the permissions policy.
- A regional admin sees only their city. The parts reserved for the super admin are refused by the server, and the page carries on without them (by design).

## The videos

No step in any video changed. The only visible difference in the recordings is the new icon next to "System Check" and "Cart" in the side menu, so I did not record them again. If you want that icon in them too, the 25 Admin videos take about two hours to record again.

## What needs you, not code

- **Email (SMTP) is not set on the test server.** This is why the System Check note "Emails are not being sent" appears.
- **Calls (TURN) and phone notifications (VAPID keys)** are not set either. They are listed in Admin → Go-Live with what to add on Render.
- **Remove the demo accounts** with Admin → Data Cleanup before you launch for real.
- **Storage:** the help videos are about 300 MB in GitHub. Moving them to cloud storage (R2 or S3) is still the right next step.
