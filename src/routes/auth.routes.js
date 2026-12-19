const express = require('express');
const { nanoid } = require('nanoid');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { hashPassword, verifyPassword, signToken, requireAuth, generateResetToken, hashResetToken } = require('../auth');
const { isValidEmail, isNonEmptyString, isValidPassword, isValidPhone, isValidPostalCode, isValidName, validate, postalCodeErrorMessage } = require('../validators');
const V = require('../validators'); // v187: the shared rules for dates, text, codes and amounts

// v189: on the live site (NODE_ENV=production) a sign-up or phone code is never shown on the screen
// just because no email or SMS service is connected: that would let anyone claim an email address or
// a phone number that isn't theirs. Set TROTHEN_SHOW_CODES_ON_SCREEN=yes on Render only while you are
// still setting up and testing, and remove it before real people sign up.
function codesOnScreenAllowed() {
  return !require('../go-live').isProduction() || String(process.env.TROTHEN_SHOW_CODES_ON_SCREEN || '').toLowerCase() === 'yes';
}
const NO_EMAIL_LIVE = { code: 'EMAIL_NOT_SET_UP', error: 'Trothen can\'t send sign-up codes yet, so new accounts can\'t be created right now. Please try again later, or contact Trothen support.' };
const NO_SMS_LIVE = { code: 'SMS_NOT_SET_UP', error: 'Trothen can\'t send text messages yet, so your phone can\'t be checked right now. Please try again later.' };
const { notify } = require('../notify');
const { generateUniqueReferralCode } = require('../referral-code');
const { isValidStateForCountry, isPlausibleCityForCountry } = require('../geo-data');

const router = express.Router();
const PRO_MODES = ['services', 'goods', 'both']; // v139

// The real public address of this app, for links inside emails. APP_URL
// wins when it's set; otherwise it's taken from the incoming request
// itself. Before this, an unset APP_URL produced a bare "/?resetToken=..."
// link in the password-reset email — a link with no website in it, which
// does nothing when clicked from an inbox.
function appBaseUrl(req) { // v191: never from the request's Host (see src/site-url.js)
  return require('../site-url').siteUrl();
}

// Sent right when an account is created (regular and Google signup), next
// to the welcome email — asks for ID documents immediately instead of only
// through the 24-hour reminder. The link opens the real verification
// screen (?verify=1 is handled in initApp on the frontend).
async function sendVerificationInviteEmail(req, user) {
  try {
    const { sendEmail } = require('../delivery');
    const firstName = String(user.name || '').split(' ')[0] || 'there';
    const link = `${appBaseUrl(req)}/?verify=1`;
    const isPro = user.role === 'provider';
    const subject = isPro ? 'One last step to become a Trothen Pro' : 'Verify your identity on Trothen';
    const body = isPro
      ? `Hi ${firstName},\n\nBefore you can show up in customer searches, we need to verify your identity. It takes about two minutes: upload a clear photo of a government-issued ID and enter your full legal name.\n\nStart here: ${link}\n\nOur team reviews every submission, usually within 48 hours, and you'll get a notification the moment it's done.\n\nKind regards,\nThe Trothen Team`
      : `Hi ${firstName},\n\nVerifying your identity helps keep everyone on Trothen safe, and it only takes about two minutes: upload a clear photo of a government-issued ID and enter your full legal name.\n\nStart here: ${link}\n\nOur team reviews every submission, usually within 48 hours.\n\nKind regards,\nThe Trothen Team`;
    await sendEmail(user.email, subject, body);
  } catch (e) {
    // Never let a failed invite email break account creation itself.
    console.error('[auth] verification invite email failed:', e.message);
  }
}

// Rate limiting on every sensitive auth endpoint — this genuinely didn't
// exist anywhere in the app before. Without it, there was no limit at all
// on how many times someone could try a password against a known email
// (a real, practical brute-force path — unlike a randomly-generated,
// short-lived reset token, a person's password doesn't expire), or how
// many times a 6-digit OTP code could be guessed for signup/login
// verification or password reset. Keyed by IP, generous enough that a
// real person fumbling their password a few times never notices it.
// v151: in Liberia many phones on the same mobile network share one internet address
// (carrier NAT), so only FAILED sign-ins count, and the limit is higher. Each account
// still locks itself after a few wrong passwords (see LOCKED_MESSAGE below).
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 30, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait 15 minutes and try again.' },
});
const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 40, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait 15 minutes and try again.' },
});
// v151: a 6-digit code may be guessed at most 5 times, then a new one is needed (OWASP / NIST 800-63B).
const MAX_CODE_TRIES = 5;
const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many signup attempts from this connection. Please try again in an hour.' },
});

// Same time-of-check-to-time-of-use pattern already fixed for payouts and
// organization seats: this endpoint checks the email is still free, then
// creates the account, with real time in between. Two people who both
// started signup with the same email (one might be retrying after a typo,
// or it's a genuine coincidence) could both complete verification at
// nearly the same moment and both pass the "still free" check before
// either had actually created their account. A per-email lock closes it
// the same way.
const signupVerifyLocks = new Set();

function publicUser(u) {
  const { passwordHash, emailChange, ...rest } = u;
  if (emailChange && emailChange.email && new Date(emailChange.expiresAt) > new Date()) rest.emailPending = emailChange.email; // v194: never the code
  // v141: payout wallet and bank numbers are only ever shown as the last 4 digits
  if (rest.payoutMobile) rest.payoutMobile = require('../payout-methods').publicMobile(rest.payoutMobile);
  if (rest.payoutBank) rest.payoutBank = require('../payout-methods').publicBank(rest.payoutBank);
  return rest;
}

// ── SIGNUP: real two-stage verification gate ────────────────────────────────
// Registration is no longer "submit a form, get an account instantly."
// Every new signup now requires proving both a real phone number AND a real
// email address before the account is actually created — two separate
// codes, two separate channels, both required. Same honest test-mode
// pattern as phone verification and password reset elsewhere: since no real
// SMS/email provider is connected yet, both codes are returned directly in
// the API response instead of being sent, clearly labeled as such. Wiring
// in real providers later means sending the codes instead of returning
// them — the verification gate itself doesn't change.
const REGISTRATION_TTL_MS = 15 * 60 * 1000; // 15 minutes to complete both codes

function generateSixDigitCode() {
  return String(require('crypto').randomInt(100000, 1000000)); // v151: a secure random code, not Math.random
}

// POST /api/auth/signup/start — validates everything and issues both codes,
// but does NOT create the account yet.
router.post('/signup/start', signupLimiter, async (req, res) => {
  const { name, email, password, role, country, state, city, phone, address, zipCode, category, skills, inviteCode, referralCode } = req.body || {};
  // v139: what a pro does on Trothen: offer services, sell goods, or both.
  const proMode = PRO_MODES.includes((req.body || {}).proMode) ? req.body.proMode : 'services';
  const sellsOnly = role === 'provider' && proMode === 'goods';
  const errors = validate([
    ['name', isValidName(name), 'Enter a valid name using letters, spaces, hyphens and apostrophes only'],
    ['email', isValidEmail(email), 'Enter a valid email address'],
    ['password', isValidPassword(password), 'Choose a password of 8 to 72 characters that isn\'t a common one (like "password123")'],
    ['role', ['customer', 'provider'].includes(role), 'Role must be customer or provider. Admin accounts are created by a super admin.'],
    ['phone', isValidPhone(phone), 'Enter a valid phone number (7-15 digits)'],
    ['zipCode', isValidPostalCode(zipCode, country), postalCodeErrorMessage(country)],
    ['address', (address === undefined || address === null || String(address).trim() === '') || isNonEmptyString(address, { min: 3, max: 200 }), 'Enter a valid address, or leave it empty'], // v163: optional (much of Liberia has no street addresses; each job has its own place)
    ['country', isNonEmptyString(country, { min: 2, max: 100 }), 'Select your country'],
    ['country', !(require('../sanctions').sanctionOf(country) && require('../sanctions').sanctionOf(country).level === 'full'), 'Trothen is not available in that country.'], // v220: full sanctions
    ['state', isNonEmptyString(state, { min: 2, max: 100 }), 'Select your state/region'],
    ['city', isNonEmptyString(city, { min: 2, max: 100 }), 'Enter your city'],
    ['state', typeof country !== 'string' || typeof state !== 'string' || isValidStateForCountry(country.trim(), state.trim()), 'That state/region doesn\'t belong to the selected country. Please re-select both'],
    ['city', typeof country !== 'string' || typeof city !== 'string' || isPlausibleCityForCountry(country.trim(), city.trim()), 'That city is a known city in a different country. Please double check your country and city'],
  ]);
  if (role === 'provider' && !sellsOnly) {
    errors.push(...validate([
      // v139: was "categoryTyped" since v134, a name that doesn't exist in
      // this function, so every pro signing up by email got an error.
      ['category', isNonEmptyString(category), 'Select your primary service category'],
      ['skills', isNonEmptyString(skills, { min: 2, max: 300 }), 'List at least one skill or specialty'],
    ]));
  }
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  { // v187: the city and address in words (not emoji or symbols)
    const c = V.cleanText(city, { label: 'Your city', min: 2, max: 100 }); if (c.error) return res.status(400).json({ error: c.error });
    if (address !== undefined && address !== null && String(address).trim()) { const ad = V.cleanText(address, { label: 'Your address', min: 3, max: 200 }); if (ad.error) return res.status(400).json({ error: ad.error }); }
  }

  const existing = await db.find('users', u => u.email.toLowerCase() === email.trim().toLowerCase());
  if (existing) return res.status(409).json({ error: 'An account with that email already exists' });

  // Org invite codes attach a brand-new provider to a Custom-plan
  // organization's seats. Validated up front so a bad code fails
  // immediately, rather than after the person's already gone through the
  // phone/email verification step.
  let inviteOrgId = null;
  const trimmedInviteCode = (inviteCode || '').trim().toUpperCase();
  if (trimmedInviteCode) {
    if (role !== 'provider') return res.status(400).json({ error: 'Organization invite links are for provider accounts' });
    const invite = await db.find('organizationInvites', i => i.code === trimmedInviteCode);
    if (!invite) return res.status(400).json({ error: 'This invite link is invalid' });
    if (invite.status !== 'active') return res.status(400).json({ error: 'This invite link has been revoked' });
    if (invite.expiresAt && new Date(invite.expiresAt) < new Date()) return res.status(400).json({ error: 'This invite link has expired' });
    if (invite.maxUses != null && invite.usesCount >= invite.maxUses) return res.status(400).json({ error: 'This invite link has reached its usage limit' });
    inviteOrgId = invite.organizationId;
  }

  // A referral link/code just credits whoever shared it — it doesn't gate
  // anything, unlike an org invite. A bad or missing code never blocks
  // signup; it just means no referral gets recorded. Self-referral (code
  // belongs to the email currently signing up — can't happen yet since
  // the account doesn't exist, but a code typed in manually could in
  // theory match an already-existing account with the same email) isn't
  // really reachable here, but a code matching no one at all is checked
  // now so the person gets an honest error immediately rather than the
  // referral silently not counting after they've already verified both
  // codes.
  let referrer = null;
  const trimmedReferralCode = (referralCode || '').trim().toUpperCase();
  if (trimmedReferralCode) {
    referrer = await db.find('users', u => u.referralCode === trimmedReferralCode);
    if (!referrer) return res.status(400).json({ error: 'This referral link isn\'t valid' });
  }

  const { isEmailConfigured, sendEmail } = require('../delivery');
  const emailCode = generateSixDigitCode();

  const pending = {
    id: `preg_${nanoid(12)}`,
    // v81: the password is hashed right here. It used to sit in this waiting
    // record as typed until the code was entered (and forever if it never was).
    payload: { name: name.trim(), email: email.trim(), passwordHash: hashPassword(password), role, country: country.trim(), state: state.trim(), city: city.trim(), phone: phone.trim(), address: typeof address === 'string' ? address.trim() : '', zipCode: (zipCode || '').trim(), category: sellsOnly ? null : category, skills: sellsOnly ? '' : skills, proMode: role === 'provider' ? proMode : undefined, inviteCode: trimmedInviteCode || null, referredByUserId: referrer ? referrer.id : null },
    emailCodeHash: hashResetToken(emailCode),
    phoneVerified: false,
    emailVerified: false,
    expiresAt: new Date(Date.now() + REGISTRATION_TTL_MS).toISOString(),
    createdAt: new Date().toISOString(),
  };
  await db.insert('pendingRegistrations', pending);

  const AE = require('../account-email'); // v209: a full account email (code, why, how long, help), text and HTML, Reply-To support
  const sendR = isEmailConfigured() ? await (async () => { const m = await AE.signupCode(emailCode, name); return sendEmail(email.trim(), m.subject, m.text, { html: m.html, replyTo: m.replyTo }); })() : null;
  const emailDelivered = !!(sendR && sendR.sent);

  if (emailDelivered) {
    return res.status(201).json({
      pendingId: pending.id,
      message: `Enter the code sent to ${email.trim()} to finish creating your account.`,
      testMode: false,
      joiningOrganization: inviteOrgId ? true : false,
    });
  }

  // Email IS set up but this one send failed: say so and stop. Showing the
  // code on screen here would let anyone "verify" an email address they
  // don't own — the whole point of the code. The on-screen fallback below
  // is only for a server that has no email provider connected at all.
  if (isEmailConfigured()) {
    await db.remove('pendingRegistrations', pending.id);
    return res.status(502).json({ error: await emailFailure(sendR, email.trim()) });
  }

  // No email provider connected at all — test-mode fallback so signup
  // still works while email is being set up (never on the live site, v189).
  if (!codesOnScreenAllowed()) { await db.remove('pendingRegistrations', pending.id); return res.status(503).json(NO_EMAIL_LIVE); }
  console.log(`[TEST MODE] Registration code for ${email.trim()}: ${emailCode}`);

  res.status(201).json({
    pendingId: pending.id,
    message: `Enter the code sent to ${email.trim()} to finish creating your account.`,
    testMode: true,
    testModeNote: 'No real email provider is configured yet. The code is returned directly instead of being sent. Do not do this in production.',
    emailCode,
    joiningOrganization: inviteOrgId ? true : false,
  });
});

