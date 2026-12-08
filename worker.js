import {
  buildSessionCookie,
  getAdminConfig,
  jsonResponse,
  requireAdmin,
  signSession,
  timingSafeEqualStr,
  verifySession,
} from './lib/auth.js';
import {
  createNode,
  deleteNode,
  getNodeDetail,
  getTree,
  updateNode,
} from './lib/nodes.js';

async function parseJsonBody(request) {
  try {
    const data = await request.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, response: jsonResponse({ error: 'Dữ liệu JSON phải là object.' }, 400) };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, response: jsonResponse({ error: 'Dữ liệu JSON không hợp lệ.' }, 400) };
  }
}

function checkDb(env) {
  if (!env?.DB) {
    return jsonResponse(
      { error: 'Chưa gắn D1 database binding tên "DB" cho Worker.' },
      500
    );
  }
  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    if (pathname.startsWith('/api/')) {
      // Auth endpoints
      if (pathname === '/api/auth/me' && method === 'GET') {
        const session = await verifySession(request, env);
        return jsonResponse({
          isAdmin: session.isAdmin,
          username: session.username,
          configured: session.configured,
        });
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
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

        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;

        const username =
          typeof parsed.data.username === 'string' ? parsed.data.username.trim() : '';
        const password =
          typeof parsed.data.password === 'string' ? parsed.data.password : '';

        if (!username || !password) {
          return jsonResponse(
            { error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' },
            400
          );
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

      if (pathname === '/api/auth/logout' && method === 'POST') {
        return jsonResponse(
          { ok: true },
          200,
          { 'Set-Cookie': buildSessionCookie('', request, true) }
        );
      }

      // Tree endpoint
      if (pathname === '/api/tree' && method === 'GET') {
        const dbErr = checkDb(env);
        if (dbErr) return dbErr;
        try {
          const nodes = await getTree(env.DB);
          return jsonResponse({ nodes });
        } catch (err) {
          return jsonResponse({ error: err?.message || 'Lỗi truy vấn cơ sở dữ liệu D1.' }, 500);
        }
      }

      // Create node
      if (pathname === '/api/nodes' && method === 'POST') {
        const auth = await requireAdmin(request, env);
        if (!auth.ok) return auth.response;

        const dbErr = checkDb(env);
        if (dbErr) return dbErr;

        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return parsed.response;

        try {
          const node = await createNode(env.DB, parsed.data);
          return jsonResponse({ node }, 201);
        } catch (err) {
          return jsonResponse(
            { error: err?.message || 'Không thể tạo bài thực nghiệm.' },
            err?.status || 500
          );
        }
      }

      // Node detail / update / delete: /api/nodes/:id
      const nodeMatch = pathname.match(/^\/api\/nodes\/(\d+)$/);
      if (nodeMatch) {
        const id = Number(nodeMatch[1]);
        if (!Number.isInteger(id) || id <= 0) {
          return jsonResponse({ error: 'ID bài thực nghiệm không hợp lệ.' }, 400);
        }

        if (method === 'GET') {
          const dbErr = checkDb(env);
          if (dbErr) return dbErr;
          try {
            const node = await getNodeDetail(env.DB, id);
            if (!node) {
              return jsonResponse({ error: 'Không tìm thấy bài thực nghiệm.' }, 404);
            }
            return jsonResponse({ node });
          } catch (err) {
            return jsonResponse({ error: err?.message || 'Lỗi đọc bài thực nghiệm.' }, 500);
          }
        }

        if (method === 'PUT') {
          const auth = await requireAdmin(request, env);
          if (!auth.ok) return auth.response;

          const dbErr = checkDb(env);
          if (dbErr) return dbErr;

          const parsed = await parseJsonBody(request);
          if (!parsed.ok) return parsed.response;

          try {
            const node = await updateNode(env.DB, id, parsed.data);
            return jsonResponse({ node });
          } catch (err) {
            return jsonResponse(
              { error: err?.message || 'Không thể cập nhật bài thực nghiệm.' },
              err?.status || 500
            );
          }
        }

        if (method === 'DELETE') {
          const auth = await requireAdmin(request, env);
          if (!auth.ok) return auth.response;

          const dbErr = checkDb(env);
          if (dbErr) return dbErr;

          try {
            const result = await deleteNode(env.DB, id);
            return jsonResponse(result, 200);
          } catch (err) {
            return jsonResponse(
              { error: err?.message || 'Không thể xóa bài thực nghiệm.' },
              err?.status || 500
            );
          }
        }
      }

      return jsonResponse({ error: 'Không tìm thấy endpoint API.' }, 404);
    }

    // Serve static files from ./public via Workers Static Assets
    if (env?.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Missing ASSETS binding.', { status: 500 });
  },
};
