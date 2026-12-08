/**
 * Stateless HMAC-SHA256 cookie auth using Web Crypto API (zero dependencies).
 * Reads ADMIN_USER, ADMIN_PASS, and optional SESSION_SECRET from Cloudflare env.
 */

export const COOKIE_NAME = 'wr_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function getAdminConfig(env) {
  const user = typeof env?.ADMIN_USER === 'string' ? env.ADMIN_USER.trim() : '';
  const pass = typeof env?.ADMIN_PASS === 'string' ? env.ADMIN_PASS : '';
  const configured = Boolean(user && pass);
  const rawSecret = typeof env?.SESSION_SECRET === 'string' ? env.SESSION_SECRET.trim() : '';
  const secret = rawSecret || (configured ? `wr-session:${user}:${pass}` : '');
  return { configured, user, pass, secret };
}

function toBase64Url(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function timingSafeEqualStr(a, b) {
  const digestA = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(String(a))));
  const digestB = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(String(b))));
  let diff = 0;
  for (let i = 0; i < digestA.length; i++) {
    diff |= digestA[i] ^ digestB[i];
  }
  return diff === 0;
}

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signSession(username, secret) {
  const payload = {
    u: username,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const payloadB64 = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64));
  return `${payloadB64}.${toBase64Url(sig)}`;
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

export async function verifySession(request, env) {
  const config = getAdminConfig(env);
  if (!config.configured) {
    return { isAdmin: false, username: null, configured: false };
  }

  const cookies = parseCookies(request.headers.get('Cookie') || '');
  const token = cookies[COOKIE_NAME];
  if (!token) {
    return { isAdmin: false, username: null, configured: true };
  }

  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) {
    return { isAdmin: false, username: null, configured: true };
  }

  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);

  try {
    const key = await importHmacKey(config.secret);
    const sigBytes = fromBase64Url(sigB64);
    const validSig = await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(payloadB64));
    if (!validSig) {
      return { isAdmin: false, username: null, configured: true };
    }

    const payloadJson = decoder.decode(fromBase64Url(payloadB64));
    const payload = JSON.parse(payloadJson);
    const now = Math.floor(Date.now() / 1000);
    if (!payload || typeof payload.exp !== 'number' || payload.exp <= now) {
      return { isAdmin: false, username: null, configured: true };
    }
    if (typeof payload.u !== 'string' || !(await timingSafeEqualStr(payload.u, config.user))) {
      return { isAdmin: false, username: null, configured: true };
    }

    return { isAdmin: true, username: config.user, configured: true };
  } catch {
    return { isAdmin: false, username: null, configured: true };
  }
}

export function buildSessionCookie(token, request, clear = false) {
  let isHttps = false;
  try {
    isHttps = new URL(request.url).protocol === 'https:';
  } catch {
    isHttps = false;
  }

  const attrs = [
    `${COOKIE_NAME}=${clear ? '' : token}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${clear ? 0 : SESSION_TTL_SECONDS}`,
  ];
  if (isHttps) {
    attrs.push('Secure');
  }
  return attrs.join('; ');
}

export async function requireAdmin(request, env) {
  const session = await verifySession(request, env);
  if (!session.isAdmin) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'Cần đăng nhập tài khoản Admin để thực hiện thao tác này.' },
        401
      ),
    };
  }
  return { ok: true, session };
}