// POST /api/auth/signup/verify — the email code must match before the
// account is actually created. Phone verification is not required to
// complete signup — see completeSignupVerify below for why.
router.post('/signup/verify', otpLimiter, async (req, res) => {
  const { pendingId, emailCode } = req.body || {};
  if (!isNonEmptyString(pendingId) || !isNonEmptyString(emailCode)) {
    return res.status(400).json({ error: 'pendingId and emailCode are required' });
  }
  const pending = await db.find('pendingRegistrations', p => p.id === pendingId);
  if (!pending) return res.status(400).json({ error: 'This registration has expired or was not found. Please start again' });
  if (new Date(pending.expiresAt) < new Date()) {
    await db.remove('pendingRegistrations', pending.id);
    return res.status(400).json({ error: 'This registration has expired. Please start again' });
  }

  // Locking on the email (not the pendingId) is what actually closes the
  // gap: two DIFFERENT pending registrations sharing the same email are
  // exactly the scenario that matters here, and they have different
  // pendingIds by definition.
  const emailKey = pending.payload.email.toLowerCase();
  if (signupVerifyLocks.has(emailKey)) {
    return res.status(409).json({ error: 'This email is already completing signup elsewhere. Please wait a moment and try again.' });
  }
  signupVerifyLocks.add(emailKey);
  try {
    return await completeSignupVerify(req, res, pending);
  } finally {
    signupVerifyLocks.delete(emailKey);
  }
});

async function completeSignupVerify(req, res, pending) {
  const { emailCode } = req.body || {};
  // Phone verification is no longer required to complete signup — email is
  // the one channel that has to be confirmed here. A provider or customer
  // can still verify their phone later from Settings (see
  // /send-phone-otp and /verify-phone-otp below) once that's useful to
  // them, e.g. for 2FA.
  if (hashResetToken(emailCode.trim()) !== pending.emailCodeHash) {
    // v151: 5 wrong tries and this code is finished, whatever internet address the tries come from
    const wrong = (pending.wrongTries || 0) + 1;
    if (wrong >= MAX_CODE_TRIES) { await db.remove('pendingRegistrations', pending.id); return res.status(429).json({ error: 'Too many wrong codes. Please start sign-up again to get a new code.', code: 'CODE_LOCKED' }); }
    await db.update('pendingRegistrations', pending.id, { wrongTries: wrong });
    return res.status(400).json({ error: `That email code is incorrect. ${MAX_CODE_TRIES - wrong} ${MAX_CODE_TRIES - wrong === 1 ? 'try' : 'tries'} left.` });
  }

  // Re-check email uniqueness — someone else could have registered the same
  // email in the window between starting and finishing this one.
  const { payload } = pending;
  const stillFree = !(await db.find('users', u => u.email.toLowerCase() === payload.email.toLowerCase()));
  if (!stillFree) {
    await db.remove('pendingRegistrations', pending.id);
    return res.status(409).json({ error: 'An account with that email already exists' });
  }

  const trimmedName = payload.name;
  // A provider who typed a category we don't currently list isn't blocked —
  // their account is created normally and they can start using the
  // platform right away. What happens instead: their category goes into a
  // real pending-approval state (visible to them and to admins), and every
  // super admin is notified immediately so a real person reviews it — the
  // same "don't block, but don't silently pretend it's approved either"
  // principle used for unlisted job categories.
  let categoryApprovalStatus = 'approved';
  if (payload.role === 'provider' && payload.proMode !== 'goods') {
    const activeCategories = (await db.filter('categories', c => c.active)).map(c => c.name);
    const canonical = require('../search-synonyms').canonicalCategory(payload.category, activeCategories); // v134: "Land Scaping" is Landscaping
    if (canonical) payload.category = canonical;
    if (!activeCategories.includes(payload.category)) categoryApprovalStatus = 'pending';
  }

  const user = {
    id: `u_${nanoid(10)}`,
    name: trimmedName,
    email: payload.email,
    role: payload.role,
    country: payload.country,
    state: payload.state,
    city: payload.city,
    phone: payload.phone,
    address: payload.address,
    zipCode: payload.zipCode,
    phoneVerified: false, // phone is no longer verified as part of signup — see /send-phone-otp and /verify-phone-otp for how someone can verify it later, e.g. for 2FA
    initials: trimmedName.split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase(),
    verified: false,
    passwordHash: payload.passwordHash || hashPassword(payload.password), // v81: already hashed at sign-up start
    referralCode: await generateUniqueReferralCode(),
    referredByUserId: payload.referredByUserId || null,
    createdAt: new Date().toISOString(),
    ...(payload.role === 'provider' ? {
      providerRole: 'New Provider',
      category: payload.proMode === 'goods' ? null : (payload.category || 'Plumbing'),
      categoryApprovalStatus,
      proMode: PRO_MODES.includes(payload.proMode) ? payload.proMode : 'services', // v139
      skills: String(payload.skills || '').trim(),
      tags: String(payload.skills || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 6),
      rating: 0, jobs: 0, price: 50, color: '#5A5F6C', since: String(new Date().getFullYear()),
    } : {}),
  };
  await db.insert('users', user);
  await db.remove('pendingRegistrations', pending.id);

  // Item: Joseph asked for a real welcome message when someone signs up,
  // introducing what Trothen is and how it works — there was nothing at
  // all here before. Two parts: a real welcome email (works the same
  // "test mode" way every other email in this app does — see sendEmail
  // in src/delivery.js — logged to the console until a real email
  // provider is connected, not silently skipped), and a real in-app
  // notification waiting the first time they open their dashboard. Kept
  // deliberately short and role-aware rather than a wall of text.
  const firstNameForWelcome = trimmedName.split(' ')[0];
  const welcomeSubject = `Welcome to Trothen, ${firstNameForWelcome}!`;
  const welcomeBody = user.role === 'provider'
    ? `Hi ${firstNameForWelcome},\n\nWelcome to Trothen. You're now set up as a ${user.category} provider.\n\nHere's how it works: customers post jobs or search for pros like you, you get matched based on your category and location, and every job runs on an auto-generated contract with the payment held safely in escrow until the work is confirmed done. You'll need a verified profile photo and ID before you start showing up in customer searches. You can take care of both from your dashboard.\n\nGlad to have you on board.\n\nKind regards,\nThe Trothen Team`
    : `Hi ${firstNameForWelcome},\n\nWelcome to Trothen.\n\nHow it works: tell us what you need, and we match you with ID-verified professionals near you. Every booking has a written contract, and your payment is held in escrow until you confirm the work is complete.\n\nTo get started, search for a service from your dashboard.\n\nKind regards,\nThe Trothen Team`;
  const { sendEmail } = require('../delivery');
  await sendEmail(user.email, welcomeSubject, welcomeBody);
  await sendVerificationInviteEmail(req, user);
  await notify(user.id, '👋', `Welcome to Trothen, ${firstNameForWelcome}. Here's how it works: ${user.role === 'provider' ? 'You will be matched to jobs in your category, and payments are held in escrow until the work is confirmed complete.' : 'Tell us what you need and we will match you with a verified local pro. Your payment is held in escrow until you confirm the work is complete.'}`);

  if (payload.referredByUserId) {
    await db.insert('referrals', {
      id: `ref_${nanoid(10)}`,
      referrerId: payload.referredByUserId,
      referredUserId: user.id,
      referredRole: user.role,
      createdAt: new Date().toISOString(),
    });
    const firstName = trimmedName.split(' ')[0];
    const lastInitial = trimmedName.split(' ')[1] ? ` ${trimmedName.split(' ')[1][0]}.` : '';
    await notify(payload.referredByUserId, '🎉', `${firstName}${lastInitial} joined Trothen as a ${user.role} using your referral link.`, null, { section: 'referrals' });
    const { awardLoyaltyPoint } = require('../loyalty');
    await awardLoyaltyPoint(payload.referredByUserId, 'referral');
  }

  // Consume the org invite (if any) now that the account genuinely exists
  // — re-validated here rather than trusting the check from /signup/start,
  // since the code could have been revoked or hit its limit during the
  // phone/email verification window. If it's no longer valid, the account
  // still gets created normally — it just isn't attached to the org. Same
  // "don't block, but don't silently pretend it worked" principle as the
  // unlisted-category flow below.
  let joinedOrganizationName = null;
  if (payload.role === 'provider' && payload.inviteCode) {
    const invite = await db.find('organizationInvites', i => i.code === payload.inviteCode);
    const stillValid = invite
      && invite.status === 'active'
      && (!invite.expiresAt || new Date(invite.expiresAt) >= new Date())
      && (invite.maxUses == null || invite.usesCount < invite.maxUses);
    if (stillValid) {
      const org = await db.find('organizations', o => o.id === invite.organizationId && o.status === 'active');
      if (org) {
        await db.update('users', user.id, { organizationId: org.id });
        await db.update('organizationInvites', invite.id, { usesCount: invite.usesCount + 1 });
        joinedOrganizationName = org.name;
      }
    }
  }

  if (categoryApprovalStatus === 'pending') {
    const request = {
      id: `catreq_${nanoid(10)}`,
      providerId: user.id,
      requestedCategory: user.category,
      status: 'pending',
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    };
    await db.insert('categoryRequests', request);

    // Real, immediate alert to every super admin — the actual working
    // mechanism today (in-app notifications are live; there's no email
    // provider connected yet, so an email alert is logged clearly as
    // test-mode rather than silently not happening).
    const superAdmins = await db.filter('users', u => u.role === 'admin' && u.isSuperAdmin);
    for (const admin of superAdmins) {
      await notify(admin.id, '🆕', `${user.name} signed up to offer "${user.category}", which is not a listed category. Review it within 24 hours in Categories & Countries → Category Requests.`, null, { section: 'categories' });
      console.log(`[TEST MODE — no email provider connected] Would email ${admin.email}: New category request "${user.category}" from ${user.name} needs review within 24 hours.`);
    }
  }

  // Real fraud/safety check — the same phone number registering a second
  // account is a genuine, common signal worth a human review. The account
  // is never blocked over this alone; it just creates a real flag.
  const { checkDuplicateIdentity } = require('../fraud-detection');
  await checkDuplicateIdentity(user.phone, user.email, user.id);

  const token = await signToken(user, req.headers['user-agent']);
  res.status(201).json({ token, user: publicUser(user), categoryApprovalStatus, joinedOrganizationName });
}

