/** Validasi & pembersihan input dari form pemesanan. */

function cleanStr(v, maxLen, { multiline = false } = {}) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // buang kontrol kecuali newline & tab bila multiline
  s = multiline ? s.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '') : s.replace(/[\u0000-\u001F\u007F]/g, ' ');
  s = multiline ? s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ');
  s = s.trim();
  return s.slice(0, maxLen);
}

export function normalizePhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith('8')) digits = `62${digits}`;
  else if (digits.startsWith('60') && digits.length > 10) {
    // 60 = kode Indonesia tanpa '2' — orang sering salah ketik 62
    digits = `62${digits.slice(2)}`;
  }
  return digits;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

// link maps: https://..., atau tanpa protokol (maps.app.goo.gl/xxx, maps.google.com/?q=...)
const MAPS_RE = /^(https?:\/\/|[\w.-]+\.[a-z]{2,})/i;

// Hadiah pernikahan: maksimal 10 baris, tiap baris { platform, number, name }
const MAX_GIFTS = 10;

// Foto mempelai: maksimal 10 URL, tiap URL maksimal 300 karakter, wajib https
const MAX_PHOTOS = 10;

/**
 * Validasi payload POST /api/orders.
 * Mengembalikan { ok: true, data } atau { ok: false, errors: {field: pesan} }.
 *
 * Tiga acara: akad, resepsi, ngunduh mantu — masing-masing punya
 * tanggal, jam mulai, WAKTU SELESAI (jam atau "selesai"), nama tempat,
 * alamat lengkap, dan link Google Maps.
 *
 * Revisi Memoraa:
 * - Instagram per mempelai: groom_instagram & bride_instagram
 *   (kolom lama `instagram` tetap diterima untuk kompatibilitas)
 * - Nama orang tua dipisah per orang tua: groom_father/groom_mother &
 *   bride_father/bride_mother (client lama yang masih kirim satu kolom
 *   gabungan groom_parents/bride_parents tetap diterima & dipecah otomatis)
 * - Waktu selesai tiap acara: kosong / "HH:MM" / "selesai"
 * - Hadiah pernikahan bisa lebih dari satu: gift_items = [{platform, number, name}]
 *   (client lama yang masih kirim gift_platform/gift_number/gift_name tetap diterima)
 * - Foto mempelai: photos = array URL hasil /api/upload (disimpan ke repo GitHub)
 */
