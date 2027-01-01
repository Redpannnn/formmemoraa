/* Logika form pemesanan (client view) — wedding & ucapan. */
window.FormView = (function () {
  'use strict';

  let designs = [];
  let selectedDesign = null;
  let submitting = false;
  let catGroups = [];   // [{ cat, list: [desain] }] — urut sesuai kategori Memoraa
  let activeCat = '';   // kategori yang lagi dibuka di navbar (kosong = belum dipilih)
  let photos = [];      // [{ url, name, preview, uploading }] — foto selesai & lagi diupload

  // ===== jenis pesanan: 'choice' (layar pilih) | 'wedding' | 'ucapan' =====
  let formType = 'choice';
  // ===== form ucapan =====
  let ucapanThemes = [];
  let selectedTheme = null;
  let ucapanSubmitting = false;

  const FIELDS = [
    'groom_nickname', 'groom_name', 'groom_instagram',
    'bride_nickname', 'bride_name', 'bride_instagram',
    'groom_father', 'groom_mother', 'bride_father', 'bride_mother',
    'akad_date', 'akad_time', 'akad_venue', 'akad_address', 'akad_maps',
    'resepsi_date', 'resepsi_time', 'resepsi_venue', 'resepsi_address', 'resepsi_maps',
    'ngunduh_date', 'ngunduh_time', 'ngunduh_venue', 'ngunduh_address', 'ngunduh_maps',
    'love_story', 'music_pref',
    'customer_name', 'customer_phone', 'notes',
  ];
  const EVENTS = ['akad', 'resepsi', 'ngunduh'];
  const MAX_GIFTS = 8;
  const MAX_PHOTOS = 10;
  const MAX_PHOTO_MB = 10;

  // field form ucapan: key payload → id elemen (id pemesan diprefix biar unik)
  const UCAPAN_FIELDS = {
    occasion: 'occasion',
    sender_nickname: 'sender_nickname',
    sender_name: 'sender_name',
    recipient_nickname: 'recipient_nickname',
    recipient_name: 'recipient_name',
    ucapan_text: 'ucapan_text',
    customer_name: 'ucapan_customer_name',
    customer_phone: 'ucapan_customer_phone',
    notes: 'ucapan_notes',
  };
  const UCAPAN_REQUIRED = [
    'occasion', 'sender_nickname', 'sender_name',
    'recipient_nickname', 'recipient_name', 'ucapan_text',
    'customer_name', 'customer_phone',
  ];
  const OCCASION_LABELS = {
    'ulang-tahun': 'Ulang Tahun',
    anniversary: 'Anniversary',
    wisuda: 'Wisuda',
    kelahiran: 'Kelahiran Bayi',
    lainnya: 'Lainnya',
  };
  // emoji tema ucapan: dicocokkan dari slug id; tema custom → 🎁
  function themeEmoji(id) {
    const s = String(id || '').toLowerCase();
    if (s.includes('kucing')) return '🐱';
    if (s.includes('mekar')) return '🌸';
    if (s.includes('matcha')) return '🍵';
    if (s.includes('bunga') || s.includes('floral')) return '🌺';
    if (s.includes('bulan') || s.includes('moon')) return '🌙';
    if (s.includes('bintang') || s.includes('star')) return '⭐';
    return '🎁';
  }

  // urutan & label kategori — mengikuti katalog Memoraa (template.memoraa-invitation.my.id)
  const CATEGORY_ORDER = ['adat', 'minimalis', 'ilustrasi', 'luxury', 'photo-series', 'floral'];
  const CATEGORY_LABELS = {
    adat: 'Adat',
    minimalis: 'Minimalis',
    ilustrasi: 'Ilustrasi',
    luxury: 'Luxury',
    'photo-series': 'Photo Series',
    floral: 'Floral',
  };

  function catLabel(cat) {
    const key = String(cat || '').toLowerCase();
    if (CATEGORY_LABELS[key]) return CATEGORY_LABELS[key];
    if (!key) return 'Lainnya';
    return key.charAt(0).toUpperCase() + key.slice(1);
  }

  function init() {
    initChoice();
    initWeddingForm();
    initUcapanForm();

    // teks hero ngikutin jenis yang aktif (config:updated dipancarkan setelah applyConfig app.js)
    document.addEventListener('config:updated', () => applyTypeText());
  }

  // ================= PILIH JENIS (WEDDING / UCAPAN) =================
  function initChoice() {
    document.querySelectorAll('#type-choice .type-card').forEach((card) => {
      card.addEventListener('click', () => showType(card.dataset.type));
    });
    document.getElementById('btn-back-wedding').addEventListener('click', backToChoice);
    document.getElementById('btn-back-ucapan').addEventListener('click', backToChoice);

    // deep-link: /?type=ucapan (atau ?type=wedding) → langsung buka formnya
    const params = new URLSearchParams(location.search);
    const t = (params.get('type') || '').toLowerCase();
    if (t === 'ucapan' || t === 'wedding') showType(t);
    else applyTypeText();
  }

  function showType(type) {
    if (type !== 'wedding' && type !== 'ucapan') return;
    formType = type;
    document.getElementById('type-choice').hidden = true;
    document.getElementById('form-wedding-wrap').hidden = type !== 'wedding';
    document.getElementById('form-ucapan-wrap').hidden = type !== 'ucapan';
    applyTypeText();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (type === 'wedding') updateProgress();
    else updateUcapanProgress();
  }

  function backToChoice() {
    formType = 'choice';
    document.getElementById('type-choice').hidden = false;
    document.getElementById('form-wedding-wrap').hidden = true;
    document.getElementById('form-ucapan-wrap').hidden = true;
    applyTypeText();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // teks hero & badge ngikutin jenis yang lagi aktif
  function applyTypeText() {
    const badge = document.getElementById('hero-badge');
    const heroText = document.getElementById('hero-text');
    if (!badge || !heroText) return;
    if (formType === 'ucapan') {
      badge.textContent = 'Ucapan Digital';
      heroText.textContent = 'Isi data ucapan dengan lengkap ya. Ucapan digitalmu akan kami siapkan maksimal 1x24 jam setelah data diverifikasi.';
    } else if (formType === 'wedding') {
      badge.textContent = 'Undangan Digital · Wedding';
      const cfgText = String(U.config.hero_text || '').trim();
      heroText.textContent = cfgText || 'Isi data dengan lengkap ya. Undangan digitalmu akan kami siapkan maksimal 1x24 jam setelah data diverifikasi.';
    } else {
      badge.textContent = 'Undangan & Ucapan Digital';
      heroText.textContent = 'Pilih jenis pesanan di bawah — undangan wedding atau ucapan digital. Pesanan siap maksimal 1x24 jam setelah data diverifikasi.';
    }
  }

  // ================= FORM WEDDING (logika lama, dipindah) =================
  function initWeddingForm() {
    const form = document.getElementById('order-form');
    form.addEventListener('submit', onSubmit);

    // delegasi event: jalan juga buat baris hadiah yang ditambah dinamis
    form.addEventListener('input', (e) => {
      const el = e.target;
      if (!el.matches || !el.matches('input, textarea')) return;
      if (el.name) clearFieldError(el.name);
      updateProgress();
    });
    form.addEventListener('change', (e) => {
      const el = e.target;
      if (el.classList && el.classList.contains('time-end-mode')) syncTimeEndMode(el);
      updateProgress();
    });

    // tombol "Pakai Lokasi Sekarang" per acara
    form.addEventListener('click', onGeoClick);

    // hadiah pernikahan: tambah / hapus baris
    document.getElementById('btn-add-gift').addEventListener('click', addGiftRow);
    document.getElementById('gift-list').addEventListener('click', (e) => {
      const btn = e.target.closest('.gift-remove');
      if (!btn) return;
      btn.closest('.gift-row').remove();
      refreshGiftRemoveState();
      updateProgress();
    });

    document.getElementById('btn-new-order').addEventListener('click', resetForm);
    document.getElementById('btn-copy-code').addEventListener('click', () => {
      U.copyText(document.getElementById('success-code').textContent.trim());
    });

    // foto mempelai: upload otomatis begitu file dipilih
    initPhotos();

    addGiftRow(); // baris hadiah pertama
    loadDesigns();
  }

  // ================= GEOLOCATION (titik lokasi via GPS) =================
  function onGeoClick(e) {
    const btn = e.target.closest('.btn-geo');
    if (!btn) return;
    const input = document.getElementById(btn.dataset.geoFor);
    if (!input) return;

    if (!navigator.geolocation) {
      U.toast('Browser ini tidak mendukung GPS. Tempel link share dari Google Maps ya.', 'err');
      return;
    }
    const original = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = 'Mencari lokasi…';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        input.value = `https://maps.google.com/?q=${lat},${lng}`;
        btn.disabled = false;
        btn.innerHTML = original;
        clearFieldError(input.name);
        updateProgress();
        U.toast('Titik lokasi berhasil diambil', 'ok');
      },
      (err) => {
        btn.disabled = false;
        btn.innerHTML = original;
        if (err && err.code === 1) {
          U.toast('Izin lokasi ditolak. Boleh tempel link share Google Maps manual ya.', 'err');
        } else {
          U.toast('Gagal mengambil lokasi. Coba lagi atau tempel link share manual.', 'err');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }

  // ================= WAKTU SELESAI ACARA (jam / selesai) =================
  function syncTimeEndMode(sel) {
    const input = document.getElementById(sel.dataset.for);
    if (!input) return;
    if (sel.value === 'jam') {
      input.disabled = false;
    } else {
      input.disabled = true;
      input.value = '';
    }
    clearFieldError(sel.dataset.for);
  }

  function syncAllTimeEndModes() {
    document.querySelectorAll('.time-end-mode').forEach(syncTimeEndMode);
  }

  function timeEndPayload(ev) {
    const mode = document.getElementById(`${ev}_time_end_mode`)?.value || '';
    const tval = document.getElementById(`${ev}_time_end`)?.value || '';
    if (mode === 'jam') return tval;
    if (mode === 'selesai') return 'selesai';
    return '';
  }

  // ================= HADIAH PERNIKAHAN (bisa lebih dari satu) =================
  function giftRowHtml() {
    return `
      <div class="gift-grid gift-row">
        <input name="gift_platform" type="text" maxlength="40" placeholder="Platform (BRI, BCA, dll)" autocomplete="off" />
        <input name="gift_number" type="text" inputmode="numeric" maxlength="30" placeholder="Nomor rekening" autocomplete="off" />
        <input name="gift_name" class="gift-name" type="text" maxlength="120" placeholder="Nama (a.n.)" autocomplete="off" />
        <button type="button" class="gift-remove" title="Hapus baris ini" aria-label="Hapus baris hadiah ini">&times;</button>
      </div>
    `;
  }

  function addGiftRow() {
    const list = document.getElementById('gift-list');
    if (!list) return;
    if (list.querySelectorAll('.gift-row').length >= MAX_GIFTS) {
      U.toast(`Maksimal ${MAX_GIFTS} hadiah ya`, 'err');
      return;
    }
    list.insertAdjacentHTML('beforeend', giftRowHtml());
    refreshGiftRemoveState();
    updateProgress();
  }

  function refreshGiftRemoveState() {
    const rows = document.querySelectorAll('#gift-list .gift-row');
    rows.forEach((r) => {
      const btn = r.querySelector('.gift-remove');
      if (btn) btn.hidden = rows.length <= 1;
    });
  }

  function resetGifts() {
    const list = document.getElementById('gift-list');
    if (!list) return;
    list.innerHTML = giftRowHtml();
    refreshGiftRemoveState();
  }

  function collectGifts() {
    return [...document.querySelectorAll('#gift-list .gift-row')]
      .map((rowEl) => ({
        platform: rowEl.querySelector('[name="gift_platform"]')?.value.trim() || '',
        number: rowEl.querySelector('[name="gift_number"]')?.value.trim() || '',
        name: rowEl.querySelector('[name="gift_name"]')?.value.trim() || '',
      }))
      .filter((g) => g.platform || g.number || g.name);
  }

  // ================= FOTO MEMPELAI (upload ke repo GitHub via /api/upload) =================
  function initPhotos() {
    const input = document.getElementById('photo-input');
    const list = document.getElementById('photo-list');
    if (!input || !list) return;
    input.addEventListener('change', () => {
      [...input.files].forEach((f) => uploadPhoto(f));
      input.value = ''; // reset biar file yang sama bisa dipilih ulang
    });
    list.addEventListener('click', (e) => {
      const btn = e.target.closest('.photo-remove');
      if (!btn) return;
      const idx = Number(btn.dataset.idx);
      if (photos[idx]) {
        if (photos[idx].preview) URL.revokeObjectURL(photos[idx].preview);
        photos.splice(idx, 1);
        renderPhotos();
        updateProgress();
      }
    });
  }

  // nama folder di repo upload: slug dari nama panggilan kedua mempelai (mis. "andi-indi")
  function photoFolderSlug() {
    const g = document.getElementById('groom_nickname')?.value || '';
    const b = document.getElementById('bride_nickname')?.value || '';
    return [g, b]
      .map((s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''))
      .filter(Boolean)
      .join('-')
      .slice(0, 48);
  }

  async function uploadPhoto(file) {
    if (photos.length >= MAX_PHOTOS) {
      U.toast(`Maksimal ${MAX_PHOTOS} foto ya`, 'err');
      return;
    }
    if (file.size > MAX_PHOTO_MB * 1024 * 1024) {
      U.toast(`"${file.name}" lebih dari ${MAX_PHOTO_MB}MB — kecilkan dulu ya`, 'err');
      return;
    }
    if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) {
      U.toast(`"${file.name}" bukan JPG / PNG / WEBP / GIF`, 'err');
      return;
    }

    // tampil duluan sebagai "Mengunggah…" biar user lihat statusnya
    const item = { url: '', name: file.name, preview: URL.createObjectURL(file), uploading: true };
    photos.push(item);
    renderPhotos();

    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', photoFolderSlug());
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || !json.ok) {
        throw new Error((json && json.error) || `HTTP ${res.status}`);
      }
      item.url = json.url;
      item.uploading = false;
    } catch (err) {
      photos = photos.filter((p) => p !== item);
      URL.revokeObjectURL(item.preview);
      U.toast(`Gagal upload "${file.name}": ${err.message}`, 'err');
    } finally {
      renderPhotos();
      updateProgress();
    }
  }

  function renderPhotos() {
    const list = document.getElementById('photo-list');
    if (!list) return;
    list.innerHTML = photos.map((p, i) => `
      <div class="photo-card${p.uploading ? ' uploading' : ''}">
        <img class="photo-thumb" src="${U.esc(p.preview || p.url)}" alt="${U.esc(p.name)}" />
        ${p.uploading ? '<span class="photo-badge">Mengunggah…</span>' : ''}
        <button type="button" class="photo-remove" data-idx="${i}" title="Hapus foto ini" aria-label="Hapus foto ini">&times;</button>
      </div>
    `).join('');
  }

  function resetPhotos() {
    photos.forEach((p) => { if (p.preview) URL.revokeObjectURL(p.preview); });
    photos = [];
    renderPhotos();
  }

  // ================= DESAIN: NAVBAR KATEGORI =================
  // Kategori tidak ditampilkan semuanya sekaligus — client pilih kategori dulu
  // di navbar, baru semua desain kategori itu muncul.
  async function loadDesigns() {
    const wrap = document.getElementById('design-options');
    try {
      const data = await U.api('/api/designs');
      designs = data.designs || [];
      if (!designs.length) {
        wrap.innerHTML = '<p class="loading-note">Belum ada desain tersedia — hubungi admin ya.</p>';
        return;
      }

      // kelompokkan berdasarkan kategori
      const groups = new Map();
      for (const d of designs) {
        const cat = String(d.category || '').toLowerCase() || 'lainnya';
        if (!groups.has(cat)) groups.set(cat, []);
        groups.get(cat).push(d);
      }
      const orderedCats = [
        ...CATEGORY_ORDER.filter((c) => groups.has(c)),
        ...[...groups.keys()].filter((c) => !CATEGORY_ORDER.includes(c)),
      ];
      catGroups = orderedCats.map((cat) => ({ cat, list: groups.get(cat) }));

      wrap.innerHTML = `
        <div class="cat-tabs" id="cat-tabs" role="tablist" aria-label="Pilih kategori desain">
          ${catGroups.map((g) => `
            <button type="button" class="cat-tab" data-cat="${U.esc(g.cat)}" role="tab" aria-selected="false">
              ${U.esc(catLabel(g.cat))}<span class="cat-n">${g.list.length}</span>
            </button>
          `).join('')}
        </div>
        <div class="design-panel" id="design-panel">
          <p class="cat-hint">Pilih kategori desain di atas dulu ya — nanti semua desain dalam kategori itu muncul di sini.</p>
        </div>
        <p class="design-selected-note" id="design-selected-note" hidden></p>
      `;

      document.getElementById('cat-tabs').addEventListener('click', (e) => {
        const btn = e.target.closest('.cat-tab');
        if (!btn) return;
        showCategory(btn.dataset.cat);
      });

      // prefill dari redirect: /?design=slug  (dipakai tombol "Pesan" di web template)
      const params = new URLSearchParams(location.search);
      const want = (params.get('design') || '').toLowerCase();
      const pre = designs.find((d) => d.id === want);
      if (pre) {
        showCategory(String(pre.category || '').toLowerCase() || 'lainnya');
        selectDesign(pre.id, true);
      } else {
        updateProgress();
      }
    } catch (err) {
      wrap.innerHTML = `<p class="loading-note">Gagal memuat desain (${U.esc(err.message)}). Coba refresh.</p>`;
    }
  }

  function showCategory(cat) {
    const group = catGroups.find((g) => g.cat === cat);
    const panel = document.getElementById('design-panel');
    if (!group || !panel) return;
    activeCat = cat;

    document.querySelectorAll('.cat-tab').forEach((b) => {
      const on = b.dataset.cat === cat;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });

    panel.innerHTML = `
      <div class="design-grid">
        ${group.list.map((d) => `
          <label class="design-card" data-id="${U.esc(d.id)}">
            <input type="radio" name="design_id" value="${U.esc(d.id)}" />
            <span class="design-check">
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
            </span>
            <span class="design-name">${U.esc(d.name)}</span>
            <span class="design-price">${U.fmtRp(d.price)}</span>
          </label>
        `).join('')}
      </div>
    `;
    panel.querySelectorAll('.design-card').forEach((card) => {
      card.addEventListener('click', () => selectDesign(card.dataset.id, false));
    });

    // tetap tandai desain yang sudah dipilih sebelumnya (kalau kategorinya kebuka lagi)
    if (selectedDesign) {
      const card = panel.querySelector(`.design-card[data-id="${U.esc(selectedDesign)}"]`);
      if (card) {
        card.classList.add('selected');
        card.querySelector('input').checked = true;
      }
    }
    updateSelectedNote();
  }

  function updateSelectedNote() {
    const note = document.getElementById('design-selected-note');
    if (!note) return;
    const d = designs.find((x) => x.id === selectedDesign);
    if (!d) { note.hidden = true; note.innerHTML = ''; return; }
    const cat = String(d.category || '').toLowerCase() || 'lainnya';
    note.hidden = false;
    note.innerHTML = `Desain terpilih: <strong>${U.esc(d.name)}</strong> · ${U.esc(catLabel(cat))} · ${U.fmtRp(d.price)}`;
  }

  function selectDesign(id, scroll) {
    selectedDesign = id;
    document.querySelectorAll('.design-card').forEach((card) => {
      const on = card.dataset.id === id;
      card.classList.toggle('selected', on);
      card.querySelector('input').checked = on;
    });
    clearFieldError('design_id');
    if (scroll) {
      const el = document.getElementById('design-options');
      if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    updateSelectedNote();
    updateProgress();
  }

  function updateProgress() {
    const bar = document.querySelector('#form-progress .bar');
    if (!bar) return;
    const filled = FIELDS.filter((f) => String(document.getElementById(f)?.value || '').trim()).length
      + (selectedDesign ? 1 : 0)
      + (EVENTS.some((ev) => (document.getElementById(`${ev}_time_end_mode`)?.value || '') !== '') ? 1 : 0)
      + (collectGifts().length ? 1 : 0)
      + (photos.some((p) => p.url) ? 1 : 0);
    const total = FIELDS.length + 4;
    bar.style.width = Math.round((filled / total) * 100) + '%';
  }

  function setFieldError(name, msg) {
    const p = document.querySelector(`[data-error-for="${name}"]`);
    if (p) p.textContent = msg || '';
    const el = document.getElementById(name);
    if (el) el.closest('.field')?.classList.toggle('invalid', !!msg);
  }

  function clearFieldError(name) { setFieldError(name, ''); }

  function clearAllErrors() {
    document.querySelectorAll('.field-error').forEach((p) => { p.textContent = ''; });
    document.querySelectorAll('.field.invalid').forEach((f) => f.classList.remove('invalid'));
  }

  function collectPayload() {
    const payload = {};
    FIELDS.forEach((f) => { payload[f] = document.getElementById(f)?.value?.trim() || ''; });
    payload.design_id = selectedDesign || '';
    // waktu selesai tiap acara: '' | 'HH:MM' | 'selesai'
    EVENTS.forEach((ev) => { payload[`${ev}_time_end`] = timeEndPayload(ev); });
    // hadiah pernikahan: array [{platform, number, name}] (boleh lebih dari satu)
    payload.gift_items = collectGifts();
    // foto mempelai: array URL hasil upload (foto yang masih proses tidak ikut dikirim)
    payload.photos = photos.filter((p) => p.url).map((p) => p.url);
    return payload;
  }

  function validateClient(payload) {
    const errors = {};
    if (!payload.groom_nickname) errors.groom_nickname = 'Wajib diisi';
    if (!payload.groom_name) errors.groom_name = 'Wajib diisi';
    if (!payload.bride_nickname) errors.bride_nickname = 'Wajib diisi';
    if (!payload.bride_name) errors.bride_name = 'Wajib diisi';
    if (!payload.design_id) errors.design_id = 'Pilih salah satu desain undangan dulu ya';
    if (!payload.akad_date && !payload.resepsi_date && !payload.ngunduh_date) {
      errors.akad_date = 'Isi minimal salah satu tanggal acara (akad / resepsi / ngunduh mantu)';
    }
    // waktu selesai dipilih "Jam tertentu" tapi jamnya kosong
    for (const ev of EVENTS) {
      const mode = document.getElementById(`${ev}_time_end_mode`)?.value || '';
      const tval = document.getElementById(`${ev}_time_end`)?.value || '';
      if (mode === 'jam' && !tval) {
        errors[`${ev}_time_end`] = 'Isi jam selesainya, atau ganti pilihan jadi "Sampai selesai"';
      }
    }
    if (!payload.customer_name) errors.customer_name = 'Wajib diisi';
    if (!payload.customer_phone) errors.customer_phone = 'Wajib diisi';
    return errors;
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    if (photos.some((p) => p.uploading)) {
      U.toast('Tunggu foto selesai diupload dulu ya', 'err');
      return;
    }
    clearAllErrors();
    const payload = collectPayload();
    const clientErrors = validateClient(payload);
    if (Object.keys(clientErrors).length) {
      Object.entries(clientErrors).forEach(([k, v]) => setFieldError(k, v));
      const first = Object.keys(clientErrors)[0];
      document.getElementById(first)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      U.toast('Lengkapi data yang ditandai merah dulu ya', 'err');
      return;
    }

    submitting = true;
    const btn = document.getElementById('btn-submit');
    const label = document.getElementById('btn-submit-label');
    label.textContent = 'Mengirim…';
    btn.disabled = true;
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        if (json && json.errors) {
          Object.entries(json.errors).forEach(([k, v]) => setFieldError(k, v));
          const first = Object.keys(json.errors)[0];
          document.getElementById(first)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        U.toast((json && json.error) || 'Gagal mengirim pesanan', 'err');
        return;
      }
      showSuccess(json.order_code);
    } catch (err) {
      U.toast('Koneksi bermasalah. Coba lagi ya.', 'err');
    } finally {
      submitting = false;
      btn.disabled = false;
      label.textContent = 'Kirim Pesanan';
    }
  }

  function showSuccess(code, type = 'wedding') {
    document.getElementById('order-form').hidden = true;
    document.getElementById('form-wedding-wrap').hidden = true;
    document.getElementById('form-ucapan-wrap').hidden = true;
    document.getElementById('type-choice').hidden = true;
    document.querySelector('.hero').hidden = true;
    const panel = document.getElementById('success-panel');
    document.getElementById('success-code').textContent = code;
    const msg = type === 'ucapan'
      ? `Halo! Saya baru saja mengisi form pemesanan ucapan digital Memoraa dengan kode ${code}. Mohon dicek ya, terima kasih!`
      : `Halo! Saya baru saja mengisi form pemesanan undangan Memoraa dengan kode ${code}. Mohon dicek ya, terima kasih!`;
    const wa = U.waLink(U.config.wa_number, msg);
    document.getElementById('btn-wa-confirm').href = wa;
    panel.hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function resetForm() {
    document.getElementById('order-form').reset();
    syncAllTimeEndModes();
    resetGifts();
    resetPhotos();
    resetUcapanForm();
    document.getElementById('success-panel').hidden = true;
    document.querySelector('.hero').hidden = false;
    selectedDesign = null;
    activeCat = '';
    document.querySelectorAll('.design-card.selected').forEach((c) => c.classList.remove('selected'));
    document.querySelectorAll('.cat-tab.active').forEach((b) => {
      b.classList.remove('active');
      b.setAttribute('aria-selected', 'false');
    });
    const panel = document.getElementById('design-panel');
    if (panel) panel.innerHTML = '<p class="cat-hint">Pilih kategori desain di atas dulu ya — nanti semua desain dalam kategori itu muncul di sini.</p>';
    updateSelectedNote();
    clearAllErrors();
    backToChoice(); // balik ke layar pilih jenis biar user bisa pilih lagi
  }

  // ====================================================================
  // ===================== FORM UCAPAN (2 form) =========================
  // ====================================================================

  function initUcapanForm() {
    const form = document.getElementById('ucapan-form');
    form.addEventListener('submit', onUcapanSubmit);

    // id elemen ucapan = key error-nya sendiri (tanpa bentrok dengan form wedding)
    form.addEventListener('input', (e) => {
      const el = e.target;
      if (!el.matches || !el.matches('input, textarea, select')) return;
      if (el.id) clearFieldError(el.id);
      if (el.id === 'ucapan_text') updateUcapanWordCount();
      updateUcapanProgress();
    });

    document.getElementById('btn-copy-code').addEventListener('click', () => {
      U.copyText(document.getElementById('success-code').textContent.trim());
    });

    loadUcapanThemes();
    updateUcapanWordCount();
  }

  // ---------- tema ucapan (designs type=ucapan) ----------
  async function loadUcapanThemes() {
    const wrap = document.getElementById('ucapan-theme-options');
    try {
      const data = await U.api('/api/designs?type=ucapan');
      ucapanThemes = data.designs || [];
      if (!ucapanThemes.length) {
        wrap.innerHTML = '<p class="loading-note">Belum ada tema ucapan tersedia — hubungi admin ya.</p>';
        return;
      }
      wrap.innerHTML = `
        <p class="design-theme-note">Pilih satu tema kejutan — nanti ucapanmu ditampilkan dengan tema itu.</p>
        <div class="design-grid">
          ${ucapanThemes.map((d) => `
            <label class="design-card" data-id="${U.esc(d.id)}">
              <input type="radio" name="ucapan_design" value="${U.esc(d.id)}" />
              <span class="design-emoji" aria-hidden="true">${themeEmoji(d.id)}</span>
              <span class="design-check">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
              </span>
              <span class="design-name">${U.esc(d.name)}</span>
              <span class="design-price">${U.fmtRp(d.price)}</span>
            </label>
          `).join('')}
        </div>
      `;
      wrap.querySelectorAll('.design-card').forEach((card) => {
        card.addEventListener('click', () => selectTheme(card.dataset.id));
      });
      updateUcapanProgress();
    } catch (err) {
      wrap.innerHTML = `<p class="loading-note">Gagal memuat tema (${U.esc(err.message)}). Coba refresh.</p>`;
    }
  }

  function selectTheme(id) {
    selectedTheme = id;
    document.querySelectorAll('#ucapan-theme-options .design-card').forEach((card) => {
      const on = card.dataset.id === id;
      card.classList.toggle('selected', on);
      card.querySelector('input').checked = on;
    });
    clearFieldError('ucapan_design');
    updateUcapanProgress();
  }

  // ---------- penghitung kata isi ucapan ----------
  function updateUcapanWordCount() {
    const el = document.getElementById('ucapan-word-count');
    if (!el) return;
    const words = String(document.getElementById('ucapan_text')?.value || '').trim()
      .split(/\s+/).filter(Boolean).length;
    el.textContent = `${words} kata`;
    el.classList.toggle('good', words >= 40 && words <= 150);
  }

  function updateUcapanProgress() {
    const bar = document.querySelector('#ucapan-progress .bar');
    if (!bar) return;
    const filled = Object.values(UCAPAN_FIELDS)
      .filter((id) => String(document.getElementById(id)?.value || '').trim()).length
      + (selectedTheme ? 1 : 0);
    const total = Object.keys(UCAPAN_FIELDS).length + 1;
    bar.style.width = Math.round((filled / total) * 100) + '%';
  }

  // ---------- validasi & submit ucapan ----------
  // key error server (customer_name, design_id, dst.) → slot error milik form ucapan
  const UCAPAN_ERROR_KEY = {
    design_id: 'ucapan_design',
    customer_name: 'ucapan_customer_name',
    customer_phone: 'ucapan_customer_phone',
    notes: 'ucapan_notes',
  };

  function setUcapanError(name, msg) {
    const key = UCAPAN_ERROR_KEY[name] || name;
    const p = document.querySelector(`#form-ucapan-wrap [data-error-for="${key}"]`);
    if (p) p.textContent = msg || '';
    const elId = key === 'ucapan_design' ? 'ucapan-theme-options' : key;
    const el = document.getElementById(elId);
    if (el && el.closest) el.closest('.field')?.classList.toggle('invalid', !!msg);
  }

  function validateUcapanClient(payload) {
    const errors = {};
    for (const f of UCAPAN_REQUIRED) {
      if (!payload[f]) errors[f] = 'Wajib diisi';
    }
    if (payload.ucapan_text && payload.ucapan_text.length < 5) {
      errors.ucapan_text = 'Isi ucapannya terlalu pendek (minimal 5 karakter)';
    }
    if (!selectedTheme) errors.design_id = 'Pilih salah satu tema ucapan dulu ya';
    return errors;
  }

  async function onUcapanSubmit(e) {
    e.preventDefault();
    if (ucapanSubmitting) return;
    clearAllErrors();
    const payload = {};
    Object.entries(UCAPAN_FIELDS).forEach(([key, id]) => {
      payload[key] = document.getElementById(id)?.value?.trim() || '';
    });
    payload.design_id = selectedTheme || '';

    const clientErrors = validateUcapanClient(payload);
    if (Object.keys(clientErrors).length) {
      Object.entries(clientErrors).forEach(([k, v]) => setUcapanError(k, v));
      const first = Object.keys(clientErrors)[0];
      const key = UCAPAN_ERROR_KEY[first] || first;
      const elId = key === 'ucapan_design' ? 'ucapan-theme-options' : (UCAPAN_FIELDS[first] || key);
      document.getElementById(elId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      U.toast('Lengkapi data yang ditandai merah dulu ya', 'err');
      return;
    }

    ucapanSubmitting = true;
    const btn = document.getElementById('btn-ucapan-submit');
    const label = document.getElementById('btn-ucapan-submit-label');
    label.textContent = 'Mengirim…';
    btn.disabled = true;
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        if (json && json.errors) {
          Object.entries(json.errors).forEach(([k, v]) => setUcapanError(k, v));
          const first = Object.keys(json.errors)[0];
          const key = UCAPAN_ERROR_KEY[first] || first;
          const elId = key === 'ucapan_design' ? 'ucapan-theme-options' : (UCAPAN_FIELDS[first] || key);
          document.getElementById(elId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        U.toast((json && json.error) || 'Gagal mengirim pesanan', 'err');
        return;
      }
      resetUcapanForm(false);
      showSuccess(json.order_code, 'ucapan');
    } catch (err) {
      U.toast('Koneksi bermasalah. Coba lagi ya.', 'err');
    } finally {
      ucapanSubmitting = false;
      btn.disabled = false;
      label.textContent = 'Kirim Pesanan Ucapan';
    }
  }

  /** Kosongkan form ucapan. resetValues=false → field dibiarkan (dipakai sebelum pindah ke panel sukses). */
  function resetUcapanForm(resetValues = true) {
    if (resetValues) {
      document.getElementById('ucapan-form').reset();
      selectedTheme = null;
      document.querySelectorAll('#ucapan-theme-options .design-card.selected').forEach((c) => c.classList.remove('selected'));
      document.querySelectorAll('#ucapan-theme-options .design-card input').forEach((i) => { i.checked = false; });
    }
    updateUcapanWordCount();
    updateUcapanProgress();
  }

  return { init, resetForm };
})();
