/* v212: ADS WITH A PICTURE OR A SHORT VIDEO

   Visitors: "From businesses near you" on the home page and in the Market.
   One ad at a time, with arrows; nothing turns by itself. Each ad is marked
   "Sponsored" and has an ⓘ button ("About this ad", with "Report this ad").
   Videos start with the sound off and wait for a tap on mobile data, so
   nobody's airtime is spent on an ad they did not choose to watch. They
   play by themselves only on Wi-Fi or a computer, while on screen, and
   never for someone who asked their device for less motion.

   Admins: Advertising gets "+ New ad" (for a business that asked by phone or
   in person), and every ad's details get "Picture or video": add, replace or
   remove one, choose what the button says and which pages it shows on. The
   browser checks the file first (type, size, length) and takes a cover
   picture from the video; the server checks again before keeping it. */
(function () {
  const e = (x) => (typeof escapeHtml === 'function' ? escapeHtml(x) : String(x == null ? '' : x));
  const t = (x) => (typeof tr === 'function' ? tr(x) : x);
  const j = (x) => (typeof jsArg === 'function' ? jsArg(x) : JSON.stringify(String(x)));

  try {
    const ES = {
      'From businesses near you': 'De negocios cerca de ti', 'Ad': 'Anuncio', 'of': 'de', 'Video ad from': 'Anuncio en video de', 'Captions': 'Subtítulos',
      'Play the video': 'Reproducir el video', 'Turn the sound on': 'Activar el sonido', 'Turn the sound off': 'Quitar el sonido',
      'Why this ad?': '¿Por qué este anuncio?', 'Previous ad': 'Anuncio anterior', 'Next ad': 'Anuncio siguiente',
      'To save your data, videos wait for you to press play.': 'Para ahorrar tus datos, los videos esperan a que pulses reproducir.',
      'Advertise your business here': 'Anuncia tu negocio aquí', 'Report this ad': 'Reportar este anuncio',
      'It is shown to people in or near': 'Se muestra a personas en o cerca de', 'It is shown to everyone on Trothen.': 'Se muestra a todos en Trothen.',
      'Why you see this ad': 'Por qué ves este anuncio', 'This is a paid ad from': 'Este es un anuncio pagado de',
      'A person on the Trothen team checks every ad before it shows. Trothen does not use what you do on other websites to choose ads.': 'Una persona del equipo de Trothen revisa cada anuncio antes de que se muestre. Trothen no usa lo que haces en otros sitios web para elegir anuncios.',
      'What is wrong with it?': '¿Qué tiene de malo?', 'Misleading or false': 'Engañoso o falso', 'Offensive': 'Ofensivo', 'Looks like a scam': 'Parece una estafa', 'Something else': 'Otra cosa',
      'Anything else we should know?': '¿Algo más que debamos saber?', 'Send report': 'Enviar reporte', 'Thank you. The Trothen team will look at this ad.': 'Gracias. El equipo de Trothen revisará este anuncio.',
      'Could not send the report': 'No se pudo enviar el reporte', 'About this ad': 'Acerca de este anuncio', 'Advertise with Trothen': 'Anuncia con Trothen', 'Sponsored': 'Patrocinado',
      'Videos wait for you to press play, to save your data.': 'Para ahorrar tus datos, los videos esperan a que pulses reproducir.', 'Learn more': 'Más información', 'Visit store': 'Visitar la tienda', 'Call now': 'Llamar ahora', 'Book now': 'Reservar ahora', 'Shop now': 'Comprar ahora', 'See this pro': 'Ver a este profesional',
    };
    if (typeof ES_TEXT === 'object') for (const k of Object.keys(ES)) if (!(k in ES_TEXT)) ES_TEXT[k] = ES[k]; // never change a word the app already translates
  } catch (x) {}

  const css = document.createElement('style');
  css.textContent = `
    .spn { margin: 22px auto 10px; max-width: 760px; padding: 0 16px; container-type: inline-size; }
    .spn-head { display:flex; justify-content:space-between; align-items:center; gap:12px; margin-bottom:12px; }
    .spn-head h2 { margin:0; font-family:var(--font-display); font-weight:700; font-size:22px; line-height:1.2; color:var(--navy); }
    .spn-pager { display:flex; align-items:center; gap:6px; }
    .spn-count { font-size:13.5px; color:var(--slate); margin-right:4px; font-variant-numeric:tabular-nums; white-space:nowrap; }
    .spn-arrow { width:40px; height:40px; border-radius:50%; border:1px solid var(--border); background:var(--card); color:var(--navy); display:flex; align-items:center; justify-content:center; cursor:pointer; padding:0; }
    .spn-arrow:hover { border-color:var(--navy); }
    .spn-card { background:var(--card); border:1px solid var(--border); border-radius:16px; overflow:hidden; box-shadow:0 1px 2px rgba(15,38,64,.05), 0 10px 28px -12px rgba(15,38,64,.18); }
    .spn-top { display:flex; align-items:center; gap:12px; padding:12px 10px 12px 16px; }
    .spn-logo { width:40px; height:40px; border-radius:50%; flex-shrink:0; background:#0F2640; color:#F2C230; display:flex; align-items:center; justify-content:center; font-family:var(--font-display); font-weight:700; font-size:19px; line-height:1; }
    .spn-logo.is-img { border-radius:10px; background:#fff; border:1px solid var(--border); overflow:hidden; }
    .spn-logo.is-img img { width:100%; height:100%; object-fit:contain; display:block; }
    .spn-logo.is-trothen { border:none; background:#0F2640; }
    .spn-logo.is-trothen img { object-fit:cover; }
    .spn-id { flex:1; min-width:0; line-height:1.3; }
    .spn-name { display:block; font-weight:700; font-size:15.5px; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .spn-meta { display:block; font-size:13px; color:var(--slate); }
    .spn-meta b { font-weight:600; color:var(--text); }
    .spn-info { width:44px; height:44px; border-radius:50%; border:none; background:transparent; color:var(--slate); display:flex; align-items:center; justify-content:center; cursor:pointer; flex-shrink:0; }
    .spn-info:hover { background:rgba(15,38,64,.06); color:var(--navy); }
    .spn-media { position:relative; width:100%; aspect-ratio:16/9; background:#0F2640; }
    .spn-media img, .spn-media video { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:block; background:#0F2640; }
    .spn-media video[controls] { object-fit:contain; }
    .spn-play { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:72px; height:72px; border-radius:50%; border:none; background:rgba(255,255,255,.94); color:#0F2640; display:flex; align-items:center; justify-content:center; cursor:pointer; box-shadow:0 6px 24px rgba(0,0,0,.28); transition:transform .15s ease; }
    .spn-play:hover { transform:translate(-50%,-50%) scale(1.06); }
    .spn-play:focus-visible, .spn-sound:focus-visible, .spn-arrow:focus-visible, .spn-info:focus-visible, .spn-cta:focus-visible, .spn-under button:focus-visible { outline:3px solid #F2C230; outline-offset:2px; }
    .spn-sound { position:absolute; right:12px; bottom:12px; width:44px; height:44px; border-radius:22px; border:none; background:rgba(0,0,0,.58); color:#fff; display:flex; align-items:center; justify-content:center; cursor:pointer; }
    .spn-media.is-on .spn-len { display:none; }
    .spn-len { position:absolute; left:12px; bottom:12px; background:rgba(0,0,0,.58); color:#fff; font-size:12.5px; font-weight:600; padding:4px 9px; border-radius:999px; pointer-events:none; font-variant-numeric:tabular-nums; }
    .spn-foot { display:flex; align-items:center; gap:18px; padding:16px 16px 18px; border-top:1px solid var(--border); }
    .spn-copy { flex:1; min-width:0; }
    .spn-title { font-family:var(--font-display); font-weight:700; font-size:21px; line-height:1.2; color:var(--navy); overflow-wrap:anywhere; }
    .spn-text { font-size:15px; line-height:1.45; color:var(--text); margin-top:4px; overflow-wrap:anywhere; }
    .spn-copy > .spn-text:first-child { margin-top:0; }
    .spn-cta { flex-shrink:0; min-height:48px; padding:0 24px; border:none; border-radius:10px; background:#1D5FA8; color:#fff; font:inherit; font-weight:700; font-size:16px; cursor:pointer; white-space:nowrap; }
    .spn-cta:hover { background:#174E8C; }
    @container (max-width: 520px) { .spn-foot { flex-direction:column; align-items:stretch; gap:14px; } .spn-cta { width:100%; } .spn-head h2 { font-size:20px; } }
    @supports not (container-type: inline-size) { @media (max-width: 560px) { .spn-foot { flex-direction:column; align-items:stretch; gap:14px; } .spn-cta { width:100%; } } }
    .spn-under { display:flex; justify-content:space-between; align-items:center; gap:8px 16px; flex-wrap:wrap; margin-top:8px; font-size:13px; color:var(--slate); }
    .spn-under button { background:none; border:none; padding:10px 0; margin-left:auto; color:var(--teal); font:inherit; font-weight:600; cursor:pointer; }
    .spn-under button:hover { text-decoration:underline; }
    .spn-preview { pointer-events:none; max-width:440px; margin:0 auto; }
    .spn-preview .spn-card { box-shadow:none; }
    @media (prefers-reduced-motion: reduce) { .spn-play { transition:none; } }
    html.dark .spn-head h2, html.dark .spn-name, html.dark .spn-title, html.dark .spn-meta b { color:#E6EDF5; }
    html.dark .spn-count, html.dark .spn-meta, html.dark .spn-under, html.dark .spn-info { color:#B7C7D8; }
    html.dark .spn-text { color:#D3DEEA; }
    html.dark .spn-card { background:#12263D; border-color:#24405E; box-shadow:none; }
    html.dark .spn-foot { border-top-color:#24405E; }
    html.dark .spn-arrow { background:transparent; border-color:#24405E; color:#E6EDF5; }
    html.dark .spn-logo:not(.is-img) { background:#F2C230; color:#0F2640; }
    html.dark .spn-under button { color:#8CC0F5; }
    .admedia-box { margin-top:12px; padding:12px; border:1px solid var(--border); border-radius:10px; background:var(--card); }
    .admedia-row { display:flex; gap:14px; flex-wrap:wrap; align-items:flex-start; }
    .admedia-prev { width:260px; max-width:100%; aspect-ratio:16/9; border-radius:8px; background:#1B3553; object-fit:cover; }
    .admedia-checks { list-style:none; margin:10px 0 0; padding:0; font-size:13.5px; line-height:1.7; }
    .admedia-bar { height:8px; border-radius:4px; background:var(--border); overflow:hidden; margin-top:10px; display:none; }
    .admedia-bar > div { height:8px; width:0; background:#1D5FA8; transition:width .2s; }
    @media (prefers-reduced-motion: reduce) { .admedia-bar > div { transition:none; } }
  `;
  document.head.appendChild(css);

  // ── for visitors ─────────────────────────────────────────────────────
  const SPN = {}; // per page: { ads, i, at }
  const SEEN = new Set();
  const PLAYED = new Set();
  const DONE = new Set();
  function count(id, what) { if (typeof adCount === 'function') adCount(id, what); }

  // Plays by itself only where it costs the visitor nothing they did not choose.
  function canAutoplay() {
    try {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
      const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (c && c.saveData) return false;
      if (c && c.type) return c.type === 'wifi' || c.type === 'ethernet';
      if (c && c.effectiveType && c.effectiveType !== '4g') return false;
      // No word on the connection (iPhones say nothing): a phone waits for a tap.
      return !!(window.matchMedia && window.matchMedia('(pointer: fine)').matches);
    } catch (x) { return false; }
  }
  function visitorPlace() {
    const u = (typeof AUTH !== 'undefined' && AUTH.user) || {};
    const box = document.getElementById('search-location-input');
    return { city: u.city || (box && box.value.trim()) || '', country: u.country || '' };
  }
  function secs(n) { n = Math.round(Number(n) || 0); return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); }

  async function load(placement) {
    const now = Date.now();
    const have = SPN[placement];
    if (have && now - have.at < 60000) return have.ads;
    let ads = [];
    // Before the app has reached the server there is nothing to show yet, and nothing is remembered.
    if (typeof BACKEND_AVAILABLE === 'undefined' || !BACKEND_AVAILABLE) return have ? have.ads : [];
    const p = visitorPlace();
    const q = ['placement=' + placement, p.city && 'city=' + encodeURIComponent(p.city), p.country && 'country=' + encodeURIComponent(p.country)].filter(Boolean).join('&');
    try { ads = ((await apiFetch('GET', '/live-ads?' + q)).ads || []).filter(a => a && a.media && a.media.url); }
    catch (x) { return have ? have.ads : []; } // a failed look-up is tried again next time
    SPN[placement] = { ads, i: have ? Math.min(have.i, Math.max(0, ads.length - 1)) : 0, at: now };
    return ads;
  }

  function mediaHTML(ad, placement) {
    const m = ad.media;
    if (m.kind === 'video') {
      const auto = canAutoplay();
      return `<div class="spn-media">
        <video class="spn-video" playsinline muted preload="${m.posterUrl ? 'none' : 'metadata'}" ${m.posterUrl ? `poster="${e(m.posterUrl)}"` : ''} data-ad="${e(ad.id)}" data-auto="${auto ? '1' : ''}" aria-label="${e(t('Video ad from'))} ${e(ad.companyName)}">
          <source src="${e(m.url)}" type="${/\.webm/i.test(m.url) ? 'video/webm' : 'video/mp4'}">
          ${m.captionsUrl ? `<track kind="captions" srclang="en" label="${e(t('Captions'))}" src="${e(m.captionsUrl)}" default>` : ''}
        </video>
        <button type="button" class="spn-play" aria-label="${e(t('Play the video'))}" onclick="spnPlay(this)"><svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M10 6.5v15a1 1 0 0 0 1.5.86l12.4-7.5a1 1 0 0 0 0-1.72L11.5 5.64A1 1 0 0 0 10 6.5z" fill="currentColor"/></svg></button>
        <button type="button" class="spn-sound" aria-label="${e(t('Turn the sound on'))}" aria-pressed="false" onclick="spnSound(this)" style="display:none;">${soundIcon(true)}</button>
        ${m.durationSec ? `<span class="spn-len">${e(secs(m.durationSec))}</span>` : ''}
      </div>`;
    }
    return `<div class="spn-media"><img src="${e(m.url)}" alt="${e(m.alt || ad.displayHeadline || '')}" loading="lazy" decoding="async"></div>`;
  }
  function soundIcon(off) {
    return off
      ? '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8h3l4-3v10l-4-3H3z" fill="#fff"/><path d="M13 7l5 6M18 7l-5 6" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>'
      : '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8h3l4-3v10l-4-3H3z" fill="#fff"/><path d="M13 7c1.5 1.6 1.5 4.4 0 6M15.5 5c2.6 2.8 2.6 7.2 0 10" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>';
  }

  // v214: the logo at the top of an ad. The business's own logo if one was
  // added; on Trothen's own ads, Trothen's logo (the original, unchanged);
  // otherwise the business's first letter in Trothen's colours.
  const TROTHEN_NAME = /^\s*trothen(\s+(pro|tech group|tech|inc\.?|llc))?\s*$/i;
  function logoHTML(ad, cls) {
    const base = cls || 'spn-logo';
    if (ad.logoUrl) return `<span class="${base} is-img" aria-hidden="true"><img src="${e(ad.logoUrl)}" alt="" loading="lazy" decoding="async"></span>`;
    if (TROTHEN_NAME.test(ad.companyName || '')) return `<span class="${base} is-img is-trothen" aria-hidden="true"><img src="/img/trothen-logo.png" alt="" decoding="async"></span>`;
    return `<span class="${base}" aria-hidden="true">${e(initial(ad.companyName))}</span>`;
  }
  window.adLogoHTML = (ad, cls) => logoHTML(ad, cls);
  // The first letter of the business, in Trothen's colours, where a logo would go.
  function initial(name) { const m = String(name || '').trim().match(/[\p{L}\p{N}]/u); return m ? m[0].toUpperCase() : '·'; }
  const ICON_INFO = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 9v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="10" cy="6.2" r="1.1" fill="currentColor"/></svg>';
  const ICON_PREV = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M11 4L6 9l5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_NEXT = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M7 4l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function ctaOf(ad) { return ad.ctaLabel || (ad.displayLink ? 'Learn more' : ad.providerId ? 'See this pro' : ''); }

  // One ad as visitors see it. With preview set, nothing is counted and the
  // buttons do nothing (the admin's "how it looks" window).
  function cardHTML(ad, placement, preview) {
    const cta = ctaOf(ad);
    const ctaBtn = !cta ? '' : preview ? `<button type="button" class="spn-cta" tabindex="-1">${e(t(cta))}</button>`
      : ad.displayLink ? `<button type="button" class="spn-cta" data-ad-link="${e(ad.displayLink)}" onclick="adCount(${j(ad.id)},'click');openAdLink(this)">${e(t(cta))}</button>`
      : ad.providerId ? `<button type="button" class="spn-cta" onclick="adCount(${j(ad.id)},'click');openProQuickView(${j(ad.providerId)})">${e(t(cta))}</button>` : '';
    // The business name is already at the top, so a headline that only repeats it is not shown twice.
    const title = ad.displayHeadline && ad.displayHeadline !== ad.companyName ? `<div class="spn-title">${e(ad.displayHeadline)}</div>` : '';
    const text = ad.displaySubtext ? `<div class="spn-text">${e(ad.displaySubtext)}</div>` : '';
    const foot = title || text || ctaBtn ? `<div class="spn-foot"><div class="spn-copy">${title}${text}</div>${ctaBtn}</div>` : '';
    return `<article class="spn-card" data-ad="${e(ad.id)}">
        <div class="spn-top">
          ${logoHTML(ad)}
          <div class="spn-id"><span class="spn-name">${e(ad.companyName)}</span><span class="spn-meta"><b>${e(t('Sponsored'))}</b>${ad.targetCity ? ' · ' + e(ad.targetCity) : ''}</span></div>
          <button type="button" class="spn-info" aria-label="${e(t('About this ad'))}" ${preview ? 'tabindex="-1"' : `onclick="spnWhy(${j(placement)})"`}>${ICON_INFO}</button>
        </div>
        ${mediaHTML(ad, placement)}
        ${foot}
      </article>`;
  }
  window.adCardPreviewHTML = (ad) => `<div class="spn spn-preview">${cardHTML(ad, 'preview', true)}</div>`;

  function draw(slot) {
    const placement = slot.dataset.placement;
    const st = SPN[placement];
    if (!st || !st.ads.length) { slot.innerHTML = ''; slot.style.display = 'none'; return; }
    slot.style.display = '';
    const ad = st.ads[st.i];
    const total = st.ads.length;
    const hid = 'spn-h-' + placement;
    const pager = total > 1 ? `<div class="spn-pager"><span class="spn-count">${st.i + 1} ${e(t('of'))} ${total}</span><button type="button" class="spn-arrow" aria-label="${e(t('Previous ad'))}" onclick="spnGo(${j(placement)},-1)">${ICON_PREV}</button><button type="button" class="spn-arrow" aria-label="${e(t('Next ad'))}" onclick="spnGo(${j(placement)},1)">${ICON_NEXT}</button></div>` : '';
    const note = ad.media.kind === 'video' && !canAutoplay() ? `<span class="spn-note">${e(t('Videos wait for you to press play, to save your data.'))}</span>` : '';
    slot.innerHTML = `<section class="spn" aria-labelledby="${hid}">
      <div class="spn-head"><h2 id="${hid}">${e(t('From businesses near you'))}</h2>${pager}</div>
      ${cardHTML(ad, placement, false)}
      <div class="spn-under">${note}<button type="button" onclick="openAdvertiseForm()">${e(t('Advertise with Trothen'))}</button></div>
    </section>`;
    wire(slot, ad);
  }

  let IO = null;
  function observer() {
    if (IO || typeof IntersectionObserver !== 'function') return IO;
    const timers = new WeakMap();
    IO = new IntersectionObserver((entries) => {
      for (const en of entries) {
        const card = en.target, id = card.dataset.ad, vid = card.querySelector('video.spn-video');
        if (en.isIntersecting && en.intersectionRatio >= 0.5) {
          if (!SEEN.has(id) && !timers.get(card)) timers.set(card, setTimeout(() => { if (!document.hidden) { SEEN.add(id); count(id, 'seen'); } timers.delete(card); }, 1000));
          if (vid && vid.dataset.auto === '1' && vid.paused && !vid.dataset.user && !vid.ended) { vid.play().catch(() => {}); }
        } else {
          const tm = timers.get(card); if (tm) { clearTimeout(tm); timers.delete(card); }
          if (vid && !vid.paused) vid.pause();
        }
      }
    }, { threshold: [0, 0.5] });
    return IO;
  }
  function wire(slot, ad) {
    const card = slot.querySelector('.spn-card');
    const io = observer();
    if (io && card) io.observe(card);
    else if (card && !SEEN.has(ad.id)) { SEEN.add(ad.id); count(ad.id, 'seen'); }
    const vid = slot.querySelector('video.spn-video');
    if (!vid) return;
    const play = slot.querySelector('.spn-play'), sound = slot.querySelector('.spn-sound');
    // v214: once the video has played, or the phone's own controls are showing,
    // the length label is hidden: the phone shows its own timer in that corner.
    const on = () => { const m = vid.closest('.spn-media'); if (m) m.classList.add('is-on'); };
    vid.addEventListener('play', () => { on(); if (play) play.style.display = 'none'; if (sound && !vid.controls) sound.style.display = ''; if (!PLAYED.has(ad.id)) { PLAYED.add(ad.id); count(ad.id, 'play'); } });
    vid.addEventListener('pause', () => { if (play && !vid.controls) play.style.display = ''; });
    vid.addEventListener('ended', () => { if (!DONE.has(ad.id)) { DONE.add(ad.id); count(ad.id, 'complete'); } if (play && !vid.controls) play.style.display = ''; });
    vid.addEventListener('click', () => { if (!vid.controls) { on(); vid.dataset.user = '1'; vid.muted = false; vid.controls = true; if (sound) sound.style.display = 'none'; if (play) play.style.display = 'none'; if (vid.paused) vid.play().catch(() => {}); } });
  }
  window.spnPlay = function (btn) {
    const vid = btn.parentElement.querySelector('video'); if (!vid) return;
    vid.dataset.user = '1'; vid.controls = true; btn.style.display = 'none';
    const m = btn.closest('.spn-media'); if (m) m.classList.add('is-on');
    const s = btn.parentElement.querySelector('.spn-sound'); if (s) s.style.display = 'none';
    vid.play().catch(() => { btn.style.display = ''; });
  };
  window.spnSound = function (btn) {
    const vid = btn.parentElement.querySelector('video'); if (!vid) return;
    vid.muted = !vid.muted; vid.dataset.user = '1';
    btn.setAttribute('aria-pressed', vid.muted ? 'false' : 'true');
    btn.setAttribute('aria-label', t(vid.muted ? 'Turn the sound on' : 'Turn the sound off'));
    btn.innerHTML = soundIcon(vid.muted);
  };
  window.spnGo = function (placement, step) {
    const st = SPN[placement]; if (!st || !st.ads.length) return;
    st.i = (st.i + step + st.ads.length) % st.ads.length;
    document.querySelectorAll(`.sponsored-slot[data-placement="${placement}"]`).forEach(draw);
  };
  window.spnWhy = function (placement) {
    const st = SPN[placement]; if (!st) return; const ad = st.ads[st.i]; if (!ad) return;
    const where = ad.targetCity ? `${t('It is shown to people in or near')} ${e(ad.targetCity)}.` : e(t('It is shown to everyone on Trothen.'));
    v105Overlay('spn-why-overlay', `<div class="modal-header"><button class="modal-close" onclick="v105Close('spn-why-overlay')" aria-label="${e(t('Close'))}">✕</button><h3>${e(t('About this ad'))}</h3></div>
      <div class="modal-body" style="font-size:15px;line-height:1.6;">
        <p>${e(t('This is a paid ad from'))} <strong>${e(ad.companyName)}</strong>. ${where}</p>
        <p>${e(t('A person on the Trothen team checks every ad before it shows. Trothen does not use what you do on other websites to choose ads.'))}</p>
      </div>
      <div class="modal-footer" style="display:flex;gap:10px;"><button class="btn-sm btn-sm-outline" style="flex:1;min-height:48px;" onclick="v105Close('spn-why-overlay');spnReport(${j(placement)})">${e(t('Report this ad'))}</button><button class="confirm-btn" style="flex:1;" onclick="v105Close('spn-why-overlay')">${e(t('OK'))}</button></div>`, 460);
  };
  window.spnReport = function (placement) {
    const st = SPN[placement]; if (!st) return; const ad = st.ads[st.i]; if (!ad) return;
    const opts = [['misleading', 'Misleading or false'], ['offensive', 'Offensive'], ['scam', 'Looks like a scam'], ['other', 'Something else']];
    v105Overlay('spn-report-overlay', `<div class="modal-header"><button class="modal-close" onclick="v105Close('spn-report-overlay')" aria-label="${e(t('Close'))}">✕</button><h3>${e(t('Report this ad'))}</h3><p>${e(ad.displayHeadline)}</p></div>
      <div class="modal-body">
        <fieldset style="border:none;padding:0;margin:0;"><legend class="form-label">${e(t('What is wrong with it?'))}</legend>
        ${opts.map(([k, l], n) => `<label style="display:flex;align-items:center;gap:10px;min-height:44px;"><input type="radio" name="spn-reason" value="${k}" ${n === 0 ? 'checked' : ''}>${e(t(l))}</label>`).join('')}</fieldset>
        <div class="form-group"><label class="form-label" for="spn-note">${e(t('Anything else we should know?'))} <small style="font-weight:400;color:var(--slate);">${e(t('optional'))}</small></label><textarea class="form-input" id="spn-note" rows="2" maxlength="300"></textarea></div>
      </div>
      <div class="modal-footer"><button class="confirm-btn" onclick="spnSendReport(${j(ad.id)})">${e(t('Send report'))}</button></div>`, 460);
  };
  window.spnSendReport = async function (id) {
    const r = document.querySelector('input[name="spn-reason"]:checked');
    const note = (document.getElementById('spn-note') || {}).value || '';
    try { await apiFetch('POST', '/live-ads/' + encodeURIComponent(id) + '/report', { reason: r ? r.value : 'other', note }); v105Close('spn-report-overlay'); showToast(t('Thank you. The Trothen team will look at this ad.')); }
    catch (x) { showToast(x.message || t('Could not send the report')); }
  };

  async function fill() {
    const slots = [...document.querySelectorAll('.sponsored-slot')];
    const places = [...new Set(slots.map(s => s.dataset.placement).filter(Boolean))];
    for (const p of places) { await load(p); }
    slots.forEach(draw);
  }
  window.fillSponsoredSlots = fill;

  // When to draw: with the home page's Featured slides, and whenever the Market opens.
  if (typeof loadFeaturedCarousel === 'function') {
    const base = loadFeaturedCarousel;
    loadFeaturedCarousel = async function () { const r = await base.apply(this, arguments); try { fill(); } catch (x) {} return r; };
  }
  for (const fn of ['marketTab', 'openPublicMarket', 'selectCustomerSection', 'selectProviderSection']) {
    const base = window[fn];
    if (typeof base !== 'function') continue;
    window[fn] = function (key) { const r = base.apply(this, arguments); if (fn.startsWith('market') || fn === 'openPublicMarket' || key === 'market') setTimeout(() => { try { fill(); } catch (x) {} }, 50); return r; };
  }
  // The page may have finished starting before this file arrived: fill the
  // slots now, or as soon as the app has reached the server.
  (function firstFill(n) {
    if (typeof BACKEND_AVAILABLE !== 'undefined' && BACKEND_AVAILABLE) { try { fill(); } catch (x) {} return; }
    if (n < 20) setTimeout(() => firstFill(n + 1), 1000);
  })(0);
  // A change of language redraws the words.
  if (typeof setLanguage === 'function') {
    const base = setLanguage;
    setLanguage = function () { const r = base.apply(this, arguments); try { document.querySelectorAll('.sponsored-slot').forEach(draw); } catch (x) {} return r; };
  }

  // ── for admins ───────────────────────────────────────────────────────
  const LIM = { imageBytes: 5 * 1024 * 1024, videoBytes: 25 * 1024 * 1024, posterBytes: 2 * 1024 * 1024, minSec: 6, maxSec: 30, minWidth: 640 };
  const CTAS = ['Learn more', 'Visit store', 'Call now', 'Book now', 'Shop now', 'See this pro'];
  const mb = (n) => (n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  const fileUrl = (f) => '/uploads/ads/' + encodeURIComponent(f);

  window.adMediaDetailsHTML = function (i) {
    const m = i.media;
    const places = Array.isArray(i.placements) && i.placements.length ? i.placements : ['home'];
    const prev = !m ? '' : m.kind === 'video'
      ? `<video class="admedia-prev" controls playsinline preload="metadata" ${m.posterFile ? `poster="${e(fileUrl(m.posterFile))}"` : ''} src="${e(fileUrl(m.file))}" aria-label="Video for this ad">${m.captionsFile ? `<track kind="captions" srclang="en" label="Captions" src="${e(fileUrl(m.captionsFile))}">` : ''}</video>`
      : `<img class="admedia-prev" src="${e(fileUrl(m.file))}" alt="${e(m.alt || '')}">`;
    const facts = !m ? '' : m.kind === 'video'
      ? `Video · ${e(secs(m.durationSec))} · ${e(mb(m.bytes || 0))}${m.width ? ' · ' + e(m.width) + ' × ' + e(m.height) : ''} · ${m.captionsFile ? 'captions' : '<span style="color:#8C6423;">no captions</span>'}${m.fastStart === false ? ' · <span style="color:#8C6423;">starts slowly on phones: export with "fast start" / "web optimised"</span>' : ''}`
      : `Picture · ${e(mb(m.bytes || 0))} · described as "${e(m.alt || '')}"`;
    const stats = m && m.kind === 'video' ? `<div style="font-size:13px;color:var(--slate);margin-top:4px;">Played ${e(i.plays || 0)} · watched to the end ${e(i.completes || 0)}</div>` : '';
    const reports = i.reportCount ? `<div style="margin-top:8px;color:#8C3A23;"><strong>Reported ${e(i.reportCount)} time${i.reportCount === 1 ? '' : 's'}.</strong> ${(i.reports || []).slice(-3).reverse().map(r => e(({ misleading: 'Misleading', offensive: 'Offensive', scam: 'Scam', other: 'Other' })[r.reason] || r.reason) + (r.note ? ': "' + e(r.note) + '"' : '')).join(' · ')}</div>` : '';
    return `<div class="admedia-box">
      <div style="font-weight:700;margin-bottom:8px;">Picture or video</div>
      ${m ? `<div class="admedia-row">${prev}<div style="flex:1;min-width:200px;font-size:13.5px;line-height:1.6;">${facts}${stats}
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;"><button class="btn-sm btn-sm-outline" onclick="openAdMediaUpload(${j(i.id)})">Replace</button><button class="btn-sm btn-sm-ghost" onclick="removeAdMedia(${j(i.id)})">Remove</button></div></div></div>`
        : `<div style="font-size:13.5px;color:var(--slate);">This ad has words only, so it shows in the Featured slides. Add a picture or a short video and it shows in "From businesses near you" instead.</div><button class="btn-sm btn-sm-primary" style="margin-top:8px;" onclick="openAdMediaUpload(${j(i.id)})">Add a picture or video</button>`}
      ${m ? `<div style="font-size:13px;color:var(--slate);margin-top:10px;">Button: <strong>${e(i.ctaLabel || (i.displayLink ? 'Learn more' : i.providerId ? 'See this pro' : 'none'))}</strong> · Shows on: <strong>${places.map(p => p === 'home' ? 'Home page' : 'Market').join(', ')}</strong></div>` : ''}
      ${reports}
    </div>`;
  };

  // v213: "Edit the ad": the words, the link, the button and the pages, with
  // a preview of exactly what visitors will see. Works on a live ad too, so
  // a mistake can be put right without taking the ad down.
  const WEAK = /^\s*(an?\s+)?(advert|adverts|advertisement|advertisements|advertising|ad|ads|sponsored|sponsor|promo|promotion|commercial|banner|test|test ad|testing|headline|title|new ad|my ad)\s*[.!]*\s*$/i; // the same list as src/ads.js
  window.adWeakHeadline = (h) => WEAK.test(String(h || ''));
  const WEAK_MSG = 'Write what the business offers, for example "Same-day building supplies". Trothen already marks every ad "Sponsored".';

  function previewAd(i, f) {
    const h = (f.headline || '').trim();
    return { id: i.id, companyName: i.companyName, targetCity: i.targetCity || null, providerId: i.providerId || null,
      displayHeadline: h && !WEAK.test(h) ? h : i.companyName, displaySubtext: (f.sub || '').trim(), displayLink: (f.link || '').trim() || null,
      ctaLabel: f.cta || null, logoUrl: i.logo && i.logo.file ? fileUrl(i.logo.file) : null, media: i.media && i.media.file ? { kind: i.media.kind, url: fileUrl(i.media.file), posterUrl: i.media.posterFile ? fileUrl(i.media.posterFile) : null, durationSec: i.media.durationSec, alt: i.media.alt } : null };
  }
  function featuredPreviewHTML(ad) {
    const label = ad.ctaLabel || (ad.displayLink ? 'Learn more' : ad.providerId ? 'See this pro' : '');
    const by = [ad.displayHeadline === ad.companyName ? '' : ad.companyName, ad.targetCity].filter(Boolean).join(' · ');
    return `<div class="featured-slide featured-slide-ad active" style="position:relative;display:flex;opacity:1;transform:none;pointer-events:none;flex-wrap:wrap;">
      ${logoHTML(ad, 'featured-slide-avatar fs-ad-logo')}
      <div class="featured-slide-body"><div class="fs-ad-by"><span class="ad-tag">Sponsored</span>${by ? `<span>${e(by)}</span>` : ''}</div>
        <div class="featured-slide-name">${e(ad.displayHeadline)}</div>${ad.displaySubtext ? `<div class="featured-slide-sub">${e(ad.displaySubtext)}</div>` : ''}</div>
      ${label && (ad.displayLink || ad.providerId) ? `<button type="button" class="ad-cta" tabindex="-1">${e(label)}</button>` : ''}</div>`;
  }
  // Keeps a preview box in step with a form's boxes as the admin types.
  window.adWireLivePreview = function (ids, i, boxId) {
    const box = document.getElementById(boxId); if (!box || !i) return;
    const val = (id) => { const el = id && document.getElementById(id); return el ? el.value : undefined; };
    const warnEl = document.getElementById(boxId + '-warn');
    const paint = () => {
      const f = { headline: val(ids.headline), sub: val(ids.sub), link: val(ids.link), cta: val(ids.cta) };
      if (f.cta === undefined) f.cta = i.ctaLabel || '';
      const ad = previewAd(i, f);
      box.innerHTML = ad.media ? adCardPreviewHTML(ad) : featuredPreviewHTML(ad);
      box.querySelectorAll('video').forEach(v => { v.removeAttribute('src'); v.preload = 'none'; });
      if (warnEl) { const weak = WEAK.test(f.headline || ''); warnEl.textContent = weak ? WEAK_MSG : ''; warnEl.style.display = weak ? '' : 'none'; }
      const link = (f.link || '').trim();
      const nb = document.getElementById(boxId + '-nobutton');
      if (nb) nb.style.display = !link && !i.providerId ? '' : 'none';
    };
    for (const k of Object.keys(ids)) { const el = ids[k] && document.getElementById(ids[k]); if (el) { el.addEventListener('input', paint); el.addEventListener('change', paint); } }
    paint();
  };
  window.adPreviewBlock = (boxId) => `<div style="margin:4px 0 16px;"><div class="form-label" style="margin-bottom:8px;">How visitors will see it</div><div id="${boxId}" style="background:var(--offwhite);border:1px solid var(--border);border-radius:12px;padding:14px;"></div>
    <div id="${boxId}-warn" role="alert" style="display:none;margin-top:8px;font-size:13px;color:#8C3A23;font-weight:600;"></div>
    <div id="${boxId}-nobutton" style="display:none;margin-top:8px;font-size:13px;color:#8C6423;">There is no button because there is no link. Add the business's website, Facebook page or WhatsApp link (https://wa.me/231...) so people can reach it.</div></div>`;

  window.openAdEditForm = function (id) {
    const i = ((typeof adminData !== 'undefined' && adminData.advertisingInquiries) || []).find(x => x.id === id); if (!i) return;
    const hasMedia = !!(i.media && i.media.file);
    const places = Array.isArray(i.placements) && i.placements.length ? i.placements : ['home'];
    const h = i.displayHeadline && !WEAK.test(i.displayHeadline) ? i.displayHeadline : (i.displayHeadline || '');
    v105Overlay('adedit-overlay', `
      <div class="modal-header"><button class="modal-close" onclick="v105Close('adedit-overlay')" aria-label="Close">✕</button><h3>Edit the ad</h3><p>${e(i.companyName)}${i.isLive ? ' · live now: changes show straight away' : ''}</p></div>
      <div class="modal-body" style="overflow:auto;flex:1 1 auto;min-height:0;">
        ${adPreviewBlock('adedit-preview')}
        <div class="form-group"><div class="form-label">Logo <small style="font-weight:400;color:var(--slate);">optional</small></div>
          <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;">
            <span id="adedit-logo-now">${logoHTML(previewAd(i, {}))}</span>
            <input type="file" id="adedit-logo-file" accept="image/png,image/jpeg,image/webp" style="display:none" onchange="uploadAdLogo(${j(id)}, this)">
            <button type="button" class="btn-sm btn-sm-outline" id="adedit-logo-btn" style="min-height:44px;" onclick="document.getElementById('adedit-logo-file').click()">${i.logo && i.logo.file ? 'Replace the logo' : 'Upload a logo'}</button>
            ${i.logo && i.logo.file ? `<button type="button" class="btn-sm btn-sm-outline" style="min-height:44px;" onclick="removeAdLogo(${j(id)})">Remove the logo</button>` : ''}
          </div>
          <div style="font-size:12.5px;color:var(--slate);margin-top:6px;">The business's own square logo: PNG, JPEG or WebP, at least 96 × 96 pixels (400 × 400 looks best), up to 1 MB. Trothen's own ads show Trothen's logo without one. With no logo, the business's first letter is shown.</div>
        </div>
        <div class="form-group"><label class="form-label" for="adedit-headline">Headline</label><input class="form-input" id="adedit-headline" maxlength="100" value="${e(h)}" placeholder="What the business offers, e.g. Same-day building supplies"><div style="font-size:12.5px;color:var(--slate);margin-top:4px;">Say what the business offers, in a few words. The business name and "Sponsored" are shown already.</div></div>
        <div class="form-group"><label class="form-label" for="adedit-sub">Line under the headline <small style="font-weight:400;color:var(--slate);">optional</small></label><textarea class="form-input" id="adedit-sub" rows="2" maxlength="200" placeholder="e.g. Tools, cement and plumbing parts, delivered the same day in Monrovia.">${e(i.displaySubtext || '')}</textarea></div>
        <div class="form-group"><label class="form-label" for="adedit-link">Link <small style="font-weight:400;color:var(--slate);">recommended</small></label><input class="form-input" id="adedit-link" maxlength="300" placeholder="https://..." value="${e(i.displayLink || '')}"></div>
        <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-end;">
          <div class="form-group"><label class="form-label" for="adedit-cta">Button says</label><select class="form-input form-select" id="adedit-cta" style="min-width:170px;"><option value="">${i.providerId ? 'See this pro' : 'Learn more'} (default)</option>${CTAS.map(c => `<option ${i.ctaLabel === c ? 'selected' : ''}>${e(c)}</option>`).join('')}</select></div>
          ${hasMedia ? `<fieldset class="form-group" style="border:none;padding:0;margin:0;"><legend class="form-label">Shows on</legend><div style="display:flex;gap:16px;">
            <label style="display:flex;gap:8px;align-items:center;min-height:44px;"><input type="checkbox" id="adedit-home" ${places.includes('home') ? 'checked' : ''}>Home page</label>
            <label style="display:flex;gap:8px;align-items:center;min-height:44px;"><input type="checkbox" id="adedit-market" ${places.includes('market') ? 'checked' : ''}>Market</label></div></fieldset>` : ''}
        </div>
      </div>
      <div class="modal-footer"><button class="confirm-btn" id="adedit-save" onclick="saveAdEdit(${j(id)})">Save changes</button></div>`, 600);
    adWireLivePreview({ headline: 'adedit-headline', sub: 'adedit-sub', link: 'adedit-link', cta: 'adedit-cta' }, i, 'adedit-preview');
  };
  // v214: the logo is sent as soon as it is chosen, then the window reopens
  // with the preview showing it (typed changes are kept).
  async function reopenKeeping(id) {
    const keep = {}; for (const k of ['adedit-headline', 'adedit-sub', 'adedit-link', 'adedit-cta']) { const el = document.getElementById(k); if (el) keep[k] = el.value; }
    await loadAdminData(); selectAdminSection('advertising'); openAdEditForm(id);
    for (const k of Object.keys(keep)) { const el = document.getElementById(k); if (el) { el.value = keep[k]; el.dispatchEvent(new Event('input')); } }
  }
  window.uploadAdLogo = async function (id, input) {
    const f = input.files && input.files[0]; if (!f) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) { showToast('The logo must be a PNG, JPEG or WebP picture.'); input.value = ''; return; }
    if (f.size > 1024 * 1024) { showToast('A logo can be up to 1 MB.'); input.value = ''; return; }
    const btn = document.getElementById('adedit-logo-btn'); if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
    const fd = new FormData(); fd.append('logo', f);
    try {
      const r = await fetch(API_BASE + `/admin/advertising-inquiries/${encodeURIComponent(id)}/logo`, { method: 'POST', headers: AUTH.token ? { Authorization: 'Bearer ' + AUTH.token } : {}, body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Could not send the logo');
      showToast('Logo saved'); await reopenKeeping(id);
    } catch (x) { showToast(x.message || 'Could not send the logo'); if (btn) { btn.disabled = false; btn.textContent = 'Upload a logo'; } input.value = ''; }
  };
  window.removeAdLogo = async function (id) {
    try { await apiFetch('DELETE', `/admin/advertising-inquiries/${encodeURIComponent(id)}/logo`); showToast('Logo removed'); await reopenKeeping(id); }
    catch (x) { showToast(x.message || 'Could not remove the logo'); }
  };
  window.saveAdEdit = async function (id) {
    const v = (x) => ((document.getElementById(x) || {}).value || '').trim();
    const body = { displayHeadline: v('adedit-headline'), displaySubtext: v('adedit-sub'), displayLink: v('adedit-link'), ctaLabel: v('adedit-cta') || null };
    if (body.displayHeadline.length < 2) { showToast('Enter a headline'); document.getElementById('adedit-headline').focus(); return; }
    if (WEAK.test(body.displayHeadline)) { showToast(WEAK_MSG); document.getElementById('adedit-headline').focus(); return; }
    if (body.displayLink && !/^https?:\/\//i.test(body.displayLink)) { showToast('The link must start with https://'); document.getElementById('adedit-link').focus(); return; }
    const home = document.getElementById('adedit-home'), market = document.getElementById('adedit-market');
    if (home || market) {
      body.placements = [home && home.checked && 'home', market && market.checked && 'market'].filter(Boolean);
      if (!body.placements.length) { showToast('Choose at least one page: the home page or the Market'); return; }
    }
    const btn = document.getElementById('adedit-save'); if (btn) btn.disabled = true;
    try { await apiFetch('PATCH', `/admin/advertising-inquiries/${encodeURIComponent(id)}/details`, body); showToast('Saved'); v105Close('adedit-overlay'); await loadAdminData(); selectAdminSection('advertising'); }
    catch (x) { showToast(x.message || 'Could not save'); if (btn) btn.disabled = false; }
  };
  window.removeAdMedia = async function (id) {
    const ok = await confirmDialog('Remove the picture or video from this ad? The ad keeps its words and goes back to the Featured slides.', { confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    try { await apiFetch('DELETE', `/admin/advertising-inquiries/${encodeURIComponent(id)}/media`); showToast('Removed'); await loadAdminData(); selectAdminSection('advertising'); }
    catch (x) { showToast(x.message || 'Could not remove'); }
  };

  // The upload window.
  const UP = {};
  window.openAdMediaUpload = function (id) {
    const i = ((typeof adminData !== 'undefined' && adminData.advertisingInquiries) || []).find(x => x.id === id); if (!i) return;
    for (const k of Object.keys(UP)) delete UP[k];
    UP.id = id;
    v105Overlay('admedia-overlay', `
      <div class="modal-header"><button class="modal-close" onclick="v105Close('admedia-overlay')" aria-label="Close">✕</button><h3>Picture or video for this ad</h3><p>${e(i.displayHeadline || i.companyName)}</p></div>
      <div class="modal-body" style="overflow:auto;flex:1 1 auto;min-height:0;">
        <div class="form-group"><label class="form-label" for="admedia-file">Picture or video</label>
          <input class="form-input" type="file" id="admedia-file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" onchange="adMediaChosen(this.files[0])">
          <div style="font-size:12.5px;color:var(--slate);margin-top:4px;line-height:1.5;">Picture: JPEG, PNG or WebP, up to 5 MB, landscape, best at 1200 × 675.<br>Video: MP4 (H.264) or WebM, ${LIM.minSec} to ${LIM.maxSec} seconds, up to 25 MB, landscape 16:9, at least 1280 × 720 is best. Most people watch with the sound off, so put any words on screen too.</div>
        </div>
        <div id="admedia-preview"></div>
        <ul class="admedia-checks" id="admedia-checks"></ul>
        <div class="form-group" id="admedia-alt-wrap" style="display:none;"><label class="form-label" for="admedia-alt">Describe the picture in a few words</label><input class="form-input" id="admedia-alt" maxlength="200" placeholder="e.g. Cement bags and tools in the Sinkor Hardware shop"><div style="font-size:12.5px;color:var(--slate);margin-top:4px;">Read out to people who cannot see the picture.</div></div>
        <div id="admedia-video-extra" style="display:none;">
          <div class="form-group"><label class="form-label" for="admedia-poster">Cover picture <small style="font-weight:400;color:var(--slate);">optional: taken from the video if you leave it</small></label><input class="form-input" type="file" id="admedia-poster" accept="image/jpeg,image/png,image/webp"></div>
          <div class="form-group"><label class="form-label" for="admedia-captions">Captions (.vtt) <small style="font-weight:400;color:var(--slate);">recommended</small></label><input class="form-input" type="file" id="admedia-captions" accept=".vtt,text/vtt"></div>
        </div>
        <div class="admedia-bar" id="admedia-bar" role="progressbar" aria-label="Upload" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div></div></div>
      </div>
      <div class="modal-footer"><button class="confirm-btn" id="admedia-send" onclick="sendAdMedia()" disabled>Upload</button></div>`, 560);
  };

  function checks(list) {
    const ul = document.getElementById('admedia-checks'); if (!ul) return;
    ul.innerHTML = list.map(([ok, text]) => `<li><strong style="color:${ok === true ? '#1F7A55' : ok === false ? '#A0341F' : '#8C6423'};display:inline-block;min-width:74px;">${ok === true ? 'Passed' : ok === false ? 'Problem' : 'Advice'}</strong>${e(text)}</li>`).join('');
  }
  function setReady(ok) { const b = document.getElementById('admedia-send'); if (b) b.disabled = !ok; }

  window.adMediaChosen = async function (file) {
    UP.file = null; UP.poster = null; UP.meta = null; setReady(false);
    const prev = document.getElementById('admedia-preview');
    if (UP.url) { URL.revokeObjectURL(UP.url); UP.url = null; }
    if (!file) { prev.innerHTML = ''; checks([]); return; }
    const isImg = /^image\/(jpeg|png|webp)$/.test(file.type), isVid = /^video\/(mp4|webm)$/.test(file.type);
    document.getElementById('admedia-alt-wrap').style.display = isImg ? '' : 'none';
    document.getElementById('admedia-video-extra').style.display = isVid ? '' : 'none';
    if (!isImg && !isVid) {
      prev.innerHTML = '';
      return checks([[false, /quicktime|\.mov$/i.test(file.type + file.name) ? 'This is a .mov file. Export it as MP4 first (on an iPhone: Settings, Camera, Formats, Most Compatible; or share it to a video app and save as MP4).' : 'Choose a JPEG, PNG or WebP picture, or an MP4 or WebM video.']]);
    }
    UP.url = URL.createObjectURL(file);
    if (isImg) {
      const list = [[file.size <= LIM.imageBytes, `Size ${mb(file.size)} (up to 5 MB)`]];
      const img = new Image();
      img.onload = () => {
        list.push([img.naturalWidth >= 800 ? true : null, `${img.naturalWidth} × ${img.naturalHeight}${img.naturalWidth < 800 ? ': small, it may look blurred' : ''}`]);
        const r = img.naturalWidth / img.naturalHeight;
        if (r < 1.4 || r > 2.1) list.push([null, 'Not 16:9: the edges will be cut to fit']);
        checks(list); UP.file = file; setReady(file.size <= LIM.imageBytes);
      };
      img.onerror = () => { checks([[false, 'This picture could not be opened.']]); };
      img.src = UP.url;
      prev.innerHTML = `<img class="admedia-prev" src="${UP.url}" alt="">`;
      return;
    }
    prev.innerHTML = `<video class="admedia-prev" id="admedia-vid" controls playsinline muted preload="metadata" src="${UP.url}"></video>`;
    const v = document.getElementById('admedia-vid');
    const meta = await new Promise((res) => {
      let done = false;
      const fin = (x) => { if (!done) { done = true; res(x); } };
      v.addEventListener('loadedmetadata', () => fin({ d: v.duration, w: v.videoWidth, h: v.videoHeight }), { once: true });
      v.addEventListener('error', () => fin(null), { once: true });
      setTimeout(() => fin(null), 15000);
    });
    if (!meta || !meta.w) return checks([[false, 'This video does not play in this browser. It may be H.265 (HEVC). Export it as MP4 with H.264 video and try again.']]);
    const list = [
      [file.size <= LIM.videoBytes, `Size ${mb(file.size)} (up to 25 MB)`],
      [meta.d >= LIM.minSec - 0.25 && meta.d <= LIM.maxSec + 0.5, `Length ${secs(meta.d)} (${LIM.minSec} to ${LIM.maxSec} seconds)`],
      [meta.w >= LIM.minWidth || meta.h >= LIM.minWidth ? (meta.w >= 1280 ? true : null) : false, `${meta.w} × ${meta.h}${meta.w < 1280 ? ' (1280 × 720 or more looks sharper)' : ''}`],
    ];
    if (meta.h > meta.w) list.push([null, 'Upright video: it will show with bars at the sides. Landscape 16:9 fills the space.']);
    checks(list);
    UP.meta = meta;
    // A cover picture from the video, about a second in.
    try {
      await new Promise((res) => { v.addEventListener('seeked', res, { once: true }); v.currentTime = Math.min(1, meta.d / 3); setTimeout(res, 4000); });
      const c = document.createElement('canvas'); const scale = Math.min(1, 1280 / meta.w);
      c.width = Math.round(meta.w * scale); c.height = Math.round(meta.h * scale);
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      UP.poster = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.82)); // the preview stays on this picture, so the admin sees the cover
    } catch (x) { UP.poster = null; }
    UP.file = file;
    setReady(list.every(([ok]) => ok !== false));
  };

  window.sendAdMedia = function () {
    if (!UP.file || !UP.id) return;
    const isImg = /^image\//.test(UP.file.type);
    const alt = ((document.getElementById('admedia-alt') || {}).value || '').trim();
    if (isImg && !alt) { showToast('Describe the picture in a few words'); document.getElementById('admedia-alt').focus(); return; }
    const fd = new FormData();
    fd.append('media', UP.file);
    if (isImg) fd.append('alt', alt);
    else {
      const ownPoster = (document.getElementById('admedia-poster') || {}).files;
      const cap = (document.getElementById('admedia-captions') || {}).files;
      if (ownPoster && ownPoster[0]) {
        if (ownPoster[0].size > LIM.posterBytes) { showToast('The cover picture can be up to 2 MB'); return; }
        fd.append('poster', ownPoster[0]);
      } else if (UP.poster) fd.append('poster', UP.poster, 'cover.jpg');
      if (cap && cap[0]) fd.append('captions', new File([cap[0]], cap[0].name, { type: 'text/vtt' }));
      if (UP.meta) { fd.append('durationSec', String(UP.meta.d)); fd.append('width', String(UP.meta.w)); fd.append('height', String(UP.meta.h)); }
    }
    const bar = document.getElementById('admedia-bar'), fillEl = bar && bar.firstElementChild, btn = document.getElementById('admedia-send');
    if (bar) bar.style.display = 'block';
    btn.disabled = true; btn.textContent = 'Uploading…';
    const xhr = new XMLHttpRequest();
    xhr.open('POST', API_BASE + `/admin/advertising-inquiries/${encodeURIComponent(UP.id)}/media`);
    if (typeof AUTH !== 'undefined' && AUTH.token) xhr.setRequestHeader('Authorization', 'Bearer ' + AUTH.token);
    xhr.upload.onprogress = (ev) => { if (ev.lengthComputable && fillEl) { const p = Math.round(ev.loaded / ev.total * 100); fillEl.style.width = p + '%'; bar.setAttribute('aria-valuenow', String(p)); } };
    xhr.onload = async () => {
      let d = null; try { d = JSON.parse(xhr.responseText); } catch (x) {}
      if (xhr.status >= 200 && xhr.status < 300) { showToast(isImg ? 'Picture added' : 'Video added'); v105Close('admedia-overlay'); await loadAdminData(); selectAdminSection('advertising'); }
      else { showToast((d && d.error) || 'Upload failed'); btn.disabled = false; btn.textContent = 'Upload'; }
    };
    xhr.onerror = () => { showToast('Could not reach Trothen. Check the internet connection and try again.'); btn.disabled = false; btn.textContent = 'Upload'; };
    xhr.send(fd);
  };

  // "+ New ad": for a business that asked by phone, WhatsApp or in person.
  window.openNewAdForm = function () {
    const isSuper = typeof AUTH !== 'undefined' && AUTH.user && AUTH.user.isSuperAdmin;
    const myCity = (AUTH.user && (AUTH.user.city || '')) || '';
    v105Overlay('newad-overlay', `
      <div class="modal-header"><button class="modal-close" onclick="v105Close('newad-overlay')" aria-label="Close">✕</button><h3>New ad</h3><p>For a business that asked by phone, WhatsApp or in person. Add its picture or video next, then approve it.</p></div>
      <div class="modal-body" style="overflow:auto;flex:1 1 auto;min-height:0;">
        <div class="form-group"><label class="form-label" for="newad-company">Business name</label><input class="form-input" id="newad-company" maxlength="150"></div>
        <div class="dates-row">
          <div class="form-group"><label class="form-label" for="newad-contact">Contact person <small style="font-weight:400;color:var(--slate);">optional</small></label><input class="form-input" id="newad-contact" maxlength="100"></div>
          <div class="form-group"><label class="form-label" for="newad-phone">Phone <small style="font-weight:400;color:var(--slate);">optional</small></label><input class="form-input" id="newad-phone" type="tel" maxlength="40"></div>
        </div>
        <div class="form-group"><label class="form-label" for="newad-email">Email <small style="font-weight:400;color:var(--slate);">optional</small></label><input class="form-input" id="newad-email" type="email" maxlength="254"></div>
        <div class="form-group"><label class="form-label" for="newad-city">City it is for</label><input class="form-input" id="newad-city" maxlength="80" value="${e(isSuper ? '' : myCity)}" placeholder="${isSuper ? 'Leave empty for everyone' : ''}"><div style="font-size:12.5px;color:var(--slate);margin-top:4px;">${isSuper ? 'Leave empty to show it to everyone.' : 'You can add ads for the place you manage.'}</div></div>
        <div class="form-group"><label class="form-label" for="newad-headline">Headline</label><input class="form-input" id="newad-headline" maxlength="100" placeholder="e.g. Same-day building supplies"><div style="font-size:12.5px;color:var(--slate);margin-top:4px;">Say what the business offers. The business name and "Sponsored" are shown already.</div></div>
        <div class="form-group"><label class="form-label" for="newad-sub">Line under the headline <small style="font-weight:400;color:var(--slate);">optional</small></label><textarea class="form-input" id="newad-sub" rows="2" maxlength="200"></textarea></div>
        <div class="form-group"><label class="form-label" for="newad-link">Link <small style="font-weight:400;color:var(--slate);">recommended</small></label><input class="form-input" id="newad-link" placeholder="https://..."><div style="font-size:12.5px;color:var(--slate);margin-top:4px;">Without a link the ad has no button. A website, Facebook page or WhatsApp link (https://wa.me/231...) all work.</div></div>
      </div>
      <div class="modal-footer"><button class="confirm-btn" onclick="submitNewAd()">Save and add a picture or video</button></div>`, 520);
  };
  window.submitNewAd = async function () {
    const v = (id) => (document.getElementById(id) || {}).value || '';
    const body = { companyName: v('newad-company').trim(), contactName: v('newad-contact').trim(), phone: v('newad-phone').trim(), email: v('newad-email').trim(), targetCity: v('newad-city').trim(), displayHeadline: v('newad-headline').trim(), displaySubtext: v('newad-sub').trim(), displayLink: v('newad-link').trim() };
    if (body.companyName.length < 2) return showToast('Enter the business name');
    if (body.displayHeadline.length < 2) return showToast('Enter a headline');
    if (WEAK.test(body.displayHeadline)) return showToast(WEAK_MSG);
    if (body.displayLink && !/^https?:\/\//i.test(body.displayLink)) return showToast('The link must start with https://');
    try {
      const d = await apiFetch('POST', '/admin/advertising-inquiries', body);
      v105Close('newad-overlay'); showToast('Ad saved');
      await loadAdminData(); selectAdminSection('advertising');
      if (d && d.inquiry) openAdMediaUpload(d.inquiry.id);
    } catch (x) { showToast(x.message || 'Could not save the ad'); }
  };
})();
