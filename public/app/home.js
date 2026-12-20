/* v216: the home page, simpler.
   ─────────────────────────────────────────────────────────────────────
   Walter: "the front end has too much repeated information and looks difficult
   to navigate". The page said "ID checked, price in writing, payment held" seven
   times, had four "Post a job" buttons, showed the 61 kinds of work three times,
   and Rides, the Market and Rentals were not on it at all. Signed-in customers got
   the whole sales page above their own bookings.

   Visitors now see, in this order: the headline and search, the promise once (three
   short lines), the service tiles (Services, Rides where they're switched on, Market,
   Rentals), Featured, the numbers, ads, "How booking works" (the four steps; the four
   checks open from it), pros near you (hidden when there are none), the story, the
   questions, one closing band, and the footer. The list of every kind of work is on
   its own page (All categories).

   A signed-in customer sees their own home on the same page: a greeting, the search,
   their next booking, what needs them, Post a job / Book a ride / Market / Rentals,
   ads, and help. On a phone the tab bar shows, with Home selected.

   Every piece of wording stays editable in Admin → Settings → Front page wording. */
(function () {
  const e = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const k = (key) => (typeof t === 'function' ? t(key) : key);          // a Front page wording key
  const p = (s) => (typeof tr === 'function' ? tr(s) : s);              // an ordinary phrase
  const $ = (id) => document.getElementById(id);

  // Spanish for the phrases this file uses (added only where missing)
  try {
    if (typeof ES_TEXT === 'object' && ES_TEXT) Object.entries({
      'Post a job': 'Publicar un trabajo', 'Book a ride': 'Pedir un viaje', 'Start something new': 'Empezar algo nuevo',
      'Favourite pros': 'Profesionales favoritos', 'Pros you saved, to book again': 'Los que guardaste, para volver a reservar', 'Your favourite pros': 'Tus profesionales favoritos', 'See all': 'Ver todos', 'Book again': 'Reservar de nuevo',
      'Rides': 'Viajes', 'Soon': 'Pronto', 'Delivery': 'Envíos', 'Parcels and shopping runs': 'Paquetes y compras por encargo', 'Delivery is not open where you are yet. It will show here as soon as couriers can take deliveries.': 'Los envíos llegan muy pronto. Podrás enviar paquetes de cualquier tamaño y pedir a un conductor que haga tus compras.', 'Coming soon to': 'Pronto en', 'Coming soon': 'Muy pronto', 'Rides are not open': 'Los viajes aún no están abiertos', 'in': 'en', 'yet. They will show here as soon as drivers can take riders.': 'Aparecerán aquí en cuanto los conductores puedan llevar pasajeros.',
      'Needs you': 'Te necesita', 'All bookings': 'Todas las reservas', 'Good morning': 'Buenos días', 'Good afternoon': 'Buenas tardes',
      'Good evening': 'Buenas noches', 'Your next booking': 'Tu próxima reserva', 'Happening now': 'En curso ahora', 'On the way': 'En camino',
      'The pro has arrived': 'El profesional llegó', 'Booked': 'Reservado', 'Track on the map': 'Seguir en el mapa', 'Message': 'Mensaje',
      'Open booking': 'Abrir la reserva', 'The pro is waiting for your answer': 'El profesional espera tu respuesta',
      'Waiting for your payment': 'Esperando tu pago', 'The pro says the work is done: check it and confirm': 'El profesional dice que terminó: revísalo y confirma',
      'Done: leave a review': 'Terminado: deja una reseña', 'Stuck on something?': '¿Te trabaste en algo?', 'Help videos': 'Videos de ayuda',
      'Chat with us': 'Escríbenos', 'Sign in to book a ride': 'Inicia sesión para pedir un viaje', 'Post a job for pros near you': 'Publica un trabajo para profesionales cerca',
      'A car or motorbike, tracked on the map': 'Un auto o una moto, seguido en el mapa', 'Buy from sellers near you': 'Compra a vendedores cerca de ti',
      'Rooms by the night or the month': 'Habitaciones por noche o por mes', 'What do you need done?': '¿Qué necesitas que hagan?', 'Find': 'Buscar',
    }).forEach(([en, es]) => { if (!Object.prototype.hasOwnProperty.call(ES_TEXT, en)) ES_TEXT[en] = es; });
  } catch (x) { /* Spanish stays as it is */ }

  // ── look ──
  const css = document.createElement('style');
  css.id = 'home-v216-css';
  css.textContent = `
    #screen-home .hero-lede { display:none; }
    .hero-ticks { list-style:none; margin:16px 0 4px; padding:0; display:flex; flex-direction:column; gap:6px; font-size:16px; line-height:1.35; color:var(--ink, #1B2533); }
    .hero-ticks li { display:flex; gap:8px; align-items:flex-start; }
    .hero-ticks li::before { content:''; flex-shrink:0; width:18px; height:18px; margin-top:1px; background:no-repeat center/18px url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 18 18'%3E%3Cpath d='M4 9.5l3.2 3L14 6' fill='none' stroke='%231E6B3A' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E"); }
    @media (min-width: 900px) { .hero-ticks { flex-direction:row; flex-wrap:wrap; gap:6px 20px; font-size:15px; } }
    .hero-shortcuts .hero-shortcut-all { font-weight:700; }
    #screen-home .hero-stage.home-tiles-wrap { background:none !important; background-image:none !important; box-shadow:none !important; padding:0 !important; margin:0 !important; border-radius:0; max-width:none; }
    #screen-home .hero-stage.home-tiles-wrap::before { display:none !important; }
    .home-tiles-title { margin:0 0 12px; font-family:var(--font-display); font-weight:700; font-size:24px; line-height:1.2; color:var(--navy); }
    .home-tiles { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:12px; }
    .home-tile { display:flex; flex-direction:column; align-items:flex-start; gap:8px; min-height:124px; padding:16px; border:1px solid var(--border); border-radius:16px; background:var(--card, #fff); color:var(--ink, #1B2533); font:inherit; text-align:left; cursor:pointer; box-sizing:border-box; }
    .home-tile:hover { border-color:var(--navy); }
    .home-tile:focus-visible { outline:3px solid #3A7BD0; outline-offset:2px; }
    .home-tile-ic { width:44px; height:44px; border-radius:12px; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
    .home-tile-n { font-weight:700; font-size:18px; color:var(--navy); line-height:1.2; }
    .home-tile-d { font-size:14.5px; line-height:1.35; color:var(--slate); }
    @media (max-width: 760px) { #screen-home .hero-stage.home-tiles-wrap { margin-top:28px !important; } .home-tile { min-height:120px; padding:14px; } }
    .how { background:var(--card, #fff); border-top:1px solid var(--border); border-bottom:1px solid var(--border); }
    .how-inner { max-width:1200px; margin:0 auto; padding:56px 24px; box-sizing:border-box; text-align:left; }
    .how .how-title { text-align:left; margin:0; font-family:var(--font-display); font-weight:700; font-size:clamp(24px, 3vw, 32px); color:var(--navy); }
    .how .how-sub { text-align:left; margin:8px 0 22px; font-size:16.5px; line-height:1.5; color:var(--slate); max-width:640px; }
    .how-steps { list-style:none; margin:0; padding:0; display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:16px; }
    .how-steps li { display:flex; gap:12px; padding:18px; border:1px solid var(--border); border-radius:14px; background:var(--offwhite, #F4F6F9); }
    .how-steps strong { display:block; font-size:17px; color:var(--ink, #1B2533); margin-bottom:4px; }
    .how-steps p { margin:0; font-size:15px; line-height:1.45; color:var(--slate); }
    .how-n { flex-shrink:0; width:34px; height:34px; border-radius:50%; background:var(--navy); color:#fff; font-weight:700; display:flex; align-items:center; justify-content:center; }
    .how-more { margin-top:18px; min-height:44px; padding:0; border:none; background:none; color:var(--teal); font:inherit; font-weight:700; font-size:16px; cursor:pointer; text-decoration:underline; text-underline-offset:3px; }
    .how-more:focus-visible { outline:3px solid #3A7BD0; outline-offset:2px; }
    @media (max-width: 760px) { .how-inner { padding:36px 16px; } .how-steps li { padding:14px; } }
    #screen-home .hero .home-hello { margin:0 0 14px; font-family:var(--font-display); font-weight:700; font-size:clamp(28px, 4vw, 40px); line-height:1.1; color:var(--navy) !important; -webkit-text-fill-color:currentColor; background:none; }
    body.home-me #screen-home .hero-title, body.home-me #screen-home .hero-ticks, body.home-me #screen-home .hero-shortcuts,
    body.home-me #hero-locales, body.home-me #screen-home .stats-strip, body.home-me #featured-carousel-section, body.home-me #screen-home .how,
    body.home-me #checks-section, body.home-me #popular-projects-section, body.home-me #work-showcase, body.home-me #reviews-wall,
    body.home-me #screen-home .mission-section, body.home-me #screen-home .faq-section, body.home-me #screen-home .two-ways { display:none !important; }
    body.home-me #screen-home .hero { padding-bottom:20px; }
    #providers-section.home-empty { display:none !important; }
    .me-wrap { margin:20px 0 0; display:flex; flex-direction:column; gap:22px; }
    .me-below { max-width:1200px; margin:0 auto; padding:8px 24px 32px; box-sizing:border-box; display:flex; flex-direction:column; gap:22px; }
    @media (max-width: 760px) { .me-below { padding:4px 16px 28px; } }
    html.dark #screen-home .hero .home-hello { color:#E6EDF5 !important; }
    .hero.has-photo .home-hello { color:#fff !important; }
    .me-next { background:#0F2640; color:#fff; border-radius:16px; padding:18px; display:flex; flex-direction:column; gap:12px; max-width:760px; }
    .me-next-top { display:flex; justify-content:space-between; gap:12px; font-size:13.5px; }
    .me-next-label { font-weight:700; color:#F2C230; }
    .me-next-no { color:#C9D6E5; }
    .me-next-what { font-family:var(--font-display); font-weight:700; font-size:22px; line-height:1.2; }
    .me-next-who { font-size:15px; color:#C9D6E5; margin-top:2px; }
    .me-next-state { display:flex; align-items:center; gap:8px; background:#1B3657; border-radius:10px; padding:10px 12px; font-size:15px; }
    .me-next-dot { width:10px; height:10px; border-radius:50%; background:#2E9E5B; flex-shrink:0; }
    .me-next-btns { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px; }
    .me-next-btns button { min-height:48px; border-radius:10px; font:inherit; font-weight:700; font-size:15.5px; cursor:pointer; }
    .me-btn-gold { background:#F2C230; color:#0F2640; border:none; }
    .me-btn-line { background:transparent; color:#fff; border:1px solid #fff; }
    .me-next-btns button:focus-visible, .me-row:focus-visible, .me-help button:focus-visible { outline:3px solid #3A7BD0; outline-offset:2px; }
    .me-h { display:flex; justify-content:space-between; align-items:baseline; gap:12px; margin:0 0 10px; }
    .me-h h2 { margin:0; font-family:var(--font-display); font-weight:700; font-size:21px; color:var(--navy); }
    .me-h button { background:none; border:none; padding:10px 0; color:var(--teal); font:inherit; font-weight:700; font-size:15px; cursor:pointer; }
    .me-list { background:var(--card, #fff); border:1px solid var(--border); border-radius:14px; max-width:760px; }
    .me-row { display:flex; align-items:center; gap:12px; width:100%; min-height:64px; padding:12px 14px; border:none; border-bottom:1px solid var(--border); background:none; font:inherit; text-align:left; color:var(--ink, #1B2533); cursor:pointer; box-sizing:border-box; }
    .me-row:last-child { border-bottom:none; }
    .me-row-t { display:block; font-weight:700; font-size:15.5px; }
    .me-row-s { display:block; font-size:14.5px; font-weight:600; margin-top:2px; }
    .me-row-s.warn { color:#8C6423; } .me-row-s.ok { color:#1E6B3A; }
    .me-row svg { flex-shrink:0; margin-left:auto; color:var(--slate); }
    .me-help { display:flex; align-items:center; gap:8px 16px; flex-wrap:wrap; background:var(--card, #fff); border:1px solid var(--border); border-radius:14px; padding:10px 14px; font-size:15px; max-width:760px; box-sizing:border-box; }
    .me-help span { flex:1 1 auto; }
    .me-help button { background:none; border:none; padding:10px 0; color:var(--teal); font:inherit; font-weight:700; cursor:pointer; }
    html.dark .home-tile, html.dark .me-list, html.dark .me-help { background:#12263D; border-color:#24405E; }
    html.dark .home-tile-n, html.dark .home-tiles-title, html.dark .how-title, html.dark .home-hello, html.dark .me-h h2 { color:#E6EDF5; }
    html.dark .home-tile-d, html.dark .how-sub, html.dark .how-steps p { color:#B7C7D8; }
    html.dark .how { background:#0E2034; border-color:#1F3650; }
    html.dark .how-steps li { background:#12263D; border-color:#24405E; }
    html.dark .how-steps strong, html.dark .me-row, html.dark .hero-ticks { color:#E6EDF5; }
    html.dark .how-n { background:#F2C230; color:#0F2640; }
    html.dark .me-row-s.warn { color:#F2C230; } html.dark .me-row-s.ok { color:#6FD49A; }
  
    /* ── v217: quieter, more like a finished product ── */
    #screen-home .hero-blank::after { display:none !important; }
    #screen-home .hero-blank { width:auto !important; }
    .home-tile { border-radius:10px; min-height:0; gap:6px; padding:18px 18px 16px; }
    .home-tile-ic { width:auto; height:auto; border-radius:0; background:none; color:var(--navy); justify-content:flex-start; margin-bottom:2px; }
    .home-tile-ic svg { width:26px; height:26px; }
    .home-tile:hover { border-color:var(--navy); box-shadow:none; transform:none; }
    .how-steps { gap:28px; counter-reset:none; }
    .how-steps li { flex-direction:column; gap:10px; padding:16px 0 0; border:0; border-top:2px solid var(--navy); border-radius:0; background:none; }
    .how-n { width:auto; height:auto; border-radius:0; background:none; color:var(--navy); font-family:var(--font-display); font-size:15px; justify-content:flex-start; }
    .how-n::before { content:none; }
    #screen-home .mission-inner { border-left:0 !important; padding-left:28px !important; }
    @media (max-width: 760px) { #screen-home .mission-inner { padding-left:20px !important; margin:0 !important; } }
    /* "Available in": one plain sentence, nothing blinking */
    #hero-locales, #hero-locales * { animation:none !important; }
    #hero-locales .live-dot { display:none !important; }
    #hero-locales .loc-set { display:block !important; max-width:980px; margin:0 auto; text-align:center; line-height:1.6; white-space:normal; }
    #hero-locales .loc-label, #hero-locales .loc-list { display:inline !important; font-weight:400; color:#C9D6E3; font-size:15px; }
    #hero-locales .loc-label { color:#fff; font-weight:600; }
    #hero-locales .loc-more { display:inline !important; padding:0 !important; border:0 !important; border-radius:0 !important; background:none !important; color:#fff !important; font-weight:600 !important; font-size:15px; text-decoration:underline; text-underline-offset:3px; min-height:0; }
    #hero-locales .loc-more::after { display:none !important; }
    #hero-locales .loc-more:focus-visible { outline:3px solid #3A7BD0; outline-offset:2px; }
    /* the numbers row: as many columns as numbers shown */
    #screen-home .stats-inner { grid-template-columns:repeat(var(--stat-cols, 4), minmax(0, 1fr)); }
    #screen-home .stat[hidden] { display:none !important; }
    @media (max-width: 760px) { #screen-home .stats-inner { grid-template-columns:1fr 1fr; } }
    /* the logo: the rounded mark, no black box */
    .brand-mark { clip-path:inset(1.6% round 19%); background:none !important; }
    .navbar-logo-img.brand-mark { height:52px !important; width:52px !important; margin:6px 0; }
    .footer-logo-img.brand-mark { height:72px !important; width:72px !important; }
    .auth-logo-img.brand-mark { height:72px !important; width:72px !important; }
    @media (max-width: 760px) { .navbar-logo-img.brand-mark { height:44px !important; width:44px !important; } }
    .featured-slide-mark { background:none !important; padding:0 !important; overflow:hidden; }
    .featured-slide-mark img { width:100%; height:100%; display:block; clip-path:inset(1.6% round 19%); }
    html.dark .home-tile-ic, html.dark .how-n { color:#F2C230; }
    html.dark .how-steps li { background:none; border-top-color:#F2C230; }

    /* the questions are real buttons now (keyboard and screen readers) */
    .faq-question { width:100%; background:none; border:0; font:inherit; text-align:left; cursor:pointer; gap:12px; }
    .faq-question:focus-visible { outline:3px solid #3A7BD0; outline-offset:2px; }
    .faq-more { display:none; }
    /* ── v218: a shorter page on a phone ── */
    @media (max-width: 760px) {
      #screen-home .hero-grid { grid-template-columns:minmax(0, 1fr) !important; }
      #screen-home .hero-grid > *, #screen-home .hero-copy { min-width:0; max-width:100%; }
      #screen-home .hero { padding-top:20px !important; padding-bottom:24px !important; }
      #screen-home .hero-title { margin-bottom:14px !important; }
      .hero-ticks { margin:12px 0 0; font-size:15px; gap:4px; }
      #screen-home .hero .hero-shortcuts { flex-wrap:nowrap !important; overflow-x:auto; scrollbar-width:none; margin:12px -16px 0 !important; padding:0 16px 2px; gap:8px !important; -webkit-mask-image:linear-gradient(90deg, #000 88%, transparent); mask-image:linear-gradient(90deg, #000 88%, transparent); }
      #screen-home .hero .hero-shortcuts::-webkit-scrollbar { display:none; }
      #screen-home .hero .hero-shortcuts > :not(button) { display:none; }
      #screen-home .hero .hero-shortcuts button { flex:0 0 auto; white-space:nowrap; min-height:40px; padding:0 14px !important; border:1px solid var(--border) !important; border-radius:999px; background:var(--card, #fff); color:var(--navy) !important; font-size:14.5px; display:inline-flex; align-items:center; }
      #screen-home .hero-stage.home-tiles-wrap { margin-top:22px !important; }
      .home-tiles-title { font-size:20px; margin-bottom:10px; }
      .home-tiles { gap:10px; }
      .home-tile { flex-direction:row; align-items:center; gap:10px; min-height:56px; padding:12px; }
      .home-tile-ic { margin:0; }
      .home-tile-ic svg { width:22px; height:22px; }
      .home-tile-n { font-size:16px; }
      .home-tile-d { display:none; }
      #featured-carousel-section { padding-top:18px !important; padding-bottom:18px !important; }
      .how-inner { padding:30px 16px !important; }
      .how .how-sub { display:none; }
      .how .how-title { margin-bottom:14px; }
      .how-steps { gap:14px; }
      .how-steps li { flex-direction:row; gap:12px; padding:0; border-top:0; }
      .how-n { flex:0 0 26px; height:26px; border-radius:50%; background:var(--navy); color:#fff; justify-content:center; font-size:14px; margin-top:1px; }
      .how-steps strong { font-size:16px; margin-bottom:2px; }
      .how-steps p { font-size:14.5px; }
      .how-more { margin-top:8px; }
      #screen-home .mission-inner { padding-top:32px !important; padding-bottom:32px !important; }
      #screen-home .faq-section { padding-top:32px !important; padding-bottom:28px !important; }
      #homepage-faq-list:not(.is-all) .faq-item:nth-child(n+4) { display:none; }
      .faq-more { display:block; margin:6px 0 0; min-height:44px; padding:0; border:0; background:none; color:var(--teal); font:inherit; font-weight:700; font-size:16px; text-decoration:underline; text-underline-offset:3px; cursor:pointer; }
      .faq-more:focus-visible { outline:3px solid #3A7BD0; outline-offset:2px; }
      #screen-home .two-ways .two-way { padding-top:24px !important; padding-bottom:24px !important; }
      #screen-home .two-ways .two-way h2 { font-size:21px !important; margin-bottom:12px !important; }
      #screen-home .two-ways .two-way p { display:none; }
      .footer-home .footer-inner { padding-top:24px !important; padding-bottom:16px !important; gap:16px !important; }
      .footer-home .footer-logo-img.brand-mark { height:44px !important; width:44px !important; }
      .footer-home .footer-links { display:grid !important; grid-template-columns:1fr 1fr; gap:2px 16px !important; }
      .footer-home .footer-links a, .footer-home .footer-links button { min-height:40px; display:flex; align-items:center; }
      html.dark .how-n { background:#F2C230; color:#0F2640; }
      html.dark #screen-home .hero .hero-shortcuts button { background:#12263D; border-color:#24405E !important; color:#E6EDF5 !important; }
    }

    .home-tile[data-tile="rides"][onclick*="rides-soon"] .home-tile-d { color:#8A5A00; font-weight:600; }
    html.dark .home-tile[data-tile="rides"][onclick*="rides-soon"] .home-tile-d { color:#F2C230; }
    .home-tile-soon { display:none; }
    @media (max-width: 760px) { .home-tile-soon { display:inline-block; margin-left:auto; padding:2px 8px; border-radius:999px; background:#FFF4DB; color:#7A4B00; font-size:12px; font-weight:700; } html.dark .home-tile-soon { background:#3A2E10; color:#F2C230; } }

    /* v224: favourite pros on the customer's own home */
    .me-favs { margin:18px 0; }
    .me-favs-head { display:flex; justify-content:space-between; align-items:baseline; gap:10px; }
    .me-favs-head h2 { font-size:18px; color:var(--navy); margin:0 0 8px; }
    .me-link { background:none; border:0; color:var(--teal); font:inherit; font-weight:700; text-decoration:underline; text-underline-offset:3px; cursor:pointer; min-height:44px; padding:0; }
    .me-favs-list { list-style:none; margin:0; padding:0; display:grid; grid-template-columns:repeat(auto-fill, minmax(260px, 1fr)); gap:10px; }
    .me-fav { display:flex; align-items:center; gap:10px; padding:10px 12px; border:1px solid var(--border); border-radius:10px; background:var(--white, #fff); }
    .me-fav-who { all:unset; box-sizing:border-box; flex:1; min-width:0; display:flex; align-items:center; gap:10px; cursor:pointer; min-height:44px; }
    .me-fav-who:focus-visible { outline:3px solid #3A7BD0; outline-offset:2px; border-radius:6px; }
    .me-fav-who img, .me-fav-ini { width:44px; height:44px; border-radius:50%; object-fit:cover; flex:0 0 44px; }
    .me-fav-ini { display:inline-flex; align-items:center; justify-content:center; background:var(--navy); color:#fff; font-weight:700; }
    .me-fav-who strong { display:block; color:var(--navy); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .me-fav-who span span { display:block; font-size:13px; color:var(--slate); }
    .me-fav .btn-sm { flex-shrink:0; min-height:40px; }
    .home-tiles > .home-tile:last-child:nth-child(odd) { grid-column:1 / -1; }
    html.dark .me-fav { background:#12263D; border-color:#24405E; }
    html.dark .me-favs-head h2, html.dark .me-fav-who strong { color:#E6EDF5; }
`;
  document.head.appendChild(css);

  // ── the tiles ──
  const ICON = {
    favs: ['#FDECEA', '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>'],
    services: ['#E5EEF8', '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>'],
    post: ['#E5EEF8', '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>'],
    rides: ['#FDF3D2', '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16V11l2-5h10l2 5v5M3 16h18v3H3zM7 19v2M17 19v2" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>'],
    market: ['#E1F2E7', '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16l-1.5 11h-13zM9 8V6a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>'],
    delivery: ['#FCE9DE', '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62l-3.48-4.35A1 1 0 0 0 17.52 8H14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="17" cy="18" r="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="7" cy="18" r="2" fill="none" stroke="currentColor" stroke-width="2"/></svg>'], // v225
    rentals: ['#EDE7F6', '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-6 8 6v9h-5v-5H9v5H4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>'],
  };
  let rideCountries = null; // from /api/homepage-content
  let liveCountry = ''; // v222: where Trothen is live, for "Coming soon to …"
  // v223: remembered only once the server has answered. Before, an early
  // try (before the app was ready) remembered "no rides anywhere" for good,
  // so the Rides tile could stay on "Soon" where rides are open.
  let rideLoaded = false, rideLoading = null;
  let sendCountries = null; // v226: where Delivery is open
  let servicesOff = []; // v227: services the team switched off ("Coming soon")
  async function loadRideCountries() {
    if (rideLoaded) return rideCountries;
    if (rideLoading) return rideLoading;
    rideLoading = (async () => {
      try {
        if (typeof BACKEND_AVAILABLE !== 'undefined' && BACKEND_AVAILABLE) {
          const c = await apiFetch('GET', '/homepage-content');
          rideCountries = Array.isArray(c && c.rideCountries) ? c.rideCountries.map(x => String(x).toLowerCase()) : [];
          sendCountries = Array.isArray(c && c.sendCountries) ? c.sendCountries.map(x => String(x).toLowerCase()) : [];
          servicesOff = Array.isArray(c && c.servicesOff) ? c.servicesOff : [];
          liveCountry = (c && Array.isArray(c.featuredCountries) && c.featuredCountries[0]) || ''; // v222
          rideLoaded = true;
        } else if (!rideCountries) rideCountries = [];
      } catch (x) { if (!rideCountries) rideCountries = []; }
      rideLoading = null;
      return rideCountries;
    })();
    return rideLoading;
  }
  const isCustomer = () => !!(typeof AUTH !== 'undefined' && AUTH.user && AUTH.user.role === 'customer');
  function ridesHere() {
    if (!rideLoaded) return true; // v229: until the server has answered, never "Soon" (a slow start showed it wrongly)
    if (servicesOff.includes('rides')) return false; // v227
    if (!rideCountries || !rideCountries.length) return false;
    const u = typeof AUTH !== 'undefined' && AUTH.user;
    if (!u || u.role === 'admin') return true; // v227: the team sees the page as a visitor does // a visitor: rides run somewhere on Trothen; signing in shows them where they live
    return rideCountries.includes(String(u.country || '').toLowerCase());
  }
  // v222: Rides always has its tile. Where rides are not open yet it says
  // "Coming soon", and a tap says so plainly (no sign-in for nothing).
  function soonPlace() {
    const u = typeof AUTH !== 'undefined' && AUTH.user;
    return (u && u.country) || liveCountry || '';
  }
  // v226: Delivery is open where the team switched it on (for a visitor: anywhere it is open)
  function sendHere() {
    if (!rideLoaded) return true; // v229: until the server has answered
    if (servicesOff.includes('delivery')) return false; // v227
    if (!sendCountries || !sendCountries.length) return false;
    const u = typeof AUTH !== 'undefined' && AUTH.user;
    if (!u || u.role === 'admin') return true; // v227: the team sees the page as a visitor does
    return sendCountries.includes(String(u.country || '').toLowerCase());
  }
  // v227: a service the team switched off: "Coming soon", and a tap says so
  const isOff = (key) => servicesOff.includes(key);
  function laneOr(key, tileKey, name, line, go) { return isOff(key) ? tileHTML(tileKey, name, p('Coming soon'), `homeGo('off-${key}')`) : tileHTML(tileKey, name, line, go); }
  window.trothenServiceOff = (key) => isOff(key);
  function deliveryTile() {
    return sendHere() ? tileHTML('delivery', p('Delivery'), p('Send a parcel, or have a courier do your shopping'), 'homeGo(\'delivery\')') : tileHTML('delivery', p('Delivery'), p('Coming soon'), 'homeGo(\'delivery-soon\')');
  }
  function soonDelivery() { return window.homeGo('delivery-soon-say'); }
  function ridesSoonWords() { if (servicesOff.includes('rides')) return p('Coming soon'); const w = soonPlace(); return w ? `${p('Coming soon to')} ${w}` : p('Coming soon'); }
  function tileHTML(key, name, line, go) {
    const [bg, svg] = ICON[key];
    const soon = /-soon|'off-/.test(go) ? `<span class="home-tile-soon">${e(p('Soon'))}</span>` : ''; // v222: on a phone, where the line under the name is hidden
    return `<button type="button" class="home-tile" data-tile="${key}" onclick="${go}"><span class="home-tile-ic">${svg}</span><span class="home-tile-tx"><span class="home-tile-n">${e(name)}</span><span class="home-tile-d">${e(line)}</span></span>${soon}</button>`; // v225: name and line stacked, as one lane
  }
  function drawTiles() {
    const box = $('home-tiles'); if (!box) return;
    const title = $('home-tiles-title');
    const me = isCustomer();
    if (title) { title.textContent = me ? p('Start something new') : k('tiles_title'); if (me) delete title.dataset.i18n; else title.dataset.i18n = 'tiles_title'; }
    const tiles = me ? [
      laneOr('services', 'post', p('Post a job'), p('Post a job for pros near you'), 'homeGo(\'post\')'),
      ridesHere() ? tileHTML('rides', p('Book a ride'), k('tile_rides_d'), 'homeGo(\'rides\')') : tileHTML('rides', p('Rides'), ridesSoonWords(), 'homeGo(\'rides-soon\')'),
      laneOr('market', 'market', k('tile_market'), k('tile_market_d'), 'homeGo(\'market\')'),
      laneOr('rentals', 'rentals', k('tile_rentals'), k('tile_rentals_d'), 'homeGo(\'rentals\')'),
      deliveryTile(), // v226
      tileHTML('favs', p('Favourite pros'), p('Pros you saved, to book again'), 'homeGo(\'favs\')'), // v224
    ] : [
      laneOr('services', 'services', k('tile_services'), k('tile_services_d'), 'homeGo(\'services\')'),
      ridesHere() ? tileHTML('rides', k('tile_rides'), k('tile_rides_d'), 'homeGo(\'rides\')') : tileHTML('rides', k('tile_rides'), ridesSoonWords(), 'homeGo(\'rides-soon\')'),
      laneOr('market', 'market', k('tile_market'), k('tile_market_d'), 'homeGo(\'market\')'),
      laneOr('rentals', 'rentals', k('tile_rentals'), k('tile_rentals_d'), 'homeGo(\'rentals\')'),
      deliveryTile(), // v226
    ];
    // v223: only when something changed. Rewriting the same tiles every half
    // second (while the page settles) replaced a button under a finger, so
    // a tap sometimes opened nothing.
    const html = tiles.filter(Boolean).join('');
    if (box.__html !== html) { box.innerHTML = html; box.__html = html; }
  }
  window.homeGo = function (what) {
    const u = typeof AUTH !== 'undefined' && AUTH.user;
    if (what === 'post') return openPostJobModal();
    if (what === 'favs') return goToCustomerDashboard('favorites'); // v224
    if (what === 'services') return typeof goCategoriesPage === 'function' ? goCategoriesPage() : goDirectory();
    if (what === 'delivery') { // v226
      if (u && u.role === 'admin') return openMySection('send'); // v227: the team opens Admin → Delivery
      if (!u) { showToast(p('Sign in to send a delivery')); return showAuth('login'); }
      if (u.role === 'provider') return goToProviderDashboard('send');
      if (u.role === 'customer') return goToCustomerDashboard('send');
      return;
    }
    if (/^off-/.test(what)) { // v227: switched off by the team
      const W = { services: 'Hiring pros is coming soon.', market: 'The Market is coming soon.', rentals: 'Rentals are coming soon.' };
      return confirmDialog(p(W[what.slice(4)] || 'Coming soon.'), { confirmLabel: p('OK'), hideCancel: true });
    }
    if (what === 'delivery-soon') {
      // v226: ask the server again first, in case the page loaded before it answered
      return (async () => { rideLoaded = false; await loadRideCountries(); drawTiles(); if (sendHere()) return window.homeGo('delivery'); return soonDelivery(); })();
    }
    if (what === 'delivery-soon-say') { // v225: Delivery is being built; the lane shows it is on the way
      return confirmDialog(p(servicesOff.includes('delivery') ? 'Delivery is coming soon.' : 'Delivery is not open where you are yet. It will show here as soon as couriers can take deliveries.'), { confirmLabel: p('OK'), hideCancel: true });
    }
    if (what === 'rides-soon') {
      if (servicesOff.includes('rides')) return confirmDialog(p('Rides are coming soon.'), { confirmLabel: p('OK'), hideCancel: true }); // v227
      const w = soonPlace();
      return confirmDialog(`${p('Rides are not open')}${w ? ' ' + p('in') + ' ' + w : ''} ${p('yet. They will show here as soon as drivers can take riders.')}`, { confirmLabel: p('OK'), hideCancel: true });
    }
    if (what === 'rides') {
      if (!u) { showToast(p('Sign in to book a ride')); return showAuth('login'); }
      if (u.role === 'admin') return openMySection('rides'); // v227: the team opens Admin → Rides
      if (u.role === 'provider') { if (typeof goToProviderDashboard === 'function') return goToProviderDashboard('rides'); return; }
      return goToCustomerDashboard('rides');
    }
    if (what === 'market' || what === 'rentals') {
      const tab = what === 'rentals' ? 'rentals' : 'browse';
      if (u && (u.role === 'customer' || u.role === 'provider')) return openMarket(tab);
      openPublicMarket();
      if (tab === 'rentals') setTimeout(() => { try { marketTab('rentals'); } catch (x) {} }, 300);
    }
  };

  // ── "See exactly what we check" ──
  window.homeToggleFaq = function () {
    const list = $('homepage-faq-list'), b = $('faq-more'); if (!list || !b) return;
    const all = list.classList.toggle('is-all');
    b.setAttribute('aria-expanded', String(all));
    b.textContent = t(all ? 'faq_fewer' : 'faq_more');
    if (!all) b.scrollIntoView({ block: 'nearest' });
  };
  window.homeToggleChecks = function () {
    const sec = $('checks-section'), btn = $('how-more'); if (!sec || !btn) return;
    const open = sec.hidden;
    sec.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) sec.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  };

  // ── pros near you: hidden when there are none, unless someone searched ──
  let searched = false;
  function markProviders() {
    const sec = $('providers-section'), grid = $('providers-grid'); if (!sec || !grid) return;
    const none = !grid.querySelector('.provider-card');
    sec.classList.toggle('home-empty', (none && !searched) || (isCustomer() && !searched));
  }
  ['filterCat', 'composerSubmit', 'handleSearch', 'runSearch', 'searchProviders'].forEach(name => {
    const f = window[name];
    if (typeof f !== 'function' || f.__home) return;
    const w = function () { searched = true; const r = f.apply(this, arguments); setTimeout(markProviders, 0); return r; };
    w.__home = true; window[name] = w;
  });
  { const f = window.renderProviders; if (typeof f === 'function' && !f.__home) { const w = function () { const r = f.apply(this, arguments); markProviders(); return r; }; w.__home = true; window.renderProviders = w; } }

  // ── the signed-in customer's home ──
  function greeting() {
    const h = new Date().getHours();
    const g = h < 12 ? p('Good morning') : h < 18 ? p('Good afternoon') : p('Good evening');
    const n = (AUTH.user && AUTH.user.name ? AUTH.user.name.split(' ')[0] : '');
    return n ? `${g}, ${n}` : g;
  }
  const CHEV = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M7 4l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function whenText(b) {
    if (!b.jobDate) return '';
    try { return typeof jobWhenText === 'function' ? jobWhenText(b.jobDate, b.jobTime) : [b.jobDate, b.jobTime].filter(Boolean).join(' '); } catch (x) { return b.jobDate; }
  }
  function nextBooking(list) {
    const live = list.filter(b => b.status === 'active' || b.status === 'confirmed');
    if (!live.length) return null;
    const rank = (b) => (b.onMyWayAt && !b.arrivedAt ? 0 : b.arrivedAt ? 1 : b.status === 'active' ? 2 : 3);
    return live.slice().sort((a, b) => rank(a) - rank(b) || String(a.jobDate || '9').localeCompare(String(b.jobDate || '9')))[0];
  }
  function nextCardHTML(b) {
    if (!b) return '';
    const onWay = b.onMyWayAt && !b.arrivedAt;
    const state = onWay ? p('On the way') : b.arrivedAt ? p('The pro has arrived') : b.status === 'active' ? p('Happening now') : p('Booked');
    const when = whenText(b);
    const go = `goToCustomerDashboard('bookings')`;
    return `<section class="me-next" aria-label="${e(p('Your next booking'))}">
      <div class="me-next-top"><span class="me-next-label">${e(p('Your next booking'))}</span>${b.bookingNumber ? `<span class="me-next-no">#${e(b.bookingNumber)}</span>` : ''}</div>
      <div><div class="me-next-what">${e(b.service || '')}</div><div class="me-next-who">${e([b.pro, when].filter(Boolean).join(' · '))}</div></div>
      <div class="me-next-state"><span class="me-next-dot" aria-hidden="true"></span><span><b>${e(state)}</b></span></div>
      <div class="me-next-btns">
        ${onWay ? `<button type="button" class="me-btn-gold" onclick="openTripTracking(${e(JSON.stringify(b.id))})">${e(p('Track on the map'))}</button>` : `<button type="button" class="me-btn-gold" onclick="${go}">${e(p('Open booking'))}</button>`}
        <button type="button" class="me-btn-line" onclick="goToCustomerDashboard('messages')">${e(p('Message'))}</button>
      </div>
    </section>`;
  }
  function needsYou(list) {
    const raw = (id) => (typeof RAW_CONTRACTS === 'object' && RAW_CONTRACTS ? RAW_CONTRACTS[id] : null) || {};
    const rows = [];
    for (const b of list) {
      if (b.status === 'pending_agreement' && raw(b.id).waitingOn === 'customer') rows.push([b, p('The pro is waiting for your answer'), 'warn']);
      else if (b.status === 'awaiting_payment') rows.push([b, p('Waiting for your payment'), 'warn']);
      else if (b.status === 'active' && b.workDoneAt) rows.push([b, p('The pro says the work is done: check it and confirm'), 'warn']);
      else if (b.status === 'completed' && !b.reviewed) rows.push([b, p('Done: leave a review'), 'ok']);
      if (rows.length >= 3) break;
    }
    if (!rows.length) return '';
    return `<section aria-labelledby="me-needs-h"><div class="me-h"><h2 id="me-needs-h">${e(p('Needs you'))}</h2><button type="button" onclick="goToCustomerDashboard('bookings')">${e(p('All bookings'))}</button></div>
      <div class="me-list">${rows.map(([b, say, kind]) => `<button type="button" class="me-row" onclick="goToCustomerDashboard('bookings')"><span><span class="me-row-t">${e(b.service || '')}</span><span class="me-row-s ${kind}">${e(say)}</span></span>${CHEV}</button>`).join('')}</div></section>`;
  }
  function helpHTML() {
    return `<div class="me-help"><span>${e(p('Stuck on something?'))}</span>${typeof openHelpVideos === 'function' ? `<button type="button" onclick="openHelpVideos()">${e(p('Help videos'))}</button>` : ''}${typeof toggleSupportChat === 'function' ? `<button type="button" onclick="toggleSupportChat()">${e(p('Chat with us'))}</button>` : ''}</div>`;
  }
  async function drawMe() {
    if (!isCustomer()) return;
    // Next booking: right under the search. "Needs you" and help: under the tiles (the old welcome banner's place).
    const below = $('customer-welcome-banner'); if (below) { below.style.display = 'block'; below.innerHTML = ''; }
    let slot = $('me-slot');
    if (!slot) { const comp = document.querySelector('#screen-home .hero-copy .composer'); if (!comp) return; comp.insertAdjacentHTML('afterend', '<div id="me-slot"></div>'); slot = $('me-slot'); }
    const hello = $('home-hello'); if (hello) { hello.textContent = greeting(); hello.hidden = false; }
    slot.hidden = false;
    slot.innerHTML = '<div class="me-wrap" id="me-wrap"></div>';
    if (below) below.innerHTML = `<div class="me-below" id="me-below">${helpHTML()}</div>`;
    try { if (typeof BACKEND_AVAILABLE !== 'undefined' && BACKEND_AVAILABLE && typeof loadCustomerData === 'function') await loadCustomerData(); } catch (x) {}
    if (!isCustomer() || !$('me-wrap')) return;
    const list = (typeof customerData === 'object' && customerData && customerData.bookings) || [];
    const next = nextCardHTML(nextBooking(list));
    // v224: their saved pros, to book again in one tap
    let favs = [];
    try { if (typeof BACKEND_AVAILABLE !== 'undefined' && BACKEND_AVAILABLE) favs = (await apiFetch('GET', '/favorites/mine')).providers || []; } catch (x) { favs = []; }
    const favHTML = favs.length ? `<section class="me-favs" aria-labelledby="me-favs-h"><div class="me-favs-head"><h2 id="me-favs-h">${e(p('Your favourite pros'))}</h2><button type="button" class="me-link" onclick="homeGo('favs')">${e(p('See all'))}</button></div>
      <ul class="me-favs-list">${favs.slice(0, 4).map(f => `<li class="me-fav"><button type="button" class="me-fav-who" onclick="openProQuickView(${jsArg(f.id)})">${f.profilePhotoUrl ? `<img src="${e(f.profilePhotoUrl)}" alt="" width="44" height="44"/>` : `<span class="me-fav-ini" aria-hidden="true">${e(String(f.name || '?').trim().charAt(0).toUpperCase())}</span>`}<span><strong>${e(f.name || '')}</strong><span>${e(tr(f.category || ''))}</span></span></button><button type="button" class="btn-sm btn-sm-primary" onclick="openBooking(${jsArg(f.id)})">${e(p('Book again'))}</button></li>`).join('')}</ul></section>` : '';
    const setIf = (el, h) => { if (el && el.__html !== h) { el.innerHTML = h; el.__html = h; } }; // v223: same reason as the tiles
    setIf($('me-wrap'), next); $('me-wrap').hidden = !next;
    if ($('me-below')) setIf($('me-below'), needsYou(list) + favHTML + helpHTML());
  }
  function applyMode() {
    const me = isCustomer();
    document.body.classList.toggle('home-me', me && $('screen-home') && $('screen-home').classList.contains('active'));
    const hello = $('home-hello'); if (hello && !me) hello.hidden = true;
    const slot = $('me-slot'); if (slot && !me) { slot.hidden = true; slot.innerHTML = ''; }
    if (!me && $('me-below')) { const b = $('customer-welcome-banner'); if (b) { b.innerHTML = ''; b.style.display = 'none'; } }
    drawTiles();
    markProviders();
    if (typeof window.mtabHome === 'function') window.mtabHome(me && $('screen-home').classList.contains('active'));
  }
  { const f = window.goHome; if (typeof f === 'function' && !f.__home) {
    const w = function () {
      const r = f.apply(this, arguments);
      searched = false;
      applyMode();
      if (isCustomer()) drawMe();
      // v229: ask the server again each time the home page is opened, so a service the team
      // switched on or off shows at once, without reloading the page
      rideLoaded = false; loadRideCountries().then(drawTiles);
      return r;
    };
    w.__home = true; window.goHome = w;
  } }
  // Leaving the home page takes the signed-in look off; the language switch redraws the tiles.
  { const f = window.showScreen; if (typeof f === 'function' && !f.__home) { const w = function (id) { const r = f.apply(this, arguments); if (id !== 'screen-home') document.body.classList.remove('home-me'); return r; }; w.__home = true; window.showScreen = w; } }
  { const f = window.setLanguage; if (typeof f === 'function' && !f.__home) { const w = function () { const r = f.apply(this, arguments); try { drawTiles(); if (isCustomer() && document.body.classList.contains('home-me')) drawMe(); } catch (x) {} return r; }; w.__home = true; window.setLanguage = w; } }

  // v229: also when the app comes back to the screen (a phone unlocked, a tab switched back to)
  window.homeRefreshServices = () => { rideLoaded = false; return loadRideCountries().then(drawTiles); };
  document.addEventListener('visibilitychange', () => { const h = $('screen-home'); if (!document.hidden && h && h.classList.contains('active')) window.homeRefreshServices(); });
  // First paint: the tiles, then the right mode once the session is known.
  drawTiles();
  loadRideCountries().then(drawTiles);
  let tries = 0;
  (function settle() {
    tries++;
    const home = $('screen-home');
    if (home && home.classList.contains('active')) {
      if (!rideLoaded) loadRideCountries().then(drawTiles); // v223: until the server has answered
      applyMode();
      if (isCustomer() && !$('me-wrap')) drawMe();
    }
    if (tries < 20) setTimeout(settle, 500);
    else if (!rideLoaded && tries < 140) setTimeout(settle, 2000); // v229: keep asking (up to about 4 minutes) until the server answers
  })();
})();
