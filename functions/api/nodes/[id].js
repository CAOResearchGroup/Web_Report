import { jsonResponse, requireAdmin } from '../../../lib/auth.js';
import { deleteNode, getNodeDetail, updateNode } from '../../../lib/nodes.js';

function parseNodeId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  return id;
}

export async function onRequestGet({ params, env }) {
  if (!env?.DB) {
    return jsonResponse(
      { error: 'Chưa gắn D1 database binding tên "DB" trong Cloudflare Pages Settings.' },
      500
    );
  }

  const id = parseNodeId(params?.id);
  if (!id) {
    return jsonResponse({ error: 'ID bài thực nghiệm không hợp lệ.' }, 400);
  }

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

export async function onRequestPut({ params, request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return auth.response;

  if (!env?.DB) {
    return jsonResponse(
      { error: 'Chưa gắn D1 database binding tên "DB" trong Cloudflare Pages Settings.' },
      500
    );
  }

  const id = parseNodeId(params?.id);
  if (!id) {
    return jsonResponse({ error: 'ID bài thực nghiệm không hợp lệ.' }, 400);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  try {
    const node = await updateNode(env.DB, id, body);
    return jsonResponse({ node });
  } catch (err) {
    const status = err?.status || 500;
    return jsonResponse({ error: err?.message || 'Không thể cập nhật bài thực nghiệm.' }, status);
  }
}

export async function onRequestDelete({ params, request, env }) {
  const auth = await requireAdmin(request, env);
  if (!auth.ok) return auth.response;

  if (!env?.DB) {
    return jsonResponse(
      { error: 'Chưa gắn D1 database binding tên "DB" trong Cloudflare Pages Settings.' },
      500
    );
  }

  const id = parseNodeId(params?.id);
  if (!id) {
    return jsonResponse({ error: 'ID bài thực nghiệm không hợp lệ.' }, 400);
  }

  try {
    const result = await deleteNode(env.DB, id);
    return jsonResponse(result, 200);
  } catch (err) {
    const status = err?.status || 500;
    return jsonResponse({ error: err?.message || 'Không thể xóa bài thực nghiệm.' }, status);
  }
}
