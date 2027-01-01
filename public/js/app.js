/* Orkestrasi utama: config, mode admin, switching Formulir/Dashboard, cek status pesanan. */
(function () {
  'use strict';

  let isAdmin = false;
  let currentView = 'form';

  // ==================== BOOT ====================
  async function boot() {
    // buka halaman ini via /admin (atau /form/admin) → langsung alur admin
    if (/\/admin\/?$/i.test(location.pathname) && !location.hash) {
      location.hash = '#/admin';
    }

    // config publik (nama brand, WA, teks hero)
    try {
      const cfg = await U.api('/api/config');
      U.setConfig(cfg);
      applyConfig();
    } catch { /* pakai default */ }

    document.addEventListener('config:updated', (e) => {
      U.setConfig(e.detail || {});
      applyConfig();
    });

    // cek sesi admin
    try {
      const me = await U.api('/api/admin/me');
      setAdmin(!!me.admin);
    } catch { setAdmin(false); }

    // init view dibungkus try/catch supaya routing tetap jalan walau satu view error
    try { FormView.init(); } catch (err) { console.error('[FormView.init]', err); }
    try { Dashboard.init(); } catch (err) { console.error('[Dashboard.init]', err); }

    // routing hash sederhana: #/form, #/dashboard, #/admin
    window.addEventListener('hashchange', route);
    route();
  }

  function applyConfig() {
    const cfg = U.config;
    document.title = cfg.site_name || 'Form Pemesanan Undangan Memoraa';
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('brand-name', cfg.site_name);
    set('footer-brand', cfg.site_name);
    set('hero-title', cfg.site_name);
    if (cfg.hero_text) set('hero-text', cfg.hero_text);
  }

  // ==================== ROUTING / VIEW ====================
  function route() {
    const onAdminPath = /\/admin\/?$/i.test(location.pathname); // cocok untuk /admin & /form/admin
    const hash = location.hash.replace(/^#\/?/, '').split('?')[0];
    const adminEntry = hash === 'admin' || (onAdminPath && hash !== 'dashboard' && hash !== 'form');

    if (hash === 'dashboard') {
      if (isAdmin) showView('dashboard');
      else showLoginModal('Login dulu buat buka dashboard.');
    } else if (adminEntry) {
      // /admin (atau /form/admin): kalau sudah login → langsung masuk dashboard,
      // kalau belum → muncul form login, setelah login langsung dashboard.
      if (isAdmin) {
        location.hash = '#/dashboard';
        showView('dashboard');
      } else {
        showLoginModal('Masuk sebagai admin');
      }
    } else {
      showView('form');
    }
  }

  function showView(view) {
    currentView = view;
    document.getElementById('view-form').hidden = view !== 'form';
    document.getElementById('view-dashboard').hidden = view !== 'dashboard';
    document.querySelectorAll('#view-switch button').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === view);
    });
    // sinkronkan hash biar URL sesuai tampilan (Formulir ⇄ Dashboard)
    const want = view === 'dashboard' ? '#/dashboard' : '#/form';
    if (location.hash !== want) location.hash = want;
    if (view === 'dashboard') Dashboard.ensureLoaded();
    window.scrollTo({ top: 0 });
  }

  // ==================== ADMIN SESSION ====================
  function setAdmin(on) {
    isAdmin = on;
    document.getElementById('admin-controls').hidden = !on;
    if (!on && currentView === 'dashboard') showView('form');
  }

  function showLoginModal(message) {
    const m = U.openModal(`
      <div class="modal-head"><h3>Masuk Admin</h3><button class="drawer-close" data-close>&times;</button></div>
      <div class="modal-body">
        <p class="cell-muted" style="margin:0 0 12px; font-size:13px;">${U.esc(message || 'Khusus pemilik toko.')}</p>
        <div class="field">
          <label for="admin-pass">Password admin</label>
          <input id="admin-pass" type="password" placeholder="Password" autocomplete="current-password" />
        </div>
        <p class="field-error" id="login-error"></p>
        <button type="button" class="btn-primary btn-lg" id="btn-login" style="margin-top:6px;">Masuk</button>
        <p class="form-note" id="dev-hint" hidden>Password dev default: <strong>admin123</strong></p>
      </div>
    `);
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname.endsWith('.space-z.ai')) {
      m.el.querySelector('#dev-hint').hidden = false;
    }
    const input = m.el.querySelector('#admin-pass');
    const errEl = m.el.querySelector('#login-error');
    const btn = m.el.querySelector('#btn-login');

    async function tryLogin() {
      btn.disabled = true;
      btn.textContent = 'Memeriksa…';
      errEl.textContent = '';
      try {
        await U.api('/api/admin/login', { method: 'POST', body: { password: input.value } });
        setAdmin(true);
        m.close();
        U.toast('Selamat datang kembali!', 'ok');
        location.hash = '#/dashboard';
        showView('dashboard');
      } catch (err) {
        errEl.textContent = err.status === 429 ? err.message : 'Password salah.';
        input.focus();
        input.select();
      } finally {
        btn.disabled = false;
        btn.textContent = 'Masuk';
      }
    }
    btn.addEventListener('click', tryLogin);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') tryLogin(); });
    setTimeout(() => input.focus(), 120);
  }

  async function logout() {
    try { await U.api('/api/admin/logout', { method: 'POST' }); } catch { /* noop */ }
    setAdmin(false);
    showView('form');
    location.hash = '#/form';
    U.toast('Keluar dari mode admin');
  }

  // ==================== CEK STATUS (PUBLIC) ====================
  function showTrackModal() {
    const m = U.openModal(`
      <div class="modal-head"><h3>Cek Status Pesanan</h3><button class="drawer-close" data-close>&times;</button></div>
      <div class="modal-body">
        <div class="field">
          <label for="track-code">Kode pesanan</label>
          <input id="track-code" placeholder="mis. UND-260119-A7K2 / UCP-260101-A7K2" style="text-transform:uppercase" />
        </div>
        <button type="button" class="btn-primary btn-lg" id="btn-track-go">Cari Pesanan</button>
        <div id="track-result"></div>
      </div>
    `);
    const input = m.el.querySelector('#track-code');
    const resultEl = m.el.querySelector('#track-result');
    const btn = m.el.querySelector('#btn-track-go');

    async function track() {
      const code = input.value.trim().toUpperCase();
      if (!code) { input.focus(); return; }
      btn.disabled = true;
      btn.textContent = 'Mencari…';
      resultEl.innerHTML = '';
      try {
        const { order } = await U.api('/api/orders/track', { method: 'POST', body: { code } });
        resultEl.innerHTML = trackResultHtml(order);
      } catch (err) {
        resultEl.innerHTML = `<p class="field-error" style="margin-top:12px;">${U.esc(err.message)}</p>`;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Cari Pesanan';
      }
    }
    btn.addEventListener('click', track);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') track(); });
    setTimeout(() => input.focus(), 120);
  }

  function trackResultHtml(order) {
    const isUcapan = String(order.order_type || 'wedding') === 'ucapan';
    const steps = U.STATUS_ORDER.map((s) => {
      const idx = U.STATUS_ORDER.indexOf(order.status);
      const myIdx = U.STATUS_ORDER.indexOf(s);
      const cls = order.status === 'batal' ? '' : (myIdx < idx ? 'done' : myIdx === idx ? 'current' : '');
      const sub = myIdx === idx
        ? (order.status === 'selesai' ? (isUcapan ? 'Ucapan siap!' : 'Undangan siap!') : order.status === 'diproses' ? 'Sedang dikerjakan' : 'Menunggu verifikasi')
        : '';
      return `<div class="track-step ${cls}">
        <span class="track-dot"></span>
        <div><div class="track-label">${U.esc(U.STATUS_LABELS[s])}</div>${sub ? `<div class="track-sub">${U.esc(sub)}</div>` : ''}</div>
      </div>`;
    }).join('');
    const batalNote = order.status === 'batal'
      ? '<p class="field-error" style="margin-top:10px;">Pesanan dibatalkan. Hubungi admin untuk info lebih lanjut.</p>'
      : '';
    const who = isUcapan
      ? `Ucapan untuk ${order.recipient_nickname || '-'}${order.sender_nickname ? ` · dari ${order.sender_nickname}` : ''}`
      : `Pesanan: ${U.esc(U.groomBride(order))}`;
    return `
      <div class="track-steps">${steps}</div>
      ${batalNote}
      <div class="track-meta">
        <span><strong>${U.esc(order.order_code)}</strong> · ${U.esc(order.design_name)}</span>
        <span>${who}</span>
        <span>Dibuat ${U.esc(U.fmtDateTimeWIB(order.created_at))} · Diubah ${U.esc(U.fmtDateTimeWIB(order.updated_at))}</span>
      </div>
      <a class="btn-primary" style="margin-top:14px; width:100%;" target="_blank" rel="noopener"
         href="${U.esc(U.waLink(U.config.wa_number, `Halo, saya mau tanya soal pesanan ${order.order_code} ya.`))}">
        Tanya Admin via WhatsApp
      </a>
    `;
  }

  U.groomBride = (o) => `${o.groom_nickname || ''} & ${o.bride_nickname || ''}`;

  // ==================== WIRING ====================
  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('view-switch').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-view]');
      if (!btn) return;
      showView(btn.dataset.view);
    });

    document.getElementById('btn-logout').addEventListener('click', logout);
    document.getElementById('btn-admin-login').addEventListener('click', () => showLoginModal('Masuk sebagai admin'));
    document.getElementById('btn-track').addEventListener('click', showTrackModal);
    document.addEventListener('admin:logout', () => { setAdmin(false); showView('form'); });

    boot().catch((err) => console.error('[boot]', err));
  });
})();
