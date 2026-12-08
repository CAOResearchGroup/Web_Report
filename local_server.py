#!/usr/bin/env python3
"""Local development server using only Python 3 standard library.

Mirrors Cloudflare Pages Functions + D1 REST APIs so you can develop and test
locally with zero external dependencies.
"""

import base64
import hashlib
import hmac
import json
import mimetypes
import os
import re
import sqlite3
import time
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"
SCHEMA_PATH = BASE_DIR / "schema.sql"

HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8000"))
DB_PATH = Path(os.environ.get("DB_PATH", str(BASE_DIR / "local_data.db")))

ADMIN_USER = os.environ.get("ADMIN_USER", "admin").strip()
ADMIN_PASS = os.environ.get("ADMIN_PASS", "admin123")
SESSION_SECRET = os.environ.get("SESSION_SECRET", "").strip() or (
    f"wr-session:{ADMIN_USER}:{ADMIN_PASS}" if (ADMIN_USER and ADMIN_PASS) else ""
)

COOKIE_NAME = "wr_session"
SESSION_TTL_SECONDS = 60 * 60 * 24 * 7
MAX_DEPTH = 5


class ApiError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
    conn = sqlite3.connect(DB_PATH)
    try:
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.executescript(schema_sql)
        cols = [r[1] for r in conn.execute("PRAGMA table_info(nodes)").fetchall()]
        if "category" not in cols:
            conn.execute("ALTER TABLE nodes ADD COLUMN category TEXT NOT NULL DEFAULT ''")
        if "node_type" not in cols:
            conn.execute("ALTER TABLE nodes ADD COLUMN node_type TEXT NOT NULL DEFAULT 'article'")
        conn.commit()
    finally:
        conn.close()


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(val: str) -> bytes:
    pad = "=" * ((4 - len(val) % 4) % 4)
    return base64.urlsafe_b64decode(val + pad)


def sign_session(username: str, secret: str) -> str:
    payload = {"u": username, "exp": int(time.time()) + SESSION_TTL_SECONDS}
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(secret.encode("utf-8"), payload_b64.encode("utf-8"), hashlib.sha256).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def verify_session(cookie_header: str) -> dict:
    configured = bool(ADMIN_USER and ADMIN_PASS)
    if not configured:
        return {"isAdmin": False, "username": None, "configured": False}

    cookie = SimpleCookie()
    try:
        cookie.load(cookie_header or "")
    except Exception:
        return {"isAdmin": False, "username": None, "configured": True}

    morsel = cookie.get(COOKIE_NAME)
    if not morsel or not morsel.value or "." not in morsel.value:
        return {"isAdmin": False, "username": None, "configured": True}

    payload_b64, sig_b64 = morsel.value.split(".", 1)
    try:
        expected_sig = hmac.new(
            SESSION_SECRET.encode("utf-8"),
            payload_b64.encode("utf-8"),
            hashlib.sha256,
        ).digest()
        actual_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, actual_sig):
            return {"isAdmin": False, "username": None, "configured": True}

        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if not isinstance(payload, dict):
            return {"isAdmin": False, "username": None, "configured": True}

        exp = payload.get("exp")
        u = payload.get("u")
        if not isinstance(exp, int) or exp <= int(time.time()):
            return {"isAdmin": False, "username": None, "configured": True}
        if not isinstance(u, str) or not hmac.compare_digest(u, ADMIN_USER):
            return {"isAdmin": False, "username": None, "configured": True}

        return {"isAdmin": True, "username": ADMIN_USER, "configured": True}
    except Exception:
        return {"isAdmin": False, "username": None, "configured": True}


def normalize_url(raw) -> str | None:
    if not isinstance(raw, str):
        return ""
    trimmed = raw.strip()
    if not trimmed:
        return ""
    parsed = urlparse(trimmed)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None
    return trimmed


