# apps/api: Worker API (Hono + D1)

Mã của Worker `game-master`. Worker này phục vụ cả `game.kokoroou.com`: file tĩnh từ `apps/web/dist` (Workers Static Assets)
và `/api/*` bằng Hono (`run_worker_first`). Cùng origin nên không cần CORS.
Chức năng: đăng nhập Google, phiên, nhận ván và phát lại bằng engine Rust (WASM) trước khi ghi, chơi người với người
không đồng bộ (mỗi nước một request), bảng xếp hạng Elo / Weng-Lin.

| Route | Mô tả |
| --- | --- |
| `GET /api/auth/methods` | Các cách đăng nhập đang bật: `{ methods: [{ id: "google", kind: "oauth", label }] }` |
| `GET /api/auth/google/login?next=/play` | Đặt cookie `state` + PKCE verifier + `next` (HttpOnly, 10 phút) rồi chuyển hướng tới nhà cung cấp |
| `GET /api/auth/google/callback` | Kiểm `state`, đổi code. Tài khoản đã có → tạo phiên, chuyển về `next` (mặc định `/play`). Lần đầu → hồ sơ chờ + cookie `gm_signup`, chuyển về `/login?step=signup`. Lỗi → `/login?auth_error=<mã>` |
| `GET /api/auth/signup` | Hồ sơ chờ: `{ signup: { provider, displayName, avatarUrl, email, suggestedHandle, expiresAt } }`; 404 `no_pending_signup` |
| `POST /api/auth/signup` | `{ displayName, handle? }` → tạo người dùng + liên kết nhà cung cấp + phiên; `201 { user, next }`. Lỗi: `bad_display_name`, `bad_handle`, `reserved_handle` (422), `handle_taken` (409) |
| `DELETE /api/auth/signup` | Huỷ bước tạo tài khoản |
| `POST /api/auth/logout` | Xoá phiên và cookie `gm_session` |
| `GET /api/me` | `{ user: { id, displayName, handle, avatarUrl, providers } \| null }` |
| `PATCH /api/me` | Cần đăng nhập; `{ displayName?, handle? }` (`handle: null` để bỏ) |
| `DELETE /api/me` `{ "confirm": tên hiển thị }` | Tự xoá hẳn tài khoản (xem "Xoá tài khoản"). Tài khoản bị khoá → không đăng nhập được nên `401`; admin → `409 cannot_delete_admin`; sai tên → `422 confirm_mismatch` |
| `GET /api/me/stats` | Cần đăng nhập; thống kê của tôi đọc từ sổ kết quả: `{ games, verifiedGames, vsBot, byGame }` (ván đã xong, kể cả ván đã hết hạn lịch sử; thắng/thua/hoà chỉ tính ván mọi ghế khác là bot) |
| `GET /api/me/handle-available?handle=` | `{ available, reason, message }` |
| `GET /api/me/sessions` | Cần đăng nhập; phiên còn hạn của tôi `{ sessions: [{ id, createdAt, expiresAt, current }] }`. `id` là mã ngẫu nhiên riêng (migration `0010`), không phải token hay mã băm |
| `DELETE /api/me/sessions/:id`, `DELETE /api/me/sessions` | Đăng xuất một phiên khác (`204`; phiên đang dùng → `409 current_session`) / mọi phiên khác (`{ signedOut }`) |
| `POST /api/me/export` | Cần đăng nhập; tệp JSON dữ liệu của tôi: hồ sơ, tài khoản liên kết, phiên, điểm xếp hạng, ván đã lưu, ván tự ghi và trận (mỗi loại tối đa 500, mới nhất; phần bị cắt ghi ở `truncated`), thông tin khoá API (không có khoá), mức dùng API. Không có id, tên hay email người chơi khác |
| `POST /api/games` | Cần đăng nhập; nhận `GameRecord` (tuỳ chọn `preset`, `params`, `seats: [{ userId, botLevel }]`, người gửi phải ngồi một ghế). Phát lại bằng WASM: hợp lệ → lưu `verified=1`; sai → 422. Luôn `ranked=0` (xem "Xếp hạng") |
| `GET /api/games/:id` | Đọc một ván (kèm `preset`, `params`) |
| `POST /api/matches` | Cần đăng nhập; tạo ván người với người, người tạo ngồi ghế 0, nhận mã mời |
| `POST /api/matches/:id/join` | Cần đăng nhập; `{ inviteCode }`, ngồi ghế trống nhỏ nhất; đủ người thì ván bắt đầu |
| `GET /api/matches/:id` | Trạng thái ván (không có seed); `legalMoves` khi tới lượt người xem |
| `POST /api/matches/:id/moves` | Cần đăng nhập; `{ move, expectedMoveCount }`; engine kiểm nước, máy chủ gieo xúc xắc |
| `GET /api/matches?mine=1` | Các ván mình đang ngồi (50 ván cập nhật gần nhất) |
| `GET /api/ratings/:gameId` | Bảng xếp hạng, `?limit=` (≤100) `&offset=`; xếp theo `mu - 3·sigma` |
| `GET /api/ratings/:gameId/me` | Hạng của người đăng nhập (`rating: null` nếu chưa có) |
| `GET /api/archive` | Cần đăng nhập; ván mình đã lưu còn hạn (lưu dạng ký hiệu GMN1, [ADR 0005](../../docs/adr/0005-game-notation.md)) |
| `POST /api/archive` | Lưu ván (web tự gọi); engine kiểm rồi ghi GMN1 gọn; hết hạn sau 7 ngày, tối đa 200 ván còn hạn/người (xem "Ván đã lưu"); ván đã xong còn vào sổ kết quả |
| `POST /api/archive/import` | Body là tệp `.gmn` (≤ 64 KB); engine kiểm, lưu bản ghi mới 7 ngày; `?save=0` chỉ kiểm và trả record |
| `GET /api/archive/:id`, `GET /api/archive/:id/export` | Chi tiết + GameRecord; tải tệp `.gmn` dễ đọc (ghi xúc xắc, tên ghế) |
| `PATCH /api/archive/:id`, `DELETE /api/archive/:id` | `{ favorite }` (không kéo dài hạn) / xoá |
| `GET /api/me/api-keys`, `POST`, `PATCH`/`DELETE /api/me/api-keys/:id` | Cần đăng nhập; khoá API của tôi (tối đa 5). Khoá đầy đủ chỉ trả một lần lúc tạo, D1 chỉ lưu SHA-256. `PATCH` đổi tên; `lastUsedAt` là lần gọi `/api/v1` gần nhất (ghi không dày hơn mỗi phút, migration `0008`) |
| `GET /api/me/api-usage` | Cần đăng nhập; hạn mức ngày (riêng nếu admin đã đặt), mốc tính lại và lần gọi, credit đã dùng của 7 ngày UTC gần nhất (hôm nay đứng đầu) |
| `GET /api/me/api-sessions`, `DELETE /api/me/api-sessions/:id` | Cần đăng nhập; phiên ván API còn hạn của tôi và xoá phiên. Không tính vào hạn mức lần gọi |
| `/api/studio/*` | Cần đăng nhập; luật bằng lời thành Rule Spec và hàng đợi đánh giá cân bằng (xem "Studio") |
| `/api/v1/*` | API tích hợp cho ứng dụng bên ngoài, xác thực bằng khoá API (xem "API tích hợp") |