// POST /api/auth/signup/resend — regenerate both codes for an in-progress
// registration (e.g. the 15-minute window is about to run out, or the codes
// were dismissed accidentally).
// v81: limited. Each call sends an email, and there was no limit at all, so
// one sign-up could be used to flood somebody's inbox and run up the email
// bill. Now: the shared code limiter, at least 30 seconds between sends,
// and 5 resends per sign-up.
router.post('/signup/resend', otpLimiter, async (req, res) => {
  const { pendingId } = req.body || {};
  if (!isNonEmptyString(pendingId)) return res.status(400).json({ error: 'pendingId is required' });
  const pending = await db.find('pendingRegistrations', p => p.id === pendingId);
  if (!pending) return res.status(400).json({ error: 'This registration has expired or was not found. Please start again' });
  if ((pending.resendCount || 0) >= 5) return res.status(429).json({ error: 'That\'s the most codes we can send for one sign-up. Please start again.' });
  if (pending.lastResendAt && Date.now() - new Date(pending.lastResendAt).getTime() < 30 * 1000) {
    return res.status(429).json({ error: 'Please wait 30 seconds before asking for another code.' });
  }

  const { isEmailConfigured, sendEmail } = require('../delivery');
  const emailCode = generateSixDigitCode();

  await db.update('pendingRegistrations', pending.id, {
    emailCodeHash: hashResetToken(emailCode),
    expiresAt: new Date(Date.now() + REGISTRATION_TTL_MS).toISOString(),
    resendCount: (pending.resendCount || 0) + 1,
    lastResendAt: new Date().toISOString(),
  });

  const sendR = isEmailConfigured() ? await (async () => { const m = await require('../account-email').signupCode(emailCode, pending.payload.name); return sendEmail(pending.payload.email, m.subject, m.text, { html: m.html, replyTo: m.replyTo }); })() : null; // v209
  const emailDelivered = !!(sendR && sendR.sent);

  if (emailDelivered) {
    return res.json({ testMode: false });
  }
  if (isEmailConfigured()) {
    // Same rule as /signup/start: a configured-but-failed send never falls
    // back to showing the code.
    return res.status(502).json({ error: await emailFailure(sendR, pending.payload.email) });
  }

  if (!codesOnScreenAllowed()) return res.status(503).json(NO_EMAIL_LIVE); // v189
  console.log(`[TEST MODE] Resent registration code for ${pending.payload.email}: ${emailCode}`);

  res.json({ testMode: true, emailCode });
});

// POST /api/auth/login
// Shared by POST /login and POST /google (Google Sign-In login) — the
// exact same suspension/rejection checks, the exact same "admin accounts
// require 2FA, backfilled silently the first time they reach this point"
// rule, and the exact same test-mode-aware 2FA delivery. Extracted here
// so Google Sign-In doesn't get a second, easier-to-drift-from copy of
// security-relevant logic — one real implementation, two entry points.
// v147: when an email can't be sent, say honestly whose problem it is.
// A refusal by Trothen's email service (an ended SendGrid plan, a wrong
// password) is not the person's address; tell them so, and tell the
// super admins (at most once an hour) with the exact reason.
let lastEmailAlertAt = 0;
async function emailFailure(r, address) {
  const mask = String(address || '').replace(/^(.)[^@]*@/, (m, a) => a + '•••@');
  if (r && r.badAddress) return `We couldn't send the code to ${mask}: the mail server says that address doesn't exist or can't receive mail. Check the address and try again.`;
  if (Date.now() - lastEmailAlertAt > 60 * 60 * 1000) {
    lastEmailAlertAt = Date.now();
    try {
      const supers = await db.filter('users', u => u.role === 'admin' && u.isSuperAdmin === true && u.active !== false);
      for (const a of supers) await notify(a.id, '📧', `Trothen's email isn't sending: ${(r && r.words) || 'the email service refused'}${r && r.backup ? ` Backup: ${r.backup}` : ''} Sign-in and sign-up codes can't reach people until this is fixed. See Admin → Go-Live → Email.`, null, { section: 'golive' });
    } catch (e) { /* the message to the person still goes out */ }
  }
  return `We couldn't send the code because Trothen's email service isn't working right now. This isn't a problem with your email address. The Trothen team has been told; please try again later.`;
}

async function issueSessionOrRequire2FA(user, req, res) {
  if (user.active === false) {
    if (user.closedByOwner) return res.status(403).json({ error: 'This account was closed at its owner\'s request. Contact Trothen support if you\'d like it reopened.' });
    return res.status(403).json({ error: 'This account has been suspended. Contact a super admin for access.' });
  }
  if (user.status === 'rejected') {
    return res.status(403).json({ error: 'This account application was not approved. Contact support if you believe this was a mistake.' });
  }
  if (user.role === 'admin' && !user.twoFactorEnabled) {
    await db.update('users', user.id, { twoFactorEnabled: true });
    user.twoFactorEnabled = true;
  }
  if (user.twoFactorEnabled) {
    const code = generateSixDigitCode();
    const pendingLogin = {
      id: `plogin_${nanoid(10)}`,
      userId: user.id,
      codeHash: hashResetToken(code),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      createdAt: new Date().toISOString(),
    };
    await db.insert('pendingLogins', pendingLogin);

    const { isSmsConfigured, isEmailConfigured, sendSms, sendEmail } = require('../delivery');
    let delivered = false;
    let sentVia = null;
    if (isSmsConfigured() && user.phone) {
      delivered = (await sendSms(user.phone, `Your Trothen sign-in code is ${code}. It expires in 10 minutes.`)).sent;
      if (delivered) sentVia = 'text';
    }
    let mailR = null;
    if (!delivered && isEmailConfigured()) {
      { const m = await require('../account-email').signinCode(code, user.name); mailR = await sendEmail(user.email, m.subject, m.text, { html: m.html, replyTo: m.replyTo }); } // v209
      delivered = !!mailR.sent;
      if (delivered) sentVia = 'email';
    }
    // v89: say where the code went (partly hidden), so someone signing in
    // for the first time knows which inbox or phone to look at.
    const maskEmail = (e) => String(e || '').replace(/^(.)[^@]*@/, (m, a) => a + '•••@');
    const maskPhone = (ph) => String(ph || '').replace(/.(?=.{3})/g, '•');
    if (delivered) {
      return res.json({ requires2FA: true, pendingLoginId: pendingLogin.id, testMode: false, sentVia, sentTo: sentVia === 'text' ? maskPhone(user.phone) : maskEmail(user.email) });
    }
    // A provider is connected but the send failed. Handing the code back
    // to whoever just typed the password would make two-factor protect
    // nothing, so the sign-in stops here instead.
    if (isEmailConfigured() || (isSmsConfigured() && user.phone)) {
      await db.remove('pendingLogins', pendingLogin.id);
      return res.status(502).json({ code: mailR && mailR.badAddress ? 'BAD_ADDRESS' : 'EMAIL_SERVICE_DOWN', error: mailR && mailR.badAddress ? `We couldn't send your sign-in code to ${maskEmail(user.email)}: the mail server says that address can't receive mail. Ask the super admin to check the email address on your account.` : await emailFailure(mailR, user.email) });
    }
    return res.json({
      requires2FA: true,
      pendingLoginId: pendingLogin.id,
      testMode: true,
      testModeNote: 'No real SMS or email provider is configured yet. The code is returned directly instead of being sent. Do not do this in production.',
      code,
    });
  }

  const token = await signToken(user, req.headers['user-agent']);
  return res.json({ token, user: publicUser(user) });
}

// v82: wrong-password counting per ACCOUNT, on top of the per-connection
// limit above. The old limit only counted tries from one connection, so
// someone guessing from many connections was never slowed. Now 8 wrong
// passwords for the same email inside 15 minutes pauses sign-in for that
// email for 15 minutes, whoever is trying and from wherever. It's counted
// the same way for emails that have no account, so the message doesn't
// reveal which emails exist. Kept in memory: a restart clears it.
const LOGIN_FAIL_LIMIT = 8;
const LOGIN_FAIL_WINDOW_MS = 15 * 60 * 1000;
const loginFailures = new Map(); // email -> { count, firstAt, lockedUntil }
// v83: a pause that's in force is also written to the data store (under a
// one-way hash of the email, never the email itself), so restarting the
// server doesn't quietly lift it.
const lockId = (emailKey) => 'lk_' + require('crypto').createHash('sha256').update(emailKey).digest('hex').slice(0, 32);
async function persistLock(emailKey, lockedUntil) {
  try {
    const id = lockId(emailKey);
    const existing = await db.find('loginLockouts', l => l.id === id);
    if (existing) await db.update('loginLockouts', id, { lockedUntil });
    else await db.insert('loginLockouts', { id, lockedUntil });
  } catch (e) { /* the in-memory pause still applies */ }
}
async function storedLock(emailKey) {
  try {
    const rec = await db.find('loginLockouts', l => l.id === lockId(emailKey));
    if (!rec) return null;
    if (rec.lockedUntil > Date.now()) return rec;
    await db.remove('loginLockouts', rec.id);
  } catch (e) { /* fall through */ }
  return null;
}
function loginLockState(emailKey) {
  const s = loginFailures.get(emailKey);
  if (!s) return null;
  const now = Date.now();
  if (s.lockedUntil && s.lockedUntil > now) return s;
  if (s.lockedUntil && s.lockedUntil <= now) { loginFailures.delete(emailKey); return null; }
  if (now - s.firstAt > LOGIN_FAIL_WINDOW_MS) { loginFailures.delete(emailKey); return null; }
  return s;
}
setInterval(() => { for (const k of loginFailures.keys()) loginLockState(k); }, 10 * 60 * 1000).unref();
const LOCKED_MESSAGE = 'Too many wrong passwords for this account. Sign-in is paused for 15 minutes. If you\'ve forgotten your password, use "Forgot password" or contact support.';

router.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'email and password are required' });
  const emailKey = String(email).trim().toLowerCase().slice(0, 254);
  const state = loginLockState(emailKey);
  if ((state && state.lockedUntil) || (!state && await storedLock(emailKey))) return res.status(429).json({ error: LOCKED_MESSAGE });
  const user = await db.find('users', u => u.email.toLowerCase() === emailKey);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    const s = state || { count: 0, firstAt: Date.now(), lockedUntil: null };
    s.count += 1;
    if (s.count >= LOGIN_FAIL_LIMIT) {
      s.lockedUntil = Date.now() + LOGIN_FAIL_WINDOW_MS;
      loginFailures.set(emailKey, s);
      await persistLock(emailKey, s.lockedUntil);
      if (user) {
        // Tell the real owner, in the app and by email when email is connected.
        try { await require('../notify').notify(user.id, '🔐', 'Someone entered the wrong password for your account several times, so sign-in was paused for 15 minutes. If that wasn\'t you, change your password.', null, { section: 'settings' }); } catch (e) { /* never block sign-in handling on a notice */ }
      }
      return res.status(429).json({ error: LOCKED_MESSAGE });
    }
    loginFailures.set(emailKey, s);
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  loginFailures.delete(emailKey);
  // The demo password is written in this app's source code. On the real
  // server, anyone signing in with it must set their own password before
  // they can do anything else (requireAuth enforces mustChangePassword).
  const { DEMO_PASSWORD, isProduction } = require('../go-live');
  if (isProduction() && password === DEMO_PASSWORD && !user.mustChangePassword) {
    await db.update('users', user.id, { mustChangePassword: true });
    user.mustChangePassword = true;
  }
  return issueSessionOrRequire2FA(user, req, res);
});

// POST /api/auth/logout — the real, server-side half of signing out.
// Deletes exactly one row from the sessions table — the one this specific
// token was issued with (see signToken in src/auth.js) — which makes this
// a real, immediate sign-out for THIS device, without touching any other
// device the same account is currently signed into. For "sign out of
// everywhere at once instead," see POST /auth/logout-all below.
// v173: the page says "the person is here" (they touched, typed or scrolled,
// are on a call, or are sharing their location for a ride or a job), at most
// once a minute. This keeps the session open; background updates do not.
// kept: "Keep me signed in" was ticked on this device (ignored for admins).
router.post('/activity', requireAuth, async (req, res) => {
  const mins = await require('../platform-settings').sessionIdleMinutes();
  const isAdmin = req.user.role === 'admin';
  const kept = !isAdmin && !!(req.body && req.body.kept === true);
  if (req.session) await db.update('sessions', req.session.id, { lastActiveAt: new Date().toISOString(), kept });
  res.json({ ok: true, idleMinutes: isAdmin ? mins.admin : mins.user, kept });
});

router.post('/logout', requireAuth, async (req, res) => {
  if (req.user.sessionId) await db.remove('sessions', req.user.sessionId);
  res.json({ ok: true });
});

// POST /api/auth/logout-all — the explicit "sign out of every device"
// action. Deletes every session row for this account and also bumps
// tokenVersion as a second, independent guarantee — even a token from
// before the per-device session system existed still gets caught by the
// tokenVersion check in requireAuth.
router.post('/logout-all', requireAuth, async (req, res) => {
  const mySessions = await db.filter('sessions', s => s.userId === req.user.sub);
  for (const s of mySessions) await db.remove('sessions', s.id);
  const user = await db.find('users', u => u.id === req.user.sub);
  if (user) await db.update('users', user.id, { tokenVersion: (user.tokenVersion || 0) + 1 });
  res.json({ ok: true, signedOutDevices: mySessions.length });
});