def parse_link_array(items, label_name: str, extra_fields: dict | None = None) -> list[dict]:
    out = []
    if items is None:
        return out
    if not isinstance(items, list):
        raise ApiError(f"Danh sách {label_name} không hợp lệ.", 400)
    extra = extra_fields or {}
    for idx, item in enumerate(items):
        if not isinstance(item, dict):
            raise ApiError(f"Mục {label_name} #{idx + 1} không hợp lệ.", 400)
        raw_url = item.get("url") if isinstance(item.get("url"), str) else ""
        raw_label = item.get("label") if isinstance(item.get("label"), str) else ""
        raw_url = raw_url.strip()
        raw_label = raw_label.strip()
        if not raw_url and not raw_label:
            continue
        normalized = normalize_url(raw_url)
        if not normalized:
            raise ApiError(
                f"Đường link {label_name} #{idx + 1} phải bắt đầu bằng http:// hoặc https://.",
                400,
            )
        out.append(
            {
                **extra,
                "label": raw_label[:200],
                "url": normalized,
                "sort_order": idx,
            }
        )
    return out


def validate_links(videos, papers) -> list[dict]:
    return (
        parse_link_array(videos, "video Google Drive", {"kind": "drive_video"})
        + parse_link_array(papers, "bài báo", {"kind": "paper"})
    )


def validate_reports(reports) -> list[dict]:
    return parse_link_array(reports, "báo cáo")


def get_all_nodes_map(conn: sqlite3.Connection):
    rows = [
        dict(r)
        for r in conn.execute(
            "SELECT id, parent_id, node_type, category, title, purpose, sort_order, created_at, updated_at "
            "FROM nodes ORDER BY sort_order ASC, id ASC"
        ).fetchall()
    ]
    by_id: dict[int, dict] = {}
    children_map: dict[int | None, list[int]] = {}
    for row in rows:
        item = dict(row)
        item["node_type"] = "folder" if item.get("node_type") == "folder" else "article"
        by_id[row["id"]] = item
        p_key = row["parent_id"]
        children_map.setdefault(p_key, []).append(row["id"])

    depth_map: dict[int, int] = {}

    def compute_depth(nid: int, visited: set[int] | None = None) -> int:
        if nid in depth_map:
            return depth_map[nid]
        if visited is None:
            visited = set()
        if nid in visited:
            return 1
        visited.add(nid)
        node = by_id.get(nid)
        if not node or node["parent_id"] is None or node["parent_id"] not in by_id:
            depth_map[nid] = 1
            return 1
        d = compute_depth(node["parent_id"], visited) + 1
        depth_map[nid] = d
        return d

    for row in rows:
        by_id[row["id"]]["depth"] = compute_depth(row["id"])

    return rows, by_id, children_map


def compute_folder_subtree_height(nid: int, children_map: dict, by_id: dict) -> int:
    max_h = 0
    for cid in children_map.get(nid, []):
        c = by_id.get(cid)
        if c and c.get("node_type") == "folder":
            h = compute_folder_subtree_height(cid, children_map, by_id)
            if h > max_h:
                max_h = h
    return 1 + max_h


def is_descendant(target_id: int, ancestor_id: int, children_map: dict) -> bool:
    queue = list(children_map.get(ancestor_id, []))
    while queue:
        cur = queue.pop(0)
        if cur == target_id:
            return True
        queue.extend(children_map.get(cur, []))
    return False


