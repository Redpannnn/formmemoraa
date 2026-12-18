/**
 * End-to-end API test untuk undangan-form (jalankan saat dev server hidup).
 * Usage: node scripts/api-test.mjs
 */
const BASE = process.env.BASE || 'http://127.0.0.1:3000';
let cookie = '';
let pass = 0;
let fail = 0;

function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  OK   ${name}`); }
  else { fail++; console.log(`  GAGAL ${name} ${extra}`); }
}

async function api(path, { method = 'GET', body, auth = false } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (auth && cookie) headers.cookie = cookie;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const c of setCookie) {
    if (c.startsWith('admin_token=')) cookie = c.split(';')[0];
  }
  let json = null;
  try { json = await res.json(); } catch { /* ignore */ }
  return { status: res.status, json };
}

console.log('--- Health & config (public) ---');
{
  const { status, json } = await api('/api/health');
  check('GET /api/health → 200', status === 200 && json.ok === true);
  const cfg = await api('/api/config');
  check('GET /api/config → 200 + site_name', cfg.status === 200 && !!cfg.json.site_name && /^62\d+$/.test(cfg.json.wa_number));
}

console.log('--- Designs (public) ---');
let designs;
{
  const { status, json } = await api('/api/designs');
  designs = json.designs;
  check('GET /api/designs → 200, >= 26 desain Memoraa', status === 200 && designs.length >= 26, `dapat ${designs?.length}`);
  const cats = new Set(designs.map((d) => d.category).filter(Boolean));
  check('desain punya kategori (adat/minimalis/…)', ['adat', 'minimalis', 'ilustrasi', 'luxury', 'photo-series', 'floral'].some((c) => cats.has(c)), [...cats].join(','));
  const parahyangan = designs.find((d) => d.name === 'Parahyangan');
  check('katalog: Parahyangan Rp 50.000', parahyangan && parahyangan.price === 50000);
}

console.log('--- Admin auth ---');
{
  const bad = await api('/api/admin/login', { method: 'POST', body: { password: 'salah' } });
  check('login password salah → 401', bad.status === 401);
  const me0 = await api('/api/admin/me');
  check('me sebelum login → admin:false', me0.json.admin === false);
  const ok = await api('/api/admin/login', { method: 'POST', body: { password: 'admin123' } });
  check('login benar → 200 + cookie', ok.status === 200 && !!cookie);
  const me1 = await api('/api/admin/me', { auth: true });
  check('me setelah login → admin:true', me1.json.admin === true);
  const noAuth = await api('/api/orders');
  check('orders tanpa cookie → 401', noAuth.status === 401);
}

console.log('--- Submit order (public) ---');
const orderPayload = {
  groom_nickname: 'Dandi', groom_name: 'Dandi Prasetyo Mulya',
  bride_nickname: 'Intan', bride_name: 'Intan Permata Sari',
  groom_parents: 'Bpk. Mulya & Ibu Endang', bride_parents: 'Bpk. Permata & Ibu Sinta',
  design_id: designs[0].id,
  akad_date: '2027-07-10', akad_time: '08:00',
  akad_venue: 'Masjid Agung Al-Azhar', akad_address: 'Jl. Sisingamangaraja No. 1, Jakarta Selatan',
  akad_maps: 'https://maps.app.goo.gl/akad123',
  resepsi_date: '2027-07-10', resepsi_time: '11:00',
  resepsi_venue: 'Hotel Grand Sahid, Jakarta', resepsi_address: 'Jl. Jend. Sudirman, Jakarta',
  resepsi_maps: 'https://maps.google.com/?q=-6.2,106.8',
  ngunduh_date: '2027-07-17', ngunduh_time: '10:00',
  ngunduh_venue: 'Kediaman mempelai wanita', ngunduh_address: 'Jl. Cempaka No. 5, Bogor',
  ngunduh_maps: 'https://maps.google.com/?q=-6.6,106.8',
  instagram: 'dandiintan',
  love_story: 'Kami ketemu di kantor, akhirnya jadian setelah 2 tahun dekat.',
  gift_info: 'BCA 1234567890 a.n. Dandi Prasetyo Mulya',
  music_pref: 'Pop akustik',
  customer_name: 'Dandi Prasetyo Mulya', customer_phone: '0812-3456-7890',
  notes: 'Tolong warna dominan sage green ya.',
};
let newCode;
{
  const bad = await api('/api/orders', { method: 'POST', body: { ...orderPayload, groom_nickname: '' } });
  check('submit tanpa nama panggilan → 400 + errors', bad.status === 400 && bad.json.errors?.groom_nickname);
  const noDate = await api('/api/orders', { method: 'POST', body: { ...orderPayload, akad_date: '', resepsi_date: '', ngunduh_date: '' } });
  check('submit tanpa tanggal acara apa pun → 400', noDate.status === 400 && !!noDate.json.errors?.akad_date);
  const badMaps = await api('/api/orders', { method: 'POST', body: { ...orderPayload, resepsi_maps: 'bukan link!!!' } });
  check('submit maps link invalid → 400', badMaps.status === 400 && !!badMaps.json.errors?.resepsi_maps);
  const ok = await api('/api/orders', { method: 'POST', body: orderPayload });
  check('submit valid → 201 + kode UND-…', ok.status === 201 && /^UND-\d{6}-[A-Z0-9]{4}$/.test(ok.json.order_code || ''), JSON.stringify(ok.json));
  newCode = ok.json.order_code;
  const phone = await api('/api/orders', { method: 'POST', body: { ...orderPayload, customer_phone: '62812345678901' } });
  check('submit kedua (varian nomor) → 201', phone.status === 201);
}

console.log('--- Track (public) ---');
{
  const ok = await api('/api/orders/track', { method: 'POST', body: { code: newCode } });
  check('track dengan kode → status baru', ok.status === 200 && ok.json.order.status === 'baru');
  const bad = await api('/api/orders/track', { method: 'POST', body: { code: 'UND-000000-XXXX' } });
  check('track kode tidak ada → 404', bad.status === 404);
  const badFmt = await api('/api/orders/track', { method: 'POST', body: { code: 'abc' } });
  check('track format salah → 400', badFmt.status === 400);
}

console.log('--- Admin: orders CRUD & filters ---');
{
  const list = await api('/api/orders', { auth: true });
  check('list orders → >= 13 (demo + baru)', list.json.orders.length >= 13, `dapat ${list.json.orders.length}`);
  const filtered = await api('/api/orders?status=baru', { auth: true });
  check('filter status=baru → semua baru', filtered.json.orders.every((o) => o.status === 'baru'));
  const q = await api('/api/orders?q=Intan', { auth: true });
  check('search "Intan" → ketemu', q.json.orders.some((o) => o.bride_nickname === 'Intan'));
  const d1 = await api(`/api/orders?design=${designs[0].id}`, { auth: true });
  check('filter design → semua match', d1.json.orders.every((o) => o.design_id === designs[0].id));

  const first = list.json.orders[0];
  const detail = await api(`/api/orders/${first.id}`, { auth: true });
  check('detail order → order_code cocok', detail.json.order.order_code === first.order_code);
  check('detail order → kolom acara per-event ada', 'akad_venue' in detail.json.order && 'ngunduh_maps' in detail.json.order);
  const patched = await api(`/api/orders/${first.id}`, { method: 'PATCH', auth: true, body: { status: 'diproses', admin_notes: 'sudah dikirim preview' } });
  if (!patched.json || !patched.json.order) console.log('  DEBUG patch resp:', patched.status, JSON.stringify(patched.json));
  check('patch status → diproses', patched.json.order?.status === 'diproses' && patched.json.order?.admin_notes === 'sudah dikirim preview');
  const badStatus = await api(`/api/orders/${first.id}`, { method: 'PATCH', auth: true, body: { status: 'apa-aja' } });
  check('patch status invalid → 400', badStatus.status === 400 && !!badStatus.json.error);
  // balikin biar data demo rapi
  await api(`/api/orders/${first.id}`, { method: 'PATCH', auth: true, body: { status: first.status, admin_notes: first.admin_notes || '' } });
}

console.log('--- Admin: designs CRUD ---');
{
  const created = await api('/api/designs', { method: 'POST', auth: true, body: { name: 'Test Desain QA', price: 123000, category: 'floral', is_active: true } });
  check('create design → 201 + kategori', created.status === 201 && created.json.design?.category === 'floral');
  const id = created.json.design.id;
  const updated = await api(`/api/designs/${id}`, { method: 'PUT', auth: true, body: { price: 150000, category: 'adat', is_active: false } });
  check('update design → price, kategori & inactive', updated.json.design?.price === 150000 && updated.json.design?.category === 'adat' && updated.json.design?.is_active === false);
  const pub = await api('/api/designs');
  check('desain inactive tidak muncul di publik', !pub.json.designs.some((d) => d.id === id));
  const del = await api(`/api/designs/${id}`, { method: 'DELETE', auth: true });
  check('delete design → ok', del.json.ok === true);
}

console.log('--- Admin: stats & settings ---');
{
  const stats = await api('/api/stats', { auth: true });
  check('stats → total & revenue & popular', stats.json.stats.total_orders >= 13 && stats.json.stats.revenue > 0 && stats.json.stats.popular.length > 0);
  const daily = Object.keys(stats.json.stats.daily);
  check('stats daily → ada rentang hari', daily.length >= 5, `hari: ${daily.length}`);
  const st0 = await api('/api/settings', { auth: true });
  check('GET settings → ada site_name', !!st0.json.settings.site_name);
  const st1 = await api('/api/settings', { method: 'PUT', auth: true, body: { site_name: 'Undangan Bungaku', wa_number: '628999888777' } });
  check('PUT settings → tersimpan', st1.json.settings.site_name === 'Undangan Bungaku' && st1.json.settings.wa_number === '628999888777');
  const pub = await api('/api/config');
  check('config publik ikut berubah', pub.json.site_name === 'Undangan Bungaku' && pub.json.wa_number === '628999888777');
  const badWa = await api('/api/settings', { method: 'PUT', auth: true, body: { wa_number: '123' } });
  check('PUT wa_number invalid → 400', badWa.status === 400);
  // pulihkan default supaya preview rapi
  await api('/api/settings', { method: 'PUT', auth: true, body: { site_name: 'Form Pemesanan Undangan Memoraa', wa_number: '6281234567890' } });
}

console.log('--- Admin: delete order ---');
{
  const list = await api('/api/orders?q=Dandi', { auth: true });
  const target = list.json.orders.find((o) => o.customer_name.includes('Dandi'));
  const del = await api(`/api/orders/${target.id}`, { method: 'DELETE', auth: true });
  check('delete order → ok', del.json.ok === true);
  const gone = await api(`/api/orders/${target.id}`, { auth: true });
  check('order hilang → 404', gone.status === 404);
}

console.log('--- Logout ---');
{
  const out = await api('/api/admin/logout', { method: 'POST', auth: true });
  check('logout → ok', out.json.ok === true);
  const me = await api('/api/admin/me');
  check('me setelah logout → admin:false', me.json.admin === false);
}

console.log(`\nHASIL: ${pass} OK, ${fail} GAGAL`);
process.exit(fail ? 1 : 0);
