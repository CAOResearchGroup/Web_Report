import { jsonResponse, requireAdmin } from '../../../lib/auth.js';
import { createNode } from '../../../lib/nodes.js';

export async function onRequestPost({ request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return auth.response;

  if (!env?.DB) {
    return jsonResponse(
      { error: 'Chưa gắn D1 database binding tên "DB" trong Cloudflare Pages Settings.' },
      500
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  try {
    const node = await createNode(env.DB, body);
    return jsonResponse({ node }, 201);
  } catch (err) {
    const status = err?.status || 500;
    return jsonResponse({ error: err?.message || 'Không thể tạo bài thực nghiệm.' }, status);
  }
}