// ── Google Sign-In ──────────────────────────────────────────────────────────
// GET /api/auth/google/config — tells the frontend whether Google Sign-In
// is actually usable right now (GOOGLE_CLIENT_ID set) and what client ID
// to render the button with. The frontend never hardcodes the client ID
// itself, and simply doesn't show the Google button at all when this
// comes back unconfigured, rather than showing a button that's guaranteed
// to fail.
router.get('/google/config', (req, res) => {
  const { isGoogleSignInConfigured } = require('../google-auth');
  res.json({
    configured: isGoogleSignInConfigured(),
    clientId: isGoogleSignInConfigured() ? process.env.GOOGLE_CLIENT_ID : null,
  });
});

// POST /api/auth/google — Google Sign-In LOGIN for an account that
// already exists. Two ways an existing account can match: it was already
// linked to this exact Google identity before (googleId matches), or it
// has the same email Google just verified and simply hasn't been linked
// yet (an account originally created with email/password, now signing in
// with Google for the first time) — that case gets linked automatically
// here, since Google has already done real work to confirm that email
// address belongs to whoever is signing in right now. If neither match
// is found, this deliberately does NOT create an account — it tells the
// frontend so, and the frontend routes to POST /google/signup instead,
// the same "check first, then a separate real signup step" shape as
// email/password already uses.
router.post('/google', loginLimiter, async (req, res) => {
  const { idToken } = req.body || {};
  const { verifyGoogleIdToken } = require('../google-auth');
  const google = await verifyGoogleIdToken(idToken);
  if (!google) return res.status(401).json({ error: 'Could not verify that Google sign-in. Please try again' });
  if (!google.emailVerified) return res.status(401).json({ error: 'That Google account\'s email isn\'t verified. Please verify it with Google first' });

  let user = await db.find('users', u => u.googleId === google.googleId);
  if (!user) {
    const byEmail = await db.find('users', u => u.email.toLowerCase() === google.email.toLowerCase());
    if (byEmail) {
      await db.update('users', byEmail.id, { googleId: google.googleId });
      user = { ...byEmail, googleId: google.googleId };
    }
  }
  if (!user) {
    return res.status(404).json({ error: 'No Trothen account found for that Google account', needsSignup: true, googleName: google.name, googleEmail: google.email });
  }
  return issueSessionOrRequire2FA(user, req, res);
});

// POST /api/auth/google/signup — creates a brand-new account from a
// verified Google identity. No password (a random, never-shown hash is
// stored just to satisfy the column's NOT NULL constraint — this account
// can only ever sign in via Google unless a password is set later from
// Settings), and no email verification step (Google's email_verified
// claim, already checked above, is what email verification exists to
// establish in the first place — asking for a second proof of the same
// email would be pure friction with no real security benefit). Otherwise
// this mirrors completeSignupVerify below as closely as it reasonably
// can: same required fields, same category-approval-pending handling,
// same org invite / referral handling — a Google signup is a full,
// first-class account, not a lesser one.
router.post('/google/signup', signupLimiter, async (req, res) => {
  const { idToken, role, country, state, city, phone, address, zipCode, category: categoryTyped, skills, inviteCode, referralCode } = req.body || {};
  const proMode = PRO_MODES.includes((req.body || {}).proMode) ? req.body.proMode : 'services'; // v139
  const sellsOnly = role === 'provider' && proMode === 'goods';
  const { verifyGoogleIdToken } = require('../google-auth');
  const google = await verifyGoogleIdToken(idToken);
  if (!google) return res.status(401).json({ error: 'Could not verify that Google sign-in. Please try again' });
  if (!google.emailVerified) return res.status(401).json({ error: 'That Google account\'s email isn\'t verified. Please verify it with Google first' });

  const errors = validate([
    ['role', ['customer', 'provider'].includes(role), 'Role must be customer or provider. Admin accounts are created by a super admin.'],
    ['phone', isValidPhone(phone), 'Enter a valid phone number (7-15 digits)'],
    ['zipCode', isValidPostalCode(zipCode, country), postalCodeErrorMessage(country)],
    ['address', (address === undefined || address === null || String(address).trim() === '') || isNonEmptyString(address, { min: 3, max: 200 }), 'Enter a valid address, or leave it empty'], // v163: optional (much of Liberia has no street addresses; each job has its own place)
    ['country', isNonEmptyString(country, { min: 2, max: 100 }), 'Select your country'],
    ['country', !(require('../sanctions').sanctionOf(country) && require('../sanctions').sanctionOf(country).level === 'full'), 'Trothen is not available in that country.'], // v220: full sanctions
    ['state', isNonEmptyString(state, { min: 2, max: 100 }), 'Select your state/region'],
    ['city', isNonEmptyString(city, { min: 2, max: 100 }), 'Enter your city'],
    ['state', typeof country !== 'string' || typeof state !== 'string' || isValidStateForCountry(country.trim(), state.trim()), 'That state/region doesn\'t belong to the selected country. Please re-select both'],
    ['city', typeof country !== 'string' || typeof city !== 'string' || isPlausibleCityForCountry(country.trim(), city.trim()), 'That city is a known city in a different country. Please double check your country and city'],
  ]);
  if (role === 'provider' && !sellsOnly) {
    errors.push(...validate([
      ['category', isNonEmptyString(categoryTyped), 'Select your primary service category'],
      ['skills', isNonEmptyString(skills, { min: 2, max: 300 }), 'List at least one skill or specialty'],
    ]));
  }
  if (errors.length) return res.status(400).json({ error: errors[0], errors });

  const existingByEmail = await db.find('users', u => u.email.toLowerCase() === google.email.toLowerCase());
  if (existingByEmail) return res.status(409).json({ error: 'An account with that email already exists. Try signing in with Google instead' });
  const existingByGoogleId = await db.find('users', u => u.googleId === google.googleId);
  if (existingByGoogleId) return res.status(409).json({ error: 'That Google account is already linked to a Trothen account. Try signing in instead' });

  let inviteOrgId = null;
  const trimmedInviteCode = (inviteCode || '').trim().toUpperCase();
  if (trimmedInviteCode) {
    if (role !== 'provider') return res.status(400).json({ error: 'Organization invite links are for provider accounts' });
    const invite = await db.find('organizationInvites', i => i.code === trimmedInviteCode);
    if (!invite) return res.status(400).json({ error: 'This invite link is invalid' });
    if (invite.status !== 'active') return res.status(400).json({ error: 'This invite link has been revoked' });
    if (invite.expiresAt && new Date(invite.expiresAt) < new Date()) return res.status(400).json({ error: 'This invite link has expired' });
    if (invite.maxUses != null && invite.usesCount >= invite.maxUses) return res.status(400).json({ error: 'This invite link has reached its usage limit' });
    inviteOrgId = invite.organizationId;
  }

  let referrer = null;
  const trimmedReferralCode = (referralCode || '').trim().toUpperCase();
  if (trimmedReferralCode) {
    referrer = await db.find('users', u => u.referralCode === trimmedReferralCode);
    if (!referrer) return res.status(400).json({ error: 'This referral link isn\'t valid' });
  }

  let categoryApprovalStatus = 'approved';
  let category = sellsOnly ? null : categoryTyped;
  if (role === 'provider' && !sellsOnly) {
    const activeCategories = (await db.filter('categories', c => c.active)).map(c => c.name);
    const canonical = require('../search-synonyms').canonicalCategory(category, activeCategories); // v134: "Land Scaping" is Landscaping
    if (canonical) category = canonical;
    if (!activeCategories.includes(category)) categoryApprovalStatus = 'pending';
  }

  const trimmedName = google.name.trim();
  const user = {
    id: `u_${nanoid(10)}`,
    name: trimmedName,
    email: google.email,
    googleId: google.googleId,
    role,
    country: country.trim(),
    state: state.trim(),
    city: city.trim(),
    phone: phone.trim(),
    address: typeof address === 'string' ? address.trim() : '',
    zipCode: (zipCode || '').trim(),
    phoneVerified: false,
    initials: trimmedName.split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase(),
    verified: false,
    // Never used to sign in (there's no /login path that would accept it
    // without a real password being set later from Settings) — exists
    // purely because password_hash is NOT NULL in the schema. A real,
    // unguessable random value, not a placeholder string, so it's not a
    // usable credential even in theory.
    passwordHash: hashPassword(nanoid(32)),
    referralCode: await generateUniqueReferralCode(),
    referredByUserId: referrer ? referrer.id : null,
    createdAt: new Date().toISOString(),
    ...(role === 'provider' ? {
      providerRole: 'New Provider',
      category: sellsOnly ? null : (category || 'Plumbing'),
      categoryApprovalStatus,
      proMode, // v139
      skills: String(skills || '').trim(),
      tags: String(skills || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 6),
      rating: 0, jobs: 0, price: 50, color: '#5A5F6C', since: String(new Date().getFullYear()),
    } : {}),
  };
  await db.insert('users', user);

  // Same real welcome email + in-app notification as the standard signup
  // path (see completeSignupVerify above) — a Google sign-up deserves the
  // same introduction, not a silently different (worse) experience.
  {
    const firstNameForWelcome = trimmedName.split(' ')[0];
    const welcomeSubject = `Welcome to Trothen, ${firstNameForWelcome}!`;
    const welcomeBody = user.role === 'provider'
      ? `Hi ${firstNameForWelcome},\n\nWelcome to Trothen. You're now set up as a ${user.category} provider.\n\nHere's how it works: customers post jobs or search for pros like you, you get matched based on your category and location, and every job runs on an auto-generated contract with the payment held safely in escrow until the work is confirmed done. You'll need a verified profile photo and ID before you start showing up in customer searches. You can take care of both from your dashboard.\n\nGlad to have you on board.\n\nKind regards,\nThe Trothen Team`
      : `Hi ${firstNameForWelcome},\n\nWelcome to Trothen.\n\nHow it works: tell us what you need, and we match you with ID-verified professionals near you. Every booking has a written contract, and your payment is held in escrow until you confirm the work is complete.\n\nTo get started, search for a service from your dashboard.\n\nKind regards,\nThe Trothen Team`;
    const { sendEmail } = require('../delivery');
    await sendEmail(user.email, welcomeSubject, welcomeBody);
    await sendVerificationInviteEmail(req, user);
    await notify(user.id, '👋', `Welcome to Trothen, ${firstNameForWelcome}. Here's how it works: ${user.role === 'provider' ? 'You will be matched to jobs in your category, and payments are held in escrow until the work is confirmed complete.' : 'Tell us what you need and we will match you with a verified local pro. Your payment is held in escrow until you confirm the work is complete.'}`);
  }

  if (referrer) {
    await db.insert('referrals', {
      id: `ref_${nanoid(10)}`,
      referrerId: referrer.id,
      referredUserId: user.id,
      referredRole: user.role,
      createdAt: new Date().toISOString(),
    });
    const firstName = trimmedName.split(' ')[0];
    const lastInitial = trimmedName.split(' ')[1] ? ` ${trimmedName.split(' ')[1][0]}.` : '';
    await notify(referrer.id, '🎉', `${firstName}${lastInitial} joined Trothen as a ${user.role} using your referral link.`, null, { section: 'referrals' });
    const { awardLoyaltyPoint } = require('../loyalty');
    await awardLoyaltyPoint(referrer.id, 'referral');
  }

  let joinedOrganizationName = null;
  if (role === 'provider' && trimmedInviteCode) {
    const invite = await db.find('organizationInvites', i => i.code === trimmedInviteCode);
    const stillValid = invite
      && invite.status === 'active'
      && (!invite.expiresAt || new Date(invite.expiresAt) >= new Date())
      && (invite.maxUses == null || invite.usesCount < invite.maxUses);
    if (stillValid) {
      const org = await db.find('organizations', o => o.id === invite.organizationId && o.status === 'active');
      if (org) {
        await db.update('users', user.id, { organizationId: org.id });
        await db.update('organizationInvites', invite.id, { usesCount: invite.usesCount + 1 });
        joinedOrganizationName = org.name;
      }
    }
  }

  const token = await signToken(user, req.headers['user-agent']);
  res.status(201).json({ token, user: publicUser(user), categoryApprovalStatus: role === 'provider' ? categoryApprovalStatus : undefined, joinedOrganizationName });
});

