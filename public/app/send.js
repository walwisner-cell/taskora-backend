// v226: Delivery, its own service (src/send.js has the rules in plain words).
//   Customers (and pros, for themselves): Delivery → send a parcel or ask for a shopping run.
//   Couriers: their jobs show in Deliveries, next to store-order deliveries (sendJobHTML below).
//   The team: Admin → Delivery: where it is on, the value limit, cash, and recent deliveries.
(function () {
  'use strict';
  const e = (s) => escapeHtml(String(s == null ? '' : s));
  const el = (id) => document.getElementById(id);
  const S = { cfg: null, list: [], form: { kind: 'parcel', size: 'small', payment: 'app' }, quote: null, poll: null };
  const OPEN = ['awaiting_payment', 'pending_provider_confirmation', 'active'];
  const SIZE_LABEL = { small: 'Small', medium: 'Medium', large: 'Large' };
  const VEHICLE_WORD = { motorbike: 'Motorbike', bicycle: 'Bicycle', keke: 'Keke', car: 'Car', van: 'Van', truck: 'Truck', 'on foot': 'On foot' };
  const local = () => (S.cfg && S.cfg.local) || null;
  // "L$1,500 (US$7.89)" where the country has its own money, "$7.89" elsewhere
  function money(usd, loc) {
    const l = loc || local();
    const d = `$${Number(usd || 0).toFixed(2)}`;
    return l ? `${l.symbol}${Math.round(Number(usd || 0) * l.rate).toLocaleString()} <span style="color:var(--slate);font-weight:400;font-size:.85em;">(US${d})</span>` : d;
  }
  try { if (typeof ES_TEXT === 'object') Object.assign(ES_TEXT, {"Delivery": "Envíos", "Send a parcel across town, or have a courier do your shopping": "Envía un paquete por la ciudad o pide a un mensajero que haga tus compras", "New delivery": "Nuevo envío", "Send a parcel": "Enviar un paquete", "Shopping run": "Compras por encargo", "Where does the courier collect it?": "¿Dónde lo recoge el mensajero?", "Where is it going?": "¿Adónde va?", "Which shop or market?": "¿Qué tienda o mercado?", "Where should it be brought?": "¿Adónde hay que llevarlo?", "Use my location": "Usar mi ubicación", "Choose on a map": "Elegir en un mapa", "Type the location instead": "Escribir la ubicación", "Place name and directions": "Nombre del lugar e indicaciones", "How big is it?": "¿Qué tamaño tiene?", "How big is the shopping?": "¿Qué tamaño tienen las compras?", "Small": "Pequeño", "Medium": "Mediano", "Large": "Grande", "What are you sending?": "¿Qué envías?", "What is it worth?": "¿Cuánto vale?", "Who receives it?": "¿Quién lo recibe?", "Name": "Nombre", "Phone number": "Número de teléfono", "How it is paid": "Cómo se paga", "Pay in the app": "Pagar en la app", "Cash: I pay at pick-up": "Efectivo: pago al recoger", "Cash: the receiver pays at drop-off": "Efectivo: paga quien recibe, al entregar", "What couriers can't carry": "Lo que los mensajeros no pueden llevar", "See couriers and prices": "Ver mensajeros y precios", "Send to the nearest courier": "Enviar al mensajero más cercano", "Choose": "Elegir", "Shopping list": "Lista de compras", "Shop name": "Nombre de la tienda", "The most the courier may spend": "Lo máximo que puede gastar el mensajero", "Waiting for your payment": "Esperando tu pago", "Waiting for a courier to accept": "Esperando que un mensajero acepte", "On the way": "En camino", "Delivered": "Entregado", "No courier took it": "Ningún mensajero lo aceptó", "Past deliveries": "Envíos anteriores", "It arrived": "Llegó", "Cancel": "Cancelar", "Report a problem": "Informar de un problema", "Courier": "Mensajero", "Price": "Precio", "From": "Desde", "To": "Hasta", "Shop": "Tienda", "List": "Lista", "Budget": "Presupuesto", "Spent": "Gastado", "Coming back to you": "Te devolvemos", "Add the receipt": "Añadir el recibo", "What you spent": "Lo que gastaste", "Photo of the receipt": "Foto del recibo", "Send a delivery": "Enviar algo", "Record the pick-up": "Registrar la recogida", "Record the drop-off": "Registrar la entrega", "Receiver": "Destinatario", "Sender": "Remitente", "Delivery is not open where you are yet": "Los envíos aún no están disponibles donde estás", "Pick-up and drop-off photos": "Fotos de recogida y entrega", "Message the courier": "Escribir al mensajero", "Call": "Llamar"}); } catch (x) { /* English stays */ }
  async function loadConfig() { try { S.cfg = await apiFetch('GET', '/send/config'); } catch (x) { S.cfg = null; } return S.cfg; }

  // ── where it lives in the app ──────────────────────────────────────────
  if (typeof window.goToProviderDashboard !== 'function') {
    window.goToProviderDashboard = async function (key) {
      showScreen('screen-provider'); await refreshNotifications(); renderNavbar('navbar-provider', 'provider'); await initProviderDash();
      if (key) selectProviderSection(key);
    };
  }
  // However the page gets drawn (the menu, a refresh of the dashboard, a change of language), it fills itself in.
  let loading = null;
  function fillSoon() { setTimeout(() => { const b = el('send-body'); if (b && !b.__filled && !loading) loading = loadPage().finally(() => { loading = null; }); }, 0); }
  function section() {
    fillSoon();
    return `<div class="dash-header"><div><div class="dash-title">${e(tr('Delivery'))}</div><div class="dash-sub">${e(tr('Send a parcel across town, or have a courier do your shopping'))}</div></div></div><div id="send-body"><div class="panel">${e(tr('Loading…'))}</div></div>`;
  }
  CUSTOMER_SECTIONS.send = section;
  PROVIDER_SECTIONS.send = section;
  if (typeof ADMIN_SECTIONS !== 'undefined') ADMIN_SECTIONS.send = () => `<div class="dash-header"><div><div class="dash-title">${e(tr('Delivery'))}</div><div class="dash-sub">${e(tr('Parcels and shopping runs: where they are on, and the latest deliveries'))}</div></div></div><div id="send-admin-body"><div class="panel">${e(tr('Loading…'))}</div></div>`;
  { const f = selectCustomerSection; selectCustomerSection = function (key) { stopPoll(); const r = f.apply(this, arguments); return r; }; }
  { const f = selectProviderSection; selectProviderSection = function (key) { stopPoll(); const r = f.apply(this, arguments); return r; }; }
  { const f = selectAdminSection; selectAdminSection = function (key) { const r = f.apply(this, arguments); if (key === 'send') loadAdmin(); if (key === 'settings') loadServices(); return r; }; }
  // v227: a service the team switched off says "Coming soon" instead of opening (the server refuses it too).
  (function guardSwitchedOff() {
    const off = (k) => typeof window.trothenServiceOff === 'function' && window.trothenServiceOff(k) && !(AUTH.user && AUTH.user.role === 'admin');
    const SOON = { services: 'Hiring pros is coming soon.', market: 'The Market is coming soon.', rentals: 'Rentals are coming soon.' };
    const say = (k) => { confirmDialog(tr(SOON[k]), { confirmLabel: tr('OK'), hideCancel: true }); };
    const wrap = (name, keyOf) => { const f = window[name]; if (typeof f !== 'function' || f.__off) return; const w = function () { const k = keyOf.apply(this, arguments); if (k && off(k)) return say(k); return f.apply(this, arguments); }; w.__off = true; window[name] = w; };
    wrap('openMarket', (tab) => (tab === 'rentals' ? 'rentals' : 'market'));
    wrap('openPublicMarket', () => 'market');
    wrap('marketTab', (t) => (t === 'rentals' ? 'rentals' : null));
    wrap('openPostJobModal', () => 'services');
    wrap('openBooking', () => 'services');
    // function declarations are also called by their plain name: point those at the guarded ones
    try { openPostJobModal = window.openPostJobModal; openBooking = window.openBooking; } catch (x) { /* called through window */ }
  })();
  // v227: Admin → Settings → Services: switch Rides and Delivery on or off. Off, nobody can use it and
  // the home page says "Coming soon"; on, the countries chosen in Admin → Rides and Admin → Delivery apply.
  const SERVICE_WORDS = { services: ['Hiring pros', 'Admin → Categories', 'categories'], rides: ['Rides', 'Admin → Rides', 'rides'], market: ['Market', 'Admin → Market', 'market'], rentals: ['Rentals', 'Admin → Market', 'market'], delivery: ['Delivery', 'Admin → Delivery', 'send'] };
  async function loadServices() {
    const main = el('admin-main'); if (!main) return;
    let o; try { o = await apiFetch('GET', '/admin/services'); } catch (x) { return; }
    const where = (k) => (k === 'rides' ? o.rideCountries : k === 'delivery' ? o.sendCountries : o.liveCountries || []).join(', ') || tr('no country yet');
    const html = `<div class="panel" id="services-panel"><div class="panel-title">${e(tr('Services'))}</div>
      <p style="font-size:14px;color:var(--slate);margin:-4px 0 12px;">${e(tr('Switch a service off and nobody can use it: the home page says "Coming soon". Switch it on and it opens in the countries chosen on its own page.'))}</p>
      ${o.services.map(sv => { const w = SERVICE_WORDS[sv.key]; return `<div style="display:flex;align-items:center;gap:14px;padding:12px 0;border-top:1px solid var(--border);flex-wrap:wrap;">
        <div style="flex:1;min-width:200px;"><div style="font-weight:700;color:var(--navy);">${e(tr(w[0]))}</div><div style="font-size:13.5px;color:var(--slate);">${e(sv.on ? (['rides', 'delivery'].includes(sv.key) ? trf('On in {c}', { c: where(sv.key) }) : tr('On wherever Trothen is live')) : tr('Off: the home page says Coming soon'))} · <a href="#" onclick="event.preventDefault();selectAdminSection('${w[2]}')" style="color:var(--teal);">${e(tr(w[1]))}</a></div></div>
        <label class="svc-switch" style="display:inline-flex;align-items:center;gap:8px;cursor:${o.canEdit ? 'pointer' : 'default'};font-weight:600;">
          <input type="checkbox" role="switch" ${sv.on ? 'checked' : ''} ${o.canEdit ? '' : 'disabled'} aria-label="${e(trf('{s} on', { s: tr(w[0]) }))}" onchange="servicesSwitch('${sv.key}', this.checked)" style="width:20px;height:20px;"/>${e(tr(sv.on ? 'On' : 'Off'))}</label></div>`; }).join('')}
      ${o.canEdit ? '' : `<p style="font-size:13px;color:var(--slate);">${e(tr('Only a super admin can change these.'))}</p>`}</div>`;
    const old = el('services-panel');
    if (old) { old.outerHTML = html; return; }
    const head = main.querySelector('.dash-header');
    if (head) head.insertAdjacentHTML('afterend', html); else main.insertAdjacentHTML('afterbegin', html);
  }
  window.servicesSwitch = async function (key, on) {
    const name = tr(SERVICE_WORDS[key][0]);
    if (!on && true !== await confirmDialog(trf('Switch {s} off? Nobody can use it until you switch it on again, and the home page says Coming soon. What is already on its way carries on.', { s: name }), { confirmLabel: trf('Switch {s} off', { s: name }), cancelLabel: tr('Keep it on'), danger: true })) { loadServices(); return; }
    try { await apiFetch('PUT', '/admin/services', { key, on }); if (typeof window.homeRefreshServices === 'function') window.homeRefreshServices(); menuFor = null; showToast(trf(on ? '{s} is on' : '{s} is off: Coming soon', { s: name })); } catch (x) { showToast(x.message || 'Could not save'); }
    loadServices();
  };
  function addNav(items, afterKey, item) {
    if (items.some(i => i.key === item.key)) return false;
    const at = items.findIndex(i => i.key === afterKey);
    items.splice(at === -1 ? items.length : at + 1, 0, item);
    return true;
  }
  { const f = getAdminNavItems; getAdminNavItems = function () { const items = f.apply(this, arguments).slice(); const u = AUTH.user || {}; if (!u.adminDepartment || ['verification', 'customer_service'].includes(u.adminDepartment)) addNav(items, 'rides', { key: 'send', label: 'Delivery', icon: '🚚' }); return items; }; }
  let menuFor = null;
  async function checkMenu() {
    if (!BACKEND_AVAILABLE || !AUTH.user || menuFor === AUTH.user.id + AUTH.user.role) return;
    const role = AUTH.user.role;
    if (role !== 'customer' && role !== 'provider') return;
    const cfg = await loadConfig();
    if (!cfg || !cfg.availableHere) return;
    menuFor = AUTH.user.id + role;
    const items = role === 'customer' ? CUSTOMER_NAV_ITEMS : PROVIDER_NAV_ITEMS;
    const added = addNav(items, role === 'customer' ? (items.some(i => i.key === 'rides') ? 'rides' : 'bookings') : (items.some(i => i.key === 'rides') ? 'rides' : 'contracts'), { key: 'send', label: role === 'customer' ? 'Delivery' : 'Send a delivery', icon: '📦' });
    const box = el(role === 'customer' ? 'customer-nav' : 'provider-nav');
    if (added && box) { const it = items.find(i => i.key === box.dataset.cur) || items[0]; renderDashNav(box.id, items, it.key, role === 'customer' ? 'selectCustomerSection' : 'selectProviderSection'); }
  }
  { const f = updateCustomerSidebar; updateCustomerSidebar = function () { const r = f.apply(this, arguments); checkMenu(); return r; }; }
  { const f = updateProviderSidebar; updateProviderSidebar = function () { const r = f.apply(this, arguments); checkMenu(); return r; }; }
  function stopPoll() { if (S.poll) { clearInterval(S.poll); S.poll = null; } }

  // ── the sender's page ──────────────────────────────────────────────────
  async function loadPage(opts) {
    if (!el('send-body')) return;
    const quiet = opts && opts.quiet;
    if (!S.cfg || !quiet) await loadConfig();
    try { S.list = (await apiFetch('GET', '/send/mine')).deliveries || []; } catch (x) { const box = el('send-body'); if (!quiet && box) box.innerHTML = `<div class="panel">${e(x.message || tr('Could not load'))}</div>`; return; }
    const box = el('send-body'); if (!box) return; // the page as it is now (it may have been drawn again meanwhile)
    box.__filled = true;
    const html = listHTML();
    const listBox = el('send-list');
    if (quiet && listBox) { if (listBox.__html !== html) { listBox.innerHTML = html; listBox.__html = html; } return; }
    if (!S.cfg || !S.cfg.availableHere) {
      box.innerHTML = `<div class="panel"><div class="panel-title">${e(tr('Delivery is not open where you are yet'))}</div><p style="color:var(--slate);">${e(tr('It will show here as soon as couriers can take deliveries in your country.'))}</p></div><div id="send-list">${html}</div>`;
      return;
    }
    box.innerHTML = `<div id="send-list">${html}</div>${formHTML()}`;
    const lb = el('send-list'); if (lb) lb.__html = html;
    drawPins();
    stopPoll();
    if (S.list.some(d => OPEN.includes(d.status))) S.poll = setInterval(() => { if (!document.hidden && el('send-body')) loadPage({ quiet: true }); else if (!el('send-body')) stopPoll(); }, 12000);
  }
  window.sendReload = () => loadPage();
  window.sendRefresh = () => loadPage({ quiet: true }); // live updates (live.js) can call this

  const STATUS = {
    awaiting_payment: 'Waiting for your payment', pending_provider_confirmation: 'Finding a courier', active: 'On the way',
    completed: 'Delivered', cancelled: 'Cancelled', declined: 'No courier took it', expired: 'No courier took it', disputed: 'Problem reported',
  };
  function stepWords(d) {
    if (d.status === 'pending_provider_confirmation') return tr('Finding the nearest courier. This usually takes a few minutes.');
    if (d.status !== 'active') return '';
    if (d.droppedOffAt) return d.droppedWithCode ? tr('Handed over with the code.') : tr('The courier says it was dropped off, without the code. Check it arrived.');
    if (d.kind === 'shopping') return d.shopping && d.shopping.receiptAt ? tr('Bought. The courier is bringing your shopping.') : tr('The courier is doing your shopping.');
    return d.pickupPhotoAt ? tr('Collected. The courier is taking it to the receiver.') : tr('The courier is going to collect it.');
  }
  // v231: where it is, as delivery apps show it: one line per step, with the time it happened
  function timelineHTML(d) {
    const t = d.timeline || {};
    const steps = [['requested', 'Requested'], ['accepted', 'Courier accepted'], ...(d.kind === 'shopping' ? [['bought', 'Shopping bought'], ['collected', 'On the way to you']] : [['collected', 'Collected']]), ['delivered', 'Delivered']];
    if (!['pending_provider_confirmation', 'active', 'completed', 'awaiting_payment'].includes(d.status)) return '';
    const time = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const firstOpen = steps.findIndex(([k]) => !t[k]);
    return `<ol class="send-steps" aria-label="${e(tr('Delivery progress'))}" style="list-style:none;margin:10px 0 4px;padding:0;display:flex;gap:0;">${steps.map(([k, label], i) => {
      const done = !!t[k], now = i === firstOpen && d.status !== 'completed';
      return `<li style="flex:1;min-width:0;position:relative;padding-top:18px;text-align:center;font-size:12px;line-height:1.3;color:${done ? 'var(--navy)' : 'var(--slate)'};${now ? 'font-weight:700;' : ''}">
        <span aria-hidden="true" style="position:absolute;top:4px;left:${i ? '0' : '50%'};right:${i === steps.length - 1 ? '50%' : '0'};height:3px;background:${done ? '#1E7A4C' : '#CDD6E0'};"></span>
        <span aria-hidden="true" style="position:absolute;top:0;left:50%;transform:translateX(-50%);width:11px;height:11px;border-radius:50%;background:${done ? '#1E7A4C' : now ? '#C2410C' : '#fff'};border:2px solid ${done ? '#1E7A4C' : now ? '#C2410C' : '#CDD6E0'};"></span>
        <span class="sr-only">${e(tr(done ? 'Done:' : now ? 'Now:' : 'Next:'))} </span>${e(tr(label))}${done ? `<span style="display:block;font-weight:400;color:var(--slate);">${e(time(t[k]))}</span>` : ''}</li>`; }).join('')}</ol>`;
  }
  function cardHTML(d) {
    const open = OPEN.includes(d.status);
    const c = d.courier || {};
    const title = d.kind === 'shopping' ? tr('Shopping run') : trf('{size} parcel', { size: tr(SIZE_LABEL[d.size] || d.size) });
    const code = d.dropoffCode ? `<div style="margin:10px 0;padding:12px 14px;border-radius:12px;background:#EEF3FA;border:1px solid #C9D8EC;">
        <div style="font-size:13px;color:var(--slate);">${e(tr(d.kind === 'shopping' ? 'Your code. Give it to the courier when your shopping arrives.' : 'The receiver\'s code. The courier hands it over only for this code.'))}</div>
        <div style="font-size:30px;font-weight:800;letter-spacing:6px;color:var(--navy);margin-top:2px;" aria-label="${e(tr('Code'))} ${e(d.dropoffCode.split('').join(' '))}">${e(d.dropoffCode)}</div>
        ${d.kind === 'parcel' && d.receiver ? `<div style="font-size:13px;color:var(--slate);margin-top:4px;">${e(trf('Send it to {name}. Trothen also texts it to them when the courier accepts, where texts are set up.', { name: d.receiver.name }))}</div>` : ''}</div>` : '';
    const shop = d.shopping ? `<div style="font-size:14px;margin-top:6px;"><strong>${e(tr('List'))}:</strong> ${e(d.shopping.list)}${d.shopping.shop ? ` · <strong>${e(tr('Shop'))}:</strong> ${e(d.shopping.shop)}` : ''}</div>
        <div style="font-size:14px;margin-top:4px;">${e(tr('Budget'))}: ${money(d.shopping.budget, d.local)}${d.shopping.spent != null ? ` · ${e(tr('Spent'))}: <strong>${money(d.shopping.spent, d.local)}</strong>${d.shopping.unspent > 0.009 ? ` · ${e(tr('Coming back to you'))}: ${money(d.shopping.unspent, d.local)}` : ''}` : ''}</div>
        ${(d.shopping.receiptPhotos || []).length ? `<div style="display:flex;gap:6px;margin-top:6px;">${d.shopping.receiptPhotos.map(u => (typeof v105Photo === 'function' ? v105Photo(u, 64) : '')).join('')}</div>` : ''}` : '';
    const pay = d.cash ? tr(d.payer === 'receiver' ? 'Cash: the receiver pays the courier at drop-off.' : 'Cash: you pay the courier at pick-up.') : '';
    const acts = [];
    if (d.payment && typeof handlePaymentStep === 'function') acts.push(`<button class="confirm-btn" style="width:auto;padding:0 18px;" onclick="sendPay(${jsArg(d.id)})">${e(tr('How to pay'))}</button>`);
    if (d.canConfirm) acts.push(`<button class="btn-sm btn-sm-primary" onclick="sendArrived(${jsArg(d.id)})">${e(tr('It arrived'))}</button>`);
    if (d.status === 'active' || d.pickupPhotoAt) acts.push(`<button class="btn-sm btn-sm-outline" onclick="openHandover(${jsArg(d.id)})">📷 ${e(tr('Pick-up and drop-off photos'))}</button>`);
    if (d.contacts && d.contacts.courier) acts.push(`<button class="btn-sm btn-sm-outline" onclick="(AUTH.user.role === 'provider' ? selectProviderSection : selectCustomerSection)('messages')">💬 ${e(tr('Message the courier'))}</button>`);
    if (d.contacts && d.contacts.courier && d.contacts.courier.phone) acts.push(`<a class="btn-sm btn-sm-outline" href="tel:${e(d.contacts.courier.phone)}">📞 ${e(tr('Call'))}</a>`);
    if (d.status === 'completed' && d.reviewed === false && d.courier && typeof openReviewForm === 'function') acts.push(`<button class="btn-sm btn-sm-outline" onclick="openReviewForm(${jsArg(d.id)}, ${jsArg(d.courier.name)})">★ ${e(tr('Rate the courier'))}</button>`); // v228
    if (d.canCancel) acts.push(`<button class="btn-sm btn-sm-ghost" onclick="sendCancel(${jsArg(d.id)})">${e(tr('Cancel'))}</button>`);
    if (['active', 'completed'].includes(d.status) && typeof openDisputeForm === 'function') acts.push(`<button class="btn-sm btn-sm-ghost" onclick="openDisputeForm(${jsArg(d.id)})">${e(tr('Report a problem'))}</button>`);
    return `<div class="panel send-card" data-id="${e(d.id)}" style="${open ? 'border-left:4px solid #C2410C;' : ''}">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:baseline;">
        <div style="font-weight:800;color:var(--navy);font-size:16px;">${e(title)} <span style="font-weight:400;color:var(--slate);font-size:13.5px;">#${e(d.number)}</span></div>
        <span class="badge ${d.status === 'completed' ? 'badge-success' : open ? 'badge-warning' : 'badge-neutral'}">${e(tr(STATUS[d.status] || d.status))}</span>
      </div>
      <div style="font-size:14px;margin-top:6px;line-height:1.6;">
        ${d.kind === 'parcel' ? `<div>📦 ${e(d.what)}${d.declaredValueUsd != null ? ` · ${e(tr('worth'))} ${money(d.declaredValueUsd, d.local)}` : ''}</div>` : ''}
        <div><strong>${e(tr(d.kind === 'shopping' ? 'Shop' : 'From'))}:</strong> ${e(d.pickup.place)}</div>
        <div><strong>${e(tr('To'))}:</strong> ${e(d.dropoff.address)}${d.receiver ? ` · ${e(d.receiver.name)}${d.receiver.phone ? ` (${e(d.receiver.phone)})` : ''}` : ''}</div>
        ${c.name ? `<div><strong>${e(tr('Courier'))}:</strong> ${e(c.name)}${c.vehicle ? ` · ${e(tr(VEHICLE_WORD[c.vehicle] || c.vehicle))}` : ''}${c.plate ? ` · ${e(tr('plate'))} <strong>${e(c.plate)}</strong>` : ''}${c.rating ? ` · ★ ${e(Number(c.rating).toFixed(1))}` : ''}</div>` : ''}
        <div><strong>${e(tr('Price'))}:</strong> ${money(d.price, d.local)}${d.cash ? ` · ${e(pay)}` : d.totalPaid != null ? ` · ${e(tr('Paid in the app, held by Trothen until it is handed over'))}` : ''}</div>
      </div>
      ${shop}
      ${timelineHTML(d)}
      ${stepWords(d) ? `<div style="margin-top:8px;font-size:14px;color:var(--navy);font-weight:600;">${e(stepWords(d))}</div>` : ''}
      ${d.courierAt ? `<div style="font-size:13.5px;color:var(--slate);margin-top:4px;">📍 ${e(trf('The courier was here {m}', { m: agoWords(d.courierAt.at) }))} ${typeof mapsLink === 'function' ? mapsLink(d.courierAt) : ''}</div>` : ''}
      ${code}
      ${acts.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">${acts.join('')}</div>` : ''}
    </div>`;
  }
  function agoWords(at) { const m = Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 60000)); return m < 1 ? tr('just now') : trf('{m} min ago', { m }); }
  function listHTML() {
    const open = S.list.filter(d => OPEN.includes(d.status)), past = S.list.filter(d => !OPEN.includes(d.status));
    return `${open.map(cardHTML).join('')}${past.length ? `<details class="panel" style="padding-top:12px;"><summary style="cursor:pointer;font-weight:700;color:var(--navy);">${e(tr('Past deliveries'))} (${past.length})</summary><div style="margin-top:10px;">${past.slice(0, 20).map(cardHTML).join('')}</div></details>` : ''}`;
  }

  // ── the form ───────────────────────────────────────────────────────────
  function pinBlock(prefix, label, hint) {
    return `<div class="form-group" id="${prefix}-where">
      <label class="form-label">${e(tr(label))}</label>
      ${hint ? `<div class="ver-note" style="margin-bottom:8px;">${e(tr(hint))}</div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn-sm btn-sm-outline" id="${prefix}-pin-btn" onclick="pinJobLocation('${prefix}')">${e(tr('Use my location'))}</button>
        <button type="button" class="btn-sm btn-sm-outline" onclick="openMapPicker('${prefix}')">${e(tr('Choose on a map'))}</button>
      </div>
      <div id="${prefix}-pin-status" style="font-size:13.5px;margin-top:8px;" aria-live="polite"></div>
      <details style="margin-top:8px;"><summary style="font-size:13.5px;cursor:pointer;color:var(--teal);">${e(tr('Type the location instead'))}</summary>
        <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;"><input class="form-input" type="text" id="${prefix}-typed-loc" placeholder="6.3156, -10.8074  or  6CRF858V+62" style="flex:1;min-width:200px;"/><button type="button" class="btn-sm btn-sm-outline" onclick="useTypedJobLocation('${prefix}')">${e(tr('Use this'))}</button></div></details>
      <label class="form-label" style="margin-top:10px;" for="${prefix}-name">${e(tr('Place name and directions'))} <span aria-hidden="true" style="color:#A23A22;">*</span></label>
      <input class="form-input" type="text" id="${prefix}-name" maxlength="140" required aria-required="true" placeholder="${e(tr('e.g. Red Light market, blue gate behind the Total station'))}"/>
    </div>`;
  }
  function opt(group, value, label, sub, on) {
    return `<label style="display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1.5px solid ${on ? '#1C5DB0' : 'var(--border)'};border-radius:12px;cursor:pointer;background:${on ? '#EEF3FA' : '#fff'};">
      <input type="radio" name="${group}" value="${e(value)}" ${on ? 'checked' : ''} onchange="sendSet('${group}', this.value)" style="margin-top:3px;"/>
      <span><strong style="color:var(--navy);">${e(tr(label))}</strong>${sub ? `<span style="display:block;font-size:13px;color:var(--slate);">${e(tr(sub))}</span>` : ''}</span></label>`;
  }
  function formHTML() {
    const f = S.form, c = S.cfg, shopping = f.kind === 'shopping', loc = local();
    const cur = loc ? loc.symbol : 'US$';
    const max = c.maxValueUsd;
    const maxWords = loc ? `${loc.symbol}${Math.round(max * loc.rate).toLocaleString()}` : `$${max}`;
    const kindBtn = (k, label) => `<button type="button" class="btn-sm ${f.kind === k ? 'btn-sm-primary' : 'btn-sm-outline'}" aria-pressed="${f.kind === k}" onclick="sendSet('kind','${k}')">${e(tr(label))}</button>`;
    const pays = [opt('payment', 'app', 'Pay in the app', 'Trothen holds it until the receiver\'s code is given', f.payment === 'app')];
    if (c.cashEnabled && !shopping) { pays.push(opt('payment', 'cash_sender', 'Cash: I pay at pick-up', '', f.payment === 'cash_sender')); pays.push(opt('payment', 'cash_receiver', 'Cash: the receiver pays at drop-off', '', f.payment === 'cash_receiver')); }
    return `<div class="panel" id="send-form">
      <div class="panel-title">${e(tr('New delivery'))}</div>
      <div role="group" aria-label="${e(tr('What kind of delivery'))}" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">${kindBtn('parcel', 'Send a parcel')}${kindBtn('shopping', 'Shopping run')}</div>
      ${!c.verified ? `<div class="ver-note" style="margin-bottom:12px;border-left:3px solid #C98A2B;padding-left:10px;">${e(tr('Deliveries are for ID-verified customers. Verify your identity first, in Verification.'))}</div>` : ''}
      ${pinBlock('sendfrom', shopping ? 'Which shop or market?' : 'Where does the courier collect it?', shopping ? 'Pin the shop or market. The courier buys your things there.' : '')}
      ${pinBlock('sendto', shopping ? 'Where should it be brought?' : 'Where is it going?', '')}
      <fieldset style="border:0;padding:0;margin:0 0 12px;"><legend class="form-label">${e(tr(shopping ? 'How big is the shopping?' : 'How big is it?'))}</legend>
        <div style="display:grid;gap:8px;">${(c.sizes || []).map(s => opt('size', s, SIZE_LABEL[s] || s, ((c.sizeWords || {})[s] || '').replace(/^[^:]+:\s*/, '').replace(/^./, (x) => x.toUpperCase()), f.size === s)).join('')}</div></fieldset>
      ${shopping ? `
        <div class="form-group"><label class="form-label" for="send-list-text">${e(tr('Shopping list'))}</label><textarea class="form-input" id="send-list-text" rows="4" maxlength="800" placeholder="${e(tr('e.g. 2 bags of rice (25 kg), 1 gallon of palm oil, 6 onions'))}"></textarea></div>
        <div class="form-group"><label class="form-label" for="send-shop">${e(tr('Shop name'))} <small style="font-weight:400;color:var(--slate);">${e(tr('optional'))}</small></label><input class="form-input" id="send-shop" maxlength="120"/></div>
        <div class="form-group"><label class="form-label" for="send-budget">${e(tr('The most the courier may spend'))} (${e(cur)})</label><input class="form-input" id="send-budget" type="number" min="0" step="${loc ? 50 : 1}" inputmode="decimal"/>
          <div style="font-size:12.5px;color:var(--slate);margin-top:4px;">${e(trf('Up to {m}. You pay it with the delivery, in the app. The courier adds a photo of the receipt, and Trothen gives you back what was not spent.', { m: maxWords }))}</div></div>`
      : `
        <div class="form-group"><label class="form-label" for="send-what">${e(tr('What are you sending?'))}</label><input class="form-input" id="send-what" maxlength="200" placeholder="${e(tr('e.g. A pair of shoes in a box'))}"/></div>
        <div class="form-group"><label class="form-label" for="send-value">${e(tr('What is it worth?'))} (${e(cur)})</label><input class="form-input" id="send-value" type="number" min="0" step="${loc ? 50 : 1}" inputmode="decimal"/>
          <div style="font-size:12.5px;color:var(--slate);margin-top:4px;">${e(trf('Up to {m}. Send anything worth more yourself.', { m: maxWords }))}</div></div>
        <fieldset style="border:0;padding:0;margin:0 0 12px;"><legend class="form-label">${e(tr('Who receives it?'))}</legend>
          <div class="dates-row">
            <div class="form-group"><label class="form-label" for="send-rname">${e(tr('Name'))}</label><input class="form-input" id="send-rname" maxlength="60" autocomplete="off"/></div>
            <div class="form-group"><label class="form-label" for="send-rphone">${e(tr('Phone number'))}</label><input class="form-input" id="send-rphone" type="tel" maxlength="20" placeholder="+231 77 123 4567"/></div>
          </div>
          <label style="display:flex;gap:8px;align-items:flex-start;font-size:13.5px;"><input type="checkbox" id="send-ragreed" style="margin-top:3px;"/> <span>${e(tr('They agreed to me sharing their number with the courier, and to Trothen texting them the code.'))}</span></label>
        </fieldset>`}
      <fieldset style="border:0;padding:0;margin:0 0 12px;"><legend class="form-label">${e(tr('How it is paid'))}</legend><div style="display:grid;gap:8px;">${pays.join('')}</div>
        ${shopping ? `<div style="font-size:12.5px;color:var(--slate);margin-top:6px;">${e(tr('A shopping run is paid in the app, because the courier spends money on it.'))}</div>` : ''}</fieldset>
      <details style="margin-bottom:10px;"><summary style="cursor:pointer;font-weight:600;color:var(--navy);">${e(tr('What couriers can\'t carry'))}</summary><ul style="margin:8px 0 0 18px;font-size:14px;line-height:1.6;">${(c.prohibited || []).map(x => `<li>${e(tr(x))}</li>`).join('')}</ul></details>
      <label style="display:flex;gap:8px;align-items:flex-start;font-size:14px;margin-bottom:12px;"><input type="checkbox" id="send-agree" style="margin-top:3px;"/> <span>${e(tr(shopping ? 'Nothing on my list is on that list.' : 'It is nothing on that list, and it is packed so it can be carried safely.'))}</span></label>
      <button class="confirm-btn" id="send-quote-btn" onclick="sendQuote()">${e(tr('See the price'))}</button>
      <div id="send-quote" style="margin-top:12px;"></div>
      <p style="font-size:12.5px;color:var(--slate);margin-top:12px;">${e(tr('Free to cancel until the courier collects it. If something is lost or damaged, report a problem within 24 hours: the team looks at the pick-up and drop-off photos.'))}</p>
    </div>`;
  }
  // Keep what was typed when the form is drawn again (a kind, size or payment chosen).
  const FIELDS = ['sendfrom-name', 'sendto-name', 'send-list-text', 'send-shop', 'send-budget', 'send-what', 'send-value', 'send-rname', 'send-rphone'];
  function keepTyped() { const v = {}; for (const id of FIELDS) { const x = el(id); if (x) v[id] = x.value; } const a = el('send-agree'), r = el('send-ragreed'); v.agree = a && a.checked; v.ragreed = r && r.checked; return v; }
  function putTyped(v) { for (const id of FIELDS) { const x = el(id); if (x && v[id] != null) x.value = v[id]; } const a = el('send-agree'), r = el('send-ragreed'); if (a) a.checked = !!v.agree; if (r) r.checked = !!v.ragreed; }
  function drawPins() { if (typeof renderJobPin === 'function') { renderJobPin('sendfrom'); renderJobPin('sendto'); } }
  window.sendSet = function (what, value) {
    const v = keepTyped();
    S.form[what] = value;
    if (what === 'kind' && value === 'shopping') S.form.payment = 'app';
    const box = el('send-form'); if (!box) return;
    box.outerHTML = formHTML();
    putTyped(v); drawPins();
  };
  function readForm() {
    const f = S.form, from = JOB_PIN.sendfrom, to = JOB_PIN.sendto;
    if (!from) return { error: tr(f.kind === 'shopping' ? 'Pin the shop or market.' : 'Pin where the courier collects it.') };
    if (!to) return { error: tr('Pin where it is going.') };
    if (((el('sendfrom-name') || {}).value || '').trim().length < 3) return { error: tr(f.kind === 'shopping' ? 'Give the shop a name or directions a courier can find.' : 'Give the pick-up place a name or directions a courier can find.') };
    if (((el('sendto-name') || {}).value || '').trim().length < 3) return { error: tr('Give the drop-off place a name or directions a courier can find.') };
    const nm = (id) => (el(id) || {}).value || '';
    const body = {
      kind: f.kind, size: f.size, payment: f.kind === 'shopping' ? 'app' : f.payment, currency: local() ? 'local' : 'usd', payCurrency: local() ? 'local' : 'usd',
      pickup: { latitude: from.latitude, longitude: from.longitude, accuracyM: from.accuracyM, address: nm('sendfrom-name').trim() || undefined },
      dropoff: { latitude: to.latitude, longitude: to.longitude, accuracyM: to.accuracyM, address: nm('sendto-name').trim() || undefined },
      agreeRules: !!(el('send-agree') && el('send-agree').checked),
    };
    if (f.kind === 'shopping') Object.assign(body, { list: nm('send-list-text').trim(), shop: nm('send-shop').trim(), budget: nm('send-budget') });
    else Object.assign(body, { what: nm('send-what').trim(), declaredValue: nm('send-value'), receiver: { name: nm('send-rname').trim(), phone: nm('send-rphone').trim(), agreed: !!(el('send-ragreed') && el('send-ragreed').checked) } });
    if (!body.agreeRules) return { error: tr('Please confirm it is nothing couriers can\'t carry.') };
    return { body };
  }
  window.sendQuote = async function () {
    const r = readForm(); const out = el('send-quote');
    if (r.error) { showToast(r.error); if (out) out.innerHTML = `<div class="ver-note" role="alert" style="border-left:3px solid #C0392B;padding-left:10px;">${e(r.error)}</div>`; return; }
    const b = r.body, btn = el('send-quote-btn');
    if (btn) { btn.disabled = true; btn.textContent = tr('Working out the price…'); }
    try {
      const q = await apiFetch('GET', `/send/couriers?pLat=${b.pickup.latitude}&pLng=${b.pickup.longitude}&dLat=${b.dropoff.latitude}&dLng=${b.dropoff.longitude}&size=${encodeURIComponent(b.size)}${b.payment !== 'app' ? '&cash=1' : ''}`);
      S.quote = { q, body: b };
      out.innerHTML = quoteHTML(q);
    } catch (x) { out.innerHTML = `<div class="ver-note" role="alert" style="border-left:3px solid #C0392B;padding-left:10px;">${e(x.message || tr('Could not find couriers'))}</div>`; }
    if (btn) { btn.disabled = false; btn.textContent = tr('See the price'); }
  };
  // v231: one price, worked out from the nearest courier who can carry it, with what is paid now
  function quoteHTML(q) {
    if (!q.couriers || !q.couriers.length) {
      const why = q.tooSmall ? tr('The couriers near you can\'t carry something this big. Choose a smaller size, or try again later.') : tr('No courier near you can take this right now. Try again in a little while.');
      return `<div class="ver-note" role="status" style="border-left:3px solid #C98A2B;padding-left:10px;">${e(why)}</div>`;
    }
    const c = q.couriers[0], b = S.quote ? S.quote.body : {}, f = S.form, loc = local();
    const price = Number(c.price), app = b.payment === 'app';
    const fee = app ? Math.round(price * (S.cfg.feePercent || 0)) / 100 : 0;
    const budgetUsd = f.kind === 'shopping' ? (loc ? Number(b.budget || 0) / loc.rate : Number(b.budget || 0)) : 0;
    const row = (label, v, strong) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:4px 0;${strong ? 'border-top:1px solid var(--border);margin-top:4px;padding-top:8px;font-weight:800;color:var(--navy);' : ''}"><span>${e(label)}</span><span>${v}</span></div>`;
    S.quotePrice = price;
    return `<div style="border:1px solid var(--border);border-radius:12px;padding:14px 16px;background:#fff;">
      <div style="font-size:14px;color:var(--slate);margin-bottom:8px;">${e(tr(VEHICLE_WORD[c.vehicle] || c.vehicle))} · ${e(q.distanceWords || '')}${c.etaMin ? ` · ${e(trf('a courier is about {m} min away', { m: c.etaMin }))}` : ''}</div>
      ${row(tr('Delivery'), money(price))}
      ${fee ? row(trf('Trothen service fee ({p}%)', { p: S.cfg.feePercent }), money(fee)) : ''}
      ${budgetUsd ? row(tr('Shopping budget (what is not spent comes back to you)'), money(budgetUsd)) : ''}
      ${app ? row(tr('You pay now, held by Trothen until it is delivered'), money(price + fee + budgetUsd), true) : row(tr(b.payment === 'cash_receiver' ? 'The receiver pays the courier in cash' : 'You pay the courier in cash at pick-up'), money(price), true)}
      <button class="confirm-btn" style="margin-top:12px;" onclick="sendGo(null)">${e(tr('Request delivery'))}</button>
      <div style="font-size:12.5px;color:var(--slate);margin-top:6px;">${e(tr('The nearest courier is asked first. If they can\'t take it, Trothen asks the next one, at the same price.'))}</div></div>`;
  }
  window.sendGo = async function (courierId, price) {
    if (!S.quote) return;
    const r = readForm(); if (r.error) return showToast(r.error);
    const body = { ...r.body, ...(courierId ? { courierId, expectedPrice: price } : {}) };
    try {
      const res = await apiFetch('POST', '/send', body);
      S.quote = null; JOB_PIN.sendfrom = null; JOB_PIN.sendto = null;
      if (res.payment && typeof handlePaymentStep === 'function' && handlePaymentStep(res.payment)) { loadPage(); return; }
      showToast(tr('Requested. Finding the nearest courier.'));
      await loadPage();
      const top = el('send-list'); if (top) top.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (x) {
      if (x && x.data && x.data.code === 'VERIFY_IDENTITY' && typeof selectCustomerSection === 'function') { showToast(x.message); return; }
      showToast(x.message || tr('Could not send'));
      if (x && x.data && ['PRICE_CHANGED', 'PICK_COURIER'].includes(x.data.code)) window.sendQuote();
    }
  };
  window.sendPay = function (id) { const d = S.list.find(x => x.id === id); if (d && d.payment) handlePaymentStep(d.payment); };
  window.sendArrived = async function (id) {
    if (true !== await confirmDialog(tr('Did it arrive safely? The courier is paid when you confirm.'), { confirmLabel: tr('Yes, it arrived') })) return;
    try { await apiFetch('POST', `/send/${encodeURIComponent(id)}/received`, {}); showToast(tr('Thank you. The delivery is complete.')); loadPage(); } catch (x) { showToast(x.message || 'Could not save'); }
  };
  window.sendCancel = async function (id) {
    if (typeof cancelCheckFirst === 'function' && !(await cancelCheckFirst(id))) return;
    if (true !== await confirmDialog(tr('Cancel this delivery? What you paid in the app comes back to you.'), { confirmLabel: tr('Cancel the delivery'), cancelLabel: tr('Keep it'), danger: true })) return;
    try { await apiFetch('POST', `/contracts/${encodeURIComponent(id)}/cancel`, { reason: 'other' }); showToast(tr('Cancelled')); loadPage(); } catch (x) { showToast(x.message || 'Could not cancel'); }
  };

  // ── couriers: a job in Deliveries ──────────────────────────────────────
  window.sendJobHTML = function (d) {
    const s = d.send || {};
    const loc = s.local || null;
    const amt = (usd) => money(usd, loc);
    const title = s.kind === 'shopping' ? tr('Shopping run') : trf('{size} parcel', { size: tr(SIZE_LABEL[s.size] || s.size || '') });
    const st = d.status;
    const lines = [];
    if (s.kind === 'shopping') {
      lines.push(`<div>🛒 <strong>${e(tr('Buy'))}:</strong> ${e(s.shopping.list)}${s.shopping.shop ? ` · ${e(s.shopping.shop)}` : ''}</div>`);
      lines.push(`<div>${e(tr('Spend up to'))} <strong>${amt(s.shopping.budget)}</strong>. ${e(tr('Pay at the shop, keep the receipt: Trothen pays you back what you spent, with your delivery price, when you hand it over.'))}</div>`);
      if (s.shopping.spent != null) lines.push(`<div>🧾 ${e(tr('Spent'))}: <strong>${amt(s.shopping.spent)}</strong></div>`);
    } else lines.push(`<div>📦 ${e(s.what || '')}</div>`); // v231: what it is worth stays with the sender
    if (st === 'pending_provider_confirmation') lines.push(`<div>${e([s.pickupAwayKm != null ? trf('Pick-up {k} km from you', { k: Number(s.pickupAwayKm).toFixed(1) }) : '', s.distanceKm != null ? trf('trip {k} km', { k: Number(s.distanceKm).toFixed(1) }) : '', trf('{size}', { size: tr(SIZE_LABEL[s.size] || '') })].filter(Boolean).join(' · '))}</div>`);
    lines.push(`<div><strong>${e(tr(s.kind === 'shopping' ? 'Shop' : 'Collect from'))}:</strong> ${e(d.pickup.place || '')}${s.pickup && s.pickup.note ? ` (${e(s.pickup.note)})` : ''}${typeof pinCodeHTML === 'function' ? pinCodeHTML(d.pickup.location) : ''}${typeof mapsLink === 'function' ? mapsLink(d.pickup.location) : ''}</div>`);
    lines.push(`<div><strong>${e(tr('Take to'))}:</strong> ${e([d.dropoff.landmark, d.dropoff.address].filter(Boolean).join(', '))}${typeof pinCodeHTML === 'function' ? pinCodeHTML(d.dropoff.location) : ''}${typeof mapsLink === 'function' ? mapsLink(d.dropoff.location) : ''}</div>`);
    if (s.receiver && st === 'active') lines.push(`<div><strong>${e(tr('Receiver'))}:</strong> ${e(s.receiver.name)}${s.receiver.phone ? ` · <a href="tel:${e(s.receiver.phone)}">${e(s.receiver.phone)}</a>` : ''}</div>`);
    if (s.contacts && s.contacts.sender && st === 'active') lines.push(`<div><strong>${e(tr('Sender'))}:</strong> ${e(s.contacts.sender.name)}${s.contacts.sender.phone ? ` · <a href="tel:${e(s.contacts.sender.phone)}">${e(s.contacts.sender.phone)}</a>` : ''}</div>`);
    if (s.cash) lines.push(`<div style="color:#7A4B00;font-weight:600;">💵 ${e(s.payer === 'receiver' ? tr('Collect the cash from the receiver at drop-off:') : tr('Collect the cash from the sender at pick-up:'))} ${amt(s.payInCash || s.price)}</div>`);
    if (st === 'active') lines.push(`<div style="color:var(--slate);">${e(tr(d.droppedOffAt ? 'Dropped off.' : s.kind === 'shopping' ? (s.shopping.spent != null ? 'Bought. Take it to the customer, and ask for their code at the door.' : 'Buy the things on the list, then add the receipt.') : d.pickedUpAt ? 'Collected. At the door, ask the receiver for their 4-digit code, then record the drop-off.' : 'Go and collect it. Take a photo of it at pick-up.'))}</div>`);
    if (st === 'pending_provider_confirmation' && d.answerBy) lines.push(`<div style="color:#8C6423;">${e(tr('Answer by'))} ${e(new Date(d.answerBy).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}</div>`);
    if (!['pending_provider_confirmation', 'active'].includes(st) && typeof statusBadge === 'function') lines.push(`<div>${statusBadge(st)}</div>`);
    const acts = [];
    if (st === 'pending_provider_confirmation') acts.push(`<button class="btn-sm btn-sm-primary" onclick="answerDelivery(${jsArg(d.contractId)},'accept')">${e(tr('Accept'))}</button><button class="btn-sm btn-sm-outline" onclick="answerDelivery(${jsArg(d.contractId)},'decline')">${e(tr('Decline'))}</button>`);
    if (st === 'active' && s.kind === 'shopping' && s.shopping.spent == null) acts.push(`<button class="btn-sm btn-sm-primary" onclick="sendReceipt(${jsArg(d.contractId)})">🧾 ${e(tr('Add the receipt'))}</button>`);
    if (st === 'active' && !(s.kind === 'shopping' && s.shopping.spent == null && !d.pickedUpAt)) acts.push(`<button class="btn-sm ${s.kind === 'shopping' && s.shopping.spent == null ? 'btn-sm-outline' : 'btn-sm-primary'}" onclick="openHandover(${jsArg(d.contractId)})">📷 ${e(tr(d.pickedUpAt ? 'Record the drop-off' : 'Record the pick-up'))}</button>`);
    else if (st === 'active') acts.push(`<button class="btn-sm btn-sm-outline" onclick="openHandover(${jsArg(d.contractId)})">📷 ${e(tr('Record the pick-up'))}</button>`);
    return `<div class="delivery-job" style="padding:12px 0;border-top:1px solid var(--border);">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:baseline;"><div style="font-weight:700;color:var(--navy);">${e(title)} <span style="font-weight:400;color:var(--slate);">· #${e(d.number)}</span></div><div style="font-weight:800;color:var(--navy);">${amt(s.price != null ? s.price : d.price)}</div></div>
      <div style="font-size:13.5px;margin-top:4px;line-height:1.6;">${lines.join('')}</div>
      ${acts.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">${acts.join('')}</div>` : ''}
    </div>`;
  };
  const RC = { id: null, photos: [] };
  window.sendReceipt = function (id) {
    RC.id = id; RC.photos = [];
    const loc = (S.cfg && S.cfg.local) || null;
    v105Overlay('send-receipt', `<div class="modal-header"><button class="modal-close" onclick="v105Close('send-receipt')" aria-label="Close">✕</button><h3>${e(tr('Add the receipt'))}</h3><p>${e(tr('A photo of the receipt, and what you spent. The customer sees both.'))}</p></div>
      <div class="modal-body">
        <div id="rc-photos" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;"></div>
        <input type="file" accept="image/*" capture="environment" id="rc-file" style="display:none;" onchange="sendReceiptPhoto(this)"/>
        <button type="button" class="btn-sm btn-sm-outline" id="rc-add" onclick="document.getElementById('rc-file').click()">📷 ${e(tr('Photo of the receipt'))}</button>
        <div class="form-group" style="margin-top:12px;"><label class="form-label" for="rc-spent">${e(tr('What you spent'))} (${e(loc ? loc.symbol : 'US$')})</label><input class="form-input" id="rc-spent" type="number" min="0" step="${loc ? 5 : 0.01}" inputmode="decimal"/></div>
      </div>
      <div class="modal-footer"><button class="confirm-btn" id="rc-save" onclick="sendReceiptSave()">${e(tr('Save'))}</button></div>`);
  };
  window.sendReceiptPhoto = async function (input) {
    const file = input.files && input.files[0]; input.value = ''; if (!file) return;
    const b = el('rc-add'); if (b) { b.disabled = true; b.textContent = tr('Uploading…'); }
    try { const url = await v105UploadPhoto('/handover-photos/upload', file); if (url) RC.photos.push(url); } catch (x) { showToast(x.message || 'Could not upload the photo'); }
    if (b) { b.disabled = false; b.textContent = '📷 ' + tr(RC.photos.length ? 'Another photo' : 'Photo of the receipt'); }
    const box = el('rc-photos'); if (box) box.innerHTML = RC.photos.map(u => (typeof v105Photo === 'function' ? v105Photo(u, 72) : '')).join('');
  };
  window.sendReceiptSave = async function () {
    if (!RC.photos.length) return showToast(tr('Add a photo of the receipt first'));
    const spent = (el('rc-spent') || {}).value;
    if (!(Number(spent) > 0)) return showToast(tr('Type what you spent'));
    if (!S.cfg) await loadConfig();
    try {
      await apiFetch('POST', `/send/${encodeURIComponent(RC.id)}/receipt`, { spent: Number(spent), currency: S.cfg && S.cfg.local ? 'local' : 'usd', photoUrls: RC.photos });
      v105Close('send-receipt'); showToast(tr('Receipt saved. Take the shopping to the customer.'));
      if (typeof loadDeliveries === 'function') loadDeliveries();
    } catch (x) { showToast(x.message || 'Could not save'); }
  };

  // ── the team ───────────────────────────────────────────────────────────
  async function loadAdmin() {
    const box = el('send-admin-body'); if (!box) return;
    let o; try { o = await apiFetch('GET', '/admin/send/overview'); } catch (x) { box.innerHTML = `<div class="panel">${e(x.message || tr('Could not load'))}</div>`; return; }
    const s = o.settings, can = o.canEdit;
    box.innerHTML = `
      <div class="stat-cards" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:14px;">
        <div class="stat-card panel" style="margin:0;"><div style="font-size:13px;color:var(--slate);">${e(tr('On the way now'))}</div><div style="font-size:26px;font-weight:800;color:var(--navy);">${o.counts.open}</div></div>
        <div class="stat-card panel" style="margin:0;"><div style="font-size:13px;color:var(--slate);">${e(tr('Delivered'))}</div><div style="font-size:26px;font-weight:800;color:var(--navy);">${o.counts.completed}</div></div>
        <div class="stat-card panel" style="margin:0;"><div style="font-size:13px;color:var(--slate);">${e(tr('Dropped off without the code'))}</div><div style="font-size:26px;font-weight:800;color:${o.counts.noCode ? '#A23A22' : 'var(--navy)'};">${o.counts.noCode}</div></div>
      </div>
      <div class="panel"><div class="panel-title">${e(tr('Where Delivery is on'))}</div>
        <div class="data-table-wrap"><table class="data-table"><thead><tr><th>${e(tr('Country'))}</th><th>${e(tr('Couriers'))}</th><th>${e(tr('Delivery'))}</th></tr></thead><tbody>
        ${o.countries.map(c => `<tr><td>${e(c.name)}${c.live ? '' : ` <span class="badge badge-neutral">${e(tr('not live'))}</span>`}</td><td>${c.couriers} <span style="color:var(--slate);font-size:12.5px;">(${e(trf('{n} courier only', { n: c.courierOnly }))})</span></td>
          <td>${can && c.live ? `<label style="display:inline-flex;gap:6px;align-items:center;"><input type="checkbox" ${c.on ? 'checked' : ''} onchange="sendAdminCountry(${jsArg(c.name)}, this.checked)"/> ${e(tr(c.on ? 'On' : 'Off'))}</label>` : e(tr(c.on ? 'On' : 'Off'))}</td></tr>`).join('')}
        </tbody></table></div>
        <p style="font-size:13px;color:var(--slate);margin-top:8px;">${e(tr('Couriers are ride drivers the team approved (unless they switched deliveries off) and pros with the Pick & Drop skill.'))}</p></div>
      <div class="panel"><div class="panel-title">${e(tr('Rules'))}</div>
        <div class="dates-row">
          <div class="form-group"><label class="form-label" for="sa-max">${e(tr('Most a parcel can be worth, and a shopping run can spend (US$)'))}</label><input class="form-input" id="sa-max" type="number" min="10" max="2000" value="${e(s.maxValueUsd)}" ${can ? '' : 'disabled'}/></div>
          <div class="form-group"><label class="form-label" for="sa-cash">${e(tr('Cash deliveries'))}</label><select class="form-input form-select" id="sa-cash" ${can ? '' : 'disabled'}><option value="1" ${s.cashEnabled ? 'selected' : ''}>${e(tr('On'))}</option><option value="0" ${s.cashEnabled ? '' : 'selected'}>${e(tr('Off'))}</option></select></div>
        </div>
        <div class="form-group"><label class="form-label" for="sa-banned">${e(tr('What couriers can\'t carry (one per line)'))}</label><textarea class="form-input" id="sa-banned" rows="6" ${can ? '' : 'disabled'}>${e((s.prohibited || []).join('\n'))}</textarea></div>
        ${can ? `<button class="btn-sm btn-sm-primary" onclick="sendAdminSave()">${e(tr('Save'))}</button>` : `<p style="font-size:13px;color:var(--slate);">${e(tr('Only a super admin can change these.'))}</p>`}
      </div>
      <div class="panel"><div class="panel-title">${e(tr('Latest deliveries'))}</div>
        ${o.recent.length ? `<div class="data-table-wrap"><table class="data-table"><thead><tr><th>#</th><th>${e(tr('Kind'))}</th><th>${e(tr('Sender'))}</th><th>${e(tr('Courier'))}</th><th>${e(tr('Price'))}</th><th>${e(tr('Status'))}</th><th>${e(tr('Note'))}</th></tr></thead><tbody>
          ${o.recent.map(r => `<tr><td>${e(r.number)}</td><td>${e(tr(r.kind === 'shopping' ? 'Shopping run' : (SIZE_LABEL[r.size] || '') + ' parcel'))}</td><td>${e(r.sender)}</td><td>${e(r.courier)}</td><td>$${Number(r.price).toFixed(2)}${r.cash ? ` ${e(tr('cash'))}` : ''}</td><td>${typeof statusBadge === 'function' ? statusBadge(r.status) : e(r.status)}</td><td>${e(tr(r.note || ''))}${r.canClose ? ` <button class="btn-sm btn-sm-outline" onclick="sendAdminClose(${jsArg(r.id)}, ${jsArg(r.number)})">${e(tr('Mark delivered'))}</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>` : `<p style="color:var(--slate);">${e(tr('No deliveries yet.'))}</p>`}
      </div>`;
  }
  window.sendAdminClose = async function (id, number) { // v228
    if (true !== await confirmDialog(trf('Mark delivery #{n} as delivered? Do this only after the sender or the receiver told you it arrived. The courier is then paid.', { n: number }), { confirmLabel: tr('Mark delivered') })) return;
    try { await apiFetch('POST', `/admin/send/${encodeURIComponent(id)}/close`, {}); showToast(tr('Marked delivered')); } catch (x) { showToast(x.message || 'Could not save'); }
    loadAdmin();
  };
  window.sendAdminCountry = async function (country, on) {
    try { await apiFetch('PUT', '/admin/send/settings', { country, on }); showToast(tr(on ? 'Delivery is on there' : 'Delivery is off there')); } catch (x) { showToast(x.message || 'Could not save'); }
    loadAdmin();
  };
  window.sendAdminSave = async function () {
    const prohibited = String((el('sa-banned') || {}).value || '').split('\n').map(x => x.trim()).filter(Boolean);
    try { await apiFetch('PUT', '/admin/send/settings', { maxValueUsd: Number((el('sa-max') || {}).value), cashEnabled: (el('sa-cash') || {}).value === '1', prohibited }); showToast(tr('Saved')); loadAdmin(); }
    catch (x) { showToast(x.message || 'Could not save'); }
  };
})();
