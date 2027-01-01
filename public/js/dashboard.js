/* Dashboard admin: stats, analytics, tabel pesanan, drawer detail, kelola desain, pengaturan, export CSV. */
window.Dashboard = (function () {
  'use strict';

  const OCCASION_LABELS = {
    'ulang-tahun': 'Ulang Tahun',
    anniversary: 'Anniversary',
    wisuda: 'Wisuda',
    kelahiran: 'Kelahiran Bayi',
    lainnya: 'Lainnya',
  };

  let orders = [];
  let designs = [];
  let filters = { q: '', status: '', design: '', type: '' };
  let loaded = false;

  // ================= INIT =================
  function init() {
    document.getElementById('btn-refresh').addEventListener('click', refresh);
    document.getElementById('btn-export').addEventListener('click', exportCsv);
    document.getElementById('btn-designs').addEventListener('click', openDesignManager);
    document.getElementById('btn-settings').addEventListener('click', openSettings);

    document.getElementById('search-orders').addEventListener('input', U.debounce((e) => {
      filters.q = e.target.value.trim();
      renderTable();
    }, 250));

    document.getElementById('filter-type').addEventListener('change', (e) => {
      filters.type = e.target.value;
      renderTable();
    });

    document.getElementById('filter-design').addEventListener('change', (e) => {
      filters.design = e.target.value;
      renderTable();
    });

    document.getElementById('status-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('.status-tab');
      if (!btn) return;
      document.querySelectorAll('.status-tab').forEach((b) => b.classList.toggle('active', b === btn));
      filters.status = btn.dataset.status || '';
      renderTable();
    });
  }

  async function refresh() {
    const sub = document.getElementById('dash-updated');
    sub.textContent = 'Memuat data…';
    try {
      const [statsRes, ordersRes, designsRes] = await Promise.all([
        U.api('/api/stats'),
        U.api('/api/orders'),
        U.api('/api/designs?all=1'),
      ]);
      renderStats(statsRes.stats);
      orders = ordersRes.orders;
      designs = designsRes.designs;
      renderDesignFilter();
      renderTable();
      loaded = true;
      sub.textContent = 'Terakhir diperbarui ' + new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';
    } catch (err) {
      sub.textContent = err.status === 401 ? 'Sesi berakhir — login lagi ya.' : 'Gagal memuat: ' + err.message;
      if (err.status === 401) document.dispatchEvent(new CustomEvent('admin:logout'));
    }
  }

  function ensureLoaded() { if (!loaded) refresh(); }

  // ================= STATS =================
  function renderStats(stats) {
    document.getElementById('stat-total').textContent = stats.total_orders;
    document.getElementById('stat-baru').textContent = stats.by_status.baru || 0;
    document.getElementById('stat-diproses').textContent = stats.by_status.diproses || 0;
    document.getElementById('stat-selesai').textContent = stats.by_status.selesai || 0;
    document.getElementById('stat-revenue').textContent = U.fmtRp(stats.revenue);

    // chips status + jenis pesanan (wedding & ucapan digabung dalam 1 dashboard)
    const byType = stats.by_type || {};
    const chips = [
      ['wedding', 'Wedding', (byType.wedding || {}).count || 0],
      ['ucapan', 'Ucapan', (byType.ucapan || {}).count || 0],
      ['gold', 'Baru', stats.by_status.baru || 0],
      ['blue', 'Diproses', stats.by_status.diproses || 0],
      ['green', 'Selesai', stats.by_status.selesai || 0],
      ['red', 'Batal', stats.by_status.batal || 0],
    ];
    document.getElementById('status-chips').innerHTML = chips
      .map(([cls, label, n]) => `<span class="chip ${cls}">${label}: ${n}</span>`)
      .join('');

    // popular
    const pop = document.getElementById('popular-list');
    if (!stats.popular.length) {
      pop.innerHTML = '<p class="loading-note">Belum ada pesanan.</p>';
    } else {
      const max = Math.max(...stats.popular.map((p) => p.count));
      pop.innerHTML = stats.popular.map((p, i) => `
        <div class="popular-item">
          <span class="popular-rank">${i + 1}</span>
          <div class="popular-main">
            <div class="popular-name" title="${U.esc(p.design_name)}">${U.esc(p.design_name)}</div>
            <div class="popular-bar"><span style="width:${Math.max(6, Math.round((p.count / max) * 100))}%"></span></div>
          </div>
          <div class="popular-count">
            <div class="popular-n">${p.count}x</div>
            <div class="popular-rev">${U.fmtRp(p.revenue)}</div>
          </div>
        </div>
      `).join('');
    }

    // daily chart 14 hari terakhir (dari stats.daily — hari tanpa order = 0)
    const chart = document.getElementById('daily-chart');
    const daysWib = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() + 7 * 3600000 - i * 86400000);
      daysWib.push(d.toISOString().slice(0, 10));
    }
    const maxDaily = Math.max(1, ...daysWib.map((d) => stats.daily[d] || 0));
    chart.innerHTML = daysWib.map((d, i) => {
      const n = stats.daily[d] || 0;
      const h = n === 0 ? 3 : Math.max(8, Math.round((n / maxDaily) * 96));
      const day = d.slice(8);
      return `<div class="daily-col">
        <div class="daily-bar" style="height:${h}px" data-tip="${d}: ${n} pesanan"></div>
        <span class="daily-date">${i % 2 === 0 ? day : ''}</span>
      </div>`;
    }).join('');
  }

  // ================= TABLE =================
  function renderDesignFilter() {
    const sel = document.getElementById('filter-design');
    const current = sel.value;
    sel.innerHTML = '<option value="">Semua desain</option>' +
      designs.map((d) => `<option value="${U.esc(d.id)}">${U.esc(d.name)}</option>`).join('');
    sel.value = current;
  }

  function filteredOrders() {
    const q = filters.q.toLowerCase();
    return orders.filter((o) => {
      if (filters.status && o.status !== filters.status) return false;
      if (filters.design && o.design_id !== filters.design) return false;
      if (filters.type && (o.order_type || 'wedding') !== filters.type) return false;
      if (q) {
        const hay = [o.order_code, o.groom_nickname, o.groom_name, o.bride_nickname, o.bride_name,
          o.sender_nickname, o.sender_name, o.recipient_nickname, o.recipient_name,
          o.customer_name, o.customer_phone].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function eventDate(o) {
    const d = o.akad_date || o.resepsi_date || o.ngunduh_date || '';
    return d ? U.fmtDateWIB(d) : '-';
  }

  // badge jenis pesanan (wedding / ucapan)
  function typeBadge(o) {
    const isUcapan = String(o.order_type || 'wedding') === 'ucapan';
    return isUcapan
      ? '<span class="type-badge tb-ucapan">Ucapan</span>'
      : '<span class="type-badge tb-wedding">Wedding</span>';
  }

  // kolom "Mempelai / Penerima": wedding → Rizky & Anisa; ucapan → Salsa (dari Dinda)
  function peopleCell(o) {
    if (String(o.order_type || 'wedding') === 'ucapan') {
      const to = o.recipient_nickname || o.recipient_name || '-';
      const from = o.sender_nickname || o.sender_name || '';
      return from ? `${U.esc(to)} <span class="cell-muted">(dari ${U.esc(from)})</span>` : U.esc(to);
    }
    return `${U.esc(o.groom_nickname)} &amp; ${U.esc(o.bride_nickname)}`;
  }

  function renderTable() {
    const body = document.getElementById('orders-body');
    const empty = document.getElementById('orders-empty');
    const rows = filteredOrders();
    empty.hidden = rows.length > 0;
    if (!rows.length) {
      body.innerHTML = `<tr><td colspan="8" class="loading-note">${orders.length ? 'Tidak ada yang cocok dengan filter.' : 'Belum ada pesanan.'}</td></tr>`;
      return;
    }
    body.innerHTML = rows.map((o) => `
      <tr class="row-click" data-id="${o.id}" data-code="${U.esc(o.order_code)}">
        <td class="cell-code">${U.esc(o.order_code)}</td>
        <td>${typeBadge(o)}</td>
        <td>${peopleCell(o)}</td>
        <td>${U.esc(o.design_name)}</td>
        <td class="cell-muted">${U.esc(eventDate(o))}</td>
        <td>${U.fmtRp(o.price)}</td>
        <td>${U.statusBadge(o.status)}</td>
        <td class="cell-muted" title="${U.esc(U.fmtDateTimeWIB(o.created_at))}">${U.esc(U.relTime(o.created_at))}</td>
      </tr>
    `).join('');
    body.querySelectorAll('tr').forEach((tr) => {
      tr.addEventListener('click', () => {
        const order = orders.find((x) => String(x.id) === tr.dataset.id);
        if (order) openDrawer(order);
      });
    });
  }

  // ================= DRAWER DETAIL =================
  function openDrawer(listItem) {
    // ambil detail lengkap (termasuk field panjang)
    U.api(`/api/orders/${listItem.id}`).then(({ order }) => renderDrawer(order)).catch((err) => {
      U.toast('Gagal memuat detail: ' + err.message, 'err');
    });

    // tampilkan drawer kosong dulu supaya terasa responsif
    const root = document.getElementById('drawer-root');
    root.innerHTML = `
      <div class="drawer-overlay"></div>
      <aside class="drawer" aria-label="Detail pesanan">
        <div class="drawer-head">
          <div>
            <h3>Memuat detail…</h3>
            <span class="code-line">${U.esc(listItem.order_code)}</span>
          </div>
          <button class="drawer-close" aria-label="Tutup">&times;</button>
        </div>
        <div class="drawer-body"><p class="loading-note">Memuat…</p></div>
      </aside>
    `;
    attachDrawerShell();
  }

  function attachDrawerShell() {
    const root = document.getElementById('drawer-root');
    const overlay = root.querySelector('.drawer-overlay');
    const drawer = root.querySelector('.drawer');
    requestAnimationFrame(() => { overlay.classList.add('open'); drawer.classList.add('open'); });
    const close = () => {
      overlay.classList.remove('open');
      drawer.classList.remove('open');
      setTimeout(() => { root.innerHTML = ''; }, 220);
    };
    overlay.addEventListener('click', close);
    root.querySelector('.drawer-close').addEventListener('click', close);
    return close;
  }

  function row(label, value, opts = {}) {
    if (value === undefined || value === null || value === '') return '';
    const cls = opts.link ? ' class="link"' : '';
    const content = opts.link
      ? `<a href="${U.esc(value)}" target="_blank" rel="noopener">${U.esc(value)}</a>`
      : U.esc(value);
    return `<div class="drawer-row"><dt>${U.esc(label)}</dt><dd${cls}>${content}</dd></div>`;
  }

  // gabung jam mulai & waktu selesai: "08:00 – 11:00" atau "08:00 – selesai"
  function timeRange(start, end) {
    if (!start && !end) return '';
    if (start && end) {
      if (end === start) return start;
      return `${start} – ${end}`;
    }
    return start || end;
  }

  // nama orang tua: gabung kolom bapak & ibu (pesanan baru), fallback ke satu kolom lama (pesanan lama)
  function parentsText(father, mother, legacy) {
    const parts = [father, mother].map((s) => String(s || '').trim()).filter(Boolean);
    if (parts.length) return parts.join(' & ');
    return String(legacy || '').trim();
  }

  function eventGroup(label, ev) {
    const hasAny = ev.date || ev.time || ev.timeEnd || ev.venue || ev.address || ev.maps;
    if (!hasAny) return '';
    const jam = timeRange(ev.time, ev.timeEnd);
    return `
      <div class="event-detail">
        <div class="event-detail-title">${U.esc(label)}</div>
        ${row('Tanggal & jam', [ev.date ? U.fmtDateWIB(ev.date) : '', jam].filter(Boolean).join(' · '))}
        ${row('Tempat', ev.venue)}
        ${row('Alamat', ev.address)}
        ${row('Google Maps', ev.maps, { link: true })}
      </div>
    `;
  }

  // ---------- hadiah pernikahan ----------
  // pesanan baru: gift_items = JSON [{platform, number, name}, ...] (bisa lebih dari satu)
  // pesanan lama: 3 kolom tunggal (platform/nomor/nama) atau gift_info teks biasa
  function parseGiftItems(order) {
    if (!order.gift_items) return null;
    try {
      const arr = JSON.parse(order.gift_items);
      if (!Array.isArray(arr)) return null;
      const items = arr.filter((g) => g && (g.platform || g.number || g.name));
      return items.length ? items : null;
    } catch {
      return null;
    }
  }

  function giftRows(order) {
    const items = parseGiftItems(order);
    if (items) {
      if (items.length === 1) {
        return (
          row('Hadiah — Platform', items[0].platform) +
          row('Hadiah — No. Rekening', items[0].number) +
          row('Hadiah — Nama', items[0].name ? 'a.n. ' + items[0].name : '')
        );
      }
      // lebih dari satu hadiah → tabel kecil Platform | No. Rekening | a.n.
      return `
        <div class="drawer-row gift-table-row">
          <dt>Hadiah (${items.length})</dt>
          <dd>
            <table class="gift-mini-table">
              <thead><tr><th>Platform</th><th>No. Rekening</th><th>a.n.</th></tr></thead>
              <tbody>
                ${items.map((g) => `
                  <tr>
                    <td>${U.esc(g.platform || '-')}</td>
                    <td>${U.esc(g.number || '-')}</td>
                    <td>${U.esc(g.name || '-')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </dd>
        </div>
      `;
    }
    if (order.gift_platform || order.gift_number || order.gift_name) {
      return (
        row('Hadiah — Platform', order.gift_platform) +
        row('Hadiah — No. Rekening', order.gift_number) +
        row('Hadiah — Nama', order.gift_name ? 'a.n. ' + order.gift_name : '')
      );
    }
    return row('Rekening kado (lama)', order.gift_info);
  }

  // ---------- foto mempelai ----------
  // photos = JSON array of URL (hasil /api/upload ke repo GitHub); pesanan lama: kolom kosong
  function parsePhotos(order) {
    if (!order.photos) return [];
    try {
      const arr = JSON.parse(order.photos);
      if (!Array.isArray(arr)) return [];
      return arr.filter((u) => typeof u === 'string' && u);
    } catch {
      return [];
    }
  }

  function photosGroup(order) {
    const photoUrls = parsePhotos(order);
    if (!photoUrls.length) return '';
    return `
      <div class="drawer-group">
        <h4>Foto Mempelai (${photoUrls.length})</h4>
        <div class="photo-grid">
          ${photoUrls.map((u) => `
            <a class="photo-cell" href="${U.esc(u)}" target="_blank" rel="noopener" title="Buka foto ukuran penuh">
              <img src="${U.esc(u)}" alt="Foto mempelai" loading="lazy" />
            </a>
          `).join('')}
        </div>
      </div>
    `;
  }

  // ---------- isi drawer: wedding (logika lama) ----------
  function weddingGroups(order) {
    return `
      <div class="drawer-group">
        <h4>Data Mempelai</h4>
        ${row('Pria (panggilan)', order.groom_nickname)}
        ${row('Pria (lengkap)', order.groom_name)}
        ${row('Bapak mempelai pria', order.groom_father)}
        ${row('Ibu mempelai pria', order.groom_mother)}
        ${(!order.groom_father && !order.groom_mother && order.groom_parents) ? row('Ortu pria (lama)', order.groom_parents) : ''}
        ${row('IG mempelai pria', order.groom_instagram ? '@' + order.groom_instagram : '')}
        ${row('Wanita (panggilan)', order.bride_nickname)}
        ${row('Wanita (lengkap)', order.bride_name)}
        ${row('Bapak mempelai wanita', order.bride_father)}
        ${row('Ibu mempelai wanita', order.bride_mother)}
        ${(!order.bride_father && !order.bride_mother && order.bride_parents) ? row('Ortu wanita (lama)', order.bride_parents) : ''}
        ${row('IG mempelai wanita', order.bride_instagram ? '@' + order.bride_instagram : '')}
        ${(!order.groom_instagram && !order.bride_instagram && order.instagram) ? row('Instagram (lama)', '@' + order.instagram) : ''}
      </div>

      ${photosGroup(order)}

      <div class="drawer-group">
        <h4>Detail Acara</h4>
        ${eventGroup('Akad Nikah', { date: order.akad_date, time: order.akad_time, timeEnd: order.akad_time_end, venue: order.akad_venue, address: order.akad_address, maps: order.akad_maps })}
        ${eventGroup('Resepsi', { date: order.resepsi_date, time: order.resepsi_time, timeEnd: order.resepsi_time_end, venue: order.resepsi_venue, address: order.resepsi_address, maps: order.resepsi_maps })}
        ${eventGroup('Ngunduh Mantu', { date: order.ngunduh_date, time: order.ngunduh_time, timeEnd: order.ngunduh_time_end, venue: order.ngunduh_venue, address: order.ngunduh_address, maps: order.ngunduh_maps })}
      </div>

      <div class="drawer-group">
        <h4>Ekstra</h4>
        ${row('Love story', order.love_story)}
        ${giftRows(order)}
        ${row('Musik', order.music_pref)}
      </div>
    `;
  }

  // ---------- isi drawer: ucapan (jenis pesanan baru) ----------
  function ucapanGroups(order) {
    return `
      <div class="drawer-group">
        <h4>Data Ucapan</h4>
        ${row('Jenis ucapan', OCCASION_LABELS[order.occasion] || (order.occasion ? order.occasion : ''))}
        ${row('Pengirim (panggilan)', order.sender_nickname)}
        ${row('Pengirim (lengkap)', order.sender_name)}
        ${row('Penerima (panggilan)', order.recipient_nickname)}
        ${row('Penerima (lengkap)', order.recipient_name)}
        ${row('Tema', order.design_name)}
      </div>

      <div class="drawer-group">
        <h4>Isi Ucapan</h4>
        ${order.ucapan_text
          ? `<p class="ucapan-preview">${U.esc(order.ucapan_text).replace(/\n/g, '<br>')}</p>`
          : '<p class="loading-note">Tidak ada isi ucapan.</p>'}
      </div>
    `;
  }

  function renderDrawer(order) {
    const root = document.getElementById('drawer-root');
    const head = root.querySelector('.drawer-head');
    const body = root.querySelector('.drawer-body');
    if (!head || !body) return;
    const isUcapan = String(order.order_type || 'wedding') === 'ucapan';
    const headTitle = isUcapan
      ? `Ucapan untuk ${order.recipient_nickname || order.recipient_name || '-'}`
      : `${order.groom_nickname} & ${order.bride_nickname}`;
    head.innerHTML = `
      <div>
        <h3>${U.esc(headTitle)} ${typeBadge(order)}</h3>
        <span class="code-line">${U.esc(order.order_code)} · ${U.esc(order.design_name)} · ${U.fmtRp(order.price)}</span>
      </div>
      <button class="drawer-close" aria-label="Tutup">&times;</button>
    `;
    head.querySelector('.drawer-close').addEventListener('click', () => {
      document.getElementById('drawer-root').innerHTML = '';
    });

    const waGreeting = isUcapan
      ? `Halo ${order.customer_name}! Terima kasih sudah memesan ucapan digital (${order.order_code}).`
      : `Halo ${order.customer_name}! Terima kasih sudah memesan undangan digital (${order.order_code}).`;

    body.innerHTML = `
      <div class="drawer-actions">
        ${U.STATUS_ORDER.map((s) => `<button type="button" class="mini-btn act-status" data-status="${s}">Tandai ${U.esc(U.STATUS_LABELS[s])}</button>`).join('')}
        <button type="button" class="mini-btn act-status" data-status="batal">Tandai Batal</button>
      </div>
      <div class="drawer-actions">
        <a class="btn-primary" style="padding:10px 18px" target="_blank" rel="noopener"
           href="${U.esc(U.waLink(order.customer_phone, waGreeting))}">
          Chat WA Client
        </a>
        <button type="button" class="btn-ghost" data-copy-code>Salin Kode</button>
        <button type="button" class="btn-ghost" data-copy-data>Salin Semua Data</button>
      </div>

      <div class="drawer-group">
        <h4>Status Pesanan</h4>
        ${U.statusBadge(order.status)}
        <p class="cell-muted" style="margin:6px 0 0; font-size:12px;">
          Dipesan ${U.esc(U.fmtDateTimeWIB(order.created_at))} · Diubah ${U.esc(U.fmtDateTimeWIB(order.updated_at))}
        </p>
      </div>

      ${isUcapan ? ucapanGroups(order) : weddingGroups(order)}

      <div class="drawer-group">
        <h4>Data Pemesan</h4>
        ${row('Nama', order.customer_name)}
        ${row('WhatsApp', order.customer_phone)}
        ${row('Catatan', order.notes)}
      </div>

      <div class="drawer-group drawer-notes">
        <h4>Catatan Internal</h4>
        <textarea id="admin-notes" placeholder="Tulis catatan kerja (progress, link preview, dsb.)">${U.esc(order.admin_notes || '')}</textarea>
        <div style="margin-top:8px; display:flex; justify-content:flex-end;">
          <button type="button" class="btn-ghost" data-save-notes>Simpan Catatan</button>
        </div>
      </div>
    `;

    body.querySelectorAll('.act-status').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const { order: updated } = await U.api(`/api/orders/${order.id}`, {
            method: 'PATCH', body: { status: btn.dataset.status },
          });
          U.toast(`Status jadi "${U.STATUS_LABELS[updated.status]}"`, 'ok');
          await refresh();
          renderDrawer(updated);
        } catch (err) {
          U.toast('Gagal mengubah status: ' + err.message, 'err');
        }
      });
    });
    body.querySelector('[data-copy-code]').addEventListener('click', () => U.copyText(order.order_code));
    body.querySelector('[data-copy-data]').addEventListener('click', () => {
      const isUcapan = String(order.order_type || 'wedding') === 'ucapan';
      let lines;
      if (isUcapan) {
        lines = [
          `Kode: ${order.order_code}`,
          `Jenis: Ucapan${order.occasion ? ` — ${OCCASION_LABELS[order.occasion] || order.occasion}` : ''}`,
          `Tema: ${order.design_name} (${U.fmtRp(order.price)})`,
          `Pengirim: ${order.sender_nickname} (${order.sender_name})`,
          `Penerima: ${order.recipient_nickname} (${order.recipient_name})`,
          `Isi ucapan:\n${order.ucapan_text || '-'}`,
          `Pemesan: ${order.customer_name} (${order.customer_phone})`,
          `Catatan: ${order.notes || '-'}`,
        ];
      } else {
        const evLine = (label, ev) => (ev.date || ev.time || ev.timeEnd || ev.venue || ev.address || ev.maps)
          ? `${label}: ${ev.date || '-'} ${timeRange(ev.time, ev.timeEnd) || ''} — ${ev.venue || '-'} (${ev.address || '-'}) Maps: ${ev.maps || '-'}`.replace(/\s+/g, ' ')
          : `${label}: -`;
        const giftItems = parseGiftItems(order);
        const giftText = giftItems && giftItems.length
          ? giftItems
              .map((g, i) => `${i + 1}. ${[g.platform, g.number, g.name ? 'a.n. ' + g.name : ''].filter(Boolean).join(' · ') || '-'}`)
              .join('\n')
          : (order.gift_info || '-');
        const photoUrls = parsePhotos(order);
        const photoText = photoUrls.length
          ? '\n' + photoUrls.map((u, i) => `${i + 1}. ${u}`).join('\n')
          : ' -';
        lines = [
          `Kode: ${order.order_code}`,
          `Jenis: Wedding`,
          `Desain: ${order.design_name} (${U.fmtRp(order.price)})`,
          `Mempelai: ${order.groom_nickname} (${order.groom_name}) & ${order.bride_nickname} (${order.bride_name})`,
          `Ortu pria: ${parentsText(order.groom_father, order.groom_mother, order.groom_parents) || '-'}`,
          `Ortu wanita: ${parentsText(order.bride_father, order.bride_mother, order.bride_parents) || '-'}`,
          `IG pria: ${order.groom_instagram ? '@' + order.groom_instagram : '-'}`,
          `IG wanita: ${order.bride_instagram ? '@' + order.bride_instagram : '-'}`,
          evLine('Akad', { date: order.akad_date, time: order.akad_time, timeEnd: order.akad_time_end, venue: order.akad_venue, address: order.akad_address, maps: order.akad_maps }),
          evLine('Resepsi', { date: order.resepsi_date, time: order.resepsi_time, timeEnd: order.resepsi_time_end, venue: order.resepsi_venue, address: order.resepsi_address, maps: order.resepsi_maps }),
          evLine('Ngunduh Mantu', { date: order.ngunduh_date, time: order.ngunduh_time, timeEnd: order.ngunduh_time_end, venue: order.ngunduh_venue, address: order.ngunduh_address, maps: order.ngunduh_maps }),
          `Story: ${order.love_story || '-'}`,
          `Hadiah:\n${giftText}`,
          `Musik: ${order.music_pref || '-'}`,
          `Foto (${photoUrls.length}):${photoText}`,
          `Pemesan: ${order.customer_name} (${order.customer_phone})`,
          `Catatan: ${order.notes || '-'}`,
        ];
      }
      U.copyText(lines.join('\n'));
    });
    body.querySelector('[data-save-notes]').addEventListener('click', async () => {
      try {
        await U.api(`/api/orders/${order.id}`, {
          method: 'PATCH', body: { admin_notes: document.getElementById('admin-notes').value },
        });
        U.toast('Catatan tersimpan', 'ok');
        refresh();
      } catch (err) {
        U.toast('Gagal menyimpan: ' + err.message, 'err');
      }
    });
  }

  // ================= DESIGN MANAGER =================
  const CATEGORY_LABELS = {
    adat: 'Adat', minimalis: 'Minimalis', ilustrasi: 'Ilustrasi',
    luxury: 'Luxury', 'photo-series': 'Photo Series', floral: 'Floral',
  };
  function catLabel(cat) {
    const key = String(cat || '').toLowerCase();
    if (CATEGORY_LABELS[key]) return CATEGORY_LABELS[key];
    if (!key) return 'Tanpa kategori';
    return key.charAt(0).toUpperCase() + key.slice(1);
  }

  async function openDesignManager() {
    let m;
    let typeTab = ''; // '' = semua | 'wedding' | 'ucapan'
    const render = (list, msg) => {
      m.el.querySelector('.design-list').innerHTML = (msg ? `<p class="loading-note">${U.esc(msg)}</p>` : '') +
        (list.length ? list.map((d) => `
          <div class="design-row" data-id="${U.esc(d.id)}">
            <div class="info">
              <div class="name">${U.esc(d.name)} ${d.is_active ? '' : '<span class="inactive-tag">NONAKTIF</span>'}</div>
              <div class="desc">${d.type === 'ucapan' ? 'Tema Ucapan' : 'Undangan'} · ${U.fmtRp(d.price)}${d.type !== 'ucapan' ? ' · ' + U.esc(catLabel(d.category)) : ''}</div>
            </div>
            <div class="tools">
              <button type="button" class="mini-btn" data-copy-link title="Salin link order desain ini">Salin Link</button>
              <button type="button" class="mini-btn" data-edit>Edit</button>
              <button type="button" class="mini-btn danger" data-del>Hapus</button>
            </div>
          </div>
        `).join('') : '<p class="loading-note">Belum ada desain.</p>');
    };
    const applyTab = () => {
      const list = designs.filter((d) => !typeTab || (d.type || 'wedding') === typeTab);
      render(list, '');
    };

    m = U.openModal(`
      <div class="modal-head"><h3>Kelola Desain &amp; Tema</h3><button class="drawer-close" data-close>&times;</button></div>
      <div class="modal-body">
        <p class="cell-muted" style="margin:0 0 12px; font-size:12.5px;">
          Desain/tema yang aktif otomatis muncul di form pemesanan (wedding atau ucapan sesuai jenisnya).
          Tombol "Salin Link" menghasilkan link <code>?design=…</code> buat dipasang di web template kamu.
        </p>
        <div class="status-tabs" id="design-type-tabs" style="margin-bottom:12px;">
          <button type="button" class="status-tab active" data-tab="">Semua</button>
          <button type="button" class="status-tab" data-tab="wedding">Wedding</button>
          <button type="button" class="status-tab" data-tab="ucapan">Ucapan</button>
        </div>
        <div class="design-list"><p class="loading-note">Memuat…</p></div>
        <button type="button" class="btn-outline" data-add>+ Tambah Desain / Tema</button>
      </div>
    `, { wide: true });

    m.el.querySelector('#design-type-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-tab]');
      if (!btn) return;
      typeTab = btn.dataset.tab;
      m.el.querySelectorAll('#design-type-tabs .status-tab').forEach((b) => b.classList.toggle('active', b === btn));
      applyTab();
    });

    m.el.querySelector('[data-add]').addEventListener('click', () => designForm(null, () => reloadManager(m, () => applyTab())));
    m.el.querySelector('.design-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const rowEl = btn.closest('.design-row');
      const id = rowEl.dataset.id;
      const d = designs.find((x) => x.id === id);
      if (btn.dataset.copyLink !== undefined) {
        const link = `${location.origin}/?design=${encodeURIComponent(id)}`;
        U.copyText(link);
      } else if (btn.dataset.edit !== undefined) {
        designForm(d, () => reloadManager(m, () => applyTab()));
      } else if (btn.dataset.del !== undefined) {
        const ok = await U.confirmDlg('Hapus desain?', `Desain "${d.name}" akan dihapus dari form. Riwayat pesanan lama tetap tersimpan.`, { okLabel: 'Hapus' });
        if (!ok) return;
        try {
          await U.api(`/api/designs/${id}`, { method: 'DELETE' });
          U.toast('Desain dihapus', 'ok');
          reloadManager(m, () => applyTab());
        } catch (err) {
          U.toast('Gagal hapus: ' + err.message, 'err');
        }
      }
    });

    reloadManager(m, () => applyTab());
  }

  async function reloadManager(m, render) {
    render([], 'Memuat…');
    try {
      const data = await U.api('/api/designs?all=1');
      designs = data.designs;
      render(designs, '');
      renderDesignFilter();
    } catch (err) {
      render([], 'Gagal memuat: ' + err.message);
    }
  }

  function designForm(design, onDone) {
    const isNew = !design;
    const currentType = design ? String(design.type || 'wedding') : 'wedding';
    const catOptions = ['adat', 'minimalis', 'ilustrasi', 'luxury', 'photo-series', 'floral'];
    const currentCat = design ? String(design.category || '').toLowerCase() : '';
    const catList = [...new Set([...catOptions, currentCat].filter(Boolean))];
    const m = U.openModal(`
      <div class="modal-head"><h3>${isNew ? 'Tambah Desain / Tema' : 'Edit Desain / Tema'}</h3><button class="drawer-close" data-close>&times;</button></div>
      <div class="modal-body">
        <div class="field">
          <label>Jenis <em>*</em></label>
          <select id="d-type">
            <option value="wedding" ${currentType !== 'ucapan' ? 'selected' : ''}>Undangan Wedding</option>
            <option value="ucapan" ${currentType === 'ucapan' ? 'selected' : ''}>Tema Ucapan</option>
          </select>
          <p class="field-hint">"Tema Ucapan" tampil di form ucapan digital (ulang tahun, anniversary, dll).</p>
        </div>
        <div class="field">
          <label>Nama desain <em>*</em></label>
          <input id="d-name" maxlength="120" placeholder="mis. Parahyangan / Kejutan Kucing" value="${U.esc(design?.name || '')}" />
        </div>
        <div class="field">
          <label>Harga (Rupiah) <em>*</em></label>
          <input id="d-price" type="number" min="0" step="1000" value="${design ? Number(design.price) : ''}" placeholder="mis. 45000" />
        </div>
        <div class="field" id="d-cat-field">
          <label>Kategori (khusus undangan wedding)</label>
          <select id="d-cat">
            ${catList.map((c) => `<option value="${U.esc(c)}" ${currentCat === c ? 'selected' : ''}>${U.esc(catLabel(c))}</option>`).join('')}
            <option value="" ${!currentCat ? 'selected' : ''}>Tanpa kategori</option>
          </select>
        </div>
        <div class="field" style="display:flex; align-items:center; gap:8px;">
          <input id="d-active" type="checkbox" style="width:auto" ${(!design || design.is_active) ? 'checked' : ''} />
          <label for="d-active" style="margin:0;">Tampil di form pemesanan</label>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn-ghost" data-cancel>Batal</button>
          <button type="button" class="btn-primary" data-save>Simpan</button>
        </div>
      </div>
    `);
    const typeSel = m.el.querySelector('#d-type');
    const catField = m.el.querySelector('#d-cat-field');
    const syncCatVisibility = () => { catField.hidden = typeSel.value === 'ucapan'; };
    typeSel.addEventListener('change', syncCatVisibility);
    syncCatVisibility();

    m.el.querySelector('[data-cancel]').addEventListener('click', m.close);
    m.el.querySelector('[data-save]').addEventListener('click', async () => {
      const name = m.el.querySelector('#d-name').value.trim();
      const price = Number(m.el.querySelector('#d-price').value);
      if (!name) { U.toast('Nama desain wajib diisi', 'err'); return; }
      if (!price || price < 0) { U.toast('Harga tidak valid', 'err'); return; }
      const body = {
        name,
        price,
        type: typeSel.value,
        category: typeSel.value === 'ucapan' ? '' : m.el.querySelector('#d-cat').value,
        is_active: m.el.querySelector('#d-active').checked,
      };
      try {
        if (isNew) await U.api('/api/designs', { method: 'POST', body });
        else await U.api(`/api/designs/${design.id}`, { method: 'PUT', body });
        U.toast(isNew ? 'Desain ditambahkan' : 'Desain diperbarui', 'ok');
        m.close();
        onDone && onDone();
      } catch (err) {
        U.toast('Gagal menyimpan: ' + err.message, 'err');
      }
    });
  }

  // ================= SETTINGS =================
  async function openSettings() {
    let settings;
    try {
      settings = (await U.api('/api/settings')).settings;
    } catch (err) {
      U.toast('Gagal memuat pengaturan: ' + err.message, 'err');
      return;
    }
    const m = U.openModal(`
      <div class="modal-head"><h3>Pengaturan</h3><button class="drawer-close" data-close>&times;</button></div>
      <div class="modal-body">
        <div class="field">
          <label>Nama brand / situs</label>
          <input id="s-name" maxlength="160" value="${U.esc(settings.site_name)}" />
        </div>
        <div class="field">
          <label>Nomor WhatsApp admin (format 62…)</label>
          <input id="s-wa" maxlength="16" value="${U.esc(settings.wa_number)}" placeholder="62812xxxxxxx" />
        </div>
        <div class="field">
          <label>Teks hero di halaman form</label>
          <textarea id="s-hero" maxlength="300" rows="3">${U.esc(settings.hero_text)}</textarea>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn-ghost" data-cancel>Batal</button>
          <button type="button" class="btn-primary" data-save>Simpan</button>
        </div>
      </div>
    `);
    m.el.querySelector('[data-cancel]').addEventListener('click', m.close);
    m.el.querySelector('[data-save]').addEventListener('click', async () => {
      try {
        const data = await U.api('/api/settings', {
          method: 'PUT',
          body: {
            site_name: m.el.querySelector('#s-name').value.trim(),
            wa_number: m.el.querySelector('#s-wa').value.trim(),
            hero_text: m.el.querySelector('#s-hero').value.trim(),
          },
        });
        U.toast('Pengaturan tersimpan', 'ok');
        m.close();
        document.dispatchEvent(new CustomEvent('config:updated', { detail: data.settings }));
        refresh();
      } catch (err) {
        U.toast('Gagal menyimpan: ' + err.message, 'err');
      }
    });
  }

  // ================= EXPORT CSV =================
  function exportCsv() {
    if (!orders.length) { U.toast('Belum ada data buat diexport', 'err'); return; }
    const cols = [
      'order_code', 'order_type', 'occasion', 'status', 'design_name', 'price',
      'sender_nickname', 'sender_name', 'recipient_nickname', 'recipient_name', 'ucapan_text',
      'groom_nickname', 'groom_name', 'groom_instagram',
      'bride_nickname', 'bride_name', 'bride_instagram',
      'groom_father', 'groom_mother', 'bride_father', 'bride_mother',
      'groom_parents', 'bride_parents',
      'akad_date', 'akad_time', 'akad_time_end', 'akad_venue', 'akad_address', 'akad_maps',
      'resepsi_date', 'resepsi_time', 'resepsi_time_end', 'resepsi_venue', 'resepsi_address', 'resepsi_maps',
      'ngunduh_date', 'ngunduh_time', 'ngunduh_time_end', 'ngunduh_venue', 'ngunduh_address', 'ngunduh_maps',
      'instagram', 'love_story', 'gift_platform', 'gift_number', 'gift_name', 'gift_items', 'gift_info', 'music_pref', 'photos',
      'customer_name', 'customer_phone', 'notes', 'admin_notes',
      'created_at', 'updated_at',
    ];
    const escCsv = (v) => {
      const s = v === null || v === undefined ? '' : String(v);
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const lines = [cols.join(',')];
    for (const o of filteredOrders()) {
      lines.push(cols.map((c) => escCsv(o[c])).join(','));
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pesanan-undangan-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    U.toast(`CSV berisi ${filteredOrders().length} pesanan terunduh`, 'ok');
  }

  return { init, refresh, ensureLoaded };
})();
