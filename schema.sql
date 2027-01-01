-- ============================================================
-- Skema database: Form Pemesanan Undangan Memoraa
-- Target: Turso (libSQL) — dipakai juga otomatis oleh aplikasi
-- (auto-migrate saat pertama kali API diakses).
--
-- Cara manual (opsional): turso db shell <nama-db> < schema.sql
-- ============================================================

CREATE TABLE IF NOT EXISTS designs (
  id           TEXT PRIMARY KEY,              -- slug, mis. 'basic-parahyangan'
  name         TEXT NOT NULL,                 -- mis. 'Parahyangan'
  type         TEXT NOT NULL DEFAULT 'wedding', -- wedding | ucapan
  category     TEXT NOT NULL DEFAULT '',      -- adat|minimalis|ilustrasi|luxury|photo-series|floral
  price        INTEGER NOT NULL DEFAULT 0,    -- dalam Rupiah
  description  TEXT NOT NULL DEFAULT '',
  is_active    INTEGER NOT NULL DEFAULT 1,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  order_code      TEXT NOT NULL UNIQUE,        -- mis. UND-260119-A7K2 (wedding) / UCP-260119-A7K2 (ucapan)
  order_type      TEXT NOT NULL DEFAULT 'wedding', -- wedding | ucapan
  -- snapshot desain saat pemesanan (tahan histori walau desain dihapus)
  design_id       TEXT NOT NULL DEFAULT '',
  design_name     TEXT NOT NULL DEFAULT '',
  price           INTEGER NOT NULL DEFAULT 0,
  -- data mempelai
  groom_nickname  TEXT NOT NULL DEFAULT '',
  groom_name      TEXT NOT NULL DEFAULT '',
  bride_nickname  TEXT NOT NULL DEFAULT '',
  bride_name      TEXT NOT NULL DEFAULT '',
  groom_parents   TEXT NOT NULL DEFAULT '',    -- (lama) gabungan — dipakai CSV & tampilan lama
  bride_parents   TEXT NOT NULL DEFAULT '',    -- (lama) gabungan — dipakai CSV & tampilan lama
  -- nama orang tua dipisah per orang (revisi Memoraa)
  groom_father    TEXT NOT NULL DEFAULT '',
  groom_mother    TEXT NOT NULL DEFAULT '',
  bride_father    TEXT NOT NULL DEFAULT '',
  bride_mother    TEXT NOT NULL DEFAULT '',
  -- instagram per mempelai (revisi Memoraa; kolom `instagram` di bawah = data lama)
  groom_instagram TEXT NOT NULL DEFAULT '',
  bride_instagram TEXT NOT NULL DEFAULT '',
  -- acara 1: akad nikah
  akad_date       TEXT NOT NULL DEFAULT '',
  akad_time       TEXT NOT NULL DEFAULT '',
  akad_time_end   TEXT NOT NULL DEFAULT '',    -- waktu selesai: 'HH:MM' atau 'selesai'
  akad_venue      TEXT NOT NULL DEFAULT '',    -- nama tempat acara
  akad_address    TEXT NOT NULL DEFAULT '',    -- alamat lengkap acara
  akad_maps       TEXT NOT NULL DEFAULT '',    -- link Google Maps (share/koordinat)
  -- acara 2: resepsi
  resepsi_date    TEXT NOT NULL DEFAULT '',
  resepsi_time    TEXT NOT NULL DEFAULT '',
  resepsi_time_end TEXT NOT NULL DEFAULT '',   -- waktu selesai: 'HH:MM' atau 'selesai'
  resepsi_venue   TEXT NOT NULL DEFAULT '',
  resepsi_address TEXT NOT NULL DEFAULT '',
  resepsi_maps    TEXT NOT NULL DEFAULT '',
  -- acara 3: ngunduh mantu
  ngunduh_date    TEXT NOT NULL DEFAULT '',
  ngunduh_time    TEXT NOT NULL DEFAULT '',
  ngunduh_time_end TEXT NOT NULL DEFAULT '',   -- waktu selesai: 'HH:MM' atau 'selesai'
  ngunduh_venue   TEXT NOT NULL DEFAULT '',
  ngunduh_address TEXT NOT NULL DEFAULT '',
  ngunduh_maps    TEXT NOT NULL DEFAULT '',
  -- ekstra
  instagram       TEXT NOT NULL DEFAULT '',    -- (lama) IG pasangan sekali — sekarang per mempelai
  love_story      TEXT NOT NULL DEFAULT '',
  -- pesanan ucapan (order_type='ucapan')
  occasion        TEXT NOT NULL DEFAULT '',    -- ulang-tahun|anniversary|wisuda|kelahiran|lainnya
  sender_nickname TEXT NOT NULL DEFAULT '',    -- nama panggilan pengirim
  sender_name     TEXT NOT NULL DEFAULT '',    -- nama lengkap pengirim
  recipient_nickname TEXT NOT NULL DEFAULT '', -- nama panggilan penerima
  recipient_name  TEXT NOT NULL DEFAULT '',    -- nama lengkap penerima
  ucapan_text     TEXT NOT NULL DEFAULT '',    -- isi ucapan
  gift_info       TEXT NOT NULL DEFAULT '',    -- ringkasan hadiah (kompatibel data lama & CSV)
  gift_items      TEXT NOT NULL DEFAULT '',    -- daftar hadiah JSON [{platform,number,name}] (bisa >1)
  gift_platform   TEXT NOT NULL DEFAULT '',    -- hadiah ke-1: platform (BRI, BCA, dll)
  gift_number     TEXT NOT NULL DEFAULT '',    -- hadiah ke-1: nomor rekening
  gift_name       TEXT NOT NULL DEFAULT '',    -- hadiah ke-1: nama (a.n.)
  music_pref      TEXT NOT NULL DEFAULT '',
  -- foto mempelai (revisi Memoraa): JSON array URL dari repo upload GitHub
  photos          TEXT NOT NULL DEFAULT '',
  -- data pemesan
  customer_name   TEXT NOT NULL DEFAULT '',
  customer_phone  TEXT NOT NULL DEFAULT '',    -- format 62xxxxxxxxxx
  notes           TEXT NOT NULL DEFAULT '',
  -- admin
  admin_notes     TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'baru', -- baru|diproses|selesai|batal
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
