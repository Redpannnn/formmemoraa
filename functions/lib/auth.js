/**
 * Autentikasi admin sederhana:
 * - Login via POST /api/admin/login {password} → dibandingkan dengan env.ADMIN_PASSWORD
 * - Sesi = cookie HttpOnly "admin_token" berisi payload + HMAC-SHA256(ADMIN_SECRET)
 * - Rate limit login gagal per IP (per-isolate; pengaman tambahan, bukan pengganti WAF)
 */

import { hmacHex, timingSafeEqual, getCookie, randomCode } from './util.js';

const SESSION_TTL_MS = 7 * 24 * 3600 * 1000; // 7 hari
const COOKIE_NAME = 'admin_token';

function getSecret(env) {
  return env.ADMIN_SECRET || `${env.ADMIN_PASSWORD || ''}::static-salt-ganti-di-produksi`;
}

export async function createSessionToken(env) {
  const payload = JSON.stringify({ exp: Date.now() + SESSION_TTL_MS, n: randomCode(8) });
  const encoded = b64urlEncode(payload);
  // HMAC dihitung dari string base64 yang dikirim (konsisten dengan verifySession)
  const sig = await hmacHex(encoded, getSecret(env));
  return `${encoded}.${sig}`;
}

function b64urlEncode(str) {
  // base64url tanpa Buffer (aman di Workers)
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = btoa(bin);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export async function verifySession(request, env) {
  const token = getCookie(request, COOKIE_NAME);
  if (!token) return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const payloadB64 = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  let payload;
  try {
    payload = JSON.parse(b64urlDecode(payloadB64));
  } catch {
    return false;
  }
  const expectedSig = await hmacHex(payloadB64, getSecret(env));
  if (!timingSafeEqual(sig, expectedSig)) return false;
  if (!payload || typeof payload.exp !== 'number' || payload.exp < Date.now()) return false;
  return true;
}

export function sessionCookie(request, token) {
  const proto =
    request.headers.get('x-forwarded-proto') ||
    (new URL(request.url).protocol.replace(':', '') || 'http');
  const attrs = [
    `${COOKIE_NAME}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (proto === 'https') attrs.push('Secure');
  return attrs.join('; ');
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
}

// ---- Rate limit per-IP (per-isolate; pengaman tambahan, bukan pengganti WAF) ----
// Pabrik throttle: 1 Map per keperluan (login gagal, upload publik), pola & semantik sama.
function makeThrottle(maxHits, windowMs) {
  const hits = new Map(); // ip → { count, resetAt }
  return {
    check(ip) {
      const now = Date.now();
      const entry = hits.get(ip);
      if (!entry || entry.resetAt < now) {
        hits.set(ip, { count: 0, resetAt: now + windowMs });
        return { blocked: false };
      }
      if (entry.count >= maxHits) {
        return { blocked: true, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
      }
      return { blocked: false };
    },
    record(ip) {
      const entry = hits.get(ip);
      if (entry) entry.count += 1;
      // bersih-bersih pelan-pelan
      if (hits.size > 5000) {
        const now = Date.now();
        for (const [k, v] of hits) if (v.resetAt < now) hits.delete(k);
      }
    },
  };
}

const loginThrottle = makeThrottle(5, 10 * 60 * 1000);
const uploadThrottle = makeThrottle(30, 10 * 60 * 1000); // maks 30 foto / 10 menit / IP

export function loginThrottleCheck(ip) {
  return loginThrottle.check(ip);
}

export function loginThrottleRecord(ip) {
  loginThrottle.record(ip);
}

export function uploadThrottleCheck(ip) {
  return uploadThrottle.check(ip);
}

export function uploadThrottleRecord(ip) {
  uploadThrottle.record(ip);
}

export function clientIp(request) {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-real-ip') ||
    '0.0.0.0'
  );
}
