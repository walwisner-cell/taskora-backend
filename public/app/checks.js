// v148: checks before things go wrong.
//
//  1. Admin → System Check (super admins): what is wrong in the running
//     system right now, the likely cause, and what to do. It runs by itself
//     every 15 minutes and alerts the super admins (and finance, for money)
//     when something turns into a problem. "Copy report" gives a text to
//     send to the developer.
//  2. "Get ready" for customers, pros, sellers and drivers: on the Overview,
//     what is missing on their account and where to fix it. Before going
//     online, accepting a job or asking for a payout, the same checks run
//     first, and a clear window says what to fix instead of failing halfway.
//     The phone's location and notifications are checked too before a driver
//     goes online.
(function () {
  'use strict';
  const e = (s) => escapeHtml(String(s == null ? '' : s));
  const t = (s) => (typeof tr === 'function' ? tr(s) : s);
  const el = (id) => document.getElementById(id);
  if (!el('chk-css')) { const st = document.createElement('style'); st.id = 'chk-css'; st.textContent = '.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;}' +
      '.rd-spot{outline:3px solid #E0A526 !important;outline-offset:4px;border-radius:10px;animation:rdPulse 1s ease-in-out 3;}@keyframes rdPulse{50%{outline-color:rgba(224,165,38,.25);}}' +
      '.rd-chip{display:inline-block;font-size:12px;font-weight:700;border-radius:999px;padding:2px 8px;margin-left:8px;vertical-align:2px;}' +
      '.rd-row{display:flex;gap:12px;align-items:flex-start;padding:12px 0;border-top:1px solid var(--border);}.rd-row .rd-act{flex-shrink:0;}' +
      '@media (max-width:560px){.rd-row{flex-wrap:wrap;}.rd-row .rd-act{width:calc(100% - 24px);margin-left:24px;}}'; document.head.appendChild(st); }
  const isSuper = () => !!(AUTH && AUTH.user && AUTH.user.role === 'admin' && AUTH.user.isSuperAdmin);

  // ── 1. Admin → System Check ─────────────────────────────────────────
  if (typeof getAdminNavItems === 'function') {
    const f = getAdminNavItems;
    getAdminNavItems = function () {
      const items = f.apply(this, arguments).slice();
      if (isSuper() && !items.some(i => i.key === 'systemcheck')) items.splice(1, 0, { key: 'systemcheck', label: 'System Check', icon: '🩺' });
      return items;
    };
  }
  if (typeof ADMIN_SECTIONS !== 'undefined') {
    ADMIN_SECTIONS.systemcheck = () => `<div class="dash-header"><div><div class="dash-title">System Check</div><div class="dash-sub">What needs attention right now, the likely cause, and what to do. It checks by itself every 15 minutes and alerts you when something goes wrong.</div></div>
      <div class="row-actions"><button class="btn-sm btn-sm-primary" onclick="sysCheckRun()">Check now</button><button class="btn-sm btn-sm-outline" onclick="sysCheckCopy()">Copy report</button></div></div>
      <div id="sc-body"><div class="panel">Checking…</div></div>`;
  }
  if (typeof selectAdminSection === 'function') {
    const f = selectAdminSection;
    selectAdminSection = function (key) { const r = f.apply(this, arguments); if (key === 'systemcheck') sysDraw(); return r; };
  }
  let LAST = null;
  const COLOR = { problem: '#C0392B', warn: '#E0A526', ok: '#2E8C6F' };
  const dotHTML = (c) => `<span aria-hidden="true" style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${c};margin-top:5px;flex-shrink:0;"></span>`;
  // v220: grouped by area, with filters, a "Before launch" progress bar, and
  // an Open button that goes to the page where each item is fixed.
  const SC = { filter: 'all', q: '' };
  const SECTION_NAME = { advertising: 'Advertising', callhealth: 'Call health', golive: 'Go live', accesslogs: 'Access logs', payments: 'Payments', tokens: 'Tokens', pricing: 'Plans & Pricing', rides: 'Rides', categories: 'Categories & Countries', settings: 'Settings' };
  const AREA_ORDER = ['Before launch', 'Money', 'Advertising', 'Sign-in and email', 'Rides', 'Calls', 'System'];
  const word = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  function scRowHTML(r) {
    const sr = r.status === 'problem' ? 'Problem' : r.status === 'warn' ? 'Watch' : 'OK';
    if (r.status === 'ok') return `<div class="sc-row sc-ok" data-status="ok" style="display:flex;gap:10px;align-items:flex-start;padding:8px 2px;border-top:1px solid var(--border);">${dotHTML(COLOR.ok)}<span class="sr-only">${sr}</span><div style="flex:1;min-width:0;"><span style="font-weight:600;color:var(--navy);">${e(r.label)}</span> <span style="font-size:13px;color:var(--slate);">${e(r.words)}</span></div></div>`;
    const go = r.go && SECTION_NAME[r.go] ? `<button type="button" class="btn-sm btn-sm-outline" style="flex-shrink:0;" onclick="sysCheckOpen(${jsArg(r.go)})">${e('Open ' + SECTION_NAME[r.go])}</button>` : `<span style="flex-shrink:0;font-size:12.5px;color:var(--slate);">${e('Fixed on the server')}</span>`;
    return `<div class="sc-row" data-status="${e(r.status)}" style="padding:12px 2px;border-top:1px solid var(--border);">
      <div style="display:flex;gap:10px;align-items:flex-start;">${dotHTML(COLOR[r.status])}<span class="sr-only">${sr}</span><div style="flex:1;min-width:0;">
        <div style="display:flex;gap:10px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;"><div style="font-weight:700;color:var(--navy);flex:1;min-width:200px;">${e(r.label)}</div>${go}</div>
        <div style="font-size:14px;margin-top:2px;">${e(r.words)}</div>
        <div style="font-size:13.5px;margin-top:8px;background:var(--offwhite);border-radius:8px;padding:8px 10px;"><div><strong>Likely cause:</strong> ${e(r.cause || '')}</div><div style="margin-top:4px;"><strong>What to do:</strong> ${e(r.fix || '')}</div></div>
      </div></div></div>`;
  }
  function sysPaint(d) {
    LAST = d;
    const box = el('sc-body'); if (!box) return;
    const order = { problem: 0, warn: 1, ok: 2 };
    const all = (d.results || []);
    const L = d.launch || { done: 0, total: 0, critical: 0 };
    const pct = L.total ? Math.round(100 * L.done / L.total) : 100;
    const n = { all: all.length, problem: all.filter(r => r.status === 'problem').length, warn: all.filter(r => r.status === 'warn').length, ok: all.filter(r => r.status === 'ok').length, launch: all.filter(r => r.area === 'Before launch' && r.status !== 'ok').length };
    const keep = (r) => (SC.filter === 'all' || (SC.filter === 'launch' ? r.area === 'Before launch' : r.status === SC.filter))
      && (!SC.q || (r.label + ' ' + r.words + ' ' + r.area + ' ' + (r.fix || '')).toLowerCase().includes(SC.q));
    const shown = all.filter(keep);
    const areas = [...new Set(shown.map(r => r.area))].sort((a, b) => {
      const w = (x) => Math.min(...shown.filter(r => r.area === x).map(r => order[r.status]));
      return w(a) - w(b) || (AREA_ORDER.indexOf(a) + 1 || 99) - (AREA_ORDER.indexOf(b) + 1 || 99);
    });
    const chip = (key, label, count) => `<button type="button" class="sc-chip" aria-pressed="${SC.filter === key}" onclick="sysCheckFilter('${key}')">${e(label)} <span class="sc-n">${count}</span></button>`;
    const prev = document.activeElement && document.activeElement.id === 'sc-q';
    box.innerHTML = `<div class="panel" style="border-left:4px solid ${d.problems ? '#C0392B' : d.warnings ? '#E0A526' : '#2E8C6F'};">
        <div style="font-size:17px;font-weight:700;color:var(--navy);">${d.problems ? `${word(d.problems, 'problem', 'problems')} to fix` : d.warnings ? 'Working, with things to watch' : 'Everything checked is working'}</div>
        <div style="font-size:13px;color:var(--slate);margin-top:4px;">Last checked ${d.lastRun ? e(new Date(d.lastRun).toLocaleString()) : 'just now'} · ${word(d.problems, 'problem', 'problems')}, ${d.warnings} to watch · checks again by itself every 15 minutes</div>
        ${L.total ? `<div style="margin-top:14px;"><div style="display:flex;justify-content:space-between;gap:10px;font-size:14px;font-weight:700;color:var(--navy);"><span>Before launch: ${L.done} of ${L.total} done</span><span style="color:${L.critical ? '#9B1C1C' : '#1F6B4F'};">${L.critical ? word(L.critical, 'critical step', 'critical steps') + ' left' : 'No critical step left'}</span></div>
          <div role="progressbar" aria-label="Before launch" aria-valuemin="0" aria-valuemax="${L.total}" aria-valuenow="${L.done}" aria-valuetext="${L.done} of ${L.total} done" style="height:10px;border-radius:999px;background:var(--offwhite);margin-top:6px;overflow:hidden;"><div style="height:100%;width:${pct}%;background:${L.critical ? '#E0A526' : '#2E8C6F'};"></div></div></div>` : ''}
      </div>
      <div class="sc-tools" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:4px 0 12px;">
        <div role="group" aria-label="Show" style="display:flex;gap:8px;flex-wrap:wrap;">${chip('all', 'All', n.all)}${chip('problem', 'Problems', n.problem)}${chip('warn', 'To watch', n.warn)}${chip('launch', 'Before launch, not done', n.launch)}${chip('ok', 'Working', n.ok)}</div>
        <label class="sr-only" for="sc-q">Search System Check</label><input type="search" id="sc-q" class="form-input" placeholder="Search System Check" value="${e(SC.q)}" oninput="sysCheckSearch(this.value)" style="flex:1;min-width:180px;max-width:320px;margin-left:auto;"/>
      </div>
      <div data-no-search="1">${areas.length ? areas.map(a => {
        const rs = shown.filter(r => r.area === a).sort((x, y) => order[x.status] - order[y.status]);
        const p = rs.filter(r => r.status === 'problem').length, w = rs.filter(r => r.status === 'warn').length, o = rs.filter(r => r.status === 'ok').length;
        return `<section class="panel sc-group" data-no-search="1" aria-labelledby="sc-h-${e(a.replace(/\W+/g, '-'))}" style="padding:14px 16px;">
          <h3 id="sc-h-${e(a.replace(/\W+/g, '-'))}" style="margin:0 0 4px;font-size:16px;color:var(--navy);display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;"><span>${e(a)}</span><span style="font-size:13px;font-weight:600;color:var(--slate);">${[p && word(p, 'problem', 'problems'), w && w + ' to watch', o && o + ' working'].filter(Boolean).join(' · ')}</span></h3>
          ${rs.map(scRowHTML).join('')}</section>`;
      }).join('') : `<div class="panel" style="color:var(--slate);">Nothing here${SC.q ? ' for "' + e(SC.q) + '"' : ''}.</div>`}</div>`;
    if (prev) { const q = el('sc-q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }
  }
  window.addEventListener('sc-refresh', () => { if (el('sc-body')) sysDraw(); }); // v220: a new alert while this page is open
  window.sysCheckFilter = (k) => { SC.filter = k; if (LAST) sysPaint(LAST); };
  window.sysCheckSearch = (v) => { SC.q = String(v || '').trim().toLowerCase(); if (LAST) sysPaint(LAST); };
  window.sysCheckOpen = (section) => { if (typeof selectAdminSection === 'function') selectAdminSection(section); window.scrollTo({ top: 0 }); };
  if (!el('sc-v220-css')) { const st = document.createElement('style'); st.id = 'sc-v220-css'; st.textContent = '.sc-chip{min-height:36px;padding:0 12px;border-radius:999px;border:1px solid var(--border);background:var(--white,#fff);color:var(--navy);font:inherit;font-size:14px;font-weight:600;cursor:pointer;}.sc-chip[aria-pressed="true"]{background:var(--navy);border-color:var(--navy);color:#fff;}.sc-chip .sc-n{font-weight:400;opacity:.85;}.sc-chip:focus-visible{outline:3px solid #3A7BD0;outline-offset:2px;}.sc-group .sc-row:first-of-type{border-top:0;}html.dark .sc-chip{background:#12263D;border-color:#24405E;color:#E6EDF5;}html.dark .sc-chip[aria-pressed="true"]{background:#F2C230;color:#0F2640;border-color:#F2C230;}'; document.head.appendChild(st); }
  async function sysDraw() { try { sysPaint(await apiFetch('GET', '/admin/system-check')); } catch (x) { const b = el('sc-body'); if (b) b.innerHTML = `<div class="panel">${e(x.message || 'Could not load')}</div>`; } }
  window.sysCheckRun = async function () { const b = el('sc-body'); if (b) b.insertAdjacentHTML('afterbegin', '<div class="panel" id="sc-wait">Checking…</div>'); try { sysPaint(await apiFetch('POST', '/admin/system-check/run')); showToast('Checked'); } catch (x) { showToast(x.message); } };
  window.sysCheckCopy = async function () {
    const text = LAST && LAST.text; if (!text) return showToast('Nothing to copy yet');
    try { await navigator.clipboard.writeText(text); showToast('Report copied. Paste it to the developer.'); } catch (x) { const w = window.open('', '_blank'); if (w) { w.document.body.innerText = text; } }
  };

  // ── 2. "Get ready" for everyone ─────────────────────────────────────
  // v150: a fix goes straight to the exact place: opens the section, scrolls to the
  // field or button, highlights it, and puts the cursor in it.
  const goFix = async (fix) => {
    if (!fix) return;
    const box = el('rd-modal'); if (box) box.remove();
    if (fix.action === 'notify') { try { if (typeof notifyAskNow === 'function') await notifyAskNow(); else await Notification.requestPermission(); } catch (x) {} return setTimeout(() => drawCard(AUTH.user.role === 'provider' ? 'provider-main' : 'customer-main'), 400); }
    const role = AUTH.user && AUTH.user.role;
    const mainId = role === 'provider' ? 'provider-main' : 'customer-main';
    if (role === 'provider' && typeof selectProviderSection === 'function') selectProviderSection(fix.section || 'settings');
    else if (typeof goToCustomerDashboard === 'function') await goToCustomerDashboard(fix.section || 'settings');
    if (fix.run && typeof window[fix.run] === 'function') { try { await window[fix.run](); } catch (x) {} }
    const find = () => {
      const main = el(mainId) || document; let t = null;
      if (fix.target && fix.target.startsWith('panel:')) { // a panel by its title; the cursor goes in its first field
        const want = fix.target.slice(6).toLowerCase();
        const panel = [...main.querySelectorAll('.panel')].find(pn => { const h = pn.querySelector('.panel-title'); return h && h.textContent.trim().toLowerCase().startsWith(want); });
        return panel ? (panel.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=file]), select, textarea') || panel) : null;
      }
      if (fix.target) { try { t = main.querySelector(fix.target) || document.querySelector(fix.target); } catch (x) {} }
      return t;
    };
    let target = null;
    for (let i = 0; i < 25 && !(target = find()); i++) await new Promise(r => setTimeout(r, 120));
    if (!target) { const main = el(mainId); target = main && main.querySelector('.panel'); }
    if (!target) return;
    const spot = target.closest('.form-group') || target.closest('.panel') || target;
    spot.scrollIntoView({ behavior: 'smooth', block: 'center' });
    spot.classList.add('rd-spot'); setTimeout(() => spot.classList.remove('rd-spot'), 3200);
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) setTimeout(() => { try { target.focus({ preventScroll: true }); } catch (x) {} }, 450);
  };
  window.readyFix = (key) => { const it = (READY.items || []).find(i => i.key === key); goFix(it && it.fix); };
  const READY = { items: [], at: 0 };
  async function load(action) {
    try { const r = await apiFetch('GET', '/me/readiness' + (action ? '?action=' + encodeURIComponent(action) : '')); READY.items = r.items || []; READY.at = Date.now(); return r; } catch (x) { return null; }
  }
  const CHIP = { block: ['Required', '#B3261E', '#fdecea'], warn: ['Recommended', '#7A5600', '#fff4dc'] };
  function rowHTML(i) {
    const [word, fg, bg] = CHIP[i.level] || CHIP.warn;
    return `<div class="rd-row">
      ${dotHTML(i.level === 'block' ? '#C0392B' : '#E0A526')}
      <div style="flex:1;min-width:0;"><div style="font-weight:600;color:var(--navy);font-size:15px;">${e(t(i.todo || i.label))}<span class="rd-chip" style="color:${fg};background:${bg};">${e(t(word))}</span></div>${i.why ? `<div style="font-size:13.5px;color:var(--slate);margin-top:2px;line-height:1.45;">${e(t(i.why))}</div>` : ''}</div>
      ${i.fix ? `<button type="button" class="btn-sm rd-act ${i.level === 'block' ? 'btn-sm-primary' : 'btn-sm-outline'}" onclick="readyFix(${jsArg(i.key)})">${e(t(i.fix.label))}</button>` : ''}</div>`;
  }
  // The phone or computer itself: notifications (for everyone on the Overview).
  function deviceItems() {
    const out = [];
    if (typeof Notification !== 'undefined' && Notification.permission !== 'granted') out.push({ key: 'dev_notif', ok: false, level: 'warn', todo: 'Turn on notifications', why: Notification.permission === 'denied' ? 'Blocked on this device. Allow them in your browser\'s site settings.' : 'Get alerts for new bookings, messages and payments.', fix: Notification.permission === 'denied' ? null : { label: 'Turn On', action: 'notify' } });
    return out;
  }
  // The "Get ready" card on the Overview
  let SECTION = null; // which section is on screen, so a slow answer never lands on another page
  async function drawCard(mainId) {
    const main = el(mainId); if (!main) return;
    const r = await load(null); if (!r || SECTION !== 'overview') return;
    const all = [...(r.items || []), ...deviceItems()];
    READY.items = all;
    const need = all.filter(i => !i.ok && i.level === 'block'), rec = all.filter(i => !i.ok && i.level !== 'block'), done = all.filter(i => i.ok);
    let card = el('rd-card');
    if (!need.length && !rec.length) { if (card) card.remove(); return; }
    const pct = Math.round(done.length / all.length * 100);
    const pref = (k) => { try { return localStorage.getItem(k) === '1'; } catch (x) { return false; } };
    const open = pref('rd_done_open'), more = pref('rd_more_open');
    // v152: the required items, then the two most useful recommended ones; the rest on request
    const todo = [...need, ...rec], shown = more ? todo : todo.slice(0, need.length + (window.matchMedia && window.matchMedia('(max-width: 760px)').matches ? 1 : 2)) /* v154: one recommended item on a phone, two on a larger screen */, hiddenN = todo.length - shown.length;
    const isPro = AUTH.user && AUTH.user.role === 'provider';
    const html = `<div class="panel" id="rd-card" style="border-left:4px solid ${need.length ? '#B3261E' : '#E0A526'};">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:baseline;flex-wrap:wrap;"><div class="panel-title" style="margin:0;">${e(t(isPro ? 'Complete your profile' : 'Complete your account'))}</div><span style="font-size:13px;color:var(--slate);">${done.length} ${e(t('of'))} ${all.length} ${e(t('complete'))}</span></div>
      <div style="height:6px;background:var(--offwhite);border-radius:3px;margin:10px 0 4px;" role="progressbar" aria-label="${e(t('Setup progress'))}" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div style="height:6px;width:${pct}%;background:#1F7A55;border-radius:3px;"></div></div>
      ${shown.map(rowHTML).join('')}
      <div style="display:flex;gap:18px;flex-wrap:wrap;border-top:1px solid var(--border);padding-top:10px;margin-top:2px;">
        ${hiddenN > 0 || more ? `<button type="button" class="link-btn" style="font-size:13.5px;" onclick="readyToggle('rd_more_open')">${more ? e(t('Show less')) : `${e(t('Show'))} ${hiddenN} ${e(t('more'))}`}</button>` : ''}
        ${done.length ? `<button type="button" class="link-btn" style="font-size:13.5px;" onclick="readyToggle('rd_done_open')">${open ? '▾' : '▸'} ${e(t('Completed'))} (${done.length})</button>` : ''}
      </div>
      ${open && done.length ? `<div style="display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:8px;font-size:13.5px;color:var(--slate);">${done.map(i => `<span>✓ ${e(t(i.label))}</span>`).join('')}</div>` : ''}
    </div>`;
    if (card) card.outerHTML = html; else { const hd = main.querySelector('.dash-header'); if (hd) hd.insertAdjacentHTML('afterend', html); else main.insertAdjacentHTML('afterbegin', html); } // v152: below the greeting
  }
  window.readyToggle = (k) => { try { localStorage.setItem(k, localStorage.getItem(k) === '1' ? '0' : '1'); } catch (x) {} const role = AUTH.user && AUTH.user.role; drawCard(role === 'provider' ? 'provider-main' : 'customer-main'); };
  window.readyToggleDone = () => { try { localStorage.setItem('rd_done_open', localStorage.getItem('rd_done_open') === '1' ? '0' : '1'); } catch (x) {} const role = AUTH.user && AUTH.user.role; drawCard(role === 'provider' ? 'provider-main' : 'customer-main'); };
  if (typeof selectProviderSection === 'function') {
    const f = selectProviderSection;
    selectProviderSection = function (key) { SECTION = key; const r = f.apply(this, arguments); if (key === 'overview') setTimeout(() => drawCard('provider-main'), 50); return r; };
  }
  if (typeof selectCustomerSection === 'function') {
    const f = selectCustomerSection;
    selectCustomerSection = function (key) { SECTION = key; const r = f.apply(this, arguments); if (key === 'overview') setTimeout(() => drawCard('customer-main'), 50); return r; };
  }

  // The phone itself: location and notifications, for drivers and pros on the move.
  async function deviceChecks(action) {
    const out = [];
    if (action !== 'goOnline') return out;
    let geo = 'unknown';
    try { if (navigator.permissions) geo = (await navigator.permissions.query({ name: 'geolocation' })).state; } catch (x) {}
    if (!navigator.geolocation) out.push({ key: 'dev_geo', level: 'block', label: 'Location works on this device', todo: 'Use a browser that shares location', why: 'This browser can\'t share your location. Use Chrome or Safari on your phone.' });
    else if (geo === 'denied') out.push({ key: 'dev_geo', level: 'warn', /* v166: the driver can still choose where they are on the map */ label: 'Location is allowed for Trothen', todo: 'Allow location for Trothen', why: window.TrothenMap ? TrothenMap.locationHelp('denied') : 'Location is blocked for this site. Allow it in your browser settings.' });
    let notif = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
    if (notif === 'denied') out.push({ key: 'dev_notif', level: 'warn', label: 'Notifications are allowed', todo: 'Allow notifications for Trothen', why: 'Blocked on this device, so you may miss ride requests. Allow them in your browser\'s site settings.' });
    else if (notif === 'default') out.push({ key: 'dev_notif', level: 'warn', label: 'Notifications are allowed', todo: 'Turn on notifications', why: 'Get alerts for ride requests when Trothen is in the background.', fix: { label: 'Turn On', action: 'notify' } });
    return out;
  }
  // Before an action: check, and show what to fix. Resolves true to go ahead.
  // Things that only slow you down are shown on the Overview; before an action only what stops it
  // (or, before going online, what would make you miss ride requests) interrupts.
  async function preflight(action, label, warnToo) {
    // v166: going online should be one tap. The things to improve (notifications,
    // phone number…) are shown once per visit, not every time; only what really
    // stops it (no ID check, no approved vehicle, location blocked) asks each time.
    if (warnToo && action === 'goOnline') { try { if (sessionStorage.getItem('trothen_online_warned') === '1') warnToo = false; else sessionStorage.setItem('trothen_online_warned', '1'); } catch (x) {} }
    const r = await load(action);
    if (!r) return true; // the check couldn't run: let the server decide
    const dev = await deviceChecks(action);
    const blocking = [...(r.blocking || []), ...dev.filter(d => d.level === 'block')];
    const warnings = warnToo ? [...(r.warnings || []), ...dev.filter(d => d.level === 'warn')] : [];
    if (!blocking.length && !warnings.length) return true;
    READY.items = [...(READY.items || []), ...dev];
    return new Promise((resolve) => {
      const old = el('rd-modal'); if (old) old.remove();
      document.body.insertAdjacentHTML('beforeend', `<div class="modal-overlay open" id="rd-modal" role="dialog" aria-modal="true"><div class="modal" style="max-width:520px;">
        <div class="modal-header"><button class="modal-close" id="rd-x" aria-label="${e(t('Close'))}">✕</button><h3>${blocking.length ? e(t('Before you can')) + ' ' + e(t(label)) : e(t('Before you')) + ' ' + e(t(label))}</h3><p>${e(t(blocking.length ? 'Complete the following first.' : 'You can continue, but we recommend completing these first.'))}</p></div>
        <div class="modal-body">${[...blocking, ...warnings].map(rowHTML).join('')}</div>
        <div class="modal-footer"><button class="btn-sm btn-sm-outline" id="rd-cancel">${e(t('Not now'))}</button>${blocking.length ? '' : `<button class="btn-sm btn-sm-primary" id="rd-go">${e(t('Continue anyway'))}</button>`}</div></div></div>`);
      const done = (v) => { const m = el('rd-modal'); if (m) m.remove(); resolve(v); };
      el('rd-x').onclick = () => done(false); el('rd-cancel').onclick = () => done(false);
      if (el('rd-go')) el('rd-go').onclick = () => done(true);
      el('rd-modal').querySelectorAll('button[onclick^="readyFix"]').forEach(b => {
        const key = (b.getAttribute('onclick').match(/readyFix\("([^"]+)"\)/) || [])[1];
        // v165: once notifications are on, carry straight on if nothing else stands in the way
        // (the window used to stay open with "Done", and going online looked broken).
        if (key === 'dev_notif') { b.onclick = async () => { try { if (typeof notifyAskNow === 'function') await notifyAskNow(); else await Notification.requestPermission(); } catch (x) {} b.textContent = t('Done'); b.disabled = true; const others = [...blocking, ...warnings].filter(x => x.key !== 'dev_notif'); if (!blocking.length && !others.length) done(true); }; }
        else b.addEventListener('click', () => resolve(false));
      });
    });
  }
  window.readyPreflight = preflight;

  // Hook the main actions.
  const hook = (name, action, label, when, warnToo) => {
    const f = window[name]; if (typeof f !== 'function') return;
    window[name] = async function () { if (!when || when.apply(this, arguments)) { if (!(await preflight(action, label, warnToo))) return; } return f.apply(this, arguments); };
  };
  hook('ridesToggleOnline', 'goOnline', 'go online', (on) => on === true, true);
  hook('requestPayout', 'requestPayout', 'ask for a payout');
  hook('respondToOffer', 'acceptJob', 'accept this job', (id, decision) => decision === 'accept');
  if (typeof requestPayout === 'function' && window.requestPayout !== requestPayout) try { requestPayout = window.requestPayout; } catch (x) {}
  if (typeof respondToOffer === 'function' && window.respondToOffer !== respondToOffer) try { respondToOffer = window.respondToOffer; } catch (x) {}
})();
