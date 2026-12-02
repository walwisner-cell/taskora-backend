// v195: Walter: "this is too plain, can you make it attractive, especially the background ...
// look at every module ... professional, comparable to similar apps ... not AI generated".
//
// One design layer for every signed-in page (customer, pro, admin), in Trothen's own colours:
//   - each page opens on a deep navy band behind its title, drawn with a faint street grid (Trothen is
//     about local streets: pros who come to you, rides and deliveries). The grid fades out downwards;
//   - the page below is a cool light grey, so the white panels stand off it;
//   - panels, forms, buttons and tables get one consistent, quieter finish: rounder corners, a soft
//     edge instead of a hard border, taller fields with a clear focus ring, table headings in
//     sentence case.
// The signed-in pages are light in both themes (as before v195), so dark mode changes nothing here.
// Only looks change: every button, field and id stays where it was, so nothing a page does changes.
(function () {
  'use strict';
  // a street grid: fine lines every 24px, a wider "avenue" every 120px, one diagonal road
  const grid = encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240"><g fill="none" stroke="#FFFFFF"><path stroke-opacity=".055" stroke-width="1" d="M0 24H240M0 48H240M0 72H240M0 96H240M0 144H240M0 168H240M0 192H240M0 216H240M24 0V240M48 0V240M72 0V240M96 0V240M144 0V240M168 0V240M192 0V240M216 0V240"/><path stroke-opacity=".11" stroke-width="2" d="M0 120H240M120 0V240"/><path stroke-opacity=".08" stroke-width="3" d="M-20 250L250 -20"/></g></svg>`);
  const css = `
  :root { --page-bg:#EDF1F5; --panel-edge:#DCE3EB; --band:#0F2640; --band-2:#163557; }
  body .dash-main { background:var(--page-bg); position:relative; isolation:isolate; }
  body .dash-main::before { content:""; position:absolute; left:0; right:0; top:0; height:var(--band-h, 0px); z-index:-1; pointer-events:none;
    background:url("data:image/svg+xml,${grid}") 0 0/240px 240px, linear-gradient(160deg, var(--band-2) 0%, var(--band) 62%);
    -webkit-mask-image:linear-gradient(#000 70%, rgba(0,0,0,.92)); mask-image:linear-gradient(#000 70%, rgba(0,0,0,.92)); }
  body .dash-main.has-band > .dash-header .dash-title { color:#fff; }
  body .dash-main.has-band > .dash-header .dash-sub { color:#B9CBE0; }
  body .dash-main.has-band > .dash-header .btn-sm-outline, body .dash-main.has-band > .dash-header .btn-sm-ghost { background:rgba(255,255,255,.08); border-color:rgba(255,255,255,.35); color:#fff; }
  body .dash-main.has-band > .dash-header .btn-sm-outline:hover, body .dash-main.has-band > .dash-header .btn-sm-ghost:hover { background:rgba(255,255,255,.16); }
  body .dash-main.has-band > .dash-header .form-input { background:#fff; }
  body .dash-main.has-band > .dash-header { padding-bottom:6px; }
  body .dash-main.has-band > .dash-header + * { margin-top:10px; }

  /* the public pages' heading band (About, Contact, Pricing, Careers, Browse) gets the same street grid */
  body .page-hero { background:url("data:image/svg+xml,${grid}") 0 0/240px 240px, linear-gradient(160deg, var(--band-2) 0%, var(--band) 62%); }

  /* a pro's public profile: the same grid on its cover */
  body .profile-cover { background:url("data:image/svg+xml,${grid}") 0 0/240px 240px, linear-gradient(160deg, var(--band-2) 0%, var(--band) 62%); }
  /* sign in, sign up, reset and the confirmation page: the card sits across the navy band */
  body .auth-wrap, body .confirm-screen { background:linear-gradient(to bottom, rgba(0,0,0,0) 0, rgba(0,0,0,0) 260px, var(--page-bg) 260px), url("data:image/svg+xml,${grid}") 0 0/240px 240px, linear-gradient(160deg, var(--band-2) 0%, var(--band) 62%) !important; }
  body .auth-wrap .profile-back, body .confirm-screen .profile-back { color:#C9D7E6 !important; }
  /* the Market for visitors: the band behind its title, as on the signed-in pages */
  body .public-market { position:relative; isolation:isolate; }
  body .public-market::before { content:""; position:absolute; left:50%; width:100vw; margin-left:-50vw; top:0; height:var(--band-h, 0px); z-index:-1; pointer-events:none;
    background:url("data:image/svg+xml,${grid}") 0 0/240px 240px, linear-gradient(160deg, var(--band-2) 0%, var(--band) 62%); }
  body .public-market.has-band .browse-title { color:#fff; }
  body .public-market.has-band .browse-sub { color:#B9CBE0; }
  body .public-market.has-band .browse-sub .btn-link { color:#fff; text-decoration:underline; }
  body .public-market.has-band .browse-back { color:#C9D7E6 !important; }
  body .public-market.has-band .browse-back:hover { color:#fff !important; }

  /* panels: one finish, a soft edge rather than a hard grey line */
  body .dash-main .panel { border:1px solid var(--panel-edge); border-radius:14px; box-shadow:0 1px 0 rgba(15,38,64,.03), 0 10px 24px -18px rgba(15,38,64,.28); }
  body .dash-main .panel-title { font-size:17px; letter-spacing:.005em; margin-bottom:16px; }
  body .dash-main .stat-card { border:1px solid var(--panel-edge); border-radius:14px; box-shadow:0 10px 24px -20px rgba(15,38,64,.35); }
  body .dash-main .stat-card-val { font-size:28px; letter-spacing:-.01em; }

  /* fields: taller, softer, an unmistakable focus */
  body .form-input { border-radius:10px; border-color:#CDD7E1; background:#FAFBFD; min-height:46px; transition:border-color .15s, box-shadow .15s, background .15s; }
  body .form-input:hover { border-color:#AEBccb; }
  body .form-input:focus { border-color:var(--teal); background:#fff; box-shadow:0 0 0 3px rgba(29,95,168,.16); }
  body textarea.form-input { min-height:96px; }
  body .form-label { font-size:14px; margin-bottom:7px; }

  /* buttons: one radius, a real pressed state */
  body .btn-sm { border-radius:9px; min-height:36px; }
  body .btn-sm-primary:hover { background:#17375C; }
  body .btn-sm:active, body .confirm-btn:active { transform:translateY(1px); }
  body .confirm-btn { border-radius:12px; }
  body .btn-sm-outline { border-color:#C9D3DE; color:var(--navy); background:#fff; }
  body .btn-sm-outline:hover { border-color:var(--navy); }

  /* tables: headings in sentence case, quieter lines */
  body .data-table th { text-transform:none; letter-spacing:0; font-size:13px; color:var(--muted); border-bottom:1px solid var(--panel-edge); background:transparent; }
  body .data-table td { border-bottom-color:#E7ECF1; }
  body .data-table tbody tr:hover td { background:rgba(29,95,168,.035); }

  /* the help-video buttons sit on the page, not on the band */
  body .help-chip { background:#fff; }
  /* v202: Walter: "when you want to watch, the colour is too blue". Under the mouse the button turned solid
     blue and its blue words vanished. Like every quiet button now: a pale tint, the words stay readable. */
  body .help-chip:hover, body .help-chip:focus-visible { background:#E8F0FA !important; color:var(--navy) !important; border-color:var(--teal) !important; }
  body .btn-sm-ghost[style*="color"]:hover { background:#E8F0FA; }
  @media (max-width:760px) {
    body .dash-main.has-band > .dash-header .dash-title { font-size:26px; }
    body .dash-main .panel { border-radius:16px; }
  }
  @media (prefers-reduced-motion:reduce) { body .btn-sm:active, body .confirm-btn:active { transform:none; } }
  /* v198: Walter: "make the mobile view perfect ... it's mostly going to be used on the mobile phone".
     The phone layer, after a check of every page and window at 360 px (small Android) and 390 px (iPhone):
     - installed on an iPhone or Android home screen, the top of the app no longer slides under the
       clock and battery (the "notch"): the space is kept navy, and the top bar stops below it;
     - on its side (landscape), nothing goes under the rounded corners or the camera;
     - the smallest text is 12 px, never 11.5 px;
     - every tap target is at least 44 px high (Apple's and Google's guidance; WCAG 2.5.5);
     - while typing, the bottom menu and bars step aside, so the field and the keyboard have the room;
     - windows and sheets don't scroll the page behind them;
     - fields are 16 px text, so iPhones don't zoom in when you tap one. */
  body { padding-top:env(safe-area-inset-top, 0px); padding-left:env(safe-area-inset-left, 0px); padding-right:env(safe-area-inset-right, 0px); }
  @media screen { body::before { content:""; position:fixed; left:0; right:0; top:0; height:env(safe-area-inset-top, 0px); background:var(--band); z-index:100000; pointer-events:none; } } /* (screen only: printing the Admin manuals uses body::before for its notice) */
  body .navbar { top:env(safe-area-inset-top, 0px); }
  .modal-overlay, .modal, .tq-sheet, #mtab-sheet, .mtab-sheet, .notif-panel { overscroll-behavior:contain; }
  @media (max-width:760px) {
    html { -webkit-text-size-adjust:100%; text-size-adjust:100%; }
    body { -webkit-tap-highlight-color:rgba(29,95,168,.14); }
    body .next-label, body .bar-label, body .pricing-plan-badge { font-size:12px; }
    body small { font-size:max(12px, .82em); }
    body .ticket-step em, body em { font-size:max(12px, 1em); }
    body .btn-link, body .public-market-sub .btn-link { min-height:44px; display:inline-flex; align-items:center; }
    body input[type=file] { min-height:44px; padding:8px 0; font-size:15px; }
    body .btn-sm { min-height:44px; }
    body .form-input, body .form-select, body input.rq-in, body .rq-sub, body select, body textarea { font-size:16px; }
    body .modal { max-height:calc(100dvh - 24px - env(safe-area-inset-top, 0px)); }
    body.kb-open #mtab, body.kb-open .rq-bar, body.kb-open #beacon-bar, body.kb-open #install-banner, body.kb-open .share-bar { display:none !important; }
    body.kb-open.has-mtab { padding-bottom:0; }
  }
  @media print { body .dash-main::before { display:none; } body .dash-main.has-band > .dash-header .dash-title { color:#000; } }
  `;
  const st = document.createElement('style'); st.id = 'skin-v195'; /* v198: and the phone layer */ st.textContent = css; document.head.appendChild(st);

  // The band reaches just below each page's title (pages differ in height, so it is measured).
  function bandFor(host, head) {
    if (!host || !head || !host.offsetParent) { if (host) host.classList.remove('has-band'); return; }
    const px = Math.max(0, Math.round(head.getBoundingClientRect().bottom - host.getBoundingClientRect().top + 18)) + 'px';
    if (host.style.getPropertyValue('--band-h') !== px) host.style.setProperty('--band-h', px);
    host.classList.add('has-band');
  }
  function band() {
    const pm = document.getElementById('public-market');
    if (pm) { const subs = pm.querySelectorAll(':scope > .public-market-sub, :scope > .browse-sub, :scope > .browse-title'); bandFor(pm, subs[subs.length - 1] || null); }
    document.querySelectorAll('.dash-main').forEach((m) => {
      const h = m.querySelector(':scope > .dash-header');
      if (!h || !m.offsetParent) { m.classList.remove('has-band'); return; }
      const top = h.getBoundingClientRect().bottom - m.getBoundingClientRect().top;
      const px = Math.max(0, Math.round(top + 14)) + 'px';
      if (m.style.getPropertyValue('--band-h') !== px) m.style.setProperty('--band-h', px);
      m.classList.add('has-band');
    });
  }
  // v198: while a field is being typed in on a phone, the bottom menu steps aside (body.kb-open)
  const typingField = (n) => n && (n.tagName === 'TEXTAREA' || n.tagName === 'SELECT' && false || (n.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|file|range|color)$/i.test(n.type || '')) || n.isContentEditable);
  document.addEventListener('focusin', (ev) => { if (window.matchMedia('(max-width:760px)').matches && typingField(ev.target)) document.body.classList.add('kb-open'); });
  document.addEventListener('focusout', () => { setTimeout(() => { if (!typingField(document.activeElement)) document.body.classList.remove('kb-open'); }, 80); });
  let q = false;
  const later = () => { if (q) return; q = true; requestAnimationFrame(() => { q = false; try { band(); } catch (e) { /* only looks */ } }); };
  if (typeof MutationObserver === 'function') new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('resize', later);
  later();
})();
