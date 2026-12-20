// v178: what each help video shows, step by step, on the real screens.
// Each step is done for real (tap, type, choose). If a screen changes, the
// check (film.js --check) says which video and step to update here.
//
// group:    'public' videos are in "Help videos" for everyone (public/help/);
//           'admin' videos are only in Admin → Help videos (help-admin/), never public.
// as:       the demo person signed in (none = a visitor).
// audience: (public) 'all' or 'provider' (pros only).
// section:  (admin) the Admin menu item the video is about; an admin sees it only if they can open that part.
// topic:    (public) the group it is listed under on the Help videos page.
// Videos for people are recorded on a phone and on a laptop; Admin videos on a computer (film.js).
// v179: longer and more detailed: what each screen is for, every box, what happens next, and the safety points.
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

// a demo photo for the steps that add one (an ID card, a product)
async function demoPhoto(name, color, label) {
  const f = path.join(os.tmpdir(), `trothen-film-${name}.png`);
  if (!fs.existsSync(f)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="520"><rect width="800" height="520" rx="30" fill="${color}"/><text x="400" y="290" font-family="Arial" font-size="60" font-weight="700" fill="#fff" text-anchor="middle">${label}</text></svg>`;
    await require('sharp')(Buffer.from(svg)).png().toFile(f);
  }
  return f;
}
// Opening a part of your dashboard: on a phone, the menu at the bottom (or More);
// on a laptop, the menu on the left. Each video for people is recorded both ways.
async function open(d, key, label) {
  if (d.desk) { await d.tap(`.dash-nav-item[onclick*="Section('${key}')"]`, `Click ${label} in the menu on the left.`); return; }
  const tab = d.page.locator(`button.mtab-item[onclick="mtabGo('${key}')"]`).first();
  if (await tab.isVisible().catch(() => false)) { await d.tap(tab, `Tap ${(await tab.innerText()).trim()} at the bottom of the screen.`); return; }
  await d.tap('button.mtab-item:has-text("More")', 'Tap More at the bottom of the screen. It lists every part of your account.');
  await d.tap(`button.mtab-row[onclick="mtabGo('${key}')"]`, `Tap ${label}.`);
}

module.exports = [
  // ── for everyone ────────────────────────────────────────────────────
  {
    key: 'accounts', group: 'public', topic: 'Getting started', as: null, title: 'Create your account', tagline: 'Sign up in a few minutes, as a customer or as a pro',
    async steps(d) {
      await d.say('In this video, you will create your Trothen account, step by step. It takes about three minutes, and it is free.', 3000);
      await d.say('You need your phone number and an email address that you can open, because we send you a code to finish.', 3000);
      await d.tap('button.nav-cta:has-text("Sign In")', 'Tap Sign In, at the top of the screen.');
      await d.tap('#tab-signup', 'You do not have an account yet, so tap Sign Up.');
      await d.show('.auth-role-opt:has-text("Provider")', 'First, choose how you will use Trothen. Choose Provider if you will offer your own work, like cleaning, repairs, or driving.', 3600);
      await d.tap('.auth-role-opt:has-text("Customer")', 'Choose Customer if you want to hire pros, book rides, or buy in the Market. In this video, we choose Customer.');
      await d.type('#auth-name', 'Jordan Diaz', 'Type your full name, the way it is written on your ID. Later, when you verify your identity, the names must match.');
      await d.choose('#auth-country', 'Liberia', 'Choose your country. Prices, phone numbers and counties then follow your country.');
      await d.choose('#auth-state', { index: 11 }, 'Choose your county.');
      await d.type('#auth-phone', '0777 123 456', 'Type your phone number. Pros and drivers never see it: calls and messages go through the app.');
      await d.type('#auth-city', 'Monrovia', 'Type your city or town, so we show you pros near you.');
      await d.type('#auth-email', 'jordan.diaz@example.com', 'Type your email address. Make sure it is one you can open now.');
      await d.type('#auth-password', 'Monrovia-2026!', 'Choose a password of at least eight characters. Use letters, numbers and a sign, and do not use it anywhere else.');
      await d.show('#auth-submit-btn', 'Tap Create Account.', 2400);
      await d.say('We then email you a six-digit code. Type the code in, and your account is ready.', 3200);
      await d.say('Did not get the code? Check your spam folder, wait a minute, then ask for a new code.', 3200);
      await d.say('Already have an account? Tap Sign In instead, and type your email and password. That is all.', 3200);
    },
  },
  {
    key: 'verification', group: 'public', topic: 'Getting started', as: 'u_film_verify', title: 'Verify your identity', tagline: 'Send your ID once, so people know you are who you say',
    start: () => goToCustomerDashboard('overview'),
    async steps(d) {
      await d.say('In this video, you will verify your identity. Everyone on Trothen does this once, so customers, pros and drivers know who they are dealing with.', 3600);
      await d.say('You need your ID card, passport or driver\'s licence, and a phone camera. Find a place with good light.', 3200);
      await d.tap('button:has-text("Verify Now")', 'On your home screen, tap Verify Now.');
      await d.choose('#verification-doc-type-select', { index: 0 }, 'Choose the kind of document you have: a national ID card, a passport, or a driver\'s licence.');
      await d.type('#verification-legal-name-input', 'Chioma Kollie', 'Type your name exactly as it is printed on the document, with the same spelling.');
      await d.files('#verification-doc-file-input', '#verification-doc-file-input', await demoPhoto('id-front', '#1F5FBF', 'ID card (front)'), 'Take a photo of the front of your document. Lay it flat, fill the photo with it, and make sure every word can be read.');
      await d.files('#verification-back-file-input', '#verification-back-file-input', await demoPhoto('id-back', '#5B6B80', 'ID card (back)'), 'Then take a photo of the back. A passport has no back, so you can leave this one out.');
      await d.files('#verification-selfie-file-input', '#verification-selfie-file-input', await demoPhoto('selfie', '#2E8C6F', 'Your face'), 'Then take a photo of your face. Look straight at the camera, with no hat and no sunglasses.');
      await d.say('Before you send them, check the photos. A blurred photo, or one with light shining on it, is the most common reason we ask again.', 3400);
      await d.show('#verification-submit-btn', 'When everything is clear, tap Submit for Review.', 2600);
      await d.say('A person on our team checks it, usually within 48 hours. We tell you by email, and on your home screen.', 3200);
      await d.say('Your photos are kept private. Only the team that checks them can see them, and they are never shown to other people.', 3400);
    },
  },
  {
    key: 'services', group: 'public', topic: 'Customers', as: 'u_jordan', title: 'Post a job', tagline: 'Tell pros what you need, and get a clear price',
    start: () => goToCustomerDashboard('overview'),
    async steps(d) {
      await d.say('In this video, you will post a job, so that pros near you can offer to do it. There are four short steps.', 3200);
      await d.tap('button:has-text("Post a New Job")', 'On your home screen, tap Post a New Job.');
      await d.say('Step one: what you need.', 1800);
      await d.type('#pj-cat-q', 'clean', 'Type the kind of work, for example cleaning, plumbing, or braids. The list below gets shorter as you type.');
      await d.tap('button.pj-cat:has-text("Cleaning")', 'Tap the kind of work that fits best. If nothing fits, choose Something else at the bottom of the list.');
      await d.type('#pj-desc', 'Deep clean of a 2-bedroom apartment in Sinkor, kitchen and bathroom included.', 'Describe the job: what needs doing, where in the house, and how big it is. The more you say, the better the prices you get.');
      await d.show('label.upload-box', 'You can also add photos or a short video. Pros understand the job much faster when they can see it.', 3000);
      await d.tap('label.pj-opt:has-text("The pro brings the materials")', 'Say who brings the materials: you, the pro, or choose Not sure, and the pro can advise you.');
      await d.tap('button.confirm-btn:has-text("Next")', 'Tap Next.');
      await d.say('Step two: when and where.', 1800);
      await d.tap('label.pj-opt:has-text("As soon as possible")', 'Choose when you need it: as soon as possible, on a date, or flexible, to agree a time with the pro.');
      await d.tap('#pj-pin-btn', 'Tap Pin my current location if you are at the job now. If not, tap Choose on a map, and put the pin on the place.');
      await d.type('#pj-landmark', 'Blue gate behind the Total station', 'Add a landmark or directions, so the pro finds the place easily.');
      await d.tap('button.confirm-btn:has-text("Next")', 'Tap Next.');
      await d.say('Step three: the price.', 1800);
      await d.show('label.pj-opt:has-text("Pros send me their prices")', 'Choose how to price it. We recommend this one: pros who can do it send you their price, and you choose.', 3400);
      await d.show('label.pj-opt:has-text("My price is")', 'Or set your own price, in Liberian dollars or US dollars. The first pro to accept at your price gets the job.', 3400);
      await d.tap('label.pj-opt:has-text("Pros send me their prices")', 'In this video, we let the pros send their prices.');
      await d.show('label.pw-opt:has-text("Protected by Trothen")', 'Then choose how you will pay. With Protected by Trothen, your money is held safely, and the pro is paid only when you say the job is done.', 3800);
      await d.tap('label.pw-opt:has-text("Protected by Trothen")', 'We choose Protected by Trothen.');
      await d.tap('button.confirm-btn:has-text("Next")', 'Tap Next.');
      await d.say('Step four: check everything.', 1800);
      await d.show('a[onclick="pjGoTo(0)"]', 'Read your job once more. To change anything, tap Change next to it.', 3000);
      await d.show('#pj-post', 'When it is right, tap Post my job.', 2400);
      await d.say('Pros near you are told about it, and they answer with their prices. You can read each pro\'s reviews, then choose one.', 3600);
      await d.say('Never pay a pro outside Trothen. If you do, we cannot protect your money.', 3000);
    },
  },
  {
    key: 'payments', group: 'public', topic: 'Customers', as: 'u_jordan', title: 'Add Mobile Money', tagline: 'How you pay, and why your money is safe',
    start: () => goToCustomerDashboard('overview'),
    async steps(d) {
      await d.say('In this video, you will add Mobile Money, so you can pay for jobs, rides and goods on Trothen.', 3200);
      await open(d, 'payments', 'Payments');
      await d.say('This is your Payments page. Your ways to pay are at the top, and everything you have paid is listed below.', 3200);
      await d.tap('button:has-text("Add Payment Method")', 'Tap Add Payment Method.');
      await d.tap('#pm-tab-mobile_money', 'Choose Mobile Money. If you would rather pay with a bank card, choose Card instead.');
      await d.type('#pm-mobile-money-number', '0886 123 456', 'Type your Mobile Money number: the phone number your wallet is on.');
      await d.choose('#pm-mm-network', { index: 2 }, 'Choose your network: Orange Money or MTN Mobile Money.');
      await d.show('#pm-mm-owner', 'Say whose number it is. You can pay from a family member\'s or your company\'s wallet, if they agree.', 3200);
      await d.show('#pm-mm-name', 'Check the name the wallet is registered in. It helps if a payment ever needs to be traced.', 3000);
      await d.show('button:has-text("Save Payment Method")', 'Tap Save Payment Method.', 2400);
      await d.say('When you pay, you get a message on your phone to approve the payment with your Mobile Money PIN. Trothen never asks for your PIN.', 3800);
      await d.say('Your money is then held by Trothen. The pro is paid only when you confirm the job is done. If there is a problem, tap Report a Problem, and we step in.', 4000);
      await d.show('button:has-text("Download PDF")', 'At any time, you can download all your payments as a PDF, for your records.', 3000);
    },
  },
  {
    key: 'rides', group: 'public', topic: 'Rides', as: 'u_jordan', title: 'Book a ride', tagline: 'A motorbike, keke, car or van, or a seat in a shared ride, with the fare in L$ before you book',
    start: () => goToCustomerDashboard('overview'),
    async steps(d) {
      await d.say('In this video, you will book a ride: a motorbike, a keke, a car or a van, or a seat in a shared ride. You see the fare before you book.', 3600);
      await open(d, 'rides', 'Rides');
      await d.say('First, say where the driver should pick you up.', 2200);
      await d.tap('#ridefrom-pin-btn', 'Tap Use my location. Your phone asks if Trothen may see where you are: tap Allow.');
      await d.type('#ridefrom-name', 'ELWA Junction, by the Total station', 'Give the place a name or a landmark that drivers know.');
      await d.type('#ridefrom-note', 'Blue gate, I am wearing a red shirt', 'You can add a note for the driver, like the colour of the gate, or what you are wearing.');
      await d.show('button[onclick="ridesSavePlace(\'ridefrom\')"]', 'Tap Save this place if you often leave from here. Next time, it is one tap.', 3000);
      await d.say('Then, say where you are going.', 2000);
      await d.run(() => { JOB_PIN.rideto = { latitude: 6.2860, longitude: -10.7650, source: 'map' }; renderJobPin('rideto'); });
      await d.type('#rideto-name', 'Sinkor 12th Street', 'Search for the place, or tap Choose on a map and put the pin where you are going.');
      await d.show('#ride-pax', 'Choose how many people are riding. A motorbike carries one passenger.', 2800);
      await d.show('#ride-who', 'Booking for someone else? Choose Someone else, and type their name and phone number. Trothen texts them the driver, the plate and their PIN.', 4200);
      await d.tap('button:has-text("Find drivers near me")', 'Tap Find drivers near me.');
      await d.show('.rq-shared', 'Shared rides going your way come first. You pay for your seat only, and the driver may pick up other riders on the same route. Each seat has its own PIN and payment.', 5000);
      await d.show('.ride-choose', 'Or choose a ride of your own. Each one shows its fare in Liberian dollars, and how far away the driver is. The fare is fixed before you book.', 4200);
      await d.say('Choose one and confirm. The driver accepts in a few minutes. If you pay in the app, you then have five minutes to pay, and the driver sets off.', 4400);
      await d.say('You can call or text the driver in the app. While the ride is open, you can see each other\'s phone number. After the ride, it is hidden again.', 3200);
      await d.say('When the driver arrives, check the plate number. Give your four-digit PIN only if the plate matches. The trip starts then.', 3800);
      await d.say('At the end, confirm you arrived, and rate your driver from one to five stars. If anything went wrong, tap Report a Problem on the trip.', 3800);
    },
  },
  {
    key: 'send', group: 'public', topic: 'Delivery', as: 'u_jordan', title: 'Send a parcel, or a shopping run', tagline: 'A checked courier carries it, and hands it over only for the receiver\'s code',
    start: () => goToCustomerDashboard('overview'),
    async steps(d) {
      await d.say('In this video, you will send a parcel across town with a checked courier. You can also ask a courier to do your shopping.', 3600);
      await open(d, 'send', 'Delivery');
      await d.say('This is Delivery. Your deliveries show here, with a form below for a new one.', 3000);
      await d.show('#send-form button:has-text("Send a parcel")', 'Choose Send a parcel, or Shopping run.', 2600);
      await d.say('First, say where the courier collects it.', 2200);
      await d.run(() => { JOB_PIN.sendfrom = { latitude: 6.3007, longitude: -10.7969, source: 'map' }; renderJobPin('sendfrom'); });
      await d.type('#sendfrom-name', 'ELWA Junction, blue gate by the Total station', 'Tap Use my location, or Choose on a map. Then give the place a name or a landmark couriers know.');
      await d.run(() => { JOB_PIN.sendto = { latitude: 6.2860, longitude: -10.7650, source: 'map' }; renderJobPin('sendto'); });
      await d.type('#sendto-name', 'Sinkor 12th Street', 'Then say where it is going.');
      await d.show('input[name="size"][value="small"]', 'Choose how big it is: small, up to 5 kilos; medium, up to 20; or large, up to 50. Only couriers whose vehicle can carry it are asked.', 3600);
      await d.type('#send-what', 'A pair of shoes in a box', 'Say what you are sending.');
      await d.type('#send-value', '5000', 'Say what it is worth, in Liberian dollars. Deliveries carry things worth up to two hundred US dollars.');
      await d.type('#send-rname', 'Ama Kollie', 'Type the name of the person receiving it.');
      await d.type('#send-rphone', '+231 77 123 4567', 'And their phone number, so the courier can call them.');
      await d.tap('#send-ragreed', 'Tick the box to confirm they agreed to you sharing their number.');
      await d.show('input[name="payment"][value="app"]', 'Choose how you pay. In the app, Trothen holds the money until the parcel is handed over. Where cash is on, you or the receiver can pay the courier in cash.', 4600);
      await d.tap('summary:has-text("What couriers can")', 'Open the list of things couriers can\'t carry, and read it.');
      await d.tap('#send-agree', 'Tick the box to confirm your parcel is nothing on that list.');
      await d.tap('#send-quote-btn', 'Tap See the price.');
      await d.show('#send-quote', 'You see the price in Liberian dollars, what you pay now, and how far away the nearest courier is.', 3800);
      await d.tap('#send-quote button:has-text("Request delivery")', 'Tap Request delivery. The nearest courier is asked first. If they can\'t take it, Trothen asks the next one, at the same price.');
      await d.show('.send-steps', 'You follow each step here: requested, accepted, collected and delivered, each with its time.', 3600);
      await d.say('You also see a four-digit code. Send it to the receiver. Trothen also texts it to them. The courier hands the parcel over only for that code.', 4400);
      await d.say('The courier takes a photo when they collect it, and again at drop-off. You can see both, and follow each step in Delivery.', 3800);
      await d.say('For a shopping run, write your list and the most the courier may spend. The courier adds a photo of the receipt, and you get back what was not spent.', 4600);
    },
  },
  {
    key: 'sharedrides', group: 'public', topic: 'Rides', as: 'u_keisha', title: 'Give shared rides', tagline: 'Set the route you run, the free seats and the price of a seat',
    start: () => apiFetch('DELETE', '/rides/driver/shared').catch(() => {}).then(() => selectProviderSection('overview')), // each recording starts with shared rides off
    async steps(d) {
      await d.say('In this video, you will give shared rides, like a shared taxi: you set the route you run, your free seats, and the price of a seat.', 4000);
      await open(d, 'rides', 'Rides');
      await d.say('Set yourself Available first. Shared rides are for kekes, cars and vans: a motorbike carries one rider.', 3400);
      await d.scrollTo('#rd-shared');
      await d.show('#rd-shared', 'This is the Shared rides card. It is off until you switch it on.', 3000);
      await d.chapter('Where you run');
      await d.run(() => { JOB_PIN.sharedfrom = { latitude: 6.3150, longitude: -10.8070, source: 'place' }; renderJobPin('sharedfrom'); });
      await d.type('#sharedfrom-name', 'Broad Street', 'Where your run starts. Search for the place, or choose it on a map. Leave it empty to start where you are now.');
      await d.tap('button:has-text("Add a place on the way")', 'Tap Add a place on the way, for each big place you pass through. Up to three. Then the route follows your road.');
      await d.run(() => { JOB_PIN.sharedvia1 = { latitude: 6.3007, longitude: -10.7969, source: 'place' }; renderJobPin('sharedvia1'); });
      await d.type('#sharedvia1-name', 'ELWA Junction', 'Name it the way riders know it.');
      await d.run(() => { JOB_PIN.sharedto = { latitude: 6.2785, longitude: -10.7505, source: 'place' }; renderJobPin('sharedto'); });
      await d.type('#sharedto-name', 'Red Light', 'Then where your run ends.');
      await d.scrollTo('#rd-shared-runmap');
      await d.show('#rd-shared-runmap', 'The map shows your whole run, from start to end.', 3000);
      await d.tap('#rd-shared-back', 'If you drive back the same way, tick I run back the same way. Riders going back can book too.');
      await d.chapter('Seats and price');
      await d.show('#rd-shared-seats', 'Choose how many seats are free. Never more than your vehicle has.', 3000);
      await d.type('#rd-shared-price', '250', 'Type the price of one seat, in Liberian dollars. It must be at least a short trip, and no more than a whole private ride.');
      await d.tap('button:has-text("Switch on shared rides")', 'Tap Switch on shared rides.');
      await d.say('Now riders whose pick-up and drop-off are both on your route, in your direction, see your trip and book seats.', 3800);
      await d.say('Each request comes with a countdown. Accept or decline each one. Each rider has their own PIN and payment.', 3600);
      await d.say('While shared rides are on, you get no private ride requests.', 2800);
      await d.say('Tap Change the run, seats or price at any time. Riders already booked carry on.', 3200);
      await d.say('Switch off when you finish. Shared rides also switch off by themselves after four hours, or when you go offline. Next time, tap Use it, to run the same route again.', 4600);
    },
  },
  {
    key: 'market', group: 'public', topic: 'Market', as: 'u_jordan', title: 'Find and buy in the Market', tagline: 'Search, check the details and buy with protection',
    start: () => goToCustomerDashboard('overview'),
    async steps(d) {
      await d.say('In this video, you will find something in the Market, check it carefully, and buy it safely.', 3000);
      await open(d, 'market', 'Market');
      await d.say('The Market has goods from stores on Trothen, and things people sell themselves.', 2800);
      await d.type('#mk-q', '128gb', 'Type what you are looking for. You can search for details too, for example 128 gigabytes, or a brand.');
      await d.tap('button.btn-sm-primary:has-text("Search")', 'Tap Search.');
      await d.say('Each card shows the price, the condition, and the main details. Compare a few before you choose.', 3000);
      await d.tap('.mk-card[data-id="good_phone"]', 'Tap a good to see everything about it.');
      await d.say('Look at all the photos. They should show the real item, not a picture from the internet.', 3000);
      await d.scrollTo('#gp-specs');
      await d.show('#gp-specs', 'Read the details: storage, memory, network, warranty, and more. Make sure it is what you need.', 3600);
      await d.say('Not sure about something? Message the seller before you buy. Never send money outside Trothen.', 3200);
      await d.tap('#gp-add', 'When you are happy, tap Add to cart.');
      await d.say('Then pay from your cart. Your payment is held by Trothen until you have the goods in your hands.', 3400);
      await d.say('If the goods do not arrive, or are not as described, tap Report a Problem on the order, and we help you get your money back.', 3800);
    },
  },
  {
    key: 'cart', group: 'public', topic: 'Market', as: 'u_jordan', title: 'Your cart and checkout', tagline: 'One cart for every store, with the total before you pay',
    start: () => goToCustomerDashboard('overview'),
    async steps(d) {
      await d.say('In this video, you will use your cart: add goods, check them, and pay for them, with the delivery.', 3200);
      await open(d, 'market', 'Market');
      await d.tap('.mk-card[data-id="good_cement"] .mk-cart-btn', 'Tap the cart button next to the price of any good to add it. You can add goods from different stores to the same cart.');
      await open(d, 'cart', 'Cart');
      await d.show('#cart-section-body', 'Here is everything in your cart, grouped by store, with the price of each good.', 3200);
      await d.say('Change the quantity if you need more than one. Or tap Save for later, to keep a good without buying it now.', 3400);
      await d.say('At checkout, choose how to get your goods: collect them from the store, or have a driver bring them.', 3200);
      await d.say('If a driver brings them, you see the delivery price before you pay. For heavy goods, like cement, only a vehicle that can carry them is offered.', 3800);
      await d.say('You see the full total, with every fee, before you pay. Nothing is added afterwards.', 3000);
      await d.say('When the driver arrives, check the goods, then give them your code. Only then is the store paid.', 3200);
    },
  },
  {
    key: 'sell', group: 'public', topic: 'Market', as: 'u_jordan', title: 'Sell an item', tagline: 'Put something on sale in the Market, safely',
    start: () => goToCustomerDashboard('overview'),
    async steps(d) {
      await d.say('In this video, you will sell something of your own in the Market, safely.', 2800);
      await open(d, 'market', 'Market');
      await d.tap('button[data-mtab="sell"]', 'Tap Sell, at the top of the Market.');
      await d.tap('button:has-text("Sell an item")', 'Tap Sell an item.');
      await d.type('#mkf-title', 'Bosch drill, 650 W, with case', 'Give it a clear title: what it is, the brand, and the most important detail.');
      await d.choose('#mkf-cat', 'Tools & Equipment', 'Choose the category. The details buyers look for in that category then appear below.');
      await d.choose('#mkf-cond', 'like_new', 'Choose the condition honestly: new, like new, good, or used. Buyers can return goods that are not as described.');
      await d.type('#mkf-price', '45', 'Type your price. Look at similar items in the Market first, to choose a fair price.');
      await d.say('Fill in the details below, like the brand and the power. Listings with details sell faster.', 3000);
      await d.tap('#mkf-owns', 'Confirm that the item is yours to sell. Selling stolen goods is against the law, and the account is closed.');
      await d.show('#mkf-save', 'Add clear photos of the real item, from a few sides. Then tap Put it on sale.', 3200);
      await d.say('Some listings are checked by our team before they appear. That keeps the Market safe for everyone.', 3200);
      await d.say('Buyers pay through Trothen, so you are always paid. Never accept money outside the app.', 3000);
    },
  },
  {
    key: 'messages', group: 'public', topic: 'Customers', as: 'u_jordan', title: 'Messages and calls', tagline: 'Talk to a pro, a seller or a driver without sharing your number',
    start: () => goToCustomerDashboard('overview'),
    async steps(d) {
      await d.say('In this video, you will send a message, a voice message, and make a call, all inside Trothen.', 3000);
      await open(d, 'messages', 'Messages');
      await d.say('Each conversation is with one pro, seller or driver. The newest are at the top.', 2800);
      await d.tap('button.chat-item:has-text("Marcus")', 'Tap a conversation to open it.');
      await d.type('#msg-input', 'Hello, can you come tomorrow at 10:00 in the morning?', 'Type your message in the box at the bottom.');
      await d.tap('button[onclick="sendRealMessage()"]', 'Tap Send.');
      await d.show('#msg-mic', 'Rather talk? Hold the microphone to record a voice message, then let go to send it.', 3200);
      await d.show('button[onclick^="startCall"]', 'You can also call, or make a video call, from the top of the conversation.', 3000);
      await d.say('Nobody sees your phone number. Keep your talks in Trothen: if there is a disagreement later, we can help, because we can see what was agreed.', 3800);
      await d.say('If someone is rude, or asks you to pay outside Trothen, report them from the conversation.', 3000);
    },
  },
  {
    key: 'privacy', group: 'public', topic: 'Getting started', as: 'u_jordan', title: 'Your account, settings and data', tagline: 'Your details, password, sounds, your data, or closing your account',
    start: () => goToCustomerDashboard('overview'),
    async steps(d) {
      await d.say('In this video, you will look after your account: your details, your password, and your data.', 3000);
      await open(d, 'settings', 'Settings');
      await d.show('#set-cust-name', 'At the top are your details: your name, email, phone and address. Change any of them, then tap Save Changes.', 3400);
      await d.show('#set-cust-country', 'Moving? Change your country, county and city here, so we show you pros near you.', 3000);
      await d.show('#cust-pw-current', 'To change your password, type your current password, then your new password twice.', 3000);
      await d.show('button:has-text("Sign out of all devices")', 'Lost your phone, or think someone knows your password? Tap Sign out of all devices. Then sign in again on your own phone.', 3800);
      await d.show('#cs-calls', 'Choose whether people can call you in the app, and at what times.', 2800);
      await d.show('#cs-ring', 'Choose your ringtone and your message sound. Tap Play to hear them.', 2800);
      await d.show('#my-data-download-btn', 'Tap Download a copy of my data to get everything Trothen holds about you, in one file.', 3200);
      await d.show('button:has-text("Close my account")', 'And if you ever want to leave, you can close your account here. Your personal data is then removed.', 3400);
    },
  },
  // ── v181: rentals (places to stay) ──────────────────────────────────
  {
    key: 'rentals', group: 'public', topic: 'Rentals', as: 'u_jordan', title: 'Book a place to stay', tagline: 'A room for a few nights, or a home by the month, paid safely',
    start: () => goToCustomerDashboard('overview'),
    async steps(d) {
      await d.say('In this video, you will find a place to stay, check it, and see the full price before you book.', 3200);
      await open(d, 'market', 'Market');
      await d.tap('button[data-mtab="rentals"]', 'At the top of the Market, tap Rentals.');
      await d.show('button[data-rmode="monthly"]', 'Choose Stays by the night for a short visit, or Homes by the month to rent a home.', 3200);
      await d.type('#rt-q', 'Sinkor', 'Type the area you want, for example Sinkor.');
      await d.show('#rt-guests', 'Choose your dates and how many people are coming.', 2600);
      await d.tap('button[onclick="rentalsSearch()"]', 'Tap Search.');
      await d.show('.rt-card', 'Each place shows its photos, its kind, how many people it takes, the price in US dollars and Liberian dollars, and its rating.', 3800);
      await d.tap('.rt-card', 'Tap a place to open it.');
      await d.show('#rtp-photos', 'Look at all the photos, and read the description: what the place has, and the house rules.', 3600);
      await d.say('You see the area, but not the exact address. The address is shared only when the host accepts your booking.', 3600);
      await d.scrollTo('#rtp-book');
      await d.show('#rtp-book .rt-cal', 'The calendar shows the free days. Days already taken are crossed out.', 3000);
      await d.tap('#rtp-book button[aria-label="Next month"]', 'Tap the arrow to see the next month.');
      await d.tap(d.page.locator('#rtp-book .rt-day:not([disabled])').nth(9), 'Tap the day you arrive.');
      await d.tap(d.page.locator('#rtp-book .rt-day:not([disabled])').nth(12), 'Then tap the day you leave.');
      await d.show('#rtp-quote', 'The price appears straight away: the nights, the cleaning fee, Trothen\'s service fee, and the total.', 3800);
      await d.show('#rtp-go', 'Read the cancellation rule. Then tap Request to book, and pay.', 3200);
      await d.say('Your money is held by Trothen. The host has 24 hours to accept. If they say no, or do not answer, you get everything back.', 4000);
      await d.say('The host is paid 24 hours after you check in. If the place is not as described, tap Report a problem in My trips before then.', 4000);
      await d.say('Never pay a host outside Trothen. Outside Trothen, your money is not protected.', 3000);
    },
  },
  {
    key: 'hosting', group: 'public', topic: 'Rentals', as: 'u_marcus', title: 'Rent out your place', tagline: 'List your place, answer guests, and get paid',
    start: () => selectProviderSection('overview'),
    async steps(d) {
      await d.say('In this video, you will list a place to rent out: a room or an apartment by the night, or a home by the month.', 3400);
      await open(d, 'market', 'Market');
      await d.tap('button[data-mtab="rentals"]', 'At the top of the Market, tap Rentals.');
      await d.tap('button[onclick="drawRentals(\'hosting\')"]', 'Tap Hosting. Your places and your guests\' requests are here.');
      await d.show('.rt-mine', 'Each of your places is listed, with whether guests can see it. You can pause it, edit it, or close days in its calendar.', 3800);
      await d.tap('button[onclick="rentalsEdit()"]', 'To add a place, tap List a place.');
      await d.type('#rf-title', 'Room with a balcony in Paynesville', 'Give it a clear title: the kind of place, and the area.');
      await d.choose('#rf-type', 'room', 'Choose the kind of place: an apartment, a house, a room in a home, a studio, a guesthouse, or a duplex.');
      await d.show('#rf-bed', 'Say how many bedrooms and bathrooms, and how many guests it takes.', 3000);
      await d.scrollTo('#rf-addr');
      await d.show('#rf-addr', 'Type the full address. Guests see it only after you accept them.', 3000);
      await d.scrollTo('#rf-photos');
      await d.show('#rf-photos', 'Add 3 to 12 real photos of the place, in daylight: the outside, each room, the bathroom and the kitchen.', 3600);
      await d.scrollTo('#rf-stay');
      await d.show('#rf-stay', 'Choose by the night, by the month, or both. Add your price, any cleaning fee, and a cancellation rule.', 3600);
      await d.scrollTo('#rf-own');
      await d.show('#rf-own', 'Tick the declaration: you own the place, or have the owner\'s written permission, and you take payment only through Trothen.', 4000);
      await d.say('Then tap Send to the Trothen team to check. The team checks every new place before guests can see it.', 3400);
      await d.say('When a guest books, you have 24 hours to accept. You are paid 24 hours after they check in, less Trothen\'s host fee.', 3800);
    },
  },
  // ── for pros ────────────────────────────────────────────────────────
  {
    key: 'stores', group: 'public', topic: 'Pros', audience: 'provider', as: 'u_james', title: 'Add a good to your store', tagline: 'Photos, price, details and sizes, the way buyers want them',
    start: () => selectProviderSection('overview'),
    async steps(d) {
      await d.say('In this video, you will add a good to your store, with everything buyers want to know.', 3000);
      await open(d, 'store', 'My Store');
      await d.say('This is your store. Your goods are listed here, with their stock and their orders.', 2800);
      await d.tap('button:has-text("+ Add a good")', 'Tap Add a good.');
      await d.type('#gf-name', 'Tecno Spark 20, 256 GB, Blue', 'Give it a clear name: what it is, the model, and the colour. Buyers search for these words.');
      await d.choose('#gf-currency', 'LRD', 'Choose the currency: Liberian dollars or US dollars.');
      await d.type('#gf-price', '26000', 'Type your price.');
      await d.files('#gf-add-photo', '#gf-file', await demoPhoto('spark', '#2E8C6F', 'Tecno Spark 20'), 'Add photos of the real good: up to four, on a plain background, in good light.');
      await d.choose('#gf-mcat', 'Phones & Tablets', 'Choose the Market category. The details for that kind of good then appear.');
      await d.choose('#gf-spec-storage', '256 GB', 'Fill in the details buyers look for. For a phone: the storage,');
      await d.choose('#gf-spec-sim', 'Dual SIM', 'the SIM,');
      await d.choose('#gf-spec-locked', 'Unlocked (any network)', 'and whether it works on any network.');
      await d.say('For clothes and shoes, you can add sizes and a size chart. For building materials, the size, the length or the bag weight.', 3600);
      await d.say('Be accurate. Faulty, wrong or not-as-described goods can always be returned within your return days, and the buyer is refunded.', 3200);
      await d.show('#gf-save', 'When everything is right, tap Save.', 2400);
      await d.say('A store manager checks every new good before buyers can see it, usually within a day. You are told when it is approved.', 3600);
    },
  },
  {
    key: 'deliveries', group: 'public', topic: 'Delivery', audience: 'provider', as: 'u_james', title: 'Deliver for Trothen', tagline: 'Parcels, shopping runs and store orders: your vehicle, your range, your fares',
    start: () => selectProviderSection('overview'),
    async steps(d) {
      await d.say('In this video, you will set yourself up as a courier, and carry parcels, shopping runs and store orders.', 3200);
      await open(d, 'deliveries', 'Deliveries');
      await d.show('.delivery-job:has-text("Small parcel")', 'Requests come here. You see what it is, where to collect it, where it is going, how it is paid, and what you earn.', 4200);
      await d.say('You have ten minutes to accept. If you can\'t take it, tap Decline, and Trothen offers it to the next courier.', 3400);
      await d.choose('#dr-vehicle', 'motorbike', 'Choose what you deliver with: a motorbike, a keke, a car, a van, or a truck.');
      await d.type('#dr-max', '12', 'Choose the longest trip you will take, in kilometres.');
      await d.say('You are only offered what your vehicle can carry. Large things go to kekes, cars and vans.', 3000);
      await d.tap('button[onclick="saveDriverRates()"]', 'Tap Save.');
      await d.say('At pick-up, take a photo of the parcel. At the door, ask the receiver for their four-digit code, and take another photo.', 3800);
      await d.say('With the right code, the delivery is complete and you are paid. On a cash delivery, Trothen\'s commission comes from your tokens when you accept.', 4000);
      await d.say('On a shopping run, buy what is on the list, at no more than the budget. Add a photo of the receipt and what you spent. You get it back, with your price, at the door.', 4800);
    },
  },
  {
    key: 'business', group: 'public', topic: 'Pros', audience: 'provider', as: 'u_james', title: 'Business tools', tagline: 'Expenses, quotes and invoices for your work',
    start: () => selectProviderSection('overview'),
    async steps(d) {
      await d.say('In this video, you will use the business tools, to keep your records and send quotes and invoices.', 3200);
      await open(d, 'business', 'Business Tools');
      await d.tap('button[onclick="loadBusiness(\'expenses\')"]', 'Tap Expenses.');
      await d.show('button:has-text("+ Add an expense")', 'Add each thing you spend for your work, like materials or fuel, with a photo of the receipt.', 3400);
      await d.say('At the end of the month, you see what you earned, what you spent, and what is left. It helps with your taxes too.', 3400);
      await d.tap('button[onclick="loadBusiness(\'quotes\')"]', 'Tap Quotes and estimates.');
      await d.say('Write a quote for a customer: each part of the work, and its price. The customer sees it in their account.', 3400);
      await d.say('When the customer agrees, turn the quote into an invoice with one tap. The customer pays it through Trothen.', 3400);
      await d.say('Every quote and invoice can be downloaded as a PDF, with your name on it.', 2800);
    },
  },
  // ── for the team only (Admin → Help videos) ──────────────────────────
].concat(require('./flows-admin'), require('./flows-admin-2')); // v185: the detailed Admin videos
