/**
 * Router API utama. Dipakai oleh:
 *  - Cloudflare Pages Functions  (functions/api/[[route]].js)
 *  - Dev server lokal            (scripts/dev.js)
 * Env yang dibutuhkan:
 *  TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, ADMIN_PASSWORD, ADMIN_SECRET, ADMIN_WA_NUMBER
 *  Upload foto (opsional): GH_UPLOAD_TOKEN, GH_UPLOAD_REPO, GH_UPLOAD_BRANCH
 */

import {
  ensureSchema,
  listDesigns, getDesign, createDesign, updateDesign, deleteDesign, ORDER_STATUSES, ORDER_TYPES,
  listOrders, getOrder, getOrderByCode, createOrder, updateOrder, deleteOrder,
  getStats, getSettings, putSettings,
} from './db.js';
import { validateOrder, validateUcapanOrder } from './validate.js';
import { uploadPhotoToGitHub, allowedPhotoType, slugifyFolder } from './github.js';
import {
  json, apiError, timingSafeEqual,
} from './util.js';
import {
  createSessionToken, verifySession, sessionCookie, clearSessionCookie,
  loginThrottleCheck, loginThrottleRecord, uploadThrottleCheck, uploadThrottleRecord, clientIp,
} from './auth.js';

// ukuran maksimal 1 foto yang diupload ke /api/upload
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10MB

async function readJsonBody(request) {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? body : {};
  } catch {
    return {};
  }
}

