/**
 * Akses data (Turso/libSQL) untuk semua fitur.
 * Semua query memakai parameter binding (?), tidak ada string concatenation.
 */

import { createClient, rowsAsObjects } from './libsql.js';
import { generateOrderCode } from './util.js';

// Jenis pesanan: 'wedding' (undangan pernikahan) | 'ucapan' (ucapan ulang tahun, anniversary, dll)
export const ORDER_TYPES = ['wedding', 'ucapan'];

let cached = null;
let ensurePromise = null;

export function getDb(env) {
  if (!cached) {
    cached = createClient({
      url: env.TURSO_DATABASE_URL,
      authToken: env.TURSO_AUTH_TOKEN || '',
    });
  }
  return cached;
}

/** Pastikan skema, migrasi & data awal ada (idempoten, hasil di-cache). */
export function ensureSchema(env) {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      const db = getDb(env);
      await db.executeMultiple(SCHEMA_SQL);
      await migrateExisting(db);
      await seedDesigns(db);
    })().catch((err) => {
      ensurePromise = null; // boleh dicoba lagi
      throw err;
    });
  }
  return ensurePromise;
}

// Catatan: skema di-inline (bukan dibaca dari file schema.sql) supaya satu file kode
// yang sama bisa jalan di Cloudflare Workers maupun Node dev server.

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS designs (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  type         TEXT NOT NULL DEFAULT 'wedding',  -- wedding | ucapan
  category     TEXT NOT NULL DEFAULT '',
  price        INTEGER NOT NULL DEFAULT 0,
  description  TEXT NOT NULL DEFAULT '',
  is_active    INTEGER NOT NULL DEFAULT 1,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS orders (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  order_code      TEXT NOT NULL UNIQUE,
  order_type      TEXT NOT NULL DEFAULT 'wedding',  -- wedding | ucapan
  design_id       TEXT NOT NULL DEFAULT '',
  design_name     TEXT NOT NULL DEFAULT '',
  price           INTEGER NOT NULL DEFAULT 0,
  groom_nickname  TEXT NOT NULL DEFAULT '',
  groom_name      TEXT NOT NULL DEFAULT '',
  bride_nickname  TEXT NOT NULL DEFAULT '',
  bride_name      TEXT NOT NULL DEFAULT '',
  groom_parents   TEXT NOT NULL DEFAULT '',
  bride_parents   TEXT NOT NULL DEFAULT '',
  -- nama orang tua dipisah per orang (revisi Memoraa)
  groom_father    TEXT NOT NULL DEFAULT '',
  groom_mother    TEXT NOT NULL DEFAULT '',
  bride_father    TEXT NOT NULL DEFAULT '',
  bride_mother    TEXT NOT NULL DEFAULT '',
  -- instagram per mempelai (revisi Memoraa)
  groom_instagram TEXT NOT NULL DEFAULT '',
  bride_instagram TEXT NOT NULL DEFAULT '',
  -- acara 1: akad
  akad_date       TEXT NOT NULL DEFAULT '',
  akad_time       TEXT NOT NULL DEFAULT '',
  akad_time_end   TEXT NOT NULL DEFAULT '',
  akad_venue      TEXT NOT NULL DEFAULT '',
  akad_address    TEXT NOT NULL DEFAULT '',
  akad_maps       TEXT NOT NULL DEFAULT '',
  -- acara 2: resepsi
  resepsi_date    TEXT NOT NULL DEFAULT '',
  resepsi_time    TEXT NOT NULL DEFAULT '',
  resepsi_time_end TEXT NOT NULL DEFAULT '',
  resepsi_venue   TEXT NOT NULL DEFAULT '',
  resepsi_address TEXT NOT NULL DEFAULT '',
  resepsi_maps    TEXT NOT NULL DEFAULT '',
  -- acara 3: ngunduh mantu
  ngunduh_date    TEXT NOT NULL DEFAULT '',
  ngunduh_time    TEXT NOT NULL DEFAULT '',
  ngunduh_time_end TEXT NOT NULL DEFAULT '',
  ngunduh_venue   TEXT NOT NULL DEFAULT '',
  ngunduh_address TEXT NOT NULL DEFAULT '',
  ngunduh_maps    TEXT NOT NULL DEFAULT '',
  instagram       TEXT NOT NULL DEFAULT '',
  love_story      TEXT NOT NULL DEFAULT '',
  -- pesanan ucapan (order_type='ucapan'): pengirim & penerima + isi ucapan
  occasion        TEXT NOT NULL DEFAULT '',        -- ulang-tahun|anniversary|wisuda|kelahiran|lainnya
  sender_nickname TEXT NOT NULL DEFAULT '',
  sender_name     TEXT NOT NULL DEFAULT '',
  recipient_nickname TEXT NOT NULL DEFAULT '',
  recipient_name  TEXT NOT NULL DEFAULT '',
  ucapan_text     TEXT NOT NULL DEFAULT '',
  gift_info       TEXT NOT NULL DEFAULT '',
  gift_items      TEXT NOT NULL DEFAULT '',
  gift_platform   TEXT NOT NULL DEFAULT '',
  gift_number     TEXT NOT NULL DEFAULT '',
  gift_name       TEXT NOT NULL DEFAULT '',
  music_pref      TEXT NOT NULL DEFAULT '',
  -- foto mempelai (revisi Memoraa): JSON array URL dari repo upload GitHub
  photos          TEXT NOT NULL DEFAULT '',
  customer_name   TEXT NOT NULL DEFAULT '',
  customer_phone  TEXT NOT NULL DEFAULT '',
  notes           TEXT NOT NULL DEFAULT '',
  admin_notes     TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'baru',
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_design  ON orders(design_id);
CREATE INDEX IF NOT EXISTS idx_orders_status  ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);
`;

/** Ambil daftar nama kolom sebuah tabel (untuk migrasi tambah-kolom). */
async function tableColumns(db, table) {
  const res = await db.execute(`PRAGMA table_info(${table})`);
  return rowsAsObjects(res.columns, res.rows).map((r) => String(r.name));
}

/**
 * Migrasi ringan untuk DB lama (sebelum revisi Memoraa):
 * - designs: tambah kolom category
 * - orders: kolom acara per-event (venue/address/maps utk akad, resepsi, ngunduh mantu)
 * - orders revisi Memoraa: instagram per mempelai, waktu selesai tiap acara,
 *   gift_items (JSON daftar hadiah, bisa lebih dari satu),
 *   nama orang tua dipisah per orang (bapak & ibu),
 *   dan photos (JSON array URL foto mempelai)
 * - pindahkan nilai venue/venue_address/maps_link lama ke blok akad, lalu buang kolom lama + email
 * Semua langkah aman dijalankan berulang (idempoten).
 */
async function migrateExisting(db) {
  // --- designs: type (wedding|ucapan) + category ---
  try {
    const dCols = await tableColumns(db, 'designs');
    if (dCols.length && !dCols.includes('category')) {
      await db.execute("ALTER TABLE designs ADD COLUMN category TEXT NOT NULL DEFAULT ''");
    }
    if (dCols.length && !dCols.includes('type')) {
      await db.execute("ALTER TABLE designs ADD COLUMN type TEXT NOT NULL DEFAULT 'wedding'");
    }
  } catch { /* tabel belum ada → dibuat oleh SCHEMA_SQL */ }

  // --- orders: kolom acara per-event ---
  try {
    const oCols = await tableColumns(db, 'orders');
    if (!oCols.length) return;
    const additions = [
      // revisi 2 form (wedding + ucapan)
      ['order_type', "TEXT NOT NULL DEFAULT 'wedding'"],
      ['occasion', "TEXT NOT NULL DEFAULT ''"],
      ['sender_nickname', "TEXT NOT NULL DEFAULT ''"],
      ['sender_name', "TEXT NOT NULL DEFAULT ''"],
      ['recipient_nickname', "TEXT NOT NULL DEFAULT ''"],
      ['recipient_name', "TEXT NOT NULL DEFAULT ''"],
      ['ucapan_text', "TEXT NOT NULL DEFAULT ''"],
      ['akad_venue', "TEXT NOT NULL DEFAULT ''"],
      ['akad_address', "TEXT NOT NULL DEFAULT ''"],
      ['akad_maps', "TEXT NOT NULL DEFAULT ''"],
      ['resepsi_venue', "TEXT NOT NULL DEFAULT ''"],
      ['resepsi_address', "TEXT NOT NULL DEFAULT ''"],
      ['resepsi_maps', "TEXT NOT NULL DEFAULT ''"],
      ['ngunduh_date', "TEXT NOT NULL DEFAULT ''"],
      ['ngunduh_time', "TEXT NOT NULL DEFAULT ''"],
      ['ngunduh_venue', "TEXT NOT NULL DEFAULT ''"],
      ['ngunduh_address', "TEXT NOT NULL DEFAULT ''"],
      ['ngunduh_maps', "TEXT NOT NULL DEFAULT ''"],
      // hadiah pernikahan: platform (BRI/BCA/dll) + nomor rekening + nama (a.n.)
      ['gift_platform', "TEXT NOT NULL DEFAULT ''"],
      ['gift_number', "TEXT NOT NULL DEFAULT ''"],
      ['gift_name', "TEXT NOT NULL DEFAULT ''"],
      // revisi Memoraa: instagram per mempelai + waktu selesai acara + daftar hadiah (JSON)
      ['groom_instagram', "TEXT NOT NULL DEFAULT ''"],
      ['bride_instagram', "TEXT NOT NULL DEFAULT ''"],
      ['akad_time_end', "TEXT NOT NULL DEFAULT ''"],
      ['resepsi_time_end', "TEXT NOT NULL DEFAULT ''"],
      ['ngunduh_time_end', "TEXT NOT NULL DEFAULT ''"],
      ['gift_items', "TEXT NOT NULL DEFAULT ''"],
      // revisi Memoraa: nama orang tua dipisah jadi kolom bapak & ibu
      ['groom_father', "TEXT NOT NULL DEFAULT ''"],
      ['groom_mother', "TEXT NOT NULL DEFAULT ''"],
      ['bride_father', "TEXT NOT NULL DEFAULT ''"],
      ['bride_mother', "TEXT NOT NULL DEFAULT ''"],
      // revisi Memoraa: foto mempelai (JSON array URL)
      ['photos', "TEXT NOT NULL DEFAULT ''"],
    ];
    for (const [col, def] of additions) {
      if (!oCols.includes(col)) {
        await db.execute(`ALTER TABLE orders ADD COLUMN ${col} ${def}`);
      }
    }
    // pindahkan data lama (1 venue tunggal) ke blok akad
    if (oCols.includes('venue')) {
      await db.execute("UPDATE orders SET akad_venue = venue WHERE akad_venue = '' AND venue != ''");
    }
    if (oCols.includes('venue_address')) {
      await db.execute("UPDATE orders SET akad_address = venue_address WHERE akad_address = '' AND venue_address != ''");
    }
    if (oCols.includes('maps_link')) {
      await db.execute("UPDATE orders SET akad_maps = maps_link WHERE akad_maps = '' AND maps_link != ''");
    }
    // pecahkan nama orang tua lama (satu kolom gabungan) jadi kolom bapak & ibu
    if (oCols.includes('groom_parents')) {
      await db.execute(
        "UPDATE orders SET " +
        "groom_father = TRIM(SUBSTR(groom_parents, 1, INSTR(groom_parents, '&') - 1)), " +
        "groom_mother = TRIM(SUBSTR(groom_parents, INSTR(groom_parents, '&') + 1)) " +
        "WHERE groom_parents LIKE '%&%' AND groom_father = '' AND groom_mother = ''"
      );
      await db.execute(
        "UPDATE orders SET groom_father = groom_parents " +
        "WHERE groom_parents != '' AND groom_parents NOT LIKE '%&%' AND groom_father = '' AND groom_mother = ''"
      );
    }
    if (oCols.includes('bride_parents')) {
      await db.execute(
        "UPDATE orders SET " +
        "bride_father = TRIM(SUBSTR(bride_parents, 1, INSTR(bride_parents, '&') - 1)), " +
        "bride_mother = TRIM(SUBSTR(bride_parents, INSTR(bride_parents, '&') + 1)) " +
        "WHERE bride_parents LIKE '%&%' AND bride_father = '' AND bride_mother = ''"
      );
      await db.execute(
        "UPDATE orders SET bride_father = bride_parents " +
        "WHERE bride_parents != '' AND bride_parents NOT LIKE '%&%' AND bride_father = '' AND bride_mother = ''"
      );
    }
    // buang kolom lama (aman kalau engine tidak mendukung → dibiarkan tak terpakai)
    for (const col of ['venue', 'venue_address', 'maps_link', 'customer_email']) {
      if (oCols.includes(col)) {
        try { await db.execute(`ALTER TABLE orders DROP COLUMN ${col}`); } catch { /* opsional */ }
      }
    }
  } catch { /* DB baru: tidak ada yang perlu dimigrasi */ }
}

/** Urutan & label kategori — mengikuti kategori di template.memoraa-invitation.my.id */
export const DESIGN_CATEGORIES = [
  { id: 'adat',        label: 'Adat' },
  { id: 'minimalis',   label: 'Minimalis' },
  { id: 'ilustrasi',   label: 'Ilustrasi' },
  { id: 'luxury',      label: 'Luxury' },
  { id: 'photo-series', label: 'Photo Series' },
  { id: 'floral',      label: 'Floral' },
];

/** Katalog desain Memoraa (nama + harga dari template.memoraa-invitation.my.id). */
const DEFAULT_DESIGNS = [
  // Adat
  { id: 'basic-parahyangan',            name: 'Parahyangan',      category: 'adat', price: 50000, sort_order: 1 },
  { id: 'eksklusif-serene',             name: 'Serene Love',      category: 'adat', price: 40000, sort_order: 2 },
  { id: 'eksklusif-vintage-tapestry',   name: 'Vintage Tapestry', category: 'adat', price: 45000, sort_order: 3 },
  { id: 'eksklusif-royal-heritage',     name: 'Royal Heritage',   category: 'adat', price: 45000, sort_order: 4 },
  { id: 'eksklusif-paleja',             name: 'Paleja',           category: 'adat', price: 45000, sort_order: 5 },
  { id: 'eksklusif-terracota-minang',   name: 'Terracota Minang', category: 'adat', price: 50000, sort_order: 6 },
  { id: 'eksklusif-javanese-terrace',   name: 'Javanese Terrace', category: 'adat', price: 50000, sort_order: 7 },
  { id: 'eksklusif-wayang-serenity',    name: 'Wayang Serenity',  category: 'adat', price: 45000, sort_order: 8 },
  { id: 'eksklusif-vintage-peacock',    name: 'Vintage Peacock',  category: 'adat', price: 45000, sort_order: 9 },
  // Minimalis
  { id: 'basic-soft-bloom',       name: 'Soft Bloom',     category: 'minimalis', price: 35000, sort_order: 10 },
  { id: 'basic-midnight',         name: 'Midnight',       category: 'minimalis', price: 35000, sort_order: 11 },
  { id: 'basic-warm-leaf',        name: 'Warm Leaf',      category: 'minimalis', price: 35000, sort_order: 12 },
  { id: 'basic-golden-lantern',   name: 'Golden Lantern', category: 'minimalis', price: 35000, sort_order: 13 },
  // Ilustrasi
  { id: 'basic-sketch-art',       name: 'Sketch Art',     category: 'ilustrasi', price: 35000, sort_order: 14 },
  { id: 'basic-doodle-love',      name: 'Doodle Love',    category: 'ilustrasi', price: 35000, sort_order: 15 },
  { id: 'basic-sweet-chibi',      name: 'Sweet Chibi',    category: 'ilustrasi', price: 40000, sort_order: 16 },
  { id: 'basic-secret-garden',    name: 'Secret Garden',  category: 'ilustrasi', price: 35000, sort_order: 17 },
  // Luxury
  { id: 'basic-crimson-velvet',   name: 'Crimson Velvet', category: 'luxury', price: 35000, sort_order: 18 },
  { id: 'basic-love-letter',      name: 'Love Letter',    category: 'luxury', price: 40000, sort_order: 19 },
  { id: 'basic-sage-olive',       name: 'Sage Olive',     category: 'luxury', price: 40000, sort_order: 20 },
  { id: 'basic-celestial-blue',   name: 'Celestial Blue', category: 'luxury', price: 40000, sort_order: 21 },
  { id: 'eksklusif-rose-crimson', name: 'Rose Crimson',   category: 'luxury', price: 45000, sort_order: 22 },
  // Photo Series
  { id: 'basic-cheerful-love',    name: 'Cheerful Love',  category: 'photo-series', price: 35000, sort_order: 23 },
  { id: 'basic-blue-vintage',     name: 'Blue Vintage',   category: 'photo-series', price: 35000, sort_order: 24 },
  { id: 'basic-lovely-maroon',    name: 'Lovely Maroon',  category: 'photo-series', price: 35000, sort_order: 25 },
  // Floral
  { id: 'basic-tropical-garden',  name: 'Tropical Garden', category: 'floral', price: 40000, sort_order: 26 },
];

// Desain default lama (sebelum revisi Memoraa) — dibersihkan saat migrasi seed v2.
const OLD_DEFAULT_IDS = ['luxe-gold-floral', 'rustic-botanical', 'modern-minimalis', 'javanese-heritage', 'islamic-elegant'];

// Tema ucapan default (revisi 2 form) — bisa dikelola dari dashboard "Kelola Desain".
const DEFAULT_UCAPAN_DESIGNS = [
  { id: 'ucapan-kejutan-kucing', name: 'Kejutan Kucing', price: 20000, sort_order: 101 },
  { id: 'ucapan-taman-mekar',    name: 'Taman Mekar',    price: 20000, sort_order: 102 },
  { id: 'ucapan-kado-matcha',    name: 'Kado Matcha',    price: 20000, sort_order: 103 },
];

const SEED_VERSION = 3;

async function seedDesigns(db) {
  // versi seed tersimpan di settings.design_seed_ver
  let ver = 0;
  try {
    const r = await db.execute("SELECT value FROM settings WHERE key = 'design_seed_ver'");
    const rows = rowsAsObjects(r.columns, r.rows);
    ver = Number(rows[0] && rows[0].value) || 0;
  } catch { /* settings tabel mungkin belum ada */ }
  if (ver >= SEED_VERSION) return;

  // 1) bersihkan katalog default lama yang tidak dipakai pesanan apa pun
  for (const id of OLD_DEFAULT_IDS) {
    try {
      const used = await db.execute('SELECT COUNT(*) AS n FROM orders WHERE design_id = ?', [id]);
      const n = Number(rowsAsObjects(used.columns, used.rows)[0].n);
      if (!n) await db.execute('DELETE FROM designs WHERE id = ?', [id]);
    } catch { /* abaikan */ }
  }

  // 2) pastikan semua desain Memoraa ada (nama & harga ikut katalog)
  for (const d of DEFAULT_DESIGNS) {
    await db.execute(
      "INSERT OR IGNORE INTO designs (id, name, type, category, price, is_active, sort_order) VALUES (?, ?, 'wedding', ?, ?, 1, ?)",
      [d.id, d.name, d.category, d.price, d.sort_order]
    );
  }

  // 3) tema ucapan default (Kejutan Kucing, Taman Mekar, Kado Matcha)
  for (const d of DEFAULT_UCAPAN_DESIGNS) {
    await db.execute(
      "INSERT OR IGNORE INTO designs (id, name, type, category, price, is_active, sort_order) VALUES (?, ?, 'ucapan', '', ?, 1, ?)",
      [d.id, d.name, d.price, d.sort_order]
    );
  }

  // 4) nama situs default lama ikut diperbarui kalau masih default
  try {
    await db.execute(
      "UPDATE settings SET value = 'Form Pemesanan Undangan Memoraa' WHERE key = 'site_name' AND value = 'Form Pesanan Undangan Digital'"
    );
  } catch { /* abaikan */ }

  await db.execute(
    "INSERT INTO settings (key, value) VALUES ('design_seed_ver', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [String(SEED_VERSION)]
  );
}

// ============================ DESIGNS ============================

export async function listDesigns(env, { activeOnly = true, type = '' } = {}) {
  const where = [];
  const args = [];
  if (activeOnly) where.push('is_active = 1');
  if (type && ORDER_TYPES.includes(type)) {
    where.push('type = ?');
    args.push(type);
  }
  const sql = `SELECT * FROM designs ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY sort_order, name`;
  const res = await getDb(env).execute(sql, args);
  return rowsAsObjects(res.columns, res.rows).map((d) => ({ ...d, is_active: !!d.is_active }));
}

export async function getDesign(env, id) {
  const res = await getDb(env).execute('SELECT * FROM designs WHERE id = ?', [id]);
  const rows = rowsAsObjects(res.columns, res.rows);
  return rows[0] ? { ...rows[0], is_active: !!rows[0].is_active } : null;
}

export function slugify(name) {
  const slug = String(name).toLowerCase().normalize('NFKD')
    .replace(/[^a-z0-9\s-]/g, '').trim().replace(/[\s-]+/g, '-');
  return slug || `desain-${Date.now().toString(36)}`;
}

export async function createDesign(env, { name, price, description, category, type, is_active }) {
  const db = getDb(env);
  const designType = ORDER_TYPES.includes(type) ? type : 'wedding';
  let id = slugify(name);
  if (designType === 'ucapan' && !id.startsWith('ucapan-')) id = `ucapan-${id}`;
  const exists = await getDesign(env, id);
  if (exists) id = `${id}-${generateOrderCode().slice(-4).toLowerCase()}`;
  const sortRes = await db.execute('SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM designs');
  const next = rowsAsObjects(sortRes.columns, sortRes.rows)[0].next;
  await db.execute(
    'INSERT INTO designs (id, name, type, category, price, description, is_active, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [id, name, designType, category || '', price, description || '', is_active === false ? 0 : 1, Number(next) || 1]
  );
  return getDesign(env, id);
}

export async function updateDesign(env, id, patch) {
  const sets = [];
  const args = [];
  if (patch.name !== undefined) { sets.push('name = ?'); args.push(String(patch.name).slice(0, 120)); }
  if (patch.type !== undefined && ORDER_TYPES.includes(patch.type)) { sets.push('type = ?'); args.push(patch.type); }
  if (patch.category !== undefined) { sets.push('category = ?'); args.push(String(patch.category).slice(0, 40)); }
  if (patch.price !== undefined) { sets.push('price = ?'); args.push(Math.max(0, Number(patch.price) || 0)); }
  if (patch.description !== undefined) { sets.push('description = ?'); args.push(String(patch.description).slice(0, 300)); }
  if (patch.is_active !== undefined) { sets.push('is_active = ?'); args.push(patch.is_active ? 1 : 0); }
  if (patch.sort_order !== undefined) { sets.push('sort_order = ?'); args.push(Number(patch.sort_order) || 0); }
  if (!sets.length) return getDesign(env, id);
  args.push(id);
  await getDb(env).execute(`UPDATE designs SET ${sets.join(', ')} WHERE id = ?`, args);
  return getDesign(env, id);
}

export async function deleteDesign(env, id) {
  await getDb(env).execute('DELETE FROM designs WHERE id = ?', [id]);
}

// ============================ ORDERS ============================

const ORDER_COLUMNS = `
  id, order_code, order_type, design_id, design_name, price,
  occasion, sender_nickname, sender_name, recipient_nickname, recipient_name, ucapan_text,
  groom_nickname, groom_name, bride_nickname, bride_name,
  groom_father, groom_mother, bride_father, bride_mother, groom_parents, bride_parents,
  groom_instagram, bride_instagram,
  akad_date, akad_time, akad_time_end, akad_venue, akad_address, akad_maps,
  resepsi_date, resepsi_time, resepsi_time_end, resepsi_venue, resepsi_address, resepsi_maps,
  ngunduh_date, ngunduh_time, ngunduh_time_end, ngunduh_venue, ngunduh_address, ngunduh_maps,
  instagram, love_story, gift_info, gift_items, gift_platform, gift_number, gift_name, music_pref,
  photos,
  customer_name, customer_phone, notes, admin_notes, status,
  created_at, updated_at
`;

const LIST_COLUMNS = `
  id, order_code, order_type, design_id, design_name, price,
  occasion, sender_nickname, sender_name, recipient_nickname, recipient_name, ucapan_text,
  groom_nickname, bride_nickname, groom_name, bride_name,
  groom_father, groom_mother, bride_father, bride_mother, groom_parents, bride_parents,
  akad_date, resepsi_date, ngunduh_date, customer_name, customer_phone,
  photos, status, admin_notes, created_at, updated_at
`;

export const ORDER_STATUSES = ['baru', 'diproses', 'selesai', 'batal'];

export async function listOrders(env, { q = '', status = '', design = '', type = '', limit = 500 } = {}) {
  const where = [];
  const args = [];
  if (status && ORDER_STATUSES.includes(status)) {
    where.push('status = ?');
    args.push(status);
  }
  if (type && ORDER_TYPES.includes(type)) {
    where.push('order_type = ?');
    args.push(type);
  }
  if (design) {
    where.push('design_id = ?');
    args.push(design);
  }
  if (q) {
    const like = `%${q.replace(/[%_]/g, (c) => `\\${c}`)}%`;
    where.push(
      "(order_code LIKE ? ESCAPE '\\' OR groom_name LIKE ? ESCAPE '\\' OR bride_name LIKE ? ESCAPE '\\' OR customer_name LIKE ? ESCAPE '\\' OR customer_phone LIKE ? ESCAPE '\\' OR sender_name LIKE ? ESCAPE '\\' OR recipient_name LIKE ? ESCAPE '\\')"
    );
    args.push(like, like, like, like, like, like, like);
  }
  const sql = `SELECT ${LIST_COLUMNS} FROM orders
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY created_at DESC, id DESC LIMIT ?`;
  args.push(Math.min(1000, Math.max(1, Number(limit) || 500)));
  const res = await getDb(env).execute(sql, args);
  return rowsAsObjects(res.columns, res.rows);
}

export async function getOrder(env, id) {
  const res = await getDb(env).execute(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = ?`, [Number(id) || 0]);
  const rows = rowsAsObjects(res.columns, res.rows);
  return rows[0] || null;
}