def get_tree(conn: sqlite3.Connection) -> list[dict]:
    rows, by_id, _ = get_all_nodes_map(conn)
    counts_rows = conn.execute(
        """
        SELECT node_id,
               SUM(CASE WHEN kind = 'drive_video' THEN 1 ELSE 0 END) AS video_count,
               SUM(CASE WHEN kind = 'paper' THEN 1 ELSE 0 END) AS paper_count
        FROM node_links
        GROUP BY node_id
        """
    ).fetchall()
    counts_map = {
        r["node_id"]: {
            "video_count": int(r["video_count"] or 0),
            "paper_count": int(r["paper_count"] or 0),
        }
        for r in counts_rows
    }

    report_rows = conn.execute(
        "SELECT node_id, COUNT(*) AS report_count FROM node_reports GROUP BY node_id"
    ).fetchall()
    report_counts = {r["node_id"]: int(r["report_count"] or 0) for r in report_rows}

    out = []
    for row in rows:
        meta = by_id[row["id"]]
        counts = counts_map.get(row["id"], {"video_count": 0, "paper_count": 0})
        out.append(
            {
                "id": row["id"],
                "parent_id": row["parent_id"],
                "node_type": meta["node_type"],
                "category": row.get("category") or "",
                "title": row["title"],
                "purpose": row["purpose"],
                "sort_order": row["sort_order"],
                "depth": meta["depth"],
                "video_count": counts["video_count"],
                "report_count": report_counts.get(row["id"], 0),
                "paper_count": counts["paper_count"],
                "updated_at": row["updated_at"],
            }
        )
    return out


def get_node_detail(conn: sqlite3.Connection, nid: int) -> dict | None:
    row = conn.execute(
        "SELECT id, parent_id, node_type, category, title, purpose, content, sort_order, created_at, updated_at "
        "FROM nodes WHERE id = ?",
        (nid,),
    ).fetchone()
    if not row:
        return None
    node = dict(row)
    node["node_type"] = "folder" if node.get("node_type") == "folder" else "article"

    _, by_id, children_map = get_all_nodes_map(conn)
    breadcrumb = []
    cursor = by_id.get(nid)
    guard = set()
    while cursor and cursor["id"] not in guard:
        guard.add(cursor["id"])
        breadcrumb.insert(
            0,
            {
                "id": cursor["id"],
                "title": cursor["title"],
                "node_type": cursor["node_type"],
            },
        )
        pid = cursor["parent_id"]
        cursor = by_id.get(pid) if pid is not None else None

    link_rows = conn.execute(
        "SELECT id, kind, label, url, sort_order FROM node_links "
        "WHERE node_id = ? ORDER BY sort_order ASC, id ASC",
        (nid,),
    ).fetchall()

    videos = []
    papers = []
    for lr in link_rows:
        item = {"id": lr["id"], "label": lr["label"], "url": lr["url"], "sort_order": lr["sort_order"]}
        if lr["kind"] == "drive_video":
            videos.append(item)
        elif lr["kind"] == "paper":
            papers.append(item)

    report_rows = conn.execute(
        "SELECT id, label, url, sort_order FROM node_reports "
        "WHERE node_id = ? ORDER BY sort_order ASC, id ASC",
        (nid,),
    ).fetchall()
    reports = [
        {"id": rr["id"], "label": rr["label"], "url": rr["url"], "sort_order": rr["sort_order"]}
        for rr in report_rows
    ]

    child_ids = children_map.get(nid, [])
    child_link_counts: dict[int, dict[str, int]] = {}
    child_report_counts: dict[int, int] = {}
    if child_ids:
        ph = ", ".join("?" for _ in child_ids)
        for cr in conn.execute(
            f"""
            SELECT node_id,
                   SUM(CASE WHEN kind = 'drive_video' THEN 1 ELSE 0 END) AS video_count,
                   SUM(CASE WHEN kind = 'paper' THEN 1 ELSE 0 END) AS paper_count
            FROM node_links
            WHERE node_id IN ({ph})
            GROUP BY node_id
            """,
            child_ids,
        ).fetchall():
            child_link_counts[cr["node_id"]] = {
                "video_count": int(cr["video_count"] or 0),
                "paper_count": int(cr["paper_count"] or 0),
            }
        for rr in conn.execute(
            f"SELECT node_id, COUNT(*) AS report_count FROM node_reports WHERE node_id IN ({ph}) GROUP BY node_id",
            child_ids,
        ).fetchall():
            child_report_counts[rr["node_id"]] = int(rr["report_count"] or 0)

    children = []
    for cid in child_ids:
        c = by_id[cid]
        lc = child_link_counts.get(cid, {"video_count": 0, "paper_count": 0})
        children.append(
            {
                "id": c["id"],
                "parent_id": c["parent_id"],
                "node_type": c["node_type"],
                "category": c.get("category") or "",
                "title": c["title"],
                "purpose": c["purpose"],
                "sort_order": c["sort_order"],
                "depth": c["depth"],
                "video_count": lc["video_count"],
                "report_count": child_report_counts.get(cid, 0),
                "paper_count": lc["paper_count"],
            }
        )

    node["depth"] = by_id.get(nid, {}).get("depth", 1)
    node["breadcrumb"] = breadcrumb
    node["videos"] = videos
    node["reports"] = reports
    node["papers"] = papers
    node["children"] = children
    return node


