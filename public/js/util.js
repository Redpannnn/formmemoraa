/* Utilitas bersama untuk form & dashboard. Global object: U */
window.U = (function () {
  'use strict';

  const STATUS_LABELS = {
    baru: 'Baru',
    diproses: 'Diproses',
    selesai: 'Selesai',
    batal: 'Batal',
  };

  const STATUS_ORDER = ['baru', 'diproses', 'selesai'];

  let config = { site_name: 'Form Pemesanan Undangan Memoraa', wa_number: '6281234567890', hero_text: '' };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch(path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
    let json = null;
    try { json = await res.json(); } catch { /* noop */ }
    if (!res.ok) {
      const err = new Error((json && json.error) || `HTTP ${res.status}`);
      err.status = res.status;
      err.json = json;
      throw err;
    }
    return json;
  }

  function fmtRp(n) {
    const num = Number(n) || 0;
    return 'Rp ' + num.toLocaleString('id-ID');
  }

  function fmtDateWIB(s) {
    if (!s) return '-';
    // s bisa 'YYYY-MM-DD' (input user) atau 'YYYY-MM-DD HH:MM:SS' (UTC dari DB)
    let d;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      d = new Date(s + 'T00:00:00');
      return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    d = new Date(s.replace(' ', 'T') + 'Z'); // simpanan DB = UTC
    if (isNaN(d)) return s;
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });
  }

  function fmtDateTimeWIB(s) {
    if (!s) return '-';
    const d = new Date(String(s).replace(' ', 'T') + 'Z');
    if (isNaN(d)) return s;
    return d.toLocaleString('id-ID', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    });
  }

  function relTime(s) {
    if (!s) return '-';
    const d = new Date(String(s).replace(' ', 'T') + 'Z');
    if (isNaN(d)) return s;
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return 'baru saja';
    if (diff < 3600) return Math.floor(diff / 60) + ' mnt lalu';
    if (diff < 86400) return Math.floor(diff / 3600) + ' jam lalu';
    if (diff < 86400 * 30) return Math.floor(diff / 86400) + ' hari lalu';
    return fmtDateWIB(s);
  }

  function statusBadge(status) {
    const label = STATUS_LABELS[status] || status;
    return `<span class="badge ${esc(status)}">${esc(label)}</span>`;
  }

  // ---------- Toast ----------
  let toastRoot = null;
  function toast(msg, type = '') {
    if (!toastRoot) {
      toastRoot = document.createElement('div');
      toastRoot.className = 'toast-root';
      document.body.appendChild(toastRoot);
    }
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = msg;
    toastRoot.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.3s ease';
      setTimeout(() => el.remove(), 320);
    }, 2600);
  }

  // ---------- Modal ----------
  let activeModal = null;

  function closeModal() {
    if (!activeModal) return;
    const el = activeModal;
    activeModal = null;
    el.classList.remove('open');
    setTimeout(() => el.remove(), 200);
  }

  function openModal(html, { wide = false } = {}) {
    closeModal();
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `<div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    document.getElementById('modal-root').appendChild(overlay);
    activeModal = overlay;
    requestAnimationFrame(() => overlay.classList.add('open'));
    function close() {
      if (activeModal === overlay) activeModal = null;
      overlay.classList.remove('open');
      setTimeout(() => overlay.remove(), 200);
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    const btnClose = overlay.querySelector('[data-close]');
    if (btnClose) btnClose.addEventListener('click', close);
    return { el: overlay, close };
  }

  function confirmDlg(title, text, { okLabel = 'Hapus', danger = true } = {}) {
    return new Promise((resolve) => {
      const m = openModal(`
        <div class="modal-head"><h3>${esc(title)}</h3><button class="drawer-close" data-close aria-label="Tutup">&times;</button></div>
        <div class="modal-body">
          <p style="margin:0 0 16px; color: var(--ink-soft);">${esc(text)}</p>
          <div class="modal-actions">
            <button type="button" class="btn-ghost" data-cancel>Batal</button>
            <button type="button" class="${danger ? 'btn-danger' : 'btn-ok'}" data-ok>${esc(okLabel)}</button>
          </div>
        </div>
      `);
      m.el.querySelector('[data-cancel]').addEventListener('click', () => { m.close(); resolve(false); });
      m.el.querySelector('[data-ok]').addEventListener('click', () => { m.close(); resolve(true); });
      m.el.addEventListener('click', (e) => { if (e.target === m.el) resolve(false); });
    });
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext !== false) {
      return navigator.clipboard.writeText(text).then(
        () => toast('Tersalin: ' + text),
        () => fallbackCopy(text)
      );
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('Tersalin: ' + text); }
    catch { toast('Gagal menyalin', 'err'); }
    ta.remove();
  }

  function waLink(phone, text) {
    const digits = String(phone || '').replace(/\D/g, '');
    return `https://wa.me/${digits}?text=${encodeURIComponent(text || '')}`;
  }

  function debounce(fn, ms) {
    let t = null;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  return {
    STATUS_LABELS, STATUS_ORDER,
    get config() { return config; },
    setConfig(c) { config = { ...config, ...c }; },
    esc, api, fmtRp, fmtDateWIB, fmtDateTimeWIB, relTime, statusBadge,
    toast, openModal, confirmDlg, copyText, waLink, debounce,
  };
})();