export function validateOrder(body, design) {
  const errors = {};
  const data = {};

  data.groom_nickname = cleanStr(body.groom_nickname, 60);
  data.groom_name = cleanStr(body.groom_name, 120);
  data.bride_nickname = cleanStr(body.bride_nickname, 60);
  data.bride_name = cleanStr(body.bride_name, 120);
  if (!data.groom_nickname) errors.groom_nickname = 'Nama panggilan mempelai pria wajib diisi';
  if (!data.groom_name) errors.groom_name = 'Nama lengkap mempelai pria wajib diisi';
  if (!data.bride_nickname) errors.bride_nickname = 'Nama panggilan mempelai wanita wajib diisi';
  if (!data.bride_name) errors.bride_name = 'Nama lengkap mempelai wanita wajib diisi';

  // nama orang tua per mempelai dipisah jadi bapak & ibu (revisi Memoraa)
  data.groom_father = cleanStr(body.groom_father, 120);
  data.groom_mother = cleanStr(body.groom_mother, 120);
  data.bride_father = cleanStr(body.bride_father, 120);
  data.bride_mother = cleanStr(body.bride_mother, 120);
  // client lama masih kirim satu kolom gabungan → pecah jadi bapak/ibu (kalau kolom baru kosong)
  if (!data.groom_father && !data.groom_mother && body.groom_parents) {
    const legacy = splitParents(body.groom_parents);
    data.groom_father = legacy.father;
    data.groom_mother = legacy.mother;
  }
  if (!data.bride_father && !data.bride_mother && body.bride_parents) {
    const legacy = splitParents(body.bride_parents);
    data.bride_father = legacy.father;
    data.bride_mother = legacy.mother;
  }
  // ringkasan gabungan tetap diisi (dipakai CSV export & tampilan lama)
  data.groom_parents = combineParents(data.groom_father, data.groom_mother, cleanStr(body.groom_parents, 160));
  data.bride_parents = combineParents(data.bride_father, data.bride_mother, cleanStr(body.bride_parents, 160));

  // desain diverifikasi sudah ada & aktif (dilakukan router sebelum memanggil fungsi ini)
  data.design_id = design.id;
  data.design_name = design.name;
  data.price = Number(design.price) || 0;
  data.order_type = 'wedding';

  // ---------- detail acara: akad / resepsi / ngunduh mantu ----------
  const EVENTS = ['akad', 'resepsi', 'ngunduh'];
  const LABELS = { akad: 'akad', resepsi: 'resepsi', ngunduh: 'ngunduh mantu' };

  for (const ev of EVENTS) {
    const date = cleanStr(body[`${ev}_date`], 10);
    const time = cleanStr(body[`${ev}_time`], 5);
    if (date && !DATE_RE.test(date)) errors[`${ev}_date`] = `Format tanggal ${LABELS[ev]} tidak valid`;
    if (time && !TIME_RE.test(time)) errors[`${ev}_time`] = `Format jam ${LABELS[ev]} tidak valid`;
    data[`${ev}_date`] = date;
    data[`${ev}_time`] = time;

    // waktu selesai: kosong / "HH:MM" / "selesai"
    const timeEndRaw = cleanStr(body[`${ev}_time_end`], 10).toLowerCase();
    let timeEnd = '';
    if (timeEndRaw) {
      if (timeEndRaw === 'selesai') timeEnd = 'selesai';
      else if (TIME_RE.test(timeEndRaw)) timeEnd = timeEndRaw;
      else errors[`${ev}_time_end`] = `Waktu selesai ${LABELS[ev]} tidak valid (isi jam atau "selesai")`;
    }
    data[`${ev}_time_end`] = timeEnd;

    const venue = cleanStr(body[`${ev}_venue`], 160);
    const address = cleanStr(body[`${ev}_address`], 300, { multiline: true });
    const maps = cleanStr(body[`${ev}_maps`], 300);
    if (maps && !MAPS_RE.test(maps)) {
      errors[`${ev}_maps`] = `Link Google Maps ${LABELS[ev]} tidak valid`;
    }
    data[`${ev}_venue`] = venue;
    data[`${ev}_address`] = address;
    data[`${ev}_maps`] = maps;
  }
  if (!data.akad_date && !data.resepsi_date && !data.ngunduh_date) {
    errors.akad_date = 'Isi minimal salah satu tanggal acara (akad / resepsi / ngunduh mantu)';
  }

  // Instagram per mempelai (baru); kolom tunggal lama tetap diisi kalau client lama masih kirim
  data.groom_instagram = cleanStr(body.groom_instagram, 80).replace(/^@+/, '');
  data.bride_instagram = cleanStr(body.bride_instagram, 80).replace(/^@+/, '');
  data.instagram = cleanStr(body.instagram, 80).replace(/^@+/, '');

  data.love_story = cleanStr(body.love_story, 2000, { multiline: true });

  // hadiah pernikahan: bisa lebih dari satu baris
  const gifts = parseGiftItems(body);
  data.gift_items = gifts.length ? JSON.stringify(gifts) : '';
  // baris pertama tetap dicopy ke 3 kolom lama supaya CSV/data lama tetap kompatibel
  data.gift_platform = gifts[0] ? gifts[0].platform : '';
  data.gift_number = gifts[0] ? gifts[0].number : '';
  data.gift_name = gifts[0] ? gifts[0].name : '';
  // gift_info: ringkasan semua item (satu baris per hadiah) — dipakai export CSV & fallback
  data.gift_info = gifts.length
    ? gifts
        .map((g) => [g.platform, g.number, g.name ? `a.n. ${g.name}` : ''].filter(Boolean).join(' · '))
        .join('\n')
    : cleanStr(body.gift_info, 300, { multiline: true });

  data.music_pref = cleanStr(body.music_pref, 160);

  // foto mempelai: array URL https hasil /api/upload (revisi Memoraa).
  // Simpan sebagai JSON string (pola yang sama dengan gift_items).
  // Hanya terima https & buang duplikat; jumlah dibatasi biar payload wajar.
  let photosRaw = body.photos;
  if (photosRaw === undefined || photosRaw === null || photosRaw === '') photosRaw = [];
  if (typeof photosRaw === 'string' && photosRaw.trim()) {
    try {
      const parsed = JSON.parse(photosRaw);
      if (Array.isArray(parsed)) photosRaw = parsed;
    } catch {
      photosRaw = null;
    }
  }
  if (!Array.isArray(photosRaw)) {
    errors.photos = 'Format foto tidak valid — kirim ulang fotonya ya';
    photosRaw = [];
  }
  const photos = [...new Set(
    photosRaw
      .map((u) => cleanStr(u, 300))
      .filter((u) => /^https:\/\/[^\s"<>]+$/i.test(u))
  )].slice(0, MAX_PHOTOS);
  data.photos = photos.length ? JSON.stringify(photos) : '';

  data.customer_name = cleanStr(body.customer_name, 120);
  if (!data.customer_name) errors.customer_name = 'Nama pemesan wajib diisi';

  const phone = normalizePhone(body.customer_phone);
  if (!phone) errors.customer_phone = 'Nomor WhatsApp wajib diisi';
  else if (phone.length < 9 || phone.length > 15 || !phone.startsWith('62')) {
    errors.customer_phone = 'Nomor WhatsApp tidak valid (contoh: 0812xxxx / 62812xxxx)';
  }
  data.customer_phone = phone;

  data.notes = cleanStr(body.notes, 1000, { multiline: true });

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, data };
}

/**
 * Pecah satu kolom "Nama orang tua" lama (mis. "Bpk. H. Wijaya & Ibu Hj. Sari")
 * jadi { father, mother }. Pemisah yang dikenali: "&" atau baris baru.
 * Kalau tidak ada pemisah, seluruh teks dianggap nama bapak.
 */
function splitParents(raw) {  const parts = String(raw || '').split(/[&\n]/).map((s) => s.trim()).filter(Boolean);
  return { father: parts[0] || '', mother: parts.slice(1).join(' & ') || '' };
}

/** Gabung nama bapak & ibu jadi satu baris ringkasan; fallback ke teks lama. */
function combineParents(father, mother, legacy) {
  const parts = [father, mother].map((s) => String(s || '').trim()).filter(Boolean);
  if (parts.length) return parts.join(' & ');
  return legacy || '';
}

/**
 * Ambil daftar hadiah dari payload:
 * 1) client baru  → body.gift_items = [{platform, number, name}, ...] (array / string JSON)
 * 2) client lama  → body.gift_platform + body.gift_number + body.gift_name (satu hadiah)
 * Kalau dua-duanya tidak ada → array kosong (gift_info teks lama tetap diterima lewat jalur lain).
 */
function parseGiftItems(body) {
  let arr = null;
  if (Array.isArray(body.gift_items)) {
    arr = body.gift_items;
  } else if (typeof body.gift_items === 'string' && body.gift_items.trim()) {
    try {
      const parsed = JSON.parse(body.gift_items);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      /* bukan JSON valid → abaikan, pakai jalur lama */
    }
  }
  if (arr) {
    return arr
      .slice(0, MAX_GIFTS)
      .map((g) => ({
        platform: cleanStr(g && g.platform, 40),
        number: cleanStr(g && g.number, 30),
        name: cleanStr(g && g.name, 120),
      }))
      .filter((g) => g.platform || g.number || g.name);
  }

  // jalur client lama: 3 field tunggal
  const platform = cleanStr(body.gift_platform, 40);
  const number = cleanStr(body.gift_number, 30);
  const name = cleanStr(body.gift_name, 120);
  if (platform || number || name) return [{ platform, number, name }];
  return [];
}

// Jenis ucapan yang dikenali (form ucapan digital)
const OCCASIONS = ['ulang-tahun', 'anniversary', 'wisuda', 'kelahiran', 'lainnya'];

/**
 * Validasi payload POST /api/orders untuk pesanan UCAPAN (order_type='ucapan').
 * Disebut router kalau tema (design) yang dipilih bertipe 'ucapan'.
 *
 * Field wajib:
 * - nama panggilan & lengkap pengirim dan penerima
 * - isi ucapan (teks)
 * - tema ucapan (design.type === 'ucapan', diverifikasi router)
 * - nama pemesan + nomor WhatsApp
 */
export function validateUcapanOrder(body, design) {
  const errors = {};
  const data = {};

  data.sender_nickname = cleanStr(body.sender_nickname, 60);
  data.sender_name = cleanStr(body.sender_name, 120);
  if (!data.sender_nickname) errors.sender_nickname = 'Nama panggilan pengirim wajib diisi';
  if (!data.sender_name) errors.sender_name = 'Nama lengkap pengirim wajib diisi';

  data.recipient_nickname = cleanStr(body.recipient_nickname, 60);
  data.recipient_name = cleanStr(body.recipient_name, 120);
  if (!data.recipient_nickname) errors.recipient_nickname = 'Nama panggilan penerima wajib diisi';
  if (!data.recipient_name) errors.recipient_name = 'Nama lengkap penerima wajib diisi';

  const occasion = cleanStr(body.occasion, 20).toLowerCase();
  if (occasion && !OCCASIONS.includes(occasion)) {
    errors.occasion = 'Jenis ucapan tidak valid';
  }
  data.occasion = occasion || 'lainnya';

  const text = cleanStr(body.ucapan_text, 2000, { multiline: true });
  if (!text) errors.ucapan_text = 'Isi ucapan wajib ditulis';
  else if (text.length < 5) errors.ucapan_text = 'Isi ucapannya terlalu pendek (minimal 5 karakter)';
  data.ucapan_text = text;

  // tema ucapan sudah diverifikasi router (ada & aktif & bertipe ucapan)
  data.design_id = design.id;
  data.design_name = design.name;
  data.price = Number(design.price) || 0;

  data.customer_name = cleanStr(body.customer_name, 120);
  if (!data.customer_name) errors.customer_name = 'Nama pemesan wajib diisi';

  const phone = normalizePhone(body.customer_phone);
  if (!phone) errors.customer_phone = 'Nomor WhatsApp wajib diisi';
  else if (phone.length < 9 || phone.length > 15 || !phone.startsWith('62')) {
    errors.customer_phone = 'Nomor WhatsApp tidak valid (contoh: 0812xxxx / 62812xxxx)';
  }
  data.customer_phone = phone;

  data.notes = cleanStr(body.notes, 1000, { multiline: true });

  data.order_type = 'ucapan';

  // field wedding dikosongkan supaya baris DB rapi (INSERT memakai semua kolom)
  data.groom_nickname = ''; data.groom_name = ''; data.bride_nickname = ''; data.bride_name = '';
  data.groom_father = ''; data.groom_mother = ''; data.bride_father = ''; data.bride_mother = '';
  data.groom_parents = ''; data.bride_parents = '';
  data.groom_instagram = ''; data.bride_instagram = ''; data.instagram = '';
  for (const ev of ['akad', 'resepsi', 'ngunduh']) {
    data[`${ev}_date`] = ''; data[`${ev}_time`] = ''; data[`${ev}_time_end`] = '';
    data[`${ev}_venue`] = ''; data[`${ev}_address`] = ''; data[`${ev}_maps`] = '';
  }
  data.love_story = ''; data.gift_items = ''; data.gift_platform = ''; data.gift_number = '';
  data.gift_name = ''; data.gift_info = ''; data.music_pref = ''; data.photos = '';

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, data };
}
