/**
 * Upload file ke repo GitHub sebagai penyimpanan (GitHub Contents API).
 * Dipakai endpoint POST /api/upload untuk menyimpan foto mempelai dari form publik.
 *
 * Cara kerja: file dari form (multipart) → base64 → PUT /repos/{owner}/{repo}/contents/{path}
 * Path yang dipakai: uploads/<slug-mempelai>/<tanggal-jam>-<acak>.<ext>
 * Folder slug otomatis "terbentuk" di repo saat commit pertama (GitHub tidak butuh mkdir).
 *
 * Env yang dibutuhkan:
 *  - GH_UPLOAD_TOKEN  : GitHub fine-grained PAT, izin "Contents: Read and write"
 *                       khusus repo upload (JANGAN pakai token full-repo/scoped luas)
 *  - GH_UPLOAD_REPO   : "owner/repo", mis. Redpannnn/memoraa-upload (repo terpisah dari kode)
 *  - GH_UPLOAD_BRANCH : (opsional) branch target, default "main"
 *  - GH_API_BASE      : (opsional, hanya untuk testing) base URL API, default https://api.github.com
 *
 * Catatan: raw.githubusercontent.com dipakai sebagai URL gambar hasil upload;
 * kalau mau CDN dengan cache, tinggal ganti host jadi cdn.jsdelivr.net/gh/{repo}@{branch}/{path}.
 */

// Tipe file yang diizinkan → ekstensi
const ALLOWED_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export function allowedPhotoType(mime) {
  return ALLOWED_TYPES[String(mime || '').toLowerCase()] || '';
}

/** Slug aman untuk nama folder: huruf kecil, angka, dan tanda strip. Kosong → ''. */
export function slugifyFolder(raw, maxLen = 48) {
  const s = String(raw || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s.slice(0, maxLen);
}

/** Base64 tanpa Buffer (jalan di Workers & Node), dibagi chunk biar nggak overflow stack. */
function bytesToBase64(bytes) {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

/** Tanggal WIB: YYYYMMDD-HHMMSS (konsisten dengan generateOrderCode yang juga WIB). */
function wibStamp() {
  const now = new Date(Date.now() + 7 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return (
    `${String(now.getUTCFullYear())}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}` +
    `-${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`
  );
}

function configError(message) {
  const err = new Error(message);
  err.kind = 'config';
  return err;
}

/**
 * Upload satu file ke repo GitHub.
 * @param {object} env  Env Cloudflare Pages / dev server
 * @param {object} opts { file: File, slug: string folder, ext: string ekstensi }
 * @returns {Promise<{path: string, url: string}>}
 */
export async function uploadPhotoToGitHub(env, { file, slug, ext }) {
  const token = String(env.GH_UPLOAD_TOKEN || '').trim();
  const repo = String(env.GH_UPLOAD_REPO || '').trim().replace(/^\/+|\/+$/g, '');
  const branch = String(env.GH_UPLOAD_BRANCH || 'main').trim() || 'main';
  if (!token || !repo || !/^[^/]+\/[^/]+$/.test(repo)) {
    throw configError(
      'Upload foto belum dikonfigurasi. Set GH_UPLOAD_TOKEN & GH_UPLOAD_REPO di environment (lihat README bagian "Upload foto ke GitHub").'
    );
  }

  const folder = slugifyFolder(slug) || `draft-${wibStamp().slice(0, 8)}`;
  const filename = `${wibStamp()}-${randomCode(4)}.${ext}`;
  const path = `uploads/${folder}/${filename}`;
  const apiBase = String(env.GH_API_BASE || 'https://api.github.com').replace(/\/+$/, '');

  const bytes = new Uint8Array(await file.arrayBuffer());
  const content = bytesToBase64(bytes);

  let res;
  try {
    res = await fetch(`${apiBase}/repos/${repo}/contents/${path}`, {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
        'user-agent': 'memoraa-form-upload',
      },
      body: JSON.stringify({
        message: `upload foto: ${folder}/${filename}`,
        content,
        branch,
      }),
    });
  } catch (err) {
    const e = new Error('Gagal menghubungi GitHub. Coba lagi sebentar ya.');
    e.kind = 'upstream';
    throw e;
  }

  if (res.status === 401 || res.status === 403) {
    throw configError('Token GitHub ditolak (401/403). Cek GH_UPLOAD_TOKEN & izin Contents di repo upload.');
  }
  if (res.status === 404) {
    throw configError(`Repo upload "${repo}" tidak ditemukan (404). Cek GH_UPLOAD_REPO & branch "${branch}".`);
  }
  if (!res.ok) {
    let detail = '';
    try {
      const j = await res.json();
      detail = j && j.message ? ` (${j.message})` : '';
    } catch { /* abaikan body non-JSON */ }
    const e = new Error(`GitHub menolak upload (HTTP ${res.status})${detail}`);
    e.kind = 'upstream';
    throw e;
  }

  // URL gambar final: raw.githubusercontent.com/{repo}/{branch}/{path}
  const url = `https://raw.githubusercontent.com/${repo}/${branch}/${path}`;
  return { path, url };
}

function randomCode(length) {
  const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}
