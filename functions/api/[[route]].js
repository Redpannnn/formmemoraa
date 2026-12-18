/**
 * Entry point Cloudflare Pages Functions.
 * Semua request /api/* ditangani oleh router bersama (dipakai juga dev server lokal).
 */
import { handleApiSafe } from '../lib/router.js';

export async function onRequest(context) {
  return handleApiSafe(context.request, context.env);
}