def parse_parent_id(raw) -> int | None:
    if raw is None or raw == "":
        return None
    if isinstance(raw, bool):
        raise ApiError("parent_id không hợp lệ.", 400)
    try:
        n = int(raw)
    except (TypeError, ValueError):
        raise ApiError("parent_id không hợp lệ.", 400)
    if n <= 0:
        raise ApiError("parent_id không hợp lệ.", 400)
    return n


def parse_sort_order(raw) -> int:
    if raw is None or raw == "":
        return 0
    try:
        return int(raw)
    except (TypeError, ValueError):
        return 0


def parse_node_type(raw, fallback: str = "article") -> str:
    if raw is None or raw == "":
        return fallback
    if raw not in ("folder", "article"):
        raise ApiError("node_type không hợp lệ (chỉ nhận folder hoặc article).", 400)
    return raw


def create_node(conn: sqlite3.Connection, body: dict) -> dict:
    node_type = parse_node_type(body.get("node_type"), "article")
    title = body.get("title").strip() if isinstance(body.get("title"), str) else ""
    if not title:
        raise ApiError(
            "Tên đầu mục không được để trống."
            if node_type == "folder"
            else "Tên bài thực nghiệm không được để trống.",
            400,
        )

    parent_id = parse_parent_id(body.get("parent_id"))
    category = body.get("category").strip()[:200] if isinstance(body.get("category"), str) else ""
    purpose = body.get("purpose").strip() if isinstance(body.get("purpose"), str) else ""
    content = "" if node_type == "folder" else (body.get("content") if isinstance(body.get("content"), str) else "")
    sort_order = parse_sort_order(body.get("sort_order"))
    links = [] if node_type == "folder" else validate_links(body.get("videos"), body.get("papers"))
    reports = [] if node_type == "folder" else validate_reports(body.get("reports"))

    if parent_id is not None:
        _, by_id, _ = get_all_nodes_map(conn)
        parent = by_id.get(parent_id)
        if not parent:
            raise ApiError("Đầu mục cha không tồn tại.", 404)
        if parent["node_type"] != "folder":
            raise ApiError(
                "Đầu mục con chỉ có thể nằm trong một đầu mục khác."
                if node_type == "folder"
                else "Bài thực nghiệm chỉ có thể nằm trong đầu mục (thư mục) hoặc cấp cao nhất.",
                400,
            )
        if node_type == "folder" and parent["depth"] >= MAX_DEPTH:
            raise ApiError("Tối đa 5 tầng đầu mục con.", 400)

    cur = conn.execute(
        "INSERT INTO nodes (parent_id, node_type, category, title, purpose, content, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (parent_id, node_type, category, title, purpose, content, sort_order),
    )
    new_id = cur.lastrowid
    for l in links:
        conn.execute(
            "INSERT INTO node_links (node_id, kind, label, url, sort_order) VALUES (?, ?, ?, ?, ?)",
            (new_id, l["kind"], l["label"], l["url"], l["sort_order"]),
        )
    for r in reports:
        conn.execute(
            "INSERT INTO node_reports (node_id, label, url, sort_order) VALUES (?, ?, ?, ?)",
            (new_id, r["label"], r["url"], r["sort_order"]),
        )
    conn.commit()
    return get_node_detail(conn, new_id)