Lỗi luôn có dạng `{ "error": { "code", "message" } }`. Mọi `POST` phải có header `Origin` đúng bằng `APP_ORIGIN` (chống CSRF),
trừ `/api/v1/*` (không đọc cookie).
Request ghi bị giới hạn tần suất (xem "Giới hạn tần suất").

Quy tắc tài khoản: phiên là token ngẫu nhiên 32 byte trong cookie `gm_session` (`HttpOnly; Secure; SameSite=Lax`), D1 chỉ lưu
SHA-256 của token, hạn 30 ngày và gia hạn trượt. Hiện chỉ có Google. Mã tách nhà cung cấp sau interface `OAuthProvider` và có sẵn logic liên kết nhiều nhà cung cấp vào một người
dùng, để thêm nhà cung cấp khác mà không đổi schema.

**Tạo tài khoản (migration `0004`):** đăng nhập lần đầu không tự tạo người dùng. Hồ sơ đã xác thực được giữ trong
`pending_signups` (30 phút, D1 chỉ lưu SHA-256 của token trong cookie `gm_signup`), người chơi chọn tên hiển thị
(1–40 ký tự) và handle tuỳ chọn (`[a-z0-9_]{3,20}`, duy nhất, chặn tên dành riêng) ở `/login?step=signup`, rồi
`POST /api/auth/signup` tạo người dùng, liên kết và phiên trong một batch. Không gộp tài khoản theo email.

**Đăng nhập bằng email (chưa cài):** interface `EmailSender`/`EmailLoginProvider` và luồng dự kiến (magic link + mã
6 số gửi qua Resend, `RESEND_API_KEY` là secret) ghi ở `src/email-login.ts`. Khi cài, kết quả xác thực đi chung bước
tạo tài khoản ở trên (`pending_signups.provider = "email"`).

## Dữ liệu đấu bot (R2)

Binding `BOT_DATA` do workflow deploy thêm; chạy cục bộ không có nó thì dữ liệu đấu bot ghi vào D1 (muốn thử R2 thì thêm
khối `[[r2_buckets]]` ghi trong `wrangler.toml`).

## Chạy cục bộ

```sh
cd apps/api
npm ci
cp .dev.vars.example .dev.vars            # điền client id/secret thật của app OAuth dev
npx wrangler d1 migrations apply entertainment --local
npx wrangler login                        # binding Workers AI luôn gọi Cloudflare; không dùng Studio thì xoá `[ai]` cục bộ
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
npx wrangler d1 create entertainment        # chép database_id in ra vào wrangler.toml
npx wrangler d1 migrations apply entertainment --remote
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put ADMIN_EMAILS      # ví dụ: a@gmail.com,b@gmail.com
npm run deploy
```

Thường không cần chạy tay: workflow `deploy` làm đủ các bước trên khi merge vào `main`. `game.kokoroou.com` là custom domain
của Worker (`custom_domain = true`), wrangler tự tạo bản ghi DNS và chứng chỉ; không được có sẵn bản ghi DNS khác cho `game`.
Secrets không bao giờ được commit; `.dev.vars` đã bị gitignore.

