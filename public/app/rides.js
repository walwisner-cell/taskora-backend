/* Trothen passenger rides (v111, Liberia first).
   Loaded after trothen.js. Adds a "Rides" page for riders, drivers and admins.
   Everything here talks to /api/rides/* (see src/routes/rides.routes.js). */
(function () {
  'use strict';
  const R = { cfg: null, drv: null, list: [], poll: null, hb: null, track: null, quote: null, over: null };
  const money = (n) => '$' + Number(n || 0).toFixed(2);
  const e = (s) => escapeHtml(String(s == null ? '' : s));
  const el = (id) => document.getElementById(id);
  const body = () => el('rides-body');
  // v165: distances in the unit the person's country uses (miles in Liberia, the US and the UK), as everywhere else in Trothen
  const km = (x) => (x == null ? '' : (typeof kmWords === 'function' ? kmWords(Number(x)) : x + ' km'));
  const mi = () => typeof usesMiles === 'function' && usesMiles();
  const PER = 1.609344; // km in a mile
  // v142: a ride fare in local money (L$) with the US$ amount, when Trothen set the fare in L$; cash is paid in L$
  const fareL = (r, usd) => (r && r.local && r.local.per > 0 ? `${r.local.symbol}${Math.round(usd / r.local.per).toLocaleString()} (${money(usd)})` : money(usd));
  const when = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const STATUS_WORDS = { pending_agreement: 'Agreeing the fare', awaiting_payment: 'Waiting for payment', pending_provider_confirmation: 'Waiting for the driver to answer', active: 'Confirmed', completed: 'Finished', cancelled: 'Cancelled', declined: 'The driver said no', expired: 'No answer, refunded' };

  function section(title, sub) {
    return `<div class="dash-header"><div><div class="dash-title">${e(tr(title))}</div><div class="dash-sub">${e(tr(sub))}</div></div></div><div id="rides-body"><div class="panel">${e(tr('Loading…'))}</div></div>`;
  }
  // Every map in the app (job pin, trip view, handover, ride tracking) uses the
  // tile provider set by MAP_TILE_URL on the server, so changing provider never
  // needs a code change. Without that setting nothing is altered.
  (function patchTiles() {
    return; // v148: maps.js now sets the provider for every map (from /api/geo/map-config)
    const orig = window.loadLeaflet; if (typeof orig !== 'function') return;
    window.loadLeaflet = async function () {
      const ok = await orig.apply(this, arguments);
      try {
        if (ok && window.L && window.L.tileLayer && !window.L.tileLayer.__trothen) {
          const cfg = R.cfg || await loadConfig();
          const real = window.L.tileLayer;
          const wrapped = function (url, opts) {
            if (cfg && cfg.tileUrl && /tile\.openstreetmap\.org/.test(String(url)) && !/tile\.openstreetmap\.org/.test(cfg.tileUrl)) { url = cfg.tileUrl; opts = Object.assign({}, opts, { attribution: cfg.tileAttribution || (opts && opts.attribution) }); }
            return real.call(window.L, url, opts);
          };
          wrapped.__trothen = true; Object.keys(real).forEach(k => { wrapped[k] = real[k]; });
          window.L.tileLayer = wrapped;
        }
      } catch (e) { /* the default map still works */ }
      return ok;
    };
  })();
  async function loadConfig() { try { R.cfg = await apiFetch('GET', '/rides/config'); } catch (x) { R.cfg = null; } return R.cfg; }

  // ── menus ────────────────────────────────────────────────────────────
  function addNav(items, afterKey, item) {
    if (items.some(i => i.key === item.key)) return;
    const at = items.findIndex(i => i.key === afterKey);
    items.splice(at === -1 ? items.length : at + 1, 0, item);
  }
  let menuFor = null, menuTries = 0;
  async function checkRidesMenu() {
    if (!BACKEND_AVAILABLE || !AUTH.user || menuFor === AUTH.user.id + AUTH.user.role) return;
    const role = AUTH.user.role;
    if (role !== 'customer' && role !== 'provider') return;
    const cfg = await loadConfig();
    // v196: Walter: "cant see the ride". If the settings could not be loaded at that moment (a deploy
    // switching over, a weak connection), the Rides menu was simply left out until the next page load.
    // Now it asks again a few times, a few seconds apart.
    if (!cfg) { menuTries = (menuTries || 0) + 1; if (menuTries <= 6) setTimeout(checkRidesMenu, 4000 * menuTries); return; }
    menuTries = 0;
    if (!cfg.availableHere) return;
    menuFor = AUTH.user.id + role;
    if (role === 'customer') { addNav(CUSTOMER_NAV_ITEMS, 'bookings', { key: 'rides', label: 'Rides', icon: '🛵' }); rerenderNav('customer-nav', CUSTOMER_NAV_ITEMS, 'selectCustomerSection'); }
    else { addNav(PROVIDER_NAV_ITEMS, 'contracts', { key: 'rides', label: 'Rides', icon: '🛵' }); rerenderNav('provider-nav', PROVIDER_NAV_ITEMS, 'selectProviderSection'); inviteDriver(); }
  }
  // v114: a pro who has not applied (or has not finished) is invited to give rides. The sign-up box "I also want to
  // give rides" sends them straight to the application the first time they sign in.
  function inviteCard(st) {
    const word = st === 'rejected' ? 'Your driver application was not approved. Open Rides to see why.' : st === 'draft' ? 'Your driver application isn\'t finished. Complete it and submit it for review.' : 'Earn more by giving rides. You need a driver\'s license and a vehicle, and your documents are checked before you start.';
    return `<div class="panel" id="rides-invite" style="border-left:4px solid var(--gold,#C9A227);display:flex;gap:12px;align-items:center;flex-wrap:wrap;"><div style="flex:1;min-width:220px;"><div class="panel-title" style="margin-bottom:4px;">🛵 ${e(tr('Give rides'))}</div><div style="font-size:14px;color:var(--slate);">${e(tr(word))}</div></div><button class="btn-sm btn-sm-primary" onclick="selectProviderSection('rides')">${e(tr(st === 'draft' || st === 'rejected' ? 'Open Rides' : 'Learn More'))}</button></div>`;
  }
  async function inviteDriver() {
    let d; try { d = await apiFetch('GET', '/rides/driver/me'); } catch (x) { return; }
    if (!d || !d.availableHere || !['none', 'draft', 'rejected'].includes(d.status)) return;
    R.invite = d.status;
    let want = false; try { want = localStorage.getItem('trothen_want_rides') === '1'; if (want) localStorage.removeItem('trothen_want_rides'); } catch (x) { /* no storage: just show the card */ }
    if (want) return setTimeout(() => selectProviderSection('rides'), 400);
    const m = el('provider-main'), act = document.querySelector('#provider-nav .dash-nav-item.active');
    if (m && !el('rides-invite') && act && /overview/i.test(act.textContent)) { const after = el('rd-card') || m.querySelector('.dash-header'); if (after) after.insertAdjacentHTML('afterend', inviteCard(d.status)); else m.insertAdjacentHTML('afterbegin', inviteCard(d.status)); }
  }
  // v198: the menu remembers which page is open. Opening Rides before its menu item was added (from
  // the home page, or a notification) used to leave "Home" marked in the menu and the bottom bar, and
  // Home's "Watch how it works" stayed on Rides beside its own.
  if (typeof renderDashNav === 'function' && !renderDashNav.__cur) {
    const baseNav = renderDashNav;
    renderDashNav = function (id, items, key) { const b = document.getElementById(id); if (b && key) b.dataset.cur = key; return baseNav.apply(this, arguments); };
    renderDashNav.__cur = true; window.renderDashNav = renderDashNav;
  }
  function rerenderNav(id, items, fn) {
    const box = el(id); if (!box) return;
    const act = box.querySelector('.dash-nav-item.active');
    const it = items.find(i => i.key === box.dataset.cur) || (act && items.find(i => act.textContent.includes(i.label))) || items[0];
    renderDashNav(id, items, it.key, fn);
  }
  CUSTOMER_SECTIONS.rides = () => section('Rides', 'Get a safe ride from a verified driver');
  PROVIDER_SECTIONS.rides = () => section('Rides', 'Give rides to passengers, or book a ride for yourself');
  { const f = PROVIDER_SECTIONS.overview; PROVIDER_SECTIONS.overview = function () { const h = f.apply(this, arguments); if (!R.invite) return h; const at = h.indexOf('<div id="provider-promotions-banner">'); return at > 0 ? h.slice(0, at) + inviteCard(R.invite) + h.slice(at) : inviteCard(R.invite) + h; }; }
  if (typeof ADMIN_SECTIONS !== 'undefined') ADMIN_SECTIONS.rides = () => section('Rides', 'Drivers, safety alerts and where rides are on');

  { const f = selectCustomerSection; selectCustomerSection = function (key) { stopTimers(); const r = f.apply(this, arguments); if (key === 'rides') loadRiderPage(); return r; }; }
  { const f = selectProviderSection; selectProviderSection = function (key) { stopTimers(); const r = f.apply(this, arguments); if (key === 'rides') (R.mode === 'ride' ? loadRiderPage : loadDriverPage)(); return r; }; }
  // v166: Walter: "how do I book a driver, because he is a pro also". A pro can book
  // rides too, from the same account (as Uber drivers ride with theirs): two tabs.
  R.mode = 'drive';
  const isPro = () => !!(AUTH.user && AUTH.user.role === 'provider');
  function modeTabs() {
    if (!isPro()) return '';
    const b = (m, label) => `<button type="button" class="btn-sm ${R.mode === m ? 'btn-sm-primary' : 'btn-sm-outline'}" aria-pressed="${R.mode === m}" onclick="ridesMode('${m}')">${e(tr(label))}</button>`;
    return `<div role="group" aria-label="${e(tr('Rides'))}" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">${b('drive', 'Give rides')}${b('ride', 'Book a ride')}</div>`;
  }
  window.ridesMode = function (m) { R.mode = m === 'ride' ? 'ride' : 'drive'; stopTimers(); (R.mode === 'ride' ? loadRiderPage : loadDriverPage)(); };
  window.ridesReload = function () { (isPro() && R.mode !== 'ride' ? loadDriverPage : loadRiderPage)(); };
  { const f = selectAdminSection; selectAdminSection = function (key) { stopTimers(); const r = f.apply(this, arguments); if (key === 'rides') loadAdminRides(); return r; }; }
  { const f = getAdminNavItems; getAdminNavItems = function () { const items = f.apply(this, arguments).slice(); const u = AUTH.user || {}; if (!u.adminDepartment || ['verification', 'customer_service'].includes(u.adminDepartment)) addNav(items, 'stores', { key: 'rides', label: 'Rides', icon: '🛵' }); return items; }; }
  // The dashboards are started through a saved reference, so hook the sidebar update every start-up calls by name.
  { const f = updateCustomerSidebar; updateCustomerSidebar = function () { const r = f.apply(this, arguments); checkRidesMenu(); return r; }; }
  { const f = updateProviderSidebar; updateProviderSidebar = function () { const r = f.apply(this, arguments); checkRidesMenu(); return r; }; }

  // v125: live updates (live.js) call this when a ride changes. A rider still choosing a driver isn't disturbed.
  window.ridesRefresh = function () {
    if (!body()) return;
    const role = AUTH.user && AUTH.user.role;
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && String(a.value || '').trim() && body().contains(a)) return; // typing a PIN or a fare: wait
    // v168: a quiet check, redrawn only if something changed. On a weak phone
    // connection the live updates fall back to a check every 10 seconds, and
    // each one used to redraw the whole page and jump it back to the top.
    if (role === 'provider' && R.mode !== 'ride') { if (!R.busy) loadDriverPage({ quiet: true }); }
    else if (role === 'customer' || role === 'provider') {
      const hasOpen = (R.list || []).some(r => ['active', 'pending_provider_confirmation', 'pending_agreement', 'awaiting_payment'].includes(r.status));
      if (hasOpen) { // a rider filling in "Where to?" is never redrawn under them
        loadRiderPage({ quiet: true });
        // v172: the page was just checked, so the 8-second check starts again from now (no two checks back to back)
        if (R.pollKind === 'rider') { clearInterval(R.poll); R.poll = null; R.pollKind = null; startRiderPoll(); }
      }
    }
  };
  function stopTimers() { clearInterval(R.poll); clearInterval(R.hb); clearInterval(R.track); clearInterval(R.openPoll); R.poll = R.hb = R.track = R.openPoll = null; R.pollKind = null; }
  function here() { return new Promise(res => { getBestLocation({ goodEnoughM: 80, maxWaitMs: 8000 }).then(r => res(r && !r.error ? r : null)).catch(() => res(null)); }); }


  // ── RIDE RULES: must be accepted before a first ride or application ───
  async function ensureRules(as) {
    R.rulesAs = as || '';
    let st; try { st = await apiFetch('GET', '/rides/rules' + (as ? '?as=' + as : '')); } catch (x) { showToast(x.message || 'Could not load the rules'); return false; }
    if (st.accepted) return true;
    return new Promise(resolve => {
      window._rulesDone = (yes) => { v105Close('rules-overlay'); resolve(yes); };
      v105Overlay('rules-overlay', `<div class="modal-header"><button class="modal-close" onclick="_rulesDone(false)" aria-label="Close">✕</button><h3>${e(tr('Ride Rules'))}</h3><p>${e(tr('Please read these before you continue.'))}</p></div>
        <div class="modal-body" style="overflow:auto;flex:1 1 auto;min-height:0;"><div style="white-space:pre-wrap;font-size:14.5px;line-height:1.6;">${e(st.text)}</div>
        <label style="display:flex;gap:8px;align-items:flex-start;margin-top:14px;"><input type="checkbox" id="rules-ok" style="margin-top:4px;"/> <span>${e(tr('I have read the Ride Rules and I accept them.'))}</span></label></div>
        <div class="modal-footer" style="display:flex;gap:10px;"><button class="btn-sm btn-sm-outline" style="flex:1;" onclick="_rulesDone(false)">${e(tr('Not now'))}</button><button class="confirm-btn" style="flex:2;" onclick="ridesAcceptRules(${st.version})">${e(tr('Accept and continue'))}</button></div>`, 640);
    });
  }
  window.ridesAcceptRules = async function (version) {
    if (!el('rules-ok') || !el('rules-ok').checked) return showToast(tr('Tick the box to accept'));
    try { await apiFetch('POST', '/rides/rules/accept', { version, as: R.rulesAs || undefined }); window._rulesDone(true); } catch (x) { showToast(x.message || 'Could not save'); }
  };

  // v197: a ride booked without a destination: the rider tells the driver. Shown in words; it has no pin.
  function openDrop(r) { if (r && !r.dropoff) { r.dropoff = { address: tr(r.role === 'driver' ? 'The rider tells you when you arrive' : 'Where you tell the driver'), latitude: null, longitude: null, open: true }; r.openTrip = true; } return r; }
  // ── RIDER ────────────────────────────────────────────────────────────
  // v168: Walter: "it seems to be unstable if you book a ride". While a ride
  // was open, the rider's page checked for news every 8 seconds, and each
  // check started ANOTHER 8-second timer without stopping the one before.
  // The timers doubled every 8 seconds: in one test ride the phone reloaded
  // the ride 3,512 times instead of about 20, redrawing the screen
  // constantly, so taps (like "I arrived safely") were lost and phones
  // slowed down. Now there is only ever one timer; a check doesn't start
  // while another is running; and the screen is only redrawn when something
  // changed, never while she is typing or a window (paying, confirming) is
  // open, and without moving where she has scrolled to.
  async function loadRiderPage(opts) {
    if (!body()) return;
    const quiet = !!(opts && opts.quiet);
    if (R.riderLoading) { if (!quiet) R.riderAgain = true; return; }
    R.riderLoading = true;
    try {
      let list = [];
      try { list = (await apiFetch('GET', '/rides/mine')).rides.map(openDrop); }
      catch (x) { if (!quiet && body()) body().innerHTML = `<div class="panel">${e(x.message || 'Could not load')}</div>`; return; } // a passing network hiccup leaves the page as it is
      if (!body()) return;
      if (isPro()) list = list.filter(r => r.role === 'rider'); // v166: a pro's own rides as a rider
      R.list = list;
      const open = list.find(r => ['active', 'pending_provider_confirmation', 'pending_agreement', 'awaiting_payment'].includes(r.status)); // v125
      const past = list.filter(r => r !== open);
      const toRate = !open && past.find(r => r.canRate && (R.rateNow === r.id || !rateSkipped(r.id))); // v198: rate the last ride
      const full = modeTabs() + (toRate ? rateCard(toRate) : '') + (open ? riderTrip(open) : riderForm()) + (past.length ? `<div class="panel"><div class="panel-title">${e(tr('Past rides'))}</div>${past.slice(0, 15).map(pastRow).join('')}</div>` : '');
      if (quiet) {
        const a = document.activeElement;
        const typing = a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && body().contains(a);
        const windowOpen = !!document.querySelector('#checkout, #confirm-dialog-modal.open'); // paying or confirming: wait until it's closed
        if (full === R.riderHtml || typing || windowOpen || R.busy) { if (open) startRiderPoll(); else stopTimers(); return; }
        if (!open) { // the ride just ended: show the form again, from the top
          stopRiderLive();
          body().innerHTML = full; R.riderHtml = full; stopTimers(); renderPins(); loadMyPlaces(); return;
        }
      }
      const y = window.scrollY;
      stopRiderLive(); // v171
      body().innerHTML = full; R.riderHtml = full;
      if (quiet) window.scrollTo(0, y);
      if (open) startRiderPoll(); else { stopTimers(); renderPins(); loadMyPlaces(); }
      if (el('rlv-map')) startRiderLive(); // v171: the live map on the rider's screen
      tickClocks(); // v198
      loadRidePhotos(); // v172
    } finally {
      R.riderLoading = false;
      if (R.riderAgain) { R.riderAgain = false; loadRiderPage(); }
    }
  }
  // One timer only, however often the page is drawn.
  function startRiderPoll() {
    if (R.poll && R.pollKind === 'rider') return;
    stopTimers();
    R.pollKind = 'rider';
    R.poll = setInterval(() => { if (!body()) return stopTimers(); loadRiderPage({ quiet: true }); }, 8000);
  }
  function pastRow(r) {
    return `<div style="padding:10px 0;border-top:1px solid var(--border);font-size:14px;"><strong>${e(r.pickup.address)}</strong>${r.pickup.note ? ` <span style="font-size:13px;color:var(--slate);">(📝 ${e(r.pickup.note)})</span>` : ''} → <strong>${e(r.dropoff.address)}</strong><div style="color:var(--slate);">${e(new Date(r.createdAt).toLocaleDateString())} · ${money(r.totalPaid)} · ${e(tr(STATUS_WORDS[r.status] || r.status))}${r.myStars ? ` · <span aria-label="${e(trf('You rated {n} stars', { n: r.myStars }))}">${'★'.repeat(r.myStars)}</span>` : ''}</div>${r.canRate ? `<button type="button" class="btn-sm btn-sm-outline" style="margin-top:6px;" onclick="ridesRateOpen(${jsArg(r.id)})">★ ${e(tr('Rate this ride'))}</button>` : ''}</div>`;
  }
  // v147: the way ride apps in Africa do it: search a landmark by name
  // (Trothen's own list of known places first), or tap Home, Work or a
  // recent place, or use GPS, or choose on a map. Then a note for the driver.
  // v193: Walter, with a ride app's screens: "Can the app look like this". The two places are one
  // box, as in the ride apps: a dot for the pick-up, a square for where you are going, joined by a
  // line. The places you saved and used last are a list under each one, and "Use my location" and
  // "Choose on a map" are small links. Everything the form did before is still here.
  const IC = (d, size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size || 18}" height="${size || 18}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none;vertical-align:-3px;">${d}</svg>`;
  const ICONS = {
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    person: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    pin: '<path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
    map: '<path d="M14.1 5.6a2 2 0 0 0 1.8 0l3.7-1.9A1 1 0 0 1 21 4.6v12.8a1 1 0 0 1-.6.9l-4.5 2.3a2 2 0 0 1-1.8 0l-4.2-2.1a2 2 0 0 0-1.8 0l-3.7 1.9A1 1 0 0 1 3 19.4V6.6a1 1 0 0 1 .6-.9l4.5-2.3a2 2 0 0 1 1.8 0z"/><path d="M15 5.8v15M9 3.2v15"/>',
    star: '<path d="M11.5 2.3a.5.5 0 0 1 1 0l2.3 4.7a2 2 0 0 0 1.6 1.2l5.2.7a.5.5 0 0 1 .3.9l-3.7 3.6a2 2 0 0 0-.6 1.9l.9 5.1a.5.5 0 0 1-.8.6l-4.6-2.4a2 2 0 0 0-2 0l-4.6 2.4a.5.5 0 0 1-.8-.6l.9-5.1a2 2 0 0 0-.6-1.9L2.2 9.8a.5.5 0 0 1 .3-.9l5.2-.8a2 2 0 0 0 1.6-1.1z"/>',
  };
  function rqCss() {
    if (el('rq-css')) return;
    document.head.insertAdjacentHTML('beforeend', `<style id="rq-css">
      .rq{padding:18px 16px;overflow:visible !important;}
      .rq-title{font:700 26px/1.2 var(--font-display,inherit);color:var(--navy,#0F2640);margin:0 0 12px;}
      html.dark .rq-title{color:#E6EDF5;}
      .rq-opts{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px;}
      .rq-chip{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 16px;border-radius:22px;background:var(--offwhite,#F2F4F6);font-weight:600;font-size:15px;border:0;color:inherit;}
      .rq-chip select{border:0;background:transparent;font:inherit;color:inherit;padding:0 2px;cursor:pointer;}
      .rq-box{border:2px solid var(--text,#0E1A26);border-radius:16px;padding:4px 14px 4px 0;margin-bottom:14px;background:var(--card,#fff);}
      .rq-stop{position:relative;padding:8px 0 8px 44px;}
      .rq-stop + .rq-stop{border-top:1px solid var(--border,#C3CCD6);}
      .rq-ic{position:absolute;left:14px;top:22px;width:16px;height:16px;}
      .rq-ic.dot{border-radius:50%;background:var(--text,#0E1A26);box-shadow:inset 0 0 0 5px var(--text,#0E1A26),inset 0 0 0 8px #fff;}
      .rq-ic.sq{background:var(--text,#0E1A26);border-radius:3px;box-shadow:inset 0 0 0 5px var(--text,#0E1A26),inset 0 0 0 8px #fff;}
      .rq-stop.from::after{content:"";position:absolute;left:21px;top:42px;bottom:-24px;width:2px;background:var(--text,#0E1A26);z-index:1;}
      .rq-in{width:100%;border:0;background:transparent;font:500 17px var(--font-body,inherit);color:inherit;padding:10px 0;outline:none;}
      .rq-in:focus-visible{outline:2px solid var(--teal,#1D5FA8);outline-offset:2px;border-radius:6px;}
      .rq-links{display:flex;gap:4px 14px;flex-wrap:wrap;margin:2px 0 4px;}
      .rq-link{display:inline-flex;align-items:center;gap:5px;border:0;background:none;padding:6px 0;font:600 13.5px var(--font-body,inherit);color:var(--teal,#1D5FA8);cursor:pointer;min-height:36px;}
      .rq-sub{width:100%;border:0;border-bottom:1px dashed var(--border,#C3CCD6);background:transparent;font:15px var(--font-body,inherit);color:inherit;padding:8px 0;margin-top:2px;outline:none;}
      .rq-sub:focus{border-bottom-color:var(--teal,#1D5FA8);}
      .rq-in::placeholder{color:#5B6673;opacity:1;}
      .rq-sub::placeholder{color:#6B7480;opacity:1;}
      .rq-lbl{display:block;font-size:13px;font-weight:600;color:var(--slate,#3A4652);margin:10px 0 0;}
      .rq-stop:has(> [id$="-pin-status"]:empty) .rq-extra{display:none;}
      .rq-places{display:block !important;margin-top:4px !important;}
      .rq-places .btn-sm{display:flex !important;width:100%;justify-content:flex-start;gap:12px;border:0 !important;border-bottom:1px solid var(--border,#C3CCD6) !important;border-radius:0 !important;background:none !important;padding:12px 2px !important;font-size:15px !important;font-weight:600;color:inherit !important;text-align:left;min-height:44px;}
      .rq-places .btn-sm:last-child{border-bottom:0 !important;}
      #ride-choose-map .leaflet-top.leaflet-right{top:70px;}
      .rq-pill{position:absolute;top:12px;left:50%;transform:translateX(-50%);z-index:500;max-width:78%;background:#fff;color:#111;border-radius:22px;padding:8px 20px;box-shadow:0 2px 10px rgba(0,0,0,.2);text-align:center;font-size:14px;line-height:1.35;pointer-events:none;}
      .rq-pill div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .rq-pill .to{font-weight:700;font-size:16px;}
      .rq-bar{padding:8px 0 4px;}
      body.has-mtab .rq-bar{position:fixed;left:0;right:0;bottom:calc(64px + env(safe-area-inset-bottom,0px));z-index:900;background:var(--card,#fff);padding:10px 16px;box-shadow:0 -4px 16px rgba(0,0,0,.12);}
      body.has-mtab .ride-choose{padding-bottom:84px;}
      body:has(.modal-overlay.open) .rq-bar, body:has(#track-overlay) .rq-bar{display:none;}
      .ride-opt:not(.on):hover{background:var(--offwhite,#F2F4F6) !important;}
      .rq-drv{border:1px solid var(--border,#C3CCD6);border-radius:14px;padding:14px;margin-bottom:10px;background:var(--card,#fff);}
      .rq-drv-top{display:flex;gap:12px;align-items:center;}
      .rq-drv-face{flex:none;width:44px;height:44px;border-radius:50%;background:var(--teal,#1D5FA8);color:#fff;display:flex;align-items:center;justify-content:center;font:700 16px var(--font-display,inherit);}
      .rq-drv-name{font-weight:700;font-size:16px;color:var(--navy,#0F2640);}
      .rq-drv-name span{font-weight:500;font-size:13.5px;color:var(--slate,#3A4652);margin-left:4px;}
      .rq-drv-sub{font-size:13.5px;color:var(--slate,#3A4652);}
      .rq-drv-veh{flex:none;opacity:.85;}
      .rq-drv-offer{margin-top:10px;}
      .rq-status{display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:14px 16px;border-radius:14px;border:1.5px solid var(--st);background:color-mix(in srgb, var(--st) 7%, #fff);}
      .rq-status-dot{flex:none;width:14px;height:14px;border-radius:50%;background:var(--st);box-shadow:0 0 0 4px color-mix(in srgb, var(--st) 22%, transparent);}
      .rq-status-word{font:700 18px var(--font-display,inherit);color:var(--st);}
      .rq-status-sub{font-size:13.5px;color:var(--slate,#3A4652);}
      .rq-auto{border:2px solid var(--navy,#0F2640);border-radius:16px;padding:16px;margin-bottom:16px;background:var(--card,#fff);}
      .rq-h{font:700 18px var(--font-display,inherit);color:var(--navy,#0F2640);margin:16px 0 10px;}
      .rq-chip.on{background:var(--navy,#0F2640);color:#fff;}
      .rq-chip{cursor:pointer;}
      .rq-go{width:100%;font-size:17px !important;padding:15px !important;border-radius:12px !important;background:var(--navy,#0F2640) !important;}
      .rq-guest{margin:0 0 12px;padding:14px;border-radius:14px;background:var(--offwhite,#F2F4F6);}
      .rq-guest-h{font-weight:700;color:var(--navy,#0F2640);margin-bottom:6px;}
      /* v198: the driver's request card, the rider's waiting card, the rating */
      .rq-req{border-radius:18px;background:var(--card,#fff);border:2px solid var(--navy,#0F2640);box-shadow:0 14px 32px -18px rgba(15,38,64,.45);padding:16px;margin-bottom:16px;}
      .rq-req-top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;}
      .rq-req-kind{font-size:14px;font-weight:700;color:var(--navy,#0F2640);}
      .rq-req-fare{font:800 32px/1.1 var(--font-display,inherit);color:var(--navy,#0F2640);margin-top:2px;}
      .rq-req-usd{font-size:13px;color:var(--slate,#3A4652);}
      .rq-tag{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;font-size:12.5px;font-weight:700;background:#EEF2F6;color:var(--navy,#0F2640);margin:4px 4px 0 0;}
      .rq-tag.cash{background:#FFF1CC;color:#7A5A00;}
      .rq-clock{flex:none;text-align:center;min-width:64px;}
      .rq-clock b{display:block;font:800 22px/1 var(--font-display,inherit);color:var(--navy,#0F2640);font-variant-numeric:tabular-nums;}
      .rq-clock span{font-size:12px;color:var(--slate,#3A4652);}
      .rq-clock.low b{color:#B4472E;}
      .rq-count{height:6px;border-radius:6px;background:#E6EBF0;overflow:hidden;margin:12px 0;}
      .rq-count > i{display:block;height:100%;background:var(--navy,#0F2640);transition:width 1s linear;}
      .rq-count.low > i{background:#B4472E;}
      .rq-route{display:grid;grid-template-columns:14px 1fr;gap:4px 10px;align-items:start;font-size:15px;margin:4px 0 12px;}
      .rq-route .dot{width:12px;height:12px;border-radius:50%;background:#1A73E8;margin-top:5px;}
      .rq-route .sq{width:11px;height:11px;background:#12161F;margin-top:5px;}
      .rq-route small{display:block;color:var(--slate,#3A4652);font-size:13px;}
      .rq-acts{display:grid;grid-template-columns:1fr 1fr;gap:8px;}
      .rq-acts .rq-yes{grid-column:1 / -1;min-height:54px;font-size:17px;font-weight:800;border-radius:12px;border:0;background:#1F7A55;color:#fff;cursor:pointer;}
      .rq-acts .rq-yes:hover{background:#18654A;}
      .rq-acts .btn-sm{min-height:46px;font-size:15px;}
      .rq-hist{font-size:13px;color:var(--slate,#3A4652);margin:-4px 0 10px;}
      .rq-wait{border-radius:18px;background:var(--card,#fff);border:1px solid var(--panel-edge,#DCE3EB);padding:18px 16px;margin-bottom:16px;text-align:center;}
      .rq-pulse{position:relative;width:76px;height:76px;margin:4px auto 10px;}
      .rq-pulse::before,.rq-pulse::after{content:"";position:absolute;inset:0;border-radius:50%;background:#1A73E8;opacity:.18;animation:rqPulse 2s ease-out infinite;}
      .rq-pulse::after{animation-delay:1s;}
      .rq-pulse i{position:absolute;inset:22px;border-radius:50%;background:#1A73E8;border:4px solid #fff;box-shadow:0 2px 8px rgba(26,115,232,.45);}
      @keyframes rqPulse{from{transform:scale(.45);opacity:.35;}to{transform:scale(1.25);opacity:0;}}
      @media (prefers-reduced-motion:reduce){.rq-pulse::before,.rq-pulse::after{animation:none;}.rq-count > i{transition:none;}}
      .rq-wait h3{font:700 21px/1.25 var(--font-display,inherit);color:var(--navy,#0F2640);margin:0 0 4px;}
      .rq-wait p{font-size:14.5px;color:var(--slate,#3A4652);margin:0 0 4px;}
      .rq-wait .rq-count{max-width:320px;margin:12px auto;}
      .rq-wait-who{display:flex;gap:10px;align-items:center;justify-content:center;margin:10px 0;text-align:left;}
      .rq-wait-acts{display:flex;flex-direction:column;gap:8px;max-width:360px;margin:12px auto 0;}
      .rq-wait-acts > *{width:100%;min-height:48px;}
      .rq-rate{border-radius:18px;background:var(--card,#fff);border:2px solid var(--navy,#0F2640);padding:18px 16px;margin-bottom:16px;}
      .rq-stars{display:flex;gap:6px;justify-content:center;margin:10px 0;border:0;padding:0;}
      .rq-stars input{position:absolute;opacity:0;width:1px;height:1px;}
      .rq-stars label{cursor:pointer;width:48px;height:48px;display:flex;align-items:center;justify-content:center;border-radius:12px;color:#C5CDD6;}
      .rq-stars label.on{color:#E0A526;}
      .rq-stars input:focus-visible + label{outline:3px solid #1A73E8;outline-offset:2px;}
      .rq-chips{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:8px 0 12px;}
      .rq-chips button{min-height:40px;padding:0 14px;border-radius:999px;border:1.5px solid #C9D3DE;background:#fff;color:var(--navy,#0F2640);font-size:14px;cursor:pointer;}
      .rq-chips button[aria-pressed="true"]{background:var(--navy,#0F2640);border-color:var(--navy,#0F2640);color:#fff;}
      @media (max-width:520px){.rq-req-fare{font-size:30px;}.rq-acts .rq-yes{min-height:58px;}}
    </style>`);
  }
  function pinBox(prefix, label) {
    const from = prefix === 'ridefrom';
    const dotIc = from || prefix === 'sharedfrom' || /^sharedvia/.test(prefix); // v207
    return `<div class="rq-stop ${dotIc ? 'from' : 'to'}"><span class="rq-ic ${dotIc ? 'dot' : 'sq'}" aria-hidden="true"></span>
      <label class="sr-only" for="${prefix}-q" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);">${e(tr(label))}</label>
      <input class="rq-in" id="${prefix}-q" type="search" autocomplete="off" placeholder="${e(tr(from ? 'Search your pick-up place' : prefix === 'sharedto' ? 'Search where your run ends' : prefix === 'sharedfrom' ? 'Starts where you are now' : /^sharedvia/.test(prefix) ? 'Search a place on the way' : 'Where to? (optional)'))}" oninput="ridesPlaceSearch('${prefix}')"/>
      <div id="${prefix}-hits"></div>
      <div class="rq-links">${from ? `<button type="button" class="rq-link" id="${prefix}-pin-btn" onclick="pinJobLocation('${prefix}')">${IC(ICONS.pin, 16)} ${e(tr('Use my location'))}</button>` : ''}<button type="button" class="rq-link" onclick="openMapPicker('${prefix}')">${IC(ICONS.map, 16)} ${e(tr('Choose on a map'))}</button><button type="button" class="rq-link" onclick="ridesSavePlace('${prefix}')">${IC(ICONS.star, 16)} ${e(tr('Save this place'))}</button></div>
      <div id="${prefix}-pin-status" style="font-size:13.5px;" aria-live="polite"></div>
      <div class="rq-extra">
        <label class="rq-lbl" for="${prefix}-name">${e(tr(from ? 'Name of the pick-up place' : /^shared/.test(prefix) ? 'Name of the place (riders see it)' : 'Name of the place you are going'))}</label>
        <input class="rq-sub" id="${prefix}-name" maxlength="120" placeholder="${e(tr('e.g. Red Light Market'))}"/>
        ${from ? `<label class="rq-lbl" for="ridefrom-note">${e(tr('Note for the driver (optional)'))}</label><input class="rq-sub" id="ridefrom-note" maxlength="140" placeholder="${e(tr('e.g. blue gate, I\'m wearing red'))}"/>` : ''}
      </div>
      <div id="${prefix}-chips" class="rq-places"></div></div>`;
  }
  R.places = null;
  async function loadMyPlaces() {
    try { R.places = await apiFetch('GET', '/places/mine'); } catch (x) { R.places = { saved: [], recent: [] }; }
    for (const prefix of ['ridefrom', 'rideto']) {
      const box = el(prefix + '-chips'); if (!box) continue;
      const chip = (label, p, icon) => `<button type="button" class="btn-sm btn-sm-outline" style="font-size:13px;" onclick='ridesUsePlace(${JSON.stringify(prefix)}, ${JSON.stringify({ name: p.name, latitude: p.latitude, longitude: p.longitude, note: p.note || '' }).replace(/'/g, '&#39;')})'>${icon} ${e(label)}</button>`;
      box.innerHTML = (R.places.saved || []).map(p => chip(p.label, p, /home/i.test(p.label) ? '🏠' : /work|office/i.test(p.label) ? '💼' : '⭐')).join('') + (R.places.recent || []).slice(0, 3).map(p => chip(p.name, p, '🕘')).join('');
    }
  }
  window.ridesUsePlace = function (prefix, p) {
    JOB_PIN[prefix] = { latitude: p.latitude, longitude: p.longitude, accuracyM: null, source: 'place', at: Date.now() };
    const n = el(prefix + '-name'); if (n) n.value = p.name;
    const q = el(prefix + '-q'); if (q) q.value = '';
    const h = el(prefix + '-hits'); if (h) h.innerHTML = '';
    if (prefix === 'ridefrom' && p.note && el('ridefrom-note') && !el('ridefrom-note').value) el('ridefrom-note').value = p.note;
    if (typeof renderJobPin === 'function') renderJobPin(prefix);
  };
  let searchT = null;
  window.ridesPlaceSearch = function (prefix) {
    clearTimeout(searchT);
    searchT = setTimeout(async () => {
      const q = (el(prefix + '-q').value || '').trim(), box = el(prefix + '-hits');
      if (q.length < 2) { box.innerHTML = ''; return; }
      let r = { saved: [], places: [] }, osm = [];
      try { r = await apiFetch('GET', `/places/search?q=${encodeURIComponent(q)}`); } catch (x) {}
      if (!r.places.length && !r.saved.length) { try { osm = ((await apiFetch('GET', `/geo/place-search?q=${encodeURIComponent(q)}`)).places || []).map(p => ({ name: p.name.split(',').slice(0, 2).join(','), latitude: p.latitude, longitude: p.longitude, kind: 'map' })); } catch (x) {} }
      const all = [...r.saved.map(p => ({ ...p, name: p.name, sub: p.label, icon: '⭐' })), ...r.places.map(p => ({ ...p, sub: p.area, icon: '📌' })), ...osm.map(p => ({ ...p, sub: tr('from the map'), icon: '🗺️' }))].slice(0, 8);
      box.innerHTML = all.length ? `<div style="border:1px solid var(--border);border-radius:10px;overflow:hidden;">${all.map(p => `<button type="button" style="display:flex;gap:8px;width:100%;text-align:left;background:var(--white);border:0;border-bottom:1px solid var(--border);padding:9px 12px;cursor:pointer;" onclick='ridesUsePlace(${JSON.stringify(prefix)}, ${JSON.stringify({ name: p.name, latitude: p.latitude, longitude: p.longitude, note: p.note || '' }).replace(/'/g, '&#39;')})'><span>${p.icon}</span><span><strong style="color:var(--navy);">${e(p.name)}</strong>${p.sub ? `<span style="display:block;font-size:12.5px;color:var(--slate);">${e(p.sub)}</span>` : ''}</span></button>`).join('')}</div>`
        : (r.unpinned && r.unpinned.length
          ? `<div style="font-size:13px;color:var(--slate);">${e(tr('Trothen knows this place, but it is not on the map yet:'))} <strong>${e(r.unpinned.map(u => [u.name, u.area].filter(Boolean).join(', ')).join('; '))}</strong>. ${e(tr('Choose it on the map once, or use your location if you are there.'))}</div>`
          : `<div style="font-size:13px;color:var(--slate);">${e(tr('Not found. Use your location or choose it on the map, then type its name.'))}</div>`);
    }, 250);
  };
  window.ridesSavePlace = async function (prefix) {
    const pin = JOB_PIN[prefix]; if (!pin) return showToast(tr('Set the place first: search it, use your location or choose it on the map'));
    const name = (el(prefix + '-name').value || '').trim();
    const label = (R.places && !(R.places.saved || []).some(p => /^home$/i.test(p.label))) ? 'Home' : (name || 'Saved place');
    const box = el(prefix + '-chips');
    if (!el(prefix + '-savelabel')) {
      box.insertAdjacentHTML('afterend', `<div id="${prefix}-saverow" style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap;"><input class="form-input" id="${prefix}-savelabel" maxlength="30" value="${e(label)}" style="max-width:180px;padding:6px 10px;"/><button type="button" class="btn-sm btn-sm-primary" onclick="ridesSavePlaceGo('${prefix}')">${e(tr('Save'))}</button></div>`);
      el(prefix + '-savelabel').focus(); return;
    }
  };
  window.ridesSavePlaceGo = async function (prefix) {
    const pin = JOB_PIN[prefix]; if (!pin) return;
    try {
      await apiFetch('POST', '/places/mine', { label: el(prefix + '-savelabel').value, name: (el(prefix + '-name').value || '').trim(), latitude: pin.latitude, longitude: pin.longitude, note: prefix === 'ridefrom' ? (el('ridefrom-note') || {}).value || '' : '' });
      const row = el(prefix + '-saverow'); if (row) row.remove();
      showToast(tr('Saved. It shows as a button next time.'));
      loadMyPlaces();
    } catch (x) { showToast(x.message || tr('Could not save')); }
  };
  function renderPins() { for (const p of ['ridefrom', 'rideto']) if (typeof renderJobPin === 'function') renderJobPin(p); }
  // v198: booking for someone else
  window.ridesWho = function (v) { const g = el('ride-guest'); if (g) g.hidden = v !== 'other'; if (v === 'other') { const n = el('ride-guest-name'); if (n) n.focus(); } };
  function guestOf() {
    if (((el('ride-who') || {}).value || 'me') !== 'other') return {};
    const name = ((el('ride-guest-name') || {}).value || '').trim(), phone = ((el('ride-guest-phone') || {}).value || '').trim();
    const stop = (id, msg) => { showToast(tr(msg)); const f = el(id); if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); } return null; };
    if (name.length < 2) return stop('ride-guest-name', 'Type the rider\'s name');
    if (!/^\+?\d{7,15}$/.test(phone.replace(/[\s().-]/g, ''))) return stop('ride-guest-phone', 'Type the rider\'s phone number, so the driver can call them');
    if (!(el('ride-guest-ok') || {}).checked) return stop('ride-guest-ok', 'Please confirm the rider agreed');
    return { forOther: { name, phone, agreed: true } };
  }
  function riderForm() {
    if (R.cfg && !R.cfg.availableHere) return `<div class="panel"><div class="ver-note">${e(tr('Rides are not available in your country yet.'))}</div></div>`;
    rqCss();
    return `<div class="panel rq"><h2 class="rq-title">${e(tr('Where to?'))}</h2>
      <div class="rq-opts"><span class="rq-chip">${IC(ICONS.clock)} ${e(tr('Now'))}</span><label class="rq-chip" for="ride-pax">${IC(ICONS.person)} <span>${e(tr('Passengers'))}</span><select id="ride-pax">${[1, 2, 3, 4, 5, 6].map(n => `<option>${n}</option>`).join('')}</select></label>
        <label class="rq-chip" for="ride-who">${IC(ICONS.person)} <span class="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);">${e(tr('Who is riding?'))}</span><select id="ride-who" onchange="ridesWho(this.value)"><option value="me">${e(tr('For me'))}</option><option value="other">${e(tr('For someone else'))}</option></select></label></div>
      <div id="ride-guest" class="rq-guest" hidden>
        <div class="rq-guest-h">${e(tr('Who is riding?'))}</div>
        <label class="rq-lbl" for="ride-guest-name">${e(tr('Rider\'s name'))}</label><input class="rq-sub" id="ride-guest-name" maxlength="60" autocomplete="off" autocapitalize="words" placeholder="${e(tr('e.g. Mary Kollie'))}"/>
        <label class="rq-lbl" for="ride-guest-phone">${e(tr('Rider\'s phone number'))}</label><input class="rq-sub" id="ride-guest-phone" type="tel" inputmode="tel" maxlength="20" autocomplete="off" placeholder="${e(tr('e.g. +231 77 123 4567'))}"/>
        <label style="display:flex;gap:10px;align-items:flex-start;margin-top:10px;font-size:14px;cursor:pointer;"><input type="checkbox" id="ride-guest-ok" style="width:22px;height:22px;flex:none;margin-top:1px;"/><span>${e(tr('They agreed that I book this ride for them, that the driver gets their name and number, and that Trothen texts them the trip details.'))}</span></label>
        <div class="ver-note" style="margin-top:8px;">${e(tr('You pay and the ride stays on your account. You get the PIN and the driver\'s details to send them, and you can follow the trip live.'))}</div>
      </div>
      <div class="rq-box">${pinBox('ridefrom', 'Pick me up at')}${pinBox('rideto', 'Take me to')}</div>
      <button class="confirm-btn rq-go" onclick="ridesFindDrivers()">${e(tr('Find drivers near me'))}</button>
      <div class="ver-note" style="margin-top:10px;">${e(tr('Your money is held safely and is only paid to the driver when you confirm you arrived. You get a 4-digit PIN: give it to the driver only when you have checked the plate number.'))}</div>
      <div id="ride-drivers" style="margin-top:14px;"></div></div>`;
  }
  // v166: take the rider to one pin to set it again: the search box first,
  // as a laptop's "Use my location" is often far off.
  window.ridesFixPin = function (prefix) {
    delete JOB_PIN[prefix]; if (typeof renderJobPin === 'function') renderJobPin(prefix);
    const q = el(prefix + '-q'); if (q) { q.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => q.focus(), 300); }
    const out = el('ride-drivers'); if (out) out.innerHTML = '';
  };
  // v197: Walter: "a customer can just hit find drivers near me and they can see a live map of
  // drivers around them ... book the driver and show location". With no destination: a live map of
  // the drivers who are online near you (each shown to about 300 m, never their exact spot), updated
  // every 10 seconds, and each driver with "Offer a fare". The driver accepts, suggests another fare,
  // or declines; then the ride works as any other (PIN, live tracking, pay in the app or in cash).
  const OPEN_POLL_MS = 10000;
  async function openFetch(a, pax) { return apiFetch('GET', `/rides/drivers?pLat=${a.latitude}&pLng=${a.longitude}&passengers=${pax}`); }
  async function openDrivers(a) {
    if (!(await ensureRules('rider'))) return;
    const out = el('ride-drivers'); if (!out) return;
    out.textContent = tr('Looking for drivers near you…');
    const pax = Number((el('ride-pax') || {}).value) || 1;
    let r; try { r = await openFetch(a, pax); } catch (x) { out.innerHTML = `<div class="ver-note">${e(x.message || tr('Could not find drivers'))}</div>`; return; }
    R.quote = { a, b: null, pax, an: (el('ridefrom-name').value || '').trim() || 'Pickup', bn: null, note: ((el('ridefrom-note') || {}).value || '').trim(), fee: r.feePercent, appPay: r.appPay !== false, payMode: r.payMode };
    R.open = { r, a, pax };
    out.innerHTML = openHTML(r);
    drawOpenMap();
    clearInterval(R.openPoll);
    R.openPoll = setInterval(refreshOpen, OPEN_POLL_MS);
    try { out.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (x) {}
  }
  function driverCard(d, r) {
    const rate = d.rate; // local money per US$
    if (rate) { R.localOf = R.localOf || {}; R.localOf[d.id] = { per: 1 / rate, symbol: d.symbol || '' }; }
    const minWords = rate ? `${d.symbol || ''}${Math.ceil(d.minOffer * rate).toLocaleString()}` : money(d.minOffer);
    const first = String(d.name || '').split(/\s+/)[0];
    return `<div class="rq-drv" data-drv="${e(d.id)}">
      <div class="rq-drv-top"><span class="rq-drv-face" aria-hidden="true">${e((d.initials || first[0] || '?').slice(0, 2))}</span>
        <div style="flex:1;min-width:0;"><div class="rq-drv-name">${e(first)} <span>${d.rating ? '★ ' + e(Number(d.rating).toFixed(1)) : e(tr('New'))}</span></div>
        <div class="rq-drv-sub">${e(tr(VEH_NAME[d.vehicle] || d.vehicle))}${d.make ? ' · ' + e(d.make) : ''} · <span class="rq-eta">${e(d.etaMin)} ${e(tr('min away'))}</span></div></div>
        <span class="rq-drv-veh" aria-hidden="true">${VEH_SVG[d.vehicle] ? SVG(VEH_SVG[d.vehicle], 40) : ''}</span></div>
      <div class="rq-drv-offer"><label class="rq-lbl" for="ride-offer-${e(d.id)}" style="margin:0 0 4px;">${e(tr('Your fare offer'))}${rate ? ' (' + e(d.symbol || '') + ')' : ' (US$)'} · ${e(trf('at least {m}', { m: minWords }))}</label>
        <div style="display:flex;gap:8px;flex-wrap:wrap;"><input class="form-input" type="number" inputmode="decimal" min="1" step="1" id="ride-offer-${e(d.id)}" placeholder="${e(tr('Amount'))}" style="flex:1;min-width:110px;"/>
        ${r.appPay !== false ? `<button type="button" class="btn-sm btn-sm-primary" onclick="ridesOffer(${jsArg(d.id)},'app')">${e(tr('Offer and request'))}</button>` : ''}
        ${d.cashOk ? `<button type="button" class="btn-sm btn-sm-outline" onclick="ridesOffer(${jsArg(d.id)},'cash')">${e(tr('Offer, pay cash'))}</button>` : ''}</div></div>
    </div>`;
  }
  function openHTML(r) {
    rqCss();
    const n = (r.drivers || []).length;
    return `<div class="ride-open">
      <div style="position:relative;"><div id="ride-open-map" style="height:clamp(280px,46vh,460px);border-radius:14px;overflow:hidden;border:1px solid var(--border);background:#E8ECEF;"></div>
        <div class="rq-pill" aria-live="polite"><div class="to" id="ride-open-count">${e(n ? trf(n === 1 ? '{n} driver near you' : '{n} drivers near you', { n }) : tr('No drivers near you right now'))}</div><div style="font-size:12.5px;">${e(tr('Updates every 10 seconds'))}</div></div></div>
      <div class="ver-note" style="margin:10px 0 12px;">${e(tr('You haven\'t said where you are going, so offer a fare. The driver accepts it, or suggests another; then you see them coming. Tell the driver where you are going when they arrive. For a fixed fare instead, add where you are going above.'))}</div>
      <div id="ride-shared">${sharedHTML(r)}</div>
      <div id="ride-auto">${autoPanel(r)}</div>
      ${n ? `<h3 class="rq-h">${e(tr('Or choose a driver yourself'))}</h3>` : ''}
      <div id="ride-open-list">${n ? r.drivers.map(d => driverCard(d, r)).join('') : `<div class="ver-note">${e(tr('No drivers are online near you right now. This map keeps looking, every 10 seconds.'))}</div>`}</div>
    </div>`;
  }
  // v197: Walter: "can this be automatic when the driver is available". One offer, sent to the
  // nearest available driver; if they decline or don't answer in time, Trothen passes it to the next.
  function autoPanel(r) {
    const ds = r.drivers || []; if (!ds.length) return '';
    const rate = ds[0].rate, sym = ds[0].symbol || '';
    const kinds = [...new Set(ds.map(d => d.vehicle))];
    if (R.openVeh && !kinds.includes(R.openVeh)) R.openVeh = null;
    const pool = ds.filter(d => !R.openVeh || d.vehicle === R.openVeh);
    const minUsd = Math.min(...pool.map(d => d.minOffer || 0.25));
    const minWords = rate ? `${sym}${Math.ceil(minUsd * rate).toLocaleString()}` : money(minUsd);
    const chip = (v, label) => `<button type="button" class="rq-chip${(R.openVeh || null) === v ? ' on' : ''}" aria-pressed="${(R.openVeh || null) === v}" onclick="ridesAutoVeh(${v ? jsArg(v) : 'null'})">${label}</button>`;
    const cashAny = pool.some(d => d.cashOk);
    return `<div class="rq-auto">
      <h3 class="rq-h" style="margin-top:0;">${e(tr('Send to the nearest driver'))}</h3>
      <div class="rq-opts" style="margin-bottom:10px;">${chip(null, e(tr('Any vehicle')))}${kinds.map(v => chip(v, `${VEH_SVG[v] ? SVG(VEH_SVG[v], 22) : ''} ${e(tr(VEH_NAME[v] || v))}`)).join('')}</div>
      <label class="rq-lbl" for="ride-auto-offer" style="margin:0 0 4px;">${e(tr('Your fare offer'))}${rate ? ' (' + e(sym) + ')' : ' (US$)'} · ${e(trf('at least {m}', { m: minWords }))}</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap;"><input class="form-input" type="number" inputmode="decimal" min="1" step="1" id="ride-auto-offer" placeholder="${e(tr('Amount'))}" style="flex:1;min-width:110px;"/>
        ${r.appPay !== false ? `<button type="button" class="btn-sm btn-sm-primary" style="min-height:46px;padding:0 18px;" onclick="ridesAuto('app')">${e(tr('Send my offer'))}</button>` : ''}
        ${cashAny ? `<button type="button" class="btn-sm btn-sm-outline" style="min-height:46px;" onclick="ridesAuto('cash')">${e(tr('Send, pay cash'))}</button>` : ''}</div>
      <div class="ver-note" style="margin-top:8px;">${e(tr('Trothen sends your offer to the nearest available driver. If they decline or don\'t answer within a few minutes, it goes to the next nearest driver by itself (up to 5 drivers). You are told at each step.'))}</div>
    </div>`;
  }
  window.ridesAutoVeh = function (v) { R.openVeh = v || null; const box = el('ride-auto'); if (box && R.open) { const keep = (el('ride-auto-offer') || {}).value; box.innerHTML = autoPanel(R.open.r); const i = el('ride-auto-offer'); if (i && keep) i.value = keep; } };
  window.ridesAuto = async function (payment) {
    const q = R.quote, o = R.open; if (!q || !o) return;
    const typed = Number((el('ride-auto-offer') || {}).value);
    const d0 = (o.r.drivers || [])[0] || {};
    const amount = d0.rate ? Math.round(typed / d0.rate * 100) / 100 : typed;
    if (!(typed > 0) || !(amount >= 0.25)) return showToast(tr('Type the fare you want to offer'));
    const g = guestOf(); if (!g) return; // v198
    try {
      await apiFetch('POST', '/rides', { ...g, autoMatch: true, vehicle: R.openVeh || undefined, passengers: q.pax, offerFare: amount, payment: payment === 'cash' ? 'cash' : 'app', pickup: { latitude: q.a.latitude, longitude: q.a.longitude, address: q.an, note: q.note || '', accuracyM: q.a.source === 'gps' && q.a.accuracyM ? Math.round(q.a.accuracyM) : undefined } });
      if (typeof showResult === 'function') showResult({ icon: '📨', title: tr('Offer sent to the nearest driver'), lines: [`${tr('You offered')} ${d0.rate ? (d0.symbol || '') + typed.toLocaleString() + ' (' + money(amount) + ')' : money(amount)}.`, tr('If this driver declines or doesn\'t answer, Trothen sends it to the next nearest driver by itself. You are told at each step.')] });
      loadRiderPage();
    } catch (x) { showToast(x.message || tr('Could not send your offer')); }
  };
  async function drawOpenMap() {
    const box = el('ride-open-map'); if (!box || !R.open) return;
    if (!window.L && typeof loadLeaflet === 'function') { try { await loadLeaflet(); } catch (x) {} }
    if (!window.L || !box.isConnected) { box.style.display = 'none'; return; }
    try {
      const map = L.map(box, { zoomControl: false, attributionControl: true });
      L.control.zoom({ position: 'bottomleft' }).addTo(map);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap', trothenQuiet: true }).addTo(map);
      const a = [R.open.a.latitude, R.open.a.longitude];
      map.setView(a, 15);
      L.circleMarker(a, { radius: 9, color: '#fff', weight: 3, fillColor: '#1A73E8', fillOpacity: 1 }).addTo(map).bindTooltip(tr('You'), { permanent: true, direction: 'top', offset: [0, -8], className: 'ride-map-label' });
      R.openMap = map; R.openMarks = {};
      placeOpenDrivers(true);
    } catch (x) { box.style.display = 'none'; }
  }
  function placeOpenDrivers(fit) {
    const map = R.openMap; if (!map || !R.open) return;
    const seen = new Set(); const pts = [[R.open.a.latitude, R.open.a.longitude]];
    for (const d of R.open.r.drivers || []) {
      if (!d.near) continue;
      const ll = [d.near.latitude, d.near.longitude]; seen.add(d.id); pts.push(ll);
      if (!R.openMarks[d.id]) R.openMarks[d.id] = L.marker(ll, { icon: mapVeh(d.vehicle, 0), title: String(d.name || '').split(/\s+/)[0] }).addTo(map).on('click', () => { const c = document.querySelector(`.rq-drv[data-drv="${CSS.escape(d.id)}"]`); if (c) { c.scrollIntoView({ behavior: 'smooth', block: 'center' }); const i = c.querySelector('input'); if (i) setTimeout(() => i.focus(), 400); } });
      else { turnVeh(R.openMarks[d.id], ll); if (window.TrothenMap && TrothenMap.glide) TrothenMap.glide(R.openMarks[d.id], ll); else R.openMarks[d.id].setLatLng(ll); }
    }
    for (const id of Object.keys(R.openMarks)) if (!seen.has(id)) { map.removeLayer(R.openMarks[id]); delete R.openMarks[id]; }
    if (fit && pts.length > 1) { try { map.fitBounds(L.latLngBounds(pts), { padding: [50, 50], maxZoom: 16 }); } catch (x) {} }
  }
  async function refreshOpen() {
    if (!R.open || !el('ride-open-map') || JOB_PIN.rideto) { clearInterval(R.openPoll); R.openPoll = null; return; }
    let r; try { r = await openFetch(R.open.a, R.open.pax); } catch (x) { return; }
    const before = (R.open.r.drivers || []).map(d => d.id).join(','), after = (r.drivers || []).map(d => d.id).join(',');
    R.open.r = r;
    const n = (r.drivers || []).length, c = el('ride-open-count');
    if (c) c.textContent = n ? trf(n === 1 ? '{n} driver near you' : '{n} drivers near you', { n }) : tr('No drivers near you right now');
    placeOpenDrivers(before !== after);
    for (const d of r.drivers || []) { const t = document.querySelector(`.rq-drv[data-drv="${CSS.escape(d.id)}"] .rq-eta`); if (t) t.textContent = `${d.etaMin} ${tr('min away')}`; }
    // the list is redrawn only when drivers come or go, and never while someone is typing an offer
    const typing = document.activeElement && document.activeElement.closest && document.activeElement.closest('#ride-open-list');
    const typingAuto = document.activeElement && document.activeElement.closest && document.activeElement.closest('#ride-auto');
    if (before !== after && !typingAuto) { const box = el('ride-auto'); if (box) { const keep = (el('ride-auto-offer') || {}).value; box.innerHTML = autoPanel(r); const i = el('ride-auto-offer'); if (i && keep) i.value = keep; } }
    if (before !== after && !typing) { const list = el('ride-open-list'); if (list) list.innerHTML = n ? r.drivers.map(d => driverCard(d, r)).join('') : `<div class="ver-note">${e(tr('No drivers are online near you right now. This map keeps looking, every 10 seconds.'))}</div>`; }
  }
  window.ridesFindDrivers = async function () {
    if (!(await ensureRules('rider'))) return;
    let a = JOB_PIN.ridefrom; const b = JOB_PIN.rideto, out = el('ride-drivers');
    // v197: only the pick-up is needed. If it isn't set, Trothen asks the phone where you are.
    if (!a) { if (out) out.textContent = tr('Finding where you are…'); try { await pinJobLocation('ridefrom'); } catch (x) { /* says why on the form */ } a = JOB_PIN.ridefrom; }
    if (!a) { if (out) out.textContent = ''; return showToast(tr('Pin where you are first: use your location, or choose it on the map')); }
    if (!b) return openDrivers(a);
    // v172: a rough GPS pin sends the driver to the wrong place. Say so before booking.
    if (a.source === 'gps' && a.accuracyM > ROUGH_PIN_M && !R.roughOk) {
      const go = await confirmDialog(trf('Your pick-up pin may be up to {n} m from where you really are, so the driver could go to the wrong place. Step outside and pin again, or check the pin on the map.', { n: Math.round(a.accuracyM) }), { confirmLabel: tr('Find drivers anyway'), cancelLabel: tr('Check the pin on the map') });
      if (go === 'alt' && typeof openMapPicker === 'function') openMapPicker('ridefrom');
      if (go !== true) return;
      R.roughOk = true;
    }
    out.textContent = tr('Looking for drivers…');
    try {
      const pax = Number(el('ride-pax').value) || 1;
      const r = await apiFetch('GET', `/rides/drivers?pLat=${a.latitude}&pLng=${a.longitude}&dLat=${b.latitude}&dLng=${b.longitude}&passengers=${pax}`);
      R.quote = { a, b, pax, an: (el('ridefrom-name').value || '').trim() || 'Pickup', bn: (el('rideto-name').value || '').trim() || 'Destination', note: ((el('ridefrom-note') || {}).value || '').trim(), fee: r.feePercent, appPay: r.appPay !== false, payMode: r.payMode };
      // v207: when the only drivers near are giving shared rides, show them. Before, the rider was told
      // "No drivers are online", and the shared trips going their way were never shown.
      if (!r.drivers.length) {
        if ((r.shared || []).length) { R.choose = { r, vehicle: null, pay: r.appPay === false ? 'cash' : 'app' }; out.innerHTML = sharedHTML(r) + `<div class="ver-note">${e(tr('No private rides near you right now.'))}</div>`; try { out.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (x) {} return; }
        out.innerHTML = `<div class="ver-note">${e(tr('No drivers are online near you right now. Try again in a few minutes.'))}</div>`; return;
      }
      R.floorPct = r.offerFloorPercent; // v142
      R.localOf = {}; r.drivers.forEach(d => { if (d.fareLocal != null && d.fareLocal > 0) R.localOf[d.id] = { per: d.fare / d.fareLocal, symbol: d.symbol || '' }; }); // offers can be typed in L$
      const tf = r.trothenFares || {}, tfKeys = Object.keys(tf);
      const head = tfKeys.length
        ? `<div style="font-size:13.5px;margin-bottom:6px;"><span style="color:var(--slate);">${e(tr('About'))} ${e(km(r.tripKm))}${r.tripMinutes ? `, ${e(r.tripMinutes)} ${e(tr('min'))}` : ''}${r.routeSource === 'road' ? ` ${e(tr('by road'))}` : ''}.</span> <strong>${e(tr('Trothen fare'))}:</strong> ${tfKeys.map(v => `${e(tr(v))} ${e(tf[v].symbol || '')}${e(Number(tf[v].local).toLocaleString())} (${money(tf[v].fare)})`).join(' · ')}<div style="color:var(--slate);font-size:12.5px;">${e(tr('Worked out from the distance and time, the same for every rider. Drivers can be a little above or below it, never more.'))}</div></div>`
        : `<div style="color:var(--slate);font-size:13.5px;margin-bottom:6px;">${e(tr('About'))} ${e(km(r.tripKm))}. ${e(tr('Fares are estimates from the distance; the driver sets their own price.'))}</div>`;
      const listHTML = head + r.drivers.map(d => `
        <div style="display:flex;gap:12px;align-items:center;padding:10px 0;border-top:1px solid var(--border);flex-wrap:wrap;">
          <div style="flex:1;min-width:180px;"><div style="font-weight:700;color:var(--navy);">${e(d.name)} <span style="font-weight:400;color:var(--slate);">· ${d.rating ? '★ ' + e(d.rating) : e(tr('New'))}</span></div>
          <div style="font-size:13.5px;color:var(--slate);">${e(tr(d.vehicle))}${d.make ? ' · ' + e(d.make) : ''} · ${e(km(d.awayKm))} ${e(tr('away'))}${d.helmet ? ' · ' + e(tr('helmet provided')) : ''}</div></div>
          <div style="text-align:right;"><div style="font-weight:700;font-size:18px;">${d.fareLocal != null ? `${e(d.symbol || '')}${e(Number(d.fareLocal).toLocaleString())}</div><div style="font-size:13px;">${money(d.fare)}` : money(d.fare)}</div>${d.fareAdjust ? `<div style="font-size:12px;color:${d.fareAdjust > 0 ? '#8a5a00' : '#1E7A55'};">${Math.abs(d.fareAdjust)}% ${e(tr(d.fareAdjust > 0 ? 'above' : 'below'))} ${e(tr('Trothen fare'))}</div>` : (d.fareSource === 'trothen' ? `<div style="font-size:12px;color:#1E7A55;">${e(tr('Trothen fare'))}</div>` : '')}<div style="font-size:12px;color:var(--slate);">+ ${e(r.feePercent)}% ${e(tr('Trothen fee'))}</div></div>
          <div style="display:flex;flex-direction:column;gap:6px;">${r.appPay !== false ? `<button class="btn-sm btn-sm-primary" onclick="ridesRequest(${jsArg(d.id)},${d.fare},'app')">${e(tr('Request'))} · ${e(tr(r.payMode === 'card' ? 'pay by card' : 'pay in app'))}</button>` : ''}
          ${d.cashOk ? `<button class="btn-sm btn-sm-outline" onclick="ridesRequest(${jsArg(d.id)},${d.fare},'cash')">💵 ${e(tr('Pay cash'))}</button><div style="font-size:12px;color:var(--slate);max-width:120px;">${e(tr('no Trothen fee'))}</div>` : ''}
          ${r.appPay === false && !d.cashOk ? `<div style="font-size:12px;color:var(--slate);max-width:150px;">${e(tr('Paying in the app isn\'t available here yet, and this driver doesn\'t take cash.'))}</div>` : ''}</div>
          ${r.appPay !== false || d.cashOk ? `<div style="flex-basis:100%;display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:13.5px;"><span>${e(tr('Or offer your own fare:'))}</span><input class="form-input" type="number" min="1" step="0.5" id="ride-offer-${e(d.id)}" placeholder="${e(d.fareLocal != null ? (d.symbol || '') : '$')}" style="width:100px;"/>${r.offerFloorPercent != null ? `<span style="font-size:12px;color:var(--slate);">${e(tr('at least'))} ${d.fareLocal != null ? `${e(d.symbol || '')}${e(Math.ceil(d.fareLocal * r.offerFloorPercent / 100 / 5) * 5)}` : money(Math.ceil(d.fare * r.offerFloorPercent) / 100)}</span>` : ''}
            ${r.appPay !== false ? `<button class="btn-sm btn-sm-outline" onclick="ridesOffer(${jsArg(d.id)},'app')">${e(tr('Offer'))}</button>` : ''}${d.cashOk ? `<button class="btn-sm btn-sm-outline" onclick="ridesOffer(${jsArg(d.id)},'cash')">💵 ${e(tr('Offer, pay cash'))}</button>` : ''}</div>` : ''}
        </div>`).join('') + (r.appPay === false ? `<div class="ver-note" style="margin-top:8px;">${e(tr('Paying for rides in the app isn\'t switched on in your country yet, so rides are paid to the driver in cash.'))}</div>` : '');
      // v166: Walter, with Uber's screens: "can we have something like this". A map
      // with the route and the drivers nearby, one choice per kind of vehicle with
      // its price and how soon it can be there, how to pay, and one big button. The
      // full list of drivers (to pick one yourself, or offer your own fare) is still
      // there underneath.
      R.choose = { r, vehicle: null, pay: r.appPay === false ? 'cash' : 'app' };
      out.innerHTML = sharedHTML(r) + chooserHTML(r) + `<details class="ride-more" style="margin-top:14px;"><summary style="cursor:pointer;font-weight:600;color:var(--teal);font-size:14px;">${e(tr('Choose a driver yourself, or offer your own fare'))}</summary><div style="margin-top:8px;">${listHTML}</div></details>`;
      drawChooserMap(r);
      try { out.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (x) {}
    } catch (x) {
      // v166: a trip too long is nearly always a pin in the wrong place (a
      // laptop guessing its location, or a place found in another country).
      // Say so where the rider is looking, with the way to fix each pin.
      if (x.data && x.data.code === 'TRIP_TOO_FAR') {
        const w = x.data.tooFar || {};
        const fix = (p, label) => `<button type="button" class="btn-sm btn-sm-outline" onclick="ridesFixPin('${p}')">${e(tr(label))}</button>`;
        out.innerHTML = `<div role="alert" style="padding:12px 14px;border-radius:10px;border:1px solid #E9D6A8;background:#FBF3E4;font-size:14px;line-height:1.5;">
          <strong>${e(tr('This trip looks too long. A place may be in the wrong spot.'))}</strong>
          <div style="margin-top:6px;">${e(x.message)}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">${w.wrong === 'dropoff' ? fix('rideto', 'Change where I am going') + fix('ridefrom', 'Change the pick-up') : fix('ridefrom', 'Change the pick-up') + fix('rideto', 'Change where I am going')}</div></div>`;
        return;
      }
      out.innerHTML = `<div class="ver-note">${e(x.message || 'Could not find drivers')}</div>`;
    }
  };
  // ── v166: CHOOSE A RIDE (like Uber's "Choose UberX") ────────────────
  // Drawn icons (emoji differ between phones, and the app swaps some of them out).
  const SVG = (inner, size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size || 40}" height="${size || 40}" viewBox="0 0 48 32" fill="none" stroke="#12161F" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  const VEH_SVG = {
    motorbike: '<circle cx="10" cy="23" r="6"/><circle cx="38" cy="23" r="6"/><path d="M10 23l9-10h9l5 10M19 13l-3-4h-4M28 13l3-5h5M24 23h9"/><path d="M22 13h8" stroke-width="3"/>',
    keke: '<path d="M6 22V12a6 6 0 0 1 6-6h16l8 8v8"/><path d="M6 22h30M28 6v8h8"/><circle cx="13" cy="24" r="4"/><circle cx="33" cy="24" r="4"/><path d="M36 22h6l-2-6"/><circle cx="42" cy="24" r="3"/>',
    car: '<path d="M4 21v-5l5-7h22l8 7h4a2 2 0 0 1 2 2v3"/><path d="M4 21h41"/><circle cx="13" cy="22" r="4"/><circle cx="35" cy="22" r="4"/><path d="M12 9l-2 7h28"/>',
    van: '<path d="M3 22V7h30l9 8v7"/><path d="M3 22h41M33 7v8h9M10 7v8h18V7"/><circle cx="12" cy="23" r="4"/><circle cx="35" cy="23" r="4"/>',
  };
  const VEH_ICON = { motorbike: VEH_SVG.motorbike, keke: VEH_SVG.keke, car: VEH_SVG.car, van: VEH_SVG.van };
  const PERSON = '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="vertical-align:-1px;"><circle cx="12" cy="7" r="4.5"/><path d="M3 22a9 9 0 0 1 18 0z"/></svg>';
  const VEH_NAME = { motorbike: 'Motorbike', keke: 'Keke', car: 'Car', van: 'Van' };
  const VEH_SEATS = { motorbike: 1, keke: 3, car: 4, van: 8 };
  const priceOf = (d) => d.fareLocal != null ? `${d.symbol || ''}${Number(d.fareLocal).toLocaleString()}` : money(d.fare);
  const clock = (min) => { try { return new Date(Date.now() + min * 60000).toLocaleTimeString(CURRENT_LANG === 'es' ? 'es' : 'en-US', { hour: 'numeric', minute: '2-digit' }); } catch (x) { return ''; } };
  // For each kind of vehicle: the nearest driver (soonest there), and the cheapest.
  function rideOptions(r) {
    const by = {};
    for (const d of r.drivers || []) { (by[d.vehicle] = by[d.vehicle] || []).push(d); }
    const opts = Object.keys(VEH_NAME).filter(v => by[v] || (r.trothenFares || {})[v]).map(v => {
      const list = (by[v] || []).slice().sort((a, b) => (a.etaMin - b.etaMin) || (a.fare - b.fare));
      const pick = list[0] || null;
      return { v, pick, count: list.length, cashOk: list.some(d => d.cashOk), trothen: (r.trothenFares || {})[v] || null };
    });
    const live = opts.filter(o => o.pick);
    const cheap = live.slice().sort((a, b) => a.pick.fare - b.pick.fare)[0], fast = live.slice().sort((a, b) => a.pick.etaMin - b.pick.etaMin)[0];
    for (const o of live) { o.cheapest = o === cheap && live.length > 1; o.fastest = o === fast && live.length > 1; }
    return opts;
  }
  function chooserHTML(r) {
    rqCss();
    const q = R.quote || {};
    const opts = rideOptions(r);
    const first = opts.find(o => o.pick);
    if (first && !R.choose.vehicle) R.choose.vehicle = first.v;
    const card = (o) => {
      const on = R.choose.vehicle === o.v, can = !!o.pick;
      const badge = (t, c) => `<span style="display:inline-block;font-size:12px;font-weight:700;padding:1px 7px;border-radius:999px;background:${c};color:#fff;margin-left:6px;">${e(tr(t))}</span>`;
      return `<button type="button" class="ride-opt${on ? ' on' : ''}" ${can ? '' : 'disabled'} aria-pressed="${on}" onclick="ridesPick('${o.v}')" style="display:flex;gap:12px;align-items:center;width:100%;text-align:left;padding:12px 14px;margin-bottom:8px;border-radius:14px;border:${on ? '2.5px solid var(--text,#0E1A26)' : '1px solid transparent'};background:var(--card,#fff);cursor:${can ? 'pointer' : 'default'};opacity:${can ? 1 : 0.55};">
        <span style="width:52px;flex:0 0 52px;display:flex;justify-content:center;">${SVG(VEH_SVG[o.v], 48)}</span>
        <span style="flex:1;min-width:0;"><span style="display:block;font-weight:700;font-size:16px;color:var(--navy);">${e(tr(VEH_NAME[o.v]))} <span style="font-weight:400;font-size:13px;color:var(--slate);" title="${e(tr('seats'))}">${PERSON} ${VEH_SEATS[o.v]}</span>${o.fastest ? badge('Fastest', '#1A73E8') : ''}${o.cheapest ? badge('Cheapest', '#1E7A55') : ''}</span>
          <span style="display:block;font-size:13.5px;color:var(--slate);">${can ? `${e(o.pick.etaMin)} ${e(tr('min away'))} · ${e(tr('there by'))} ${e(clock(o.pick.etaMin + (r.tripMinutes || 0)))}${o.count > 1 ? ` · ${e(o.count)} ${e(tr('drivers'))}` : ''}` : e(tr('No driver nearby right now'))}</span></span>
        <span style="text-align:right;white-space:nowrap;">${can ? `<span style="display:block;font-weight:800;font-size:18px;color:var(--navy);">${e(priceOf(o.pick))}</span>${o.pick.fareLocal != null ? `<span style="font-size:12px;color:var(--slate);">${money(o.pick.fare)}</span>` : ''}` : o.trothen ? `<span style="font-size:13px;color:var(--slate);">${e(o.trothen.symbol || '')}${e(Number(o.trothen.local).toLocaleString())}</span>` : ''}</span>
      </button>`;
    };
    const o = opts.find(x => x.v === R.choose.vehicle);
    const payBtn = (k, label, ok) => `<button type="button" class="btn-sm ${R.choose.pay === k ? 'btn-sm-primary' : 'btn-sm-outline'}" ${ok ? '' : 'disabled'} aria-pressed="${R.choose.pay === k}" onclick="ridesPayMode('${k}')">${label}</button>`;
    if (o && o.pick && R.choose.pay === 'cash' && !o.cashOk && r.appPay !== false) R.choose.pay = 'app';
    return `<div class="ride-choose">
      <div style="position:relative;"><div id="ride-choose-map" style="height:clamp(260px,42vh,440px);border-radius:14px;overflow:hidden;border:1px solid var(--border);margin-bottom:6px;background:#E8ECEF;"></div>
        <div class="rq-pill" aria-hidden="true"><div><span style="color:#1A73E8;">●</span> ${e(q.an || tr('Pick-up'))}</div><div class="to">${e(q.bn || tr('Destination'))}</div></div></div>
      <div id="ride-choose-mapnote" style="font-size:12px;color:var(--slate);margin-bottom:8px;min-height:14px;"></div>
      <div style="display:flex;gap:10px;align-items:flex-start;margin-bottom:10px;font-size:14px;">
        <div style="flex:1;min-width:0;"><div><span style="color:#1A73E8;">●</span> ${e(q.an || tr('Pick-up'))}</div><div><span style="color:var(--navy);">■</span> <strong>${e(q.bn || tr('Destination'))}</strong></div></div>
        <div style="text-align:right;color:var(--slate);white-space:nowrap;">${e(km(r.tripKm))}${r.tripMinutes ? `<br>${e(r.tripMinutes)} ${e(tr('min trip'))}` : ''}</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;"><span class="rq-chip">${IC(ICONS.clock)} ${e(tr('Pick-up now'))}</span><span class="rq-chip">${IC(ICONS.person)} ${e(q.pax || 1)}</span></div>
      <div role="radiogroup" aria-label="${e(tr('Choose a ride'))}">${opts.map(card).join('')}</div>
      ${o && o.pick ? `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:6px 0 12px;font-size:14px;"><span style="color:var(--slate);">${e(tr('Pay'))}:</span>${payBtn('app', e(tr(r.payMode === 'card' ? 'By card' : 'In the app')), r.appPay !== false)}${payBtn('cash', e(tr('Cash to the driver')), o.cashOk)}</div>
      <div class="rq-bar"><button type="button" class="confirm-btn rq-go" onclick="ridesChoose()">${e(tr('Choose'))} ${e(tr(VEH_NAME[o.v]))} · ${e(priceOf(o.pick))}</button></div>
      <div style="font-size:12.5px;color:var(--slate);margin-top:6px;text-align:center;">${e(tr(R.choose.pay === 'cash' ? 'You pay the driver this fare in cash at the end. No Trothen fee.' : 'Your money is held by Trothen and only paid to the driver when you arrive. Trothen adds a small fee, shown before you pay.'))}</div>`
      : `<div class="ver-note">${e(tr('No drivers are online near you right now. Try again in a few minutes.'))}</div>`}
    </div>`;
  }
  function redrawChooser() { const out = el('ride-drivers'); const box = out && out.querySelector('.ride-choose'); if (!box || !R.choose) return; const keepMap = el('ride-choose-map'); const tmp = document.createElement('div'); tmp.innerHTML = chooserHTML(R.choose.r); const fresh = tmp.firstElementChild; const slot = fresh.querySelector('#ride-choose-map'); if (keepMap && slot) slot.replaceWith(keepMap); box.replaceWith(fresh); }
  window.ridesPick = function (v) { if (!R.choose) return; R.choose.vehicle = v; redrawChooser(); chooserLabels(); };
  // The labels on the map, as Uber shows them: when a driver can be at the
  // pick-up, and what time you get there, for the vehicle chosen.
  function chooserLabels() {
    const L2 = R.chooseLabels; if (!L2 || !R.choose) return;
    const o = rideOptions(R.choose.r).find(x => x.v === R.choose.vehicle);
    const r = R.choose.r;
    try {
      L2.a.setContent(o && o.pick ? `<strong>${e(o.pick.etaMin)} ${e(tr('min'))}</strong> ${e(tr('to pick-up'))}` : e(tr('Pick-up')));
      L2.b.setContent(o && o.pick ? `${e(tr('there by'))} <strong>${e(clock(o.pick.etaMin + (r.tripMinutes || 0)))}</strong>` : e(tr('Destination')));
    } catch (x) {}
  }
  window.ridesPayMode = function (k) { if (!R.choose) return; R.choose.pay = k; redrawChooser(); }; // v198: was ridesPay, which the "Pay" button below also used, so "Cash" / "In the app" did nothing
  window.ridesChoose = function () {
    const c = R.choose; if (!c) return;
    const o = rideOptions(c.r).find(x => x.v === c.vehicle); if (!o || !o.pick) return showToast(tr('Choose a ride first'));
    const d = c.pay === 'cash' ? ((c.r.drivers || []).filter(x => x.vehicle === c.vehicle && x.cashOk).sort((a, b) => a.etaMin - b.etaMin)[0] || o.pick) : o.pick;
    window.ridesRequest(d.id, d.fare, c.pay);
  };
  async function drawChooserMap(r) {
    const box = el('ride-choose-map'); const q = R.quote; if (!box || !q) return;
    if (!window.L && typeof loadLeaflet === 'function') { try { await loadLeaflet(); } catch (x) {} }
    if (!window.L || !box.isConnected) { box.style.display = 'none'; return; }
    try {
      const map = L.map(box, { zoomControl: false, attributionControl: true });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap', trothenQuiet: true }).addTo(map);
      const a = [q.a.latitude, q.a.longitude], b = [q.b.latitude, q.b.longitude];
      const tip = (dir) => ({ permanent: true, direction: dir, offset: dir === 'top' ? [0, -10] : [0, 10], className: 'ride-map-label', opacity: 1 });
      const ta = L.circleMarker(a, { radius: 8, color: '#fff', weight: 3, fillColor: '#1A73E8', fillOpacity: 1 }).addTo(map).bindTooltip('', tip(q.a.latitude >= q.b.latitude ? 'top' : 'bottom')).getTooltip();
      const tb = L.marker(b, { icon: L.divIcon({ className: '', html: '<div style="width:16px;height:16px;background:#12161F;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }) }).addTo(map).bindTooltip('', tip(q.a.latitude >= q.b.latitude ? 'bottom' : 'top')).getTooltip();
      R.chooseLabels = { a: ta, b: tb };
      const pts = [a, b];
      for (const d of (r.drivers || []).filter(d => d.near)) {
        const p = [d.near.latitude, d.near.longitude]; pts.push(p);
        L.marker(p, { icon: mapVeh(d.vehicle, 0), interactive: false }).addTo(map);
      }
      R.chooseBounds = L.latLngBounds(pts);
      const refit = () => { try { map.fitBounds(R.chooseBounds, { padding: [48, 48], maxZoom: 16 }); } catch (x) {} };
      refit(); map.on('resize', refit); // a phone turned sideways, or the window resized: keep the whole trip in view
      R.chooseMap = map;
      chooserLabels();
      if (window.TrothenMap && TrothenMap.drawRoute) {
        const route = await TrothenMap.drawRoute(map, q.a, q.b, { slot: 'choose', color: '#12161F' });
        const note = el('ride-choose-mapnote');
        if (route && route.source === 'road') { try { const ll = route.layer.getLayers().pop().getLatLngs(); R.chooseBounds = L.latLngBounds([...ll, ...pts]); refit(); } catch (x) {} if (note) note.textContent = ''; }
        else if (note) note.textContent = tr('The dotted line shows the direction; the price allows for the roads.');
      }
    } catch (x) { box.style.display = 'none'; }
  }

  // v125: a clear pay step: the fare, the fee and the total, and how it's paid.
  function rideFee(amount) { const pct = Number(R.quote && R.quote.fee != null ? R.quote.fee : (R.cfg && R.cfg.feePercent) || 9); return Math.round(Math.max(0.25, amount * pct / 100) * 100) / 100; }
  async function rideCheckout({ title, sub, price, cash, onConfirm }) {
    if (typeof openCheckout !== 'function') return onConfirm();
    return openCheckout({ title, sub, price, priceLabel: tr('Fare'), cash, ride: true, fee: cash ? 0 : rideFee(price), feeNote: (R.quote && R.quote.fee != null ? R.quote.fee : (R.cfg && R.cfg.feePercent) || 9) + '%', onConfirm });
  }
  window.ridesRequest = async function (driverId, fare, payment) {
    const q = R.quote; if (!q) return;
    const cash = payment === 'cash';
    const g = guestOf(); if (!g) return; // v198
    rideCheckout({ title: tr('Request this ride'), sub: `${q.an} → ${q.bn}`, price: fare, cash, onConfirm: async () => {
      try {
        const res = await apiFetch('POST', '/rides', { ...g, driverId, passengers: q.pax, expectedFare: fare, payment: cash ? 'cash' : 'app', pickup: { latitude: q.a.latitude, longitude: q.a.longitude, address: q.an, note: q.note || '', accuracyM: q.a.source === 'gps' && q.a.accuracyM ? Math.round(q.a.accuracyM) : undefined }, dropoff: { latitude: q.b.latitude, longitude: q.b.longitude, address: q.bn } });
        const c = el('checkout'); if (c) c.remove();
        if (typeof handlePaymentStep === 'function' && handlePaymentStep(res && res.payment)) return;
        if (typeof showResult === 'function') showResult({ icon: '🛵', title: tr('Ride requested'), lines: [cash ? tr('Pay the driver in cash at the end of the trip, exactly the fare shown.') : tr('Your fare is held by Trothen and only paid to the driver when you confirm you arrived.'), tr('Waiting for the driver to answer. You\'ll see it here the moment they do.')] });
        loadRiderPage();
      } catch (x) { const c = el('checkout'); if (c) c.remove(); showToast(x.message || 'Could not request the ride'); if (x.data && (x.data.code === 'PRICE_CHANGED' || x.data.code === 'CASH_NOT_AVAILABLE')) window.ridesFindDrivers(); }
    } });
  };
  // Offer your own fare (the driver accepts, suggests another, or declines).
  window.ridesOffer = async function (driverId, payment) {
    const q = R.quote; if (!q) return;
    const typed = Number((el('ride-offer-' + driverId) || {}).value);
    const lc = R.localOf && R.localOf[driverId]; // v142: typed in local money (L$), sent in US$
    const amount = lc ? Math.round(typed * lc.per * 100) / 100 : typed;
    if (!(typed > 0) || !(amount >= 0.25)) return showToast(tr('Type the fare you want to offer'));
    const g = guestOf(); if (!g) return; // v198
    try {
      await apiFetch('POST', '/rides', { ...g, driverId, passengers: q.pax, offerFare: amount, payment: payment === 'cash' ? 'cash' : 'app', pickup: { latitude: q.a.latitude, longitude: q.a.longitude, address: q.an, note: q.note || '', accuracyM: q.a.source === 'gps' && q.a.accuracyM ? Math.round(q.a.accuracyM) : undefined }, ...(q.b ? { dropoff: { latitude: q.b.latitude, longitude: q.b.longitude, address: q.bn } } : {}) });
      if (typeof showResult === 'function') showResult({ icon: '📨', title: tr('Fare offered'), lines: [`${tr('You offered')} ${lc ? lc.symbol + typed.toLocaleString() + ' (' + money(amount) + ')' : money(amount)}.`, tr('The driver can accept it, suggest a different fare, or decline, within a few minutes. You\'ll see the answer here straight away.'), tr('Nothing is paid until you both agree the fare.')] });
      loadRiderPage();
    } catch (x) { showToast(x.message || 'Could not send your offer'); }
  };
  // Accept the driver's suggested fare.
  window.ridesAgree = function (id) {
    const r = (R.list || []).find(x => x.id === id); if (!r) return;
    rideCheckout({ title: tr('Accept the driver\'s fare'), sub: `${r.pickup.address} → ${r.dropoff.address}`, price: r.fare, cash: r.cash, onConfirm: async () => {
      try {
        const res = await apiFetch('POST', `/contracts/${encodeURIComponent(id)}/agree`, { amount: r.fare });
        const c = el('checkout'); if (c) c.remove();
        if (typeof handlePaymentStep === 'function' && handlePaymentStep(res && res.payment)) return;
        if (typeof showResult === 'function') showResult({ title: tr('Fare agreed'), lines: [r.cash ? tr('Pay the driver in cash at the end of the trip.') : tr('Trothen is holding your fare until you confirm you arrived.'), tr('Your driver is on the way. Your PIN is on this page.')] });
        loadRiderPage();
      } catch (x) { const c = el('checkout'); if (c) c.remove(); showToast(x.message || 'Could not accept'); loadRiderPage(); }
    } });
  };
  // Pay a fare the driver accepted.
  window.ridesPay = function (id) {
    const r = (R.list || []).find(x => x.id === id); if (!r) return;
    rideCheckout({ title: tr('Pay for your ride'), sub: `${r.pickup.address} → ${r.dropoff.address}`, price: r.fare, cash: false, onConfirm: async () => {
      try {
        const res = await apiFetch('POST', `/contracts/${encodeURIComponent(id)}/pay`, { total: r.totalPaid });
        const c = el('checkout'); if (c) c.remove();
        if (typeof handlePaymentStep === 'function' && handlePaymentStep(res && res.payment)) return;
        if (typeof showResult === 'function') showResult({ title: tr('Paid'), lines: [tr('Your fare is held by Trothen until you confirm you arrived. Your driver is on the way.')] });
        loadRiderPage();
      } catch (x) { const c = el('checkout'); if (c) c.remove(); showToast(x.message || 'Could not pay'); loadRiderPage(); }
    } });
  };
  // Suggest a different fare (rider or driver).
  window.ridesSuggest = function (id) {
    const r = (R.list || []).find(x => x.id === id); if (!r) return;
    v105Overlay('ride-suggest', `<div class="modal-header"><button class="modal-close" onclick="v105Close('ride-suggest')" aria-label="Close">✕</button><h3>${e(tr('Suggest a fare'))}</h3><p>${e(r.pickup.address)} → ${e(r.dropoff.address)} · ${e(km(r.km))}</p></div>
      <div class="modal-body"><div class="summary-row"><span>${e(tr('Fare on the table now'))}</span><span><strong>${r.local ? `${e(r.local.symbol)}${e(Math.round(r.fare / r.local.per).toLocaleString())} · ` : ''}${money(r.fare)}</strong></span></div>
      <div class="form-group" style="margin-top:10px;"><label class="form-label" for="rs-amount">${e(tr('Your fare'))} (${e(r.local ? r.local.symbol : '$')})</label><input class="form-input" type="number" min="0" step="${r.local ? 5 : 0.5}" id="rs-amount"/></div></div>
      <div class="modal-footer"><button class="confirm-btn" onclick="ridesSendSuggest(${jsArg(id)})">${e(tr('Send'))}</button></div>`);
  };
  window.ridesSendSuggest = async function (id) {
    const r = (R.list || []).find(x => x.id === id); const typed = Number((el('rs-amount') || {}).value);
    const amount = r && r.local ? Math.round(typed * r.local.per * 100) / 100 : typed; // v142: typed in L$, sent in US$
    if (!(amount >= 0.25)) return showToast(tr('Type the fare'));
    try { await apiFetch('POST', `/contracts/${encodeURIComponent(id)}/propose`, { amount }); v105Close('ride-suggest'); showToast(tr('Sent')); ridesReload(); }
    catch (x) { showToast(x.message || 'Could not send'); }
  };
  function fareTalkHTML(r, viewer) {
    const lines = (r.negotiation || []).map((h, i, all) => `<div style="font-size:13.5px;${i === all.length - 1 ? 'font-weight:700;color:var(--navy);' : 'color:var(--slate);'}">${e(h.by === viewer ? tr('You') : (h.by === 'provider' ? tr('Driver') : tr('Rider')))} ${e(tr(i === 0 ? 'offered' : 'suggested'))} ${money(h.amount)}</div>`).join('');
    return `<div style="margin:8px 0;padding:8px 10px;background:var(--offwhite, #F6F4EF);border-radius:8px;">${r.driverFare && viewer === 'customer' && !r.openTrip ? `<div style="font-size:12.5px;color:var(--slate);">${e(tr('Driver\'s usual fare'))}: ${money(r.driverFare)}</div>` : ''}${lines}</div>`;
  }

  // v171: Walter: "the customer was not seeing the map to see the driver
  // coming, and the location was not showing on how you meet the person".
  // The rider's screen had a line of text and a "Watch on the map" button.
  // Now, as in ride apps, it shows straight away:
  //   - a live map: the driver's vehicle moving towards the pick-up (then
  //     towards the destination), the road, and the time to arrive;
  //   - "Where to meet": the pick-up in words (the name, the street address,
  //     the note for the driver), and when the driver has arrived, saying so.
  // The map keeps itself up to date (every 6 seconds) without redrawing the page.
  function meetHTML(r) {
    if (r.startedAt) return '';
    const own = String((r.pickup && r.pickup.address) || '').trim();
    const name = !own || /^(pickup|pick-up)$/i.test(own) ? tr('Your pick-up pin') : own;
    const arrived = !!r.driverArrivedAt;
    return `<div style="margin:10px 0;padding:12px 14px;border-radius:12px;background:${arrived ? '#EEF8F3' : 'var(--offwhite, #F5F7FA)'};border:1px solid ${arrived ? '#2E8C6F' : 'var(--border)'};">
      <div style="font-size:12px;color:var(--slate);text-transform:uppercase;letter-spacing:.04em;">${e(tr('Where to meet your driver'))}</div>
      ${arrived ? `<div style="font-weight:700;color:#2E8C6F;margin:2px 0 4px;">✅ ${e(tr('Your driver has arrived and is waiting for you here.'))}</div>` : ''}
      <div style="display:flex;gap:10px;align-items:flex-start;margin-top:4px;"><span style="width:12px;height:12px;border-radius:50%;background:#1A73E8;border:2px solid #fff;box-shadow:0 0 0 1px #1A73E8;margin-top:5px;flex:none;"></span>
        <div style="min-width:0;"><strong>${e(name)}</strong>${typeof placeLineHTML === 'function' ? placeLineHTML(r.pickup) : ''}${r.pickup.note ? `<div style="font-size:13.5px;margin-top:2px;">📝 ${e(r.pickup.note)}</div>` : ''}</div></div>
      <div class="ver-note" style="margin-top:6px;">${e(tr(arrived ? 'Check the plate before you get in, then give the driver your PIN.' : 'Wait at this spot. If you move, tell your driver with a message.'))}</div>
      ${r.pickup.accuracyM > ROUGH_PIN_M && !r.pickupMoved ? `<div style="margin-top:6px;font-size:13.5px;color:#8C6423;">⚠️ ${e(trf('Your pin may be up to {n} m off. Step outside and press "Meet me where I am now", or add a photo.', { n: r.pickup.accuracyM }))}</div>` : ''}
      ${meetToolsHTML(r)}
    </div>`;
  }
  const ROUGH_PIN_M = 100;
  // v172: what helps the driver find the rider where map apps are not exact:
  // a photo of the spot, and moving the meeting point to where the rider is.
  function meetToolsHTML(r) {
    if (r.startedAt) return '';
    const ph = r.pickupPhoto;
    return `<div class="rd-meet-tools" style="margin-top:8px;">
      ${ph ? `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;"><img class="rd-photo" data-ride="${e(r.id)}" hidden onload="this.hidden=false" onerror="this.hidden=true" alt="${e(tr('Photo of where you are waiting'))}" style="width:96px;height:72px;object-fit:cover;border-radius:8px;background:#E8ECEF;cursor:pointer;" onclick="ridesPhotoBig(this)"/><span style="font-size:13.5px;">${e(tr('Your driver can see this photo.'))} <button type="button" class="btn-sm btn-sm-ghost" onclick="ridesPhotoRemove(${jsArg(r.id)})">${e(tr('Remove'))}</button></span></div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
        <label class="btn-sm btn-sm-outline" style="cursor:pointer;">📷 ${e(tr(ph ? 'Take another photo' : 'Add a photo of where you are'))}<input type="file" accept="image/*" capture="environment" style="display:none;" onchange="ridesPhotoAdd(${jsArg(r.id)}, this)"/></label>
        ${r.canMovePickup && r.status === 'active' ? `<button type="button" class="btn-sm btn-sm-outline" onclick="ridesMovePickup(${jsArg(r.id)}, this)">📍 ${e(tr('Meet me where I am now'))}</button>` : ''}
      </div>
      <div class="ver-note" style="margin-top:4px;">${e(tr('A photo of the gate, shop or sign helps your driver where the map has no street names. Only your driver sees it, and it is deleted when the ride ends.'))}</div>
      ${r.pickupMoved ? `<div class="ver-note" style="margin-top:4px;">✅ ${e(trf('You moved the meeting point {n} m. Your driver was told.', { n: r.pickupMoved.meters }))}</div>` : ''}
    </div>`;
  }
  function riderLiveHTML(r) {
    return `${meetHTML(r)}
      <div id="rlv-status" style="font-weight:700;color:var(--navy);margin:6px 0 2px;">${e(tr(r.startedAt ? 'On the way to your destination' : 'Your driver is coming'))}</div>
      <div id="rlv-sub" style="font-size:13.5px;color:var(--slate);margin-bottom:6px;"></div>
      <div id="rlv-map" data-ride="${e(r.id)}" style="height:clamp(220px,40vh,420px);border-radius:12px;overflow:hidden;background:#E8ECEF;"></div>
      <div style="margin-top:6px;"><button class="btn-sm btn-sm-ghost" onclick="openTrack('ride',${jsArg(r.id)})">⤢ ${e(tr('Full screen map'))}</button></div>`;
  }
  const RL = { map: null, id: null, timer: null, m: {}, fitted: false };
  function stopRiderLive() { clearInterval(RL.timer); RL.timer = null; if (RL.map) { try { RL.map.remove(); } catch (x) {} } RL.map = null; RL.m = {}; RL.fitted = false; RL.id = null; }
  async function startRiderLive() {
    const box = el('rlv-map'); if (!box) { stopRiderLive(); return; }
    const id = box.dataset.ride;
    stopRiderLive(); RL.id = id;
    if (!window.L && typeof loadLeaflet === 'function') { try { await loadLeaflet(); } catch (x) {} }
    if (!window.L || !box.isConnected) { box.style.display = 'none'; return; }
    RL.map = L.map(box, { zoomControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap', trothenQuiet: true }).addTo(RL.map);
    RL.map.setView([6.3156, -10.8074], 14);
    await refreshRiderLive();
    RL.timer = setInterval(() => { if (!el('rlv-map')) return stopRiderLive(); refreshRiderLive(); }, 6000);
  }
  async function refreshRiderLive() {
    if (!RL.map || !RL.id) return;
    let r; try { r = openDrop((await apiFetch('GET', `/rides/${encodeURIComponent(RL.id)}`)).ride); } catch (x) { return; }
    if (!RL.map) return;
    const M = RL.m, map = RL.map;
    const put = (key, p, make) => { if (!p || p.latitude == null) return null; const ll = [p.latitude, p.longitude]; if (!M[key]) { M[key] = make(ll).addTo(map); M[key].__last = { latitude: ll[0], longitude: ll[1] }; } else if (key === 'dv' && (turnVeh(M[key], ll), false)) { /* v201: turn the vehicle */ } else if (window.TrothenMap && TrothenMap.glide) TrothenMap.glide(M[key], ll); else M[key].setLatLng(ll); return ll; };
    const pk = put('pk', r.pickup, (ll) => L.circleMarker(ll, { radius: 9, color: '#fff', weight: 3, fillColor: '#1A73E8', fillOpacity: 1 }).bindTooltip(tr('Meet here'), { permanent: !r.startedAt, direction: 'top', offset: [0, -8], className: 'ride-map-label' }));
    const dp = put('dp', r.dropoff, (ll) => L.marker(ll, { icon: L.divIcon({ className: '', html: '<div style="width:16px;height:16px;background:#12161F;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }) }).bindTooltip(tr('Destination'), { permanent: !!r.startedAt, direction: 'top', offset: [0, -10], className: 'ride-map-label' }));
    const veh = (r.driver && r.driver.vehicle) || 'car';
    const dv = put('dv', r.live, (ll) => L.marker(ll, { zIndexOffset: 1000, icon: mapVeh(veh, r.live && r.live.heading) }).bindTooltip(r.driver ? r.driver.name : tr('Driver'), { direction: 'top', offset: [0, -12] }));
    const next = r.startedAt ? r.dropoff : r.pickup;
    if (window.TrothenMap && TrothenMap.drawRoute) {
      if (r.live) TrothenMap.drawRoute(map, r.live, next, { slot: 'approach', color: '#1A73E8', vehicle: veh }).catch(() => {});
      else TrothenMap.drawRoute(map, r.pickup, r.dropoff, { slot: 'trip', color: '#12161F' }).catch(() => {});
    }
    if (!RL.fitted || (RL.lastPhase && RL.lastPhase !== r.phase)) {
      const pts = [dv, r.startedAt ? dp : pk].filter(Boolean); if (pts.length < 2) { if (pk) pts.push(pk); if (dp) pts.push(dp); }
      try { map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 16 }); RL.fitted = true; } catch (x) {}
    }
    RL.lastPhase = r.phase;
    const st = el('rlv-status'), sub = el('rlv-sub');
    if (st) st.textContent = tr(r.startedAt ? 'On the way to your destination' : r.driverArrivedAt ? 'Your driver has arrived' : 'Your driver is coming');
    if (sub) {
      const bits = [];
      if (r.live && !r.live.approx && r.etaMinutes != null && !r.driverArrivedAt) bits.push(trf(r.startedAt ? 'About {n} min to your destination' : 'About {n} min away', { n: Math.max(1, r.etaMinutes) }));
      if (r.live && !r.live.approx && r.remainingKm != null && !r.driverArrivedAt) bits.push(km(r.remainingKm));
      let t = bits.join(' · ');
      if (r.live && r.live.approx) t = r.live.secondsAgo < 120 ? tr('Showing where your driver was a moment ago. Their live position appears as soon as their phone sends it.') : trf('The driver\'s phone is not sending its position. This is where they were {n} min ago.', { n: Math.max(1, Math.round(r.live.secondsAgo / 60)) });
      else if (!r.live) t = tr('Waiting for the driver\'s location. Their position shows here as soon as their phone sends it.');
      else if (r.stale) t += (t ? ' · ' : '') + tr('no update for a while');
      sub.textContent = t;
    }
  }

  // v198: Walter: "just look at it and make it perfect, best practice and international standards".
  // The moments that matter most in a ride app, done the way riders and drivers know them:
  //   - the driver's request card: the fare large, the time left to answer counting down, how far the
  //     pick-up is, cash or app, and one big Accept (with Suggest a fare and Decline beside it). It rings
  //     and vibrates when a request comes in, until it is answered or silenced;
  //   - the rider's waiting card: who has the request, the time left, the automatic matching's step,
  //     the driver's counter-offer in large type, and Cancel always there;
  //   - after the ride: rate the driver with stars and a tap on what stood out.
  // Countdowns are drawn by one 1-second ticker from the deadline the server sends, so the page itself
  // is not redrawn every second (and what the driver is typing is never lost).
  const bigFare = (r, usd) => (r && r.local && r.local.per > 0
    ? `<div class="rq-req-fare">${e(r.local.symbol)}${e(Math.round(usd / r.local.per).toLocaleString())}</div><div class="rq-req-usd">${money(usd)}</div>`
    : `<div class="rq-req-fare">${money(usd)}</div>`);
  const shortFare = (r, usd) => (r && r.local && r.local.per > 0 ? `${r.local.symbol}${Math.round(usd / r.local.per).toLocaleString()}` : money(usd));
  function dueFrom(r) { const h = r.negotiation || []; return (h.length && h[h.length - 1].at) || r.createdAt; }
  function clockHTML(due, from, word) {
    if (!due) return '';
    const total = Math.max(30, Math.round((new Date(due) - new Date(from || Date.now())) / 1000));
    return `<div class="rq-clock" data-due="${e(due)}" data-total="${total}" role="timer" aria-live="off"><b>–:–</b><span>${e(tr(word || 'to answer'))}</span></div>`;
  }
  function countBarHTML(due, from) {
    if (!due) return '';
    const total = Math.max(30, Math.round((new Date(due) - new Date(from || Date.now())) / 1000));
    return `<div class="rq-count" data-due="${e(due)}" data-total="${total}" aria-hidden="true"><i></i></div>`;
  }
  function tickClocks() {
    const now = Date.now();
    document.querySelectorAll('[data-due]').forEach(n => {
      const left = Math.max(0, Math.round((new Date(n.dataset.due) - now) / 1000));
      const total = Number(n.dataset.total) || 300;
      const low = left <= Math.min(60, total * 0.2);
      n.classList.toggle('low', low);
      if (n.classList.contains('rq-count')) { const i = n.firstElementChild; if (i) i.style.width = Math.min(100, (left / total) * 100).toFixed(1) + '%'; return; }
      const b = n.querySelector('b'); if (b) b.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      n.setAttribute('aria-label', trf('{m} min {s} s left', { m: Math.floor(left / 60), s: left % 60 }));
    });
  }
  if (!window.__rqTicker) window.__rqTicker = setInterval(() => { if (document.querySelector('[data-due]')) tickClocks(); }, 1000);
  const tripTo = (r, forDriver) => (r.dropoff && r.dropoff.address && !r.openTrip
    ? `<strong>${e(r.dropoff.address)}</strong>${r.km ? `<small>${e(km(r.km))} ${e(tr('trip'))}</small>` : ''}`
    : `<strong>${e(tr(forDriver ? 'The rider tells you when you arrive' : 'You tell the driver when they arrive'))}</strong>`);
  function routeHTML(r, forDriver) {
    return `<div class="rq-route"><span class="dot" aria-hidden="true"></span><div><span class="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);">${e(tr('Pick-up'))}: </span><strong>${e(r.pickup.address)}</strong>${r.pickup.note ? `<small>📝 ${e(r.pickup.note)}</small>` : ''}${forDriver && r.pickupAwayKm != null ? `<small>${e(trf('{d} from you', { d: km(r.pickupAwayKm) }))}</small>` : ''}</div>
      <span class="sq" aria-hidden="true"></span><div><span class="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);">${e(tr('Destination'))}: </span>${tripTo(r, forDriver)}</div></div>`;
  }
  function requestCard(r) {
    const offer = r.status === 'pending_agreement';
    const h = r.negotiation || [];
    const answered = offer && h.length > 1;
    const head = r.shared ? (r.shared.seats === 1 ? 'Shared ride: a seat request' : 'Shared ride: a request for seats') : offer ? (answered ? 'The rider answered your fare' : 'Ride offer') : 'New ride request';
    const mine = h.filter(x => x.by === 'provider').pop();
    return `<section class="rq-req" aria-label="${e(tr(head))}" data-req="${e(r.id)}">
      <div class="rq-req-top"><div style="min-width:0;"><div class="rq-req-kind">${e(tr(head))} <small style="font-weight:400;color:var(--slate);">#${e(r.number)}</small></div>
        ${bigFare(r, r.fare)}
        <div>${r.cash ? `<span class="rq-tag cash">💵 ${e(tr('Cash'))}</span>` : `<span class="rq-tag">${e(tr('Paid in the app'))}</span>`}<span class="rq-tag">${PERSON} ${e(r.shared ? trf(r.shared.seats === 1 ? '{n} seat' : '{n} seats', { n: r.shared.seats }) : (r.passengers || 1))}</span>${r.rider && r.rider.name ? `<span class="rq-tag">${e(r.rider.forOther ? trf('{n} (booked by {b})', { n: r.rider.name, b: r.rider.bookedBy }) : r.rider.name)}</span>` : ''}</div></div>
        ${clockHTML(r.answerBy, dueFrom(r))}</div>
      ${countBarHTML(r.answerBy, dueFrom(r))}
      ${routeHTML(r, true)}
      ${answered && mine ? `<div class="rq-hist">${e(trf('You suggested {a}. The rider now offers {b}.', { a: shortFare(r, mine.amount), b: shortFare(r, r.fare) }))}</div>` : ''}
      <div class="rq-acts">
        <button type="button" class="rq-yes" onclick="ridesAnswer(${jsArg(r.id)},'accept')">${e(tr('Accept'))} ${e(shortFare(r, r.fare))}</button>
        ${offer ? `<button type="button" class="btn-sm btn-sm-outline" onclick="ridesSuggest(${jsArg(r.id)})">${e(tr('Suggest a fare'))}</button>` : ''}
        <button type="button" class="btn-sm btn-sm-outline" ${offer ? '' : 'style="grid-column:1 / -1;"'} onclick="ridesAnswer(${jsArg(r.id)},'decline')">${e(tr('Decline'))}</button>
      </div>
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap;"><span class="ver-note" style="margin:0;">${e(tr(r.cash ? 'Collect exactly this fare in cash at the end.' : 'The rider pays in the app before you go to them.'))}</span>
        <button type="button" class="btn-sm btn-sm-ghost" data-rides-silence onclick="ridesSilence()">${e(tr('Silence'))}</button></div>
    </section>`;
  }
  // the request rings until it is answered, silenced, or after 45 seconds
  function ringFor(list) {
    R.heard = R.heard || new Set();
    const asking = list.filter(x => x.status === 'pending_provider_confirmation' || (x.status === 'pending_agreement' && x.waitingOn === 'provider')).map(x => x.id + ':' + (x.negotiation || []).length);
    const fresh = asking.filter(k => !R.heard.has(k));
    fresh.forEach(k => R.heard.add(k));
    if (!asking.length) return stopRing();
    if (fresh.length && !R.ringStop && window.TrothenSounds) {
      try { R.ringStop = TrothenSounds.loop('ring'); } catch (x) { R.ringStop = null; }
      clearTimeout(R.ringEnd); R.ringEnd = setTimeout(stopRing, 45000);
    }
  }
  function stopRing() { clearTimeout(R.ringEnd); if (R.ringStop) { try { R.ringStop(); } catch (x) {} } R.ringStop = null; }
  window.ridesSilence = function () { stopRing(); document.querySelectorAll('[data-rides-silence]').forEach(b => { b.disabled = true; b.textContent = tr('Silenced'); }); };

  function driverMini(d) {
    return `<div class="rq-wait-who">${d.profilePhotoUrl ? `<img src="${e(d.profilePhotoUrl)}" alt="" style="width:48px;height:48px;border-radius:50%;object-fit:cover;"/>` : `<div aria-hidden="true" style="width:48px;height:48px;border-radius:50%;background:var(--navy);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;">${e(d.initials || (d.name || '?').slice(0, 1))}</div>`}
      <div style="min-width:0;"><div style="font-weight:700;color:var(--navy);">${e(d.name || tr('Driver'))}${d.rating ? ` <span style="font-weight:600;color:var(--slate);font-size:13.5px;">★ ${e(Number(d.rating).toFixed(1))}</span>` : ''}</div>
        <div style="font-size:13.5px;color:var(--slate);">${e(tr(VEH_NAME[d.vehicle] || d.vehicle || ''))}${d.make ? ' · ' + e(d.make) : ''}</div></div></div>`;
  }
  // v201: Walter: "can a map also show. how long should I wait for the passenger". After the fare is
  // agreed the driver sees one card: the fare, how long the rider has left to pay (a countdown), where
  // the pick-up is on a map (with the road from where they are), and plainly: don't set off yet; if the
  // rider doesn't pay in time the ride is cancelled and they are free for other riders.
  function driverWaitCard(r) {
    rqCss();
    const pay = r.status === 'awaiting_payment';
    const due = pay ? r.payDueAt : r.answerBy;
    const title = pay ? 'Fare agreed. Waiting for the rider to pay' : 'Waiting for the rider to answer your fare';
    return `<section class="rq-req" style="border-color:#E0A526;" aria-label="${e(tr(title))}">
      <div class="rq-req-top"><div style="min-width:0;"><div class="rq-req-kind">${e(tr(title))} <small style="font-weight:400;color:var(--slate);">#${e(r.number)}</small></div>
        ${bigFare(r, r.fare)}
        <div>${r.cash ? `<span class="rq-tag cash">💵 ${e(tr('Cash'))}</span>` : `<span class="rq-tag">${e(tr('Paid in the app'))}</span>`}<span class="rq-tag">${PERSON} ${e(r.passengers || 1)}</span>${r.rider && r.rider.name ? `<span class="rq-tag">${e(r.rider.forOther ? trf('{n} (booked by {b})', { n: r.rider.name, b: r.rider.bookedBy }) : r.rider.name)}</span>` : ''}</div></div>
        ${clockHTML(due, pay ? (r.agreedAt || dueFrom(r)) : dueFrom(r), pay ? 'to pay' : 'to answer')}</div>
      ${countBarHTML(due, pay ? (r.agreedAt || dueFrom(r)) : dueFrom(r))}
      ${routeHTML(r, true)}
      ${tripMapHTML(r)}
      <div style="padding:10px 12px;border-radius:10px;background:#FFF8E6;font-size:14.5px;">
        <strong>${e(tr(pay ? 'Don\'t set off yet.' : 'Wait for the rider\'s answer.'))}</strong>
        ${e(pay ? tr('You\'ll be told the moment the rider pays. Then go to the pick-up.') : tr('If they accept, you\'ll be told at once.'))}
        ${due ? e(trf(pay ? 'If they haven\'t paid by {t}, the ride is cancelled and you\'re free for other riders.' : 'If they haven\'t answered by {t}, the request ends and you\'re free for other riders.', { t: new Date(due).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) })) : ''}
      </div>
      ${r.negotiation && r.negotiation.length > 1 ? `<div style="margin-top:8px;">${fareTalkHTML(r, 'provider')}</div>` : ''}
      ${r.canCancel ? `<button type="button" class="btn-sm btn-sm-outline" style="width:100%;margin-top:10px;" onclick="ridesCancel(${jsArg(r.id)})">${e(tr('Cancel this ride'))}</button>` : ''}
    </section>`;
  }
  // v202: Walter: "how about ride sharing … the driver can switch it on or off". Shared rides work like
  // shared taxis: a driver switches them on, says where they are heading, how many seats are free and the
  // price of a seat. Riders going that way see the trip here and book a seat (or two); each seat is a
  // ride of its own (PIN, payment, rating), so the money and safety rules don't change.
  // v207: the run in words. A run that starts where the driver is now reads "Heading to X" (or "Through A → B").
  function runWords(t, own) {
    const r = t.route || [];
    const named = r.filter(p => !p.here).map(p => p.address);
    if (r.length < 2 || (r[0].here && named.length === 1)) return `${e(tr(own ? 'heading to' : 'Heading to'))} <strong>${e((named[0]) || (t.to && t.to.address) || '')}</strong>${t.roundTrip ? ', ' + e(tr('and back')) : ''}`;
    return `${e(tr(own ? (r[0].here ? 'running through' : 'running') : (r[0].here ? 'Runs through' : 'Runs')))} <strong>${named.map(e).join(' → ')}</strong>${t.roundTrip ? ', ' + e(tr('and back')) : ''}`;
  }
  function sharedHTML(r) {
    const list = (r && r.shared) || [];
    if (!list.length) return '';
    const q = R.quote || {};
    const card = (t) => {
      const d = t.driver || {}, first = String(d.name || '').split(/\s+/)[0];
      const price = t.perSeatLocal != null ? `${t.symbol || ''}${Number(t.perSeatLocal).toLocaleString()}` : money(t.perSeat);
      const seatsWanted = Math.min(q.pax || 1, t.seatsLeft);
      const total = t.perSeatLocal != null ? `${t.symbol || ''}${Number(t.perSeatLocal * seatsWanted).toLocaleString()}` : money(t.perSeat * seatsWanted);
      return `<div class="rq-drv rq-shared" data-shared="${e(t.id)}">
        <div class="rq-drv-top"><span class="rq-drv-face" aria-hidden="true">${e((d.initials || first[0] || '?').slice(0, 2))}</span>
          <div style="flex:1;min-width:0;"><div class="rq-drv-name">${e(first)} <span>${d.rating ? '★ ' + e(Number(d.rating).toFixed(1)) : e(tr('New'))}</span></div>
          <div class="rq-drv-sub">${e(tr(VEH_NAME[d.vehicle] || d.vehicle))}${d.make ? ' · ' + e(d.make) : ''} · <span class="rq-eta">${e(t.etaMin)} ${e(tr('min away'))}</span></div></div>
          <div style="text-align:right;"><div style="font:800 20px/1.1 var(--font-display,inherit);color:var(--navy);">${e(price)}</div><div style="font-size:12.5px;color:var(--slate);">${e(tr('per seat'))}</div></div></div>
        <div style="display:flex;align-items:center;gap:8px;margin:8px 0 4px;font-size:14.5px;"><span class="sq" aria-hidden="true" style="width:10px;height:10px;background:#12161F;flex:none;"></span><span>${runWords(t)}</span></div>
        <div style="font-size:13.5px;color:var(--slate);margin-bottom:8px;">${e(trf(t.seatsLeft === 1 ? '{n} seat left' : '{n} seats left', { n: t.seatsLeft }))} · ${e(tr('Other riders going the same way may share the car.'))}</div>
        ${q.b ? `<div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${r.appPay !== false ? `<button type="button" class="btn-sm btn-sm-primary" onclick="ridesSeat(${jsArg(t.id)},'app')">${e(trf(seatsWanted === 1 ? 'Book a seat · {p}' : 'Book {n} seats · {p}', { n: seatsWanted, p: total }))}</button>` : ''}
          ${t.cash ? `<button type="button" class="btn-sm btn-sm-outline" onclick="ridesSeat(${jsArg(t.id)},'cash')">💵 ${e(tr('Book, pay cash'))}</button>` : ''}</div>`
        : `<div class="ver-note" style="margin:0;">${e(tr('Add where you are getting off above (on the way), then find drivers again to book a seat.'))}</div>`}
      </div>`;
    };
    return `<h3 class="rq-h" id="rq-shared-head" style="margin-top:4px;">👥 ${e(tr('Shared rides going your way'))}</h3>
      <div class="ver-note" style="margin:-4px 0 10px;">${e(tr('Cheaper: you pay for your seat only, and the driver may pick up other riders on the way. Each seat has its own PIN and payment.'))}</div>
      ${list.map(card).join('')}
      <h3 class="rq-h">${e(tr('Or a ride of your own'))}</h3>`;
  }
  window.ridesSeat = async function (tripId, payment) {
    const q = R.quote; if (!q || !q.b) return showToast(tr('Add where you are getting off first'));
    const t = ((R.choose && R.choose.r && R.choose.r.shared) || (R.open && R.open.r && R.open.r.shared) || []).find(x => x.id === tripId); if (!t) return;
    const seats = Math.min(q.pax || 1, t.seatsLeft);
    const price = Math.round(t.perSeat * seats * 100) / 100;
    const cash = payment === 'cash';
    const g = guestOf(); if (!g) return;
    rideCheckout({ title: tr(seats === 1 ? 'Book a seat' : 'Book seats'), sub: `${q.an} → ${q.bn} · ${tr('shared ride')}`, price, cash, onConfirm: async () => {
      try {
        const res = await apiFetch('POST', '/rides', { ...g, sharedTripId: tripId, passengers: seats, expectedFare: price, payment: cash ? 'cash' : 'app', pickup: { latitude: q.a.latitude, longitude: q.a.longitude, address: q.an, note: q.note || '', accuracyM: q.a.source === 'gps' && q.a.accuracyM ? Math.round(q.a.accuracyM) : undefined }, dropoff: { latitude: q.b.latitude, longitude: q.b.longitude, address: q.bn } });
        const c = el('checkout'); if (c) c.remove();
        if (typeof handlePaymentStep === 'function' && handlePaymentStep(res && res.payment)) return;
        if (typeof showResult === 'function') showResult({ icon: '👥', title: tr('Seat requested'), lines: [tr('The driver accepts or declines in a few minutes.'), cash ? tr('Pay the driver in cash at the end, exactly the price shown.') : tr('Your fare is held by Trothen and only paid to the driver when you confirm you arrived.')] });
        loadRiderPage();
      } catch (x) { const c = el('checkout'); if (c) c.remove(); showToast(x.message || tr('Could not book the seat')); if (x.data && ['SEATS_GONE', 'SHARED_GONE', 'PRICE_CHANGED'].includes(x.data.code)) window.ridesFindDrivers(); }
    } });
  };

  // the driver's switch
  function sharedDriverCard(d) {
    const sp = d.sharedPrice; if (!sp || d.status !== 'approved') return '';
    const t = d.shared;
    const loc = (n) => (sp.rate ? `${sp.symbol || ''}${Math.round(n * sp.rate).toLocaleString()}` : money(n));
    if (!t) R.sharedEditing = false;
    if (t && !R.sharedEditing) {
      const price = t.perSeatLocal != null ? `${t.symbol || ''}${Number(t.perSeatLocal).toLocaleString()}` : money(t.perSeat);
      return `<div class="panel" id="rd-shared"><div class="panel-title">👥 ${e(tr('Shared rides'))}</div>
        <div class="rq-status" style="--st:#1F7A55;"><span class="rq-status-dot" aria-hidden="true"></span>
          <div style="flex:1;min-width:0;"><div style="font-weight:800;color:#1F6B49;font-size:17px;">${e(tr('On'))}: ${runWords(t, true)}</div>
          <div style="font-size:14px;color:var(--slate);">${e(price)} ${e(tr('per seat'))} · ${e(trf('{a} of {b} seats booked', { a: t.taken, b: t.seats }))} · ${e(tr('switches off by itself at'))} ${e(new Date(t.closesAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}</div></div>
          <button type="button" class="btn-sm btn-sm-outline" onclick="ridesSharedOff()">${e(tr('Switch off'))}</button></div>
        <div style="margin-top:8px;"><button type="button" class="rq-link" onclick="ridesSharedChange()">${e(tr('Change the run, seats or price'))}</button></div>
        <div class="ver-note" style="margin-top:8px;">${e(tr('Riders going your way book seats; you accept or decline each one. While shared rides are on you get no private ride requests. Switching off stops new seats; riders already booked carry on.'))}</div></div>`;
    }
    const seatOpts = Array.from({ length: sp.seatsMax }, (_, i) => i + 1).map(n => `<option value="${n}" ${n === sp.seatsMax ? 'selected' : ''}>${n}</option>`).join('');
    return `<div class="panel" id="rd-shared"><div class="panel-title">👥 ${e(tr('Shared rides'))}</div>
      <div class="ver-note" style="margin:0 0 12px;">${e(tr(R.sharedEditing ? 'Change your run, seats or price. Riders already booked carry on.' : 'Off. Switch on to carry several riders going your way, each paying for a seat, like a shared taxi.'))}</div>
      ${d.online ? `${d.sharedLast && d.sharedLast.to && !R.sharedEditing ? `<div class="rq-box" style="padding:12px;margin-bottom:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;"><div style="flex:1;min-width:180px;font-size:14.5px;">${e(tr('Your last run'))}: <strong>${e([d.sharedLast.from ? d.sharedLast.from.address : tr('where you are'), ...(d.sharedLast.via || []).map(v => v.address), d.sharedLast.to.address].join(' → '))}</strong>${d.sharedLast.roundTrip ? ', ' + e(tr('and back')) : ''}</div><button type="button" class="btn-sm btn-sm-primary" onclick="ridesSharedUseLast()">${e(tr('Use it'))}</button></div>` : ''}
      <div class="form-label" style="margin:0 0 6px;font-weight:700;">${e(tr('Where do you run?'))}</div>
      <div class="ver-note" style="margin:0 0 8px;">${e(tr('Riders whose pick-up and drop-off are both on your route, in your direction, can book. Add the places you pass through, so the route follows your road.'))}</div>
      <div class="rq-box" style="padding:12px;">${pinBox('sharedfrom', 'Where your run starts')}
        ${Array.from({ length: R.sharedVia || 0 }, (_, i) => `<div style="position:relative;">${pinBox('sharedvia' + (i + 1), 'A place on the way')}<button type="button" class="rq-link" style="margin:-4px 0 6px 30px;" onclick="ridesSharedVia(-1, ${i + 1})">${e(tr('Remove this place'))}</button></div>`).join('')}
        ${(R.sharedVia || 0) < 3 ? `<button type="button" class="rq-link" style="margin:2px 0 8px 30px;" onclick="ridesSharedVia(1)">+ ${e(tr('Add a place on the way'))}</button>` : ''}
        ${pinBox('sharedto', 'Where your run ends')}</div>
      <div id="rd-shared-runmap" role="img" aria-label="${e(tr('Map of your run'))}" style="height:200px;border-radius:12px;overflow:hidden;border:1px solid var(--border);background:#E6EBF0;margin-top:10px;display:none;"></div>
      <label style="display:flex;gap:10px;align-items:flex-start;margin-top:10px;font-size:15px;cursor:pointer;min-height:44px;"><input type="checkbox" id="rd-shared-back" onchange="ridesDrawRunMap()" style="width:22px;height:22px;margin-top:1px;flex:none;"/> <span>${e(tr('I run back the same way (back and forth)'))}</span></label>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px;">
        <div class="form-group" style="flex:1;min-width:120px;margin:0;"><label class="form-label" for="rd-shared-seats">${e(tr('Free seats'))}</label><select class="form-input" id="rd-shared-seats">${seatOpts}</select></div>
        <div class="form-group" style="flex:2;min-width:170px;margin:0;"><label class="form-label" for="rd-shared-price">${e(tr('Price per seat'))}${sp.rate ? ' (' + e(sp.symbol || '') + ')' : ' (US$)'}</label><input class="form-input" id="rd-shared-price" type="number" inputmode="decimal" min="1" step="1" placeholder="${e(trf('at least {m}', { m: loc(sp.floor) }))}"/></div>
      </div>
      <div class="ver-note" style="margin-top:6px;">${e(trf('At least {m}, and no more than a whole private ride there.', { m: loc(sp.floor) }))}</div>
      <button type="button" class="confirm-btn" style="margin-top:12px;" onclick="ridesSharedOn()">${e(tr(R.sharedEditing ? 'Save the changes' : 'Switch on shared rides'))}</button>${R.sharedEditing ? `<button type="button" class="btn-sm btn-sm-outline" style="margin-top:8px;width:100%;min-height:44px;" onclick="R_sharedCancel()">${e(tr('Keep it as it was'))}</button>` : ''}`
      : `<div class="ver-note" style="margin:0;">${e(tr('Set yourself Available first, then switch shared rides on.'))}</div>`}
    </div>`;
  }
  // v207: the run: where it starts (or where the driver is now), up to 3 places on the way, where it ends,
  // and back and forth. What the driver types is kept if the page redraws.
  const SHARED_PREFIXES = () => ['sharedfrom', ...Array.from({ length: R.sharedVia || 0 }, (_, i) => 'sharedvia' + (i + 1)), 'sharedto'];
  function placeOf(prefix) {
    const pin = JOB_PIN[prefix]; if (!pin) return null;
    const name = ((el(prefix + '-name') || {}).value || '').trim() || ((el(prefix + '-q') || {}).value || '').trim();
    return { latitude: pin.latitude, longitude: pin.longitude, address: name };
  }
  function saveSharedDraft() {
    if (R.sharedDraftSet) { R.sharedDraftSet = false; return; } // just set on purpose: keep it
    if (!el('rd-shared-price')) return;
    const names = {}; for (const p of SHARED_PREFIXES()) { const n = el(p + '-name'); if (n && n.value) names[p] = n.value; }
    R.sharedDraft = { names, back: !!(el('rd-shared-back') || {}).checked, seats: (el('rd-shared-seats') || {}).value, price: (el('rd-shared-price') || {}).value };
  }
  function restoreSharedDraft() {
    for (const p of SHARED_PREFIXES()) if (JOB_PIN[p] && el(p + '-pin-status') && typeof renderJobPin === 'function') renderJobPin(p);
    const g = R.sharedDraft; if (!g || !el('rd-shared-price')) return;
    for (const [p, v] of Object.entries(g.names || {})) { const n = el(p + '-name'); if (n && !n.value) n.value = v; }
    if (el('rd-shared-back')) el('rd-shared-back').checked = !!g.back;
    if (g.seats && el('rd-shared-seats')) el('rd-shared-seats').value = g.seats;
    if (g.price && el('rd-shared-price') && !el('rd-shared-price').value) el('rd-shared-price').value = g.price;
    window.ridesDrawRunMap();
  }
  // v207: one map of the whole run: where it starts (or where the driver is), the places on the way, the end
  let runMap = null;
  window.ridesDrawRunMap = async function () {
    const box = el('rd-shared-runmap'); if (!box) return;
    const here = ((R.drv || {}).lastLocation) || null;
    const pts = SHARED_PREFIXES().map(p => JOB_PIN[p]).filter(Boolean);
    const start = JOB_PIN.sharedfrom || here;
    const line = [start, ...SHARED_PREFIXES().filter(p => p !== 'sharedfrom').map(p => JOB_PIN[p]).filter(Boolean)].filter(Boolean);
    if (!pts.length) { box.style.display = 'none'; return; }
    box.style.display = '';
    if (typeof loadLeaflet !== 'function' || !(await loadLeaflet()) || !window.L || !el('rd-shared-runmap')) return;
    try {
      if (runMap && runMap.getContainer() !== el('rd-shared-runmap')) { try { runMap.remove(); } catch (x) {} runMap = null; }
      if (!runMap) { runMap = L.map(el('rd-shared-runmap'), { zoomControl: false, attributionControl: true, trothenQuiet: true, noTrothenControls: true }); L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap', trothenQuiet: true }).addTo(runMap); runMap._runLayer = L.layerGroup().addTo(runMap); }
      const g = runMap._runLayer; g.clearLayers();
      const ll = line.map(p => [p.latitude, p.longitude]);
      if (ll.length > 1) L.polyline(ll, { color: '#12161F', weight: 4, opacity: 0.85, dashArray: el('rd-shared-back') && el('rd-shared-back').checked ? '10 6' : null }).addTo(g);
      line.forEach((p, i) => L.circleMarker([p.latitude, p.longitude], { radius: i === line.length - 1 ? 8 : 6, color: '#fff', weight: 3, fillColor: i === line.length - 1 ? '#12161F' : '#1A73E8', fillOpacity: 1 }).addTo(g));
      if (ll.length > 1) runMap.fitBounds(L.latLngBounds(ll).pad(0.2)); else runMap.setView(ll[0], 15);
      setTimeout(() => { try { runMap.invalidateSize(); } catch (x) {} }, 200);
    } catch (x) { /* the map is a help, not needed */ }
  };
  window.ridesSharedVia = function (step, which) {
    saveSharedDraft(); R.sharedDraftSet = true;
    if (step < 0) { // remove place n: move the ones after it up
      const n = R.sharedVia || 0;
      for (let i = which; i < n; i++) { JOB_PIN['sharedvia' + i] = JOB_PIN['sharedvia' + (i + 1)]; if (R.sharedDraft) R.sharedDraft.names['sharedvia' + i] = R.sharedDraft.names['sharedvia' + (i + 1)] || ''; }
      delete JOB_PIN['sharedvia' + n]; if (R.sharedDraft) delete R.sharedDraft.names['sharedvia' + n];
      R.sharedVia = Math.max(0, n - 1);
    } else R.sharedVia = Math.min(3, (R.sharedVia || 0) + 1);
    R.lastHtml = null; loadDriverPage();
    if (step > 0) setTimeout(() => { const q = el('sharedvia' + R.sharedVia + '-q'); if (q) q.focus(); }, 400);
  };
  window.ridesSharedUseLast = function () {
    const l = (R.drv || {}).sharedLast; if (!l) return;
    const sp = (R.drv || {}).sharedPrice || {};
    const set = (p, v) => { if (v) JOB_PIN[p] = { latitude: v.latitude, longitude: v.longitude, accuracyM: null, source: 'place', at: Date.now() }; else delete JOB_PIN[p]; };
    set('sharedfrom', l.from); (l.via || []).forEach((v, i) => set('sharedvia' + (i + 1), v)); set('sharedto', l.to);
    R.sharedVia = (l.via || []).length;
    const names = { sharedto: l.to.address }; if (l.from) names.sharedfrom = l.from.address; (l.via || []).forEach((v, i) => { names['sharedvia' + (i + 1)] = v.address; });
    R.sharedDraft = { names, back: !!l.roundTrip, seats: String(l.seats || ''), price: l.perSeat ? String(sp.rate ? Math.round(l.perSeat * sp.rate) : l.perSeat) : '' };
    R.sharedDraftSet = true; R.lastHtml = null; loadDriverPage();
  };
  window.ridesSharedChange = function () {
    const t = (R.drv || {}).shared; if (!t) return;
    const sp = (R.drv || {}).sharedPrice || {};
    const r = t.route && t.route.length > 1 ? t.route.map(p => (p.here ? null : p)) : [null, t.to];
    const set = (p, v) => { if (v) JOB_PIN[p] = { latitude: v.latitude, longitude: v.longitude, accuracyM: null, source: 'place', at: Date.now() }; };
    set('sharedfrom', r[0]); r.slice(1, -1).forEach((v, i) => set('sharedvia' + (i + 1), v)); set('sharedto', r[r.length - 1]);
    R.sharedVia = Math.max(0, r.length - 2);
    const names = { sharedto: r[r.length - 1].address }; if (r[0]) names.sharedfrom = r[0].address; r.slice(1, -1).forEach((v, i) => { names['sharedvia' + (i + 1)] = v.address; });
    R.sharedDraft = { names, back: !!t.roundTrip, seats: String(t.seats), price: String(t.perSeatLocal != null ? t.perSeatLocal : t.perSeat) };
    R.sharedEditing = true; R.sharedDraftSet = true; R.lastHtml = null; loadDriverPage();
  };
  window.ridesSharedOn = async function () {
    const d = R.drv || {}; const sp = d.sharedPrice || {};
    const to = placeOf('sharedto');
    if (!to) { showToast(tr('Choose where your run ends')); const q = el('sharedto-q'); if (q) q.focus(); return; }
    if (!to.address) { showToast(tr('Type the name of the place your run ends')); const n = el('sharedto-name'); if (n) n.focus(); return; }
    const from = placeOf('sharedfrom');
    if (from && !from.address) { showToast(tr('Type the name of the place your run starts')); const n = el('sharedfrom-name'); if (n) n.focus(); return; }
    const via = [];
    for (let i = 1; i <= (R.sharedVia || 0); i++) {
      const v = placeOf('sharedvia' + i);
      if (!v) { showToast(tr('Choose the place on the way, or remove it')); const q = el('sharedvia' + i + '-q'); if (q) q.focus(); return; }
      if (!v.address) { showToast(tr('Type the name of the place on the way')); const n = el('sharedvia' + i + '-name'); if (n) n.focus(); return; }
      via.push(v);
    }
    const typed = Number((el('rd-shared-price') || {}).value);
    if (!(typed > 0)) { showToast(tr('Type the price of a seat')); const p = el('rd-shared-price'); if (p) p.focus(); return; }
    const perSeat = sp.rate ? Math.round(typed / sp.rate * 100) / 100 : typed;
    try {
      await apiFetch('POST', '/rides/driver/shared', { ...(from ? { from } : {}), via, to, roundTrip: !!(el('rd-shared-back') || {}).checked, seats: Number(el('rd-shared-seats').value), perSeat });
      showToast(tr(R.sharedEditing ? 'Your run is changed' : 'Shared rides are on'));
      for (const p of SHARED_PREFIXES()) delete JOB_PIN[p];
      R.sharedVia = 0; R.sharedDraft = null; R.sharedDraftSet = true; R.sharedEditing = false; R.lastHtml = null; loadDriverPage();
    } catch (x) { showToast(x.message || tr('Could not switch shared rides on')); }
  };
  window.R_sharedCancel = function () { for (const p of SHARED_PREFIXES()) delete JOB_PIN[p]; R.sharedVia = 0; R.sharedDraft = null; R.sharedDraftSet = true; R.sharedEditing = false; R.lastHtml = null; loadDriverPage(); };
  window.ridesSharedOff = async function () {
    try { await apiFetch('DELETE', '/rides/driver/shared'); showToast(tr('Shared rides are off')); R.lastHtml = null; loadDriverPage(); }
    catch (x) { showToast(x.message || tr('Could not switch it off')); }
  };
  function riderWaiting(r) {
    rqCss();
    const d = r.driver || {};
    const who = (d.name || tr('the driver'));
    const counter = r.status === 'pending_agreement' && r.waitingOn === 'customer';
    const pay = r.status === 'awaiting_payment';
    const h = r.negotiation || [];
    const myLast = h.filter(x => x.by === 'customer').pop();
    let title, sub, body = '', acts = '';
    if (pay) {
      title = tr('Fare agreed. Pay to confirm your ride');
      sub = trf('{who} goes to you as soon as you pay.', { who });
      body = `<div style="margin:6px 0;">${bigFare(r, r.fare)}</div>${r.payDueAt ? countBarHTML(r.payDueAt, r.createdAt) + `<p>${e(tr('Pay by'))} ${e(when(r.payDueAt))}</p>` : ''}`;
      acts = `<button class="confirm-btn" onclick="ridesPay(${jsArg(r.id)})">💳 ${e(tr('Pay'))} ${money(r.totalPaid)}</button>`;
    } else if (counter) {
      title = trf('{who} suggests a fare', { who });
      sub = myLast ? trf('You offered {a}.', { a: shortFare(r, myLast.amount) }) : '';
      body = `<div style="margin:6px 0;">${bigFare(r, r.fare)}</div>${countBarHTML(r.answerBy, dueFrom(r))}<p>${e(tr('Answer by'))} ${e(when(r.answerBy))}. ${e(tr('Nothing is paid until you both agree the fare.'))}</p>`;
      acts = `<button class="confirm-btn" onclick="ridesAgree(${jsArg(r.id)})">${e(tr('Accept'))} ${e(shortFare(r, r.fare))}</button><button class="btn-sm btn-sm-outline" onclick="ridesSuggest(${jsArg(r.id)})">${e(tr('Suggest another fare'))}</button>`;
    } else {
      const offer = r.status === 'pending_agreement';
      title = offer ? trf('Waiting for {who} to answer', { who }) : trf('Waiting for {who} to accept', { who });
      sub = offer ? trf('Your offer: {a}', { a: shortFare(r, r.fare) }) : trf('Fare: {a}', { a: shortFare(r, r.fare) });
      body = `<div class="rq-pulse" aria-hidden="true"><i></i></div>${countBarHTML(r.answerBy, dueFrom(r))}<p>${e(tr('Answer due by'))} ${e(when(r.answerBy))}.</p>
        ${r.autoMatch ? `<p>${e(trf('Driver {n} of up to {m}. If they can\'t take it, Trothen sends your offer to the next nearest driver by itself.', { n: r.autoMatch.step, m: r.autoMatch.max }))}</p>` : `<p>${e(tr(offer ? 'They can accept your offer or suggest another fare.' : 'If there is no answer, you are refunded automatically.'))}</p>`}`;
    }
    return `<section class="rq-wait" aria-live="polite" aria-label="${e(title)}">
      <h3>${e(title)}</h3>${sub ? `<p>${e(sub)}</p>` : ''}${r.shared ? `<p>👥 ${e(trf(r.shared.seats === 1 ? 'Shared ride: {n} seat. Other riders going the same way may share the car.' : 'Shared ride: {n} seats. Other riders going the same way may share the car.', { n: r.shared.seats }))}</p>` : ''}${r.guest ? `<p><strong>${e(trf('For {n}', { n: r.guest.name }))}</strong></p>` : ''}
      ${driverMini(d)}
      ${body}
      <div style="text-align:left;max-width:420px;margin:10px auto 0;">${routeHTML(r, false)}</div>
      ${r.cash ? `<p style="font-size:13.5px;">💵 ${e(tr('Cash ride: you pay the driver at the end.'))}</p>` : ''}
      <div class="rq-wait-acts">${acts}${r.canCancel ? `<button class="btn-sm btn-sm-outline" onclick="ridesCancel(${jsArg(r.id)})">${e(tr(pay || counter ? 'Cancel' : 'Cancel request'))}</button>` : ''}</div>
      <div class="ver-note" style="margin-top:10px;">#${e(r.number)}</div>
    </section>`;
  }

  // after the ride
  const RATE_GOOD = ['Safe driving', 'Friendly', 'Clean vehicle', 'On time', 'Knew the way'];
  const RATE_BAD = ['Unsafe driving', 'Rude', 'Late', 'Dirty vehicle', 'Wrong route', 'Asked for more money'];
  const STAR = '<svg width="34" height="34" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.6l2.9 6 6.6.8-4.9 4.6 1.3 6.5L12 17.3l-5.9 3.2 1.3-6.5L2.5 9.4l6.6-.8z"/></svg>';
  const rateSkipped = (id) => { try { return sessionStorage.getItem('rq-rate-skip-' + id) === '1'; } catch (x) { return !!(R.skipRate && R.skipRate[id]); } };
  function rateCard(r) {
    rqCss();
    const d = r.driver || {};
    const id = e(r.id);
    return `<section class="rq-rate" id="rate-${id}" aria-labelledby="rate-h-${id}">
      <h3 id="rate-h-${id}" style="font:700 21px/1.25 var(--font-display,inherit);color:var(--navy);margin:0;text-align:center;">${e(trf('How was your ride with {who}?', { who: d.name || tr('your driver') }))}</h3>
      <p style="text-align:center;font-size:13.5px;color:var(--slate);margin:4px 0 0;">${e(r.pickup.address)}${r.dropoff && r.dropoff.address && !r.openTrip ? ' → ' + e(r.dropoff.address) : ''} · ${e(new Date(r.endedAt || r.createdAt).toLocaleDateString())} · ${money(r.totalPaid)}</p>
      <fieldset class="rq-stars"><legend style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);">${e(tr('Your rating'))}</legend>
        ${[1, 2, 3, 4, 5].map(n => `<input type="radio" name="rate-${id}" id="rate-${id}-${n}" value="${n}" onchange="ridesRateStar(${jsArg(r.id)},${n})"/><label for="rate-${id}-${n}" title="${e(trf('{n} stars', { n }))}">${STAR}<span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);">${e(trf('{n} stars', { n }))}</span></label>`).join('')}
      </fieldset>
      <div id="rate-say-${id}" style="text-align:center;font-weight:700;color:var(--navy);min-height:20px;" aria-live="polite"></div>
      <div class="rq-chips" id="rate-tags-${id}"></div>
      <div id="rate-more-${id}" hidden><label class="rq-lbl" for="rate-note-${id}">${e(tr('Add a comment (optional)'))}</label><textarea class="form-input" id="rate-note-${id}" rows="2" maxlength="300" placeholder="${e(tr('Only the Trothen team and the driver see your words, not your full name.'))}"></textarea></div>
      <div class="rq-wait-acts" style="flex-direction:row;max-width:none;"><button class="btn-sm btn-sm-outline" style="flex:1;" onclick="ridesRateSkip(${jsArg(r.id)})">${e(tr('Not now'))}</button><button class="confirm-btn" style="flex:2;margin:0;" id="rate-send-${id}" disabled onclick="ridesRateSend(${jsArg(r.id)})">${e(tr('Send rating'))}</button></div>
      <div class="ver-note" style="text-align:center;margin-top:8px;">${e(tr('Something serious happened? Use Report a problem on the ride instead, so the Trothen team can act on it.'))}</div>
    </section>`;
  }
  const RATE_SAY = { 1: 'Terrible', 2: 'Bad', 3: 'Okay', 4: 'Good', 5: 'Excellent' };
  window.ridesRateStar = function (id, n) {
    const box = el('rate-' + id); if (!box) return;
    box.dataset.stars = n;
    box.querySelectorAll('.rq-stars label').forEach((l, i) => l.classList.toggle('on', i < n));
    const say = el('rate-say-' + id); if (say) say.textContent = tr(RATE_SAY[n]);
    const tags = n >= 4 ? RATE_GOOD : n <= 2 ? RATE_BAD : [...RATE_GOOD.slice(0, 3), ...RATE_BAD.slice(0, 3)];
    const t = el('rate-tags-' + id);
    if (t) t.innerHTML = `<div style="width:100%;text-align:center;font-size:13.5px;color:var(--slate);">${e(tr(n >= 4 ? 'What went well?' : 'What could be better?'))}</div>` + tags.map(x => `<button type="button" aria-pressed="false" data-tag="${e(x)}" onclick="this.setAttribute('aria-pressed', this.getAttribute('aria-pressed') === 'true' ? 'false' : 'true')">${e(tr(x))}</button>`).join('');
    const m = el('rate-more-' + id); if (m) m.hidden = false;
    const s2 = el('rate-send-' + id); if (s2) s2.disabled = false;
  };
  window.ridesRateSkip = function (id) {
    try { sessionStorage.setItem('rq-rate-skip-' + id, '1'); } catch (x) { R.skipRate = R.skipRate || {}; R.skipRate[id] = true; }
    const box = el('rate-' + id); if (box) box.remove();
  };
  window.ridesRateOpen = function (id) {
    try { sessionStorage.removeItem('rq-rate-skip-' + id); } catch (x) {} if (R.skipRate) delete R.skipRate[id];
    R.rateNow = id; R.riderHtml = null; loadRiderPage().then(() => { const b = el('rate-' + id); if (b) { b.scrollIntoView({ block: 'center' }); const f = b.querySelector('input'); if (f) f.focus(); } });
  };
  window.ridesRateSend = async function (id) {
    const box = el('rate-' + id); if (!box) return;
    const stars = Number(box.dataset.stars); if (!stars) return showToast(tr('Choose from 1 to 5 stars'));
    const tags = [...box.querySelectorAll('.rq-chips [aria-pressed="true"]')].map(b => b.dataset.tag);
    const note = ((el('rate-note-' + id) || {}).value || '').trim();
    const btn = el('rate-send-' + id); if (btn) btn.disabled = true;
    try {
      await apiFetch('POST', `/rides/${encodeURIComponent(id)}/rate`, { stars, tags, note: note || undefined });
      box.innerHTML = `<div style="text-align:center;padding:8px 0;"><div style="font:700 20px var(--font-display,inherit);color:var(--navy);">${e(tr('Thank you'))}</div><div style="font-size:14px;color:var(--slate);">${e(tr('Your rating helps keep rides on Trothen safe and good.'))}</div></div>`;
      R.riderHtml = null; setTimeout(() => loadRiderPage(), 2500);
    } catch (x) { if (btn) btn.disabled = false; showToast(x.message || tr('Could not send')); }
  };

  // v198: the booker sends the rider what they need: the driver, the plate, the PIN, the live link
  function guestText(r) {
    const d = r.driver || {};
    const lines = [trf('Hi {n}, I booked you a Trothen ride.', { n: r.guest.name.split(' ')[0] })];
    if (d.name) lines.push(trf('Driver: {d}, {v}{p}', { d: d.name, v: tr(VEH_NAME[d.vehicle] || d.vehicle || '') + (d.make ? ' ' + d.make : ''), p: d.plate ? ', ' + tr('plate') + ' ' + d.plate : '' }));
    lines.push(trf('Pick-up: {a}', { a: r.pickup.address }));
    if (r.pin) lines.push(trf('Your PIN: {p}. Check the plate, then give the driver this PIN. Never get in if the plate does not match.', { p: r.pin }));
    if (r.shareUrl) lines.push(trf('Follow the trip: {u}', { u: location.origin + r.shareUrl }));
    return lines.join('\n');
  }
  function guestBox(r) {
    const g = r.guest, ph = (g.phone || '').replace(/[^\d+]/g, ''), d = ph.replace(/\D/g, '');
    const t = encodeURIComponent(guestText(r));
    return `<div style="margin:10px 0;padding:12px 14px;border-radius:12px;background:var(--offwhite,#F2F4F6);">
      <div style="font-weight:700;color:var(--navy);">${e(trf('Riding: {n}', { n: g.name }))}</div>
      ${r.status === 'active' && ph ? `<div style="font-size:13.5px;color:var(--slate);margin:2px 0 8px;">${g.texted ? '✓ ' + e(tr('Trothen texted them the driver, the plate, the PIN and a link to follow the trip. You can also send it yourself:')) : e(tr('Send them the driver, the plate and the PIN:'))}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;"><a class="btn-sm btn-sm-primary" href="sms:${e(ph)}?&body=${t}">✉️ ${e(tr('Send by SMS'))}</a>${d.length >= 8 ? `<a class="btn-sm btn-sm-outline" href="https://wa.me/${e(d)}?text=${t}" target="_blank" rel="noopener">WhatsApp</a>` : ''}<a class="btn-sm btn-sm-outline" href="tel:${e(ph)}">📞 ${e(tr('Call'))}</a></div>` : ''}
    </div>`;
  }
  function riderTrip(r) {
    const d = r.driver || {};
    if (['pending_agreement', 'awaiting_payment', 'pending_provider_confirmation'].includes(r.status)) return riderWaiting(r); // v198
    if (r.status === 'pending_agreement' || r.status === 'awaiting_payment') { // v125 (kept for reference; v198 shows riderWaiting)
      const myTurn = r.status === 'pending_agreement' && r.waitingOn === 'customer';
      return `<div class="panel" style="border:2px solid var(--gold, #C9A227);">
        <div class="panel-title">${e(tr(r.status === 'awaiting_payment' ? 'Fare agreed: pay to confirm' : myTurn ? 'The driver suggests a fare' : 'Waiting for the driver to answer your fare'))} <small>#${e(r.number)}</small></div>
        <div style="font-size:15px;"><strong>${e(r.pickup.address)}</strong>${r.pickup.note ? ` <span style="font-size:13px;color:var(--slate);">(📝 ${e(r.pickup.note)})</span>` : ''} → <strong>${e(r.dropoff.address)}</strong> · ${e(km(r.km))} · ${e(d.name || '')}</div>
        ${r.negotiation ? fareTalkHTML(r, 'customer') : ''}
        ${r.answerBy && r.status === 'pending_agreement' ? `<div class="ver-note">${e(tr(myTurn ? 'Answer by' : 'The driver answers by'))} ${e(when(r.answerBy))}. ${e(tr('Nothing is paid until you both agree the fare.'))}</div>` : ''}
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
          ${myTurn ? `<button class="confirm-btn" style="max-width:280px;" onclick="ridesAgree(${jsArg(r.id)})">${e(tr('Accept'))} ${fareL(r, r.fare)}</button><button class="btn-sm btn-sm-outline" onclick="ridesSuggest(${jsArg(r.id)})">${e(tr('Suggest a fare'))}</button>` : ''}
          ${r.status === 'awaiting_payment' ? `<button class="confirm-btn" style="max-width:280px;" onclick="ridesPay(${jsArg(r.id)})">💳 ${e(tr('Pay'))} ${money(r.totalPaid)}</button>` : ''}
          ${r.canCancel ? `<button class="btn-sm btn-sm-outline" onclick="ridesCancel(${jsArg(r.id)})">${e(tr('Cancel'))}</button>` : ''}
        </div></div>`;
    }
    const waiting = r.status === 'pending_provider_confirmation';
    return `<div class="panel" style="border:2px solid ${r.sosCount ? '#C0392B' : 'var(--teal)'};">
      <div class="panel-title">${e(tr(waiting ? 'Waiting for your driver' : r.startedAt ? 'You are on your way' : 'Your driver is coming'))} <small>#${e(r.number)}</small></div>
      <div style="font-size:15px;"><strong>${e(r.pickup.address)}</strong>${r.pickup.note ? ` <span style="font-size:13px;color:var(--slate);">(📝 ${e(r.pickup.note)})</span>` : ''} → <strong>${e(r.dropoff.address)}</strong> · ${e(km(r.km))}</div>
      <div style="margin:10px 0;display:flex;gap:12px;align-items:center;">${d.profilePhotoUrl ? `<img src="${e(d.profilePhotoUrl)}" alt="" style="width:56px;height:56px;border-radius:50%;object-fit:cover;"/>` : `<div style="width:56px;height:56px;border-radius:50%;background:var(--navy);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;">${e(d.initials || '?')}</div>`}
        <div><div style="font-weight:700;color:var(--navy);">${e(d.name || '')}</div><div style="font-size:14px;color:var(--slate);">${e(tr(d.vehicle || ''))}${d.make ? ' · ' + e(d.make) : ''}${d.helmet ? ' · ' + e(tr('helmet for you')) : ''}</div>
        ${d.plate ? `<div style="margin-top:4px;display:inline-block;border:2px solid #222;border-radius:6px;padding:2px 10px;font-weight:800;letter-spacing:1px;background:#FFE680;">${e(d.plate)}</div>` : ''}</div></div>
      ${waiting ? `<div class="ver-note">${e(tr('Answer due by'))} ${e(when(r.answerBy))}. ${e(tr('If there is no answer you are refunded automatically.'))}</div>` : ''}
      ${r.shared ? `<div style="margin:8px 0;padding:10px 12px;border-radius:10px;background:#EEF2F6;font-size:14px;">👥 ${e(tr('Shared ride: the driver may pick up or drop off other riders on the way. Check the plate, and give your PIN only to your driver.'))}</div>` : ''}
      ${r.guest ? guestBox(r) : ''}
      ${r.pin ? `<div style="text-align:center;margin:12px 0;padding:14px;border-radius:12px;background:#EEF8F3;"><div style="font-size:13px;color:var(--slate);">${e(r.guest ? trf('{n}\'s trip PIN. Send it to them: they check the plate, then give the driver this PIN.', { n: r.guest.name.split(' ')[0] }) : tr('Your trip PIN. Check the plate, then give the driver this PIN.'))}</div><div style="font-size:44px;font-weight:800;letter-spacing:10px;color:var(--navy);">${e(r.pin)}</div></div>` : ''}
      ${r.status === 'active' ? riderLiveHTML(r) + contactRow(r.contact, '', r.id) : ''}
      ${r.cash ? `<div style="margin-top:8px;padding:10px 12px;border-radius:10px;background:#FFF6DD;border:1px solid #E0A526;font-size:14px;">💵 <strong>${e(tr('Cash ride.'))}</strong> ${e(tr('Pay the driver exactly'))} <strong>${fareL(r, r.payInCash)}</strong> ${e(tr('at the end. Nothing is held by Trothen. If the driver asks for more, do not pay it. Report it here.'))}</div>` : ''}
      ${r.autoReleaseAt ? `<div class="ver-note" style="margin-top:8px;">${e(tr(r.cash ? 'Your driver says you have arrived. If you do nothing, this ride is closed as complete on' : 'Your driver says you have arrived. If you do nothing, the fare is released to the driver on'))} ${e(new Date(r.autoReleaseAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}. ${e(tr('If something was wrong, use Report a Problem on the booking before then.'))}</div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
        ${r.canConfirm ? `<button class="confirm-btn" onclick="ridesConfirm(${jsArg(r.id)},${r.cash ? 'true' : 'false'})">✅ ${e(tr(r.cash ? 'I arrived safely and paid in cash' : 'I arrived safely, pay the driver'))}</button>` : ''}
        ${r.cash ? `<button class="btn-sm btn-sm-outline" onclick="ridesReport(${jsArg(r.id)})">📝 ${e(tr('Report a problem'))}</button>` : ''}
        ${r.shareUrl ? `<button class="btn-sm btn-sm-outline" onclick="ridesShare(${jsArg(r.shareUrl)})">🔗 ${e(tr('Share my trip'))}</button>` : ''}
        ${r.status === 'active' ? `<button class="btn-sm" style="background:#C0392B;color:#fff;" onclick="ridesSOS(${jsArg(r.id)})">🚨 ${e(tr('Emergency / SOS'))}</button>` : ''}
        ${r.canCancel ? `<button class="btn-sm btn-sm-outline" onclick="ridesCancel(${jsArg(r.id)})">${e(tr('Cancel ride'))}</button>` : ''}
      </div>
      <div class="ver-note" style="margin-top:10px;">${e(tr('Never get in if the plate or the driver does not match. Fare:'))} ${fareL(r, r.fare)} + ${money(r.fee)} ${e(tr('Trothen fee'))}.</div></div>`;
  }
  window.ridesReport = function (id) {
    v105Overlay('report-overlay', `<div class="modal-header"><button class="modal-close" onclick="v105Close('report-overlay')" aria-label="Close">✕</button><h3>${e(tr('Report a problem'))}</h3><p>${e(tr('Tell the Trothen team what happened on this ride.'))}</p></div>
      <div class="modal-body"><textarea class="form-input" id="report-note" rows="5" maxlength="500" placeholder="${e(tr('For example: the driver asked for more than the fare shown'))}"></textarea></div>
      <div class="modal-footer" style="display:flex;gap:10px;"><button class="btn-sm btn-sm-outline" style="flex:1;" onclick="v105Close('report-overlay')">${e(tr('Cancel'))}</button><button class="confirm-btn" style="flex:2;" onclick="ridesSendReport(${jsArg(id)})">${e(tr('Send'))}</button></div>`, 520);
  };
  window.ridesSendReport = async function (id) {
    try { await apiFetch('POST', `/rides/${encodeURIComponent(id)}/report`, { note: (el('report-note') || {}).value || '' }); v105Close('report-overlay'); showToast(tr('Thank you. The Trothen team has been told.')); }
    catch (x) { showToast(x.message || 'Could not send'); }
  };
  window.ridesConfirm = async function (id, cash) {
    if (!(await confirmDialog(cash ? tr('Confirm you arrived and paid the driver in cash?') : tr('Confirm you arrived? The driver is paid now.'), { confirmLabel: cash ? tr('Yes, I paid') : tr('Pay the driver') }))) return;
    try { await apiFetch('POST', `/rides/${encodeURIComponent(id)}/confirm`, {}); showToast(tr(cash ? 'Thank you. Ride complete.' : 'Thank you. The driver has been paid.')); loadRiderPage(); } catch (x) { showToast(x.message || 'Could not confirm'); }
  };
  window.ridesCancel = async function (id) {
    if (typeof cancelCheckFirst === 'function' && !(await cancelCheckFirst(id))) return; // v222
    if (!(await confirmDialog(tr('Cancel this ride? Your money comes back.'), { confirmLabel: tr('Cancel ride'), danger: true }))) return;
    try { await apiFetch('POST', `/contracts/${encodeURIComponent(id)}/cancel`, { reason: 'customer_request' }); showToast(tr('Cancelled and refunded')); ridesReload(); } catch (x) { showToast(x.message || 'Could not cancel'); }
  };
  window.ridesShare = async function (path) {
    const url = location.origin + path;
    try { if (navigator.share) { await navigator.share({ title: 'Follow my trip', text: tr('Follow my Trothen ride live:'), url }); return; } } catch (x) { /* fall back to copy */ }
    try { await navigator.clipboard.writeText(url); showToast(tr('Link copied. Send it to someone you trust.')); } catch (x) { prompt(tr('Copy this link'), url); }
  };
  window.ridesSOS = async function (id) {
    if (!(await confirmDialog(tr('Send an emergency alert to the Trothen team? If you are in danger also call your local emergency number.'), { confirmLabel: tr('Send alert'), danger: true }))) return;
    const fix = await here();
    try { const r = await apiFetch('POST', `/rides/${encodeURIComponent(id)}/sos`, { latitude: fix ? fix.latitude : undefined, longitude: fix ? fix.longitude : undefined }); showToast(r.message || tr('Alert sent')); } catch (x) { showToast(x.message || 'Could not send the alert. Call your local emergency number.'); }
  };

  // ── DRIVER ───────────────────────────────────────────────────────────
  // v171: Walter, on the driver's "Trip in progress": "I am not seeing the
  // map". The driver's card had only the words "Pickup → Destination" and two
  // small compass links. Ride apps (Uber, Bolt) show the driver a map: where
  // they are, where the rider is waiting, where the trip ends, and the road
  // between, with one big button to start turn-by-turn navigation.
  //   Before the pick-up: the driver's position, the pick-up, and the road there.
  //   During the trip:    the driver's position, the drop-off, and the road there.
  // The driver's dot follows their phone while the page is open. If location
  // is blocked, the map shows their last known position and says so.
  function tripMapHTML(r) {
    return `<div class="rd-guide" id="rd-guide-${e(r.id)}" aria-live="polite" style="display:none;align-items:center;gap:12px;padding:10px 12px;margin:2px 0 8px;border-radius:12px;background:#F2F7FF;border:1px solid #C9DBF7;"></div>
      <div class="rd-trip-map" id="rd-map-${e(r.id)}" data-ride="${e(r.id)}" style="height:clamp(220px,40vh,420px);border-radius:12px;overflow:hidden;margin:4px 0 10px;background:#E8ECEF;"></div>
      <div class="ver-note" id="rd-map-note-${e(r.id)}" style="margin:-4px 0 8px;display:none;"></div>`;
  }
  function stopWords(pin, fallback) {
    const own = String((pin && pin.address) || '').trim();
    const generic = !own || /^(pickup|pick-up|destination|drop-?off)$/i.test(own);
    return { title: generic ? tr(fallback) : own, line: typeof placeLineHTML === 'function' ? placeLineHTML(pin) : '' };
  }
  // v172: for the driver: a moved meeting point, a pin that may be off, the rider's photo of the spot.
  function pinHelpHTML(r) {
    const bits = [];
    if (r.pickupMoved) bits.push(`<div style="margin-top:4px;font-size:13.5px;color:#1F5FBF;font-weight:600;">📍 ${e(trf('The rider moved the meeting point {n} m. The map shows the new spot.', { n: r.pickupMoved.meters }))}</div>`);
    else if (r.pickup.accuracyM > ROUGH_PIN_M) bits.push(`<div style="margin-top:4px;font-size:13.5px;color:#8C6423;">⚠️ ${e(trf('The rider\'s pin may be up to {n} m off. Look around the spot, or send a message.', { n: r.pickup.accuracyM }))}</div>`);
    if (r.pickupPhoto) bits.push(`<div style="display:flex;gap:10px;align-items:center;margin-top:6px;"><img class="rd-photo" data-ride="${e(r.id)}" hidden onload="this.hidden=false" onerror="this.hidden=true" alt="${e(tr('Photo of where the rider is waiting'))}" style="width:120px;height:90px;object-fit:cover;border-radius:8px;background:#E8ECEF;cursor:pointer;" onclick="ridesPhotoBig(this)"/><span style="font-size:13px;color:var(--slate);">${e(tr('The rider\'s photo of where they are waiting. Tap to see it bigger.'))}</span></div>`);
    return bits.join('');
  }
  function tripStopsHTML(r) {
    const next = r.startedAt ? r.dropoff : r.pickup;
    const a = stopWords(r.pickup, 'Pick-up'), b = r.openTrip ? { title: tr('The rider tells you when you arrive'), line: '' } : stopWords(r.dropoff, 'Destination'); // v201: not "Where you tell the driver" on the driver's screen
    const navTo = (pin) => `${pin.latitude},${pin.longitude}`;
    return `<div style="display:grid;gap:8px;margin-bottom:6px;">
        <div style="display:flex;gap:10px;align-items:flex-start;${r.startedAt ? 'opacity:.6;' : ''}"><span style="width:12px;height:12px;border-radius:50%;background:#1A73E8;border:2px solid #fff;box-shadow:0 0 0 1px #1A73E8;margin-top:5px;flex:none;"></span>
          <div style="min-width:0;"><div style="font-size:12px;color:var(--slate);text-transform:uppercase;letter-spacing:.04em;">${e(tr('Pick-up'))}</div><strong>${e(a.title)}</strong>${r.pickup.note ? ` <span style="font-size:13px;color:var(--slate);">(📝 ${e(r.pickup.note)})</span>` : ''}${a.line}${r.startedAt ? '' : pinHelpHTML(r)}</div></div>
        <div style="display:flex;gap:10px;align-items:flex-start;"><span style="width:12px;height:12px;background:#12161F;border:2px solid #fff;box-shadow:0 0 0 1px #12161F;margin-top:5px;flex:none;"></span>
          <div style="min-width:0;"><div style="font-size:12px;color:var(--slate);text-transform:uppercase;letter-spacing:.04em;">${e(tr('Destination'))}</div><strong>${e(b.title)}</strong>${b.line}</div></div>
      </div>
      ${next && next.latitude != null ? `<a class="btn-sm btn-sm-primary" style="display:inline-flex;align-items:center;gap:6px;text-decoration:none;margin:4px 0 6px;" href="https://www.google.com/maps/dir/?api=1&destination=${navTo(next)}&travelmode=driving" target="_blank" rel="noopener" onclick="if (window.TrothenMap && TrothenMap.openNav) { event.preventDefault(); TrothenMap.openNav(${e(JSON.stringify({ latitude: next.latitude, longitude: next.longitude }))}, ${e(JSON.stringify(r.startedAt ? tr('To the destination') : tr('To the pick-up')))}); }">🧭 ${e(tr(r.startedAt ? 'Navigate to the destination' : 'Navigate to the pick-up'))}</a>` : `<div class="ver-note" style="margin:4px 0 6px;">${e(tr('The rider did not pin a destination: ask them where they are going.'))}</div>`}`;
  }
  async function drawDriverMaps() {
    const boxes = Array.from(document.querySelectorAll('.rd-trip-map'));
    if (!boxes.length) return;
    if (!window.L && typeof loadLeaflet === 'function') { try { await loadLeaflet(); } catch (x) {} }
    for (const box of boxes) {
      if (!window.L || !box.isConnected) { box.style.display = 'none'; continue; }
      const r = (R.list || []).find(x => x.id === box.dataset.ride); if (!r) continue;
      try {
        const map = L.map(box, { zoomControl: true, attributionControl: true });
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap', trothenQuiet: true }).addTo(map);
        const hasDrop = r.dropoff && r.dropoff.latitude != null; // v197: a ride booked without a destination
        const a = [r.pickup.latitude, r.pickup.longitude], b = hasDrop ? [r.dropoff.latitude, r.dropoff.longitude] : a;
        if (!r.startedAt && r.pickup.accuracyM > 30 && r.pickup.accuracyM < 2000) L.circle(a, { radius: r.pickup.accuracyM, color: '#1A73E8', weight: 1, fillOpacity: 0.08, interactive: false }).addTo(map); // v172: where the rider may really be
        L.circleMarker(a, { radius: 9, color: '#fff', weight: 3, fillColor: '#1A73E8', fillOpacity: 1 }).addTo(map).bindTooltip(tr('Pick-up'), { permanent: !r.startedAt, direction: 'top', offset: [0, -8], className: 'ride-map-label' });
        if (hasDrop) L.marker(b, { icon: L.divIcon({ className: '', html: '<div style="width:16px;height:16px;background:#12161F;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }) }).addTo(map).bindTooltip(tr('Destination'), { permanent: !!r.startedAt, direction: 'top', offset: [0, -10], className: 'ride-map-label' });
        const target = r.startedAt && hasDrop ? r.dropoff : r.pickup;
        const st = { map, me: null, from: null };
        const fit = () => { try { const pts = [a, b]; if (st.me) pts.push(st.me.getLatLng()); map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 16 }); } catch (x) {} };
        const putMe = async (fix, stale) => {
          const ll = [fix.latitude, fix.longitude];
          if (!st.me) { st.me = L.marker(ll, { icon: mapVeh((R.drv && R.drv.vehicle) || 'car', fix.heading), zIndexOffset: 1000 }).addTo(map).bindTooltip(tr('You'), { direction: 'top', offset: [0, -14] }); st.me.__last = { latitude: ll[0], longitude: ll[1] }; }
          else { turnVeh(st.me, ll); st.me.setLatLng(ll); }
          const note = el('rd-map-note-' + r.id);
          if (note) { note.style.display = stale ? '' : 'none'; note.textContent = stale ? tr('Your location is blocked, so the map shows where you last were. Allow location for this site to follow your position.') : ''; }
          // The road to where they go next, from where they are (redrawn after moving ~300 m).
          if (window.TrothenMap && TrothenMap.drawRoute && (!st.from || Math.abs(st.from[0] - ll[0]) + Math.abs(st.from[1] - ll[1]) > 0.003)) {
            st.from = ll; await TrothenMap.drawRoute(map, { latitude: ll[0], longitude: ll[1] }, target, { slot: 'drive', color: '#1A73E8' });
          }
          if (!st.fitted) { st.fitted = true; fit(); }
          if (!stale && fix.fresh) guideDriver(r, fix, target);
        };
        fit();
        // The trip itself, pick-up to drop-off, in dark grey.
        if (window.TrothenMap && TrothenMap.drawRoute) TrothenMap.drawRoute(map, r.pickup, r.dropoff, { slot: 'trip', color: '#12161F' }).catch(() => {});
        const last = R.drv && R.drv.lastLocation; if (last) putMe(last, false);
        if (navigator.geolocation) {
          const id = navigator.geolocation.watchPosition(p => { putMe({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracyM: p.coords.accuracy, heading: p.coords.heading, speed: p.coords.speed, fresh: true }, false); },
            err => { if (err && err.code === 1 && last) putMe(last, true); else if (err && err.code === 1) { const n = el('rd-map-note-' + r.id); if (n) { n.style.display = ''; n.textContent = tr('Your location is blocked. Allow location for this site so the map can show where you are.'); } } },
            { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
          R.mapWatches = (R.mapWatches || []).concat(id);
        }
        R.driverMaps = (R.driverMaps || []).concat(map);
      } catch (x) { box.style.display = 'none'; }
    }
  }
  // v172: Walter: "Google Maps are not working to give accuracy". Trothen's
  // own guide, from the driver's GPS to the exact pin, works where map apps
  // don't know the roads: how far, which way (an arrow), and "you are here".
  // The arrow turns with the way the driver is moving when the phone knows
  // it (moving faster than walking); standing still it points on the compass.
  const RAD = Math.PI / 180;
  function metersTo(a, b) { const dLat = (b.latitude - a.latitude) * RAD, dLng = (b.longitude - a.longitude) * RAD; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * RAD) * Math.cos(b.latitude * RAD) * Math.sin(dLng / 2) ** 2; return 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h))); }
  function bearingTo(a, b) { const y = Math.sin((b.longitude - a.longitude) * RAD) * Math.cos(b.latitude * RAD); const x = Math.cos(a.latitude * RAD) * Math.sin(b.latitude * RAD) - Math.sin(a.latitude * RAD) * Math.cos(b.latitude * RAD) * Math.cos((b.longitude - a.longitude) * RAD); return (Math.atan2(y, x) / RAD + 360) % 360; }
  const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  const SIDES = [[22.5, 'straight ahead'], [67.5, 'ahead on your right'], [112.5, 'on your right'], [157.5, 'behind you, on the right'], [202.5, 'behind you'], [247.5, 'behind you, on the left'], [292.5, 'on your left'], [337.5, 'ahead on your left'], [360, 'straight ahead']];
  function shortDist(m) { const usesMiles = /mi\b/.test(km(1)); if (!usesMiles && m < 1000) return (m < 100 ? Math.max(5, Math.round(m / 5) * 5) : Math.round(m / 10) * 10) + ' m'; if (usesMiles && m < 300) return Math.round(m * 3.281 / 10) * 10 + ' ft'; return km(m / 1000); }
  function guideDriver(r, fix, target) {
    const box = el('rd-guide-' + r.id); if (!box || !target) return;
    const m = metersTo(fix, target), brg = bearingTo(fix, target);
    const moving = fix.heading != null && !isNaN(fix.heading) && fix.speed > 2;
    const turn = moving ? (brg - fix.heading + 360) % 360 : brg;
    const where = moving ? SIDES.find(x => turn < x[0])[1] : COMPASS[Math.round(brg / 45) % 8];
    const near = m <= Math.max(40, Math.min(80, (fix.accuracyM || 20) + (r.pickup.accuracyM && !r.startedAt ? Math.min(r.pickup.accuracyM, 60) : 0)));
    const toWhat = r.startedAt ? tr('to the destination') : tr('to the pick-up');
    box.style.display = 'flex';
    box.setAttribute('aria-live', near ? 'polite' : 'off'); // a screen reader hears "you are at the pick-up", not every metre
    if (near) {
      box.style.background = '#EEF8F3'; box.style.borderColor = '#2E8C6F';
      box.innerHTML = `<span style="font-size:30px;line-height:1;">${r.startedAt ? '🏁' : '📍'}</span><div style="min-width:0;"><div style="font-weight:700;color:#1F7A55;">${e(tr(r.startedAt ? 'You are at the destination.' : 'You are at the pick-up.'))}</div><div style="font-size:13.5px;color:var(--slate);">${e(r.startedAt ? tr('End the trip when the rider is out safely.') : (r.driverArrivedAt ? tr('Look for the rider. If you can\'t see them, send a message or call.') : tr('Press "I have arrived" so the rider knows, then look for them.')))}${!r.startedAt && r.pickup.note ? ' 📝 ' + e(r.pickup.note) : ''}</div></div>`;
    } else {
      box.style.background = '#F2F7FF'; box.style.borderColor = '#C9DBF7';
      box.innerHTML = `<span aria-hidden="true" style="flex:none;width:44px;height:44px;border-radius:50%;background:#1A73E8;display:flex;align-items:center;justify-content:center;"><svg width="26" height="26" viewBox="0 0 24 24" style="transform:rotate(${Math.round(turn)}deg);transition:transform .4s;"><path d="M12 2 L19 20 L12 16 L5 20 Z" fill="#fff"/></svg></span>
        <div style="min-width:0;"><div style="font-weight:700;color:var(--navy);font-size:16px;">${e(shortDist(m))} ${e(toWhat)}</div><div style="font-size:13.5px;color:var(--slate);">${e(trf(moving ? 'The pin is {w}, in a straight line.' : 'The pin is to the {w}, in a straight line. The arrow points north-up.', { w: tr(where) }))}${fix.accuracyM > 60 ? ' ' + e(trf('Your GPS is rough (about {n} m).', { n: Math.round(fix.accuracyM) })) : ''}</div></div>`;
    }
  }
  // ── v172: the photo of the pick-up spot, and moving the meeting point ──
  // The photo is drawn again on the phone (at most 1280 px) before it is
  // sent: smaller on a weak connection, and the location and camera details
  // hidden in the original file (EXIF) are not sent at all.
  function shrinkPhoto(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob(b => (b ? res(b) : rej(new Error('no blob'))), 'image/jpeg', 0.8);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('not an image')); };
      img.src = url;
    });
  }
  window.ridesPhotoAdd = async function (id, input) {
    const f = input.files && input.files[0]; input.value = ''; if (!f) return;
    showToast(tr('Sending the photo…'));
    try {
      const blob = await shrinkPhoto(f);
      const fd = new FormData(); fd.append('photo', blob, 'pickup.jpg');
      const res = await fetch(API_BASE + `/rides/${encodeURIComponent(id)}/pickup-photo`, { method: 'POST', headers: { Authorization: 'Bearer ' + AUTH.token }, body: fd });
      const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.error || tr('Could not send the photo'));
      PHOTO_CACHE.delete(id); showToast(tr('Photo sent. Your driver can see it.')); loadRiderPage();
    } catch (x) { showToast(x.message && x.message !== 'not an image' && x.message !== 'no blob' ? x.message : tr('That photo could not be read. Take it again.')); }
  };
  window.ridesPhotoRemove = async function (id) {
    try { await apiFetch('DELETE', `/rides/${encodeURIComponent(id)}/pickup-photo`); PHOTO_CACHE.delete(id); loadRiderPage(); } catch (x) { showToast(x.message || tr('Could not remove the photo')); }
  };
  const PHOTO_CACHE = new Map(); // ride id → { at, url }
  async function loadRidePhotos() {
    for (const img of document.querySelectorAll('img.rd-photo[data-ride]')) {
      const id = img.dataset.ride, r = (R.list || []).find(x => x.id === id), at = r && r.pickupPhoto && r.pickupPhoto.at;
      const have = PHOTO_CACHE.get(id);
      if (have && have.at === at) { img.src = have.url; continue; }
      try {
        const res = await fetch(API_BASE + `/rides/${encodeURIComponent(id)}/pickup-photo`, { headers: { Authorization: 'Bearer ' + AUTH.token } });
        if (!res.ok) { img.style.display = 'none'; continue; }
        if (have) URL.revokeObjectURL(have.url);
        const url = URL.createObjectURL(await res.blob()); PHOTO_CACHE.set(id, { at, url });
        if (img.isConnected) img.src = url; else document.querySelectorAll(`img.rd-photo[data-ride="${CSS.escape(id)}"]`).forEach(x => { x.src = url; });
      } catch (x) { img.style.display = 'none'; }
    }
  }
  window.ridesPhotoBig = function (img) {
    if (!img || !img.src) return;
    const old = el('rd-photo-big'); if (old) old.remove();
    document.body.insertAdjacentHTML('beforeend', `<div class="modal-overlay open" id="rd-photo-big" role="dialog" aria-modal="true" aria-label="${e(tr('Photo of the pick-up'))}" onclick="this.remove()"><div class="modal" style="max-width:720px;padding:8px;"><img src="${e(img.src)}" alt="${e(img.alt || '')}" style="width:100%;height:auto;border-radius:10px;display:block;"/><button class="btn-sm btn-sm-outline" style="margin:8px auto 2px;display:block;" onclick="document.getElementById('rd-photo-big').remove()">${e(tr('Close'))}</button></div></div>`);
  };
  window.ridesMovePickup = async function (id, btn) {
    const ok = await confirmDialog(tr('Move the meeting point to where you are now? Your driver is told and their map shows the new spot. You can move it up to 500 m from where you booked.'), { confirmLabel: tr('Meet me here') });
    if (!ok) return;
    if (btn) { btn.disabled = true; btn.textContent = tr('Finding your location…'); }
    try {
      const fix = await getBestLocation({ goodEnoughM: 25, maxWaitMs: 12000 }).catch(() => ({ error: 'unavailable' }));
      if (!fix || fix.error) throw new Error(typeof locationErrorMessage === 'function' ? locationErrorMessage(fix && fix.error) : tr('Your location could not be found.'));
      const r = await apiFetch('POST', `/rides/${encodeURIComponent(id)}/pickup-move`, { latitude: fix.latitude, longitude: fix.longitude, accuracyM: Math.round(fix.accuracyM || 0) || undefined });
      showToast(trf('Meeting point moved {n} m. Your driver was told.', { n: r.meters }));
      loadRiderPage();
    } catch (x) { showToast(x.message || tr('Could not move the meeting point')); if (btn) { btn.disabled = false; btn.textContent = '📍 ' + tr('Meet me where I am now'); } }
  };
  // Old maps and their location watches go when the page is redrawn.
  function clearDriverMaps() {
    for (const id of R.mapWatches || []) { try { navigator.geolocation.clearWatch(id); } catch (x) {} }
    for (const m of R.driverMaps || []) { try { m.remove(); } catch (x) {} }
    R.mapWatches = []; R.driverMaps = [];
  }

  async function loadDriverPage(opts) {
    if (!body()) return;
    // v168: one check at a time; a passing network hiccup during a quiet check
    // leaves the page as it is instead of replacing it with "Could not load".
    const quiet0 = !!(opts && opts.quiet);
    if (R.driverLoading && quiet0) return;
    R.driverLoading = true;
    try { return await loadDriverPage0(opts); } finally { R.driverLoading = false; }
  }
  async function loadDriverPage0(opts) {
    if (!body()) return;
    let d, list = [];
    try { d = await apiFetch('GET', '/rides/driver/me'); list = (await apiFetch('GET', '/rides/mine')).rides.map(openDrop); } catch (x) { if (opts && opts.quiet) return; body().innerHTML = `<div class="panel">${e(x.message || 'Could not load')}</div>`; return; }
    list = list.filter(r => r.role !== 'rider'); // v166: rides this pro booked as a rider are on the Book a ride tab
    R.drv = d; R.list = list;
    if (!d.availableHere) { body().innerHTML = `<div class="panel"><div class="ver-note">${e(tr('Rides are not open in your country yet.'))}</div></div>`; return; }
    let html = '';
    if (d.status === 'approved') html += driverOps(d, list) + driverPass(d) + driverRates(d);
    else html += driverApply(d);
    const past = list.filter(r => !['active', 'pending_provider_confirmation', 'pending_agreement', 'awaiting_payment'].includes(r.status)); // v125
    if (past.length) html += `<div class="panel"><div class="panel-title">${e(tr('Past rides'))}</div>${past.slice(0, 15).map(pastRow).join('')}</div>`;
    // v166: the page checks for ride requests every 10 seconds. It used to redraw
    // everything each time, which wiped the "can't go online" help, reset the Go
    // online button while it was still finding the location, and could clear what
    // a driver was typing. Now it only redraws when something changed, never while
    // the driver is typing or going online, and keeps the help that is showing.
    const full = modeTabs() + html;
    if (d.status === 'approved') ringFor(list); // v198
    const a = document.activeElement;
    const typing = a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && body().contains(a);
    const windowOpen = !!document.querySelector('#confirm-dialog-modal.open'); // confirming: wait until it's closed
    if (opts && opts.quiet && (R.busy || typing || windowOpen || full === R.lastHtml)) return;
    const help = document.getElementById('rd-online-help');
    const keep = help && help.innerHTML.trim() ? help.outerHTML : '';
    const y = window.scrollY;
    clearDriverMaps(); // v171
    saveSharedDraft(); // v207
    body().innerHTML = full; R.lastHtml = full;
    if (opts && opts.quiet) window.scrollTo(0, y); // v168: a quiet redraw keeps the driver where they were
    drawDriverMaps(); // v171: the trip map
    if (typeof JOB_PIN !== 'undefined') restoreSharedDraft(); // v202, v207: the run being typed
    tickClocks(); // v198: the countdowns, at once
    loadRidePhotos(); // v172: the rider's photo of the spot
    // v171: a ride just accepted starts sharing the driver's position now, not at the next 30-second check.
    if (list.some(x => x.status === 'active' && x.role === 'driver' && !BCN.jobs.some(j => j.id === x.id))) { scanJobs().then(() => { if (BCN.latest) sendBeacon(); }); }
    if (keep) { const btn = document.querySelector('[data-rides-online]'); if (btn) btn.closest('div').insertAdjacentHTML('afterend', keep); }
    stopTimers();
    if (d.status === 'approved') {
      R.poll = setInterval(() => { if (!body()) { clearDriverMaps(); return stopTimers(); } if (R.busy) return; loadDriverPage({ quiet: true }); }, 10000);
      if (d.online) R.hb = setInterval(async () => { const f = await here(); if (f) apiFetch('POST', '/rides/driver/online', { online: true, latitude: f.latitude, longitude: f.longitude }).catch(() => {}); }, 120000);
    }
  }
  function driverApply(d) {
    const locked = d.status === 'pending';
    const need = d.requiredDocs || ['licence', 'registration', 'vehicle'];
    const docRow = (k) => `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 0;"><span style="flex:1;min-width:200px;">${e(tr((d.docKinds || {})[k] || k))} <small style="color:${need.includes(k) ? '#B4472E' : 'var(--slate)'};">${e(tr(need.includes(k) ? 'required' : 'optional'))}</small> ${d.docs[k] ? '✅' : ''}</span>${locked ? '' : `<input type="file" accept="image/*,application/pdf" id="rd-doc-${k}" style="display:none" onchange="ridesUploadDoc('${k}',this)"/><button class="btn-sm btn-sm-outline" onclick="el_('rd-doc-${k}').click()">${e(tr(d.docs[k] ? 'Replace' : 'Upload'))}</button>`}</div>`;
    return `<div class="panel"><div class="panel-title">${e(tr('Become a ride driver'))}</div>
      ${d.status === 'pending' ? `<div class="ver-note" style="border-left:3px solid #8C6423;">${e(tr('Your application is being reviewed by the Trothen team. We will tell you as soon as it is done.'))}</div>` : ''}
      ${d.status === 'rejected' ? `<div class="ver-note" style="border-left:3px solid #C0392B;">${e(tr('Not approved:'))} ${e(d.rejectReason || '')}. ${e(tr('Fix this and apply again.'))}</div>` : ''}
      ${d.status === 'suspended' ? `<div class="ver-note" style="border-left:3px solid #C0392B;">${e(tr('Your ride driving is paused:'))} ${e(d.rejectReason || '')}</div>` : ''}
      <div class="ver-note" style="margin-bottom:12px;">${e(tr('To keep riders safe, an admin checks your licence and your vehicle before you can take rides. Your documents are private.'))}</div>
      <div class="ver-note" style="margin-bottom:12px;">🚲 ${e(tr('Delivering by bicycle or on foot? You don\'t need this form. Add "Pick & Drop" to your skills in Settings, then choose Bicycle and the distances you go under Deliveries.'))}</div>
      <div class="dates-row">
        <div class="form-group"><label class="form-label" for="rd-vehicle">${e(tr('Vehicle'))}</label><select class="form-input form-select" id="rd-vehicle" onchange="ridesVehicleChanged()" ${locked ? 'disabled' : ''}>${Object.keys(d.vehicles).map(v => `<option value="${v}" ${v === d.vehicle ? 'selected' : ''}>${e(tr(v))} (${d.vehicles[v]} ${e(tr('seats'))})</option>`).join('')}</select></div>
        <div class="form-group"><label class="form-label" for="rd-make">${e(tr('Make / colour'))}</label><input class="form-input" id="rd-make" maxlength="40" value="${e(d.make)}" placeholder="Honda, red" ${locked ? 'disabled' : ''}/></div>
        <div class="form-group"><label class="form-label" for="rd-plate">${e(tr('Number plate'))}</label><input class="form-input" id="rd-plate" maxlength="15" value="${e(d.plate)}" ${locked ? 'disabled' : ''}/></div>
      </div>
      <div class="dates-row">
        <div class="form-group"><label class="form-label" for="rd-lic">${e(tr("Driver's licence number"))}</label><input class="form-input" id="rd-lic" maxlength="30" value="${e(d.licenceNumber)}" ${locked ? 'disabled' : ''}/></div>
        <div class="form-group"><label class="form-label" for="rd-exp">${e(tr('Licence expires'))}</label><input class="form-input" type="date" id="rd-exp" value="${e(d.licenceExpiry)}" ${locked ? 'disabled' : ''}/></div>
        <div class="form-group"><label class="form-label" for="rd-ins">${e(tr('Insurance or road permit expires'))}${need.includes('insurance') ? '' : ' (' + e(tr('optional')) + ')'}</label><input class="form-input" type="date" id="rd-ins" value="${e(d.insuranceExpiry || '')}" ${locked ? 'disabled' : ''}/><div class="ver-note" style="margin-top:4px;">${e(tr('We remind you a week before it runs out. If it expires you go offline until you update it.'))}</div></div>
        ${need.includes('roadworthy') ? `<div class="form-group"><label class="form-label" for="rd-rw">${e(tr('Roadworthiness certificate expires'))}</label><input class="form-input" type="date" id="rd-rw" value="${e(d.roadworthyExpiry || '')}" ${locked ? 'disabled' : ''}/></div>` : ''}
      </div>
      <div class="ver-note" id="rd-need" style="margin-bottom:10px;">${e(tr('Papers needed for your vehicle:'))} <strong>${need.map(k => e(tr((d.docKinds || {})[k] || k))).join(', ')}</strong>. ${e(tr('The list depends on your country and vehicle. Save your details to update it.'))}</div>
      <label style="display:flex;gap:8px;align-items:center;margin:6px 0 12px;"><input type="checkbox" id="rd-helmet" ${d.helmet ? 'checked' : ''} ${locked ? 'disabled' : ''}/> ${e(tr('I carry a helmet for the passenger (motorbike riders)'))}</label>
      ${locked ? '' : `<button class="btn-sm btn-sm-primary" onclick="ridesSaveApply()">${e(tr('Save details'))}</button>`}
      <div style="margin-top:14px;font-weight:700;color:var(--navy);">${e(tr('Documents'))}</div>${need.map(docRow).join('')}
      ${(() => { const rest = Object.keys(d.docKinds || {}).filter(k => !need.includes(k)); return rest.length ? `<details style="margin-top:6px;"><summary style="cursor:pointer;color:var(--slate);">${e(tr('Add other documents (optional)'))}</summary>${rest.map(docRow).join('')}</details>` : ''; })()}
      ${locked || d.status === 'none' ? '' : `<button class="confirm-btn" style="margin-top:12px;" onclick="ridesSubmitApply()">${e(tr('Send for review'))}</button>`}</div>`;
  }
  window.el_ = (id) => document.getElementById(id);
  window.ridesSaveApply = async function () {
    if (!(await ensureRules())) return;
    try {
      await apiFetch('POST', '/rides/driver/apply', { vehicle: el('rd-vehicle').value, make: el('rd-make').value, plate: el('rd-plate').value, licenceNumber: el('rd-lic').value, licenceExpiry: el('rd-exp').value, insuranceExpiry: el('rd-ins') ? el('rd-ins').value : undefined, roadworthyExpiry: el('rd-rw') ? el('rd-rw').value : undefined, helmet: el('rd-helmet').checked });
      showToast(tr('Saved. Now upload your documents.')); loadDriverPage();
    } catch (x) { showToast(x.message || 'Could not save'); }
  };
  window.ridesVehicleChanged = function () {
    const d = R.drv, box = el('rd-need'); if (!d || !box || !d.requiredByVehicle) return;
    const list = d.requiredByVehicle[el('rd-vehicle').value] || [];
    box.innerHTML = e(tr('Papers needed for your vehicle:')) + ' <strong>' + list.map(k => e(tr((d.docKinds || {})[k] || k))).join(', ') + '</strong>. ' + e(tr('Save your details to update the boxes below.'));
  };
  window.ridesUploadDoc = async function (kind, input) {
    const file = input.files && input.files[0]; input.value = ''; if (!file) return;
    try {
      const fd = new FormData(); fd.append('file', file);
      const res = await fetch(API_BASE + '/rides/driver/documents/' + kind, { method: 'POST', headers: { Authorization: 'Bearer ' + AUTH.token }, body: fd });
      const j = await res.json().catch(() => ({})); if (!res.ok) throw new Error(j.error || 'Upload failed');
      showToast(tr('Uploaded')); loadDriverPage();
    } catch (x) { showToast(x.message || 'Upload failed'); }
  };
  window.ridesSubmitApply = async function () {
    try { await apiFetch('POST', '/rides/driver/submit', {}); showToast(tr('Sent. We will review it soon.')); loadDriverPage(); } catch (x) { showToast(x.message || 'Could not send'); }
  };
  function driverPass(d) {
    if (!d.passEnabled) return '';
    const p = d.pass || {}, act = p.active;
    const when2 = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    return `<div class="panel"><div class="panel-title">${e(tr('Driver Pass'))}</div>
      ${act ? `<div style="padding:10px 12px;border-radius:10px;background:#EEF8F3;font-size:14.5px;">🎟️ <strong>${e(act.label)}</strong> ${e(tr('is active until'))} ${e(when2(act.endsAt))}${act.hoursLeft != null ? ` <span style="color:var(--slate);">(${e(act.hoursLeft >= 48 ? trf('{n} days left', { n: Math.floor(act.hoursLeft / 24) }) : trf('{n} h left', { n: act.hoursLeft }))})</span>` : ''}. ${e(tr('You keep the whole fare on every ride while it runs.'))}</div>`
        : `<div class="ver-note">${e(tr((p.ready || []).length ? 'No pass running yet. App rides pay Trothen' : 'No pass at the moment. App rides pay Trothen'))} ${e(d.commissionPercent)}% ${e(tr('when you are paid out. With a pass you pay one flat price and keep every fare.'))}</div>`}
      ${(p.queued || []).map(q => `<div class="ver-note" style="margin-top:6px;">${e(q.label)} ${e(tr('starts'))} ${e(when2(q.startsAt))}.</div>`).join('')}
      ${(p.awaitingApproval || []).map(q => `<div style="margin-top:10px;padding:12px 14px;border-radius:12px;background:#FFF8E6;font-size:14.5px;">📲 <strong>${e(trf('Approve the payment for your {p} on your phone', { p: q.label }))}</strong> ${e(tr('(enter your MoMo PIN). The pass is added as soon as it is approved; if it isn\'t approved within an hour, nothing is charged.'))}</div>`).join('')}
      ${(p.ready || []).length && !act ? (() => { const q = p.ready[0]; return `<div class="rd-ready" style="margin-top:12px;padding:14px;border-radius:12px;border:2px solid var(--navy);background:#fff;">
        <div style="font-weight:700;color:var(--navy);font-size:16px;">🎟️ ${e(trf('Your {p} is ready', { p: q.label }))}</div>
        <div style="font-size:14px;color:var(--slate);margin:4px 0 10px;">${e(q.days === 1 ? tr('1 day of no commission. It starts when you set yourself Available, or now if you tap Start.') : trf('{n} days of no commission. It starts when you set yourself Available, or now if you tap Start.', { n: q.days }))} ${e(tr('Start it before'))} ${e(new Date(q.readyUntil).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }))}.</div>
        <button class="btn-sm btn-sm-primary" style="min-height:46px;width:100%;" onclick="ridesStartPass()">${e(tr('Start my pass now'))}</button>
        ${p.ready.length > 1 ? `<div class="ver-note" style="margin-top:6px;">${e(trf('{n} more passes waiting.', { n: p.ready.length - 1 }))}</div>` : ''}</div>`; })() : ''}
      ${d.freePass ? `<div class="rd-free" style="margin-top:12px;padding:12px 14px;border-radius:10px;border:1px solid #9BD3B8;background:#EEF8F3;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;"><span>🎁 <strong>${e(tr(d.freePass.days === 7 ? 'Your first week is free' : 'Your first days are free'))}</strong>${d.freePass.days === 7 ? '' : ` (${e(d.freePass.days)} ${e(tr('days'))})`}. ${e(tr('Start it when you are ready to drive: you keep the whole fare on every ride, and nothing is charged.'))}</span><button class="btn-sm btn-sm-primary" onclick="ridesFreePass()">${e(tr('Start my free week'))}</button></div>` : ''}
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px;">${(d.passPlans || []).map(pl => `<button class="btn-sm btn-sm-outline" onclick="ridesBuyPass(${jsArg(pl.id)},${pl.priceUsd},${jsArg(pl.label)})"><strong>${e(pl.label)}</strong> · ${money(pl.priceUsd)} · ${pl.days} ${e(tr(pl.days === 1 ? 'day' : 'days'))}</button>`).join('')}</div>
      ${d.cashEnabled ? `<label style="display:flex;gap:8px;align-items:flex-start;margin-top:14px;"><input type="checkbox" id="rd-cash" ${d.acceptsCash ? 'checked' : ''} onchange="ridesCashToggle(this.checked)" style="margin-top:4px;"/> <span>${e(tr('I take cash rides.'))} <span style="color:var(--slate);">${e(tr('Riders can then pay you in cash. You collect the fare yourself. With an active Driver Pass Trothen takes nothing from it; without one, Trothen\'s ride commission comes from your tokens when you accept the ride.'))}</span></span></label>` : ''}
      <div class="ver-note" style="margin-top:10px;">${e(tr('A pass you buy waits until you set yourself Available (or tap Start), so no hours are lost. If you are Available when you buy, it starts at once. Buying a pass while one is running starts it when the first ends.'))}</div></div>`;
  }
  window.ridesStartPass = async function () { // v200
    try { await apiFetch('POST', '/rides/driver/pass/start', {}); showToast(tr('Your pass has started')); loadDriverPage(); }
    catch (x) { showToast(x.message || tr('Could not start it')); loadDriverPage(); }
  };
  window.ridesFreePass = async function () {
    if (!(await confirmDialog(tr('Start your free pass now? It runs from now, and can only be used once.'), { confirmLabel: tr('Start it now') }))) return;
    try { await apiFetch('POST', '/rides/driver/pass/free', {}); showToast(tr('Your free week has started')); loadDriverPage(); }
    catch (x) { showToast(x.message || 'Could not start it'); loadDriverPage(); }
  };
  window.ridesBuyPass = async function (id, price, label) {
    if (!(await confirmDialog(tr('Buy the') + ' ' + label + ' ' + tr('for') + ' ' + money(price) + '? ' + tr('It starts when you set yourself Available, or when you tap Start.'), { confirmLabel: tr('Buy pass') }))) return;
    try { const r = await apiFetch('POST', '/rides/driver/pass', { planId: id, expectedPrice: price }); showToast(tr(r.pass && (r.pass.awaitingApproval || []).length ? 'Approve the payment on your phone' : r.pass && r.pass.active ? 'Pass bought. It is running.' : 'Pass bought. It is ready to start.')); loadDriverPage(); }
    catch (x) { showToast(x.message || 'Could not buy the pass'); if (x.data && x.data.code === 'PRICE_CHANGED') loadDriverPage(); }
  };
  window.ridesCashToggle = async function (on) {
    try { const r = await apiFetch('PUT', '/rides/driver/cash', { accepts: on }); showToast(on ? (r.hasPass ? tr('You now take cash rides') : tr('You now take cash rides. Keep tokens for the commission, or buy a Driver Pass.')) : tr('You no longer take cash rides')); }
    catch (x) { showToast(x.message || 'Could not save'); loadDriverPage(); }
  };
  // v143: approved drivers also carry store and Market deliveries (Deliveries in the menu)
  const deliversToggle = (d) => `<label style="display:flex;gap:8px;align-items:flex-start;margin-top:12px;font-size:14px;"><input type="checkbox" id="rd-delivers" ${d.delivers !== false ? 'checked' : ''} onchange="ridesDelivers(this.checked)" style="margin-top:3px;"/> <span>${e(tr('I also carry store and Market deliveries'))} <span style="color:var(--slate);">${e(tr('Buyers can choose you to bring their goods. Delivery jobs show under Deliveries.'))}</span></span></label>`;
  // v164: how far a ride driver goes on a delivery
  const rangeEditor = (d) => {
    const g = d.deliveryRange; if (!g || d.delivers === false) return '';
    const mi = typeof usesMiles === 'function' && usesMiles(), f = mi ? 1 / KM_PER_MI : 1, r1 = (x) => { const v = x * f; return Math.abs(v - Math.round(v)) < 0.35 ? Math.round(v) : Math.round(v * 10) / 10; };
    return `<div class="dates-row" style="margin-top:8px;align-items:flex-end;">
      <div class="form-group"><label class="form-label" for="rd-min">${e(tr(mi ? 'Shortest delivery (miles)' : 'Shortest delivery (km)'))}</label><input class="form-input" id="rd-min" type="number" min="0" step="0.5" value="${e(r1(g.minKm))}"/></div>
      <div class="form-group"><label class="form-label" for="rd-max">${e(tr(mi ? 'Longest delivery (miles)' : 'Longest delivery (km)'))}</label><input class="form-input" id="rd-max" type="number" min="0.5" step="0.5" max="${e(r1(g.vehicleMaxKm))}" value="${e(r1(g.maxKm))}"/></div>
      <div class="form-group"><button class="btn-sm btn-sm-outline" onclick="ridesSaveRange()">${e(tr('Save delivery distances'))}</button></div></div>`;
  };
  window.ridesSaveRange = async function () {
    const f = typeof usesMiles === 'function' && usesMiles() ? KM_PER_MI : 1;
    try { await apiFetch('PUT', '/delivery/range', { minKm: Number(document.getElementById('rd-min').value || 0) * f, maxKm: Number(document.getElementById('rd-max').value) * f }); showToast(tr('Saved')); }
    catch (x) { showToast(x.message || 'Could not save'); }
  };
  window.ridesDelivers = async function (on) { try { await apiFetch('PUT', '/rides/driver/delivers', { on }); showToast(tr(on ? 'You now carry deliveries too' : 'You no longer carry deliveries')); } catch (x) { showToast(x.message || 'Could not save'); } };
  function driverRates(d) {
    return driverRatesInner(d).replace(/<\/div>$/, deliversToggle(d) + rangeEditor(d) + '</div>');
  }
  function driverRatesInner(d) {
    if (d.fareTable) { // v142: Trothen sets the fares here; the driver chooses how far above or below
      const t = d.fareTable, sym = t.symbol || t.currency, n = (x) => `${e(sym)}${e(Number(x).toLocaleString())}`;
      const opts = []; for (let a = -t.band; a <= t.band; a += 5) opts.push(a);
      if (!opts.includes(d.fareAdjust)) opts.push(d.fareAdjust);
      opts.sort((x, y) => x - y);
      return `<div class="panel" id="rd-fares"><div class="panel-title">${e(tr('My fares'))}</div>
        <div style="font-size:14px;margin-bottom:8px;">${e(tr('Trothen works out every fare from the road distance and the time, the same way for every driver of your kind of vehicle:'))}</div>
        <div style="font-size:14px;margin-bottom:8px;"><strong>${n(t.row.base)}</strong> ${e(tr('to start'))}, ${e(tr('plus'))} <strong>${n(mi() ? (t.currency === 'USD' ? Math.round(t.row.perKm * PER * 100) / 100 : Math.round(t.row.perKm * PER)) : t.row.perKm)}</strong> ${e(tr(mi() ? 'per mile' : 'per km'))}${t.row.perMin ? `, ${e(tr('plus'))} <strong>${n(t.row.perMin)}</strong> ${e(tr('per minute'))}` : ''}${t.row.min ? `. ${e(tr('Lowest fare'))} <strong>${n(t.row.min)}</strong>` : ''}.${t.fuelFactor !== 1 ? ` ${e(tr('Adjusted for the fuel price'))} (${t.fuelFactor > 1 ? '+' : ''}${Math.round((t.fuelFactor - 1) * 1000) / 10}%).` : ''}${t.nightPct ? ` ${e(tr('At night'))} +${e(t.nightPct)}%.` : ''}</div>
        <table style="width:100%;max-width:460px;border-collapse:collapse;font-size:14px;margin-bottom:10px;"><thead><tr style="text-align:left;color:var(--slate);"><th style="padding:4px 0;">${e(tr('Trip'))}</th><th>${e(tr('Trothen fare'))}</th><th>${e(tr('Your fare'))}</th></tr></thead><tbody>${t.examples.map(x => `<tr style="border-top:1px solid var(--border);"><td style="padding:5px 0;">${x.km == null ? '' : km(x.km)}, ~${x.minutes} ${e(tr('min'))}</td><td>${n(x.trothenLocal)}</td><td><strong>${n(x.local)}</strong> <span style="color:var(--slate);">(${money(x.fare)})</span></td></tr>`).join('')}</tbody></table>
        <div class="form-group"><label class="form-label" for="rr-adjust">${e(tr('My fares compared with the Trothen fare'))}</label><select class="form-input form-select" id="rr-adjust" style="max-width:280px;">${opts.map(a => `<option value="${a}" ${a === d.fareAdjust ? 'selected' : ''}>${a === 0 ? e(tr('The Trothen fare')) : `${Math.abs(a)}% ${e(tr(a > 0 ? 'above' : 'below'))}`}</option>`).join('')}</select></div>
        <button class="btn-sm btn-sm-primary" onclick="ridesSaveAdjust()">${e(tr('Save'))}</button>
        <div class="ver-note" style="margin-top:10px;">${e(tr('Riders see your fare and the Trothen fare before they choose. A lower fare gets more riders; a higher one suits a newer or more comfortable vehicle. Trothen adds a'))} ${e(d.feePercent)}% ${e(tr('fee on top for the rider. On ride earnings Trothen takes'))} ${e(d.commissionPercent)}% ${e(tr('when you are paid out.'))}</div></div>`;
    }
    return `<div class="panel"><div class="panel-title">${e(tr('My fares'))}</div>
      <div class="dates-row"><div class="form-group"><label class="form-label" for="rr-base">${e(tr('Starting fare (US$)'))}</label><input class="form-input" id="rr-base" type="number" min="0.5" max="100" step="0.01" value="${e(d.rates.baseFee)}"/></div>
      <div class="form-group"><label class="form-label" for="rr-km">${e(tr(mi() ? 'Plus, for each mile (US$)' : 'Plus, for each kilometre (US$)'))}</label><input class="form-input" id="rr-km" type="number" min="0" max="${mi() ? 32 : 20}" step="0.01" value="${e(mi() ? Math.round(d.rates.perKm * PER * 100) / 100 : d.rates.perKm)}"/></div></div>
      <button class="btn-sm btn-sm-primary" onclick="ridesSaveRates()">${e(tr('Save my fares'))}</button>
      <div class="ver-note" style="margin-top:10px;">${e(tr('Riders see your fare before they choose you. Trothen adds a'))} ${e(d.feePercent)}% ${e(tr('fee on top for the rider. On ride earnings Trothen takes'))} ${e(d.commissionPercent)}% ${e(tr('when you are paid out (never more than your plan rate).'))}</div></div>`;
  }
  window.ridesSaveAdjust = async function () {
    try { await apiFetch('PUT', '/rides/driver/rates', { fareAdjust: Number(el('rr-adjust').value) }); showToast(tr('Fares saved')); loadDriverPage(); } catch (x) { showToast(x.message || 'Could not save'); }
  };
  window.ridesSaveRates = async function () {
    const per = Number(el('rr-km').value);
    try { await apiFetch('PUT', '/rides/driver/rates', { baseFee: Number(el('rr-base').value), perKm: mi() ? Math.round(per / PER * 10000) / 10000 : per }); showToast(tr('Fares saved')); loadDriverPage(); } catch (x) { showToast(x.message || 'Could not save'); }
  };
  function driverOps(d, list) {
    rqCss();
    const incoming = list.filter(r => r.status === 'pending_provider_confirmation'), active = list.filter(r => r.status === 'active');
    const offers = list.filter(r => r.status === 'pending_agreement' || r.status === 'awaiting_payment'); // v125
    return `<div class="panel"><div class="panel-title">${e(tr('Rides'))}</div>
      ${(() => { // v197: Walter: "each driver can set their status to free or available"
        const sharing = !!d.shared && active.every(r => r.shared); // v202
        const busy = active.length > 0 && !sharing;
        const word = busy ? 'Busy: on a ride' : sharing && d.online ? 'Available for shared rides' : d.online ? 'Available' : 'Not available';
        const sub = busy ? 'You get no new requests until this ride ends.' : sharing && d.online ? 'Riders going your way can book your free seats.' : d.online ? 'Riders near you see you on their map and can send you a request.' : 'Riders can\'t see you. Switch to Available when you are ready to drive.';
        const col = busy ? '#8A6510' : d.online ? '#1F7A55' : '#5B6673';
        return `<div class="rq-status" style="--st:${col};"><span class="rq-status-dot" aria-hidden="true"></span><div style="flex:1 1 200px;min-width:0;"><div class="rq-status-word">${e(tr(word))}</div><div class="rq-status-sub">${e(tr(sub))}</div></div>
          <button class="btn-sm ${d.online ? 'btn-sm-outline' : 'btn-sm-primary'}" style="min-height:44px;padding:0 18px;flex:1 1 auto;" data-rides-online="1" aria-pressed="${d.online ? 'true' : 'false'}" onclick="ridesToggleOnline(${d.online ? 'false' : 'true'})">${e(tr(d.online ? 'Set to not available' : 'Set to available'))}</button></div>`;
      })()}
      <div class="ver-note" style="margin-top:8px;">${e(tr('Keep this page open while you are online so riders can find you. You go offline by yourself after 12 hours.'))}</div></div>
      ${sharedDriverCard(d)}
      ${offers.map(r => { const myTurn = r.status === 'pending_agreement' && r.waitingOn === 'provider'; if (myTurn) return requestCard(r); return driverWaitCard(r); /* v201 */ return `<div class="panel" style="border:2px solid #E0A526;"><div class="panel-title">${e(tr(r.status === 'awaiting_payment' ? 'Fare agreed: waiting for the rider to pay' : myTurn ? 'A rider offers a fare' : 'Waiting for the rider'))} <small>#${e(r.number)}</small></div>
        <div><strong>${e(r.pickup.address)}</strong>${r.pickup.note ? ` <span style="font-size:13px;color:var(--slate);">(📝 ${e(r.pickup.note)})</span>` : ''} → <strong>${e(r.dropoff.address)}</strong> · ${e(km(r.km))} · ${e(trf(Number(r.passengers) === 1 ? '{n} passenger' : '{n} passengers', { n: r.passengers || 1 }))}${r.cash ? ' · 💵 ' + e(tr('cash')) : ''}</div>
        ${r.negotiation ? fareTalkHTML(r, 'provider') : ''}
        ${myTurn ? `<div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="btn-sm btn-sm-primary" onclick="ridesAnswer(${jsArg(r.id)},'accept')">${e(tr('Accept'))} ${fareL(r, r.fare)}</button><button class="btn-sm btn-sm-outline" onclick="ridesSuggest(${jsArg(r.id)})">${e(tr('Suggest a fare'))}</button><button class="btn-sm btn-sm-outline" onclick="ridesAnswer(${jsArg(r.id)},'decline')">${e(tr('Decline'))}</button></div><div style="font-size:13px;color:var(--slate);margin-top:4px;">${e(tr('Answer by'))} ${e(when(r.answerBy))}</div>` : `<div style="font-size:13.5px;color:var(--slate);">${e(tr(r.status === 'awaiting_payment' ? 'You\'ll be told the moment the rider pays. Then go to them.' : 'The rider answers your fare next.'))}</div>`}</div>`; }).join('')}
      ${incoming.map(r => requestCard(r)).join('')}
      ${[].map(r => `<div class="panel" style="border:2px solid #E0A526;"><div class="panel-title">${e(tr('New ride request'))} <small>#${e(r.number)}</small></div>
        <div><strong>${e(r.pickup.address)}</strong>${r.pickup.note ? ` <span style="font-size:13px;color:var(--slate);">(📝 ${e(r.pickup.note)})</span>` : ''} → <strong>${e(r.dropoff.address)}</strong> · ${e(km(r.km))} · ${e(trf(Number(r.passengers) === 1 ? '{n} passenger' : '{n} passengers', { n: r.passengers || 1 }))}</div>
        <div style="font-size:14px;color:var(--slate);margin:4px 0;">${e(tr('Fare'))}: <strong>${fareL(r, r.fare)}</strong>${r.cash ? ' · 💵 <strong>' + e(tr('paid in CASH by the rider')) + '</strong>' : ''} · ${e(tr('Answer by'))} ${e(when(r.answerBy))}</div>
        <div style="display:flex;gap:8px;"><button class="btn-sm btn-sm-primary" onclick="ridesAnswer(${jsArg(r.id)},'accept')">${e(tr('Accept'))}</button><button class="btn-sm btn-sm-outline" onclick="ridesAnswer(${jsArg(r.id)},'decline')">${e(tr('Decline'))}</button></div></div>`).join('')}
      ${active.map(r => `<div class="panel" style="border:2px solid var(--teal);"><div class="panel-title">${e(tr(r.startedAt ? 'Trip in progress' : 'Go to your rider'))} <small>#${e(r.number)}</small></div>
        ${tripMapHTML(r)}
        ${tripStopsHTML(r)}
        <div style="font-size:14px;color:var(--slate);margin:4px 0;">${e(r.rider ? r.rider.name : '')} · ${e(trf(Number(r.passengers) === 1 ? '{n} passenger' : '{n} passengers', { n: r.passengers || 1 }))} · ${fareL(r, r.fare)}</div>
        ${r.cash ? `<div style="margin:6px 0;padding:8px 12px;border-radius:10px;background:#FFF6DD;border:1px solid #E0A526;font-size:14px;">💵 <strong>${e(tr('CASH ride.'))}</strong> ${e(tr('Collect'))} <strong>${fareL(r, r.payInCash)}</strong> ${e(tr('from the rider at the end. Do not ask for more than this.'))} <a onclick="ridesReport(${jsArg(r.id)})" style="cursor:pointer;text-decoration:underline;">${e(tr('Report a problem'))}</a></div>` : ''}
        ${contactRow(r.contact, '', r.id)}
        ${!r.startedAt ? `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px;">
          <button class="btn-sm btn-sm-outline" onclick="ridesArrived(${jsArg(r.id)})">📍 ${e(tr('I have arrived'))}</button>
          <input class="form-input" id="rd-pin-${e(r.id)}" inputmode="numeric" maxlength="4" placeholder="${e(tr('Rider PIN'))}" style="width:130px;"/>
          <button class="btn-sm btn-sm-primary" onclick="ridesStart(${jsArg(r.id)})">${e(tr('Start trip'))}</button></div>
          <div class="ver-note" style="margin-top:8px;">${e(tr('You can only start with the 4-digit PIN from the rider\'s app. Do not carry anyone who cannot give it.'))}</div>
          ${r.driverArrivedAt ? (r.canNoShow
            ? `<div style="margin-top:8px;"><button class="btn-sm btn-sm-outline" onclick="ridesNoShow(${jsArg(r.id)})">🚫 ${e(tr('The rider did not show up'))}</button><div class="ver-note" style="margin-top:6px;">${e(tr('You waited the full time. The ride is cancelled and the rider is refunded. Repeated no-shows pause that rider.'))}</div></div>`
            : `<div class="ver-note" style="margin-top:8px;">${e(tr('If the rider does not come, you can report it after waiting'))} ${r.waitMinutes} ${e(tr('minutes'))} (${e(tr('from'))} ${e(new Date(r.noShowOpensAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}).</div>`) : ''}`
        : `<div style="display:flex;gap:8px;margin-top:8px;"><button class="confirm-btn" onclick="ridesEnd(${jsArg(r.id)})">🏁 ${e(tr(r.endedAt ? 'Waiting for the rider to confirm' : 'End trip'))}</button></div>`}
        <div style="display:flex;gap:8px;margin-top:8px;"><button class="btn-sm" style="background:#C0392B;color:#fff;" onclick="ridesSOS(${jsArg(r.id)})">🚨 ${e(tr('Emergency / SOS'))}</button>${r.canCancel ? `<button class="btn-sm btn-sm-outline" onclick="ridesCancel(${jsArg(r.id)})">${e(tr('Cancel'))}</button>` : ''}</div></div>`).join('')}`;
  }
  // v165: going online says what it is doing, and when it can't, the reason
  // stays on the page with what to do (a toast was easy to miss, and finding
  // a laptop's location can take several seconds with nothing on screen).
  // v166: when the device can't find where it is (common on laptops), the driver
  // can put the pin where they are on the map instead, and go online from there.
  window.ridesOnlineFromMap = function () { if (typeof openMapPicker === 'function') openMapPicker('rdonline'); };
  { const prev = window.onMapPicked; window.onMapPicked = function (prefix, pin) { if (prefix === 'rdonline' && pin) return window.ridesToggleOnline(true, pin); if (typeof prev === 'function') return prev.apply(this, arguments); }; }
  window.ridesToggleOnline = async function (on, chosen) {
    const btn = document.querySelector('[data-rides-online]');
    const say = (html) => { let n = document.getElementById('rd-online-help'); if (!n && btn) { btn.closest('div').insertAdjacentHTML('afterend', '<div id="rd-online-help" role="alert" class="rd-online-help"></div>'); n = document.getElementById('rd-online-help'); } if (n) n.innerHTML = html; };
    const label = btn ? btn.textContent : '';
    R.busy = true;
    if (btn) { btn.disabled = true; btn.textContent = tr(on ? 'Finding your location…' : 'Going offline…'); }
    say('');
    try {
      let f = null;
      if (on) {
        // v166: at once if the device already knows where it is (the last 2 minutes); the
        // position then keeps updating by itself while online.
        const quick = () => new Promise(res => { try { navigator.geolocation.getCurrentPosition(p => res({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracyM: Math.round(p.coords.accuracy || 0) }), () => res(null), { enableHighAccuracy: false, maximumAge: 120000, timeout: 3000 }); } catch (x) { res(null); } });
        const q0 = chosen ? null : await quick();
        const r = chosen && typeof chosen.latitude === 'number' ? { latitude: chosen.latitude, longitude: chosen.longitude, accuracyM: null } : (q0 && q0.accuracyM <= 300 ? q0 : await getBestLocation({ goodEnoughM: 100, maxWaitMs: 8000 }).catch(() => ({ error: 'unavailable' })));
        if (!r || r.error) {
          const denied = r && r.error === 'denied';
          say(`<strong>${e(tr(denied ? 'Location is blocked for Trothen in this browser.' : 'Your device could not find where you are.'))}</strong> ${e(tr('Riders are matched with drivers nearby, so Trothen needs your location to put you online.'))}<ul>${denied
            ? `<li>${e(tr('Click the lock or settings icon next to trothenpro.com in the address bar, set Location to Allow, then press Go online again.'))}</li><li>${e(tr('On a phone: Settings → your browser (or the Trothen app) → Location → Allow.'))}</li>`
            : `<li>${e(tr('On a Windows laptop: Settings → Privacy & security → Location → turn Location services on, and allow your browser.'))}</li><li>${e(tr('On a Mac: System Settings → Privacy & Security → Location Services → allow your browser.'))}</li><li>${e(tr('Best of all, drive with Trothen on your phone, which has GPS.'))}</li>`}</ul><button type="button" class="btn-sm btn-sm-primary" style="margin-top:6px;" onclick="ridesOnlineFromMap()">📍 ${e(tr('Choose where I am on the map, and go online'))}</button>`);
          return;
        }
        f = r;
        if (btn) btn.textContent = tr('Going online…');
      }
      await apiFetch('POST', '/rides/driver/online', { online: on, latitude: f ? f.latitude : undefined, longitude: f ? f.longitude : undefined });
      showToast(tr(on ? 'You are online. Riders nearby can find you.' : 'You are offline'));
      loadDriverPage();
    } catch (x) {
      say(`<strong>${e(tr(on ? 'You could not go online.' : 'Could not go offline.'))}</strong> ${e(x.message || '')}`);
    } finally {
      R.busy = false;
      if (btn && document.body.contains(btn)) { btn.disabled = false; btn.textContent = label; }
    }
  };
  window.ridesAnswer = async function (id, decision) {
    stopRing(); // v198
    try { const res = await apiFetch('POST', `/contracts/${encodeURIComponent(id)}/respond-offer`, { decision }); const st = res && res.contract && res.contract.status; showToast(tr(decision !== 'accept' ? 'Declined' : st === 'awaiting_payment' ? 'Accepted. The rider is asked to pay; you\'ll be told when they do.' : 'Accepted. Go to your rider.')); loadDriverPage(); } catch (x) { showToast(x.message || 'Could not answer'); loadDriverPage(); }
  };
  window.ridesArrived = async function (id) { try { await apiFetch('POST', `/rides/${encodeURIComponent(id)}/arrived`, {}); showToast(tr('The rider has been told')); loadDriverPage(); } catch (x) { showToast(x.message || 'Error'); } };
  window.ridesStart = async function (id) {
    const pin = (el('rd-pin-' + id) || {}).value || ''; const f = await here();
    try { await apiFetch('POST', `/rides/${encodeURIComponent(id)}/start`, { pin, latitude: f ? f.latitude : undefined, longitude: f ? f.longitude : undefined }); showToast(tr('Trip started')); loadDriverPage(); } catch (x) { showToast(x.message || 'Could not start'); }
  };
  window.ridesNoShow = async function (id) {
    if (!(await confirmDialog(tr('Report that the rider did not show up? The ride is cancelled and the rider is refunded.'), { confirmLabel: tr('Report no-show'), danger: true }))) return;
    try { await apiFetch('POST', `/rides/${encodeURIComponent(id)}/no-show`, {}); showToast(tr('The ride was cancelled and the rider was refunded')); loadDriverPage(); } catch (x) { showToast(x.message || 'Error'); }
  };
  window.ridesEnd = async function (id) { try { await apiFetch('POST', `/rides/${encodeURIComponent(id)}/end`, {}); showToast(tr('The rider has been asked to confirm')); loadDriverPage(); } catch (x) { showToast(x.message || 'Error'); } };


  // ── CONTACTS ─────────────────────────────────────────────────────────
  // Real phone calls and texts go through the phone's own dialer; the in-app
  // chat is the Messages page. Numbers are only sent by the server while the
  // trip or delivery is open.
  function digits(p) { return String(p || '').replace(/[^\d]/g, ''); }
  // v148: WhatsApp needs the number with its country code (231 77…), not as
  // dialled at home (077…). A number saved as 0886 123 456 used to open
  // WhatsApp on a wrong number.
  const CC = { Liberia: '231', Ghana: '233', Nigeria: '234', 'Sierra Leone': '232', Guinea: '224', "Côte d'Ivoire": '225', Senegal: '221', Gambia: '220', Kenya: '254', Uganda: '256', Tanzania: '255', Rwanda: '250', Cameroon: '237', 'United States': '1', Canada: '1', 'United Kingdom': '44' };
  function waDigits(phone, country) {
    let s = String(phone || '').trim(); if (!s) return '';
    if (s.startsWith('+')) return digits(s);
    let d = digits(s);
    if (d.startsWith('00')) return d.slice(2);
    const cc = CC[country || (AUTH.user && AUTH.user.country) || ''];
    if (cc && d.startsWith('0')) return cc + d.slice(1);
    if (cc && !d.startsWith(cc) && d.length <= 10) return cc + d;
    return d;
  }
  // v171: Walter: "fix how the call to the driver is done in the app, and the
  // text messages, with best practice and international standards". The ride
  // card showed Call / Text / WhatsApp links to the other person's own phone
  // number, so each could keep the other's number after the ride. Ride apps
  // (Uber, Bolt, Lyft) keep numbers private:
  //   - Call: Trothen's in-app call. Free over data, no number shared.
  //   - Message: the in-app chat with that person, plus one-tap quick messages
  //     ("I'm outside", "Where are you?"). Someone not on Trothen right then
  //     also gets it by text from Trothen's number (when SMS is set up).
  //   - Phone call through Trothen (when set up): rings your own phone and
  //     connects you; both see only Trothen's number. For weak data.
  //   - Other ways (your own phone call, SMS, WhatsApp) are still there for
  //     when nothing else works, saying plainly that they share your number.
  const QUICK = {
    rider: ['I\'m at the pick-up point.', 'I\'m coming out now.', 'Please wait 2 minutes.', 'Where are you now?'],
    driver: ['I\'m on my way.', 'I have arrived.', 'I can\'t find you. Where exactly are you?', 'I\'m running a few minutes late.'],
  };
  function contactRow(c, label, rideId) {
    if (!c) return '';
    const who = label ? `<span style="font-weight:600;">${e(label)}${c.name ? ': ' + e(c.name) : ''}</span> ` : '';
    const ph = c.phone ? c.phone.replace(/[^\d+]/g, '') : '', d = digits(c.phone);
    const other = ph ? `<details class="rd-other-ways" style="margin-top:6px;font-size:13.5px;"><summary style="cursor:pointer;color:var(--slate);">${e(tr('Other ways (shares your phone number)'))}</summary>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;"><a class="btn-sm btn-sm-outline" href="tel:${e(ph)}">📞 ${e(tr('Phone call'))}</a><a class="btn-sm btn-sm-outline" href="sms:${e(ph)}">✉️ SMS</a>${d.length >= 8 ? `<a class="btn-sm btn-sm-outline" href="https://wa.me/${e(waDigits(c.phone, c.country))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</div>
        <div class="ver-note" style="margin-top:6px;">${e(tr('These use your own phone and show them your number. Use them only if the in-app call does not work.'))}</div></details>` : '';
    if (c.guest) { // v198: a ride booked for someone else: call the rider on their phone; the app reaches whoever booked
      return `<div class="rd-contact" style="margin-top:10px;">
        <div style="margin-bottom:6px;"><span style="font-weight:600;">${e(trf('Rider: {n}', { n: c.name }))}</span> <span style="font-size:13.5px;color:var(--slate);">${e(trf('booked by {b}', { b: c.bookedBy || '' }))}</span></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${ph ? `<a class="btn-sm btn-sm-primary" href="tel:${e(ph)}">📞 ${e(trf('Call {n}', { n: c.name.split(' ')[0] }))}</a><a class="btn-sm btn-sm-outline" href="sms:${e(ph)}">✉️ SMS</a>${d.length >= 8 ? `<a class="btn-sm btn-sm-outline" href="https://wa.me/${e(d)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}` : ''}
          ${c.bridge && rideId ? `<button type="button" class="btn-sm btn-sm-outline" onclick="ridesPhoneCall(${jsArg(rideId)})">☎️ ${e(tr('Phone call via Trothen'))}</button>` : ''}
          <button type="button" class="btn-sm btn-sm-outline" onclick="ridesChat(${jsArg(c.id)})">💬 ${e(trf('Message {b} in the app', { b: c.bookedBy || '' }))}</button>
        </div>
        <div class="ver-note" style="margin-top:6px;">${e(tr('Someone booked this ride for the rider. The rider has the PIN from them. A phone call or SMS shows them your number.'))}</div>
      </div>`;
    }
    if (!c.id) { // deliveries and older screens: the person's id isn't known here
      if (!c.phone) return `<div style="font-size:13.5px;margin-top:8px;color:var(--slate);">${who}${e(tr('No phone number on file. Use Messages.'))} <a onclick="ridesOpenMessages()" style="cursor:pointer;color:var(--teal);text-decoration:underline;">${e(tr('Open Messages'))}</a></div>`;
      return `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px;">${who}<a class="btn-sm btn-sm-outline" href="tel:${e(ph)}">📞 ${e(tr('Call'))}</a><a class="btn-sm btn-sm-outline" href="sms:${e(ph)}">💬 ${e(tr('Text'))}</a>${d.length >= 8 ? `<a class="btn-sm btn-sm-outline" href="https://wa.me/${e(waDigits(c.phone, c.country))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}<a class="btn-sm btn-sm-ghost" onclick="ridesOpenMessages()" style="cursor:pointer;">✉️ ${e(tr('In-app message'))}</a></div>`;
    }
    const quick = (QUICK[c.role === 'driver' ? 'rider' : 'driver'] || []);
    return `<div class="rd-contact" style="margin-top:10px;">
      ${who ? `<div style="margin-bottom:6px;">${who}</div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn-sm btn-sm-primary" onclick="startCall(${jsArg(c.id)}, false, ${jsArg(c.name || '')})">📞 ${e(tr('Call'))}</button>
        <button type="button" class="btn-sm btn-sm-outline" onclick="ridesChat(${jsArg(c.id)})">💬 ${e(tr('Message'))}</button>
        ${c.bridge && rideId ? `<button type="button" class="btn-sm btn-sm-outline" onclick="ridesPhoneCall(${jsArg(rideId)})">☎️ ${e(tr('Phone call via Trothen'))}</button>` : ''}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">${quick.map(q => `<button type="button" class="btn-sm btn-sm-ghost rd-quick" style="border:1px solid var(--border);border-radius:16px;font-size:13px;" onclick="ridesQuick(${jsArg(c.id)}, ${jsArg(tr(q))}, this)">${e(tr(q))}</button>`).join('')}</div>
      <div class="ver-note" style="margin-top:6px;">${e(tr(c.bridge ? 'Calls and messages go through Trothen, so neither of you sees the other\'s phone number.' : 'Calls and messages in the app are free over data, and neither of you sees the other\'s phone number.'))}</div>
      ${other}
    </div>`;
  }
  window.ridesChat = function (id) {
    closeTrack();
    if (AUTH.user && AUTH.user.role === 'provider') selectProviderSection('messages'); else goToCustomerDashboard('messages');
    setTimeout(() => { if (typeof selectMessageContact === 'function') selectMessageContact(id); }, 400);
  };
  window.ridesQuick = async function (toId, text, btn) {
    if (btn) btn.disabled = true;
    try { await apiFetch('POST', '/messages', { toId, text }); showToast(tr('Sent') + ': "' + text + '"'); }
    catch (x) { showToast(x.message || tr('Could not send')); }
    finally { if (btn) setTimeout(() => { btn.disabled = false; }, 4000); }
  };
  window.ridesPhoneCall = async function (rideId) {
    const ok = await confirmDialog(tr('Trothen will ring your phone now. Answer it, and you are connected to them. Neither of you sees the other\'s number. Normal call charges may apply.'), { confirmLabel: tr('Ring my phone') });
    if (!ok) return;
    try { await apiFetch('POST', `/rides/${encodeURIComponent(rideId)}/phone-call`); showToast(tr('Your phone will ring in a few seconds. Answer it to be connected.')); }
    catch (x) { showToast(x.message || tr('The call could not be placed. Try Call in the app.')); }
  };
  window.ridesOpenMessages = function () {
    closeTrack();
    if (AUTH.user && AUTH.user.role === 'provider') selectProviderSection('messages'); else goToCustomerDashboard('messages');
  };

  // ── LIVE TRACKING MAP (rides and deliveries) ─────────────────────────
  const T = { map: null, layer: null, timer: null, kind: null, id: null, fitted: false };
  const VEH = { motorbike: '🏍️', keke: '🛺', car: '🚗', van: '🚐', truck: '🚚', bicycle: '🚲', 'on foot': '🚶' };
  window.closeTrack = function () {
    clearInterval(T.timer); T.timer = null;
    if (T.map) { try { T.map.remove(); } catch (x) {} }
    T.map = null; T.layer = null; T.fitted = false; T.m = null; T.framePts = null;
    if (T.esc) { document.removeEventListener('keydown', T.esc); T.esc = null; }
    v105Close('tq-help');
    v105Close('track-overlay');
  };
  function norm(kind, j) {
    if (kind === 'ride') { const r = openDrop(j.ride); return { arrivedAt: r.driverArrivedAt || null, pin: r.pin || null, shareUrl: r.shareUrl || null, status: r.status, title: 'Ride #' + r.number, phase: r.phase, driver: r.driver, vehicle: r.driver && r.driver.vehicle, live: r.live, stale: r.stale, pickup: r.pickup, dropoff: r.dropoff, remainingKm: r.remainingKm, etaMinutes: r.etaMinutes, trail: r.trail, contacts: { driver: r.role === 'rider' ? r.contact : null, rider: r.role === 'driver' ? r.contact : null }, viewer: r.role }; }
    return { dropoffCode: j.dropoffCode || null, status: j.phase === 'delivered' ? 'completed' : 'active', title: 'Order #' + j.orderNumber, phase: j.phase, driver: j.driver, vehicle: j.driver && j.driver.vehicle, live: j.live, stale: j.stale, pickup: j.pickup, dropoff: j.dropoff, remainingKm: j.remainingKm, etaMinutes: j.etaMinutes, trail: j.trail, contacts: j.contacts || {}, viewer: j.viewer };
  }
  const PHASE_WORDS = {
    waiting_driver: 'Waiting for the driver to accept', to_store: 'The driver is heading to the store to collect it', to_customer: 'On the way with your goods', to_pickup: 'The driver is coming to pick up the rider', to_destination: 'On the way to the destination',
    delivered: 'Delivered', completed: 'Finished', cancelled: 'Cancelled', none: 'No delivery driver on this order',
  };
  // v193: Walter: "Can the app look like this for the rides and delivery" (a ride app's trip
  // screen). The live tracking is now one full screen, like the ride apps people know:
  //   - the map fills the screen: the road to where the driver goes next, drawn in black, the
  //     driver's vehicle moving and turning with the road, and "3 min away" on the meeting point;
  //   - a sheet at the bottom: what is happening in a few words, the time of arrival as a clock
  //     time, a 5-step progress bar, the driver (photo, name, plate, vehicle, rating), one tap to
  //     call or message, and the trip or delivery details (PIN, drop-off code, places).
  // It is Trothen's own design (colours, words and icons), not a copy of another app.
  function tripCss() {
    if (el('tq-css')) return;
    document.head.insertAdjacentHTML('beforeend', `<style id="tq-css">
      .tq-wrap{position:fixed;inset:0;z-index:5200;background:rgba(10,20,32,.55);display:flex;align-items:center;justify-content:center;}
      .tq-panel{position:relative;width:100%;height:100%;background:var(--offwhite,#F2F4F6);overflow:hidden;}
      @media (min-width:720px){.tq-panel{width:min(460px,96vw);height:min(880px,94vh);border-radius:18px;box-shadow:0 10px 40px rgba(0,0,0,.35);}}
      .tq-map{position:absolute;inset:0;z-index:0;background:#E8ECEF;}
      .tq-fab{position:absolute;z-index:700;top:max(14px,env(safe-area-inset-top));height:46px;min-width:46px;border-radius:23px;border:0;background:#fff;color:#111;box-shadow:0 2px 10px rgba(0,0,0,.22);font:600 16px var(--font-body,inherit);display:flex;align-items:center;justify-content:center;gap:6px;padding:0 14px;cursor:pointer;}
      .tq-close{left:14px;padding:0;font-size:20px;}
      .tq-help{right:14px;}
      .tq-recenter{right:14px;top:auto;bottom:calc(var(--tq-sheet-h,300px) + 14px);display:none;}
      .tq-sheet{position:absolute;left:0;right:0;bottom:0;z-index:650;background:var(--card,#fff);color:var(--text,#0E1A26);border-radius:20px 20px 0 0;box-shadow:0 -4px 22px rgba(0,0,0,.18);padding:6px 18px calc(16px + env(safe-area-inset-bottom));max-height:58%;overflow:auto;transition:max-height .25s ease;}
      .tq-sheet.open{max-height:88%;}
      .tq-grip{display:block;width:100%;height:32px;margin:-6px 0 2px;border:0;background:none;cursor:pointer;position:relative;touch-action:manipulation;}
      .tq-grip::after{content:"";position:absolute;left:50%;top:12px;width:46px;height:5px;margin-left:-23px;border-radius:3px;background:#C9CED4;}
      .tq-title{font:700 24px/1.2 var(--font-display,inherit);text-align:center;margin:2px 0 4px;color:var(--navy,#0F2640);}
      html.dark .tq-title{color:#E6EDF5;}
      .tq-eta{text-align:center;font-size:16px;color:var(--muted,#56616D);margin-bottom:12px;}
      .tq-eta .ok{color:var(--success,#1F7A55);font-weight:600;}
      .tq-eta .late{color:#8C6423;font-weight:600;}
      .tq-steps{display:flex;gap:8px;margin:0 0 16px;}
      .tq-steps span{flex:1;height:5px;border-radius:3px;background:#E3E6EA;overflow:hidden;position:relative;}
      .tq-steps span i{position:absolute;inset:0 auto 0 0;background:var(--gold,#8A6510);border-radius:3px;transition:width .6s ease;}
      .tq-steps span.now i{animation:tqPulse 1.6s ease-in-out infinite;}
      @keyframes tqPulse{50%{opacity:.55}}
      @media (prefers-reduced-motion:reduce){.tq-steps span.now i{animation:none}.tq-sheet{transition:none}}
      .tq-driver{display:flex;gap:14px;align-items:center;margin:4px 0 14px;}
      .tq-face{position:relative;flex:none;width:78px;height:78px;}
      .tq-face img,.tq-face .ini{width:78px;height:78px;border-radius:50%;object-fit:cover;border:3px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.2);}
      .tq-face .ini{display:flex;align-items:center;justify-content:center;font:700 26px var(--font-display,inherit);color:#fff;background:var(--teal,#1D5FA8);}
      .tq-face .rate{position:absolute;left:50%;bottom:-8px;transform:translateX(-50%);background:#fff;color:#111;border-radius:12px;padding:1px 8px;font-size:13px;font-weight:600;box-shadow:0 1px 4px rgba(0,0,0,.2);white-space:nowrap;}
      .tq-veh{flex:none;width:64px;height:64px;border-radius:50%;background:var(--offwhite,#F2F4F6);display:flex;align-items:center;justify-content:center;font-size:36px;margin-left:-28px;border:3px solid var(--card,#fff);}
      .tq-who{min-width:0;}
      .tq-who .nm{font:700 20px var(--font-display,inherit);color:var(--success,#1F7A55);}
      .tq-who .pl{font:700 19px var(--font-display,inherit);color:var(--text,#0E1A26);letter-spacing:.03em;}
      .tq-who .mk{font-size:17px;margin-top:2px;}
      .tq-badge{display:inline-flex;align-items:center;gap:5px;margin-top:6px;padding:2px 9px;border-radius:7px;background:#FFF4D6;color:#5E4508;font-size:13.5px;font-weight:600;}
      .tq-acts{display:flex;gap:10px;align-items:center;margin:2px 0 14px;}
      .tq-round{flex:none;width:52px;height:52px;border-radius:50%;border:0;background:var(--offwhite,#F2F4F6);font-size:20px;cursor:pointer;display:flex;align-items:center;justify-content:center;color:inherit;text-decoration:none;}
      .tq-pill{flex:1;min-width:0;height:52px;border-radius:26px;border:0;background:var(--offwhite,#F2F4F6);font:500 16px var(--font-body,inherit);text-align:left;padding:0 18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;color:inherit;}
      .tq-side{flex:none;height:52px;border-radius:26px;border:0;background:var(--offwhite,#F2F4F6);font:600 15px var(--font-body,inherit);padding:0 16px;white-space:nowrap;cursor:pointer;color:inherit;}
      .tq-box{border:1.5px solid var(--border,#C3CCD6);border-radius:14px;padding:12px 14px;margin-bottom:12px;}
      .tq-box summary{cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center;gap:10px;}
      .tq-box summary::-webkit-details-marker{display:none}
      .tq-box .lbl{font-size:13px;color:var(--muted,#56616D);}
      .tq-box .big{font-size:17px;font-weight:600;}
      .tq-row{display:flex;gap:10px;align-items:flex-start;margin-top:10px;}
      .tq-row .dot{width:12px;height:12px;border-radius:50%;flex:none;margin-top:5px;}
      .tq-code{font-size:26px;font-weight:700;letter-spacing:6px;}
      .tq-map .leaflet-top.leaflet-right{top:66px;}
      .tq-map .leaflet-bottom{bottom:calc(var(--tq-sheet-h,300px) + 2px);}
      .tq-there{background:#fff;border:0;border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,.25);font:700 16px var(--font-body,inherit);color:#111;padding:6px 10px;}
      .tq-there::before{display:none;}
    </style>`);
  }
  const STEP_WORDS = {
    ride: ['Driver accepted', 'Coming to you', 'Driver is here', 'On the way', 'Arrived'],
    order: ['Driver accepted', 'Collecting your order', 'Picked up', 'Heading your way', 'Delivered'],
  };
  function headline(n) {
    const v = n.viewer;
    if (n.phase === 'cancelled') return tr('Cancelled');
    if (T.kind === 'ride') {
      if (n.phase === 'delivered') return tr(v === 'driver' ? 'Trip finished' : 'You have arrived');
      if (n.phase === 'to_destination') return tr(v === 'driver' ? 'Take the rider to the drop-off' : 'Heading to your destination…');
      if (n.phase === 'to_pickup') return n.arrivedAt ? tr(v === 'driver' ? 'You are at the pick-up' : 'Your driver is here') : tr(v === 'driver' ? 'Head to the pick-up' : 'Heading your way…');
      return tr(PHASE_WORDS[n.phase] || n.phase);
    }
    if (n.phase === 'waiting_driver') return tr('Finding your driver…');
    if (n.phase === 'to_store') return tr(v === 'seller' ? 'The driver is coming to collect it' : 'Picking up your order…');
    if (n.phase === 'to_customer') return tr(v === 'seller' ? 'On the way to the customer' : 'Heading your way…');
    return tr(PHASE_WORDS[n.phase] || n.phase);
  }
  // Which of the 5 steps is happening, and how far into it (0 to 1).
  function stepOf(n) {
    if (n.phase === 'delivered') return [5, 0];
    if (T.kind === 'ride') {
      if (n.phase === 'to_pickup') return n.arrivedAt ? [3, 0] : [1, progressIn(n)];
      if (n.phase === 'to_destination') return [3, progressIn(n)];
      return [0, 0.3];
    }
    if (n.phase === 'waiting_driver') return [0, 0.3];
    if (n.phase === 'to_store') return [1, progressIn(n)];
    if (n.phase === 'to_customer') return [3, progressIn(n)];
    return [0, 0];
  }
  function progressIn(n) {
    if (n.remainingKm == null) return 0.15;
    const key = n.phase;
    if (!T.startKm || T.startKm.phase !== key || n.remainingKm > T.startKm.km) T.startKm = { phase: key, km: Math.max(n.remainingKm, 0.05) };
    return Math.max(0.08, Math.min(0.95, 1 - n.remainingKm / T.startKm.km));
  }
  function stepsHTML(n) {
    const [at, part] = stepOf(n);
    const words = STEP_WORDS[T.kind === 'ride' ? 'ride' : 'order'];
    return words.map((w, i) => {
      const fill = i < at ? 1 : i === at ? part : 0;
      return `<span class="${i === at && n.phase !== 'delivered' ? 'now' : ''}" title="${e(tr(w))}"><i style="width:${Math.round(fill * 100)}%"></i></span>`;
    }).join('') + `<span class="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);">${e(tr('Step'))} ${Math.min(5, at + 1)} / 5: ${e(tr(words[Math.min(4, at)]))}</span>`;
  }
  function clockIn(min) {
    try { return new Date(Date.now() + min * 60000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (x) { return ''; }
  }
  function etaHTML(n) {
    if (['delivered', 'cancelled'].includes(n.phase)) return '';
    if (n.phase === 'waiting_driver') return `<span>${e(tr('A driver will accept soon'))}</span>`;
    if (!n.live) return `<span class="late">${e(tr('Waiting for the driver\'s location'))}</span>`;
    if (n.stale) return `<span class="late">${e(tr('Last seen'))} ${n.live.secondsAgo < 3600 ? Math.max(1, Math.round(n.live.secondsAgo / 60)) + ' ' + e(tr('min ago')) : e(tr('a while ago'))}</span>`;
    if (T.kind === 'ride' && n.arrivedAt && n.phase === 'to_pickup') return `<span class="ok">${e(tr(n.viewer === 'driver' ? 'Waiting for the rider' : 'Meet your driver at the pick-up'))}</span>`;
    const bits = [`<span class="ok">${e(tr('Live'))}</span>`];
    if (n.etaMinutes) bits.push(`${e(tr('Arrives'))} ${e(clockIn(n.etaMinutes))}`);
    if (n.remainingKm != null) bits.push(e(km(n.remainingKm)));
    return bits.join(' · ');
  }
  function driverHTML(n) {
    const d = n.driver; if (!d) return '';
    if (n.viewer === 'driver') return ''; // the driver doesn't need their own card
    const first = String(d.name || '').trim().split(/\s+/)[0] || tr('Driver');
    const face = d.profilePhotoUrl ? `<img src="${e(d.profilePhotoUrl)}" alt="${e(first)}" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'ini',textContent:${e(JSON.stringify((d.initials || first[0] || '?').slice(0, 2)))}}))">` : `<div class="ini" aria-hidden="true">${e((d.initials || first[0] || '?').slice(0, 2))}</div>`;
    const rating = d.rating ? `<span class="rate">★ ${e(Number(d.rating).toFixed(1))}</span>` : '';
    const top = d.rating >= 4.8 && (d.jobs || 0) >= 20 ? `<div class="tq-badge">🏅 ${e(tr('Top-rated driver'))}</div>` : (d.jobs ? `<div class="tq-badge" style="background:var(--offwhite,#F2F4F6);color:var(--slate,#3A4652);">${e(d.jobs)} ${e(tr(T.kind === 'ride' ? 'trips' : 'jobs'))}</div>` : '');
    const vWord = { motorbike: 'Motorbike', keke: 'Keke', car: 'Car', van: 'Van', truck: 'Truck', bicycle: 'Bicycle', 'on foot': 'On foot' }[n.vehicle] || '';
    return `<div class="tq-driver"><div class="tq-face">${face}${rating}</div><div class="tq-veh" aria-hidden="true">${VEH_SVG[n.vehicle] ? SVG(VEH_SVG[n.vehicle], 46) : (VEH[n.vehicle] || '🚗')}</div>
      <div class="tq-who"><div><span class="nm">${e(first.toUpperCase())}</span>${d.plate ? ` <span class="pl">· ${e(d.plate)}</span>` : ''}</div>
      <div class="mk">${e(d.make || tr(vWord))}</div>${top}</div></div>`;
  }
  // The one person this viewer talks to most: the rider talks to the driver, the driver to the rider or customer.
  function mainContact(n) {
    const cs = n.contacts || {};
    if (n.viewer === 'driver') return cs.rider || cs.customer || null;
    return cs.driver || (n.viewer === 'customer' ? cs.seller : cs.customer) || null;
  }
  function actionsHTML(n) {
    const c = mainContact(n);
    const ph = c && c.phone ? c.phone.replace(/[^\d+]/g, '') : '';
    const call = c && c.id ? `<button type="button" class="tq-round" aria-label="${e(tr('Call'))}" onclick="startCall(${jsArg(c.id)}, false, ${jsArg(c.name || '')})">📞</button>`
      : ph ? `<a class="tq-round" aria-label="${e(tr('Call'))}" href="tel:${e(ph)}">📞</a>` : '';
    const msg = c && c.id ? `ridesChat(${jsArg(c.id)})` : 'ridesOpenMessages()';
    const side = T.kind === 'ride' && n.shareUrl ? `<button type="button" class="tq-side" onclick="ridesShare(${jsArg(n.shareUrl)})">↗ ${e(tr('Share trip'))}</button>` : '';
    if (!c && !side) return '';
    return `<div class="tq-acts">${call}<button type="button" class="tq-pill" onclick="${msg}">${e(tr('Message'))}</button>${side}</div>`;
  }
  function placeRow(color, label, p) {
    if (!p) return '';
    const words = p.place || p.address || p.name || '';
    return `<div class="tq-row"><span class="dot" style="background:${color};"></span><div><div class="lbl">${e(tr(label))}</div><div>${e(words || tr('Pin on the map'))}</div>${p.note ? `<div class="lbl">📝 ${e(p.note)}</div>` : ''}</div></div>`;
  }
  function detailsHTML(n) {
    const ride = T.kind === 'ride';
    const head = ride ? (n.viewer === 'driver' ? 'Trip details' : n.pin ? 'Your PIN and trip details' : 'Trip details') : 'Delivery details';
    const first = ride ? (n.pin ? `${tr('Your PIN')}: ${n.pin}` : (n.dropoff && (n.dropoff.address || n.dropoff.place)) || '') : (n.dropoffCode ? `${tr('Drop-off code')}: ${n.dropoffCode}` : (n.dropoff && n.dropoff.place) || '');
    const code = ride && n.pin ? `<div class="tq-row"><span class="dot" style="background:var(--gold,#8A6510);"></span><div><div class="lbl">${e(tr('Your PIN: give it to the driver when you get in, after checking the plate.'))}</div><div class="tq-code">${e(n.pin)}</div></div></div>`
      : !ride && n.dropoffCode ? `<div class="tq-row"><span class="dot" style="background:var(--gold,#8A6510);"></span><div><div class="lbl">${e(tr('Give this to the driver only when you have your goods in your hands.'))}</div><div class="tq-code">${e(n.dropoffCode)}</div></div></div>` : '';
    const cs = n.contacts || {};
    const more = [['driver', 'Driver'], ['rider', 'Rider'], ['customer', 'Customer'], ['seller', 'Seller']].filter(([k]) => cs[k]).map(([k, l]) => contactRow(cs[k], tr(l), ride ? T.id : null)).join('');
    const sos = ride && n.status === 'active' && n.viewer === 'rider' ? `<button type="button" class="btn-sm btn-sm-outline" style="margin-top:12px;color:#B3423A;border-color:#B3423A;" onclick="ridesSOS(${jsArg(T.id)})">🆘 ${e(tr('Emergency'))}</button>` : '';
    return `<details class="tq-box" id="tq-details-box"${T.detailsOpen ? ' open' : ''} ontoggle="ridesTripDetails(this.open)"><summary><div style="min-width:0;"><div class="lbl">${e(tr(head))}</div><div class="big" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${e(first || n.title)}</div></div><span aria-hidden="true" style="font-size:18px;">⌄</span></summary>
      ${code}${placeRow('#2E8C6F', ride ? 'Pick-up' : 'Store', n.pickup)}${placeRow('#111', ride ? 'Destination' : 'Delivery to', n.dropoff)}
      <div class="tq-row"><span class="dot" style="background:#C3CCD6;"></span><div><div class="lbl">${e(tr(ride ? 'Ride' : 'Order'))}</div><div>${e(n.title)}</div></div></div>
      ${more ? `<div style="border-top:1px solid var(--border,#C3CCD6);margin-top:12px;padding-top:4px;"><div class="lbl" style="margin-top:8px;">${e(tr('More ways to reach them'))}</div>${more}</div>` : ''}
      ${sos}
      <div class="ver-note" style="margin-top:10px;">${e(tr('The position comes from the driver\'s phone while this is open and their Trothen page is on. It stops when the trip or delivery ends.'))}</div></details>`;
  }
  window.ridesTripDetails = function (open) { T.detailsOpen = !!open; if (open) { const s = el('tq-sheet'); if (s) s.classList.add('open'); setTimeout(sheetResized, 260); } };
  window.ridesTripSheet = function () { const s = el('tq-sheet'); if (!s) return; s.classList.toggle('open'); setTimeout(sheetResized, 260); };
  window.ridesTripHelp = function () {
    const ride = T.kind === 'ride', id = T.id;
    v105Overlay('tq-help', `<div class="modal-header"><button class="modal-close" onclick="v105Close('tq-help')" aria-label="${e(tr('Close'))}">✕</button><h3>${e(tr('Help with this'))} ${e(tr(ride ? 'ride' : 'delivery'))}</h3></div>
      <div class="modal-body" style="display:grid;gap:10px;">
        ${ride ? `<button class="btn-sm btn-sm-outline" style="justify-content:flex-start;padding:12px 14px;color:#B3423A;" onclick="v105Close('tq-help');ridesSOS(${jsArg(id)})">🆘 ${e(tr('Emergency: alert the Trothen team'))}</button>
        <button class="btn-sm btn-sm-outline" style="justify-content:flex-start;padding:12px 14px;" onclick="v105Close('tq-help');ridesReport(${jsArg(id)})">⚠️ ${e(tr('Report a problem with this ride'))}</button>` : ''}
        <button class="btn-sm btn-sm-outline" style="justify-content:flex-start;padding:12px 14px;" onclick="v105Close('tq-help');ridesOpenMessages()">💬 ${e(tr('Open Messages'))}</button>
        ${typeof toggleSupportChat === 'function' ? `<button class="btn-sm btn-sm-outline" style="justify-content:flex-start;padding:12px 14px;" onclick="v105Close('tq-help');closeTrack();toggleSupportChat()">❓ ${e(tr('Ask Trothen support'))}</button>` : ''}
        ${!ride ? `<div class="ver-note">${e(tr('For a problem with the goods, open the order in My Orders and choose Report a problem.'))}</div>` : ''}
      </div>`, 420);
    const o = el('tq-help'); if (o) o.style.zIndex = 5300;
  };
  function sheetResized() {
    const s = el('tq-sheet'), p = el('track-overlay'); if (!s || !p) return;
    p.style.setProperty('--tq-sheet-h', s.offsetHeight + 'px'); p.style.setProperty('--trip-sheet-h', s.offsetHeight + 'px');
    frameTrip(false);
  }
  // v201: Walter: "look at the car icon, it looks very not professional". Every map now shows a driver
  // the way ride apps do: a car or van drawn from above, turned the way it is driving; a motorbike, keke
  // or bicycle as a white icon on a navy disc. (Before: a small outline car in a white box.)
  function mapVeh(vehicle, deg) {
    const big = ['car', 'van', 'truck'].includes(vehicle);
    const html = big
      ? `<div class="tq-car" style="transform:rotate(${Math.round(deg || 0)}deg);transition:transform .8s ease;width:40px;height:40px;">${carSvg(vehicle, '')}</div>`
      : `<div style="width:38px;height:38px;border-radius:50%;background:#0F2640;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;">${SVG(VEH_SVG[vehicle] || VEH_SVG.motorbike, 26).replace('stroke="#12161F"', 'stroke="#FFFFFF"')}</div>`;
    return L.divIcon({ className: 'tmap-veh', iconSize: [40, 40], iconAnchor: [20, 20], html });
  }
  // turn a vehicle marker towards where it is going (only when it really moved, ~10 m)
  function turnVeh(marker, to) {
    try {
      const from = marker.__last; marker.__last = { latitude: to[0], longitude: to[1] };
      if (!from) return;
      if (Math.abs(from.latitude - to[0]) + Math.abs(from.longitude - to[1]) < 0.0001) return;
      const deg = bearingTo(from, marker.__last);
      const n = marker.getElement && marker.getElement(); const car = n && n.querySelector('.tq-car');
      if (car) car.style.transform = `rotate(${Math.round(deg)}deg)`;
    } catch (x) { /* only looks */ }
  }
  function carSvg(vehicle, style) {
    return `<svg viewBox="0 0 40 40" width="40" height="40" style="${style}" aria-hidden="true"><ellipse cx="20" cy="21" rx="10" ry="17" fill="rgba(0,0,0,.22)"/><rect x="11" y="3" width="18" height="34" rx="7" fill="#fff" stroke="#9AA3AD" stroke-width="1"/><rect x="13" y="9" width="14" height="7" rx="2.5" fill="#2B3440"/><rect x="13.5" y="18" width="13" height="10" rx="2" fill="${vehicle === 'car' ? '#1F7A55' : '#1D5FA8'}"/><rect x="13" y="29" width="14" height="5" rx="2" fill="#2B3440"/><rect x="12" y="35" width="4" height="2" rx="1" fill="#E0533D"/><rect x="24" y="35" width="4" height="2" rx="1" fill="#E0533D"/></svg>`;
  }
  // A vehicle seen from above, turned the way it is going (a car or van), or its icon in a circle.
  function vehicleIcon(vehicle, deg) {
    const big = ['car', 'van', 'truck'].includes(vehicle);
    const html = big
      ? `<div class="tq-car" style="transform:rotate(${Math.round(deg || 0)}deg);transition:transform .8s ease;width:40px;height:40px;">${carSvg(vehicle, '')}</div>`
      : `<div style="width:40px;height:40px;border-radius:50%;background:#fff;box-shadow:0 1px 6px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;font-size:24px;">${VEH[vehicle] || '🚚'}</div>`;
    return L.divIcon({ className: '', iconSize: [40, 40], iconAnchor: [20, 20], html });
  }
  function bearing(a, b) {
    const r = Math.PI / 180, y = Math.sin((b[1] - a[1]) * r) * Math.cos(b[0] * r);
    const x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos((b[1] - a[1]) * r);
    return (Math.atan2(y, x) / r + 360) % 360;
  }
  function frameTrip(force) {
    if (!T.map || !T.framePts || !T.framePts.length) return;
    if (!T.follow && !force) return;
    const s = el('tq-sheet'); const sh = s ? s.offsetHeight : 260;
    const b = L.latLngBounds(T.framePts);
    try {
      if (b.getNorthEast().equals(b.getSouthWest())) T.map.setView(b.getCenter(), Math.max(T.map.getZoom(), 16), { animate: true });
      else T.map.fitBounds(b, { paddingTopLeft: [40, 84], paddingBottomRight: [40, sh + 30], maxZoom: 17, animate: true });
    } catch (x) { /* the map is closing */ }
  }
  window.ridesTripRecenter = function () { T.follow = true; const b = el('tq-recenter'); if (b) b.style.display = 'none'; frameTrip(true); };
  window.openTrack = async function (kind, id) {
    closeTrack();
    tripCss();
    T.kind = kind; T.id = id; T.follow = true; T.detailsOpen = false; T.startKm = null; T.lastLive = null; T.deg = 0;
    document.body.insertAdjacentHTML('beforeend', `<div id="track-overlay" class="tq-wrap" role="dialog" aria-modal="true" aria-label="${e(tr(kind === 'ride' ? 'Your ride, live' : 'Your delivery, live'))}" onclick="if(event.target===this)closeTrack()">
      <div class="tq-panel">
        <div id="trk-map" class="tq-map" aria-label="${e(tr('Map'))}"></div>
        <button type="button" class="tq-fab tq-close" onclick="closeTrack()" aria-label="${e(tr('Close'))}">✕</button>
        <button type="button" class="tq-fab tq-help" onclick="ridesTripHelp()"><span aria-hidden="true" style="display:inline-flex;width:22px;height:22px;border:2px solid #111;border-radius:50%;align-items:center;justify-content:center;font-size:13px;">?</span>${e(tr('Help'))}</button>
        <button type="button" class="tq-fab tq-recenter" id="tq-recenter" onclick="ridesTripRecenter()" aria-label="${e(tr('Re-centre'))}">◎</button>
        <div class="tq-sheet" id="tq-sheet">
          <button type="button" class="tq-grip" onclick="ridesTripSheet()" aria-label="${e(tr('Show more or less'))}"></button>
          <h3 class="tq-title" id="trk-status" aria-live="polite">${e(tr('Loading…'))}</h3>
          <div class="tq-eta" id="trk-sub"></div>
          <div class="tq-steps" id="tq-steps"></div>
          <div id="tq-driver"></div>
          <div id="tq-actions"></div>
          <div id="trk-contacts"></div>
          <p id="trk-title" style="display:none;"></p>
        </div>
      </div></div>`);
    if (!R.cfg) await loadConfig();
    const ok = await loadLeaflet(); const box = el('trk-map'); if (!box) return;
    if (!ok) { box.innerHTML = `<div style="padding:90px 20px;text-align:center;color:var(--slate);">${e(tr("The map couldn't load. The status below still updates."))}</div>`; }
    else {
      T.map = L.map(box, { zoomControl: false, attributionControl: true }).setView([6.3156, -10.8074], 14);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: (R.cfg && R.cfg.tileAttribution) || '&copy; OpenStreetMap contributors', trothenQuiet: true }).addTo(T.map);
      T.layer = L.layerGroup().addTo(T.map);
      const stop = () => { if (!T.follow) return; T.follow = false; const b = el('tq-recenter'); if (b) b.style.display = 'flex'; };
      T.map.on('dragstart', stop); T.map.on('zoomstart', (ev) => { if (ev && ev.originalEvent) stop(); });
      box.addEventListener('wheel', stop, { passive: true });
      setTimeout(() => { if (T.map) T.map.invalidateSize(); }, 80);
    }
    await refreshTrack();
    T.timer = setInterval(refreshTrack, 6000);
    document.addEventListener('keydown', T.esc = (ev) => { if (ev.key === 'Escape' && !el('tq-help')) closeTrack(); });
  };
  async function refreshTrack() {
    if (!el('trk-status')) return closeTrack();
    let j, n;
    try { j = await apiFetch('GET', T.kind === 'ride' ? `/rides/${encodeURIComponent(T.id)}` : `/store/orders/${encodeURIComponent(T.id)}/track`); n = norm(T.kind, j); }
    catch (x) { el('trk-sub').innerHTML = `<span class="late">${e(x.message || tr('Could not load'))}</span>`; return; }
    if (!el('trk-status')) return;
    el('trk-title').textContent = n.title;
    el('trk-status').textContent = headline(n);
    el('trk-sub').innerHTML = etaHTML(n);
    el('tq-steps').innerHTML = stepsHTML(n);
    el('tq-driver').innerHTML = driverHTML(n);
    el('tq-actions').innerHTML = actionsHTML(n);
    el('trk-contacts').innerHTML = detailsHTML(n);
    sheetResized();
    if (!T.map || !T.layer) return;
    const M = T.m || (T.m = {});
    const ring = (fill, edge) => L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: `<div style="width:22px;height:22px;border-radius:50%;background:${edge};display:flex;align-items:center;justify-content:center;box-shadow:0 1px 5px rgba(0,0,0,.4);"><div style="width:8px;height:8px;border-radius:50%;background:${fill};"></div></div>` });
    const toPickup = ['to_pickup', 'to_store', 'waiting_driver'].includes(n.phase);
    const put = (key, p, make) => {
      if (!p || p.latitude == null) { if (M[key]) { T.layer.removeLayer(M[key]); M[key] = null; } return null; }
      const ll = [p.latitude, p.longitude];
      if (!M[key]) M[key] = make(ll).addTo(T.layer); else if (window.TrothenMap) TrothenMap.glide(M[key], ll); else M[key].setLatLng(ll);
      return ll;
    };
    // the place the driver is heading to now is the black ring; the other one is small and grey
    const pk = put('pickup', n.pickup, (ll) => L.marker(ll, { icon: ring('#fff', toPickup ? '#111' : '#2E8C6F') }));
    const dp = put('dropoff', n.dropoff, (ll) => L.marker(ll, { icon: ring('#fff', toPickup ? '#8C96A0' : '#111') }));
    if (M.pickup) M.pickup.setIcon(ring('#fff', toPickup ? '#111' : '#2E8C6F'));
    if (M.dropoff) M.dropoff.setIcon(ring('#fff', toPickup ? '#8C96A0' : '#111'));
    if (M.trail) { T.layer.removeLayer(M.trail); M.trail = null; } // the road ahead matters, not where they have been
    // the vehicle, turned the way it is going
    let lv = null;
    if (n.live) {
      const ll = [n.live.latitude, n.live.longitude];
      const prev = T.lastLive || (n.trail && n.trail.length > 1 ? n.trail[n.trail.length - 2] : null);
      if (prev && L.latLng(prev).distanceTo(L.latLng(ll)) > 8) T.deg = bearing(prev, ll);
      T.lastLive = ll;
      if (!M.driver) M.driver = L.marker(ll, { zIndexOffset: 900, icon: vehicleIcon(n.vehicle, T.deg), keyboard: false }).addTo(T.layer);
      else { if (window.TrothenMap) TrothenMap.glide(M.driver, ll); else M.driver.setLatLng(ll); const c = M.driver.getElement && M.driver.getElement(); const car = c && c.querySelector('.tq-car'); if (car) car.style.transform = `rotate(${Math.round(T.deg)}deg)`; }
      lv = ll;
    } else if (M.driver) { T.layer.removeLayer(M.driver); M.driver = null; }
    // "3 min away" on the place they are heading to
    const next = toPickup ? pk : dp, nextM = toPickup ? M.pickup : M.dropoff, otherM = toPickup ? M.dropoff : M.pickup;
    if (otherM && otherM.getTooltip()) otherM.unbindTooltip();
    let tip = null;
    if (n.phase === 'delivered') tip = null;
    else if (T.kind === 'ride' && n.arrivedAt && n.phase === 'to_pickup') tip = tr('Driver is here');
    else if (n.etaMinutes && n.live && !n.stale) tip = trf('{n} min away', { n: n.etaMinutes });
    if (nextM) { if (tip) { if (nextM.getTooltip()) nextM.setTooltipContent(e(tip)); else nextM.bindTooltip(e(tip), { permanent: true, direction: 'right', offset: [14, 0], className: 'tq-there' }).openTooltip(); } else if (nextM.getTooltip()) nextM.unbindTooltip(); }
    const pts = [];
    if (lv) pts.push(lv);
    if (next) pts.push(next);
    if (!lv) { if (pk) pts.push(pk); if (dp) pts.push(dp); }
    T.framePts = pts;
    if (window.TrothenMap) {
      if (lv && next && n.phase !== 'delivered') TrothenMap.drawRoute(T.map, n.live, toPickup ? n.pickup : n.dropoff, { slot: 'approach', color: '#111', vehicle: n.vehicle });
      else if (T.map.__routes && T.map.__routes.approach) { T.map.removeLayer(T.map.__routes.approach.layer); delete T.map.__routes.approach; }
      if (!lv && pk && dp) TrothenMap.drawRoute(T.map, n.pickup, n.dropoff, { slot: 'trip', color: '#111', vehicle: n.vehicle });
      else if (T.map.__routes && T.map.__routes.trip) { T.map.removeLayer(T.map.__routes.trip.layer); delete T.map.__routes.trip; }
    }
    if (!T.fitted) { frameTrip(true); T.fitted = true; } else frameTrip(false);
  }

  // ── DRIVER BEACON: sends this phone's position while a job is open ────
  const BCN = { watch: null, latest: null, jobs: [], scanTimer: null, sendTimer: null, lock: null, denied: false, started: false };
  function barHTML() {
    if (BCN.denied) return `<span style="width:10px;height:10px;border-radius:50%;background:#E5533D;flex-shrink:0;"></span><span style="flex:1;">${e(tr('Location is blocked, so customers cannot see where you are. Allow location for this site.'))}</span>`;
    const acc = BCN.latest && BCN.latest.accuracyM ? ' · ' + Math.round(BCN.latest.accuracyM) + ' m' : '';
    if (BCN.offline) return `<span style="width:10px;height:10px;border-radius:50%;background:#E0A526;flex-shrink:0;"></span><span style="flex:1;">${e(tr('No signal. Your route is being saved and will be sent when you are back online.'))}</span>`;
    return `<span style="width:10px;height:10px;border-radius:50%;background:${BCN.latest ? '#3DDC97' : '#E0A526'};flex-shrink:0;"></span><span style="flex:1;">${e(tr('Sharing your live location for'))} ${e(BCN.jobs.map(j => j.label).join(', '))}${acc}. ${e(tr('Keep this page open.'))}</span>`;
  }
  function renderBar() {
    let bar = el('beacon-bar');
    if (!BCN.jobs.length) { if (bar) bar.remove(); return; }
    if (!bar) { document.body.insertAdjacentHTML('beforeend', `<div id="beacon-bar" role="status" style="position:fixed;left:12px;right:12px;bottom:12px;z-index:3990;max-width:560px;margin:0 auto;background:#1F4F8F;color:#fff;border-radius:12px;padding:10px 14px;display:flex;gap:10px;align-items:center;font-size:14px;box-shadow:0 4px 18px rgba(0,0,0,.3);"></div>`); bar = el('beacon-bar'); }
    bar.innerHTML = barHTML();
  }
  async function scanJobs() {
    if (!AUTH.user || AUTH.user.role !== 'provider' || !BACKEND_AVAILABLE) return stopBeacon();
    const jobs = [];
    try { const r = await apiFetch('GET', '/store/orders/mine'); (r.delivering || []).filter(d => d.status === 'active' && !d.droppedOffAt).forEach(d => jobs.push({ kind: 'delivery', id: d.contractId, label: tr('delivery') + ' #' + d.orderNumber })); } catch (x) { /* keep what we had */ jobs.push(...BCN.jobs.filter(j => j.kind === 'delivery')); }
    try { const r = await apiFetch('GET', '/rides/mine'); r.rides.filter(x => x.status === 'active' && x.role === 'driver' && !x.endedAt).forEach(x => jobs.push({ kind: 'ride', id: x.id, label: tr('ride') + ' #' + x.number })); } catch (x) { jobs.push(...BCN.jobs.filter(j => j.kind === 'ride')); }
    BCN.jobs = jobs;
    if (jobs.length) startWatch(); else stopWatch();
    renderBar();
  }
  function startWatch() {
    if (BCN.watch != null || !navigator.geolocation) return;
    BCN.denied = false;
    BCN.watch = navigator.geolocation.watchPosition(p => { BCN.denied = false; if (p.timestamp && Date.now() - p.timestamp > 60000) return; /* v148: an old cached position */ if (BCN.latest && p.coords.accuracy > 1000 && BCN.latest.accuracyM <= 200 && Date.now() - BCN.latest.at < 120000) return; /* a rough network fix right after a good GPS one */ const first = !BCN.latest; BCN.latest = { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracyM: p.coords.accuracy, speedMps: p.coords.speed, at: Date.now() }; renderBar(); if (first && BCN.jobs.length) sendBeacon(); /* v171: the rider sees the driver at once */ },
      err => { if (err && err.code === 1) { BCN.denied = true; renderBar(); } }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { BCN.lock = l; }).catch(() => {}); } catch (x) {}
  }
  function stopWatch() {
    if (BCN.watch != null && navigator.geolocation) navigator.geolocation.clearWatch(BCN.watch);
    BCN.watch = null; BCN.latest = null;
    try { if (BCN.lock) BCN.lock.release(); } catch (x) {} BCN.lock = null;
  }
  // Positions that could not be sent (no signal) are kept and sent together when the phone is back online.
  BCN.queue = {};
  async function sendBeacon() {
    const p = BCN.latest;
    if (p && Date.now() - p.at <= 90000) { // never queue an old position as if it were current
      for (const j of BCN.jobs) {
        const q = BCN.queue[j.id] || (BCN.queue[j.id] = []);
        if (!q.length || q[q.length - 1].at !== p.at) q.push({ latitude: p.latitude, longitude: p.longitude, accuracyM: p.accuracyM, speedMps: p.speedMps, at: p.at });
        if (q.length > 100) q.splice(0, q.length - 100);
      }
    }
    for (const j of BCN.jobs) {
      const q = BCN.queue[j.id]; if (!q || !q.length) continue;
      const sending = q.slice();
      const path = j.kind === 'ride' ? `/rides/${encodeURIComponent(j.id)}/location` : `/deliveries/${encodeURIComponent(j.id)}/location`;
      apiFetch('POST', path, { points: sending }).then(() => { BCN.queue[j.id] = (BCN.queue[j.id] || []).slice(sending.length); BCN.offline = false; renderBar(); })
        .catch(x => { if (x && x.data && x.data.code === 'TRACK_CLOSED') { delete BCN.queue[j.id]; scanJobs(); } else if (!x || !x.data) { BCN.offline = true; renderBar(); } });
    }
  }
  window.addEventListener('online', () => { if (BCN.jobs.length) sendBeacon(); });
  function startBeacon() {
    if (BCN.started || !AUTH.user || AUTH.user.role !== 'provider') return;
    BCN.started = true;
    scanJobs(); BCN.scanTimer = setInterval(scanJobs, 30000); BCN.sendTimer = setInterval(sendBeacon, 15000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && BCN.jobs.length) { stopWatch(); startWatch(); } });
  }
  function stopBeacon() { clearInterval(BCN.scanTimer); clearInterval(BCN.sendTimer); BCN.started = false; BCN.jobs = []; stopWatch(); renderBar(); }
  window.ridesBeaconRescan = scanJobs;
  // v164: the position the live tracking already has (under a minute old), so
  // recording a pick-up or drop-off doesn't wait for a second fix.
  window.ridesLatestFix = function () { const p = BCN.latest; return p && Date.now() - p.at <= 60000 ? { latitude: p.latitude, longitude: p.longitude, accuracyM: p.accuracyM } : null; };
  { const f = updateProviderSidebar; updateProviderSidebar = function () { const r = f.apply(this, arguments); startBeacon(); return r; }; }
  { const f = showAuth; showAuth = function () { stopBeacon(); return f.apply(this, arguments); }; }

  // ── delivery cards: track + contacts ─────────────────────────────────
  function appendToCard(html, extra) { const i = html.lastIndexOf('</div>'); return i === -1 ? html + extra : html.slice(0, i) + extra + html.slice(i); }
  function orderTrackRow(o) {
    if (!o || o.status !== 'active') return '';
    const d = o.delivery, c = o.contacts || {};
    const tracking = d && ['pending_provider_confirmation', 'active'].includes(d.status);
    return `<div style="border-top:1px dashed var(--border);margin-top:10px;padding-top:8px;">
      ${d && d.dropoffCode ? `<div style="margin:0 0 8px;padding:10px 12px;border-radius:10px;background:#EEF8F3;">🔐 ${e(tr('Your drop-off code'))}: <strong style="font-size:22px;letter-spacing:5px;">${e(d.dropoffCode)}</strong><div style="font-size:12.5px;color:var(--slate);">${e(tr('Give this to the driver only when you have your goods in your hands.'))}</div></div>` : ''}
      ${tracking ? `<button class="btn-sm btn-sm-primary" onclick="openTrack('order',${jsArg(o.id)})">📍 ${e(tr('Track the delivery live'))}</button>` : ''}
      ${c.driver ? contactRow(c.driver, tr('Driver')) : ''}${c.customer ? contactRow(c.customer, tr('Customer')) : ''}${c.seller ? contactRow(c.seller, tr('Seller')) : ''}</div>`;
  }
  { const f = customerOrderHTML; customerOrderHTML = function (o) { return appendToCard(f.apply(this, arguments), orderTrackRow(o)); }; }
  { const f = sellerOrderHTML; sellerOrderHTML = function (o) { return appendToCard(f.apply(this, arguments), orderTrackRow(o)); }; }
  // The driver's Deliveries page: who to call, and where to go.
  { const f = loadDeliveries; loadDeliveries = async function () {
    const r = await f.apply(this, arguments);
    const box = el('deliveries-body'); if (!box || typeof DELIVERIES === 'undefined' || !DELIVERIES) return r;
    const going = DELIVERIES.filter(d => d.status === 'active');
    if (!going.length) return r;
    box.insertAdjacentHTML('afterbegin', `<div class="panel"><div class="panel-title">${e(tr('On this delivery now'))}</div><div class="ver-note" style="margin-bottom:8px;">${e(tr('Your live location is shared with the customer and the seller while a delivery is open. Keep this page open.'))}</div>${going.map(d => `<div style="padding:10px 0;border-top:1px solid var(--border);"><div style="font-weight:700;color:var(--navy);">${e(d.storeName)} · ${e(tr('order'))} #${e(d.orderNumber)}</div>
      ${d.pickupCode ? `<div style="margin:6px 0;padding:8px 12px;border-radius:10px;background:#EEF8F3;display:inline-block;">${e(tr('Pick-up code (show it to the seller):'))} <strong style="font-size:20px;letter-spacing:4px;">${e(d.pickupCode)}</strong></div>` : ''}
      <div style="font-size:14px;line-height:1.7;">🧭 <a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${d.pickup.location ? d.pickup.location.latitude + ',' + d.pickup.location.longitude : ''}">${e(tr('Navigate to the store'))}</a> · <a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${d.dropoff.location ? d.dropoff.location.latitude + ',' + d.dropoff.location.longitude : ''}">${e(tr('Navigate to the customer'))}</a></div>
      ${contactRow(d.contacts && d.contacts.customer, tr('Customer'))}${contactRow(d.contacts && d.contacts.seller, tr('Seller'))}</div>`).join('')}</div>`);
    return r;
  }; }


  // ── delivery codes in the hand-over window ───────────────────────────
  function codeNeeds() {
    const c = RAW_CONTRACTS && HANDOVER && RAW_CONTRACTS[HANDOVER.contractId]; if (!c || !c.delivery || !AUTH.user) return null;
    const me = AUTH.user.id, seller = c.delivery.sellerId === me && c.providerId !== me && c.customerId !== me, driver = c.providerId === me;
    if (HANDOVER.stage === 'pickup' && seller) return { kind: 'pickup', label: 'Pick-up code (ask the driver to show you theirs)' };
    if (HANDOVER.stage === 'dropoff' && driver) return { kind: 'dropoff', label: 'Drop-off code (the customer shows you theirs)', skip: true };
    return null;
  }
  function decorateHandover() {
    const old = el('ho-code-box'); if (old) old.remove();
    const need = codeNeeds(), note = el('ho-note'); if (!need || !note) return;
    const anchor = note.closest('.form-group'); if (!anchor) return;
    anchor.insertAdjacentHTML('beforebegin', `<div id="ho-code-box" class="form-group" style="background:#EEF8F3;border-radius:10px;padding:10px 12px;"><label class="form-label" for="ho-code">🔐 ${e(tr(need.label))}</label><input class="form-input" id="ho-code" inputmode="numeric" maxlength="4" placeholder="4 digits" style="max-width:160px;"/>${need.skip ? `<label style="display:flex;gap:8px;align-items:center;margin-top:8px;font-size:13.5px;"><input type="checkbox" id="ho-nocode"/> ${e(tr('The customer cannot give me the code. I will explain in the note below.'))}</label>` : ''}</div>`);
  }
  { const f = openHandover; openHandover = async function () { const r = await f.apply(this, arguments); decorateHandover(); return r; }; }
  { const f = setHandoverStage; setHandoverStage = function () { const r = f.apply(this, arguments); decorateHandover(); return r; }; }
  { const f = handoverEntryHTML; handoverEntryHTML = function (en) { const h = f.apply(this, arguments); const badge = en.codeVerified ? `<div style="font-size:13px;color:#1E7A55;margin-top:6px;">🔐 ${e(tr('Code checked'))}</div>` : en.codeSkipped ? `<div style="font-size:13px;color:#B4472E;margin-top:6px;">⚠️ ${e(tr('Delivered without the customer\'s code'))}</div>` : ''; return badge ? appendToCard(h, badge) : h; }; }

  // ── ADMIN ────────────────────────────────────────────────────────────
  // v146: one Rides switch per country Trothen is live in.
  function countrySwitchesHTML(o) {
    const list = o.countryList || [];
    if (!list.length) return `<div class="ver-note">${e(tr('No country is live yet. Make one live in Admin → Categories & Countries.'))}</div>`;
    // The countries that matter (Rides on, or drivers there) get a row; with
    // many live countries the rest are in a list to switch on.
    const shown = list.length <= 12 ? list : list.filter(c => c.on || c.approved || c.pending || (R.rcAdded || []).includes(c.name));
    const rest = list.filter(c => !shown.includes(c) && c.live);
    const row = (c) => `<tr style="border-top:1px solid var(--border);">
      <td style="padding:8px 6px;font-weight:600;color:var(--navy);">${e(c.name)}${c.live ? '' : ` <span style="font-size:12px;color:#B45309;font-weight:400;">${e(tr('(not live on Trothen)'))}</span>`}</td>
      <td style="padding:8px 6px;font-size:13px;color:var(--slate);">${c.approved} ${e(tr('approved'))}${c.pending ? ` · ${c.pending} ${e(tr('waiting'))}` : ''}${c.online ? ` · <span style="color:#15803d;">${c.online} ${e(tr('online'))}</span>` : ''}</td>
      <td style="padding:8px 6px;font-size:13px;color:${c.fares ? 'var(--slate)' : '#B45309'};">${e(tr(c.fares ? 'Trothen fares set' : 'No fares set: drivers price themselves'))}</td>
      <td style="padding:8px 6px;text-align:right;white-space:nowrap;">${o.canEditSettings
        ? `<label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;"><span style="font-size:13px;font-weight:600;color:${c.on ? '#15803d' : 'var(--slate)'};" data-rc-word="${e(c.name)}">${e(tr(c.on ? 'On' : 'Off'))}</span><input type="checkbox" class="rc-switch" data-country="${e(c.name)}" ${c.on ? 'checked' : ''} ${!c.live && !c.on ? 'disabled' : ''} onchange="ridesCountrySwitch(this)" style="width:20px;height:20px;cursor:pointer;" aria-label="${e(tr('Rides in'))} ${e(c.name)}"/></label>`
        : `<strong style="color:${c.on ? '#15803d' : 'var(--slate)'};">${e(tr(c.on ? 'On' : 'Off'))}</strong>`}</td></tr>`;
    return `<div style="font-weight:700;color:var(--navy);margin:4px 0 2px;">${e(tr('Rides by country'))}</div>
      <div style="font-size:13px;color:var(--slate);margin-bottom:6px;">${e(tr('Turn rides on or off for each live country. Changes take effect immediately; rides already under way finish normally. Check local transport rules and set fares before turning a country on.'))}</div>
      <div style="overflow-x:auto;"><table id="rides-countries" style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:${rest.length ? 6 : 12}px;"><tbody>${shown.map(row).join('')}</tbody></table></div>
      ${rest.length && o.canEditSettings ? `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:14px;font-size:13.5px;"><span style="color:var(--slate);">${e(tr('Switch Rides on in another live country'))} (${rest.length}):</span><select class="form-input form-select" id="rc-add" style="max-width:240px;"><option value="">${e(tr('Choose a country'))}</option>${rest.map(c => `<option>${e(c.name)}</option>`).join('')}</select><button type="button" class="btn-sm btn-sm-primary" onclick="ridesCountryAdd()">${e(tr('Switch on'))}</button></div>` : ''}`;
  }
  window.ridesCountrySwitch = async function (box) {
    const country = box.dataset.country, on = box.checked;
    const c = ((R.over && R.over.countryList) || []).find(x => x.name === country) || {};
    if (!on && c.online && !confirm(`${country}: ${c.online} ${tr('driver(s) are online. Turn Rides off? New ride requests stop; rides under way finish.')}`)) { box.checked = true; return; }
    box.disabled = true;
    try {
      const rr = await apiFetch('PUT', '/admin/rides/countries', { country, on }); if (rr && rr.warnings && rr.warnings.length) setTimeout(() => showToast('⚠️ ' + rr.warnings.join(' ')), 1500); // v148
      c.on = on;
      const w = document.querySelector(`[data-rc-word="${CSS.escape(country)}"]`); if (w) { w.textContent = tr(on ? 'On' : 'Off'); w.style.color = on ? '#15803d' : 'var(--slate)'; }
      showToast(`${tr('Rides')} ${tr(on ? 'on' : 'off')}: ${country}`);
    } catch (x) { box.checked = !on; showToast(x.message || tr('Could not save')); }
    box.disabled = false;
  };
  window.ridesCountryAdd = async function () {
    const v = (el('rc-add') || {}).value; if (!v) return showToast(tr('Choose a country'));
    try { const rr = await apiFetch('PUT', '/admin/rides/countries', { country: v, on: true }); if (rr && rr.warnings && rr.warnings.length) setTimeout(() => showToast('⚠️ ' + rr.warnings.join(' ')), 1500); R.rcAdded = [...(R.rcAdded || []), v]; showToast(`${tr('Rides')} ${tr('on')}: ${v}`); loadAdminRides(); }
    catch (x) { showToast(x.message || tr('Could not save')); }
  };
  async function loadAdminRides() {
    if (!body()) return;
    let o; try { o = await apiFetch('GET', '/admin/rides/overview'); } catch (x) { body().innerHTML = `<div class="panel">${e(x.message || 'Could not load')}</div>`; return; }
    R.over = o; const s = o.settings, c = o.counts;
    body().innerHTML = `
      <div class="panel"><div class="panel-title">${e(tr('Where rides are on'))}</div>
        <div style="display:flex;gap:18px;flex-wrap:wrap;margin-bottom:10px;font-size:14px;"><span>⏳ ${c.pending} ${e(tr('waiting for review'))}</span><span>✅ ${c.approved} ${e(tr('approved drivers'))}</span><span>🛵 ${c.openRides} ${e(tr('rides open now'))}</span><span style="color:${c.openAlerts ? '#C0392B' : 'inherit'};">🚨 ${c.openAlerts} ${e(tr('open safety alerts'))}</span></div>
        ${countrySwitchesHTML(o)}
        ${o.canEditSettings ? `
        <div class="dates-row"><div class="form-group"><label class="form-label" for="rs-max">${e(tr('Longest ride (km)'))}</label><input class="form-input" id="rs-max" type="number" value="${e(s.maxKm)}"/></div>
        <div class="form-group"><label class="form-label" for="rs-search">${e(tr('Show drivers within (km)'))}</label><input class="form-input" id="rs-search" type="number" value="${e(s.searchKm)}"/></div>
        <div class="form-group"><label class="form-label" for="rs-ans">${e(tr('Minutes for a driver to answer'))}</label><input class="form-input" id="rs-ans" type="number" value="${e(s.answerMinutes)}"/></div><div class="form-group"><label class="form-label" for="rs-pay">${e(tr('Minutes for the rider to pay'))}</label><input class="form-input" id="rs-pay" type="number" min="2" max="30" value="${e(s.payMinutes || 5)}"/></div>
        <div class="form-group"><label class="form-label" for="rs-fee">${e(tr('Trothen fee on top of the fare (%)'))}</label><input class="form-input" id="rs-fee" type="number" value="${e(s.feePercent)}"/></div></div>
        <div class="dates-row"><div class="form-group"><label class="form-label" for="rs-comm">${e(tr('Driver commission on ride earnings (%)'))}</label><input class="form-input" id="rs-comm" type="number" min="0" max="30" value="${e(s.commissionPercent)}"/></div>
        <div class="form-group"><label class="form-label" for="rs-ins">${e(tr('Insurance or road permit'))}</label><select class="form-input form-select" id="rs-ins"><option value="1" ${s.requireInsurance ? 'selected' : ''}>${e(tr('Required to be approved'))}</option><option value="0" ${!s.requireInsurance ? 'selected' : ''}>${e(tr('Optional'))}</option></select></div></div>
        <div class="form-group"><label class="form-label" for="rs-docs">${e(tr('Papers a driver must upload, by country and vehicle. One rule per line: country | vehicle | papers. Use * for any.'))}</label><textarea class="form-input" id="rs-docs" rows="4" style="font-family:monospace;" placeholder="Liberia | motorbike | licence, registration, vehicle, insurance, police, helmet">${e((o.docRules || []).map(r => [r.country, r.vehicle, r.docs.join(', ')].join(' | ')).join('\n'))}</textarea>
        <div class="ver-note" style="margin-top:4px;">${e(tr('Papers you can name:'))} ${Object.keys(o.docKinds || {}).map(k => '<code>' + e(k) + '</code> = ' + e(tr(o.docKinds[k]))).join('; ')}. ${e(tr('Every rule must include licence, registration and vehicle. With no rule the standard list applies:'))} ${(o.standardDocs || []).map(k => e(k)).join(', ')}. ${e(tr('The most specific rule wins. Drivers already approved are not removed when you add a paper: you will see a warning on their line and can ask them for it or suspend them. Ask a Liberian lawyer or the Ministry of Transport which papers are legally required before you set these.'))}</div></div>
        <div class="dates-row"><div class="form-group"><label class="form-label" for="rs-pass">${e(tr('Driver Pass'))}</label><select class="form-input form-select" id="rs-pass"><option value="1" ${s.passEnabled ? 'selected' : ''}>${e(tr('On: drivers can buy passes'))}</option><option value="0" ${!s.passEnabled ? 'selected' : ''}>${e(tr('Off'))}</option></select></div>
        <div class="form-group"><label class="form-label" for="rs-cash">${e(tr('Cash rides'))}</label><select class="form-input form-select" id="rs-cash"><option value="0" ${!s.cashEnabled ? 'selected' : ''}>${e(tr('Off (app payment only)'))}</option><option value="1" ${s.cashEnabled ? 'selected' : ''}>${e(tr('On: commission from the driver\'s tokens, none with a Driver Pass'))}</option></select></div></div>
        <div class="form-group"><label class="form-label" for="rs-free">${e(tr('Free first pass for new drivers (days, 0 = off)'))}</label><input class="form-input" id="rs-free" type="number" min="0" max="30" value="${e(s.passFreeDays != null ? s.passFreeDays : 7)}"/></div>
        <div class="form-group"><label class="form-label" for="rs-plans">${e(tr('Pass prices, one per line: short-name, label, days, price in US$'))}</label><textarea class="form-input" id="rs-plans" rows="4" style="font-family:monospace;">${e((s.passPlans || []).map(p => [p.id, p.label, p.days, Number(p.priceUsd).toFixed(2)].join(', ')).join('\n'))}</textarea>
        <div class="ver-note" style="margin-top:4px;">${e(tr('These are placeholder prices. Set real ones for your market. Before allowing cash rides, have your lawyer add them to the Ride Rules.'))}</div></div>
        <div class="dates-row"><div class="form-group"><label class="form-label" for="rs-auto">${e(tr('Release the fare automatically after the driver ends the trip (hours, 0 = never)'))}</label><input class="form-input" id="rs-auto" type="number" min="0" max="168" value="${e(s.autoReleaseHours)}"/></div>
        <div class="form-group"><label class="form-label" for="rs-nostart">${e(tr('Cancel and refund a ride that never started after (hours)'))}</label><input class="form-input" id="rs-nostart" type="number" min="1" max="48" value="${e(s.noStartHours)}"/></div></div>
        <div class="dates-row"><div class="form-group"><label class="form-label" for="rs-stuck">${e(tr('Flag a started trip nobody ended after (hours)'))}</label><input class="form-input" id="rs-stuck" type="number" min="1" max="48" value="${e(s.stuckHours)}"/></div>
        <div class="form-group"><label class="form-label" for="rs-wait">${e(tr('Driver waits for a rider (minutes)'))}</label><input class="form-input" id="rs-wait" type="number" min="3" max="30" value="${e(s.waitMinutes)}"/></div>
        <div class="form-group"><label class="form-label" for="rs-keep">${e(tr('Keep GPS routes of finished rides (days)'))}</label><input class="form-input" id="rs-keep" type="number" min="1" max="365" value="${e(s.trackKeepDays)}"/></div></div>
        <div class="form-group"><label style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;row-gap:6px;"><input type="checkbox" id="rs-night" ${s.motorbikeNight && s.motorbikeNight.enabled ? 'checked' : ''}/> ${e(tr('No motorbike rides between'))} <input class="form-input" id="rs-n1" type="number" min="0" max="23" value="${e(s.motorbikeNight ? s.motorbikeNight.startHour : 20)}" style="width:70px;"/> ${e(tr('and'))} <input class="form-input" id="rs-n2" type="number" min="0" max="23" value="${e(s.motorbikeNight ? s.motorbikeNight.endHour : 6)}" style="width:70px;"/> ${e(tr('o\'clock (each person\'s local time)'))}</label></div>
        <div class="form-group"><label class="form-label" for="rs-rr">${e(tr('Ride Rules shown to riders'))} <small>(v${e(s.rulesVersion)})</small></label><textarea class="form-input" id="rs-rr" rows="8">${e(s.rulesRider)}</textarea></div>
        <div class="form-group"><label class="form-label" for="rs-rd">${e(tr('Ride Rules shown to drivers'))}</label><textarea class="form-input" id="rs-rd" rows="8">${e(s.rulesDriver)}</textarea></div>
        <div class="ver-note" style="margin-bottom:10px;border-left:3px solid #8C6423;">${e(tr('These rules are a starting draft. Have a lawyer review them before real riders use them. Saving changed wording makes everyone accept again.'))}</div>
        <button class="btn-sm btn-sm-primary" onclick="ridesAdminSave()">${e(tr('Save'))}</button>
        <div class="ver-note" style="margin-top:10px;">${e(tr('Turn a country on only after you have checked its transport rules. Even when it is on, no ride can happen until you approve a driver there.'))}</div>`
        : `<div class="ver-note">${e(tr('Only a super admin can change these settings.'))}</div>`}</div>
      <div class="panel"><div class="panel-title">${e(tr('Safety alerts'))}</div>${o.alerts.length ? o.alerts.map(a => `<div style="padding:10px 0;border-top:1px solid var(--border);font-size:14px;${a.status === 'open' ? 'background:#FDF0EE;' : ''}"><strong>${a.status === 'open' ? (a.kind === 'report' ? '📝 ' : '🚨 ') : ''}#${e(a.bookingNumber)}</strong>${a.kind === 'report' ? ` <em>${e(tr('problem report'))}</em>` : ''} · ${e(a.raisedByRole)} ${e(a.raisedByName)} · ${e(new Date(a.createdAt).toLocaleString())}${a.location ? ` · <a href="https://www.google.com/maps/search/?api=1&query=${a.location.latitude},${a.location.longitude}" target="_blank" rel="noopener">${e(tr('Open location'))}</a>` : ''}${a.note ? `<div>${e(a.note)}</div>` : ''}${a.status === 'open' ? `<button class="btn-sm btn-sm-outline" style="margin-top:6px;" onclick="ridesAdminResolve(${jsArg(a.id)})">${e(tr('Mark handled'))}</button>` : ` <span style="color:var(--slate);">${e(tr('handled'))}</span>`}</div>`).join('') : `<div style="color:var(--slate);">${e(tr('None'))}</div>`}</div>
      ${o.passes ? `<div class="panel"><div class="panel-title">${e(tr('Driver Passes'))}</div><div style="display:flex;gap:18px;flex-wrap:wrap;font-size:14px;"><span>🎟️ ${o.passes.activeDrivers} ${e(tr('drivers with an active pass'))}</span><span>🛒 ${o.passes.soldLast30Days} ${e(tr('sold in the last 30 days'))}</span><span>💵 ${money(o.passes.revenueLast30Days)} ${e(tr('in the last 30 days'))}</span></div>
        ${(o.passes.recent || []).length ? `<div style="margin-top:8px;font-size:13px;color:var(--slate);">${o.passes.recent.map(x => `${e(new Date(x.createdAt).toLocaleDateString())} · ${e(x.label)} · ${money(x.priceUsd)} · ${e(x.paymentStatus)}`).join('<br>')}</div>` : ''}
        <div class="ver-note" style="margin-top:8px;">${e(tr('"simulated" means payments are not live yet, so no real money moved.'))}</div></div>` : ''}
      <div class="panel"><div class="panel-title">${e(tr('Recent rides'))}</div>${(o.recent || []).length ? `<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:13px;"><thead><tr style="text-align:left;color:var(--slate);"><th style="padding:6px;">#</th><th>${e(tr('When'))}</th><th>${e(tr('Rider'))}</th><th>${e(tr('Driver'))}</th><th>${e(tr('Trip'))}</th><th>${e(tr('Fare'))}</th><th>${e(tr('Status'))}</th></tr></thead><tbody>${o.recent.map(x => `<tr style="border-top:1px solid var(--border);${x.sos ? 'background:#FDF0EE;' : ''}"><td style="padding:6px;">${e(x.number)}</td><td>${e(new Date(x.createdAt).toLocaleString())}</td><td>${e(x.rider)}</td><td>${e(x.driver)}</td><td>${e(x.from || '')} → ${e(x.to || '')} · ${e(x.km || '')} km</td><td>${money(x.fare)}</td><td>${statusBadge(x.status)}${x.sos ? ' 🚨' : ''}${x.note ? `<div style="color:var(--slate);">${e(x.note)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="ver-note">${e(tr('No rides yet.'))}</div>`}</div>
      <div class="panel"><div class="panel-title">${e(tr('Driver applications'))}</div>${o.applications.length ? o.applications.map(a => `<div style="padding:12px 0;border-top:1px solid var(--border);font-size:14px;">
        <div style="font-weight:700;color:var(--navy);">${e(a.name)} <span style="font-weight:400;color:var(--slate);">· ${e(a.city || '')} ${e(a.country || '')} · ${statusBadge(a.status)}</span></div>
        <div>${e(a.vehicle)} ${e(a.make || '')} · ${e(tr('plate'))} <strong>${e(a.plate)}</strong> · ${e(tr('licence'))} ${e(a.licenceNumber)} (${e(tr('expires'))} ${e(a.licenceExpiry)})${a.insuranceExpiry ? ' · ' + e(tr('insurance until')) + ' ' + e(a.insuranceExpiry) : ''}${a.roadworthyExpiry ? ' · ' + e(tr('roadworthy until')) + ' ' + e(a.roadworthyExpiry) : ''}${a.vehicle === 'motorbike' ? ' · ' + e(a.helmet ? tr('helmet confirmed') : tr('NO helmet')) : ''}</div>
        <div style="margin:6px 0;">${Object.keys(o.docKinds || a.docs).map(k => a.docs[k] ? `<button class="btn-sm btn-sm-outline" onclick="ridesAdminDoc(${jsArg(a.userId)},'${k}')">📄 ${e(tr((o.docKinds || {})[k] || k))}${(a.required || []).includes(k) ? '' : ' (' + e(tr('extra')) + ')'}</button> ` : '').join('')}${(a.missing || []).length ? `<div style="margin-top:6px;color:#B4472E;font-weight:600;">⚠️ ${e(tr('Missing required:'))} ${a.missing.map(k => e(tr((o.docKinds || {})[k] || k))).join(', ')}</div>` : ''}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">${a.status === 'pending' ? `<button class="btn-sm btn-sm-primary" onclick="ridesAdminDecide(${jsArg(a.userId)},'approve')">${e(tr('Approve'))}</button><button class="btn-sm btn-sm-outline" onclick="ridesAdminDecide(${jsArg(a.userId)},'reject')">${e(tr('Reject'))}</button>` : ''}${a.status === 'approved' ? `<button class="btn-sm btn-sm-outline" onclick="ridesAdminDecide(${jsArg(a.userId)},'suspend')">${e(tr('Suspend'))}</button>` : ''}</div></div>`).join('') : `<div style="color:var(--slate);">${e(tr('No applications yet.'))}</div>`}</div>`;
    drawAdminFares(); // v142
    body().insertAdjacentHTML('beforeend', '<div class="panel" id="rides-places"></div>'); drawPlaces(); // v147
  }
  // ── v147: Admin → Rides → Places ──────────────────────────────────────
  // The list of places riders can search by name, per country. The
  // starter list has names only: pin each one once ("Pin it"). Riders'
  // own named places show as suggestions once 3 or more use the same name.
  R.plc = { country: 'Liberia', filter: '' };
  async function drawPlaces() {
    const box = el('rides-places'); if (!box) return;
    let d; try { d = await apiFetch('GET', `/admin/rides/places?country=${encodeURIComponent(R.plc.country)}`); } catch (x) { box.remove(); return; }
    R.plcData = d;
    const countries = ((R.over && R.over.countryList) || []).filter(c => c.on || c.name === R.plc.country).map(c => c.name);
    const f = places => places.filter(p => !R.plc.filter || (p.name + ' ' + p.area).toLowerCase().includes(R.plc.filter.toLowerCase()));
    const needs = f(d.places.filter(p => p.status === 'needs_pin')), live = f(d.places.filter(p => p.status === 'live'));
    const row = (p) => `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:7px 0;border-top:1px solid var(--border);font-size:14px;">
      <div style="flex:1;min-width:200px;"><strong style="color:var(--navy);">${e(p.name)}</strong> <span style="color:var(--slate);">${e(p.area || '')}${p.kind && p.kind !== 'other' ? ' · ' + e(p.kind.replace('_', ' ')) : ''}${p.status === 'live' ? ` · ${p.uses} ${e(tr('rides'))}` : ''}${p.learned ? ` · <span style="color:#1F6B49;font-weight:600;">${e(trf('learned from {n} pins', { n: p.learnedFrom || '' }))}</span>` : ''}</span>${p.riderPinHint ? `<div style="font-size:12.5px;color:#15803d;">${e(tr('Riders pinned it'))} ${p.riderPinHint.of}×: ${e(tr('"Pin it" starts there'))}</div>` : ''}</div>
      <button class="btn-sm ${p.status === 'live' ? 'btn-sm-outline' : 'btn-sm-primary'}" onclick="ridesPlacePin(${jsArg(p.id)})">${e(tr(p.status === 'live' ? 'Move pin' : 'Pin it'))}</button>
      ${p.status === 'live' ? `<a class="btn-sm btn-sm-ghost" href="https://www.google.com/maps/search/?api=1&query=${p.latitude},${p.longitude}" target="_blank" rel="noopener">${e(tr('Check'))}</a>` : ''}
      <button class="btn-sm btn-sm-ghost" onclick="ridesPlaceRemove(${jsArg(p.id)})">${e(tr('Remove'))}</button></div>`;
    box.innerHTML = `<div class="panel-title">📌 ${e(tr('Places riders can search'))}</div>
      <div style="font-size:13px;color:var(--slate);margin-bottom:8px;">${e(tr('Riders can choose a pickup by a known name, such as "ELWA Junction" or "Red Light". Only pinned places are offered. Use the satellite view to check each pin.'))}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px;">
        ${countries.length > 1 ? `<select class="form-input form-select" style="max-width:200px;" onchange="ridesPlaceCountry(this.value)">${countries.map(c => `<option ${c === R.plc.country ? 'selected' : ''}>${e(c)}</option>`).join('')}</select>` : ''}
        <input class="form-input" type="search" placeholder="${e(tr('Find in the list'))}" value="${e(R.plc.filter)}" oninput="ridesPlaceFilter(this.value)" style="max-width:220px;"/>
        <span style="font-size:13.5px;">✅ ${d.counts.live} ${e(tr('pinned'))} · ⏳ ${d.counts.needsPin} ${e(tr('need a pin'))}</span></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;"><input class="form-input" id="plc-name" maxlength="80" placeholder="${e(tr('New place, e.g. Total station, Old Road'))}" style="flex:1;min-width:180px;"/><input class="form-input" id="plc-area" maxlength="60" placeholder="${e(tr('Area, e.g. Sinkor'))}" style="max-width:160px;"/><select class="form-input form-select" id="plc-kind" style="max-width:150px;">${d.kinds.map(k => `<option value="${k}">${e(k.replace('_', ' '))}</option>`).join('')}</select><button class="btn-sm btn-sm-primary" onclick="ridesPlaceNew()">${e(tr('Add and pin it'))}</button></div>
      ${d.suggestions.length ? `<div style="font-weight:700;color:var(--navy);margin-top:8px;">${e(tr('Suggested by riders'))}</div>${d.suggestions.map(x => `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:7px 0;border-top:1px solid var(--border);font-size:14px;"><div style="flex:1;"><strong>${e(x.name)}</strong> <span style="color:var(--slate);">· ${x.riders} ${e(tr('riders'))}</span></div><button class="btn-sm btn-sm-primary" onclick="ridesPlaceAccept(${jsArg(x.id)})">${e(tr('Check and add'))}</button><button class="btn-sm btn-sm-ghost" onclick="ridesPlaceDismiss(${jsArg(x.id)})">${e(tr('Not a place'))}</button></div>`).join('')}` : ''}
      ${needs.length ? `<div style="font-weight:700;color:var(--navy);margin-top:10px;">${e(tr('Need a pin'))} (${needs.length})</div>${needs.map(row).join('')}` : ''}
      ${live.length ? `<div style="font-weight:700;color:var(--navy);margin-top:10px;">${e(tr('Pinned'))} (${live.length})</div>${live.map(row).join('')}` : ''}`;
  }
  window.ridesPlaceCountry = (c) => { R.plc.country = c; drawPlaces(); };
  window.ridesPlaceFilter = (v) => { R.plc.filter = v; clearTimeout(R.plcT); R.plcT = setTimeout(drawPlaces, 250); };
  // pin with the shared map picker; when it hands back a spot, save it
  function pickThen(start, done) {
    R.plcDone = done;
    JOB_PIN.plcpin = start ? { latitude: start.latitude, longitude: start.longitude, accuracyM: null, source: 'map' } : null;
    if (!el('plcpin-pin-status')) document.body.insertAdjacentHTML('beforeend', '<div id="plcpin-pin-status" style="display:none;"></div>');
    openMapPicker('plcpin');
  }
  if (typeof renderJobPin === 'function') {
    const base = renderJobPin;
    renderJobPin = function (prefix) {
      if (prefix === 'plcpin' && JOB_PIN.plcpin && R.plcDone) { const fn = R.plcDone; R.plcDone = null; fn(JOB_PIN.plcpin); return; }
      return base.apply(this, arguments);
    };
  }
  window.ridesPlacePin = function (id) {
    const p = (R.plcData.places || []).find(x => x.id === id); if (!p) return;
    pickThen(p.latitude != null ? p : p.riderPinHint || (R.plcData.places.find(x => x.latitude != null) || null), async (pin) => {
      try { await apiFetch('PATCH', `/admin/rides/places/${encodeURIComponent(id)}`, { latitude: pin.latitude, longitude: pin.longitude }); showToast(`${p.name}: ${tr('pinned')}`); drawPlaces(); }
      catch (x) { showToast(x.message || tr('Could not save')); }
    });
  };
  window.ridesPlaceNew = function () {
    const name = (el('plc-name').value || '').trim(); if (name.length < 2) return showToast(tr('Type the name of the place first'));
    const area = el('plc-area').value.trim(), kind = el('plc-kind').value;
    pickThen(null, async (pin) => {
      try { await apiFetch('POST', '/admin/rides/places', { country: R.plc.country, name, area, kind, latitude: pin.latitude, longitude: pin.longitude }); showToast(`${name}: ${tr('added')}`); drawPlaces(); }
      catch (x) { showToast(x.message || tr('Could not save')); }
    });
  };
  window.ridesPlaceAccept = function (sid) {
    const sg = (R.plcData.suggestions || []).find(x => x.id === sid); if (!sg) return;
    pickThen(sg.at, async (pin) => {
      try { await apiFetch('POST', '/admin/rides/places', { country: R.plc.country, name: sg.name, latitude: pin.latitude, longitude: pin.longitude, fromSuggestion: sid }); showToast(`${sg.name}: ${tr('added')}`); drawPlaces(); }
      catch (x) { showToast(x.message || tr('Could not save')); }
    });
  };
  window.ridesPlaceDismiss = async (sid) => { try { await apiFetch('POST', `/admin/rides/places/suggestions/${encodeURIComponent(sid)}/dismiss`, {}); drawPlaces(); } catch (x) { showToast(x.message); } };
  window.ridesPlaceRemove = async (id) => { try { await apiFetch('DELETE', `/admin/rides/places/${encodeURIComponent(id)}`); drawPlaces(); } catch (x) { showToast(x.message); } };
  // ── v142: Admin → Rides → Fares ──────────────────────────────────────
  const FARE_VEH = ['motorbike', 'keke', 'car', 'van'];
  const SPEED = { motorbike: 24, keke: 18, car: 20, van: 18 };
  const F = { data: null, country: null };
  function fareRowsHTML(t, edit) {
    const v = (t && t.vehicles) || {};
    return `<div style="overflow-x:auto;"><table style="border-collapse:collapse;font-size:13.5px;min-width:520px;"><thead><tr style="text-align:left;color:var(--slate);"><th style="padding:4px 6px;">${e(tr('Vehicle'))}</th><th>${e(tr('Starting fare'))}</th><th>${e(tr('Per km'))}</th><th>${e(tr('Per minute'))}</th><th>${e(tr('Lowest fare'))}</th></tr></thead><tbody>${FARE_VEH.map(k => `<tr style="border-top:1px solid var(--border);"><td style="padding:4px 6px;">${e(tr(k))}</td>${['base', 'perKm', 'perMin', 'min'].map(f => `<td style="padding:3px;"><input class="form-input rf-in" data-v="${k}" data-f="${f}" type="number" min="0" step="any" value="${v[k] && v[k][f] != null ? e(v[k][f]) : ''}" style="width:90px;padding:6px;" ${edit ? '' : 'disabled'} oninput="ridesFarePreview()"/></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function readFareForm() {
    const vehicles = {};
    document.querySelectorAll('.rf-in').forEach(i => { if (i.value === '') return; (vehicles[i.dataset.v] = vehicles[i.dataset.v] || {})[i.dataset.f] = Number(i.value); });
    for (const k of Object.keys(vehicles)) if (vehicles[k].base == null && vehicles[k].min == null) delete vehicles[k];
    const g = (id) => (el(id) && el(id).value !== '' ? Number(el(id).value) : null);
    return { currency: (el('rf-cur').value || '').trim().toUpperCase(), vehicles, fuel: { refPrice: g('rf-fref'), currentPrice: g('rf-fcur'), threshold: g('rf-fth'), share: g('rf-fsh') }, night: { pct: g('rf-npct') || 0, startHour: g('rf-ns') == null ? 22 : g('rf-ns'), endHour: g('rf-ne') == null ? 5 : g('rf-ne') }, band: g('rf-band'), offerFloor: g('rf-floor'), roundTo: g('rf-round'), tzOffset: g('rf-tz') || 0 };
  }
  window.ridesFarePreview = function () {
    const box = el('rf-preview'); if (!box) return;
    const t = readFareForm(); const f = t.fuel; let fuel = 1;
    if (f.refPrice > 0 && f.currentPrice > 0) { const ch = f.currentPrice / f.refPrice - 1; if (Math.abs(ch) * 100 >= (f.threshold == null ? 10 : f.threshold)) fuel = 1 + ((f.share == null ? 40 : f.share) / 100) * ch; }
    const step = t.roundTo == null ? 5 : t.roundTo; const rd = (x) => (step > 0 ? Math.round(x / step) * step : Math.round(x * 100) / 100);
    const rows = Object.keys(t.vehicles).map(k => { const v = t.vehicles[k]; return `<tr style="border-top:1px solid var(--border);"><td style="padding:4px 6px;">${e(tr(k))}</td>${[2, 5, 10].map(d => { const m = d / SPEED[k] * 60; return `<td style="padding:4px 12px 4px 6px;white-space:nowrap;text-align:right;">${e(t.currency === 'LRD' ? 'L$' : t.currency + ' ')}${e(rd(Math.max(v.min || 0, (v.base || 0) + (v.perKm || 0) * d + (v.perMin || 0) * m) * fuel).toLocaleString())}</td>`; }).join('')}</tr>`; }).join('');
    box.innerHTML = rows ? `<div style="font-weight:700;color:var(--navy);margin:8px 0 4px;">${e(tr('Example fares (daytime)'))}${fuel !== 1 ? ` · ${e(tr('fuel'))} ${fuel > 1 ? '+' : ''}${Math.round((fuel - 1) * 1000) / 10}%` : ''}</div><table style="border-collapse:collapse;font-size:13.5px;"><thead><tr style="text-align:left;color:var(--slate);"><th style="padding:4px 6px;"></th><th style="padding:4px 12px 4px 6px;text-align:right;">2 km</th><th style="padding:4px 12px 4px 6px;text-align:right;">5 km</th><th style="padding:4px 12px 4px 6px;text-align:right;">10 km</th></tr></thead><tbody>${rows}</tbody></table><div style="font-size:12px;color:var(--slate);">${e(tr('Minutes estimated at city speeds (motorbike 24 km/h, car 20, keke and van 18). Real trips use the road distance and time.'))}</div>` : '';
  };
  function drawFareForm() {
    const host = el('rf-form'); if (!host || !F.data) return;
    const o = F.data, t = o.tables[F.country] || null, edit = R.over && R.over.canEditSettings;
    const curDefault = F.country && /liberia/i.test(F.country) ? 'LRD' : '';
    const inp = (id, label, val, extra) => `<div class="form-group" style="flex:1 1 150px;"><label class="form-label" for="${id}">${e(tr(label))}</label><input class="form-input" id="${id}" type="number" step="any" value="${val == null ? '' : e(val)}" ${edit ? '' : 'disabled'} oninput="ridesFarePreview()" ${extra || ''}/></div>`;
    host.innerHTML = `${t && t.starter ? `<div role="note" style="padding:10px 12px;border-radius:10px;border:1px solid #E9D6A8;background:#FBF3E4;font-size:13.5px;margin-bottom:10px;"><strong>${e(tr('Starter fares: check them.'))}</strong> ${e(tr('Riders are charged these until you save your own. They are a starting point for Monrovia, not official fares: compare them with what riders pay today, change them if needed, and press Save.'))}</div>` : ''}<div class="dates-row"><div class="form-group" style="flex:0 1 140px;"><label class="form-label" for="rf-cur">${e(tr('Currency'))}</label><input class="form-input" id="rf-cur" value="${e(t ? t.currency : curDefault)}" maxlength="3" ${edit ? '' : 'disabled'} oninput="ridesFarePreview()"/></div></div>
      ${fareRowsHTML(t, edit)}
      <div style="font-weight:700;color:var(--navy);margin:14px 0 4px;">⛽ ${e(tr('Fuel price link'))}</div>
      <div style="font-size:13px;color:var(--slate);margin-bottom:6px;">${e(tr('Enter the pump price the fares above were set at, and today\'s price. Fares only move once the price has changed by more than the threshold, like the Ministry of Transport\'s fares, and then by the share of a fare that is fuel. Drivers are told when fares move.'))}</div>
      <div class="dates-row" style="flex-wrap:wrap;">${inp('rf-fref', 'Price when fares were set (per gallon)', t && t.fuel.refPrice)}${inp('rf-fcur', 'Price today (per gallon)', t && t.fuel.currentPrice)}${inp('rf-fth', 'Only move fares after a change of (%)', t ? t.fuel.threshold : 10)}${inp('rf-fsh', 'Share of a fare that is fuel (%)', t ? t.fuel.share : 40)}</div>
      <div style="font-weight:700;color:var(--navy);margin:10px 0 4px;">${e(tr('Other rules'))}</div>
      <div class="dates-row" style="flex-wrap:wrap;">${inp('rf-band', 'Drivers may be above or below the fare by up to (%)', t ? t.band : 20)}${inp('rf-floor', 'Lowest offer a rider can make (% of the fare)', t ? t.offerFloor : 70)}${inp('rf-round', 'Round fares to the nearest', t ? t.roundTo : 5)}</div>
      <div class="dates-row" style="flex-wrap:wrap;">${inp('rf-npct', 'Night extra (%), 0 for none', t ? t.night.pct : 0)}${inp('rf-ns', 'Night starts (hour, 0-23)', t ? t.night.startHour : 22)}${inp('rf-ne', 'Night ends (hour, 0-23)', t ? t.night.endHour : 5)}${inp('rf-tz', 'Hours from UTC (Liberia 0)', t ? t.tzOffset : 0)}</div>
      <div id="rf-preview"></div>
      ${edit ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;"><button class="btn-sm btn-sm-primary" onclick="ridesFareSave()">${e(tr('Save fares for'))} ${e(F.country)}</button>${t ? `<button class="btn-sm btn-sm-ghost" style="color:#A5352B;" onclick="ridesFareRemove()">${e(tr('Stop Trothen fares here (drivers set their own)'))}</button>` : ''}</div>` : `<div class="ver-note">${e(tr('Only a super admin can change fares.'))}</div>`}`;
    ridesFarePreview();
  }
  window.ridesFareCountry = function (c) { F.country = c; drawFareForm(); };
  window.ridesFareSave = async function () {
    if (!(await confirmDialog(tr('Save these fares? Riders in') + ' ' + F.country + ' ' + tr('see them straight away.'), { confirmLabel: tr('Save fares') }))) return;
    try { const r = await apiFetch('PUT', '/admin/rides/fares', { country: F.country, table: readFareForm() }); F.data.tables = r.tables; showToast(tr('Fares saved')); drawAdminFares(true); } catch (x) { showToast(x.message || 'Could not save'); }
  };
  window.ridesFareRemove = async function () {
    if (!(await confirmDialog(tr('Stop Trothen fares in') + ' ' + F.country + '? ' + tr('Each driver\'s own starting fare and price per km apply again.'), { confirmLabel: tr('Stop'), danger: true }))) return;
    try { const r = await apiFetch('PUT', '/admin/rides/fares', { country: F.country, remove: true }); F.data.tables = r.tables; drawAdminFares(true); } catch (x) { showToast(x.message || 'Could not save'); }
  };
  async function drawAdminFares(reload) {
    if (!body()) return;
    try { F.data = await apiFetch('GET', '/admin/rides/fares'); } catch (x) { return; }
    const o = F.data; const countries = [...new Set([...(o.enabledCountries || []), ...Object.keys(o.tables)])];
    if (!F.country || !countries.includes(F.country)) F.country = countries[0] || null;
    let box = el('admin-ride-fares');
    if (!box) { box = document.createElement('div'); box.className = 'panel'; box.id = 'admin-ride-fares'; const first = body().querySelector('.panel'); if (first && first.nextSibling) body().insertBefore(box, first.nextSibling); else body().appendChild(box); }
    box.innerHTML = `<div class="panel-title">💰 ${e(tr('Fares'))}</div>
      <div style="font-size:13.5px;color:var(--slate);margin-bottom:8px;">${e(tr('Trothen proposes every fare from the road distance and the time, per vehicle, in the country\'s own money. No surge pricing. A country without fares here uses each driver\'s own rates.'))} ${o.routing ? `<strong style="color:#1E7A55;">${e(tr('Road distances: on'))}</strong>` : `<span>${e(tr('Road distances: estimated (straight line × 1.3). Set ROUTING_URL on the server for real road distances.'))}</span>`}</div>
      ${countries.length ? `<div class="form-group"><label class="form-label" for="rf-country">${e(tr('Country'))}</label><select class="form-input form-select" id="rf-country" onchange="ridesFareCountry(this.value)" style="max-width:260px;">${countries.map(c => `<option ${c === F.country ? 'selected' : ''}>${e(c)}</option>`).join('')}</select></div><div id="rf-form"></div>` : `<div class="ver-note">${e(tr('Switch rides on in a country first.'))}</div>`}
      ${(o.stats || []).length ? `<div style="font-weight:700;color:var(--navy);margin:14px 0 4px;">${e(tr('What riders actually paid (last 30 days)'))}</div><table style="border-collapse:collapse;font-size:13.5px;"><thead><tr style="text-align:left;color:var(--slate);"><th style="padding:4px 6px;">${e(tr('Country'))}</th><th>${e(tr('Vehicle'))}</th><th>${e(tr('Rides'))}</th><th>${e(tr('Average trip'))}</th><th>${e(tr('Per km'))}</th></tr></thead><tbody>${o.stats.map(s => `<tr style="border-top:1px solid var(--border);"><td style="padding:4px 6px;">${e(s.country)}</td><td>${e(tr(s.vehicle))}</td><td>${e(s.rides)}</td><td>${e(s.avgKm)} km</td><td>${s.localPerKm != null ? `${e(s.currency)} ${e(s.localPerKm)} · ` : ''}${money(s.usdPerKm)}</td></tr>`).join('')}</tbody></table>` : ''}`;
    drawFareForm();
  }
  window.ridesAdminSave = async function () {
    try {
      await apiFetch('PUT', '/admin/rides/settings', { maxKm: Number(el('rs-max').value), searchKm: Number(el('rs-search').value), answerMinutes: Number(el('rs-ans').value), payMinutes: el('rs-pay') ? Number(el('rs-pay').value) : undefined, feePercent: Number(el('rs-fee').value), commissionPercent: Number(el('rs-comm').value), requireInsurance: el('rs-ins').value === '1', motorbikeNight: { enabled: el('rs-night').checked, startHour: Number(el('rs-n1').value), endHour: Number(el('rs-n2').value) }, rulesRider: el('rs-rr').value, rulesDriver: el('rs-rd').value, docRules: el('rs-docs').value.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const x = l.split('|').map(t => t.trim()); return { country: x[0], vehicle: (x[1] || '').toLowerCase(), docs: (x[2] || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean) }; }), passEnabled: el('rs-pass').value === '1', cashEnabled: el('rs-cash').value === '1', passFreeDays: el('rs-free') ? Math.max(0, Math.min(30, Math.round(Number(el('rs-free').value) || 0))) : undefined, passPlans: el('rs-plans').value.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const x = l.split(',').map(t => t.trim()); return { id: x[0], label: x[1], days: Number(x[2]), priceUsd: Number(x[3]) }; }), autoReleaseHours: Number(el('rs-auto').value), noStartHours: Number(el('rs-nostart').value), stuckHours: Number(el('rs-stuck').value), waitMinutes: Number(el('rs-wait').value), trackKeepDays: Number(el('rs-keep').value) });
      showToast(tr('Saved')); loadAdminRides();
    } catch (x) { showToast(x.message || 'Could not save'); }
  };
  window.ridesAdminResolve = async function (id) { try { await apiFetch('POST', `/admin/rides/alerts/${encodeURIComponent(id)}/resolve`, {}); loadAdminRides(); } catch (x) { showToast(x.message || 'Error'); } };
  window.ridesAdminDoc = async function (userId, kind) {
    try {
      const res = await fetch(API_BASE + `/admin/rides/applications/${encodeURIComponent(userId)}/doc/${kind}`, { headers: { Authorization: 'Bearer ' + AUTH.token } });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not open');
      window.open(URL.createObjectURL(await res.blob()), '_blank');
    } catch (x) { showToast(x.message || 'Could not open the document'); }
  };
  window.ridesAdminDecide = async function (userId, decision) {
    let reason = '';
    if (decision !== 'approve') { reason = prompt(tr('Reason for the driver (at least 5 characters)')) || ''; if (reason.trim().length < 5) return showToast(tr('A reason is needed')); }
    else if (!(await confirmDialog(tr('Approve this driver? Check the licence and the vehicle photo first.'), { confirmLabel: tr('Approve') }))) return;
    try { await apiFetch('POST', `/admin/rides/applications/${encodeURIComponent(userId)}/decision`, { decision, reason }); showToast(tr('Done')); loadAdminRides(); } catch (x) { showToast(x.message || 'Error'); }
  };
})();
