# Web Report — Kho Lưu Trữ Thực Nghiệm & Báo Cáo

Ứng dụng web gọn nhẹ (chi phí **0 đồng**, không cần `npm install`, không cần `pip install`, không cần bước build) để lưu trữ:
- **Mục lục phân cấp tối đa 5 tầng subtag** (cha → con) + tự động tạo mục lục tiêu đề bên trong từng bài viết.
- **Mục đích thử nghiệm** và **báo cáo chi tiết** hỗ trợ Markdown + công thức toán học **LaTeX** (KaTeX) kèm thanh chèn công thức nhanh và Live Preview.
- **Danh sách nhiều video Google Drive** (tự động nhúng xem trực tiếp) và **danh sách nhiều link bài báo**.
- **Phân quyền đơn giản**: Khách vào xem tự do; tài khoản **Admin** cấu hình qua Cloudflare Workers & Pages Settings mới có quyền Thêm / Sửa / Xóa.

---

## Cấu trúc thư mục

- `public/` — Giao diện tĩnh HTML, CSS, Vanilla JS (`index.html`, `styles.css`, `markdown.js`, `app.js`)
- `functions/api/` — Backend Cloudflare Pages Functions (ESM JavaScript)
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

## 2. Deploy miễn phí 0đ lên Cloudflare Pages + D1 (qua GitHub, không cần cài CLI)

### Bước 1: Tạo Database Cloudflare D1
1. Đăng nhập [Cloudflare Dashboard](https://dash.cloudflare.com/) → vào mục **Storage & Databases → D1 SQL Database**.
2. Bấm **Create**, đặt tên database (ví dụ `web-report-db`).
3. Vào database vừa tạo → mở tab **Console** → copy toàn bộ nội dung file `schema.sql` dán vào và bấm **Execute**.

### Bước 2: Đẩy code lên GitHub và tạo Cloudflare Pages
1. Push toàn bộ thư mục này lên một repository GitHub (Public hoặc Private đều được).
2. Trên Cloudflare Dashboard → vào **Workers & Pages → Create → Pages → Connect to Git**.
3. Chọn repo vừa push, cấu hình Build như sau:
   - **Framework preset:** `None`
   - **Build command:** *(để trống)*
   - **Build output directory:** `public`
4. Bấm **Save and Deploy**.

### Bước 3: Gắn D1 Database & Tài khoản Admin trong Settings
Vào project Pages vừa tạo → tab **Settings**:

1. **Bindings (Variables and Secrets / Functions):**
   - Chọn **Add → D1 database**.
   - **Variable name:** `DB` *(bắt buộc đúng tên `DB`)*.
   - **D1 database:** chọn `web-report-db` vừa tạo ở Bước 1.

2. **Environment variables** (áp dụng cho cả Production và Preview nếu cần):
   - `ADMIN_USER`: tên đăng nhập Admin bạn muốn (VD: `caolab_admin`).
   - `ADMIN_PASS`: mật khẩu Admin (nên chọn **Encrypt / Secret**).
   - `SESSION_SECRET`: chuỗi bí mật ngẫu nhiên bất kỳ dùng để ký cookie đăng nhập (nên chọn **Encrypt / Secret**).

3. Vào tab **Deployments** → bấm **Retry deployment** (hoặc push 1 commit mới) để cấu hình Settings có hiệu lực.

---

## 3. Lưu ý khi nhúng video Google Drive

- Dán link chia sẻ của Google Drive dạng:
  `https://drive.google.com/file/d/<FILE_ID>/view?usp=sharing`
- Trên Google Drive, nhớ bật quyền chia sẻ file video thành **"Anyone with the link" (Bất kỳ ai có đường liên kết - Người xem)** để khung video trên web có thể phát trực tiếp cho mọi người trong nhóm.