## Quản trị (`/api/admin/*`)

Quyền admin không lưu trong D1: người dùng là admin khi một email **đã xác minh** trong `oauth_accounts` nằm trong secret
`ADMIN_EMAILS` (phân tách bằng dấu phẩy, cắt khoảng trắng, không phân biệt hoa thường). Mọi route `/api/admin/*` kiểm tra ở
server: chưa đăng nhập → `401`, không phải admin → `403`. Thiếu `ADMIN_EMAILS` thì không ai vào được.

| Route | Việc |
| --- | --- |
| `GET /api/admin/me` | Kiểm tra quyền (trang `/admin` gọi đầu tiên) |
| `GET /api/admin/overview` | Tổng quan theo ngày UTC: người dùng mới (hôm nay, 7, 30 ngày) và đang hoạt động (hôm nay, 7 ngày; cận dưới), ván web đã xong, chưa xác thực (hôm nay, 7, 30 ngày; đọc từ sổ kết quả) và ván trực tuyến (7, 30 ngày) theo game, lần gọi và credit API 7 ngày, tài khoản gần hoặc hết hạn mức hôm nay. Số lỗi nằm ở `/observability` |
| `GET /api/admin/observability` | Lỗi máy chủ (5xx, ngoại lệ, cron hỏng) đếm theo ngày UTC, mẫu đường dẫn và mã trong bảng `error_counts` (migration `0014`), giữ 30 ngày: tổng hôm nay, 7, 30 ngày, 50 dòng gần nhất và dung lượng database D1. Không lưu thông báo lỗi, body, khoá, đường dẫn thật hay người dùng. Mỗi ngày tối đa 100 dòng, mỗi dòng đếm tới 100 (tối đa 10.000 lần ghi). Không đo số request, số dòng D1 đọc/ghi hay hạn mức: xem ở bảng điều khiển Cloudflare |
| `GET /api/admin/users?q=&status=all\|active\|banned&sort=created\|active&order=desc\|asc&createdFrom=&createdTo=&activeFrom=&activeTo=&page=&pageSize=` | Danh sách người chơi: email, hoạt động gần nhất, số ván (sổ kết quả cộng ván còn trong lịch sử chưa có ở sổ; `verifiedGamesCount` là số ván máy chủ xác thực), xếp hạng, trạng thái khoá (`ban: { reason, at, deletableAt }`, `deletableAt` là lúc bắt đầu xoá được). Mốc lọc là epoch mili giây, tính cả hai đầu |
| `GET /api/admin/users/:id` | Chi tiết: tài khoản liên kết, phiên còn hạn, 20 ván và 10 trận gần nhất, nhật ký liên quan |
| `POST /api/admin/users/:id/ban` `{ "reason"?: string }` | Khoá: huỷ mọi phiên; không đăng nhập lại được, nên không ghi ván được. Không khoá được chính mình hoặc admin khác |
| `POST /api/admin/users/:id/unban` | Mở khoá |
| `DELETE /api/admin/users/:id` `{ "confirm": tên hiển thị }` | Xoá hẳn tài khoản **đã bị khoá đủ 30 ngày** tính từ lần khoá hiện tại (chưa khoá → `409 not_banned`; chưa đủ → `409 ban_too_recent`; admin hoặc chính mình → `409`); ghi nhật ký `user.delete` chỉ gồm admin và id |
| `POST /api/admin/users/bulk-ban` `{ "ids": string[], "reason"?: string }` | Khoá 1 đến 10 tài khoản (id không trùng). Trả `{ results: [{ id, ok, error? }] }`: từng tài khoản được kiểm như thao tác đơn, `error` là mã lỗi, lỗi của một tài khoản không chặn tài khoản khác |
| `POST /api/admin/users/bulk-delete` `{ "ids": string[], "confirm": ids.length }` | Xoá hẳn 1 đến 10 tài khoản, điều kiện từng tài khoản như `DELETE /api/admin/users/:id`, kết quả như `bulk-ban`; `confirm` sai số → `422 confirm_mismatch`, không xoá gì |
| `GET /api/admin/users/:id/games?page=&pageSize=` | Lịch sử ván 7 ngày còn hạn của một người (kể cả tệp nhập, ván đang dở); ghế chỉ cho biết có phải người đó (`player`) hay bot, không trả id |
| `GET /api/admin/users/:id/games/:recordId` | Một ván kèm `record: { specHash, moves, result }` để xem lại (engine phát lại khi đọc); không trả GMN1 hay seed |
| `DELETE /api/admin/users/:id/games/:recordId` | Xoá ván khỏi lịch sử; ghi nhật ký `game.delete`. Người chơi đang mở dở đúng ván đó vẫn có thể lưu lại |
| `GET /api/admin/audit?targetId=&actor=&action=&from=&to=&page=` | Nhật ký hành động admin (bảng `admin_audit`, chỉ ghi thêm); `actor` là email admin, `from`/`to` là epoch mili giây; kèm `actors` và `actions` đang có trong nhật ký |
| `GET /api/admin/bots` · `PUT /api/admin/bots` | Cấu hình bot (bật/tắt mức, số mô phỏng, mức mặc định theo game) và thống kê thắng/thua người–bot theo phiên bản bot (5.000 ván đã xong gần nhất trong sổ kết quả có đúng một người, còn lại là bot; `unverifiedGames` là số ván trình duyệt tự gửi); `ratings` là Elo tải lên gần nhất hoặc `null` |
| `PUT /api/admin/bots/api` | Bản bot API chạy ở tier `realtime` của từng game (ADR 0020); chỉ nhận bản đủ nhẹ theo `games/api-bots.json`. `GET /api/admin/bots` trả kèm ở trường `api` |
| `GET /api/admin/bot-detail?scale=&bot=` | Chỉ đọc, chi tiết một bot (thang điểm + cấu hình như `mcts:100`): tổng đối đầu (theo bộ luật mới nhất; ván bộ luật cũ chỉ đếm) và điểm qua 50 bản tải lên gần nhất |
| `POST /api/admin/bot-ratings` | Tải lên file của `gm ratings` (tối đa 1 MiB). **Chỉ** nhận `Authorization: Bearer <khoá API>` của tài khoản admin: thiếu hoặc sai khoá → `401`, khoá của người thường → `403`; cookie không có tác dụng. Ghi điểm và tổng theo cặp vào D1, JSON gốc và chuỗi từng ván vào R2 ([ADR 0015](../../docs/adr/0015-bot-data-r2.md)); ván đã có thì bỏ qua (`recorded` là số ván mới), ghi nhật ký `bots.ratings` |
| `POST /api/admin/bot-lots/{plan,claim,renew,submit,release,results}` | Chia việc đấu bot cho nhiều máy (chỉ khoá API của admin): khai cặp của kế hoạch, xin lô (một dải ván của một cặp, khoá 20 phút), gia hạn, nộp (mỗi lô một lần; muộn vẫn nhận nếu chưa huỷ), trả lô, lấy kết quả của mọi máy. Bản build khác bản đang giao → `409` |
| `GET /api/admin/lots` · `POST /api/admin/lots/cancel` · `POST /api/admin/lots/reset-build` | Trang quản trị: tiến độ từng thang và các lô; huỷ khoá một lô (`id`) hoặc mọi lô; đổi bản build |
| `GET /api/admin/api-usage?q=&sort=calls\|credits\|sessions&order=desc\|asc&page=&pageSize=` | Mức dùng API tích hợp: tổng cả hệ thống 7 ngày UTC, số phiên đang mở, và từng tài khoản có khoá, phiên, mức dùng hôm nay hoặc hạn mức riêng (đã dùng, còn lại), kể cả admin |
| `GET /api/admin/users/:id/api` | Khoá (chỉ tên, bốn ký tự cuối, mốc tạo và dùng; không bao giờ có khoá hay mã băm), phiên ván còn hạn, mức dùng 7 ngày, hạn mức của một người |
| `DELETE /api/admin/users/:id/api-keys/:keyId` · `DELETE /api/admin/users/:id/api-sessions/:sessionId` | Thu hồi khoá, xoá phiên; ghi nhật ký `api-key.revoke`, `api-session.delete` |
| `PUT /api/admin/users/:id/api-quota` `{ "dailyCalls": int\|null, "dailyCredits": int\|null }` | Hạn mức ngày riêng (0 đến 1.000.000; `null` = mặc định chung; cả hai `null` là bỏ), `/api/v1` áp ngay; ghi nhật ký `api-quota.set` (bảng `api_quotas`, migration `0009`) |