// POST /api/auth/login/verify-2fa — the second factor. Completes the
// session only if the code matches and hasn't expired; the pending login
// record is single-use either way, so a code can't be replayed.
router.post('/login/verify-2fa', otpLimiter, async (req, res) => {
  const { pendingLoginId, code } = req.body || {};
  if (!pendingLoginId || !code) return res.status(400).json({ error: 'pendingLoginId and code are required' });
  const pending = await db.find('pendingLogins', p => p.id === pendingLoginId);
  if (!pending) return res.status(400).json({ error: 'This login attempt has expired. Please sign in again.' });
  if (new Date(pending.expiresAt) < new Date()) {
    await db.remove('pendingLogins', pending.id);
    return res.status(400).json({ error: 'This code has expired. Please sign in again.' });
  }
  if (hashResetToken(code.trim()) !== pending.codeHash) {
    const wrong = (pending.wrongTries || 0) + 1; // v151: 5 wrong tries ends this sign-in
    if (wrong >= MAX_CODE_TRIES) { await db.remove('pendingLogins', pending.id); return res.status(429).json({ error: 'Too many wrong codes. Please sign in again to get a new code.', code: 'CODE_LOCKED' }); }
    await db.update('pendingLogins', pending.id, { wrongTries: wrong });
    return res.status(400).json({ error: `Incorrect code. ${MAX_CODE_TRIES - wrong} ${MAX_CODE_TRIES - wrong === 1 ? 'try' : 'tries'} left.` });
  }
  await db.remove('pendingLogins', pending.id);
  const user = await db.find('users', u => u.id === pending.userId);
  if (!user) return res.status(404).json({ error: 'Account not found' });
  const token = await signToken(user, req.headers['user-agent']);
  res.json({ token, user: publicUser(user) });
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res) => {
  const user = await db.find('users', u => u.id === req.user.sub);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const result = publicUser(user);
  // Item 9: lets a provider actually see where they stand against their
  // own weekly job-access cap, rather than just quietly seeing fewer
  // matches with no visible explanation. Computed live rather than
  // stored, so it's never stale — cheap enough for one provider's own
  // profile load (unlike, say, an admin list of hundreds of providers).
  if (user.role === 'provider') {
    const { weeklyJobAccessCapForScore } = require('../provider-score');
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const usedThisWeek = (await db.filter('matches', m => m.providerId === user.id && m.createdAt >= sevenDaysAgo)).length;
    result.weeklyJobAccess = { used: usedThisWeek, cap: weeklyJobAccessCapForScore(user.trustScore, user.trustScoreProvisional === true), isNew: user.trustScoreProvisional === true };
    // Item: the "Additional Trust Checks" panel used to hardcode
    // Automated Fraud Screening as always "completed" for every
    // provider, regardless of whether they actually had a real, open
    // flag against them — a false trust signal shown to the provider
    // and, indirectly, to anyone deciding whether to trust them. Live
    // check here (real fraudFlags records, see src/fraud-detection.js),
    // never stale, same reasoning as weeklyJobAccess just above it.
    const openFlags = await db.filter('fraudFlags', f => f.userId === user.id && f.status === 'open');
    result.hasOpenFraudFlags = openFlags.length > 0;
  }
  res.json({ user: result });
});

// PATCH /api/auth/me — update own profile / settings
// Current version string for the Community/Customer Standards agreement.
// Bump this any time the actual terms change — any user whose stored
// terms_version doesn't match this gets shown the agreement gate again on
// their next visit, rather than being grandfathered into terms they never
// actually saw. Keep this in sync with CURRENT_TERMS_VERSION on the
// frontend (public/index.html) — both must agree for the gate to work.
const { CURRENT_TERMS_VERSION } = require('../terms'); // v81: one shared definition, see src/terms.js

// POST /api/auth/accept-terms — records genuine, deliberate consent: a
// real timestamp and the exact version being agreed to, not an implied
// "they must have agreed since they're using the app" assumption. This is
// what actually lets the business prove consent happened, the same way a
// real company needs to be able to.
router.post('/accept-terms', requireAuth, async (req, res) => {
  const { version, viewedFullTerms, acknowledgedAll } = req.body || {};
  if (version !== CURRENT_TERMS_VERSION) {
    return res.status(400).json({ error: 'This isn\'t the current version of the agreement. Please refresh and try again.' });
  }
  // v76: agreement is a tick box per promise plus one for the full Terms
  // of Service, which are linked right beside that box. The server refuses
  // to record acceptance unless the request says every box was ticked.
  // Opening the full terms is no longer forced; whether they did is still
  // recorded, honestly, alongside the time and version.
  if (acknowledgedAll !== true) {
    return res.status(400).json({ error: 'Please check every box before you continue.' });
  }
  await db.update('users', req.user.sub, { termsAcceptedAt: new Date().toISOString(), termsVersion: version, termsViewedFull: viewedFullTerms === true });
  res.json({ ok: true, termsVersion: version });
});

// ── v83: a person's own data, and leaving (see src/account-privacy.js) ──
const privacyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 6, standardHeaders: true, legacyHeaders: false,
  message: { error: 'You\'ve done that several times in the last hour. Please try again later.' },
});

// GET /api/auth/me/export — everything Trothen holds about me, as one file.
router.get('/me/export', requireAuth, privacyLimiter, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  if (!me || me.role === 'admin') return res.status(400).json({ error: 'Data downloads are for customer and pro accounts' });
  const data = await require('../account-privacy').buildExport(me.id);
  res.set('Cache-Control', 'no-store, private');
  res.set('Content-Disposition', `attachment; filename="trothen-my-data-${new Date().toISOString().slice(0, 10)}.json"`);
  res.type('application/json').send(JSON.stringify(data, null, 2));
});

// POST /api/auth/me/export.zip { password | confirm } — v138: "Download a
// copy of my data": one ZIP with a readable page (Start here.html), the
// summary PDF, spreadsheets, the complete data.json and their own photos and
// voice messages. It holds everything about the person, so they confirm
// with their password first (Google-only accounts type DOWNLOAD), and they
// get a notice afterwards so a download they didn't make doesn't go unseen.
router.post('/me/export.zip', requireAuth, privacyLimiter, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  if (!me || me.role === 'admin') return res.status(400).json({ error: 'Data downloads are for customer and pro accounts' });
  const { password, confirm } = req.body || {};
  const passwordOk = !!password && verifyPassword(String(password), me.passwordHash);
  const googleOk = !!me.googleId && String(confirm || '').trim().toUpperCase() === 'DOWNLOAD';
  if (!passwordOk && !googleOk) return res.status(401).json({ code: 'CONFIRM', error: me.googleId ? 'Enter your password, or type DOWNLOAD to confirm' : 'That password isn\'t right' });
  try {
    await require('../account-privacy').buildExportZip(res, me.id);
  } catch (e) {
    console.error('[export.zip]', e.message);
    if (!res.headersSent) return res.status(500).json({ error: 'Could not prepare your data. Please try again.' });
    return res.end();
  }
  try {
    const { notify } = require('../notify');
    await notify(me.id, '🔒', `A copy of your Trothen data was downloaded on ${new Date().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })} (UTC). If this wasn't you, change your password now.`, 'settings', { section: 'settings' });
  } catch (e) { /* the download already went */ }
});

// GET /api/auth/me/export.pdf — the same data as /me/export, but as a real,
// readable PDF document instead of a raw .json file. Reported by Joseph as
// "this document is not downloading in PDF" — the button always produced a
// .json file, which isn't a document a phone can actually open and read.
router.get('/me/export.pdf', requireAuth, privacyLimiter, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  if (!me || me.role === 'admin') return res.status(400).json({ error: 'Data downloads are for customer and pro accounts' });
  const ok = await require('../account-privacy').buildExportPdf(res, me.id);
  if (!ok) res.status(404).json({ error: 'Account not found' });
});

// GET /api/auth/me/close-account/check — can I close right now, and if not, why.
router.get('/me/close-account/check', requireAuth, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  if (!me || me.role === 'admin') return res.status(400).json({ error: 'Staff accounts are closed by a super admin' });
  res.json({ blockers: await require('../account-privacy').closureBlockers(me) });
});

// POST /api/auth/me/close-account { password, reason? } — closes my own
// account. Needs my password again. Refused while a booking, held payment,
// dispute, posted job or unpaid earnings is still open.
router.post('/me/close-account', requireAuth, privacyLimiter, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  if (!me || me.role === 'admin') return res.status(400).json({ error: 'Staff accounts are closed by a super admin' });
  const { password, reason, confirm } = req.body || {};
  // People who only ever sign in with Google have no password to type, so
  // they confirm by typing CLOSE instead.
  const passwordOk = !!password && verifyPassword(String(password), me.passwordHash);
  const googleOk = !!me.googleId && String(confirm || '').trim().toUpperCase() === 'CLOSE';
  if (!passwordOk && !googleOk) return res.status(401).json({ error: me.googleId ? 'Enter your password, or type CLOSE to confirm' : 'That password isn\'t right' });
  const privacy = require('../account-privacy');
  const blockers = await privacy.closureBlockers(me);
  if (blockers.length) return res.status(409).json({ error: blockers[0], blockers });
  await privacy.closeAccount(me, reason);
  res.json({ ok: true });
});

// v141: the ways this person can be paid in their country, and what they
// saved (the last 4 digits only). PayPal isn't offered in Africa.
router.get('/payout-options', requireAuth, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  if (!me) return res.status(404).json({ error: 'Account not found' });
  const pm = require('../payout-methods');
  res.json({
    country: pm.canonCountry(me.country) || null, africa: pm.isAfrica(me.country), // v150: however the country was typed
    methods: pm.methodsFor(me.country), intlMethods: pm.intlMethodsFor(me.country), networks: pm.networksFor(me.country), prefixes: require('../mobile-money').prefixesFor(me.country), // v150
    method: pm.normalMethod(me.payoutMethod) || null, intlMethod: me.payoutMethodIntl || null,
    mobile: pm.publicMobile(me.payoutMobile), bank: pm.publicBank(me.payoutBank), paypalEmail: me.payoutPaypalEmail || null,
    destination: me.payoutMethod ? pm.destinationText(me, me.payoutMethod) : null,
    waitUntil: me.payoutMethodChangedAt && Date.now() - Date.parse(me.payoutMethodChangedAt) < 24 * 3600 * 1000 ? new Date(Date.parse(me.payoutMethodChangedAt) + 24 * 3600 * 1000).toISOString() : null,
  });
});

