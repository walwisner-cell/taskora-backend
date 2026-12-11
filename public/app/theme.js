// v211: errors on people's screens are reported to System check (src/health-log.js on the server), so
// the team sees a broken screen before anyone has to write in. Only what broke and where: the message,
// the file and line, the page, phone or computer. At most 10 a page load; the same error once.
(function reportScreenErrors() {
  const seen = new Set(); let count = 0;
  function send(msg, src, line) {
    try {
      const m = String(msg || '').slice(0, 300); if (!m) return;
      const k = m + '|' + src + '|' + line; if (seen.has(k) || count >= 10) return; seen.add(k); count++;
      const a = document.querySelector('.screen.active');
      const body = JSON.stringify({ msg: m, src: String(src || '') + (line ? ':' + line : ''), page: (a && a.id || '').replace(/^screen-/, '') + (window.__trothenSection ? '/' + window.__trothenSection : ''), w: window.innerWidth || 0 });
      if (navigator.sendBeacon) navigator.sendBeacon('/api/client-errors', new Blob([body], { type: 'application/json' }));
      else fetch('/api/client-errors', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
    } catch (e) { /* reporting must never get in the way */ }
  }
  window.addEventListener('error', (ev) => { if (ev && ev.message) send(ev.message, ev.filename, ev.lineno); });
  window.addEventListener('unhandledrejection', (ev) => { const r = ev && ev.reason; send(r && r.message ? r.message : String(r), r && r.stack ? ((String(r.stack).match(/\/app\/[a-z0-9-]+\.js[^:)]*:\d+/) || [])[0] || '') : '', ''); });
  window.trothenReportError = send;
})();
(function () { try { var c = localStorage.getItem('trothen_theme') || 'auto';
    var d = c === 'dark' || (c === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (d) document.documentElement.classList.add('dark'); } catch (e) {} })();
