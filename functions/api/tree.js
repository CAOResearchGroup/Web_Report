import { jsonResponse } from '../../lib/auth.js';
import { getTree } from '../../lib/nodes.js';

export async function onRequestGet({ env }) {
  if (!env?.DB) {
    return jsonResponse(
      { error: 'Chưa gắn D1 database binding tên "DB" trong Cloudflare Pages Settings.' },
      500
    );
  }

  try {
    const nodes = await getTree(env.DB);
    return jsonResponse({ nodes });
  } catch (err) {
    return jsonResponse({ error: err?.message || 'Lỗi truy vấn cơ sở dữ liệu D1.' }, 500);
  }
}
