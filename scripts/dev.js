/**
 * Dev server lokal — menjalankan SELURUH aplikasi di satu port (3000):
 *   - Static files dari public/
 *   - API /api/* memakai router yang sama dengan Cloudflare Pages Functions
 *   - Mock Turso (Hrana over HTTP) di 127.0.0.1:8123 dengan file SQLite lokal
 *
 * Jalankan: npm run dev  (atau: node scripts/dev.js)
 * Login admin default: admin123  (ubah via env ADMIN_PASSWORD)
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMockTurso } from './mock-turso.js';
import { handleApiSafe } from '../functions/lib/router.js';
import { ensureSchema, getDb } from '../functions/lib/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3000);
const MOCK_PORT = Number(process.env.MOCK_TURSO_PORT || 8123);
const DEV_DB_DIR = path.join(ROOT, '.dev');
const DEV_DB_FILE = path.join(DEV_DB_DIR, 'local.db');

const env = {
  TURSO_DATABASE_URL: process.env.TURSO_DATABASE_URL || `http://127.0.0.1:${MOCK_PORT}`,
  TURSO_AUTH_TOKEN: process.env.TURSO_AUTH_TOKEN || '',
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'admin123',
  ADMIN_SECRET: process.env.ADMIN_SECRET || 'dev-secret-ganti-di-produksi',
  ADMIN_WA_NUMBER: process.env.ADMIN_WA_NUMBER || '6281234567890',
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

function serveStatic(req, res, pathname) {
  let filePath = pathname === '/' ? '/index.html' : pathname;
  filePath = path.normalize(filePath).replace(/^(\.\.[\/\\])+/, '');
  const abs = path.join(PUBLIC_DIR, filePath);
  if (!abs.startsWith(PUBLIC_DIR)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  let target = abs;
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    // SPA-ish fallback: hanya untuk path tanpa ekstensi
    if (!path.extname(filePath)) target = path.join(PUBLIC_DIR, 'index.html');
    else { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found'); return; }
  }
  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': 'no-cache',
    'x-content-type-options': 'nosniff',
  });
  fs.createReadStream(target).pipe(res);
}

async function handleApiProxy(req, res) {
  const urlObj = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    headers.set(k, Array.isArray(v) ? v.join(', ') : String(v));
  }
  let body;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const buf = Buffer.concat(chunks);
    if (buf.length) body = buf;
  }
  const request = new Request(urlObj.toString(), {
    method: req.method,
    headers,
    body,
  });
  const response = await handleApiSafe(request, env);
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') {
      const cookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [value];
      res.setHeader('set-cookie', cookies);
    } else {
      res.setHeader(key, value);
    }
  });
  res.statusCode = response.status;
  res.setHeader('x-content-type-options', 'nosniff');
  const buf = Buffer.from(await response.arrayBuffer());
  res.end(buf);
}

// ---------- Data demo (hanya untuk development) ----------
const DEMO_ORDERS = [
  { design: ['basic-parahyangan', 'Parahyangan', 50000], groom: ['Rizky', 'Rizky Pratama Wijaya'], bride: ['Anisa', 'Anisa Putri Ramadhani'], parents: ['Bpk. H. Wijaya & Ibu Hj. Sari', 'Bpk. Drs. Ramadhan & Ibu Lestari'], akad: ['-2 days', '2027-02-20', '08:00', 'Masjid Agung Al-Azhar', 'Jl. Sisingamangaraja No. 1, Kebayoran Baru, Jakarta Selatan'], resepsi: ['-2 days', '2027-02-20', '11:00', 'Balai Kartini', 'Jl. Gatot Subroto Kav. 37, Jakarta Selatan'], ngunduh: ['', '', '', '', ''], ig: 'rizkyanisa', status: 'baru' },
  { design: ['basic-soft-bloom', 'Soft Bloom', 35000], groom: ['Bimo', 'Bimo Aryo Setiawan'], bride: ['Sari', 'Sari Kusuma Wards'], parents: ['Bpk. Setiawan & Ibu Wulan', 'Bpk. Kusumo & Ibu Dewi'], akad: ['-1 days', '2027-01-30', '09:00', 'Masjid Raya Bandung', 'Jl. AS Hidayat No. 7, Sumur Bandung, Bandung'], resepsi: ['', '2027-01-30', '12:00', 'Gedung Serbaguna Melati', 'Jl. Merdeka No. 21, Bandung'], ngunduh: ['', '', '', '', ''], ig: 'bimosari', status: 'baru' },
  { design: ['basic-midnight', 'Midnight', 35000], groom: ['Dimas', 'Dimas Anggara'], bride: ['Nadia', 'Nadia Putri Ayu'], parents: ['Bpk. Anggara & Ibu Rina', 'Bpk. Sudirman & Ibu Maya'], akad: ['-3 days', '2026-12-27', '08:00', 'KUA Bogor Utara', 'Jl. Dr. Semeru No. 3, Bogor'], resepsi: ['-3 days', '2026-12-28', '10:00', 'Villa Air Natural', 'Jl. Kakek Bodo No. 21, Bogor'], ngunduh: ['', '', '', '', ''], ig: '', status: 'diproses' },
  { design: ['eksklusif-javanese-terrace', 'Javanese Terrace', 50000], groom: ['Bagus', 'Raditya Bagus Prakoso'], bride: ['Laras', 'Larasati Wulandari'], parents: ['Bpk. Prakoso & Ibu Sri', 'Bpk. Wulandari & Ibu Tin'], akad: ['-4 days', '2027-03-05', '07:30', 'Pendopo Agung Tirta Yuwana', 'Jl. Wirogunan No. 14, Yogyakarta'], resepsi: ['-4 days', '2027-03-06', '09:00', 'Pendopo Agung Tirta Yuwana', 'Jl. Wirogunan No. 14, Yogyakarta'], ngunduh: ['-5 days', '2027-03-20', '10:00', 'Kediaman mempelai wanita', 'Dusun Ngaglik RT 03 RW 02, Sleman, Yogyakarta'], ig: 'baguslaras', status: 'diproses' },
  { design: ['basic-love-letter', 'Love Letter', 40000], groom: ['Fajar', 'Fajar Ramadhan'], bride: ['Hana', 'Hana Zahira'], parents: ['Bpk. Ramadhan & Ibu Nur', 'Bpk. Zahiri & Ibu Fitri'], akad: ['-5 days', '2027-04-10', '08:00', 'Masjid Agung Al-Azhar', 'Jl. Sisingamangaraja, Jakarta Selatan'], resepsi: ['-5 days', '2027-04-10', '11:30', 'Balai Sudirman', 'Jl. Danau Tondano No. 2, Jakarta Pusat'], ngunduh: ['', '', '', '', ''], ig: 'fajarhana', status: 'selesai' },
  { design: ['basic-warm-leaf', 'Warm Leaf', 35000], groom: ['Adit', 'Aditya Nugraha'], bride: ['Kirana', 'Kirana Melati'], parents: ['Bpk. Nugraha & Ibu Ayu', 'Bpk. Melati & Ibu Sinta'], akad: ['-6 days', '2027-01-15', '09:00', 'Masjid Agung Semarang', 'Jl. Gajah Raya No. 1, Semarang'], resepsi: ['-6 days', '2027-01-16', '11:00', 'The Glass House', 'Jl. Pandanaran No. 5, Semarang'], ngunduh: ['', '', '', '', ''], ig: '', status: 'selesai' },
  { design: ['basic-sketch-art', 'Sketch Art', 35000], groom: ['Raka', 'Raka Prasetya'], bride: ['Naya', 'Naya Aprilia'], parents: ['Bpk. Prasetya & Ibu Lita', 'Bpk. Aprilia & Ibu Vina'], akad: ['-7 days', '2027-05-22', '08:00', 'KUA Wonokromo', 'Jl. Darmo Permai III, Surabaya'], resepsi: ['-7 days', '2027-05-22', '10:00', 'Rumah Kaca Taman', 'Jl. Raya Darmo Permai, Surabaya'], ngunduh: ['', '', '', '', ''], ig: 'rakanaya', status: 'baru' },
  { design: ['basic-cheerful-love', 'Cheerful Love', 35000], groom: ['Yoga', 'Yoga Adiputra'], bride: ['Citra', 'Citra Ayu Lestari'], parents: ['Bpk. Adiputra & Ibu Ratna', 'Bpk. Lestari & Ibu Yuli'], akad: ['', '', '', '', ''], resepsi: ['', '', '', '', ''], ngunduh: ['-8 days', '2027-02-06', '08:30', 'Sindu Kusuma Edupark', 'Jl. Pogung Baru, Sleman, Yogyakarta'], ig: 'yogacitra', status: 'selesai' },
  { design: ['eksklusif-royal-heritage', 'Royal Heritage', 45000], groom: ['Ilham', 'Ilham Maulana'], bride: ['Vira', 'Vira Amelia'], parents: ['Bpk. Maulana & Ibu Euis', 'Bpk. Amelia & Ibu Rika'], akad: ['-9 days', '2027-06-12', '08:00', 'Masjid Agung Trans Studio', 'Jl. Gatot Subroto, Bandung'], resepsi: ['-9 days', '2027-06-12', '11:00', 'Balai Sudirman', 'Jl. Danau Tondano No. 2, Bandung'], ngunduh: ['', '', '', '', ''], ig: '', status: 'diproses' },
  { design: ['eksklusif-terracota-minang', 'Terracota Minang', 50000], groom: ['Bayu', 'Bayu Sekar Arum'], bride: ['Dewi', 'Dewi Anggraini'], parents: ['Bpk. Sekar & Ibu Parum', 'Bpk. Anggraini & Ibu Wiwik'], akad: ['-10 days', '2027-03-19', '07:00', 'Masjid Raya Bayang', 'Koto Pariangan, Batusangkar, Tanah Datar'], resepsi: ['-10 days', '2027-03-20', '09:00', 'Lapangan Batusangkar', 'Jl. Harau, Batusangkar'], ngunduh: ['', '', '', '', ''], ig: 'bayudewi', status: 'batal' },
  { design: ['basic-tropical-garden', 'Tropical Garden', 40000], groom: ['Galih', 'Galih Saputra'], bride: ['Ratna', 'Ratna Kumala Dewi'], parents: ['Bpk. Saputra & Ibu Ina', 'Bpk. Kumala & Ibu Dewi'], akad: ['-11 days', '2027-01-08', '08:00', 'Masjid Agung Medan', 'Jl. SM Raja No. 42, Medan'], resepsi: ['-11 days', '2027-01-09', '11:00', 'Grand Ballroom Hotel Cendana', 'Jl. Asia No. 25, Medan'], ngunduh: ['', '', '', '', ''], ig: 'galihratna', status: 'selesai' },
  { design: ['eksklusif-serene', 'Serene Love', 40000], groom: ['Rio', 'Rio Febrian'], bride: ['Mila', 'Kamila Azzahra'], parents: ['Bpk. Febrian & Ibu Tati', 'Bpk. Azzahra & Ibu Mila'], akad: ['-12 days', '2027-04-03', '09:00', 'Masjid Agung Al-Azhar', 'Jl. Sisingamangaraja, Jakarta Selatan'], resepsi: ['', '2027-04-04', '12:00', 'Gedung Joang 45', 'Jl. Menteng Raya No. 31, Jakarta Pusat'], ngunduh: ['', '', '', '', ''], ig: 'riomila', status: 'diproses' },
];

async function seedDemoData(db) {
  const res = db.prepare('SELECT COUNT(*) AS n FROM orders').get();
  if (Number(res.n) > 0) return false;
  const insert = db.prepare(`
    INSERT INTO orders (
      order_code, order_type, design_id, design_name, price,
      occasion, sender_nickname, sender_name, recipient_nickname, recipient_name, ucapan_text,
      groom_nickname, groom_name, bride_nickname, bride_name, groom_parents, bride_parents,
      akad_date, akad_time, akad_venue, akad_address, akad_maps,
      resepsi_date, resepsi_time, resepsi_venue, resepsi_address, resepsi_maps,
      ngunduh_date, ngunduh_time, ngunduh_venue, ngunduh_address, ngunduh_maps,
      instagram, love_story, gift_info, music_pref,
      customer_name, customer_phone, notes, admin_notes, status,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      datetime('now', ?, ?), datetime('now', ?, ?, '+2 hours'))
  `);
  let seq = 0;
  const CODE_SUFFIX = ['A7K2', 'BX9M', 'QW3N', 'ZP8L', 'TR5C', 'JM4V', 'KD7X', 'NB2R', 'FG9T', 'HV3W', 'LC6Y', 'SD5Q'];
  for (const o of DEMO_ORDERS) {
    seq += 1;
    // beri jam berbeda supaya grafik harian bervariasi
    const dayMod = `-${o.age || seq} days`;
    const hourMod = `-${(seq * 7) % 11} hours`;
    const code = `UND-${String(260101 + seq * 7).slice(0, 6)}-${CODE_SUFFIX[seq - 1]}`;
    const maps = (venue) => (venue ? 'https://maps.google.com/?q=' + encodeURIComponent(venue) : '');
    insert.run(
      code, 'wedding', o.design[0], o.design[1], o.design[2],
      '', '', '', '', '', '',
      o.groom[0], o.groom[1], o.bride[0], o.bride[1], o.parents[0], o.parents[1],
      o.akad[1] || '', o.akad[2] || '', o.akad[3] || '', o.akad[4] || '', maps(o.akad[3]),
      o.resepsi[1] || '', o.resepsi[2] || '', o.resepsi[3] || '', o.resepsi[4] || '', maps(o.resepsi[3]),
      o.ngunduh[1] || '', o.ngunduh[2] || '', o.ngunduh[3] || '', o.ngunduh[4] || '', maps(o.ngunduh[3]),
      o.ig,
      `Kami ketemu tahun 2023 di sebuah acara kampus. Sejak itu kami jalan bareng sampai akhirnya memutuskan melanjutkan ke jenjang yang serius.`,
      seq % 2 === 1 ? 'BCA 1234567890 a.n. ' + o.groom[1] : '',
      'Pop akustik romantis',
      `${o.groom[0]} & ${o.bride[0]}`,
      `62${String(81234567890 + seq * 137).slice(0, 10)}`, '',
      o.status === 'batal' ? 'Client membatalkan karena menunda acara.' : '',
      o.status,
      dayMod, hourMod, dayMod, hourMod
    );
  }

  // 3 pesanan ucapan demo (ulang tahun, anniversary, wisuda)
  const UCP_DEMO = [
    {
      design: ['ucapan-kejutan-kucing', 'Kejutan Kucing', 20000],
      occasion: 'ulang-tahun',
      sender: ['Dinda', 'Dinda Ayu Permata'],
      recipient: ['Salsa', 'Salsabila Rahma'],
      text: 'Selamat ulang tahun ke-20, Salsa! Semoga tahun baru ini penuh kebahagiaan, cat-cute yang menggemaskan, dan semua mimpi yang kamu tanam tahun lalu akhirnya mekar. Jangan lupa bahagia ya hari ini!',
      customer: 'Dinda Ayu', status: 'baru', age: 1,
    },
    {
      design: ['ucapan-taman-mekar', 'Taman Mekar', 20000],
      occasion: 'anniversary',
      sender: ['Raka', 'Raka Dwi Prasetyo'],
      recipient: ['Nayla', 'Nayla Ayu Wulandari'],
      text: 'Happy anniversary tahun ke-3, Nayla sayang. Tiga tahun ini kayak taman yang kita rawat bareng — kadang hujan, tapi bunganya makin banyak dan makin indah. Terima kasih sudah selalu bertahan bersamaku.',
      customer: 'Raka Dwi', status: 'diproses', age: 3,
    },
    {
      design: ['ucapan-kado-matcha', 'Kado Matcha', 20000],
      occasion: 'wisuda',
      sender: ['Mama', 'Endang Sri Wahyuni'],
      recipient: ['Fajar', 'Fajar Adi Nugroho'],
      text: 'Selamat wisuda, Nak! Empat tahun perjuangan akhirnya terbayar. Semoga masa depanmu selembut matcha favoritmu, dan setiap langkahmu selalu dijalan yang benar. Mama dan papa bangga banget.',
      customer: 'Endang Sri', status: 'selesai', age: 5,
    },
  ];
  for (const u of UCP_DEMO) {
    seq += 1;
    const dayMod = `-${u.age} days`;
    const hourMod = `-${(seq * 7) % 11} hours`;
    const code = `UCP-${String(260101 + seq * 7).slice(0, 6)}-${CODE_SUFFIX[(seq - 1) % CODE_SUFFIX.length]}`;
    insert.run(
      code, 'ucapan', u.design[0], u.design[1], u.design[2],
      u.occasion, u.sender[0], u.sender[1], u.recipient[0], u.recipient[1], u.text,
      '', '', '', '', '', '',
      '', '', '', '', '',
      '', '', '', '', '',
      '', '', '', '', '',
      '',
      '', '', '',
      u.customer,
      `62${String(81234567890 + seq * 137).slice(0, 10)}`, '', '',
      u.status,
      dayMod, hourMod, dayMod, hourMod
    );
  }
  return true;
}

// ---------- Boot ----------
async function main() {
  fs.mkdirSync(DEV_DB_DIR, { recursive: true });
  const { db } = await startMockTurso({ port: MOCK_PORT, dbFile: DEV_DB_FILE });

  console.log('[dev] Menyiapkan skema database...');
  await ensureSchema(env);
  const seeded = await seedDemoData(db);
  if (seeded) console.log('[dev] Data demo 12 pesanan ditambahkan.');

  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    try {
      const urlObj = new URL(req.url, `http://127.0.0.1:${PORT}`);
      if (urlObj.pathname.startsWith('/api/')) {
        await handleApiProxy(req, res);
      } else {
        serveStatic(req, res, urlObj.pathname);
      }
    } catch (err) {
      console.error('[dev] request error:', err);
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Dev server error' }));
      } else {
        res.end();
      }
    } finally {
      console.log(`[dev] ${req.method} ${req.url} → ${res.statusCode} (${Date.now() - started}ms)`);
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[dev] Aplikasi jalan di http://0.0.0.0:${PORT}`);
    console.log(`[dev] Login admin default: ${env.ADMIN_PASSWORD} (ubah via env ADMIN_PASSWORD)`);
  });
}

main().catch((err) => {
  console.error('[dev] Gagal start:', err);
  process.exit(1);
});
