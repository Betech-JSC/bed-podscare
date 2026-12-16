# HƯỚNG DẪN CẤU HÌNH TÊN MIỀN `fixo.com.vn` & WEBSOCKET REALTIME (LARAVEL REVERB)

Tài liệu này tổng hợp toàn bộ các bước cấu hình kết nối tên miền và hệ thống thời gian thực cho **PodsCare Repair OS**:
- **Frontend (Next.js 14/15 App Router)**: Triển khai trên **Vercel** (`https://fixo.com.vn` & `https://www.fixo.com.vn`).
- **Backend API (Laravel 11)** & **WebSocket (Laravel Reverb)**: Triển khai trên **VPS Long Vân** (`https://api.fixo.com.vn` & `wss://api.fixo.com.vn`).
- **Địa chỉ IP VPS**: `45.119.85.236`.

---

## 1. TẠI SAO PHẢI TÁCH SUBDOMAIN `api.fixo.com.vn`?
Hiện tại trên trang quản trị DNS Long Vân:
- `@` (A record) đang trỏ về `45.119.85.236`
- `www` (A record) đang trỏ về `45.119.85.236`

**Vấn đề:** Vercel và VPS là 2 hạ tầng máy chủ hoàn toàn độc lập:
1. Frontend Next.js nằm trên hạ tầng đám mây toàn cầu của Vercel (IP Anycast: `76.76.21.21`).
2. Backend Laravel và tiến trình WebSocket (Port 8080) nằm trên máy chủ VPS của bạn (`45.119.85.236`).

Nếu để cả `@` và `www` trỏ về VPS, người dùng khi vào `fixo.com.vn` sẽ chỉ gửi request đến VPS (báo lỗi Nginx 404/502), còn Vercel không bao giờ nhận được lượng truy cập!

**Giải pháp chuẩn doanh nghiệp:**
- `fixo.com.vn` và `www.fixo.com.vn` -> Trỏ về **Vercel**.
- `api.fixo.com.vn` -> Trỏ về **VPS** (`45.119.85.236`).

---

## 2. BƯỚC 1: CẤU HÌNH BẢN GHI DNS TRÊN LONG VÂN

Đăng nhập vào trang quản lý DNS của Long Vân và cập nhật bảng ghi chính xác như sau:

| Tên (Host / Name) | Loại bản ghi (Type) | Giá trị / Nội dung (Content / Points to) | TTL | Mục đích |
| :--- | :---: | :--- | :---: | :--- |
| `@` | **A** | `76.76.21.21` | 300 (hoặc mặc định) | Trỏ trang chính `fixo.com.vn` về Vercel |
| `www` | **CNAME** | `cname.vercel-dns.com` | 300 | Trỏ `www.fixo.com.vn` về Vercel (hoặc dùng Type A `76.76.21.21`) |
| `api` | **A** | `45.119.85.236` | 300 | Trỏ Backend API & WebSocket Reverb về VPS |

> **Lưu ý**: Sau khi lưu, DNS mất từ 1 đến 5 phút để phân giải trên toàn cầu.

---

## 3. BƯỚC 2: THÊM DOMAIN TRÊN VERCEL DASHBOARD

