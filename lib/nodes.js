/**
 * Data access & 5-level hierarchy validation helpers for Cloudflare D1.
 */

export const MAX_DEPTH = 5;

let schemaReady = false;

export async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS node_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        node_id INTEGER NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
        label TEXT NOT NULL DEFAULT '',
        url TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
      )`
    ),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_node_reports_node
        ON node_reports(node_id, sort_order, id)`
    ),
  ]);

  const colsRes = await db.prepare('PRAGMA table_info(nodes)').all();
  const colNames = new Set((colsRes?.results || []).map((c) => c.name));
  if (!colNames.has('category')) {
    await db.prepare("ALTER TABLE nodes ADD COLUMN category TEXT NOT NULL DEFAULT ''").run();
  }
  if (!colNames.has('node_type')) {
    await db.prepare("ALTER TABLE nodes ADD COLUMN node_type TEXT NOT NULL DEFAULT 'article'").run();
  }
  schemaReady = true;
}

export const ensureReportsTable = ensureSchema;

export function makeError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export function normalizeUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

function parseLinkArray(items, labelName, extraFields = {}) {
  const out = [];
  if (items === undefined || items === null) return out;
  if (!Array.isArray(items)) {
    throw makeError(`Danh sách ${labelName} không hợp lệ.`, 400);
  }
  items.forEach((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw makeError(`Mục ${labelName} #${idx + 1} không hợp lệ.`, 400);
    }
    const rawUrl = typeof item.url === 'string' ? item.url.trim() : '';
    const rawLabel = typeof item.label === 'string' ? item.label.trim() : '';
    if (!rawUrl && !rawLabel) return; // skip empty row
    const normalized = normalizeUrl(rawUrl);
    if (!normalized) {
      throw makeError(
        `Đường link ${labelName} #${idx + 1} phải bắt đầu bằng http:// hoặc https://.`,
        400
      );
    }
    out.push({
      ...extraFields,
      label: rawLabel.slice(0, 200),
      url: normalized,
      sort_order: idx,
    });
  });
  return out;
}

export function validateLinks(videos, papers) {
  try {
    const links = [
      ...parseLinkArray(videos, 'video Google Drive', { kind: 'drive_video' }),
      ...parseLinkArray(papers, 'bài báo', { kind: 'paper' }),
    ];
    return { ok: true, links };
  } catch (err) {
    return { ok: false, error: err.message || 'Link không hợp lệ.' };
  }
}

export function validateReports(reports) {
  try {
    return { ok: true, reports: parseLinkArray(reports, 'báo cáo') };
  } catch (err) {
    return { ok: false, error: err.message || 'Link báo cáo không hợp lệ.' };
  }
}

export async function getAllNodesMap(db) {
  await ensureSchema(db);
  const res = await db
    .prepare(
      'SELECT id, parent_id, node_type, category, title, purpose, sort_order, created_at, updated_at FROM nodes ORDER BY sort_order ASC, id ASC'
    )
    .all();
  const rows = res?.results || [];

  const byId = new Map();
  const childrenMap = new Map();
  for (const row of rows) {
    const normalized = { ...row, node_type: row.node_type === 'folder' ? 'folder' : 'article' };
    byId.set(row.id, normalized);
    const pKey = row.parent_id ?? null;
    if (!childrenMap.has(pKey)) childrenMap.set(pKey, []);
    childrenMap.get(pKey).push(row.id);
  }

  // Compute depth (1 = root, max 5)
  const depthMap = new Map();
  const computeDepth = (id, visited = new Set()) => {
    if (depthMap.has(id)) return depthMap.get(id);
    if (visited.has(id)) return 1; // guard against corrupt cycle
    visited.add(id);
    const node = byId.get(id);
    if (!node || node.parent_id == null || !byId.has(node.parent_id)) {
      depthMap.set(id, 1);
      return 1;
    }
    const d = computeDepth(node.parent_id, visited) + 1;
    depthMap.set(id, d);
    return d;
  };

  for (const row of rows) {
    const d = computeDepth(row.id);
    byId.get(row.id).depth = d;
  }

  return { rows, byId, childrenMap, depthMap };
}

export function computeFolderSubtreeHeight(id, childrenMap, byId) {
  const children = childrenMap.get(id) || [];
  let maxH = 0;
  for (const childId of children) {
    const child = byId.get(childId);
    if (child && child.node_type === 'folder') {
      const h = computeFolderSubtreeHeight(childId, childrenMap, byId);
      if (h > maxH) maxH = h;
    }
  }
  return 1 + maxH;
}

export function isDescendant(targetId, ancestorId, childrenMap) {
  const queue = [...(childrenMap.get(ancestorId) || [])];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur === targetId) return true;
    const next = childrenMap.get(cur) || [];
    for (const c of next) queue.push(c);
  }
  return false;
}

