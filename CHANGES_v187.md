# Trothen v187: checking what people type, everywhere

## What I did

I tested the forms people fill in on Trothen with wrong input, the way careless or dishonest users do. I did it on the server, which is the real guard, because a form on a phone can be bypassed. I covered 32 forms, from sign-up, profiles and payouts to bookings, jobs, invoices, the Store, the Market, Rentals, driver applications, public forms and admin messages.

For each form I first sent a correct request. Then I changed one field at a time to a bad value, more than 1,000 attempts in all:

- an empty field;
- 5,000 characters;
- code like `<script>`;
- only emoji or only symbols;
- a name with numbers in it;
- a phone number made of letters;
- a minus amount;
- dates that don't exist (30 February, month 13);
- dates in 1900 or 2999, or in the past where that makes no sense;
- times like 25:00;
- an object where a word was expected.

**Before (first round):** 328 bad values were accepted and saved, and 3 of them crashed the server. **Now:** none crash the server. The 70 still accepted are all fine on purpose: an optional field left empty, a business name with numbers ("24/7 Plumbing"), a number typed as text ("3"), one made-up word, or a postal code in a country where codes are optional.

## What changed for people using Trothen

### While they type (every form, phone and laptop)

- A field that is wrong turns red **when you leave it**, with one sentence under it saying what to fix. For example: "Use letters only", "This date has passed", "A phone number has 8 to 15 digits".
- The **Save / Send / Book / Pay button is held back** while a filled-in field on that form is wrong. The page jumps to the first wrong field and says why. Nothing is sent until it is right.
- **Calendars only offer days that make sense.** All 32 date fields now have limits:
  - expiry dates (licence, insurance, goods, driver papers) can't be in the past;
  - "bought on", "spent on" and "paid on" can't be in the future;
  - check-out is at least a day after check-in;
  - an invoice's due date can't be before the invoice date;
  - a tool's next service can't be before the day it was bought;
  - a job or booking date runs from today up to 6 or 12 months ahead.
- Phones get the number keypad, emails the email keyboard, and money fields the decimal keypad.
- Every text box has a length limit, so nobody can paste a whole book in.

### On the server (it checks everything again, even if the page is bypassed)

- **One first check on everything sent to Trothen.** HTML tags and scripts, hidden characters (including the invisible ones that flip text direction to disguise links), and text over 20,000 characters are refused with a clear sentence. Normal writing like "5 > 3" or "I <3 it" still works.
- **Dates must be real.** JavaScript quietly turns "30 February" into "2 March", and before, 2026-02-30 and 2026-13-01 were saved. Every date is now checked against the calendar. The rules for each date:
  - Not in the past: job and booking dates (now judged by whether it is still that day *anywhere on Earth*, not with a whole extra day of slack), and expiry dates on licences, insurance, driver papers and goods. **Goods that have already expired can't be sold.**
  - Not in the future: when an expense was paid, when a tool was bought, when an invoice was paid.
  - In order: a due date or valid-until date not before the invoice date, a paid date not before it either, and a next service not before the tool was bought.
  - Admin times: an announcement's send time and a promotion's end date must be real, and from now up to a year ahead.
- **Times must be real.** "25:00", "12:60" and "noon-ish!!" were saved as booking times. Now a time is a clock time (14:30, 2:30 PM) or a part of the day (morning, afternoon, evening).
- **Names** (profiles, guarantors, contact forms): letters, spaces, hyphens and apostrophes. Business, store and account names may have numbers.
- **Phone numbers:** 8 to 15 digits, and not all the same digit. Before, a profile phone could be "abcdefghij" or blank.
- **Addresses, cities, landmarks, descriptions, reviews, dispute reasons, reasons for extra work and messages to the team** need real words. Only emoji or only symbols is refused. A reason or a dispute needs a few real words, written in any alphabet, for example Arabic.
- **Money:** at least 0.01. Before, a price of 0.001 was saved as a price of 0. No minus amounts, and no "true" or "abc" as a price. A discount can't be more than the invoice.
- **Card numbers** are checked with the Luhn check (ISO/IEC 7812), so a mistyped digit is caught. The test card 4242 4242 4242 4242 still works.
- **Bank details:**
  - an IBAN is checked with its own check digits (ISO 13616);
  - an account number is otherwise 5 to 20 digits;
  - a SWIFT/BIC is 8 or 11 characters (ISO 9362).
- **Mobile Money:** the network must be one that works in the person's country (for Liberia: Orange Money, MTN Mobile Money, or Other). Before, any word was accepted. A number made of one repeated digit is refused.
- **Driver applications:**
  - make and model in words;
  - licence number in letters and numbers;
  - every expiry a real, future date up to 20 years ahead.
- **Emails:** the ending must be at least 2 letters (".c" is not a real ending).
- **Passwords** can't be one character repeated (8 spaces, "aaaaaaaa").
- **Rentals:**
  - check-in and check-out times must be real (25:00 used to be quietly replaced);
  - a map pin off the map is refused instead of dropped;
  - "true" is no longer accepted as a number of bedrooms or a price.
- **Three server crashes fixed.** The public forms crashed on a phone number or team size sent as a number. Guarantors crashed when "how they know you" was not text.

## What I checked

- **Forms:** 1,000+ bad values against 32 forms. Each form's correct request still goes through, and none of the bad values crash the server any more.
- **The 40 help videos:** every step still matches the app. They type correct data, so the new checks never stop them.
- **Typing in a browser:** the red hint, holding back the Save button, and the date limits all work (12 of 12 checks).
- **Earlier tests, run again:**
  - money (24 of 24);
  - accounts (20 of 20);
  - v184 (30 of 30);
  - v185 (28 of 28);
  - a page-by-page check for every role, on laptop and phone.

## The videos

No video step changed. The new rules only show when something wrong is typed, and the videos never type anything wrong. So nothing needed recording again.

## What needs you, not code

- **The words of the messages.** Every message says what is wrong and how to fix it. If you want different wording, or the messages in another language, tell me.
- **Postal codes in Liberia** are accepted as typed, because most addresses there have none. If you want a strict 4-digit rule, tell me.
- **Very short gibberish** (one made-up word, like "asdfgh") can't be told apart from a real word by rules alone. Reviews and reports from users, and the admin team, remain the check for that.
