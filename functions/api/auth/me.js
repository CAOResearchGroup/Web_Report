import { jsonResponse, verifySession } from '../../../lib/auth.js';

export async function onRequestGet({ request, env }) {
  const session = await verifySession(request, env);
  return jsonResponse({
    isAdmin: session.isAdmin,
    username: session.username,
    configured: session.configured,
  });
}
