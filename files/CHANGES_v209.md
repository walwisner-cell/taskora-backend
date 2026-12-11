# Trothen v209: sign-up emails that reach the inbox

You said people signing up, in Liberia and elsewhere, find the email in spam, and asked whether anything needs changing on Render.

## Why emails go to spam

Gmail, Yahoo, Outlook and the rest decide by two things:
1. **Whether the email can be proven to come from trothenpro.com.** They check three records in your domain's DNS: SPF, DKIM and DMARC. If any is missing, a young domain's emails go to spam, or are refused. Since 2024, Gmail and Yahoo also require DMARC. **This is the most likely cause, and only you can set it, at Namecheap. Nothing needs changing on Render.**
2. **Whether the email looks genuine.** The sign-up email was a single line ("Your Trothen email verification code is 123456."), in plain text, with no greeting, no word on why it came, and no address to reply to. That is exactly what spam filters distrust. I fixed that in the code.

## What I changed

**The sign-up, sign-in and change-of-email emails now look like a genuine account email:**
- **The subject says what it is, code first:** "482913 is your Trothen sign-up code".
- **The body has:**
  - "Hello Mary,";
  - why it came;
  - the code, large;
  - how long it works;
  - "Never share this code";
  - what to do if you didn't ask.
- **A footer** with trothenpro.com and where to get help.
- **A plain-text version and a simple HTML version.** No pictures, no tracking, nothing hidden.
- **"Reply-To" your support address** (the one in Admin → Settings), so a reply reaches a person instead of bouncing off noreply@.

**New line in Admin → System check: "Emails can reach inboxes, not spam".** It looks up trothenpro.com's records the way Gmail does:
- it turns **red** if SPF, DKIM or DMARC is missing or wrong (for example two SPF records, or SPF without Private Email);
- it says **exactly which record to add, word for word**;
- it turns **green** when all three are right.

## What you need to do (at Namecheap, not Render)

1. **Find out what is missing.** Once this version is live, open Admin → System check and press Check now. The line "Emails can reach inboxes, not spam" says which records are missing.
2. **Add them.** In Namecheap: Domain List → trothenpro.com → Manage → **Advanced DNS**.
   - **Mail Settings: choose "Private Email".** This adds the MX, SPF and DKIM records for your Private Email box. If it shows "Custom MX" or "Email forwarding", that is usually the problem.
   - **Check there is only one TXT record starting with v=spf1.** It must contain `include:spf.privateemail.com`. If you also use SendGrid, add `include:sendgrid.net` to the same record.
   - **DKIM:** a TXT record with Host `default._domainkey`. Choosing "Private Email" above adds it. If it doesn't appear, copy it from your Private Email dashboard.
   - **DMARC:** add a TXT record with Host `_dmarc` and Value `v=DMARC1; p=none; rua=mailto:postmaster@trothenpro.com`.
   - **Keep the records that point the site at Render** (the A and CNAME records). Only the mail records change.
3. **Wait up to an hour**, then press Check now again. The line should be green.
4. **Test it.**
   - Admin → Go-Live → send a test email to a Gmail address. In Gmail, open it → ⋮ → **Show original**. SPF, DKIM and DMARC should all say **PASS**.
   - You can also send one to the address mail-tester.com gives you, for a score out of 10.

## Things that also help, over time

- **Ask early users to mark the email "Not spam".** Gmail and Yahoo learn from it, and a new domain builds its reputation in a few weeks of normal sending.
- **When everything has passed for a few weeks, make DMARC stricter** (`p=quarantine`). System check reminds you.
- **The code also goes by text message** once Twilio is set up on Render. That helps where email is slow or unreliable.

## Also fixed: "#undefined" in System check

Your screenshot showed "problem report on #undefined open 75 days". Some older bookings have no booking number, and the line printed "#undefined" for them. It now names them by the service and the end of their id, for example: problem report on "House cleaning" (abc123). The three problem reports it lists (open 30 to 76 days) are real: open Admin → Disputes and decide them.

## What I checked

- **The records check (7):**
  - nothing set;
  - SPF for email forwarding only;
  - two SPF records;
  - all three right;
  - the System check line, red and then green, with the exact fix.
- **The sign-up email (5):**
  - the subject;
  - the greeting, code, time, safety and help;
  - the HTML part with no pictures or scripts;
  - Reply-To support;
  - a real sign-up sending it.
- **A booking without a number named properly (1).**
- **Sign-up and sign-in from before (20)**, and v206's checks (17).
