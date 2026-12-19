# apps/api: Worker API (Hono + D1)

Cloudflare Worker phục vụ `game.kokoroou.com/api/*` cùng origin với web (Cloudflare Pages), nên không cần CORS.
Chức năng GĐ0: đăng nhập Google/GitHub, phiên, nhận và đọc ván, bảng xếp hạng (chưa có dữ liệu).

| Route | Mô tả |
| --- | --- |
| `GET /api/auth/{google\|github}/login` | Đặt cookie `state` + PKCE verifier (HttpOnly, 10 phút) rồi chuyển hướng tới nhà cung cấp |
| `GET /api/auth/{google\|github}/callback` | Kiểm `state`, đổi code, tạo/liên kết tài khoản, tạo phiên, chuyển về `${APP_ORIGIN}/play` |
| `POST /api/auth/logout` | Xoá phiên và cookie `gm_session` |
| `GET /api/me` | `{ user: { id, displayName, avatarUrl, providers } \| null }` |
| `POST /api/games` | Cần đăng nhập; nhận `GameRecord`, lưu với `verified=0, ranked=0` |
| `GET /api/games/:id` | Đọc một ván |
| `GET /api/ratings/:gameId` | Top N xếp hạng (hiện rỗng) |

Lỗi luôn có dạng `{ "error": { "code", "message" } }`. Mọi `POST` phải có header `Origin` đúng bằng `APP_ORIGIN` (chống CSRF).

Quy tắc tài khoản: phiên là token ngẫu nhiên 32 byte trong cookie `gm_session` (`HttpOnly; Secure; SameSite=Lax`), D1 chỉ lưu
SHA-256 của token, hạn 30 ngày và gia hạn trượt. Khi đang đăng nhập mà callback của nhà cung cấp khác tới thì tài khoản đó
được liên kết vào cùng người dùng. Khi chưa đăng nhập, hai nhà cung cấp cùng email vẫn là hai người dùng riêng (không tự gộp
theo email để tránh chiếm tài khoản bằng email chưa xác minh).

## Chạy cục bộ

```sh
cd apps/api
npm ci
cp .dev.vars.example .dev.vars            # điền client id/secret thật của app OAuth dev
npx wrangler d1 migrations apply game-master --local
npm run dev                               # http://localhost:8787
```

Web dev server (cổng 4321) proxy `/api` sang 8787 nên cookie vẫn cùng origin. Khi chạy cục bộ (`APP_ORIGIN` bắt đầu bằng
`http://localhost`), cookie phiên không có cờ `Secure` và `redirect_uri` lấy theo cổng Worker đang chạy (8787).

Kiểm tra (CI chạy đúng các lệnh này): `npm run check && npm test`. Test chạy trong miniflare với D1 đã áp migration, và dùng
nhà cung cấp OAuth giả; không bao giờ gọi Google/GitHub thật.

## Tạo OAuth app

**Google:** Google Cloud Console, API & Services, OAuth consent screen (cấu hình màn hình đồng ý, scope `openid`, `profile`,
`email`), rồi Credentials, Create credentials, OAuth client ID, loại **Web application**. Authorized redirect URIs:
- `https://game.kokoroou.com/api/auth/google/callback`
- `http://localhost:8787/api/auth/google/callback`

**GitHub:** Settings, Developer settings, OAuth Apps, New OAuth App. Authorization callback URL
`https://game.kokoroou.com/api/auth/github/callback`. GitHub chỉ cho một callback mỗi app, nên tạo app thứ hai cho dev với
callback `http://localhost:8787/api/auth/github/callback` và dùng client id/secret của app đó trong `.dev.vars`.

## Triển khai

```sh
cd apps/api
npx wrangler d1 create game-master        # chép database_id in ra vào wrangler.toml
npx wrangler d1 migrations apply game-master --remote
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
npm run deploy
```

Route `game.kokoroou.com/api/*` thuộc zone `kokoroou.com` nên Worker nhận mọi request `/api/*`; phần còn lại của
`game.kokoroou.com` do Cloudflare Pages phục vụ. Cần có bản ghi DNS (proxied) cho `game` trên zone và đã gắn domain đó vào
project Pages. Secrets không bao giờ được commit; `.dev.vars` đã bị gitignore.

## Còn lại cho GĐ1

`verifyRecord()` trong `src/verify.ts` hiện là stub (mọi ván `verified=0`). GĐ1: phát lại ván bằng engine Rust biên dịch sang
WASM trước khi ghi, rồi mới bật `ranked` và cập nhật `ratings`.