### Xoá tài khoản

Admin chỉ xoá được tài khoản đã bị khoá đủ 30 ngày (mở khoá rồi khoá lại thì tính lại); người dùng tự xoá thì không phải
chờ. Xoá hàng loạt dùng cùng số câu lệnh D1 như xoá một tài khoản, để ở dưới 50 truy vấn mỗi request của gói miễn phí.

Xoá hẳn, trong một batch D1 (`src/account-delete.ts`, danh sách cột ở `USER_COLUMNS`): đăng nhập, phiên, khoá API, phiên
ván API, mức dùng, hạn mức, xếp hạng, ván đã lưu, việc khoá và mọi dòng khác của riêng người đó. Trận trực tuyến có người
khác thì giữ lại, ghế của người bị xoá để trống; trận đang đấu kết thúc với `result.abandoned = true`, không tính hạng;
GameRecord của trận chung chuyển cho người còn lại, ghế thành khách. Nhật ký về người đó chỉ còn admin, thao tác, id và
giờ (`details` bị xoá). Không giữ danh sách chặn, nên tài khoản nhà cung cấp đó đăng ký lại được.

`GET /api/config/bots` (công khai, chỉ đọc) trả cấu hình bot cho web `/play`; bot vẫn chạy trong trình duyệt, cấu hình chỉ
quyết định mức nào được chọn và số mô phỏng (`mcts:N`). Có cấu hình cho mọi game có bot trên web
(`BOT_GAME_IDS`); cấu hình đã lưu thiếu game mới thì game đó nhận mặc định. Chưa có dòng cấu hình thì trả mặc định (Easy 100, Medium 1.000,
Hard 5.000). Lần hoạt động gần nhất là ước lượng từ dữ liệu sẵn có (đăng nhập, gia hạn phiên, ván, nước đi trong trận), không
ghi thêm mỗi request.