router.patch('/me', requireAuth, async (req, res) => {
  const allowed = ['pricing', 'proMode', 'name', 'email', 'phone', 'country', 'state', 'city', 'address', 'zipCode', 'payPreference', 'payoutMethod', 'payoutMobile', 'payoutBank', 'payoutPaypalEmail', 'payoutMethodIntl', 'payoutPaypalEmailIntl', 'notifPrefs', 'availability', 'pricingModel', 'price', 'twoFactorEnabled', 'businessName', 'businessRegistrationNumber', 'category', 'acceptingBookings', 'licenseExpiryDate', 'insuranceExpiryDate', 'latitude', 'longitude', 'serviceRadiusMiles'];
  const patch = {};
  for (const k of allowed) if (k in (req.body || {})) patch[k] = req.body[k];
  if ('acceptingBookings' in patch && typeof patch.acceptingBookings !== 'boolean') {
    return res.status(400).json({ error: 'acceptingBookings must be true or false' });
  }
  // Item 15 / Country → Region validation, applied here too, not just at
  // signup — someone could otherwise change their country afterward and
  // leave a now-mismatched state (or city) on file. Only checks when the
  // relevant fields end up set together on this update: whichever one
  // isn't being changed right now is read from the account's existing
  // value.
  if ('country' in patch || 'state' in patch || 'city' in patch) {
    const existingUser = await db.find('users', u => u.id === req.user.sub);
    const effectiveCountry = 'country' in patch ? patch.country : (existingUser && existingUser.country);
    const effectiveState = 'state' in patch ? patch.state : (existingUser && existingUser.state);
    const effectiveCity = 'city' in patch ? patch.city : (existingUser && existingUser.city);
    if (effectiveCountry && effectiveState && !isValidStateForCountry(effectiveCountry, effectiveState)) {
      return res.status(400).json({ error: 'That state/region doesn\'t belong to the selected country. Please re-select both' });
    }
    if (effectiveCountry && effectiveCity && !isPlausibleCityForCountry(effectiveCountry, effectiveCity)) {
      return res.status(400).json({ error: 'That city is a known city in a different country. Please double check your country and city' });
    }
  }
  // v187: a real date, not already expired, and not more than 20 years ahead
  const meNow = await db.find('users', u => u.id === req.user.sub);
  for (const dateField of ['licenseExpiryDate', 'insuranceExpiryDate']) {
    // v189: a date that is already saved is not checked again, so a pro whose licence has lapsed can still
    // change their other settings (the expiry reminders and the profile badge handle the lapsed licence)
    if (dateField in patch && meNow && patch[dateField] === meNow[dateField]) continue;
    if (dateField in patch && patch[dateField] !== null && patch[dateField] !== '') {
      const why = V.dateError(patch[dateField], { label: dateField === 'licenseExpiryDate' ? 'The licence expiry date' : 'The insurance expiry date', notPast: true, maxYearsAhead: 20 });
      if (why) return res.status(400).json({ error: why.replace('has already passed. Choose today or a later day.', 'has passed: it has expired. Renew it, then enter the new date.') });
    } else if (dateField in patch) patch[dateField] = null;
  }
  // v187: what people type about themselves and their business
  if ('address' in patch) {
    const r = V.cleanText(patch.address, { label: 'Address', min: 3, max: 200 });
    if (r.error) return res.status(400).json({ error: r.error });
    patch.address = r.value;
  }
  if ('businessName' in patch && patch.businessName !== null) {
    const r = V.cleanBusinessName(patch.businessName, { label: 'Business name', optional: true, max: 100 });
    if (r.error) return res.status(400).json({ error: r.error });
    patch.businessName = r.value || null;
  }
  if ('businessRegistrationNumber' in patch && patch.businessRegistrationNumber !== null) {
    const r = V.cleanCode(patch.businessRegistrationNumber, { label: 'Business registration number', optional: true, max: 40 });
    if (r.error) return res.status(400).json({ error: r.error });
    patch.businessRegistrationNumber = r.value || null;
  }
  if ('zipCode' in patch) {
    const cur = await db.find('users', u => u.id === req.user.sub);
    const country = patch.country || (cur && cur.country);
    const zip = typeof patch.zipCode === 'string' ? patch.zipCode.trim() : patch.zipCode;
    if (!V.isValidPostalCode(zip || '', country)) return res.status(400).json({ error: V.postalCodeErrorMessage(country) });
    patch.zipCode = zip || '';
  }
  if (('latitude' in patch) !== ('longitude' in patch)) {
    return res.status(400).json({ error: 'latitude and longitude must be set together' });
  }
  if ('latitude' in patch && patch.latitude !== null) {
    const { isValidCoordinate } = require('../geo-distance');
    if (!isValidCoordinate(patch.latitude, patch.longitude)) {
      return res.status(400).json({ error: 'That is not a valid GPS location' });
    }
  }
  if ('serviceRadiusMiles' in patch && patch.serviceRadiusMiles !== null) {
    if (typeof patch.serviceRadiusMiles !== 'number' || !Number.isFinite(patch.serviceRadiusMiles) || patch.serviceRadiusMiles < 1 || patch.serviceRadiusMiles > 500) {
      return res.status(400).json({ error: 'Service radius must be 1 to 500 miles, or left blank to travel anywhere' });
    }
  }
  if ('proMode' in patch) { // v139: offer services, sell goods, or both
    if (req.user.role !== 'provider') return res.status(400).json({ error: 'Only pros choose what they do on Trothen' });
    if (!PRO_MODES.includes(patch.proMode)) return res.status(400).json({ error: 'Choose services, goods or both' });
    if (patch.proMode !== 'goods') {
      const cur = await db.find('users', u => u.id === req.user.sub);
      if (!(cur && cur.category) && !patch.category) return res.status(400).json({ code: 'NEEDS_CATEGORY', error: 'To offer services, choose your main service category too.' });
    }
  }
  // v140: changing where payouts go is the first thing someone does after
  // taking over an account. A change (not the first time it is set) is
  // confirmed to the owner, and payouts wait 24 hours.
  // v141: payout details that fit the country. Mobile Money (with the
  // network, number and registered name) or a bank account across Africa;
  // PayPal only where it can actually pay people out (not in Africa).
  {
    const pm = require('../payout-methods');
    const cur = await db.find('users', u => u.id === req.user.sub);
    const country = patch.country || (cur && cur.country);
    if ('payoutMethod' in patch) {
      patch.payoutMethod = pm.normalMethod(patch.payoutMethod);
      const ok = pm.methodsFor(country).includes(patch.payoutMethod) || (patch.payoutMethod === 'Debit Card' && !pm.isAfrica(country));
      if (!ok) return res.status(400).json({ error: pm.isAfrica(country) && patch.payoutMethod === 'PayPal' ? 'PayPal can\'t pay out in your country. Choose Mobile Money or Bank Transfer.' : `Choose how you're paid: ${pm.methodsFor(country).join(' or ')}` });
    }
    if ('payoutMethodIntl' in patch && patch.payoutMethodIntl && !pm.intlMethodsFor(country).includes(patch.payoutMethodIntl)) {
      return res.status(400).json({ error: pm.isAfrica(country) ? 'PayPal can\'t pay out in your country. For customers abroad, use an international bank transfer.' : 'payoutMethodIntl must be PayPal, Bank Transfer, or left blank' });
    }
    if ('payoutMobile' in patch && patch.payoutMobile !== null) {
      const c = pm.cleanMobile(patch.payoutMobile, country);
      if (c.error) return res.status(400).json({ error: c.error });
      patch.payoutMobile = { ...c.value, nameMatch: pm.nameMatches({ ...(await db.find('users', x => x.id === req.user.sub)), ...patch }, c.value.name) }; // v148
    }
    if ('payoutBank' in patch && patch.payoutBank !== null) {
      const c = pm.cleanBank(patch.payoutBank);
      if (c.error) return res.status(400).json({ error: c.error });
      if (c.value) c.value.nameMatch = pm.nameMatches({ ...(await db.find('users', x => x.id === req.user.sub)), ...patch }, c.value.accountName); // v148
      patch.payoutBank = c.value;
    }
  }
  {
    const payoutKeys = ['payoutMethod', 'payoutPaypalEmail', 'payoutMethodIntl', 'payoutPaypalEmailIntl', 'payoutMobile', 'payoutBank'];
    const cur = await db.find('users', u => u.id === req.user.sub);
    const pm = require('../payout-methods');
    const sameness = (k, v) => (k === 'payoutMobile' ? JSON.stringify(pm.publicMobile(v)) : k === 'payoutBank' ? JSON.stringify(pm.publicBank(v)) : String(v || ''));
    // v141: only a change from somewhere money could really go counts (an old
    // default of "Bank Transfer" with no account saved was nowhere).
    const hadPlace = (k) => (k === 'payoutMethod' ? !!(cur && cur.payoutMethod && (pm.destinationText(cur, cur.payoutMethod) || cur.payoutMethod === 'Debit Card')) : !!(cur && cur[k]));
    const changed = payoutKeys.filter(k => k in patch && sameness(k, patch[k]) !== sameness(k, cur && cur[k]) && hadPlace(k));
    if (changed.length) {
      patch.payoutMethodChangedAt = new Date().toISOString();
      try { await notify(req.user.sub, '🔒', 'Where your payouts go was just changed. For your safety, payouts wait 24 hours after a change. If this wasn\'t you, change your password now and contact support.', 'payoutAlerts', { section: 'settings' }); } catch (e) { /* the change still saves */ }
    }
  }
  if ('payoutMethodIntl' in patch && patch.payoutMethodIntl !== null && !['PayPal', 'Bank Transfer'].includes(patch.payoutMethodIntl)) {
    return res.status(400).json({ error: 'payoutMethodIntl must be PayPal, Bank Transfer, or left blank' });
  }
  if ('name' in patch && !isValidName(patch.name)) {
    return res.status(400).json({ error: 'Enter a valid name using letters, spaces, hyphens and apostrophes only' });
  }
  // Once someone's ID has been checked, their name is tied to it: a
  // verified pro can't rename their account to someone else and keep the
  // "ID checked" badge. Small edits that still match the ID (adding a
  // middle name, fixing a typo) go through; anything else goes to support.
  if ('name' in patch && req.user.role !== 'admin') {
    const current = await db.find('users', u => u.id === req.user.sub);
    if (current && current.verified === true && String(patch.name).trim() !== String(current.name || '').trim()) {
      const { namesLikelyMatch } = require('../validators');
      const approved = (await db.filter('verifications', v => v.userId === current.id && v.status === 'approved' && v.idLegalName))
        .sort((x, y) => String(y.createdAt || '').localeCompare(String(x.createdAt || '')))[0];
      const reference = approved ? approved.idLegalName : current.name;
      if (!namesLikelyMatch(patch.name, reference)) {
        return res.status(400).json({ error: 'Your name is tied to the ID we checked. To change it to something different, contact support so we can check your new ID.' });
      }
    }
  }
  if ('email' in patch) {
    if (!isValidEmail(patch.email)) return res.status(400).json({ error: 'Enter a valid email address' });
    patch.email = patch.email.trim();
    const conflict = await db.find('users', u => u.id !== req.user.sub && u.email.toLowerCase() === patch.email.toLowerCase());
    if (conflict) return res.status(409).json({ error: 'That email is already in use by another account' });
    // v191: the email is the key to the account (password resets go there). Changing it needs the
    // current password, and the OLD address is told, so a stolen session can't quietly take the
    // account over (OWASP ASVS 2.5). Google Sign-In accounts can type CHANGE instead.
    const meE = await db.find('users', u => u.id === req.user.sub);
    if (meE && String(meE.email || '').toLowerCase() !== patch.email.toLowerCase()) {
      if (currentPwBlocked(meE.id)) return res.status(429).json({ code: 'TOO_MANY_TRIES', error: CURRENT_PW_LOCKED });
      const cpw = String((req.body || {}).currentPassword || '');
      const pwOk = !!cpw && verifyPassword(cpw, meE.passwordHash);
      // Google Sign-In accounts may never have set a password: they type CHANGE instead (as with the data download)
      const googleOk = !!meE.googleId && cpw.trim().toUpperCase() === 'CHANGE';
      if (!pwOk && !googleOk) {
        if (cpw) currentPwWrong(meE.id);
        return res.status(403).json({ code: 'PASSWORD_NEEDED', error: meE.googleId ? 'To change your email, enter your password, or type CHANGE.' : 'To change your email, enter your current password.' });
      }
      // v194: the new address must be proved before it becomes the sign-in email (OWASP ASVS 2.5 / NIST
      // SP 800-63B): otherwise a typo locks the person out, or someone else's address is taken, and that
      // person can no longer open an account with it. A 6-digit code goes to the NEW address; the email
      // only changes when the code is typed (POST /api/auth/me/email/confirm). Nothing else waits.
      const { isEmailConfigured, sendEmail } = require('../delivery');
      if (!isEmailConfigured() && !codesOnScreenAllowed()) return res.status(503).json({ code: 'EMAIL_NOT_SET_UP', error: 'Trothen can\'t send emails yet, so your email can\'t be changed right now. Please try again later.' });
      const code = generateSixDigitCode();
      req.__emailChange = { email: patch.email, codeHash: hashResetToken(code), expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(), tries: 0 };
      let sent = false;
      if (isEmailConfigured()) { const m = await require('../account-email').newEmailCode(code, meE && meE.name); sent = !!(await sendEmail(patch.email, m.subject, m.text, { html: m.html, replyTo: m.replyTo })).sent; } // v209
      if (!sent && !codesOnScreenAllowed()) return res.status(502).json({ error: 'We could not send the code to that address. Check it and try again.' });
      req.__emailCodeOnScreen = sent ? null : code;
      delete patch.email;
    }
  }
  if ('phone' in patch) { // v187: a real phone number (8 to 15 digits); it can't be removed, because pros and drivers call it
    if (!isValidPhone(patch.phone)) return res.status(400).json({ error: 'Enter a valid phone number: 8 to 15 digits, with the country code if you have one (for example +231 886 123 456).' });
    patch.phone = patch.phone.trim().replace(/\s+/g, ' ');
  }
  if ('country' in patch) {
    if (!isNonEmptyString(patch.country, { min: 2, max: 100 })) return res.status(400).json({ error: 'Select a valid country' });
    if (require('../sanctions').sanctionOf(patch.country) && require('../sanctions').sanctionOf(patch.country).level === 'full') return res.status(400).json({ error: 'Trothen is not available in that country.' }); // v220
    patch.country = patch.country.trim();
  }
  if ('state' in patch) {
    if (!isNonEmptyString(patch.state, { min: 1, max: 100 })) return res.status(400).json({ error: 'Select a valid state/region' });
    patch.state = patch.state.trim();
  }
  if ('city' in patch) {
    if (!isNonEmptyString(patch.city, { min: 2, max: 100 })) return res.status(400).json({ error: 'Enter a valid city' });
    { const c = V.cleanText(patch.city, { label: 'Your city', min: 2, max: 100 }); if (c.error) return res.status(400).json({ error: c.error }); } // v187
    patch.city = patch.city.trim();
  }
  if ('twoFactorEnabled' in patch && typeof patch.twoFactorEnabled !== 'boolean') {
    return res.status(400).json({ error: 'twoFactorEnabled must be true or false' });
  }
  if ('twoFactorEnabled' in patch && patch.twoFactorEnabled === false && req.user.role === 'admin') {
    return res.status(400).json({ error: 'Two-factor authentication is required for admin accounts and can\'t be turned off.' });
  }
  if ('businessName' in patch) {
    if (patch.businessName && !isNonEmptyString(patch.businessName, { max: 150 })) {
      return res.status(400).json({ error: 'Business name is too long' });
    }
    patch.businessName = patch.businessName ? patch.businessName.trim() : null;
  }
  if ('businessRegistrationNumber' in patch) {
    if (patch.businessRegistrationNumber && !isNonEmptyString(patch.businessRegistrationNumber, { max: 100 })) {
      return res.status(400).json({ error: 'Business registration number is too long' });
    }
    patch.businessRegistrationNumber = patch.businessRegistrationNumber ? patch.businessRegistrationNumber.trim() : null;
  }
  if ('availability' in patch) {
    if (!Array.isArray(patch.availability) || !patch.availability.every(a => typeof a === 'string' && a.trim().length > 0)) {
      return res.status(400).json({ error: 'Availability must be a list of time slots' });
    }
    if (patch.availability.length === 0) {
      return res.status(400).json({ error: 'You need at least one available time slot' });
    }
    patch.availability = patch.availability.map(a => a.trim()).slice(0, 15);
  }
  // v110: 'both' is a real, fully-built third option — a customer can
  // either book the provider at their hourly rate or propose their own
  // offer (see isNegotiable in marketplace.routes.js, and the "Both"
  // pricing choice already in the Settings UI) — this check was only
  // ever updated for the first two options and silently rejected the
  // third, so a provider choosing "Both" in Settings could never
  // actually save it.
  // v141: per job, per hour, per day or per trip, with an optional price list
  if ('pricing' in patch) {
    if (req.user.role !== 'provider') return res.status(400).json({ error: 'Only pros set prices' });
    const cur = await db.find('users', u => u.id === req.user.sub);
    const c = require('../pricing').cleanPricing(patch.pricing, cur);
    if (c.error) return res.status(400).json({ error: c.error });
    patch.pricing = c.pricing;
    Object.assign(patch, require('../pricing').legacyFields(c.pricing, cur));
  }
  if ('pricingModel' in patch && !['hourly', 'negotiable', 'both'].includes(patch.pricingModel)) {
    return res.status(400).json({ error: 'Pricing model must be hourly, negotiable, or both' });
  }
  if ('price' in patch && (typeof patch.price !== 'number' || patch.price <= 0)) {
    return res.status(400).json({ error: 'Hourly rate must be a positive number' });
  }
  if ('plan' in patch) {
    if (req.user.role !== 'provider') {
      return res.status(400).json({ error: 'Only provider accounts have a plan' });
    }
    if (!['starter', 'pro', 'superpro'].includes(patch.plan)) {
      return res.status(400).json({ error: 'Plan must be starter, pro, or superpro' });
    }
  }
  if ('notifPrefs' in patch) {
    if (typeof patch.notifPrefs !== 'object' || patch.notifPrefs === null || Array.isArray(patch.notifPrefs)) {
      return res.status(400).json({ error: 'notifPrefs must be an object of true/false toggles' });
    }
    if (!Object.values(patch.notifPrefs).every(v => typeof v === 'boolean')) {
      return res.status(400).json({ error: 'Every notifPrefs value must be true or false' });
    }
    // v204: only the switches that exist are kept (any other key was stored as it came)
    const KNOWN = ['bookingUpdates', 'emailUpdates', 'smsUpdates', 'messageSound', 'messages', 'newMatches', 'payoutAlerts', 'promotions'];
    const unknown = Object.keys(patch.notifPrefs).filter(k => !KNOWN.includes(k));
    if (unknown.length) return res.status(400).json({ error: 'That notification setting doesn\'t exist.' });
    // Merge, don't overwrite — toggling one preference (e.g. "Promotions")
    // shouldn't silently reset every other saved preference to defaults.
    const current = await db.find('users', u => u.id === req.user.sub);
    patch.notifPrefs = { ...(current && current.notifPrefs), ...patch.notifPrefs };
  }
  if ('category' in patch) {
    const current = await db.find('users', u => u.id === req.user.sub);
    if (!current || current.role !== 'provider') {
      return res.status(400).json({ error: 'Only provider accounts have a category' });
    }
    if (!isNonEmptyString(patch.category, { min: 2, max: 100 })) {
      return res.status(400).json({ error: 'Enter a valid category' });
    }
    patch.category = patch.category.trim();

    // Same real-category matching used at signup and at category-request
    // approval: strip punctuation/casing differences so "pick and drop"
    // correctly matches an existing "Pick & Drop" instead of creating a
    // near-duplicate, or incorrectly staying "pending" when it's really
    // already a listed category.
    const normalize = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim();
    const activeCategories = await db.filter('categories', c => c.active);
    const canonicalName = require('../search-synonyms').canonicalCategory(patch.category, activeCategories.map(c => c.name)); // v134: also ignores spaces ("Land Scaping")
    const matchedCategory = activeCategories.find(c => normalize(c.name) === normalize(patch.category)) || (canonicalName && activeCategories.find(c => c.name === canonicalName));

    if (matchedCategory) {
      patch.category = matchedCategory.name; // use the real, correctly-formatted name
      patch.categoryApprovalStatus = 'approved';
    } else {
      patch.categoryApprovalStatus = 'pending';
      const request = {
        id: `catreq_${nanoid(10)}`,
        providerId: req.user.sub,
        requestedCategory: patch.category,
        status: 'pending',
        createdAt: new Date().toISOString(),
        resolvedAt: null,
      };
      await db.insert('categoryRequests', request);
      const superAdmins = await db.filter('users', u => u.role === 'admin' && u.isSuperAdmin);
      for (const admin of superAdmins) {
        await notify(admin.id, '🆕', `${current.name} changed their category to "${patch.category}", which is not a listed category. Review it within 24 hours in Categories & Countries → Category Requests.`, null, { section: 'categories' });
        console.log(`[TEST MODE — no email provider connected] Would email ${admin.email}: category update request "${patch.category}" from ${current.name} needs review within 24 hours.`);
      }
    }
  }
  const updated = await db.update('users', req.user.sub, patch);
  if (!updated) return res.status(404).json({ error: 'User not found' });
  if (req.__emailChange) {
    await db.update('users', updated.id, { emailChange: req.__emailChange });
    return res.json({ user: publicUser({ ...updated, emailChange: req.__emailChange }), emailChange: { pending: true, to: req.__emailChange.email, ...(req.__emailCodeOnScreen ? { testMode: true, code: req.__emailCodeOnScreen } : {}) } });
  }
  res.json({ user: publicUser(updated) });
});

