# Form Pemesanan Undangan Memoraa

Aplikasi web untuk bisnis undangan digital Memoraa:

- **Form pemesanan** — client pilih desain dari katalog Memoraa (dikelompokkan per kategori: Adat, Minimalis, Ilustrasi, Luxury, Photo Series, Floral — nama + harga), isi data mempelai, **3 acara** (akad / resepsi / ngunduh mantu — masing-masing dengan nama tempat, alamat lengkap, dan link Google Maps), lalu langsung dapat **kode pesanan** (mis. `UND-260119-A7K2`).
- **Tombol lokasi** — tiap acara punya tombol **"Pakai Lokasi Sekarang"** yang ambil titik GPS perangkat dan mengisinya jadi link Google Maps. Client juga bisa tempel link share Google Maps manual.
- **Dashboard admin** — lihat semua pesanan, klik untuk detail lengkap (3 acara ditampilkan per blok), ubah status (`baru → diproses → selesai` / batal), catatan internal, chat WA client, export CSV.
- **Analytics** — kartu ringkasan (total pesanan, pendapatan estimasi), **desain undangan terpopuler**, grafik pesanan 14 hari terakhir.
- **Kelola desain** — tambah/edit/hapus katalog undangan + tombol **"Salin Link"** yang menghasilkan link `?design=slug` buat dipasang di web template.
- **Cek status** — client bisa lacak pesanan pakai kode pesanan tanpa login.
- **Mode admin** — client biasa hanya melihat form. Setelah login admin, muncul tombol switching **Formulir ⇄ Dashboard** di kanan atas.

Dibangun tanpa framework dan **tanpa dependency npm** — supaya langsung bisa dideploy ke **Cloudflare Pages** dengan database **Turso** (libSQL) via dashboard.

---

## Struktur Folder

```
undangan-form/
├── public/                  # Frontend (di-serve sebagai static asset)
│   ├── index.html           # Form (client) + Dashboard (admin) dalam satu SPA ringan
│   ├── _redirects           # /admin & /dashboard → index.html (Cloudflare Pages)
│   ├── css/style.css
│   └── js/{app,form,dashboard,util}.js
├── functions/               # Cloudflare Pages Functions (API backend)
│   ├── api/[[route]].js     # Entry: semua request /api/*
│   └── lib/                 # Router, autentikasi, query DB, klien Turso
├── scripts/
│   ├── dev.js               # Dev server lokal (port 3000)
│   ├── mock-turso.js        # Mock Turso (Hrana over HTTP) untuk dev — data di file SQLite lokal
│   └── api-test.mjs         # Test API end-to-end (40 check)
├── schema.sql               # Referensi skema (aplikasi juga auto-migrate sendiri)
├── wrangler.toml            # Konfigurasi Cloudflare Pages (output: public)
└── package.json
```

---

## Jalankan di Komputer Lokal

```bash
npm run dev          # → http://localhost:3000
```

- Login admin default: **admin123** (ubah via env `ADMIN_PASSWORD`, lihat bawah).
- Data tersimpan di `.dev/local.db` (SQLite lokal). Hapus folder `.dev` untuk mulai dari kosong.
- Opsional: `ADMIN_PASSWORD=passwordlu node scripts/dev.js`.

Untuk pengalaman paling mirip produksi, env berikut juga bisa diset:
`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `ADMIN_SECRET`, `ADMIN_WA_NUMBER`.

---

## Deploy ke Cloudflare Pages + Turso

### 1. Buat database di Turso (gratis)

Install [Turso CLI](https://docs.turso.tech/cli/introduction), lalu:

```bash
turso auth signup                       # atau: turso auth login
turso db create undangan-form
turso db show undangan-form --url       # → copy, ini TURSO_DATABASE_URL (libsql://…)
turso db tokens create undangan-form    # → copy, ini TURSO_AUTH_TOKEN
```

> Skema tabel **tidak perlu dibuat manual** — aplikasi otomatis membuat tabel, menjalankan migrasi, dan mengisi katalog 26 desain Memoraa saat pertama kali diakses. Kalau mau manual: `turso db shell undangan-form < schema.sql`.

### 2. Push project ini ke GitHub

Buat repo baru, upload seluruh isi folder ini (jangan lupa folder `functions/` — itu backend-nya). Tidak ada `node_modules` karena tanpa dependency.

### 3. Buat project di Cloudflare Pages

1. **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git** → pilih repo.
2. Isi build settings:
   - **Build command:** *(kosongkan)*
   - **Build output directory:** `public`
3. Klik **Save and Deploy** (deploy pertama boleh diabaikan dulu sampai env var diset).

### 4. Set environment variables

Di halaman project → **Settings → Environment variables** (set di **Production** dan sebaiknya juga Preview):

| Nama | Isi | Keterangan |
| --- | --- | --- |
| `TURSO_DATABASE_URL` | `libsql://undangan-form-<org>.turso.io` | dari `turso db show --url` |
| `TURSO_AUTH_TOKEN` | token dari `turso db tokens create` | **gunakan "Encrypt" / secret** |
| `ADMIN_PASSWORD` | password login dashboard yang KUAT | bukan `admin123` |
| `ADMIN_SECRET` | string acak panjang (mis. 64 char) | kunci tanda tangan sesi login |
| `ADMIN_WA_NUMBER` | `62812xxxxxxx` | nomor WA untuk tombol konfirmasi client |

