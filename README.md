# Web Report — Kho Lưu Trữ Thực Nghiệm & Báo Cáo

Ứng dụng web gọn nhẹ (chi phí **0 đồng**, không cần `npm install`, không cần `pip install`, không cần bước build) để lưu trữ:
- **Mục lục phân cấp tối đa 5 tầng subtag** (cha → con) + tự động tạo mục lục tiêu đề bên trong từng bài viết.
- **Mục đích thử nghiệm** và **báo cáo chi tiết** hỗ trợ Markdown + công thức toán học **LaTeX** (KaTeX) kèm thanh chèn công thức nhanh và Live Preview.
- **Danh sách nhiều video Google Drive** (tự động nhúng xem trực tiếp) và **danh sách nhiều link bài báo**.
- **Phân quyền đơn giản**: Khách vào xem tự do; tài khoản **Admin** cấu hình qua Cloudflare Workers & Pages Settings mới có quyền Thêm / Sửa / Xóa.

---

## Cấu trúc thư mục

- `public/` — Giao diện tĩnh HTML, CSS, Vanilla JS (`index.html`, `styles.css`, `markdown.js`, `app.js`)
- `worker.js` & `wrangler.jsonc` — Entrypoint & cấu hình cho **Cloudflare Workers + Static Assets** (đã gắn sẵn D1 `cao_web_report` với binding `DB`)
- `functions/api/` — Bản tương thích Cloudflare Pages Functions (tuỳ chọn nếu deploy qua Pages)
- `lib/` — Logic xác thực cookie HMAC-SHA256 & truy vấn Cloudflare D1
- `schema.sql` — Cấu trúc bảng cho Cloudflare D1 và SQLite local
- `local_server.py` — Server chạy thử trên máy bằng **Python 3 thuần** (chỉ dùng thư viện chuẩn)

---

## 1. Chạy thử trên máy cá nhân (chỉ cần Python 3)

Không cần cài thêm bất kỳ thư viện nào:

```bash
python3 local_server.py
```

Mở trình duyệt tại: `http://127.0.0.1:8000`

- Tài khoản Admin mặc định khi chạy local: `admin` / `admin123` (có thể đổi bằng biến môi trường `ADMIN_USER`, `ADMIN_PASS`, `PORT`, `DB_PATH`).
- Dữ liệu local được lưu trong file `local_data.db` (đã nằm trong `.gitignore`).

---

## 2. Deploy miễn phí 0đ lên Cloudflare Workers + D1 (qua GitHub, không cần cài CLI)

### Bước 1: Tạo bảng trong Database Cloudflare D1 (`cao_web_report`)
1. Đăng nhập [Cloudflare Dashboard](https://dash.cloudflare.com/) → vào mục **Storage & Databases → D1 SQL Database**.
2. Chọn database **`cao_web_report`** (đã cấu hình sẵn trong `wrangler.jsonc`).
3. Mở tab **Console** → copy toàn bộ nội dung file `schema.sql` dán vào và bấm **Execute**.

### Bước 2: Đẩy code lên GitHub và Deploy bằng Workers
1. Push toàn bộ thư mục này lên repository GitHub của nhóm.
2. Trên Cloudflare Dashboard → vào **Workers & Pages** → bấm nút xanh **`+ Create application`** → chọn **`From Git repository`**.
3. Chọn repo GitHub vừa push *(nếu báo hết hạn kết nối GitHub, vào GitHub Settings → Applications → gỡ app Cloudflare rồi kết nối lại)*.
4. Không cần điền lệnh build phức tạp (Cloudflare tự đọc file `wrangler.jsonc`, tự phục vụ thư mục `public/` và gắn sẵn D1 `DB`). Bấm **Deploy**.

### Bước 3: Thêm tài khoản Admin trong Settings
1. Vào Worker `web-report` vừa deploy → tab **Settings → Variables and Secrets** (bấm **Add**):
   - `ADMIN_USER`: tên đăng nhập Admin bạn muốn (VD: `caolab_admin`).
   - `ADMIN_PASS`: mật khẩu Admin (chọn **Secret / Encrypt**).
   - `SESSION_SECRET`: *(tùy chọn)* chuỗi bí mật ngẫu nhiên bất kỳ dùng để ký cookie đăng nhập (chọn **Secret / Encrypt**).
2. Lưu lại (file `wrangler.jsonc` đã bật `"keep_vars": true` nên các biến bạn nhập trên Dashboard sẽ không bị xóa khi push code mới lên GitHub).

---

## 3. Lưu ý khi nhúng video Google Drive

- Dán link chia sẻ của Google Drive dạng:
  `https://drive.google.com/file/d/<FILE_ID>/view?usp=sharing`
- Trên Google Drive, nhớ bật quyền chia sẻ file video thành **"Anyone with the link" (Bất kỳ ai có đường liên kết - Người xem)** để khung video trên web có thể phát trực tiếp cho mọi người trong nhóm.