export async function getOrderByCode(env, code) {
  const res = await getDb(env).execute(`SELECT ${ORDER_COLUMNS} FROM orders WHERE order_code = ?`, [code]);
  const rows = rowsAsObjects(res.columns, res.rows);
  return rows[0] || null;
}

export async function createOrder(env, data) {
  const db = getDb(env);
  const orderType = ORDER_TYPES.includes(data.order_type) ? data.order_type : 'wedding';
  const codePrefix = orderType === 'ucapan' ? 'UCP' : 'UND';
  // coba sampai kode unik (tabrakan sangat jarang)
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateOrderCode(codePrefix);
    try {
      await db.execute(
        `INSERT INTO orders (
          order_code, order_type, design_id, design_name, price,
          occasion, sender_nickname, sender_name, recipient_nickname, recipient_name, ucapan_text,
          groom_nickname, groom_name, bride_nickname, bride_name,
          groom_father, groom_mother, bride_father, bride_mother,
          groom_parents, bride_parents,
          groom_instagram, bride_instagram,
          akad_date, akad_time, akad_time_end, akad_venue, akad_address, akad_maps,
          resepsi_date, resepsi_time, resepsi_time_end, resepsi_venue, resepsi_address, resepsi_maps,
          ngunduh_date, ngunduh_time, ngunduh_time_end, ngunduh_venue, ngunduh_address, ngunduh_maps,
          instagram, love_story, gift_items, gift_platform, gift_number, gift_name, gift_info, music_pref,
          photos,
          customer_name, customer_phone, notes, status
        ) VALUES (
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, 'baru'
        )`,
        [
          code, orderType, data.design_id, data.design_name, data.price,
          data.occasion || '', data.sender_nickname || '', data.sender_name || '',
          data.recipient_nickname || '', data.recipient_name || '', data.ucapan_text || '',
          data.groom_nickname, data.groom_name, data.bride_nickname, data.bride_name,
          data.groom_father || '', data.groom_mother || '', data.bride_father || '', data.bride_mother || '',
          data.groom_parents || '', data.bride_parents || '',
          data.groom_instagram || '', data.bride_instagram || '',
          data.akad_date, data.akad_time, data.akad_time_end || '', data.akad_venue, data.akad_address, data.akad_maps,
          data.resepsi_date, data.resepsi_time, data.resepsi_time_end || '', data.resepsi_venue, data.resepsi_address, data.resepsi_maps,
          data.ngunduh_date, data.ngunduh_time, data.ngunduh_time_end || '', data.ngunduh_venue, data.ngunduh_address, data.ngunduh_maps,
          data.instagram || '', data.love_story,
          data.gift_items || '', data.gift_platform || '', data.gift_number || '', data.gift_name || '', data.gift_info || '',
          data.music_pref,
          data.photos || '',
          data.customer_name, data.customer_phone, data.notes,
        ]
      );
      return { order_code: code };
    } catch (err) {
      const msg = String(err && err.message || '');
      if (msg.includes('UNIQUE') && attempt < 4) continue; // kode tabrakan → coba lagi
      throw err;
    }
  }
  throw new Error('Gagal membuat kode pesanan unik');
}

