# apps/api: Worker API (Hono + D1)

Mã của Worker `game-master`. Worker này phục vụ cả `game.kokoroou.com`: file tĩnh từ `apps/web/dist` (Workers Static Assets)
và `/api/*` bằng Hono (`run_worker_first`). Cùng origin nên không cần CORS.
Chức năng GĐ0: đăng nhập Google, phiên, nhận và đọc ván, bảng xếp hạng (chưa có dữ liệu).

| Route | Mô tả |
| --- | --- |
| `GET /api/auth/google/login` | Đặt cookie `state` + PKCE verifier (HttpOnly, 10 phút) rồi chuyển hướng tới nhà cung cấp |
| `GET /api/auth/google/callback` | Kiểm `state`, đổi code, tạo hoặc tìm tài khoản, tạo phiên, chuyển về `${APP_ORIGIN}/play` |
| `POST /api/auth/logout` | Xoá phiên và cookie `gm_session` |
| `GET /api/me` | `{ user: { id, displayName, avatarUrl, providers } \| null }` |
| `POST /api/games` | Cần đăng nhập; nhận `GameRecord` (tuỳ chọn `seats: [{ userId, botLevel }]`, người gửi phải ngồi một ghế). Lưu với `verified=0, ranked=0`; khi `verified=1` thì gọi `applyRatingsForGame` |
| `GET /api/games/:id` | Đọc một ván |
| `GET /api/ratings/:gameId` | Bảng xếp hạng, `?limit=` (≤100) `&offset=`; xếp theo `mu - 3·sigma` |
| `GET /api/ratings/:gameId/me` | Hạng của người đăng nhập (`rating: null` nếu chưa có) |

Lỗi luôn có dạng `{ "error": { "code", "message" } }`. Mọi `POST` phải có header `Origin` đúng bằng `APP_ORIGIN` (chống CSRF).

Quy tắc tài khoản: phiên là token ngẫu nhiên 32 byte trong cookie `gm_session` (`HttpOnly; Secure; SameSite=Lax`), D1 chỉ lưu
SHA-256 của token, hạn 30 ngày và gia hạn trượt. Hiện chỉ có Google (đăng nhập GitHub đã bỏ ngày
2026-12-19). Mã vẫn tách nhà cung cấp sau interface `OAuthProvider` và có sẵn logic liên kết nhiều nhà cung cấp vào một người
dùng, để thêm lại nhà cung cấp khác mà không đổi schema.

## Chạy cục bộ

```sh
cd apps/api
npm ci
cp .dev.vars.example .dev.vars            # điền client id/secret thật của app OAuth dev
npx wrangler d1 migrations apply game-master --local
(cd ../web && npm ci && npm run build)   # wrangler cần ../web/dist tồn tại
npm run dev                               # http://localhost:8787
```

Web dev server (cổng 4321) proxy `/api` sang 8787 nên cookie vẫn cùng origin. Khi chạy cục bộ (`APP_ORIGIN` bắt đầu bằng
`http://localhost`), cookie phiên không có cờ `Secure` và `redirect_uri` lấy theo cổng Worker đang chạy (8787).

Kiểm tra (CI chạy đúng các lệnh này): `npm run check && npm test`. Test chạy trong miniflare với D1 đã áp migration, và dùng
nhà cung cấp OAuth giả; không bao giờ gọi Google thật.

## Tạo OAuth client Google

**Google:** Google Cloud Console, API & Services, OAuth consent screen (cấu hình màn hình đồng ý, scope `openid`, `profile`,
`email`), rồi Credentials, Create credentials, OAuth client ID, loại **Web application**. Authorized redirect URIs:
- `https://game.kokoroou.com/api/auth/google/callback`
- `http://localhost:8787/api/auth/google/callback`

## Triển khai

```sh
cd apps/api
(cd ../web && npm ci && npm run build)   # Worker cần ../web/dist
npx wrangler d1 create game-master        # chép database_id in ra vào wrangler.toml
npx wrangler d1 migrations apply game-master --remote
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npm run deploy
```

Thường không cần chạy tay: workflow `deploy` làm đủ các bước trên khi merge vào `main`. `game.kokoroou.com` là custom domain
của Worker (`custom_domain = true`), wrangler tự tạo bản ghi DNS và chứng chỉ; không được có sẵn bản ghi DNS khác cho `game`.
Secrets không bao giờ được commit; `.dev.vars` đã bị gitignore.

## Xếp hạng

- 2 người: Elo, khởi điểm 1500, K = 32 cho 30 ván đầu rồi 16, hoà = 0,5 (`src/ratings/elo.ts`).
- Từ 3 người: Weng-Lin Plackett-Luce (Weng & Lin 2011, Alg. 4), mu = 25, sigma = 25/3, beta = sigma/2, kappa = 1e-4;
  hạng theo `result.returns`, hoà chung hạng; điểm hiển thị `mu - 3·sigma` (`src/ratings/weng-lin.ts`).
- Chỉ ván `verified = 1`, mọi ghế là người dùng thật khác nhau mới tính hạng; idempotent nhờ `UNIQUE (game_pk, user_id)` trên
  `rating_events` (lịch sử đủ để tính lại). Một `game_id` không trộn Elo và Weng-Lin (ván lệch số người bị bỏ qua).

## Còn lại cho GĐ1

`verifyRecord()` trong `src/verify.ts` hiện là stub (mọi ván `verified=0`). GĐ1: phát lại ván bằng engine Rust biên dịch sang
WASM trước khi ghi, rồi mới bật `ranked` và cập nhật `ratings`.