export async function getTree(db) {
  await ensureSchema(db);
  const { rows, byId } = await getAllNodesMap(db);
  const [countsRes, reportsCountsRes] = await Promise.all([
    db
      .prepare(
        `SELECT node_id,
                SUM(CASE WHEN kind = 'drive_video' THEN 1 ELSE 0 END) AS video_count,
                SUM(CASE WHEN kind = 'paper' THEN 1 ELSE 0 END) AS paper_count
         FROM node_links
         GROUP BY node_id`
      )
      .all(),
    db
      .prepare(
        `SELECT node_id, COUNT(*) AS report_count
         FROM node_reports
         GROUP BY node_id`
      )
      .all(),
  ]);

  const countsMap = new Map();
  for (const row of countsRes?.results || []) {
    countsMap.set(row.node_id, {
      video_count: Number(row.video_count || 0),
      paper_count: Number(row.paper_count || 0),
    });
  }

  const reportCountMap = new Map();
  for (const row of reportsCountsRes?.results || []) {
    reportCountMap.set(row.node_id, Number(row.report_count || 0));
  }

  return rows.map((row) => {
    const meta = byId.get(row.id);
    const counts = countsMap.get(row.id) || { video_count: 0, paper_count: 0 };
    return {
      id: row.id,
      parent_id: row.parent_id,
      node_type: meta.node_type,
      category: row.category || '',
      title: row.title,
      purpose: row.purpose,
      sort_order: row.sort_order,
      depth: meta.depth,
      video_count: counts.video_count,
      report_count: reportCountMap.get(row.id) || 0,
      paper_count: counts.paper_count,
      updated_at: row.updated_at,
    };
  });
}

export async function getNodeDetail(db, id) {
  await ensureSchema(db);
  const node = await db
    .prepare(
      'SELECT id, parent_id, node_type, category, title, purpose, content, sort_order, created_at, updated_at FROM nodes WHERE id = ?'
    )
    .bind(id)
    .first();

  if (!node) return null;

  const [{ byId, childrenMap }, linksRes, reportsRes, childLinkCountsRes, childReportCountsRes] =
    await Promise.all([
      getAllNodesMap(db),
      db
        .prepare(
          'SELECT id, kind, label, url, sort_order FROM node_links WHERE node_id = ? ORDER BY sort_order ASC, id ASC'
        )
        .bind(id)
        .all(),
      db
        .prepare(
          'SELECT id, label, url, sort_order FROM node_reports WHERE node_id = ? ORDER BY sort_order ASC, id ASC'
        )
        .bind(id)
        .all(),
      db
        .prepare(
          `SELECT node_id,
                  SUM(CASE WHEN kind = 'drive_video' THEN 1 ELSE 0 END) AS video_count,
                  SUM(CASE WHEN kind = 'paper' THEN 1 ELSE 0 END) AS paper_count
           FROM node_links
           WHERE node_id IN (SELECT id FROM nodes WHERE parent_id = ?)
           GROUP BY node_id`
        )
        .bind(id)
        .all(),
      db
        .prepare(
          `SELECT node_id, COUNT(*) AS report_count
           FROM node_reports
           WHERE node_id IN (SELECT id FROM nodes WHERE parent_id = ?)
           GROUP BY node_id`
        )
        .bind(id)
        .all(),
    ]);

  const childLinkCounts = new Map();
  for (const r of childLinkCountsRes?.results || []) {
    childLinkCounts.set(r.node_id, {
      video_count: Number(r.video_count || 0),
      paper_count: Number(r.paper_count || 0),
    });
  }
  const childReportCounts = new Map();
  for (const r of childReportCountsRes?.results || []) {
    childReportCounts.set(r.node_id, Number(r.report_count || 0));
  }

  const breadcrumb = [];
  let cursor = byId.get(id);
  const guard = new Set();
  while (cursor && !guard.has(cursor.id)) {
    guard.add(cursor.id);
    breadcrumb.unshift({ id: cursor.id, title: cursor.title, node_type: cursor.node_type });
    cursor = cursor.parent_id != null ? byId.get(cursor.parent_id) : null;
  }

  const videos = [];
  const papers = [];
  for (const l of linksRes?.results || []) {
    if (l.kind === 'drive_video') {
      videos.push({ id: l.id, label: l.label, url: l.url, sort_order: l.sort_order });
    } else if (l.kind === 'paper') {
      papers.push({ id: l.id, label: l.label, url: l.url, sort_order: l.sort_order });
    }
  }

  const reports = (reportsRes?.results || []).map((r) => ({
    id: r.id,
    label: r.label,
    url: r.url,
    sort_order: r.sort_order,
  }));

  const childIds = childrenMap.get(id) || [];
  const children = childIds.map((cid) => {
    const c = byId.get(cid);
    const lc = childLinkCounts.get(cid) || { video_count: 0, paper_count: 0 };
    return {
      id: c.id,
      parent_id: c.parent_id,
      node_type: c.node_type,
      category: c.category || '',
      title: c.title,
      purpose: c.purpose,
      sort_order: c.sort_order,
      depth: c.depth,
      video_count: lc.video_count,
      report_count: childReportCounts.get(cid) || 0,
      paper_count: lc.paper_count,
    };
  });

  return {
    ...node,
    node_type: node.node_type === 'folder' ? 'folder' : 'article',
    depth: byId.get(id)?.depth || 1,
    breadcrumb,
    videos,
    reports,
    papers,
    children,
  };
}

