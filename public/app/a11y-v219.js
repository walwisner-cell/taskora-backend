// v219: more accessibility helpers (after a11y.js, v151), used on every screen (WCAG 2.2 AA).
//
// Found by an automated scan of all 146 screens (visitor pages, and every
// section of the customer, pro and admin dashboards, on a phone and a
// computer) with the axe accessibility checker, plus checks for tap sizes:
//  - "Skip to main content": the first thing a keyboard reaches, so people
//    using a keyboard or a screen reader can jump past the menu (2.4.1).
//  - A box that scrolls (a wide table, a long list) can be reached and
//    scrolled with the keyboard, and has a name (2.1.1, 4.1.2).
//  - Tick boxes and round choices are 20 px, and every button is at least
//    24 x 24 px, the minimum tap size (2.5.8).
(function () {
  'use strict';

  try {
    if (typeof ES_TEXT === 'object' && ES_TEXT) Object.entries({
      'Skip to main content': 'Saltar al contenido principal', 'Scrollable content': 'Contenido desplazable',
      'change language': 'cambiar idioma', 'Show password': 'Mostrar contraseña', 'Hide password': 'Ocultar contraseña',
      'Send us a message': 'Envíanos un mensaje', 'Add to cart': 'Añadir al carrito', 'Choose options': 'Elegir opciones',
    }).forEach(([en, es]) => { if (!Object.prototype.hasOwnProperty.call(ES_TEXT, en)) ES_TEXT[en] = es; });
  } catch (e) { /* Spanish stays as it is */ }

  const css = document.createElement('style');
  css.id = 'a11y-v219-css';
  css.textContent = `
    .skip-link { position:fixed; left:12px; top:-60px; z-index:100000; padding:12px 18px; border-radius:8px; background:#0F2640; color:#fff; font-weight:700; font-size:16px; text-decoration:none; box-shadow:0 4px 18px rgba(0,0,0,.25); transition:top .15s ease; }
    .skip-link:focus-visible { top:12px; outline:3px solid #3A7BD0; outline-offset:2px; } /* v232: only for the keyboard, and Trothen blue */
    :where(input[type="checkbox"], input[type="radio"]) { width:20px; height:20px; accent-color:var(--teal, #1D5FA8); flex-shrink:0; }
    :where(button, [role="button"]):not(.sr-only) { min-height:24px; min-width:24px; }
    [role="button"]:focus-visible, [data-a11y-scroll]:focus-visible { outline:3px solid #3A7BD0; outline-offset:2px; }
    @media (prefers-reduced-motion: reduce) { .skip-link { transition:none; } }
  `;
  document.head.appendChild(css);

  // ── Skip to main content ──
  function skipTarget() {
    const screen = document.querySelector('.screen.active') || document.body;
    const shown = (sel) => [...screen.querySelectorAll(sel)].find(el => el.offsetParent !== null && !el.hidden);
    return shown('main, [role="main"], .dash-main') || shown('h1') || shown('h2');
  }
  function addSkipLink() {
    if (document.getElementById('skip-link')) return;
    const a = document.createElement('a');
    a.id = 'skip-link'; a.className = 'skip-link'; a.href = '#main';
    const words = () => (typeof tr === 'function' ? tr('Skip to main content') : 'Skip to main content');
    a.textContent = words();
    a.addEventListener('focus', () => { a.textContent = words(); });
    a.addEventListener('click', (ev) => {
      ev.preventDefault();
      const el = skipTarget(); if (!el) return;
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
      el.focus({ preventScroll: false });
      el.scrollIntoView({ block: 'start' });
    });
    document.body.insertBefore(a, document.body.firstChild);
  }

  // ── Boxes that scroll can be reached with the keyboard ──
  const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]), summary';
  function nameFor(el) {
    const own = el.querySelector('caption, h2, h3, h4, .panel-title, .section-title');
    if (own && own.textContent.trim()) return own.textContent.trim().slice(0, 80);
    let p = el.previousElementSibling;
    for (let i = 0; p && i < 3; i++, p = p.previousElementSibling) if (/^H[1-4]$/.test(p.tagName) && p.textContent.trim()) return p.textContent.trim().slice(0, 80);
    return (typeof tr === 'function' ? tr('Scrollable content') : 'Scrollable content');
  }
  function fixScrollBoxes(root) {
    const list = (root || document).querySelectorAll('.panel, [style*="overflow"], .table-wrap, .table-scroll');
    for (const el of list) {
      if (el.hasAttribute('data-a11y-scroll') || el.hasAttribute('tabindex')) continue;
      if (el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1) continue;
      const s = getComputedStyle(el);
      if (!/(auto|scroll)/.test(s.overflowX + s.overflowY)) continue;
      if (el.querySelector(FOCUSABLE)) continue;
      el.setAttribute('tabindex', '0');
      el.setAttribute('data-a11y-scroll', '');
      if (!el.getAttribute('role')) el.setAttribute('role', 'region');
      if (!el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')) el.setAttribute('aria-label', nameFor(el));
    }
  }
  // ── Anything tappable can also be reached and used with the keyboard ──
  // Menu items, language choices, choice cards and similar are drawn as
  // <div onclick=…> in many places. Each one that holds no real button or
  // link of its own becomes a button for the keyboard and screen readers
  // (Tab reaches it; Enter and Space press it, by a11y.js). (WCAG 2.1.1, 4.1.2)
  const NATIVE = /^(A|BUTTON|INPUT|SELECT|TEXTAREA|LABEL|SUMMARY|OPTION|VIDEO|AUDIO|IMG|svg|FORM|BODY|HTML)$/;
  function fixClickables(root) {
    const list = (root || document).querySelectorAll('[onclick]:not([role]):not([tabindex])');
    for (const el of list) {
      if (NATIVE.test(el.tagName)) continue;
      const h = el.getAttribute('onclick') || '';
      if (/^\s*(event\.stopPropagation\(\);?\s*)$/.test(h) || /event\.target\s*===\s*this/.test(h)) continue; // a backdrop or a wrapper
      if (el.classList.contains('modal-overlay') || el.classList.contains('mk-card')) continue;
      if (el.querySelector('a[href], button, input, select, textarea, [role="button"], [tabindex]')) continue; // it has its own controls
      if (!(el.textContent || '').trim() && !el.getAttribute('aria-label') && !el.getAttribute('title') && !el.querySelector('img[alt]:not([alt=""])')) continue;
      el.setAttribute('role', 'button');
      el.setAttribute('tabindex', '0');
      if (el.classList.contains('active') || el.classList.contains('selected')) el.setAttribute('aria-pressed', 'true');
    }
  }
  let timer = null;
  // at most every 300 ms, and always within 300 ms of a change (a page that
  // keeps changing, such as turning slides, must not hold the fixes back)
  const schedule = () => { if (timer) return; timer = setTimeout(() => { timer = null; try { fixClickables(); fixScrollBoxes(); } catch (e) { /* never break the page */ } }, 300); };

  // ── Pop-ups (dialogs): focus goes in, stays in, Escape closes, focus comes back ──
  // (WCAG 2.1.2, 2.4.3, 4.1.2; the WAI-ARIA dialog pattern)
  const openDialogs = () => [...document.querySelectorAll('.modal-overlay.open, .modal-overlay.active')].filter(o => o.offsetParent !== null || getComputedStyle(o).position === 'fixed' && getComputedStyle(o).display !== 'none');
  const topDialog = () => { const l = openDialogs(); if (!l.length) return null; return l.sort((a, b) => (parseInt(getComputedStyle(a).zIndex, 10) || 0) - (parseInt(getComputedStyle(b).zIndex, 10) || 0) || (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).pop(); };
  const TABBABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), summary';
  const tabbables = (box) => [...box.querySelectorAll(TABBABLE)].filter(el => el.offsetParent !== null && !el.closest('[hidden], [inert]'));
  const known = new WeakMap();
  let n = 0;
  function prepare(ov) {
    const box = ov.querySelector('.modal') || ov;
    if (!box.getAttribute('role')) box.setAttribute('role', 'dialog');
    if (!box.hasAttribute('aria-modal')) box.setAttribute('aria-modal', 'true');
    if (!box.getAttribute('aria-label') && !box.getAttribute('aria-labelledby')) {
      const h = box.querySelector('h1, h2, h3, .modal-title');
      if (h && h.textContent.trim()) { if (!h.id) h.id = 'a11y-dlg-' + (++n); box.setAttribute('aria-labelledby', h.id); }
    }
    box.querySelectorAll('.modal-close:not([aria-label])').forEach(b => b.setAttribute('aria-label', typeof tr === 'function' ? tr('Close') : 'Close'));
    return box;
  }
  function watchDialogs() {
    for (const ov of openDialogs()) {
      if (known.has(ov)) continue;
      const box = prepare(ov);
      known.set(ov, document.activeElement && document.activeElement !== document.body ? document.activeElement : null);
      if (!box.contains(document.activeElement)) {
        const first = tabbables(box).find(el => !el.classList.contains('modal-close')) || tabbables(box)[0];
        setTimeout(() => { if (box.contains(document.activeElement)) return; if (first) first.focus({ preventScroll: true }); else { box.setAttribute('tabindex', '-1'); box.focus({ preventScroll: true }); } }, 30);
      }
    }
    // a pop-up that closed gives the focus back to what opened it
    for (const ov of [...document.querySelectorAll('.modal-overlay')]) {
      if (known.has(ov) && !ov.classList.contains('open') && !ov.classList.contains('active')) back(ov);
    }
  }
    function back(ov) {
    const was = known.get(ov); known.delete(ov);
    if (was && document.contains(was) && !topDialog()) setTimeout(() => { try { was.focus({ preventScroll: true }); } catch (e) {} }, 30);
  }
  // removed pop-ups
  const gone = new MutationObserver((muts) => {
    for (const m of muts) for (const node of m.removedNodes) {
      if (node.nodeType === 1 && node.classList && node.classList.contains('modal-overlay') && known.has(node)) back(node);
    }
    queueDialogs();
  });
  let dq = false;
  const queueDialogs = () => { if (!dq) { dq = true; requestAnimationFrame(() => { dq = false; try { watchDialogs(); } catch (e) {} }); } };
  let escTarget = null;
  document.addEventListener('keydown', (e) => {
    const top = topDialog(); if (!top) return;
    if (e.key === 'Escape') { escTarget = top; return; }
    if (e.key !== 'Tab') return;
    const box = top.querySelector('.modal') || top; const list = tabbables(box); if (!list.length) { e.preventDefault(); return; }
    const first = list[0], last = list[list.length - 1];
    if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); return; }
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }, true);
  // Escape: only if the pop-up's own code did not already close it
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !escTarget) return;
    const ov = escTarget; escTarget = null;
    if (e.defaultPrevented || !document.contains(ov) || !(ov.classList.contains('open') || ov.classList.contains('active'))) return;
    if (ov.hasAttribute('data-no-escape') || ov.id === 'terms-gate-overlay') return; // a step that must be answered
    const close = ov.querySelector('.modal-close, [data-close], button[aria-label="Close"]');
    if (close) close.click(); else { ov.classList.remove('open', 'active'); back(ov); }
  });

  // ── v223: a tap is never lost to a screen that refreshes itself ──
  // Many screens redraw on a timer (live updates, rides, trip tracking, the
  // home page while it loads). If the redraw happens between finger down and
  // finger up, the button touched is replaced by an identical new one, and
  // the browser drops the tap: "sometimes when you click it, it does not
  // open". If the button pressed was replaced while pressed, the same
  // button now under the finger is pressed instead (once).
  const TAPPABLE = 'button, a[href], [onclick], [role="button"], summary, label';
  const sigOf = (el) => [el.tagName, el.getAttribute('onclick') || '', el.getAttribute('href') || '', el.id || '', (el.dataset && (el.dataset.tile || el.dataset.id || el.dataset.key)) || '', (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80)].join('|');
  let pressed = null, rescuedAt = 0, rescuedSig = '';
  document.addEventListener('pointerdown', (e) => {
    rescuedAt = 0; // a new press: the guard below is only for the press just rescued
    if (e.button !== 0 && e.pointerType === 'mouse') { pressed = null; return; }
    const t = e.target && e.target.closest ? e.target.closest(TAPPABLE) : null;
    pressed = t ? { el: t, sig: sigOf(t), x: e.clientX, y: e.clientY, at: Date.now() } : null;
  }, true);
  document.addEventListener('pointerup', (e) => {
    const d = pressed; pressed = null;
    if (!d || document.contains(d.el)) return; // nothing was replaced: the tap goes through as usual
    if (Date.now() - d.at > 1500 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 14) return; // a scroll or a long press
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const t = under && under.closest ? under.closest(TAPPABLE) : null;
    if (!t || sigOf(t) !== d.sig || t.disabled) return;
    rescuedAt = Date.now(); rescuedSig = d.sig;
    setTimeout(() => t.click(), 0);
  }, true);
  // if the browser did deliver the tap after all, it isn't pressed twice
  document.addEventListener('click', (e) => {
    if (!e.isTrusted || !rescuedAt || Date.now() - rescuedAt > 400) return;
    const t = e.target && e.target.closest ? e.target.closest(TAPPABLE) : null;
    if (t && sigOf(t) === rescuedSig) { e.stopPropagation(); e.preventDefault(); }
    rescuedAt = 0;
  }, true);

  function start() {
    addSkipLink();
    try { gone.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] }); } catch (e) {}
    queueDialogs();
    schedule();
    try { new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true }); } catch (e) { /* older browser: the first pass still ran */ }
    window.addEventListener('resize', schedule);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.a11yFixScrollBoxes = fixScrollBoxes;
})();