Setelah menambah env var → **Deployments → … → Retry deployment** supaya variable ikut di-deploy.

### 5. Verifikasi

- Buka `https://<project>.pages.dev/api/health` → `{"ok":true,...}`
- Buka `https://<project>.pages.dev/` → isi form → dapat kode pesanan
- Buka dashboard admin via **`https://<project>.pages.dev/admin`** (atau link **"Masuk Admin"** di footer)
- Cek data masuk di **Turso**: `turso db shell undangan-form "SELECT order_code, status FROM orders"`

### Cara Masuk Dashboard Admin

Client yang buka situs hanya melihat **form pemesanan** — tidak ada menu dashboard. Untuk membuka dashboard:

1. **Via URL (paling gampang diingat):** buka `https://<domain-kamu>/admin` → muncul form login admin → masukkan `ADMIN_PASSWORD`.
2. **Via footer:** scroll ke bawah form → klik link kecil **"Masuk Admin"**.
3. **Via hash:** `https://<domain-kamu>/#/admin` atau `/#/dashboard`.

Setelah login, tombol **Formulir ⇄ Dashboard** muncul di kanan atas — lu bisa pindah-pindah view kapan saja. Login berlaku 7 hari (cookie).

### 6. Hubungkan dengan web template undangan

- Opsional: custom domain via Pages → **Custom domains**.
- Di web template, arahkan tombol "Pesan Sekarang" ke:

```
https://<domain-form-kamu>/?design=basic-parahyangan
```

(`?design=slug` otomatis memilihkan desain di form. Slug mengikuti katalog Memoraa — mis. `basic-parahyangan`, `basic-soft-bloom`, `eksklusif-serene`. Slug tiap desain bisa disalin di **Kelola Desain → Salin Link**.)

Redirect langsung otomatis juga bisa, misal di tiap halaman template:

```html
<script>
  // ganti slug sesuai template
  location.replace('https://<domain-form-kamu>/?design=nama-template');
</script>
```

---

## Cara Pakai Sehari-hari (Dashboard)

1. **Pesanan masuk** → muncul di tabel (paling atas = terbaru) + toast/kartu "Pesanan Baru" naik.
2. Klik baris pesanan → **detail lengkap** semua jawaban form.
3. Tandai status: **Baru → Diproses → Selesai** (atau Batal). Client bisa lihat statusnya lewat **Cek Status**.
4. **Chat WA Client** → buka WhatsApp dengan nomor client.
5. **Catatan Internal** → simpan progress (link preview, dsb.) — tidak terlihat client.
6. **Export CSV** → unduh semua pesanan terfilter (bisa dibuka di Excel/Sheets).
7. **Kelola Desain** → update harga/tambah desain baru tanpa deploy ulang.
8. **Pengaturan** → ubah nama brand, nomor WA, dan teks pembuka form.

---

## Keamanan & Catatan

- API admin dilindungi sesi cookie HttpOnly bertanda tangan HMAC (`ADMIN_SECRET`), expired 7 hari.
- percobaan login gagal dibatasi 5x per 10 menit per IP (per-isolate; tambahan, bukan pengganti WAF).
- Semua query SQL memakai parameter binding (tanpa risiko SQL injection).
- Data demo hanya ada di mode dev lokal — produksi mulai bersih dengan katalog desain Memoraa.
- Tombol **"Pakai Lokasi Sekarang"** butuh HTTPS (sudah otomatis di Pages) + izin lokasi dari browser client; kalau ditolak, client bisa tempel link share Google Maps manual.
- Kalau DB lama masih memakai kolom `venue/venue_address/maps_link/customer_email`, migrasi otomatis pindahkan datanya ke blok akad dan buang kolom lama saat API pertama kali diakses.

## Troubleshooting

- **`Database belum siap`** → cek `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` di env Pages, lalu retry deployment.
- **Login tidak jalan** → pastikan `ADMIN_PASSWORD` sudah diset di environment **dan** deployment sudah di-retry setelahnya.
- **401 di dashboard setelah ganti password/secret** → klik **Keluar** lalu login lagi.
- **Grafik/format tanggal** → server menyimpan UTC, tampilan dikonversi ke WIB (Asia/Jakarta).