async function requireAdmin(request, env) {
  const ok = await verifySession(request, env);
  if (!ok) return apiError('Butuh login admin', 401);
  return null;
}

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, '').replace(/\/+$/, '');
  const seg = path ? path.split('/') : [];
  const method = request.method.toUpperCase();

  // Semua rute butuh DB siap dulu (auto-migrate sekali per isolate)
  try {
    await ensureSchema(env);
  } catch (err) {
    return apiError(`Database belum siap: ${err.message}`, 503);
  }

  // ---------- PUBLIC ----------
  if (seg[0] === 'config' && method === 'GET') {
    const settings = await getSettings(env);
    return json({ ok: true, site_name: settings.site_name, wa_number: settings.wa_number, hero_text: settings.hero_text });
  }

  if (seg[0] === 'designs') {
    if (method === 'GET' && seg.length === 1) {
      const admin = await verifySession(request, env);
      // ?type=ucapan / ?type=wedding — filter jenis desain (dipakai form ucapan & manager)
      const type = String(url.searchParams.get('type') || '').toLowerCase();
      const designs = await listDesigns(env, { activeOnly: !admin, type });
      return json({ ok: true, designs });
    }
    if (method === 'POST' && seg.length === 1) {
      const denied = await requireAdmin(request, env);
      if (denied) return denied;
      const body = await readJsonBody(request);
      const name = String(body.name || '').trim().slice(0, 120);
      if (!name) return apiError('Nama desain wajib diisi', 400);
      const price = Math.max(0, Math.round(Number(body.price) || 0));
      const category = String(body.category || '').trim().toLowerCase().replace(/\s+/g, '-').slice(0, 40);
      const type = ORDER_TYPES.includes(body.type) ? body.type : 'wedding';
      const design = await createDesign(env, {
        name, price,
        description: String(body.description || '').slice(0, 300),
        category,
        type,
        is_active: body.is_active === undefined ? true : !!body.is_active,
      });
      return json({ ok: true, design }, 201);
    }
    if (seg.length === 2) {
      const denied = await requireAdmin(request, env);
      if (denied) return denied;
      const id = seg[1];
      if (method === 'PUT') {
        const body = await readJsonBody(request);
        const patch = {};
        if (body.name !== undefined) patch.name = String(body.name).trim().slice(0, 120);
        if (body.type !== undefined && ORDER_TYPES.includes(body.type)) patch.type = body.type;
        if (body.category !== undefined) patch.category = String(body.category).trim().toLowerCase().replace(/\s+/g, '-').slice(0, 40);
        if (body.price !== undefined) patch.price = Math.max(0, Math.round(Number(body.price) || 0));
        if (body.description !== undefined) patch.description = String(body.description).slice(0, 300);
        if (body.is_active !== undefined) patch.is_active = !!body.is_active;
        if (patch.name !== undefined && !patch.name) return apiError('Nama desain tidak boleh kosong', 400);
        const design = await updateDesign(env, id, patch);
        if (!design) return apiError('Desain tidak ditemukan', 404);
        return json({ ok: true, design });
      }
      if (method === 'DELETE') {
        const existing = await getDesign(env, id);
        if (!existing) return apiError('Desain tidak ditemukan', 404);
        await deleteDesign(env, id);
        return json({ ok: true });
      }
    }
  }

  if (seg[0] === 'orders') {
    // Submit pesanan baru (public) — wedding & ucapan masuk endpoint yang sama,
    // validasi & struktur datanya dibedakan dari tipe desain yang dipilih.
    if (method === 'POST' && seg.length === 1) {
      const body = await readJsonBody(request);
      const design = await getDesign(env, String(body.design_id || '').trim());
      if (!design || !design.is_active) {
        return apiError('Desain / tema tidak ditemukan / tidak aktif', 400, { field: 'design_id' });
      }
      const isUcapan = String(design.type || 'wedding') === 'ucapan';
      const result = isUcapan ? validateUcapanOrder(body, design) : validateOrder(body, design);
      if (!result.ok) {
        return json({ ok: false, error: 'Ada data yang belum benar', errors: result.errors }, 400);
      }
      const created = await createOrder(env, result.data);
      return json({ ok: true, order_code: created.order_code }, 201);
    }

    // Lacak status (public, data terbatas)
    if (method === 'POST' && seg[1] === 'track' && seg.length === 2) {
      const body = await readJsonBody(request);
      const code = String(body.code || '').trim().toUpperCase();
      if (!/^(UND|UCP)-\d{6}-[A-Z0-9]{4}$/.test(code)) {
        return apiError('Format kode pesanan tidak valid (contoh: UND-260119-A7K2 atau UCP-260119-A7K2)', 400);
      }
      const order = await getOrderByCode(env, code);
      if (!order) return apiError('Kode pesanan tidak ditemukan. Cek lagi ya, atau hubungi admin.', 404);
      const isUcapan = String(order.order_type || 'wedding') === 'ucapan';
      return json({
        ok: true,
        order: {
          order_code: order.order_code,
          order_type: order.order_type || 'wedding',
          groom_nickname: order.groom_nickname,
          bride_nickname: order.bride_nickname,
          sender_nickname: order.sender_nickname || '',
          recipient_nickname: order.recipient_nickname || '',
          design_name: order.design_name,
          status: order.status,
          created_at: order.created_at,
          updated_at: order.updated_at,
        },
        _isUcapan: isUcapan,
      });
    }

    // --- di bawah ini khusus admin ---
    const denied = await requireAdmin(request, env);
    if (denied) return denied;

    if (method === 'GET' && seg.length === 1) {
      const q = url.searchParams.get('q') || '';
      const status = url.searchParams.get('status') || '';
      const design = url.searchParams.get('design') || '';
      const type = String(url.searchParams.get('type') || '').toLowerCase();
      const limit = url.searchParams.get('limit') || 500;
      const orders = await listOrders(env, { q, status, design, type, limit });
      return json({ ok: true, orders });
    }

    if (method === 'GET' && seg.length === 2) {
      const order = await getOrder(env, seg[1]);
      if (!order) return apiError('Pesanan tidak ditemukan', 404);
      return json({ ok: true, order });
    }

    if (method === 'PATCH' && seg.length === 2) {
      const body = await readJsonBody(request);
      const patch = {};
      if (body.status !== undefined) {
        const st = String(body.status);
        if (!ORDER_STATUSES.includes(st)) return apiError('Status tidak valid', 400);
        patch.status = st;
      }
      if (body.admin_notes !== undefined) patch.admin_notes = String(body.admin_notes);
      const order = await updateOrder(env, seg[1], patch);
      if (!order) return apiError('Pesanan tidak ditemukan', 404);
      return json({ ok: true, order });
    }

    if (method === 'DELETE' && seg.length === 2) {
      const existing = await getOrder(env, seg[1]);
      if (!existing) return apiError('Pesanan tidak ditemukan', 404);
      await deleteOrder(env, seg[1]);
      return json({ ok: true });
    }
  }

  if (seg[0] === 'upload' && method === 'POST' && seg.length === 1) {
    // Upload foto mempelai (public) → disimpan ke repo GitHub via Contents API.
    // Hitung SETIAP percobaan (bukan cuma yang gagal) biar token nggak bisa disalahgunakan.
    const ip = clientIp(request);
    const gate = uploadThrottleCheck(ip);
    if (gate.blocked) {
      return json(
        { ok: false, error: `Terlalu banyak upload. Coba lagi dalam ${gate.retryAfterSec} detik.` },
        429,
        { 'retry-after': String(gate.retryAfterSec) }
      );
    }
    uploadThrottleRecord(ip);

    let form;
    try {
      form = await request.formData();
    } catch {
      return apiError('Format upload tidak valid', 400);
    }
    const file = form.get('file');
    if (!file || typeof file === 'string') {
      return apiError('Pilih file foto dulu ya', 400, { field: 'photos' });
    }
    const ext = allowedPhotoType(file.type);
    if (!ext) {
      return apiError('Format file harus JPG, PNG, WEBP, atau GIF', 400, { field: 'photos' });
    }
    if (Number(file.size) > MAX_UPLOAD_BYTES) {
      return apiError('Ukuran foto maksimal 10MB', 413, { field: 'photos' });
    }

    // nama folder per mempelai dikirim client (slug dari nama panggilan);
    // kosong → github.js otomatis pakai draft-<tanggal>
    const slug = slugifyFolder(String(form.get('folder') || ''), 48);
    try {
      const uploaded = await uploadPhotoToGitHub(env, { file, slug, ext });
      return json({ ok: true, url: uploaded.url, path: uploaded.path }, 201);
    } catch (err) {
      const status = err && err.kind === 'upstream' ? 502 : 500;
      return apiError(err.message || 'Gagal upload foto', status);
    }
  }

  if (seg[0] === 'stats' && method === 'GET') {
    const denied = await requireAdmin(request, env);
    if (denied) return denied;
    const stats = await getStats(env);
    return json({ ok: true, stats });
  }

  if (seg[0] === 'settings') {
    const denied = await requireAdmin(request, env);
    if (denied) return denied;
    if (method === 'GET') {
      const settings = await getSettings(env);
      return json({ ok: true, settings });
    }
    if (method === 'PUT') {
      const body = await readJsonBody(request);
      try {
        const settings = await putSettings(env, body);
        return json({ ok: true, settings });
      } catch (err) {
        return apiError(err.message, 400);
      }
    }
  }

  if (seg[0] === 'admin') {
    if (seg[1] === 'login' && method === 'POST') {
      const ip = clientIp(request);
      const gate = loginThrottleCheck(ip);
      if (gate.blocked) {
        return json(
          { ok: false, error: `Terlalu banyak percobaan. Coba lagi dalam ${gate.retryAfterSec} detik.` },
          429,
          { 'retry-after': String(gate.retryAfterSec) }
        );
      }
      const body = await readJsonBody(request);
      const password = String(body.password || '');
      const expected = String(env.ADMIN_PASSWORD || '');
      if (!expected) {
        return apiError('ADMIN_PASSWORD belum diset di environment', 500);
      }
      if (!timingSafeEqual(password, expected)) {
        loginThrottleRecord(ip);
        return apiError('Password salah', 401);
      }
      const token = await createSessionToken(env);
      return json({ ok: true }, 200, { 'set-cookie': sessionCookie(request, token) });
    }
    if (seg[1] === 'logout' && method === 'POST') {
      return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie() });
    }
    if (seg[1] === 'me' && method === 'GET') {
      const admin = await verifySession(request, env);
      return json({ ok: true, admin });
    }
  }

  if (seg[0] === 'health' && method === 'GET') {
    return json({ ok: true, service: 'undangan-form', time: new Date().toISOString() });
  }

  return apiError('Endpoint tidak ditemukan', 404);
}

/** Bungkus error tak terduga supaya tetap JSON dan tidak crash. */
export async function handleApiSafe(request, env) {
  try {
    return await handleApi(request, env);
  } catch (err) {
    console.error('[api] error:', err && err.stack || err);
    return apiError('Terjadi kesalahan di server. Coba lagi ya.', 500);
  }
}
