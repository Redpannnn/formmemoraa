/**
 * Mock Turso / libSQL server (Hrana over HTTP v2) untuk development lokal.
 *
 * Kenapa perlu? Client produksi kita berbicara lewat HTTP ke Turso
 * (POST /v2/pipeline). Mock ini "berbicara bahasa yang sama" tapi data
 * disimpan di file SQLite lokal, jadi kode API yang dijalankan di dev
 * 100% sama dengan yang jalan di Cloudflare Pages + Turso.
 *
 * Implementasi mengikuti protokol @libsql/hrana-client (JSON encoding).
 */

import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';

function decodeHranaValue(v) {
  if (!v || typeof v !== 'object') return null;
  switch (v.type) {
    case 'null': return null;
    case 'integer': return Number(v.value);
    case 'float': return Number(v.value);
    case 'text': return typeof v.value === 'string' ? v.value : '';
    case 'blob': return null; // tidak dipakai aplikasi ini
    default: return null;
  }
}

function encodeSqliteValue(v) {
  if (v === null || v === undefined) return { type: 'null' };
  if (typeof v === 'bigint') return { type: 'integer', value: String(v) };
  if (typeof v === 'number') {
    return Number.isSafeInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v };
  }
  if (typeof v === 'string') return { type: 'text', value: v };
  return { type: 'text', value: String(v) };
}

const READ_RE = /^\s*(select|with|pragma|values|table)\b/i;

export function startMockTurso({ port, dbFile, verbose = true }) {
  const db = new DatabaseSync(dbFile);

  function executeStmt(stmt) {
    try {
      const sql = String(stmt && stmt.sql || '');
      const args = (stmt && stmt.args || []).map(decodeHranaValue);
      const prepared = db.prepare(sql);
      let cols = [];
      try {
        cols = (prepared.columns() || []).map((c) => ({ name: c.name, decltype: c.type || '' }));
      } catch { cols = []; }

      let rows = [];
      let affected = 0;
      let lastId = null;

      if (READ_RE.test(sql)) {
        const objs = prepared.all(...args);
        rows = objs.map((o) => cols.map((c) => encodeSqliteValue(o[c.name])));
      } else {
        const r = prepared.run(...args);
        affected = Number(r.changes) || 0;
        lastId = r.lastInsertRowid !== undefined && r.lastInsertRowid !== null ? Number(r.lastInsertRowid) : null;
      }
      if (stmt.want_rows === false) rows = [];

      const result = { cols, rows, affected_row_count: affected };
      if (lastId !== null) result.last_insert_rowid = String(lastId);
      return { type: 'ok', response: { type: 'execute', result } };
    } catch (err) {
      if (verbose) console.error('[mock-turso] stmt error:', err.message);
      return { type: 'error', error: { message: err.message } };
    }
  }

  function handleRequestItem(item) {
    switch (item && item.type) {
      case 'execute':
        return executeStmt(item.stmt);
      case 'sequence':
        try {
          db.exec(String(item.sql || ''));
          return { type: 'ok', response: { type: 'sequence' } };
        } catch (err) {
          return { type: 'error', error: { message: err.message } };
        }
      case 'close':
        return { type: 'ok', response: { type: 'close' } };
      case 'store_sql':
      case 'close_sql':
      case 'get_autocommit':
        return { type: 'ok', response: { type: item.type } };
      default:
        return { type: 'error', error: { message: `Tipe request tidak didukung mock: ${item && item.type}` } };
    }
  }

  const server = http.createServer((req, res) => {
    let chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        if (req.method === 'GET' && req.url === '/healthz') {
          res.writeHead(200, { 'content-type': 'text/plain' });
          res.end('mock-turso ok');
          return;
        }
        if (req.method !== 'POST' || !req.url.includes('/v2/pipeline')) {
          res.writeHead(404, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ message: 'Mock Turso hanya melayani POST /v2/pipeline' }));
          return;
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const requests = Array.isArray(body.requests) ? body.requests : [];
        const results = requests.map(handleRequestItem);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ results }));
      } catch (err) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ message: err.message }));
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      if (verbose) console.log(`[mock-turso] siap di http://127.0.0.1:${port} (db: ${dbFile})`);
      resolve({ server, db });
    });
  });
}
