/* v212: ADS WITH A PICTURE OR A SHORT VIDEO

   Visitors: "From businesses near you" on the home page and in the Market.
   One ad at a time, with arrows; nothing turns by itself. Each ad is marked
   "Sponsored" and has "Why this ad?" and "Report this ad".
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
      'Could not send the report': 'No se pudo enviar el reporte', 'Learn more': 'Más información', 'Visit store': 'Visitar la tienda', 'Call now': 'Llamar ahora', 'Book now': 'Reservar ahora', 'Shop now': 'Comprar ahora', 'See this pro': 'Ver a este profesional',
    };
    if (typeof ES_TEXT === 'object') for (const k of Object.keys(ES)) if (!(k in ES_TEXT)) ES_TEXT[k] = ES[k]; // never change a word the app already translates
  } catch (x) {}

  const css = document.createElement('style');
  css.textContent = `
    .spn { margin: 18px auto 8px; max-width: 760px; padding: 0 16px; }
    .spn-head { display:flex; justify-content:space-between; align-items:baseline; gap:12px; margin-bottom:10px; }
    .spn-head h2 { margin:0; font-family:var(--font-display); font-size:20px; color:var(--text); }
    .spn-count { font-size:13px; color:var(--slate); }
    .spn-card { background:var(--card); border:1px solid var(--border); border-radius:14px; overflow:hidden; }
    .spn-media { position:relative; width:100%; aspect-ratio:16/9; background:#1B3553; }
    .spn-media img, .spn-media video { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:block; background:#1B3553; }
    .spn-media video[controls] { object-fit:contain; }
    .spn-tag { position:absolute; top:10px; left:10px; background:#F2C230; color:#0F2640; font-size:12px; font-weight:700; padding:4px 8px; border-radius:6px; pointer-events:none; }
    .spn-play { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:64px; height:64px; border-radius:50%; border:none; background:rgba(15,38,64,.85); color:#fff; display:flex; align-items:center; justify-content:center; cursor:pointer; }
    .spn-play:focus-visible, .spn-sound:focus-visible, .spn-nav button:focus-visible { outline:3px solid #F2C230; outline-offset:2px; }
    .spn-sound { position:absolute; right:10px; bottom:10px; width:44px; height:44px; border-radius:22px; border:none; background:rgba(15,38,64,.75); color:#fff; display:flex; align-items:center; justify-content:center; cursor:pointer; }
    .spn-len { position:absolute; left:10px; bottom:12px; background:rgba(15,38,64,.75); color:#fff; font-size:12px; font-weight:600; padding:3px 7px; border-radius:6px; pointer-events:none; }
    .spn-body { padding:14px 14px 16px; display:flex; flex-direction:column; gap:8px; }
    .spn-who { font-size:13px; color:var(--slate); }
    .spn-title { font-weight:700; font-size:17px; color:var(--text); overflow-wrap:anywhere; }
    .spn-text { font-size:15px; line-height:1.45; color:var(--text); overflow-wrap:anywhere; }
    .spn-acts { display:flex; gap:10px; flex-wrap:wrap; margin-top:4px; }
    .spn-cta { flex:1 1 160px; min-height:48px; border:none; border-radius:8px; background:#1D5FA8; color:#fff; font:inherit; font-weight:700; font-size:16px; cursor:pointer; }
    .spn-why { min-height:48px; padding:0 14px; border:1px solid var(--border); border-radius:8px; background:transparent; color:var(--text); font:inherit; font-weight:600; font-size:14px; cursor:pointer; }
    .spn-nav { display:flex; align-items:center; justify-content:center; gap:6px; margin-top:8px; }
    .spn-nav button { width:44px; height:44px; border:none; background:transparent; color:var(--text); cursor:pointer; font-size:22px; line-height:1; }
    .spn-dot { width:8px; height:8px; border-radius:4px; background:var(--border); }
    .spn-dot.on { width:22px; background:#1D5FA8; }
    .spn-note { font-size:13px; color:var(--slate); margin:8px 0 0; }
    .spn-links { font-size:13px; margin:6px 0 0; display:flex; gap:14px; flex-wrap:wrap; }
    .spn-links button { background:none; border:none; padding:10px 0; color:var(--teal); font:inherit; font-weight:600; cursor:pointer; text-decoration:underline; }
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
    const tag = `<span class="spn-tag">${e(t('Sponsored'))}</span>`;
    if (m.kind === 'video') {
      const auto = canAutoplay();
      return `<div class="spn-media">
        <video class="spn-video" playsinline muted preload="${m.posterUrl ? 'none' : 'metadata'}" ${m.posterUrl ? `poster="${e(m.posterUrl)}"` : ''} data-ad="${e(ad.id)}" data-auto="${auto ? '1' : ''}" aria-label="${e(t('Video ad from'))} ${e(ad.companyName)}">
          <source src="${e(m.url)}" type="${/\.webm/i.test(m.url) ? 'video/webm' : 'video/mp4'}">
          ${m.captionsUrl ? `<track kind="captions" srclang="en" label="${e(t('Captions'))}" src="${e(m.captionsUrl)}" default>` : ''}
        </video>
        ${tag}
        <button type="button" class="spn-play" aria-label="${e(t('Play the video'))}" onclick="spnPlay(this)"><svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><path d="M8 5l14 8-14 8z" fill="#fff"/></svg></button>
        <button type="button" class="spn-sound" aria-label="${e(t('Turn the sound on'))}" aria-pressed="false" onclick="spnSound(this)" style="display:none;">${soundIcon(true)}</button>
        ${m.durationSec ? `<span class="spn-len">${e(secs(m.durationSec))}</span>` : ''}
      </div>`;
    }
    return `<div class="spn-media"><img src="${e(m.url)}" alt="${e(m.alt || ad.displayHeadline || '')}" loading="lazy" decoding="async">${tag}</div>`;
  }
  function soundIcon(off) {
    return off
      ? '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8h3l4-3v10l-4-3H3z" fill="#fff"/><path d="M13 7l5 6M18 7l-5 6" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>'
      : '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8h3l4-3v10l-4-3H3z" fill="#fff"/><path d="M13 7c1.5 1.6 1.5 4.4 0 6M15.5 5c2.6 2.8 2.6 7.2 0 10" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>';
  }

  function draw(slot) {
    const placement = slot.dataset.placement;
    const st = SPN[placement];
    if (!st || !st.ads.length) { slot.innerHTML = ''; slot.style.display = 'none'; return; }
    slot.style.display = '';
    const ad = st.ads[st.i];
    const total = st.ads.length;
    const cta = ad.ctaLabel || (ad.displayLink ? 'Learn more' : ad.providerId ? 'See this pro' : '');
    const ctaBtn = !cta ? '' : ad.displayLink
      ? `<button type="button" class="spn-cta" data-ad-link="${e(ad.displayLink)}" onclick="adCount(${j(ad.id)},'click');openAdLink(this)">${e(t(cta))}</button>`
      : ad.providerId ? `<button type="button" class="spn-cta" onclick="adCount(${j(ad.id)},'click');openProQuickView(${j(ad.providerId)})">${e(t(cta))}</button>` : '';
    const hid = 'spn-h-' + placement;
    slot.innerHTML = `<section class="spn" aria-labelledby="${hid}">
      <div class="spn-head"><h2 id="${hid}">${e(t('From businesses near you'))}</h2>${total > 1 ? `<span class="spn-count">${e(t('Ad'))} ${st.i + 1} ${e(t('of'))} ${total}</span>` : ''}</div>
      <article class="spn-card" data-ad="${e(ad.id)}">
        ${mediaHTML(ad, placement)}
        <div class="spn-body">
          <div class="spn-who">${e(ad.companyName)}${ad.targetCity ? ' · ' + e(ad.targetCity) : ''}</div>
          <div class="spn-title">${e(ad.displayHeadline)}</div>
          ${ad.displaySubtext ? `<div class="spn-text">${e(ad.displaySubtext)}</div>` : ''}
          <div class="spn-acts">${ctaBtn}<button type="button" class="spn-why" onclick="spnWhy(${j(placement)})">${e(t('Why this ad?'))}</button></div>
        </div>
      </article>
      ${total > 1 ? `<div class="spn-nav"><button type="button" aria-label="${e(t('Previous ad'))}" onclick="spnGo(${j(placement)},-1)">‹</button>${st.ads.map((_, k) => `<span class="spn-dot ${k === st.i ? 'on' : ''}" aria-hidden="true"></span>`).join('')}<button type="button" aria-label="${e(t('Next ad'))}" onclick="spnGo(${j(placement)},1)">›</button></div>` : ''}
      ${ad.media.kind === 'video' && !canAutoplay() ? `<p class="spn-note">${e(t('To save your data, videos wait for you to press play.'))}</p>` : ''}
      <div class="spn-links"><button type="button" onclick="openAdvertiseForm()">${e(t('Advertise your business here'))}</button><button type="button" onclick="spnReport(${j(placement)})">${e(t('Report this ad'))}</button></div>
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
    vid.addEventListener('play', () => { if (play) play.style.display = 'none'; if (sound && !vid.controls) sound.style.display = ''; if (!PLAYED.has(ad.id)) { PLAYED.add(ad.id); count(ad.id, 'play'); } });
    vid.addEventListener('pause', () => { if (play && !vid.controls) play.style.display = ''; });
    vid.addEventListener('ended', () => { if (!DONE.has(ad.id)) { DONE.add(ad.id); count(ad.id, 'complete'); } if (play) play.style.display = ''; });
    vid.addEventListener('click', () => { if (!vid.controls) { vid.dataset.user = '1'; vid.muted = false; vid.controls = true; if (sound) sound.style.display = 'none'; if (play) play.style.display = 'none'; if (vid.paused) vid.play().catch(() => {}); } });
  }
  window.spnPlay = function (btn) {
    const vid = btn.parentElement.querySelector('video'); if (!vid) return;
    vid.dataset.user = '1'; vid.controls = true; btn.style.display = 'none';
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
    v105Overlay('spn-why-overlay', `<div class="modal-header"><button class="modal-close" onclick="v105Close('spn-why-overlay')" aria-label="${e(t('Close'))}">✕</button><h3>${e(t('Why you see this ad'))}</h3></div>
      <div class="modal-body" style="font-size:15px;line-height:1.6;">
        <p>${e(t('This is a paid ad from'))} <strong>${e(ad.companyName)}</strong>. ${where}</p>
        <p>${e(t('A person on the Trothen team checks every ad before it shows. Trothen does not use what you do on other websites to choose ads.'))}</p>
      </div>
      <div class="modal-footer"><button class="confirm-btn" onclick="v105Close('spn-why-overlay')">${e(t('OK'))}</button></div>`, 460);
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
      ${m ? `<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-end;margin-top:12px;">
        <div><label class="form-label" for="adcta-${e(i.id)}">Button says</label><select class="form-input form-select" id="adcta-${e(i.id)}" style="min-width:160px;"><option value="">${i.displayLink ? 'Learn more' : i.providerId ? 'See this pro' : 'No button'} (default)</option>${CTAS.map(c => `<option ${i.ctaLabel === c ? 'selected' : ''}>${e(c)}</option>`).join('')}</select></div>
        <fieldset style="border:none;padding:0;margin:0;"><legend class="form-label">Shows on</legend><div style="display:flex;gap:16px;">
          <label style="display:flex;gap:8px;align-items:center;min-height:44px;"><input type="checkbox" id="adpl-home-${e(i.id)}" ${places.includes('home') ? 'checked' : ''}>Home page</label>
          <label style="display:flex;gap:8px;align-items:center;min-height:44px;"><input type="checkbox" id="adpl-market-${e(i.id)}" ${places.includes('market') ? 'checked' : ''}>Market</label></div></fieldset>
        <button class="btn-sm btn-sm-primary" onclick="saveAdDetails(${j(i.id)})">Save</button>
      </div>` : ''}
      ${reports}
    </div>`;
  };

  window.saveAdDetails = async function (id) {
    const placements = ['home', 'market'].filter(p => { const c = document.getElementById(`adpl-${p}-${id}`); return c && c.checked; });
    const sel = document.getElementById(`adcta-${id}`);
    try { await apiFetch('PATCH', `/admin/advertising-inquiries/${encodeURIComponent(id)}/details`, { ctaLabel: sel ? sel.value : null, placements }); showToast('Saved'); await loadAdminData(); selectAdminSection('advertising'); }
    catch (x) { showToast(x.message || 'Could not save'); }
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
        <div class="form-group"><label class="form-label" for="newad-headline">Headline</label><input class="form-input" id="newad-headline" maxlength="100" placeholder="e.g. Same-day building supplies"></div>
        <div class="form-group"><label class="form-label" for="newad-sub">Line under the headline <small style="font-weight:400;color:var(--slate);">optional</small></label><textarea class="form-input" id="newad-sub" rows="2" maxlength="200"></textarea></div>
        <div class="form-group"><label class="form-label" for="newad-link">Link <small style="font-weight:400;color:var(--slate);">optional</small></label><input class="form-input" id="newad-link" placeholder="https://..."></div>
      </div>
      <div class="modal-footer"><button class="confirm-btn" onclick="submitNewAd()">Save and add a picture or video</button></div>`, 520);
  };
  window.submitNewAd = async function () {
    const v = (id) => (document.getElementById(id) || {}).value || '';
    const body = { companyName: v('newad-company').trim(), contactName: v('newad-contact').trim(), phone: v('newad-phone').trim(), email: v('newad-email').trim(), targetCity: v('newad-city').trim(), displayHeadline: v('newad-headline').trim(), displaySubtext: v('newad-sub').trim(), displayLink: v('newad-link').trim() };
    if (body.companyName.length < 2) return showToast('Enter the business name');
    if (body.displayHeadline.length < 2) return showToast('Enter a headline');
    try {
      const d = await apiFetch('POST', '/admin/advertising-inquiries', body);
      v105Close('newad-overlay'); showToast('Ad saved');
      await loadAdminData(); selectAdminSection('advertising');
      if (d && d.inquiry) openAdMediaUpload(d.inquiry.id);
    } catch (x) { showToast(x.message || 'Could not save the ad'); }
  };
})();