def update_node(conn: sqlite3.Connection, nid: int, body: dict) -> dict:
    _, by_id, children_map = get_all_nodes_map(conn)
    existing = by_id.get(nid)
    if not existing:
        raise ApiError("Không tìm thấy mục cần cập nhật.", 404)

    node_type = (
        parse_node_type(body.get("node_type"), existing["node_type"])
        if "node_type" in body
        else existing["node_type"]
    )
    title = body.get("title").strip() if isinstance(body.get("title"), str) else ""
    if not title:
        raise ApiError(
            "Tên đầu mục không được để trống."
            if node_type == "folder"
            else "Tên bài thực nghiệm không được để trống.",
            400,
        )

    parent_id = (
        parse_parent_id(body.get("parent_id")) if "parent_id" in body else existing["parent_id"]
    )
    category = (
        (body.get("category").strip()[:200] if isinstance(body.get("category"), str) else "")
        if "category" in body
        else (existing.get("category") or "")
    )
    purpose = body.get("purpose").strip() if isinstance(body.get("purpose"), str) else ""
    content = "" if node_type == "folder" else (body.get("content") if isinstance(body.get("content"), str) else "")
    sort_order = (
        parse_sort_order(body.get("sort_order"))
        if "sort_order" in body
        else existing["sort_order"]
    )
    links = [] if node_type == "folder" else validate_links(body.get("videos"), body.get("papers"))
    reports = [] if node_type == "folder" else validate_reports(body.get("reports"))

    if parent_id is not None:
        if parent_id == nid:
            raise ApiError("Không thể chọn chính mục này làm mục cha.", 400)
        parent = by_id.get(parent_id)
        if not parent:
            raise ApiError("Đầu mục cha không tồn tại.", 404)
        if is_descendant(parent_id, nid, children_map):
            raise ApiError("Không thể chuyển mục cha vào mục con của chính nó.", 400)
        if parent["node_type"] != "folder":
            is_legacy_unchanged = node_type == "article" and parent_id == existing["parent_id"]
            if not is_legacy_unchanged:
                raise ApiError(
                    "Đầu mục con chỉ có thể nằm trong một đầu mục khác."
                    if node_type == "folder"
                    else "Bài thực nghiệm chỉ có thể nằm trong đầu mục (thư mục) hoặc cấp cao nhất.",
                    400,
                )
        if node_type == "folder":
            folder_height = compute_folder_subtree_height(nid, children_map, by_id)
            if parent["depth"] + folder_height > MAX_DEPTH:
                raise ApiError(
                    f"Không thể di chuyển vì sẽ vượt quá {MAX_DEPTH} tầng đầu mục con.",
                    400,
                )

    conn.execute(
        """
        UPDATE nodes
        SET parent_id = ?, node_type = ?, category = ?, title = ?, purpose = ?, content = ?, sort_order = ?,
            updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
        WHERE id = ?
        """,
        (parent_id, node_type, category, title, purpose, content, sort_order, nid),
    )
    conn.execute("DELETE FROM node_links WHERE node_id = ?", (nid,))
    conn.execute("DELETE FROM node_reports WHERE node_id = ?", (nid,))
    for l in links:
        conn.execute(
            "INSERT INTO node_links (node_id, kind, label, url, sort_order) VALUES (?, ?, ?, ?, ?)",
            (nid, l["kind"], l["label"], l["url"], l["sort_order"]),
        )
    for r in reports:
        conn.execute(
            "INSERT INTO node_reports (node_id, label, url, sort_order) VALUES (?, ?, ?, ?)",
            (nid, r["label"], r["url"], r["sort_order"]),
        )
    conn.commit()
    return get_node_detail(conn, nid)