## Phát lại ván bằng WASM

`src/verify.ts` gọi `replay` của `crates/gm-wasm` (gói `pkg/bundler`) với spec của `gameId` (import lúc build,
`src/engine/specs.ts`) và biến thể `preset`/`params` trong record. Engine so `specHash` với mã băm của spec đã
giải, phát lại từng nước và so `result`. Sai → `422` với `error.code` là mã của engine: `spec_hash_mismatch`,
`illegal_move`, `not_terminal`, `setup_failed`, `result_mismatch`, `bad_record`; hoặc `unknown_game`, `bad_variant`.

Game được nhận:

| `gameId` | Nguồn spec | Preset | Số người | Trực tuyến (`/api/matches`) |
| --- | --- | --- | --- | --- |
| `mnk` | `games/mnk/spec.json` | theo spec | 2 | có |
| `ludo` | `games/ludo/spec.json` | theo spec | 2–4 | có |
| `mnk-gravity` | `games/mnk/spec.json` + `games/mnk/variants/mnk-gravity.json` | của `mnk`, thêm `connect-4` (6×7, k = 4) | 2 | không |
| `harvest` | `games/harvest/spec.json` | `chuan`, `nhanh`, `dai` | 2–4 | không |

Biến thể cấu trúc được dựng lúc dùng lần đầu bằng `applyDiff` của engine (ADR 0006), không viết lại phép áp diff bằng
TypeScript. Hai game chơi ngoại tuyến vẫn dùng được `POST /api/games`.
Riêng `/api/archive` nhận mọi game trong `src/v1/adapters/wasm/catalog.ts`.

`GameRecord` gửi lên (camelCase; `seed` là chuỗi thập phân u64, ghi sang engine dạng số JSON nên không mất chính xác):

```json
{
  "gameId": "mnk", "preset": "tictactoe", "params": {},
  "specHash": "…64 hex…", "seed": "1", "players": 2,
  "moves": [{ "action": "place", "args": { "cell": 0 } }],
  "result": { "winner": 0, "returns": [1, -1] },
  "seats": [{ "userId": "…", "botLevel": null }, { "userId": null, "botLevel": 3 }]
}
```

Nạp `.wasm`: Wrangler/vitest nạp file thành `WebAssembly.Module` (rule CompiledWasm), `src/engine/wasm.ts` tự tạo
instance với glue `gm_wasm_bg.js` của gói bundler. Game đã biên dịch được cache theo isolate (tối đa 32 biến thể).

### Build gói WASM

`npm run check`, `npm test`, `npm run build`, `npm run dev`, `npm run deploy` đều tự chạy `npm run build:wasm`
(`scripts/ensure-wasm.mjs`): build lại bằng `crates/gm-wasm/build.sh` khi chưa có gói hoặc mã Rust mới hơn. Cần
`rustup target add wasm32-unknown-unknown` và `cargo install wasm-bindgen-cli --version 0.2.130 --locked` (khớp bản
ghim trong `Cargo.toml`). `.wasm` không commit (`crates/gm-wasm/pkg/` bị ignore). `npm run build` là
`wrangler deploy --dry-run` (với thư mục assets rỗng) ra `.wrangler/dist/`, trong đó phải có `*-gm_wasm_bg.wasm`.
Kích thước upload đo được: 3,10 MiB, gzip 718 KiB (gói WASM chưa qua `wasm-opt`: 1,92 MB); dưới giới hạn 3 MiB nén
của gói miễn phí.

### CPU phát lại (đo trong pool Workers, workerd cục bộ)

Test `test/verify.test.ts › đo CPU phát lại` (in dòng `[bench]`, chạy `npx vitest run test/verify.test.ts -t CPU --silent=false`).
Trung bình 50 lần, mỗi lần gồm cả nạp + biên dịch spec, máy dev (không phải máy Cloudflare):

| Ván | Số nước | ms / lần phát lại |
| --- | --- | --- |
| Caro 15×15 k=5, chơi ngẫu nhiên, ván dài nhất trong 20 seed | 160 | 0,44–0,50 |
| Cá ngựa 4 người luật gốc, chơi ngẫu nhiên (kể cả nước xúc xắc) | 1.901 | 2,8–3,5 |
| Riêng nạp + biên dịch spec cá ngựa | — | 1,4–1,5 |

Còn cách xa 10 ms. Nếu sau này gần ngưỡng (spec lớn hơn, ván dài hơn): (1) bỏ phần nạp spec khỏi mỗi lần phát lại bằng
cách thêm `WasmGame.replay(recordJson)` dùng game đã cache (~1,4 ms mỗi lần với cá ngựa); (2) chạy `wasm-opt -O3`
thay vì `-Oz` cho bản Worker; (3) với PvP không cần phát lại cả ván vì máy chủ đã kiểm từng nước; (4) chuyển kiểm
chứng ván tự khai sang hàng đợi (Queues) hoặc lô ngoài Cloudflare.

## Chơi người với người (`/api/matches`)