function parseParentId(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw makeError('parent_id không hợp lệ.', 400);
  }
  return n;
}

function parseSortOrder(raw) {
  if (raw === null || raw === undefined || raw === '') return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function parseNodeType(raw, fallback = 'article') {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (raw !== 'folder' && raw !== 'article') {
    throw makeError('node_type không hợp lệ (chỉ nhận folder hoặc article).', 400);
  }
  return raw;
}

export async function createNode(db, body) {
  await ensureSchema(db);
  const nodeType = parseNodeType(body?.node_type, 'article');
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  if (!title) {
    throw makeError(
      nodeType === 'folder'
        ? 'Tên đầu mục không được để trống.'
        : 'Tên bài thực nghiệm không được để trống.',
      400
    );
  }

  const parentId = parseParentId(body?.parent_id);
  const category = typeof body?.category === 'string' ? body.category.trim().slice(0, 200) : '';
  const purpose = typeof body?.purpose === 'string' ? body.purpose.trim() : '';
  const content = nodeType === 'folder' ? '' : typeof body?.content === 'string' ? body.content : '';
  const sortOrder = parseSortOrder(body?.sort_order);

  const linksCheck =
    nodeType === 'folder'
      ? { ok: true, links: [] }
      : validateLinks(body?.videos, body?.papers);
  if (!linksCheck.ok) {
    throw makeError(linksCheck.error, 400);
  }
  const reportsCheck =
    nodeType === 'folder' ? { ok: true, reports: [] } : validateReports(body?.reports);
  if (!reportsCheck.ok) {
    throw makeError(reportsCheck.error, 400);
  }

  if (parentId !== null) {
    const { byId } = await getAllNodesMap(db);
    const parent = byId.get(parentId);
    if (!parent) {
      throw makeError('Đầu mục cha không tồn tại.', 404);
    }
    if (parent.node_type !== 'folder') {
      throw makeError(
        nodeType === 'folder'
          ? 'Đầu mục con chỉ có thể nằm trong một đầu mục khác.'
          : 'Bài thực nghiệm chỉ có thể nằm trong đầu mục (thư mục) hoặc cấp cao nhất.',
        400
      );
    }
    if (nodeType === 'folder' && parent.depth >= MAX_DEPTH) {
      throw makeError('Tối đa 5 tầng đầu mục con.', 400);
    }
  }

  const insertRes = await db
    .prepare(
      `INSERT INTO nodes (parent_id, node_type, category, title, purpose, content, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(parentId, nodeType, category, title, purpose, content, sortOrder)
    .run();

  const newId = insertRes?.meta?.last_row_id;
  if (!newId) {
    throw makeError('Không thể tạo mục mới.', 500);
  }

  const batch = [];
  if (linksCheck.links.length > 0) {
    const stmt = db.prepare(
      'INSERT INTO node_links (node_id, kind, label, url, sort_order) VALUES (?, ?, ?, ?, ?)'
    );
    for (const l of linksCheck.links) {
      batch.push(stmt.bind(newId, l.kind, l.label, l.url, l.sort_order));
    }
  }
  if (reportsCheck.reports.length > 0) {
    const stmt = db.prepare(
      'INSERT INTO node_reports (node_id, label, url, sort_order) VALUES (?, ?, ?, ?)'
    );
    for (const r of reportsCheck.reports) {
      batch.push(stmt.bind(newId, r.label, r.url, r.sort_order));
    }
  }
  if (batch.length > 0) {
    await db.batch(batch);
  }

  return getNodeDetail(db, newId);
}

export async function updateNode(db, id, body) {
  await ensureSchema(db);
  const { byId, childrenMap } = await getAllNodesMap(db);
  const existing = byId.get(id);
  if (!existing) {
    throw makeError('Không tìm thấy mục cần cập nhật.', 404);
  }

  const nodeType =
    body?.node_type !== undefined ? parseNodeType(body.node_type, existing.node_type) : existing.node_type;
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  if (!title) {
    throw makeError(
      nodeType === 'folder'
        ? 'Tên đầu mục không được để trống.'
        : 'Tên bài thực nghiệm không được để trống.',
      400
    );
  }

  const parentId =
    body?.parent_id !== undefined ? parseParentId(body.parent_id) : existing.parent_id;
  const category =
    body?.category !== undefined
      ? typeof body.category === 'string'
        ? body.category.trim().slice(0, 200)
        : ''
      : existing.category || '';
  const purpose = typeof body?.purpose === 'string' ? body.purpose.trim() : '';
  const content = nodeType === 'folder' ? '' : typeof body?.content === 'string' ? body.content : '';
  const sortOrder =
    body?.sort_order !== undefined ? parseSortOrder(body.sort_order) : existing.sort_order;

  const linksCheck =
    nodeType === 'folder'
      ? { ok: true, links: [] }
      : validateLinks(body?.videos, body?.papers);
  if (!linksCheck.ok) {
    throw makeError(linksCheck.error, 400);
  }
  const reportsCheck =
    nodeType === 'folder' ? { ok: true, reports: [] } : validateReports(body?.reports);
  if (!reportsCheck.ok) {
    throw makeError(reportsCheck.error, 400);
  }

  if (parentId !== null) {
    if (parentId === id) {
      throw makeError('Không thể chọn chính mục này làm mục cha.', 400);
    }
    const parent = byId.get(parentId);
    if (!parent) {
      throw makeError('Đầu mục cha không tồn tại.', 404);
    }
    if (isDescendant(parentId, id, childrenMap)) {
      throw makeError('Không thể chuyển mục cha vào mục con của chính nó.', 400);
    }
    if (parent.node_type !== 'folder') {
      // Allow keeping an existing legacy non-folder parent only if parent_id did not change on an article
      const isLegacyUnchangedArticle =
        nodeType === 'article' && parentId === existing.parent_id;
      if (!isLegacyUnchangedArticle) {
        throw makeError(
          nodeType === 'folder'
            ? 'Đầu mục con chỉ có thể nằm trong một đầu mục khác.'
            : 'Bài thực nghiệm chỉ có thể nằm trong đầu mục (thư mục) hoặc cấp cao nhất.',
          400
        );
      }
    }
    if (nodeType === 'folder') {
      const folderSubtreeHeight = computeFolderSubtreeHeight(id, childrenMap, byId);
      if (parent.depth + folderSubtreeHeight > MAX_DEPTH) {
        throw makeError(`Không thể di chuyển vì sẽ vượt quá ${MAX_DEPTH} tầng đầu mục con.`, 400);
      }
    }
  }

  const stmts = [
    db
      .prepare(
        `UPDATE nodes
         SET parent_id = ?, node_type = ?, category = ?, title = ?, purpose = ?, content = ?, sort_order = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
         WHERE id = ?`
      )
      .bind(parentId, nodeType, category, title, purpose, content, sortOrder, id),
    db.prepare('DELETE FROM node_links WHERE node_id = ?').bind(id),
    db.prepare('DELETE FROM node_reports WHERE node_id = ?').bind(id),
  ];

  const insertLinkStmt = db.prepare(
    'INSERT INTO node_links (node_id, kind, label, url, sort_order) VALUES (?, ?, ?, ?, ?)'
  );
  for (const l of linksCheck.links) {
    stmts.push(insertLinkStmt.bind(id, l.kind, l.label, l.url, l.sort_order));
  }

  const insertReportStmt = db.prepare(
    'INSERT INTO node_reports (node_id, label, url, sort_order) VALUES (?, ?, ?, ?)'
  );
  for (const r of reportsCheck.reports) {
    stmts.push(insertReportStmt.bind(id, r.label, r.url, r.sort_order));
  }

  await db.batch(stmts);
  return getNodeDetail(db, id);
}

export async function deleteNode(db, id) {
  await ensureSchema(db);
  const { byId, childrenMap } = await getAllNodesMap(db);
  if (!byId.has(id)) {
    throw makeError('Không tìm thấy bài thực nghiệm.', 404);
  }

  const idsToDelete = [];
  const queue = [id];
  while (queue.length > 0) {
    const cur = queue.shift();
    idsToDelete.push(cur);
    for (const c of childrenMap.get(cur) || []) {
      queue.push(c);
    }
  }

  const placeholders = idsToDelete.map(() => '?').join(', ');
  await db.batch([
    db.prepare(`DELETE FROM node_reports WHERE node_id IN (${placeholders})`).bind(...idsToDelete),
    db.prepare(`DELETE FROM node_links WHERE node_id IN (${placeholders})`).bind(...idsToDelete),
    db.prepare(`DELETE FROM nodes WHERE id IN (${placeholders})`).bind(...idsToDelete),
  ]);

  return { ok: true, deleted_ids: idsToDelete };
}