def delete_node(conn: sqlite3.Connection, nid: int) -> dict:
    _, by_id, children_map = get_all_nodes_map(conn)
    if nid not in by_id:
        raise ApiError("Không tìm thấy bài thực nghiệm.", 404)

    ids_to_delete = []
    queue = [nid]
    while queue:
        cur = queue.pop(0)
        ids_to_delete.append(cur)
        queue.extend(children_map.get(cur, []))

    placeholders = ", ".join("?" for _ in ids_to_delete)
    conn.execute(f"DELETE FROM node_reports WHERE node_id IN ({placeholders})", ids_to_delete)
    conn.execute(f"DELETE FROM node_links WHERE node_id IN ({placeholders})", ids_to_delete)
    conn.execute(f"DELETE FROM nodes WHERE id IN ({placeholders})", ids_to_delete)
    conn.commit()
    return {"ok": True, "deleted_ids": ids_to_delete}


class WebReportHandler(BaseHTTPRequestHandler):
    server_version = "WebReportPython/1.0"

    def log_message(self, format: str, *args) -> None:
        # Clean concise request logs
        print(f"[{self.log_date_time_string()}] {format % args}")

    def send_json(self, data: dict, status: int = 200, extra_headers: dict | None = None) -> None:
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(raw)

    def read_json_body(self) -> dict:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            raise ApiError("Content-Length không hợp lệ.", 400)
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except Exception:
            raise ApiError("Dữ liệu JSON không hợp lệ.", 400)
        if not isinstance(data, dict):
            raise ApiError("Dữ liệu JSON phải là object.", 400)
        return data

    def require_admin(self) -> dict | None:
        session = verify_session(self.headers.get("Cookie", ""))
        if not session["isAdmin"]:
            self.send_json(
                {"error": "Cần đăng nhập tài khoản Admin để thực hiện thao tác này."},
                401,
            )
            return None
        return session

    def do_GET(self) -> None:
        path = urlparse(self.path).path

        if path == "/api/auth/me":
            session = verify_session(self.headers.get("Cookie", ""))
            self.send_json(session)
            return

        if path == "/api/tree":
            conn = get_conn()
            try:
                nodes = get_tree(conn)
                self.send_json({"nodes": nodes})
            finally:
                conn.close()
            return

        m = re.fullmatch(r"/api/nodes/(\d+)", path)
        if m:
            nid = int(m.group(1))
            if nid <= 0:
                self.send_json({"error": "ID bài thực nghiệm không hợp lệ."}, 400)
                return
            conn = get_conn()
            try:
                node = get_node_detail(conn, nid)
                if not node:
                    self.send_json({"error": "Không tìm thấy bài thực nghiệm."}, 404)
                    return
                self.send_json({"node": node})
            finally:
                conn.close()
            return

        if path.startswith("/api/"):
            self.send_json({"error": "Không tìm thấy endpoint API."}, 404)
            return

        self.serve_static(path)

    def do_POST(self) -> None:
        path = urlparse(self.path).path

        if path == "/api/auth/login":
            if not (ADMIN_USER and ADMIN_PASS):
                self.send_json(
                    {
                        "error": "Chưa cấu hình tài khoản Admin (ADMIN_USER và ADMIN_PASS)."
                    },
                    503,
                )
                return
            try:
                body = self.read_json_body()
            except ApiError as err:
                self.send_json({"error": err.message}, err.status)
                return

            username = body.get("username").strip() if isinstance(body.get("username"), str) else ""
            password = body.get("password") if isinstance(body.get("password"), str) else ""
            if not username or not password:
                self.send_json(
                    {"error": "Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu."}, 400
                )
                return

            user_ok = hmac.compare_digest(username.encode("utf-8"), ADMIN_USER.encode("utf-8"))
            pass_ok = hmac.compare_digest(password.encode("utf-8"), ADMIN_PASS.encode("utf-8"))
            if not (user_ok and pass_ok):
                self.send_json({"error": "Sai tài khoản hoặc mật khẩu Admin."}, 401)
                return

            token = sign_session(ADMIN_USER, SESSION_SECRET)
            cookie_val = (
                f"{COOKIE_NAME}={token}; HttpOnly; SameSite=Lax; Path=/; "
                f"Max-Age={SESSION_TTL_SECONDS}"
            )
            self.send_json(
                {"ok": True, "username": ADMIN_USER},
                200,
                {"Set-Cookie": cookie_val},
            )
            return

        if path == "/api/auth/logout":
            cookie_val = f"{COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"
            self.send_json({"ok": True}, 200, {"Set-Cookie": cookie_val})
            return

        if path == "/api/nodes":
            if not self.require_admin():
                return
            try:
                body = self.read_json_body()
            except ApiError as err:
                self.send_json({"error": err.message}, err.status)
                return

            conn = get_conn()
            try:
                node = create_node(conn, body)
                self.send_json({"node": node}, 201)
            except ApiError as err:
                self.send_json({"error": err.message}, err.status)
            finally:
                conn.close()
            return

        self.send_json({"error": "Không tìm thấy endpoint API."}, 404)

    def do_PUT(self) -> None:
        path = urlparse(self.path).path
        m = re.fullmatch(r"/api/nodes/(\d+)", path)
        if not m:
            self.send_json({"error": "Không tìm thấy endpoint API."}, 404)
            return

        if not self.require_admin():
            return

        nid = int(m.group(1))
        if nid <= 0:
            self.send_json({"error": "ID bài thực nghiệm không hợp lệ."}, 400)
            return

        try:
            body = self.read_json_body()
        except ApiError as err:
            self.send_json({"error": err.message}, err.status)
            return

        conn = get_conn()
        try:
            node = update_node(conn, nid, body)
            self.send_json({"node": node}, 200)
        except ApiError as err:
            self.send_json({"error": err.message}, err.status)
        finally:
            conn.close()

    def do_DELETE(self) -> None:
        path = urlparse(self.path).path
        m = re.fullmatch(r"/api/nodes/(\d+)", path)
        if not m:
            self.send_json({"error": "Không tìm thấy endpoint API."}, 404)
            return

        if not self.require_admin():
            return

        nid = int(m.group(1))
        if nid <= 0:
            self.send_json({"error": "ID bài thực nghiệm không hợp lệ."}, 400)
            return

        conn = get_conn()
        try:
            result = delete_node(conn, nid)
            self.send_json(result, 200)
        except ApiError as err:
            self.send_json({"error": err.message}, err.status)
        finally:
            conn.close()

    def serve_static(self, req_path: str) -> None:
        rel = req_path.lstrip("/")
        if not rel:
            rel = "index.html"
        target = (PUBLIC_DIR / rel).resolve()
        public_root = PUBLIC_DIR.resolve()
        if target != public_root and public_root not in target.parents:
            self.send_error(403, "Forbidden")
            return
        if target.is_dir():
            target = target / "index.html"
        if not target.is_file():
            self.send_error(404, "Not Found")
            return

        ctype, _ = mimetypes.guess_type(str(target))
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype = f"{ctype}; charset=utf-8"

        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def main() -> None:
    init_db()
    server = ThreadingHTTPServer((HOST, PORT), WebReportHandler)
    print("=" * 60)
    print(f"Web Report Local Server đang chạy tại: http://{HOST}:{PORT}")
    print(f"SQLite DB: {DB_PATH}")
    print(f"Admin local: {ADMIN_USER} / {ADMIN_PASS}")
    print("Nhấn Ctrl+C để dừng server.")
    print("=" * 60)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nĐã dừng server.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
