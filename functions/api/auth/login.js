import {
  buildSessionCookie,
  getAdminConfig,
  jsonResponse,
  signSession,
  timingSafeEqualStr,
} from '../../../lib/auth.js';

export async function onRequestPost({ request, env }) {
  const config = getAdminConfig(env);
  if (!config.configured) {
    return jsonResponse(
      {
        error:
          'Chưa cấu hình tài khoản Admin trong Cloudflare Settings (ADMIN_USER và ADMIN_PASS).',
      },
      503
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const username = typeof body?.username === 'string' ? body.username.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';

  if (!username || !password) {
    return jsonResponse({ error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' }, 400);
  }

  const userOk = await timingSafeEqualStr(username, config.user);
  const passOk = await timingSafeEqualStr(password, config.pass);
  if (!userOk || !passOk) {
    return jsonResponse({ error: 'Sai tài khoản hoặc mật khẩu Admin.' }, 401);
  }

  const token = await signSession(config.user, config.secret);
  return jsonResponse(
    { ok: true, username: config.user },
    200,
    { 'Set-Cookie': buildSessionCookie(token, request, false) }
  );
}