Mỗi nước là một request; engine (WASM) kiểm nước bằng `apply`. Bảng `matches` + `match_seats` (migration `0003`).

**Tạo** `POST /api/matches` — `{ "gameId": "ludo", "players": 2, "preset": "nhanh-2-ngua", "params": {} }` →
`201 { "match": Match }`. Chỉ nhận `mnk` và `ludo`. Lỗi: `unknown_game`, `bad_players`, `bad_variant` (422).

**Tham gia** `POST /api/matches/:id/join` — `{ "inviteCode": "7K2M9QXA" }` (không phân biệt hoa thường) →
`200 { "match": Match }`. Đã ngồi thì trả lại ván (idempotent). Lỗi: `bad_invite` (403), `match_full` (409).

**Đi** `POST /api/matches/:id/moves` — `{ "move": { "action": "place", "args": { "cell": 112 } }, "expectedMoveCount": 7 }`
→ `200 { "match": Match }`; nước kết thúc ván kèm `"ranked": true|false`. Lỗi: `not_a_player` (403),
`not_your_turn` (403), `match_not_active` (409), `version_conflict` (409), `illegal_move` (422).

**Đọc** `GET /api/matches/:id` → `{ "match": Match }`; `GET /api/matches?mine=1` →
`{ "matches": [{ id, gameId, preset, params, players, seated, status, moveCount, currentSeat, yourSeat, yourTurn, updatedAt }] }`.

```json
{
  "id": "…uuid…", "gameId": "ludo", "preset": "nhanh-2-ngua", "params": {}, "specHash": "…",
  "players": 2, "status": "waiting | active | finished",
  "inviteCode": "7K2M9QXA",
  "seats": [{ "seat": 0, "userId": "…", "displayName": "…", "avatarUrl": null }, { "seat": 1, "userId": null, "displayName": null, "avatarUrl": null }],
  "yourSeat": 0, "moveCount": 3, "currentSeat": 0,
  "state": { "…": "State JSON của engine (ADR 0002/0004) đã bỏ khoá seed" },
  "legalMoves": [{ "action": "move", "args": { "piece": 0 } }],
  "moves": [{ "action": "roll", "args": {} }, { "action": "chance", "args": { "outcome": 5 } }],
  "result": null, "gameRecordId": null, "seed": null,
  "createdAt": 0, "updatedAt": 0, "finishedAt": null
}
```

- `inviteCode` chỉ hiện cho người đã ngồi, khi ván còn chờ. `legalMoves` chỉ có khi tới lượt người xem, ngược lại `null`.
- `moveCount` = số phần tử của `moves` (kể cả nước may rủi do máy chủ đi) và là phiên bản cho optimistic concurrency:
  gửi `expectedMoveCount` bằng `moveCount` vừa đọc; UPDATE có `WHERE move_count = ?`, lệch thì 409 `version_conflict`.
- **Xúc xắc do máy chủ gieo:** sau nước của người chơi, máy chủ giải mọi nút may rủi bằng `sampleChance` (theo seed
  của ván) và tự đi `pass` khi đó là nước hợp lệ duy nhất; state trả về không bao giờ dừng ở nút may rủi, client
  không được gửi nước `chance`.
- **Seed bí mật:** seed ngẫu nhiên 64 bit (`crypto.getRandomValues`), chỉ nằm trong D1 (`matches.seed`, `matches.state`).
  Mọi phản hồi bỏ khoá `seed` khỏi State; trường `seed` của Match là `null` cho tới khi ván kết thúc.
- **Kết thúc:** trong một batch D1, ghi `GameRecord` vào `games` (`verified = 1`, seed công bố, `seats` là người dùng
  thật) rồi chốt ván, cả hai cùng điều kiện phiên bản nên đúng một request ghi được; sau đó `applyRatingsForGame`.
  `gameRecordId` trỏ tới `GET /api/games/:id`, phát lại được bằng `replay`.

## Xếp hạng

- 2 người: Elo, khởi điểm 1500, K = 32 cho 30 ván đầu rồi 16, hoà = 0,5 (`src/ratings/elo.ts`).
- Từ 3 người: Weng-Lin Plackett-Luce (Weng & Lin 2011, Alg. 4), mu = 25, sigma = 25/3, beta = sigma/2, kappa = 1e-4;
  hạng theo `result.returns`, hoà chung hạng; điểm hiển thị `mu - 3·sigma` (`src/ratings/weng-lin.ts`).
- Chỉ ván `verified = 1`, mọi ghế là người dùng thật khác nhau mới tính hạng; idempotent nhờ `UNIQUE (game_pk, user_id)` trên
  `rating_events` (lịch sử đủ để tính lại). Một `game_id` không trộn Elo và Weng-Lin (ván lệch số người bị bỏ qua).
- **Chỉ ván qua `/api/matches` được tính hạng.** Ván tự khai qua `POST /api/games` được phát lại nhưng luôn `ranked = 0`:
  engine chứng minh ván đúng luật, không chứng minh người ở ghế khác đã chơi (người gửi có thể tự đi thay để hạ hạng
  người khác), và kết quả may rủi trong record không bị đối chiếu với seed. Ván có ghế bot hoặc khách không bao giờ tính.