// v194: POST /api/auth/me/email/confirm { code } — the code sent to the new address; only then does
// the email change. 5 wrong codes and it must be asked for again. The old address is told.
router.post('/me/email/confirm', requireAuth, otpLimiter, async (req, res) => {
  const me = await db.find('users', u => u.id === req.user.sub);
  const ch = me && me.emailChange;
  if (!ch || !ch.email) return res.status(400).json({ code: 'NO_EMAIL_CHANGE', error: 'There is no email change waiting. Change your email in Settings first.' });
  if (new Date(ch.expiresAt) < new Date() || (ch.tries || 0) >= 5) {
    await db.update('users', me.id, { emailChange: null });
    return res.status(400).json({ code: 'EMAIL_CODE_EXPIRED', error: 'That code has run out. Change your email in Settings again to get a new one.' });
  }
  const code = String((req.body || {}).code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code) || hashResetToken(code) !== ch.codeHash) {
    await db.update('users', me.id, { emailChange: { ...ch, tries: (ch.tries || 0) + 1 } });
    return res.status(400).json({ code: 'EMAIL_CODE_WRONG', error: 'That code is not right. Check the email we sent and try again.' });
  }
  const conflict = await db.find('users', u => u.id !== me.id && String(u.email || '').toLowerCase() === ch.email.toLowerCase());
  if (conflict) { await db.update('users', me.id, { emailChange: null }); return res.status(409).json({ error: 'That email is already in use by another account' }); }
  const old = me.email;
  const updated = await db.update('users', me.id, { email: ch.email, emailChange: null, emailVerified: true });
  const { sendEmail } = require('../delivery'); // v191: tell the old address, in case it wasn't them
  sendEmail(old, 'Your Trothen email was changed', `Hello ${updated.name || ''},\n\nThe email on your Trothen account was changed from ${old} to ${updated.email} on ${new Date().toUTCString()}.\n\nIf you did this, there is nothing to do.\nIf you did NOT, contact Trothen support at once: someone may have your password.\n\nThe Trothen Team`).catch(() => {});
  notify(updated.id, '🔒', `Your account email was changed to ${updated.email}. If this wasn't you, contact Trothen support at once.`).catch(() => {});
  res.json({ user: publicUser(updated) });
});

// v192: someone holding a signed-in device must not be able to guess the current password without
// limit (email change, password change). 5 wrong tries in 15 minutes, then a wait (OWASP ASVS 2.2.1).
const wrongCurrentPw = new Map(); // userId -> [times]
const CURRENT_PW_MAX = 5, CURRENT_PW_WINDOW_MS = 15 * 60 * 1000;
function currentPwBlocked(userId) {
  const now = Date.now(); const t = (wrongCurrentPw.get(userId) || []).filter(x => now - x < CURRENT_PW_WINDOW_MS);
  wrongCurrentPw.set(userId, t); return t.length >= CURRENT_PW_MAX;
}
function currentPwWrong(userId) { const t = wrongCurrentPw.get(userId) || []; t.push(Date.now()); wrongCurrentPw.set(userId, t); }
const CURRENT_PW_LOCKED = 'Too many wrong passwords. Please wait 15 minutes and try again.';

// v191: a changed password is always reported to the account holder (email + in-app), so a
// takeover can't happen silently (OWASP ASVS 2.5.3 / NIST SP 800-63B).
function tellPasswordChanged(user, how) {
  try {
    const { sendEmail } = require('../delivery');
    sendEmail(user.email, 'Your Trothen password was changed', `Hello ${user.name || ''},\n\nThe password on your Trothen account was ${how} on ${new Date().toUTCString()}. Every other device was signed out.\n\nIf you did this, there is nothing to do.\nIf you did NOT, reset your password from the sign-in page at once and contact Trothen support.\n\nThe Trothen Team`).catch(() => {});
    notify(user.id, '🔒', `Your password was ${how}. If this wasn't you, reset it at once and contact Trothen support.`).catch(() => {});
  } catch (e) { /* telling is best-effort; the change itself already happened */ }
}

// POST /api/auth/change-password — requires the current password, not just auth
router.post('/change-password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'currentPassword and newPassword are required' });
  }
  if (!isValidPassword(newPassword)) {
    return res.status(400).json({ error: 'New password must be 8-72 characters' });
  }
  const user = await db.find('users', u => u.id === req.user.sub);
  if (user && currentPwBlocked(user.id)) return res.status(429).json({ code: 'TOO_MANY_TRIES', error: CURRENT_PW_LOCKED });
  if (!user || !verifyPassword(currentPassword, user.passwordHash)) {
    if (user) currentPwWrong(user.id);
    return res.status(401).json({ error: 'Current password is incorrect' });
  }
  if (verifyPassword(newPassword, user.passwordHash)) {
    return res.status(400).json({ error: 'New password must be different from your current password' });
  }
  const newTokenVersion = (user.tokenVersion || 0) + 1;
  await db.update('users', user.id, { passwordHash: hashPassword(newPassword), tokenVersion: newTokenVersion, mustChangePassword: false });
  const freshToken = await signToken({ ...user, tokenVersion: newTokenVersion }, req.headers['user-agent']);
  tellPasswordChanged(user, 'changed');
  res.json({ ok: true, token: freshToken });
});

// ── FORGOT / RESET PASSWORD ──────────────────────────────────────────────────
// No real email service is wired up yet, so this runs in a clearly-labeled
// "test mode": the reset link is handed straight back in the API response
// instead of being emailed. Everything else here — hashed single-use
// expiring tokens, no account-enumeration, rate limiting — is the real
// production pattern. Swapping in a real provider (SendGrid, Postmark, SES,
// Resend, etc.) later means sending the link by email instead of returning
// it, not redesigning this flow.

