import { buildSessionCookie, jsonResponse } from '../../../lib/auth.js';

export async function onRequestPost({ request }) {
  return jsonResponse(
    { ok: true },
    200,
    { 'Set-Cookie': buildSessionCookie('', request, true) }
  );
}