- Đồng thời: `games_played` làm phiên bản. Batch ghi hạng chỉ thành công khi `games_played` chưa đổi kể từ lúc đọc (truy
  vấn con trả NULL vào cột NOT NULL làm cả batch huỷ; dòng mới dùng INSERT không ON CONFLICT); huỷ thì đọc lại và tính
  lại, tối đa 5 lần.

## Giới hạn tần suất

Mọi request ghi (`POST`, `PUT`, `PATCH`, `DELETE`) dưới `/api/*` được đếm theo user id, chưa đăng nhập thì theo IP
(`CF-Connecting-IP`; D1 chỉ lưu SHA-256). `GET` không bị chặn. Vượt ngưỡng → `429` với `error.code = "rate_limited"` và
header `Retry-After` (số giây tới cửa sổ kế tiếp).

| Nhóm | Route | Ngưỡng mỗi 60 giây |
| --- | --- | --- |
| `moves` | `/api/matches/:id/moves` | 120 |
| `matches` | tạo, tham gia ván | 20 |
| `games` | `/api/games` | 20 |
| `archive` | `/api/archive/*` | 30 |
| `auth` | `/api/auth/*` | 20 |
| `studio` | `/api/studio/*` | 10 |
| `default` | còn lại (`/api/me`, `/api/admin/*`…) | 60 |

**Hạn mức tổng** (chặn đầy D1, trả `409`): mỗi người tạo tối đa 50 ván `/api/matches` chưa kết thúc
(`too_many_matches`) và ghi tối đa 200 ván qua `/api/games` trong 24 giờ (`too_many_games`).

Đổi ngưỡng ở `DEFAULT_RATE_LIMITS` (`src/rate-limit.ts`) hoặc qua `createApp({ rateLimits })`.

**Cách làm:** cửa sổ cố định trong D1 (bảng `game_master_rate_limits`, migration `0002`), không dùng binding Workers Rate
Limiting. Lý do: binding đếm riêng theo từng vị trí Cloudflare, chỉ xấp xỉ và chỉ có chu kỳ 10 hoặc 60 giây; bộ đếm D1
chính xác, chạy được trong pool test hiện có và không cần thêm dịch vụ. Đổi lại, mỗi request ghi được nhận tốn thêm một
lần ghi D1 (request bị từ chối không ghi thêm), và ở ranh giới hai cửa sổ có thể lọt tối đa gấp đôi ngưỡng.

## API tích hợp (`/api/v1/*`)

Hợp đồng: [openapi.yaml](../../docs/api/openapi.yaml). Lý do và phân lớp: [ADR 0013](../../docs/adr/0013-integration-api.md).
Mã ở `src/v1/`, bảng ở migration `0003`:

- `core/` và `ports.ts`: app Hono, luồng phiên, hạn mức, các trần (`core/limits.ts`). Không import gì của Cloudflare.
- `adapters/wasm/`: engine và danh mục game (`catalog.ts`), dùng chung cho mọi nền tảng. Thêm game vào API bằng một dòng ở
  đây; đổi spec của game đã có thì giữ bản cũ trong danh mục ít nhất 30 ngày.
- `adapters/cloudflare/`: kho D1 và chỗ gắn vào Worker. Route này đứng trước phần đọc cookie, kiểm `Origin` và giới hạn tần
  suất của web.

Test hợp đồng (`test/v1/contract.ts`) đối chiếu mọi phản hồi với `openapi.yaml` và chạy hai lần: trong Node với kho trong
bộ nhớ (`npx vitest run --project node`) và trong workerd với D1. Đo CPU: `npx vitest run test/v1/cpu.test.ts --silent=false`.

## Studio

Người đăng nhập dán hoặc tải luật (tối đa 8.000 ký tự). Nội dung là của riêng họ: mọi truy vấn lọc theo người gửi, hàng
đợi của quản trị không kèm luật hay spec, máy chạy đấu chỉ nhận spec (không biết người gửi). Mã ở `src/studio/`,
`src/routes/studio*.ts`, bảng ở migration `0015`. Quyết định: [ADR 0014](../../docs/adr/0014-studio.md).

- **Chuyển đổi** chạy ngay bằng Workers AI (binding `AI`; mô hình mặc định ở `src/studio/ai.ts`, đổi bằng biến `AI_MODEL`).
  Engine kiểm câu trả lời (`checkSpec` của `gm-wasm`), lỗi gửi lại mô hình tối đa 2 lần.
- **Đánh giá** vào hàng đợi; bot không chạy trong Worker. Máy chạy: [research/studio-eval](../../research/studio-eval/README.md).
- **Credit:** 20 mỗi người mỗi ngày UTC; chuyển đổi 1, đánh giá 5. Hoàn khi không gọi được AI, request bị đứt, huỷ việc
  đang chờ, hoặc lỗi của máy chạy. Spec chạy quá giờ hay làm engine lỗi thì không hoàn. Cả hệ thống tối đa 100 lượt
  chuyển đổi mỗi ngày (biến `STUDIO_AI_DAILY_LIMIT`).
