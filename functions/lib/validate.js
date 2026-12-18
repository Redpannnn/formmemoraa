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

/**
 * Validasi payload POST /api/orders.
 * Mengembalikan { ok: true, data } atau { ok: false, errors: {field: pesan} }.
 *
 * Tiga acara: akad, resepsi, ngunduh mantu — masing-masing punya
 * tanggal, jam, nama tempat, alamat lengkap, dan link Google Maps.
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

  data.groom_parents = cleanStr(body.groom_parents, 160);
  data.bride_parents = cleanStr(body.bride_parents, 160);

  // desain diverifikasi sudah ada & aktif (dilakukan router sebelum memanggil fungsi ini)
  data.design_id = design.id;
  data.design_name = design.name;
  data.price = Number(design.price) || 0;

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

  data.instagram = cleanStr(body.instagram, 80).replace(/^@+/, '');

  data.love_story = cleanStr(body.love_story, 2000, { multiline: true });

  // hadiah pernikahan: platform (BRI, BCA, dll) + nomor rekening + nama (a.n.)
  data.gift_platform = cleanStr(body.gift_platform, 40);
  data.gift_number = cleanStr(body.gift_number, 30);
  data.gift_name = cleanStr(body.gift_name, 120);
  // gift_info tetap diisi (format ringkas) supaya CSV/export & data lama tetap kompatibel
  const giftParts = [
    data.gift_platform,
    data.gift_number,
    data.gift_name ? `a.n. ${data.gift_name}` : '',
  ].filter(Boolean);
  data.gift_info = giftParts.length
    ? giftParts.join(' · ')
    : cleanStr(body.gift_info, 300, { multiline: true });

  data.music_pref = cleanStr(body.music_pref, 160);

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