1. Đăng nhập vào [Vercel Dashboard](https://vercel.com/) -> Chọn Project PodsCare (`bed-podscare`).
2. Vào tab **Settings** -> **Domains**.
3. Thêm domain: `fixo.com.vn` -> Nhấn **Add**.
4. Vercel sẽ gợi ý thêm cả `www.fixo.com.vn` (Recommended: Redirect `www.fixo.com.vn` to `fixo.com.vn`) -> Chọn đồng ý.
5. Chờ vài phút để Vercel tự động kiểm tra bản ghi DNS và cấp phát chứng chỉ SSL miễn phí. Khi trạng thái hiện dấu tích xanh **Valid Configuration** là thành công.

---

## 4. BƯỚC 3: CẤU HÌNH NGINX & SSL CERTBOT TRÊN VPS (`45.119.85.236`)

SSH vào VPS của bạn:
```bash
ssh root@45.119.85.236
```

### 3.1. Cài đặt Certbot (nếu chưa có)
```bash
apt update
apt install -y nginx certbot python3-certbot-nginx supervisor
```

### 3.2. Cấp chứng chỉ SSL Let's Encrypt cho `api.fixo.com.vn`
Chỉ cần chạy 1 dòng lệnh duy nhất:
```bash
certbot certonly --nginx -d api.fixo.com.vn --non-interactive --agree-tos -m admin@fixo.com.vn
```
*(Thay `admin@fixo.com.vn` bằng email của bạn để nhận thông báo gia hạn SSL tự động).*

### 3.3. Áp dụng file cấu hình Nginx
Copy nội dung từ file `deploy/nginx/api.fixo.com.vn.conf` vào `/etc/nginx/sites-available/api.fixo.com.vn`:
```bash
nano /etc/nginx/sites-available/api.fixo.com.vn
```
Kích hoạt site và kiểm tra cú pháp Nginx:
```bash
ln -sf /etc/nginx/sites-available/api.fixo.com.vn /etc/nginx/sites-enabled/
nginx -t
systemctl reload nginx
```

---

## 5. BƯỚC 4: CẤU HÌNH & KHỞI CHẠY LARAVEL REVERB TRÊN VPS

Trong thư mục chứa source code backend trên VPS (`/var/www/bed-podscare/apps/api`):

### 4.1. Cài đặt thư viện Reverb
```bash
cd /var/www/bed-podscare/apps/api
composer require laravel/reverb
```

### 4.2. Cấu hình file `.env` trên VPS
Mở file `.env`:
```bash
nano .env
```
Đảm bảo các giá trị sau đã được cập nhật:
```env
APP_URL=https://api.fixo.com.vn

BROADCAST_CONNECTION=reverb

REVERB_APP_ID=podscare_app
REVERB_APP_KEY=podscare_reverb_key
REVERB_APP_SECRET=podscare_reverb_secret
REVERB_HOST="api.fixo.com.vn"
REVERB_PORT=443
REVERB_SCHEME=https

REVERB_SERVER_HOST=0.0.0.0
REVERB_SERVER_PORT=8080

CORS_ALLOWED_ORIGINS=https://fixo.com.vn,https://www.fixo.com.vn,https://app.fixo.com.vn,https://bed-podscare.vercel.app,http://localhost:3000,http://127.0.0.1:3000
```

> [!WARNING]
> **Bảo mật Production (Bắt buộc):** Không dùng giá trị mẫu `podscare_reverb_key` / `podscare_reverb_secret` trên môi trường thật. Hãy xoay vòng (rotate) `REVERB_APP_KEY` và `REVERB_APP_SECRET` sang chuỗi ngẫu nhiên mạnh (`openssl rand -hex 24`) trong `.env` trên VPS, sau đó cập nhật đồng bộ `NEXT_PUBLIC_REVERB_APP_KEY` trên Vercel và khởi động lại Reverb (`supervisorctl restart bed-podscare-reverb:*`).

Xóa cache cấu hình Laravel:
```bash
php artisan config:clear
php artisan cache:clear
```

### 4.3. Cấu hình Supervisor để Reverb và Queue Worker luôn chạy nền
> [!IMPORTANT]
> Laravel REST API **KHÔNG còn chạy bằng `php artisan serve` (cổng 8000)** nữa. API được Nginx phục vụ trực tiếp qua **PHP-FPM 8.3 + OPcache** (xem mục 5A bên dưới). File `deploy/supervisor/laravel-api.conf` chỉ được giữ lại với `autostart=false`, `autorestart=false` để rollback khẩn cấp.

Tạo file cấu hình Supervisor (copy từ `deploy/supervisor/`):
```bash
# 1. (Rollback-only) Laravel REST API dev server — ĐÃ TẮT, chỉ copy để supervisor biết trạng thái tắt
cp /var/www/bed-podscare/deploy/supervisor/laravel-api.conf /etc/supervisor/conf.d/laravel-api.conf

# 2. Cấu hình cho Reverb WebSocket (cổng 8080, khớp tên service bed-podscare-reverb trong ci-cd.yml) và Queue Worker
# Lưu ý: Queue Worker BẮT BUỘC có --queue=broadcast,default để không mất thông báo realtime!
cp /var/www/bed-podscare/deploy/supervisor/reverb.conf /etc/supervisor/conf.d/reverb.conf
```

Khởi động Supervisor:
```bash
supervisorctl reread
supervisorctl update
supervisorctl start bed-podscare-reverb:* laravel-worker:*
supervisorctl status
```
*Kết quả sẽ hiển thị `bed-podscare-reverb_00 RUNNING`, `laravel-worker_00 RUNNING`, `laravel-worker_01 RUNNING` và `laravel-api_00 STOPPED` (đúng kỳ vọng — API do PHP-FPM phục vụ).*

### 4.4. Cấu hình Cron cho Laravel Scheduler
Mở crontab của user `www-data`:
```bash
crontab -u www-data -e
```
Thêm dòng sau để chạy Laravel Scheduler mỗi phút:
```cron
* * * * * cd /var/www/bed-podscare/apps/api && /usr/bin/php8.3 artisan schedule:run >> /dev/null 2>&1
```

---

## 5A. BƯỚC 4A: PHP-FPM + OPCACHE + REDIS CHO PRODUCTION

Mục tiêu: Nginx gọi thẳng PHP-FPM 8.3 qua unix socket (`/var/run/php/php8.3-fpm.sock`, khớp với `.github/workflows/ci-cd.yml`), bật OPcache, dùng Redis cho cache / queue / session, tắt debug và hạ mức log.

### 5A.1. Cài đặt PHP-FPM, OPcache, Redis
```bash
apt update
apt install -y php8.3-fpm php8.3-opcache php8.3-redis redis-server
systemctl enable --now php8.3-fpm redis-server
redis-cli ping            # kỳ vọng: PONG
php8.3 -m | grep -i redis # kỳ vọng: redis
```
> [!NOTE]
> `redis-server` mặc định chỉ bind `127.0.0.1` — giữ nguyên, không mở cổng 6379 ra internet.

### 5A.2. Cấu hình OPcache production
Copy file mẫu `deploy/php/opcache-production.ini` (chỉ cho FPM, không cho CLI):
```bash
cp /var/www/bed-podscare/deploy/php/opcache-production.ini /etc/php/8.3/fpm/conf.d/99-opcache-production.ini
php-fpm8.3 -t             # kiểm tra cấu hình FPM
systemctl reload php8.3-fpm
php-fpm8.3 -i | grep -E 'opcache.enable =>|upload_max_filesize|post_max_size'
# kỳ vọng: opcache.enable => On, upload_max_filesize => 12M, post_max_size => 50M
```
File này cũng đặt giới hạn upload cho FPM (mặc định Ubuntu chỉ `2M`/`8M`, không đủ cho ảnh tiếp nhận tối đa 10 MB):
```ini
upload_max_filesize=12M
post_max_size=50M   ; khớp client_max_body_size 50M của Nginx
```
> [!TIP]
> Dashboard gọi 10–16 request song song, nên tăng `pm.max_children` trong `/etc/php/8.3/fpm/pool.d/www.conf` (mặc định 5) cho phù hợp RAM, ví dụ `pm = dynamic`, `pm.max_children = 20`, `pm.start_servers = 4`, `pm.min_spare_servers = 2`, `pm.max_spare_servers = 6` (mỗi worker Laravel ~40–60 MB RAM). Sau đó chạy `php-fpm8.3 -t && systemctl reload php8.3-fpm`.

Các giá trị OPcache chính:
```ini
opcache.enable=1
opcache.memory_consumption=256
opcache.interned_strings_buffer=32
opcache.max_accelerated_files=20000
opcache.validate_timestamps=0
```
> [!WARNING]
> `opcache.validate_timestamps=0` → PHP **không tự nhận code mới**. Mỗi lần deploy BẮT BUỘC `systemctl reload php8.3-fpm` (CI/CD đã làm bước này sau `php artisan optimize`). Nếu deploy tay mà quên reload, API sẽ tiếp tục chạy code cũ.

### 5A.3. Cập nhật `.env` production
> [!CAUTION]
> **BẮT BUỘC cài đặt và kiểm tra thành công `php8.3-redis` + `redis-server` ở mục 5A.1 (`redis-cli ping` → `PONG` và `php8.3 -m | grep -i redis` → `redis`) TRƯỚC KHI đổi `CACHE_STORE`/`QUEUE_CONNECTION`/`SESSION_DRIVER` sang `redis` trong `.env`.**

Trong `/var/www/bed-podscare/apps/api/.env`:
```env
APP_ENV=production
APP_DEBUG=false
APP_URL=https://api.fixo.com.vn
LOG_LEVEL=warning

CACHE_STORE=redis
QUEUE_CONNECTION=redis
SESSION_DRIVER=redis

REDIS_CLIENT=phpredis
REDIS_HOST=127.0.0.1
REDIS_PASSWORD=null
REDIS_PORT=6379
```
> [!CAUTION]
> Trước khi đổi `QUEUE_CONNECTION` từ `database` sang `redis`, hãy xử lý hết job còn tồn trong bảng `jobs` (worker sau khi đổi chỉ đọc Redis):
> `sudo -u www-data php8.3 artisan queue:work database --stop-when-empty`
> Đổi `SESSION_DRIVER` sẽ làm các session cũ (nếu có) hết hiệu lực; cache sẽ được làm nóng lại từ đầu.

### 5A.4. Quy trình chuyển đổi an toàn trên VPS (từ `php artisan serve` sang PHP-FPM)
```bash
cd /var/www/bed-podscare/apps/api

# 1. Build cache cấu hình/route/view/event với .env mới
sudo -u www-data php8.3 artisan optimize:clear
sudo -u www-data php8.3 artisan optimize

# 2. Áp dụng Nginx mới (root apps/api/public + fastcgi_pass php8.3-fpm.sock)
cp /var/www/bed-podscare/deploy/nginx/api.fixo.com.vn.conf /etc/nginx/sites-available/api.fixo.com.vn
nginx -t                  # PHẢI báo "syntax is ok" + "test is successful" trước khi reload

# 3. Reload PHP-FPM (nạp OPcache + code mới) rồi Nginx
systemctl reload php8.3-fpm
systemctl reload nginx

# 4. Dừng dev server cũ (giải phóng cổng 8000) và nạp cấu hình supervisor mới
supervisorctl stop laravel-api:*
cp /var/www/bed-podscare/deploy/supervisor/laravel-api.conf /etc/supervisor/conf.d/laravel-api.conf
supervisorctl reread && supervisorctl update

# 5. Khởi động lại queue worker để đọc QUEUE_CONNECTION=redis
sudo -u www-data php8.3 artisan queue:restart

# 6. Kiểm tra
curl -fsSI https://api.fixo.com.vn/up            # kỳ vọng HTTP 200
ss -ltnp | grep ':8000' || echo "port 8000 free" # kỳ vọng: port 8000 free
php8.3 -r 'var_dump(function_exists("opcache_get_status"));'
tail -n 50 /var/log/nginx/api.fixo.com.vn.error.log
```

**Rollback khẩn cấp** (nếu PHP-FPM lỗi): bỏ comment `upstream laravel_api` trong file Nginx và thay `location /` bằng `proxy_pass http://laravel_api;`, đặt `autostart=true` / `autorestart=true` trong `laravel-api.conf`, sau đó `supervisorctl reread && supervisorctl update && supervisorctl start laravel-api:*`, `nginx -t && systemctl reload nginx`.

### 5A.5. Checklist Cutover Bắt Buộc Khi Deploy Bản Phát Hành Có Breaking Contract / Migration C
Khi deploy các bản có thay đổi schema (như thêm cột `tenant_id` trên `warranties`/`inventory_transactions`) hoặc thay đổi contract FE↔BE đồng bộ, **BẮT BUỘC** thực hiện theo đúng trình tự sau để tránh HTTP 500 hoặc lệch FE/BE:

```bash
cd /var/www/bed-podscare/apps/api

# 0. Tiền kiểm Redis trước khi đổi .env sang redis
redis-cli ping && php8.3 -m | grep -i redis

# 1. Đưa API vào chế độ bảo trì ngắn (ngăn request ghi trong cửa sổ migrate)
sudo -u www-data php8.3 artisan down --retry=60

# 2. Kéo code mới & cài dependencies
composer install --no-dev --optimize-autoloader --no-interaction

# 3. Chạy migrations (Migration C backfill chunk 5.000 dòng trước khi tạo secondary index)
sudo -u www-data php8.3 artisan migrate --force

# 4. Nạp lại cấu hình/route/cache & xóa cache cũ (tránh deserialize model/payload cũ)
sudo -u www-data php8.3 artisan optimize:clear
sudo -u www-data php8.3 artisan optimize
sudo -u www-data php8.3 artisan cache:clear

# 5. Reload PHP-FPM (bắt buộc vì opcache.validate_timestamps=0) & restart workers
systemctl reload php8.3-fpm
sudo -u www-data php8.3 artisan queue:restart
supervisorctl restart bed-podscare-reverb:* || true

# 6. Xác nhận Vercel FE build bản tương ứng đã Ready trên https://fixo.com.vn
# 7. Mở lại API
sudo -u www-data php8.3 artisan up

# 8. Smoke check nhanh
curl -fsSI https://api.fixo.com.vn/up
supervisorctl status
```

---

## 6. BƯỚC 5: CẬP NHẬT BIẾN MÔI TRƯỜNG TRÊN VERCEL

Vào **Vercel Dashboard** -> Chọn project -> **Settings** -> **Environment Variables**, thêm/cập nhật các biến:

1. `NEXT_PUBLIC_API_URL` = `https://api.fixo.com.vn`
2. `NEXT_PUBLIC_REVERB_APP_KEY` = `podscare_reverb_key`
3. `NEXT_PUBLIC_REVERB_HOST` = `api.fixo.com.vn`
4. `NEXT_PUBLIC_REVERB_PORT` = `443`
5. `NEXT_PUBLIC_REVERB_SCHEME` = `https`

Sau đó vào tab **Deployments** -> Bấm vào lần deploy gần nhất -> Chọn **Redeploy** (hoặc push commit mới lên Git) để Vercel build lại với các biến môi trường mới.

---

## 7. BƯỚC 6: KIỂM TRA KẾT NỐI REALTIME (VERIFICATION)

1. Mở trình duyệt truy cập: `https://fixo.com.vn`.
2. Bấm phím `F12` mở DevTools -> Chuyển sang tab **Network** -> Lọc theo **WS** (WebSocket).
3. Bạn sẽ thấy 1 kết nối WebSocket thành công:
   - URL: `wss://api.fixo.com.vn/app/podscare_reverb_key?...`
   - Status: `101 Switching Protocols`.
   - Frames: Thấy các gói tin `{"event":"pusher:connection_established",...}` và định kỳ `{"event":"pusher:ping"}` -> `{"event":"pusher:pong"}`.
4. Thử tạo đơn hàng mới hoặc chuyển trạng thái đơn hàng trên một tab khác -> Ngay lập tức chuông "ting ting" vang lên và quả chuông góc phải sáng đèn thông báo!
