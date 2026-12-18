/* Verifikasi cepat revisi: kolom hadiah baru + rute /admin & /form/admin. */
const BASE = 'http://127.0.0.1:3000';
let cookie = '';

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
  const json = await res.json().catch(() => null);
  return { status: res.status, json, headers: res.headers };
}

let fail = 0;
const check = (name, cond) => {
  console.log((cond ? '  OK   ' : '  GAGAL') + ' ' + name);
  if (!cond) fail++;
};

// 1. rute halaman admin & form-admin harus balikin HTML aplikasi
for (const p of ['/admin', '/admin/', '/form/admin', '/form/admin/', '/form', '/dashboard']) {
  const res = await fetch(BASE + p);
  const text = await res.text();
  check(`GET ${p} → 200 HTML aplikasi`, res.status === 200 && text.includes('view-dashboard'));
}

// 2. order dengan kolom hadiah baru
const { json: d } = await api('/api/designs');
const payload = {
  design_id: d.designs[0].id,
  groom_nickname: 'Rizky', groom_name: 'Rizky Pratama Wijaya',
  bride_nickname: 'Anisa', bride_name: 'Anisa Putri Ramadhani',
  akad_date: '2027-02-20', akad_time: '08:00',
  akad_venue: 'Masjid Agung', akad_address: 'Jl. Contoh No. 1', akad_maps: 'https://maps.google.com/?q=-6.2,106.8',
  gift_platform: 'BCA', gift_number: '1234567890', gift_name: 'Rizky Pratama',
  customer_name: 'Budi', customer_phone: '081234567890',
};
const post = await api('/api/orders', { method: 'POST', body: payload });
check('POST order (kolom hadiah baru) → 201', post.status === 201);
const code = post.json && post.json.order_code;

await api('/api/admin/login', { method: 'POST', body: { password: 'admin123' } });
const list = await api('/api/orders', { auth: true });
const order = list.json.orders.find((o) => o.order_code === code);
const detail = await api(`/api/orders/${order.id}`, { auth: true });
const o = detail.json.order;
check('detail: gift_platform tersimpan', o.gift_platform === 'BCA');
check('detail: gift_number tersimpan', o.gift_number === '1234567890');
check('detail: gift_name tersimpan', o.gift_name === 'Rizky Pratama');
check('detail: gift_info terisi otomatis (ringkasan)', o.gift_info === 'BCA · 1234567890 · a.n. Rizky Pratama');

// 3. order lama (legacy gift_info saja) tetap jalan
const legacy = await api('/api/orders', {
  method: 'POST',
  body: { ...payload, gift_platform: '', gift_number: '', gift_name: '', gift_info: 'BRI 0987654321 a.n. Anisa' },
});
check('POST order legacy (gift_info saja) → 201', legacy.status === 201);
const list2 = await api('/api/orders', { auth: true });
const o2 = list2.json.orders.find((x) => x.order_code === legacy.json.order_code);
const d2 = await api(`/api/orders/${o2.id}`, { auth: true });
check('legacy: gift_info tersimpan apa adanya', d2.json.order.gift_info === 'BRI 0987654321 a.n. Anisa');
check('legacy: kolom hadiah baru kosong', d2.json.order.gift_platform === '' && d2.json.order.gift_number === '');

// 4. validasi: order tanpa field hadiah sama sekali tetap sukses
const noGift = await api('/api/orders', { method: 'POST', body: { ...payload, gift_platform: '', gift_number: '', gift_name: '', gift_info: '' } });
check('POST order tanpa hadiah → 201', noGift.status === 201);

console.log(fail ? `\n${fail} CHECK GAGAL` : '\nSEMUA CHECK OK');
process.exit(fail ? 1 : 0);