const RESET_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

// Simple in-memory rate limit: max 3 reset requests per email per 15 minutes.
// This is intentionally lightweight (no new dependency) and lives on a
// single instance — fine for now, but if this app ever runs across multiple
// server instances, this needs to move to a shared store (e.g. Redis)
// rather than each instance tracking its own counts.
const resetRequestLog = new Map(); // email -> array of request timestamps
function isRateLimited(email) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const attempts = (resetRequestLog.get(email) || []).filter(t => now - t < windowMs);
  attempts.push(now);
  resetRequestLog.set(email, attempts);
  return attempts.length > 3;
}

// POST /api/auth/forgot-password — always responds the same way whether or
// not the email exists, so this endpoint can't be used to discover which
// emails have accounts.
const RESET_BY_EMAIL_OFF = {
  testMode: false, emailUnavailable: true,
  message: 'Password reset by email isn\'t switched on yet. Please contact Trothen support and we\'ll help you get back in.',
};
router.post('/forgot-password', otpLimiter, async (req, res) => {
  const { email } = req.body || {};
  if (!isValidEmail(email)) return res.status(400).json({ error: 'Enter a valid email address' });
  const normalized = email.trim().toLowerCase();

  const genericResponse = { message: 'If an account with that email exists, a reset link has been sent.' };

  if (isRateLimited(normalized)) {
    // Still don't reveal whether the email exists — just stop generating
    // new tokens for it for a while.
    return res.json(genericResponse);
  }

  const user = await db.find('users', u => u.email.toLowerCase() === normalized);
  // Note: this closes the response-SHAPE leak (identical fields either
  // way). A response-TIME leak technically still exists — the real path
  // below does a few extra DB writes the decoy path doesn't — but that's
  // a much higher-effort attack (needs precise timing measurement over
  // many requests) than just reading the JSON, and full constant-time
  // handling is disproportionate for this app's threat model right now.
  // Worth revisiting if this ever needs to resist a genuinely determined
  // attacker rather than casual probing.
  if (!user) {
    // Previously this returned genericResponse alone — no testMode,
    // testModeNote, or resetToken fields. That made the response shape
    // itself distinguish a real account from a fake one (an attacker
    // doesn't need to read the message text, just check whether
    // resetToken is present), quietly defeating the whole point of
    // returning "the same" message either way. This generates a
    // realistic-looking token and returns it in the IDENTICAL shape as
    // the real path below — but it's never hashed, stored, or checked
    // against anything, so submitting it to /reset-password fails exactly
    // like any other wrong token would. Same UX, same test-mode
    // convenience, no distinguishable signal.
    const decoyToken = generateResetToken();
    // With real email connected, a real account's response is plain
    // { testMode:false } — so this one must be too, or the difference
    // itself reveals which emails have accounts.
    if (require('../delivery').isEmailConfigured()) {
      return res.json({ ...genericResponse, testMode: false });
    }
    if (require('../go-live').isProduction()) return res.json({ ...genericResponse, ...RESET_BY_EMAIL_OFF });
    console.log(`[TEST MODE] Password reset requested for an email with no account (${normalized}) — no token was actually issued.`);
    return res.json({
      ...genericResponse,
      testMode: true,
      testModeNote: 'No real email service is configured yet. This token is returned directly instead of being emailed. Do not do this in production.',
      resetToken: decoyToken,
    });
  }

  // Invalidate any previous outstanding reset tokens for this user before
  // issuing a new one, so only the most recent link works.
  // v81: on the live site with no email service connected, this route used
  // to send the working reset token back to whoever asked. That let anyone
  // take over any account, a super admin's included, just by typing its
  // email address. Now nothing is issued: the person is told to contact
  // support, and a super admin can set a temporary password from Admin.
  // (On a developer's own machine the on-screen token still works.)
  if (!require('../delivery').isEmailConfigured() && require('../go-live').isProduction()) {
    return res.json({ ...genericResponse, ...RESET_BY_EMAIL_OFF });
  }

  const outstanding = await db.filter('passwordResets', r => r.userId === user.id && !r.used);
  for (const r of outstanding) {
    await db.update('passwordResets', r.id, { used: true });
  }

  const rawToken = generateResetToken();
  const record = {
    id: `pr_${nanoid(10)}`,
    userId: user.id,
    tokenHash: hashResetToken(rawToken),
    expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString(),
    used: false,
    createdAt: new Date().toISOString(),
  };
  await db.insert('passwordResets', record);

  const { isEmailConfigured, sendEmail } = require('../delivery');
  const resetLink = `${appBaseUrl(req)}/?resetToken=${rawToken}`;
  let delivered = false;
  if (isEmailConfigured()) {
    delivered = (await sendEmail(
      user.email, 'Reset your Trothen password',
      `Someone requested a password reset for your Trothen account. If this was you, use this link within 30 minutes: ${resetLink}\n\nIf you didn't request this, you can safely ignore this email. Your password hasn't been changed.`
    )).sent;
  }
  if (delivered) {
    return res.json({ ...genericResponse, testMode: false });
  }
  if (isEmailConfigured()) {
    // Email is connected but this send failed. Returning the reset token
    // here would let ANYONE reset ANY account's password just by typing
    // its email while the mail service is having a bad minute. Give the
    // same generic answer as success; they can simply ask again.
    console.error(`[auth] password reset email failed to send for ${user.email}`);
    return res.json({ ...genericResponse, testMode: false });
  }

  console.log(`[TEST MODE] Password reset requested for ${user.email}. Reset token: ${rawToken} (expires in 30 min)`);

  res.json({
    ...genericResponse,
    testMode: true,
    testModeNote: 'No real email service is configured yet. This token is returned directly instead of being emailed. Do not do this in production.',
    resetToken: rawToken,
  });
});

// POST /api/auth/reset-password
router.post('/reset-password', otpLimiter, async (req, res) => {
  const { token, newPassword } = req.body || {};
  if (!isNonEmptyString(token)) return res.status(400).json({ error: 'Reset token is required' });
  if (!isValidPassword(newPassword)) return res.status(400).json({ error: 'Choose a password of 8 to 72 characters that isn\'t a common one (like "password123")' });

  const tokenHash = hashResetToken(token);
  const record = await db.find('passwordResets', r => r.tokenHash === tokenHash);
  if (!record || record.used || new Date(record.expiresAt) < new Date()) {
    return res.status(400).json({ error: 'This reset link is invalid or has expired. Request a new one.' });
  }

  const user = await db.find('users', u => u.id === record.userId);
  if (!user) return res.status(404).json({ error: 'Account not found' });

  await db.update('users', user.id, { passwordHash: hashPassword(newPassword), tokenVersion: (user.tokenVersion || 0) + 1 });
  await db.update('passwordResets', record.id, { used: true });
  tellPasswordChanged(user, 'reset');

  res.json({ message: 'Password reset successfully. You can now sign in with your new password.' });
});

// ── PHONE VERIFICATION (test mode — same honest pattern as password reset) ──
// No real SMS provider (Twilio, etc.) is connected yet, so the OTP code is
// returned directly in the API response instead of being texted, clearly
// labeled as test mode. Everything else — a real one-time code, hashed
// before storage, short expiry, single use — is the production pattern.
// Wiring in a real SMS provider later means sending the code by text instead
// of returning it, not redesigning this flow.
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes

function generateOtp() {
  return String(require('crypto').randomInt(100000, 1000000)); // 6 digits (v151: secure random)
}

// POST /api/auth/send-phone-otp — sends (in test mode: returns) a code to the
// phone number already on the requesting user's account.
router.post('/send-phone-otp', requireAuth, otpLimiter, async (req, res) => {
  const user = await db.find('users', u => u.id === req.user.sub);
  if (!user) return res.status(404).json({ error: 'Account not found' });
  if (!user.phone) return res.status(400).json({ error: 'Add a phone number to your account first' });
  // v151: each text message costs money and can be abused ("SMS pumping"): one code per
  // 30 seconds and 5 an hour for each account.
  {
    const hourAgo = Date.now() - 3600e3;
    const recent = (await db.filter('phoneVerifications', v => v.userId === user.id && new Date(v.createdAt).getTime() > hourAgo)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    if (recent[0] && Date.now() - new Date(recent[0].createdAt).getTime() < 30e3) return res.status(429).json({ error: 'Please wait 30 seconds before asking for another code.' });
    if (recent.length >= 5) return res.status(429).json({ error: 'That\'s the most codes we can send in an hour. Please try again later.' });
  }

  // Invalidate any previous outstanding code before issuing a new one.
  const outstanding = await db.filter('phoneVerifications', v => v.userId === user.id && !v.used);
  for (const v of outstanding) {
    await db.update('phoneVerifications', v.id, { used: true });
  }

  const { isSmsConfigured, isVerifyConfigured, sendSms, startPhoneVerification } = require('../delivery');
  const usingVerify = isVerifyConfigured();
  let code = null;
  let codeHash = null;
  let verifyStarted = false;
  if (usingVerify) {
    verifyStarted = (await startPhoneVerification(user.phone)).started;
  }
  if (!usingVerify || !verifyStarted) {
    code = generateOtp();
    codeHash = hashResetToken(code); // same fast-hash helper as reset tokens — a short-lived numeric code, not a password
  }

  await db.insert('phoneVerifications', {
    id: `pv_${nanoid(10)}`,
    userId: user.id,
    codeHash,
    viaTwilioVerify: usingVerify && verifyStarted,
    expiresAt: new Date(Date.now() + OTP_TTL_MS).toISOString(),
    used: false,
    createdAt: new Date().toISOString(),
  });

  const delivered = usingVerify ? verifyStarted : (isSmsConfigured() ? (await sendSms(user.phone, `Your Trothen phone verification code is ${code}.`)).sent : false);
  if (delivered) {
    return res.json({ message: `A verification code was sent to ${user.phone}.`, testMode: false });
  }
  if (usingVerify || isSmsConfigured()) {
    // Text messaging is connected but this send failed — never fall back
    // to showing the code, or "verified phone" would mean nothing.
    return res.status(502).json({ error: "We could not send your code. Please wait a minute and try again." });
  }

  if (!codesOnScreenAllowed()) return res.status(503).json(NO_SMS_LIVE); // v189
  console.log(`[TEST MODE] Phone verification code for ${user.phone}: ${code || 'sent via Twilio Verify'} (expires in 10 min)`);

  res.json({
    message: `A verification code would be sent to ${user.phone}.`,
    testMode: true,
    testModeNote: 'No real SMS provider is configured yet. This code is returned directly instead of being texted. Do not do this in production.',
    code: code || undefined,
  });
});

// POST /api/auth/verify-phone-otp — confirms the code and marks the phone verified
router.post('/verify-phone-otp', requireAuth, otpLimiter, async (req, res) => {
  const { code } = req.body || {};
  if (!isNonEmptyString(code)) return res.status(400).json({ error: 'Enter the code you received' });

  const outstanding = await db.filter('phoneVerifications', v => v.userId === req.user.sub && !v.used && new Date(v.expiresAt) > new Date());
  if (!outstanding.length) return res.status(400).json({ error: 'That code is invalid or has expired. Request a new one.' });
  // Most recent outstanding request — matches how send-phone-otp already
  // invalidates anything older the moment a new one is requested.
  const record = outstanding.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];

  if (record.viaTwilioVerify) {
    const user = await db.find('users', u => u.id === req.user.sub);
    const { checkPhoneVerification } = require('../delivery');
    const result = await checkPhoneVerification(user.phone, code.trim());
    if (!result.approved) return res.status(400).json({ error: 'That code is invalid or has expired. Request a new one.' });
  } else {
    const codeHash = hashResetToken(code.trim());
    if (record.codeHash !== codeHash) {
      const wrong = (record.wrongTries || 0) + 1; // v151: 5 wrong tries ends this code
      await db.update('phoneVerifications', record.id, wrong >= MAX_CODE_TRIES ? { wrongTries: wrong, used: true } : { wrongTries: wrong });
      if (wrong >= MAX_CODE_TRIES) return res.status(429).json({ error: 'Too many wrong codes. Request a new one.', code: 'CODE_LOCKED' });
      return res.status(400).json({ error: 'That code is invalid or has expired. Request a new one.' });
    }
  }
  await db.update('phoneVerifications', record.id, { used: true });
  await db.update('users', req.user.sub, { phoneVerified: true });
  res.json({ message: 'Phone number verified.' });
});

module.exports = router;
