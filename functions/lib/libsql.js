/**
 * Klien Turso / libSQL "Hrana over HTTP v2" — tanpa dependency.
 *
 * Kenapa buatan sendiri? Supaya Cloudflare Pages Functions tidak perlu
 * meng-bundle paket npm apa pun (deploy dari dashboard jadi bebas build).
 * Format wire mengikuti protokol resmi @libsql/hrana-client:
 *   POST {base}/v2/pipeline
 *   {"requests": [{"type":"execute","stmt":{"sql":..., "args":[...]}} , {"type":"close"}]}
 * Nilai arg: {"type":"null"} | {"type":"integer","value":"123"} |
 *            {"type":"float","value":1.5} | {"type":"text","value":"..."}
 * Respons: {"results":[{"type":"ok","response":{"type":"execute","result":{
 *             "cols":[{name,decltype}], "rows":[[value,...]], "affected_row_count":n,
 *             "last_insert_rowid":"12" }}}]}
 */

const REQ_TIMEOUT_MS = 15000;

function encodeValue(v) {
  if (v === null || v === undefined) return { type: 'null' };
  if (typeof v === 'bigint') return { type: 'integer', value: String(v) };
  if (typeof v === 'number') {
    return Number.isSafeInteger(v)
      ? { type: 'integer', value: String(v) }
      : { type: 'float', value: v };
  }
  if (typeof v === 'string') return { type: 'text', value: v };
  throw new Error(`Tipe argumen SQL tidak didukung: ${typeof v}`);
}

function decodeValue(v) {
  if (!v || typeof v !== 'object') return null;
  switch (v.type) {
    case 'null': return null;
    case 'integer': {
      const n = Number(v.value);
      return Number.isSafeInteger(n) ? n : v.value;
    }
    case 'float': return Number(v.value);
    case 'text': return typeof v.value === 'string' ? v.value : '';
    default: return null;
  }
}

/**
 * Ubah URL database libSQL jadi URL HTTP(S) yang bisa di-fetch.
 *
 * fetch() di Cloudflare Workers hanya menerima http/https — scheme khusus
 * seperti libsql:// atau wss:// akan ditolak dengan error
 * "Fetch API cannot load: libsql://…". Turso menyajikan API Hrana over HTTP
 * yang sama di host yang sama lewat HTTPS, jadi cukup ganti scheme-nya.
 */
export function normalizeHttpUrl(rawUrl) {
  let u = String(rawUrl).trim();
  // buang tanda kutip kalau nilai env tidak sengaja di-paste dengan kutip
  if ((u.startsWith('"') && u.endsWith('"')) || (u.startsWith("'") && u.endsWith("'"))) {
    u = u.slice(1, -1).trim();
  }
  u = u.replace(/\/+$/, '');
  if (u.startsWith('libsql://')) u = 'https://' + u.slice('libsql://'.length);
  else if (u.startsWith('wss://')) u = 'https://' + u.slice('wss://'.length);
  else if (u.startsWith('ws://')) u = 'http://' + u.slice('ws://'.length);
  if (!/^https?:\/\//.test(u)) {
    throw new Error('TURSO_DATABASE_URL tidak valid — harus dimulai dengan libsql:// atau https://');
  }
  return u;
}

export function createClient({ url, authToken }) {
  if (!url) throw new Error('TURSO_DATABASE_URL belum diset');
  const base = normalizeHttpUrl(url);
  const authHeader = authToken ? { authorization: `Bearer ${authToken}` } : {};

  async function pipeline(requests) {
    const res = await fetch(`${base}/v2/pipeline`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeader },
      body: JSON.stringify({ requests }),
      signal: AbortSignal.timeout(REQ_TIMEOUT_MS),
    });
    if (!res.ok) {
      let message = `Turso merespons HTTP ${res.status}`;
      try {
        const body = await res.json();
        if (body && body.message) message = body.message;
      } catch { /* abaikan */ }
      throw new Error(message);
    }
    const body = await res.json();
    const results = Array.isArray(body && body.results) ? body.results : null;
    if (!results || results.length !== requests.length) {
      throw new Error('Respons pipeline Turso tidak valid');
    }
    return results.map((r) => {
      if (r.type === 'error') {
        throw new Error((r.error && r.error.message) || 'Kesalahan SQL pada Turso');
      }
      if (r.type !== 'ok') throw new Error('Tipe hasil pipeline tidak dikenal');
      return r.response;
    });
  }

  /** Jalankan satu statement. Mengembalikan {columns, rows, affectedRowCount, lastInsertRowId}. */
  async function execute(sql, args = []) {
    const stmt = {
      sql,
      args: args.map(encodeValue),
      want_rows: true,
    };
    const [resp] = await pipeline([{ type: 'execute', stmt }, { type: 'close' }]);
    if (resp.type !== 'execute') throw new Error('Respons execute tidak sesuai');
    const result = resp.result || {};
    const columns = (result.cols || []).map((c) => c.name || '');
    const rows = (result.rows || []).map((row) => row.map(decodeValue));
    return {
      columns,
      rows,
      affectedRowCount: result.affected_row_count || 0,
      lastInsertRowId:
        result.last_insert_rowid !== undefined && result.last_insert_rowid !== null
          ? Number(result.last_insert_rowid)
          : null,
    };
  }

  /** Jalankan banyak statement SQL (dipisah ";") dalam satu sequence. */
  async function executeMultiple(sql) {
    const [resp] = await pipeline([{ type: 'sequence', sql }, { type: 'close' }]);
    if (resp.type !== 'sequence') throw new Error('Respons sequence tidak sesuai');
  }

  return { execute, executeMultiple };
}

/** Helper: baris menjadi objek {kolom: nilai}. */
export function rowsAsObjects(columns, rows) {
  return rows.map((row) => {
    const obj = {};
    columns.forEach((name, i) => { obj[name] = row[i]; });
    return obj;
  });
}