- **Trần:** 20 bản nháp và 3 việc đang mở mỗi người; bàn tối đa 400 ô, 2–4 người. Bản nháp và việc bị xoá sau 30 ngày
  không đổi (cron).

## Ván đã lưu

`POST /api/archive` nhận body như `POST /api/games` (mọi game trong `src/v1/adapters/wasm/catalog.ts`), thêm:

- `id` (UUID do client sinh, tuỳ chọn): gửi lại cùng `id` thì cập nhật bản ghi, miễn là ván đã có thêm nước; bản ít nước
  hơn đến muộn bị bỏ qua. Cập nhật giữ dấu yêu thích và tính lại hạn 7 ngày.
- `result: null`: ván chưa xong, lưu bằng `M<n>` của GMN1. Phản hồi liệt kê có `finished`.
- `seats[].botVersion` (thiếu thì suy từ `botLevel`: 0 → bot ngẫu nhiên 0.1, 1 đến 3 → phiên bản mang tag `easy`, `medium`, `hard` trong `games/bots.json`) và `seats[].thinkMs` (tổng thời
  gian nghĩ, ms) và `seats[].moveCount` (số nước ghế đó tự đi). Các trường này do client tự khai; thời gian và số nước vào sổ
  kết quả của ván chưa xác thực. Khai tổng số nước nhiều hơn ván có thì bỏ `moveCount`. `POST /api/games` nhận cùng hai
  trường `thinkMs`, `moveCount`.

Đủ 200 ván thì ván cũ nhất chưa yêu thích bị bỏ để nhường chỗ; chỉ khi cả 200 ván đều yêu thích mới báo `archive_full`.
Đo thời gian lưu và mở ván dài: `npx vitest run test/archive-cpu.test.ts --silent=false`.

## Dọn dữ liệu định kỳ

Cron Trigger (`[triggers]` trong `wrangler.toml`, mỗi giờ) gọi handler `scheduled` ở `src/index.ts`: xoá lịch sử ván quá
7 ngày (bảng dưới), phiên và đăng ký dở dang đã hết hạn, bộ đếm tần suất của cửa sổ đã qua, phiên ván hết hạn và hạn mức
cũ hơn 7 ngày của API tích hợp, sổ lỗi quá 30 ngày, bản nháp và việc Studio quá 30 ngày (việc nào hỏng được đếm vào sổ lỗi). Thử cục bộ: `wrangler dev --test-scheduled` rồi gọi `/__scheduled`.

### Lịch sử ván và sổ kết quả

Lịch sử ván (có nước đi) giữ 7 ngày; kết quả (không có nước đi) giữ lâu dài trong sổ `game_master_match_results` +
`game_master_match_result_seats` (migration `0012`, `src/results.ts`).

| Dữ liệu | 7 ngày tính từ | Khi quá hạn |
| --- | --- | --- |
| Trận trực tuyến đã xong (`matches`, `match_seats`) | lúc kết thúc | xoá |
| Trận đang chờ hoặc đang chơi | lần hoạt động gần nhất (tạo, có người vào, có nước đi) | xoá, không vào sổ |
| `games` (trận trực tuyến đã xong, ván gửi qua `POST /api/games`) | lúc ghi | xoá; ván đã tính hạng giữ dòng nhưng bỏ nước đi và seed (để không mất `rating_events`) |
| Ván lưu (`archived_games`) | lần ghi gần nhất | xoá |

- Ván xong vào sổ ngay trong giao dịch ghi ván: trận trực tuyến `verified = 1`; ván trình duyệt tự gửi (`/api/archive`,
  `/api/games`) `verified = 0`, không tính hạng, chỉ giữ id của người gửi. Tệp nhập và ván dở không vào sổ. Xoá ván khỏi
  lịch sử không xoá dòng trong sổ.
- Lúc dọn, ván cũ chưa có trong sổ được ghi bù trong cùng giao dịch với lệnh xoá; ghi lỗi thì không xoá. Ván lưu ghi bù
  chỉ có 8 ký tự đầu của `specHash`. Chạy lại không tạo dòng trùng.
- `GET /api/games/:id` trả `404` cho ván quá 7 ngày, kể cả khi cron chưa chạy.
- Mỗi ghế có `move_count` và `think_ms` (migration `0013`). Trận trực tuyến do máy chủ đo: `matches.move_times` ghi
  `[thời điểm, ghế, thời gian nghĩ]` cho từng nước, thời gian nghĩ tính từ lúc đủ người hoặc từ nước trước (chơi không đồng
  bộ nên gồm cả lúc người chơi vắng mặt); nước may rủi và bỏ lượt do máy chủ đi không tính cho ghế nào. `move_times` là lịch sử
  ván nên mất cùng dòng trận sau 7 ngày. Trận đã đi nước trước migration và ván không khai thì để `NULL`.
- Thống kê (`/api/me/stats`, `/api/admin/bots`, số ván ở trang quản trị) đọc từ sổ, nên không giảm khi lịch sử hết hạn.
- Xoá tài khoản thì `user_id` trong sổ thành `NULL` (`ON DELETE SET NULL`), dòng vẫn còn.
- Sổ chưa được dùng cho bảng xếp hạng nào. `POST /api/me/export` trả các dòng của người tải ở `results` (tối đa 500).