export async function updateOrder(env, id, patch) {
  const sets = [];
  const args = [];
  if (patch.status !== undefined) {
    if (!ORDER_STATUSES.includes(patch.status)) throw new Error('Status tidak valid');
    sets.push('status = ?');
    args.push(patch.status);
  }
  if (patch.admin_notes !== undefined) {
    sets.push('admin_notes = ?');
    args.push(String(patch.admin_notes).slice(0, 2000));
  }
  if (!sets.length) return getOrder(env, id);
  sets.push("updated_at = datetime('now')");
  args.push(Number(id) || 0);
  await getDb(env).execute(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`, args);
  return getOrder(env, id);
}

export async function deleteOrder(env, id) {
  await getDb(env).execute('DELETE FROM orders WHERE id = ?', [Number(id) || 0]);
}

// ============================ STATS ============================

export async function getStats(env) {
  const db = getDb(env);
  const [totals, byStatus, byType, popular, daily, recent] = await Promise.all([
    db.execute(
      // Estimasi pendapatan hanya menghitung pesanan berstatus 'selesai'
      // (baru/diproses belum dibayar penuh, batal hangus)
      "SELECT COUNT(*) AS total_orders, COALESCE(SUM(CASE WHEN status = 'selesai' THEN price ELSE 0 END), 0) AS revenue FROM orders"
    ),
    db.execute('SELECT status, COUNT(*) AS n FROM orders GROUP BY status'),
    db.execute(
      // jumlah & pendapatan per jenis pesanan (wedding vs ucapan) — dashboard tetap satu
      "SELECT order_type, COUNT(*) AS n, SUM(CASE WHEN status = 'selesai' THEN price ELSE 0 END) AS revenue FROM orders GROUP BY order_type"
    ),
    db.execute(
      // peringkat popularitas = semua pesanan aktif (non-batal),
      // tapi revenue per desain juga hanya dari pesanan 'selesai' (konsisten dgn kartu pendapatan)
      "SELECT design_id, design_name, COUNT(*) AS n, SUM(CASE WHEN status = 'selesai' THEN price ELSE 0 END) AS revenue FROM orders WHERE status != 'batal' GROUP BY design_id, design_name ORDER BY n DESC, revenue DESC LIMIT 8"
    ),
    db.execute(
      "SELECT strftime('%Y-%m-%d', created_at, '+7 hours') AS d, COUNT(*) AS n FROM orders WHERE date(created_at, '+7 hours') >= date('now', '+7 hours', '-13 days') GROUP BY d ORDER BY d"
    ),
    db.execute(
      `SELECT id, order_code, order_type, groom_nickname, bride_nickname, recipient_nickname, design_name, status, price, created_at
       FROM orders ORDER BY created_at DESC, id DESC LIMIT 5`
    ),
  ]);
  const statusMap = {};
  for (const r of rowsAsObjects(byStatus.columns, byStatus.rows)) statusMap[r.status] = Number(r.n);
  const typeMap = {};
  for (const r of rowsAsObjects(byType.columns, byType.rows)) {
    typeMap[r.order_type || 'wedding'] = { count: Number(r.n), revenue: Number(r.revenue) || 0 };
  }
  const dailyMap = {};
  for (const r of rowsAsObjects(daily.columns, daily.rows)) dailyMap[r.d] = Number(r.n);
  return {
    total_orders: Number(rowsAsObjects(totals.columns, totals.rows)[0].total_orders),
    revenue: Number(rowsAsObjects(totals.columns, totals.rows)[0].revenue),
    by_status: statusMap,
    by_type: typeMap,
    popular: rowsAsObjects(popular.columns, popular.rows).map((r) => ({
      design_id: r.design_id,
      design_name: r.design_name,
      count: Number(r.n),
      revenue: Number(r.revenue) || 0,
    })),
    daily: dailyMap,
    recent: rowsAsObjects(recent.columns, recent.rows),
  };
}

// ============================ SETTINGS ============================

export const SETTING_KEYS = ['site_name', 'wa_number', 'hero_text'];

export function defaultSettings(env) {
  return {
    site_name: 'Form Pemesanan Undangan Memoraa',
    wa_number: (env.ADMIN_WA_NUMBER || '6281234567890').replace(/\D/g, ''),
    hero_text: 'Isi data dengan lengkap ya. Undangan digitalmu akan kami siapkan maksimal 1x24 jam setelah data diverifikasi.',
  };
}

export async function getSettings(env) {
  const defaults = defaultSettings(env);
  try {
    const res = await getDb(env).execute('SELECT key, value FROM settings');
    for (const row of rowsAsObjects(res.columns, res.rows)) {
      if (SETTING_KEYS.includes(row.key) && row.value) defaults[row.key] = row.value;
    }
  } catch { /* tabel belum siap → pakai default */ }
  return defaults;
}

export async function putSettings(env, patch) {
  const db = getDb(env);
  for (const key of SETTING_KEYS) {
    if (patch[key] === undefined) continue;
    const value = String(patch[key]).slice(0, key === 'hero_text' ? 300 : 160).trim();
    if (key === 'wa_number') {
      const digits = value.replace(/\D/g, '');
      if (digits && !(digits.length >= 9 && digits.length <= 15 && digits.startsWith('62'))) {
        throw new Error('Nomor WhatsApp tidak valid (format: 62812xxxxxxx)');
      }
      await db.execute('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, digits]);
    } else if (value) {
      await db.execute('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
    }
  }
  return getSettings(env);
}
