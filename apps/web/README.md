# apps/web

Web của Game Master Engine: Astro (trang tĩnh) + React (đảo `/play`), TypeScript strict.

| Đường dẫn | Nội dung |
| --- | --- |
| `/` | Landing page |
| `/guide`, `/guide/caro`, `/guide/tha-4-quan`, `/guide/ludo`, `/guide/mua-vu` | Luật chơi và hướng dẫn (MDX trong `src/content/guide/`), số liệu cân bằng từ `docs/research/balance` |
| `/guide/tree` | Phả hệ game: sơ đồ SVG vẽ lúc build từ `games/lineage.json`, hoặc suy từ `games/*/spec.json` khi chưa có file (`src/lib/lineage.ts`) |
| `/play` | Cần đăng nhập. Bước trước ván (chọn game, biến thể, đối thủ, ai đi trước) rồi trong ván: bàn cờ ở giữa, nút ẩn/hiện Cài đặt và Lịch sử, nút Ván mới mở hộp thoại cấu hình. Bot chạy WASM trong Web Worker |
| `/login` | Đăng nhập bằng Google (đăng nhập bằng email sẽ thêm sau) và bước tạo tài khoản khi đăng nhập lần đầu (`?step=signup`); `?next=` để quay lại trang cũ |
| `/account` | Sửa tên hiển thị, handle; đăng xuất |
| `/account/api-keys` | Cần đăng nhập. Liệt kê, tạo (khoá đầy đủ chỉ hiện một lần) và thu hồi khoá API, tối đa 5 khoá |
| `/admin` | Quản trị (chỉ admin theo `ADMIN_EMAILS`, kiểm ở API): người chơi, khoá tài khoản, cấu hình bot, nhật ký |

## Lệnh

```bash
cd apps/web
npm ci
npm run dev      # http://localhost:4321, proxy /api -> http://localhost:8787 (Worker chạy bằng wrangler dev)
npm run check    # astro check + tsc --noEmit
npm test         # vitest run
npm run build    # ra dist/
npm run test:e2e # Playwright trên dist/ (chạy sau npm run build)
```

Lệnh `npm` tự build gói WASM (`crates/gm-wasm/pkg/web`) khi thiếu hoặc khi mã Rust mới hơn; cần công cụ ở
[CONTRIBUTING.md](../../CONTRIBUTING.md#chuẩn-bị-môi-trường). Khi chưa chạy API, `/login` báo máy chủ đăng nhập
chưa dùng được và `/play` không vào được (trang chơi bắt buộc đăng nhập).

## Test E2E (Playwright)

Test ở `e2e/`, chạy trên bản build tĩnh (`playwright.config.ts` tự mở `astro preview`) bằng Chromium. `/api/*` được giả
lập trong `e2e/fixtures.ts` nên không cần Worker hay tài khoản; trang gọi API mới thì thêm phản hồi giả ở đó.

```bash
npx playwright install --with-deps chromium   # một lần trên máy
npm run build
npm run test:e2e -- --trace off
```

Máy đã có sẵn Chromium khác bản Playwright cần: đặt `PW_CHROMIUM_PATH` trỏ tới file chạy của trình duyệt. CI
(`.github/workflows/web.yml`) chạy các test này sau bước build và tải báo cáo lên khi hỏng.

## Link vào trang chơi

Dạng `/play?game=ludo&rule=ludo01`; `rule` là mã luật ngắn trong `games/rule-codes.json`. Tạo link bằng `playHref`
(`src/lib/playLink.ts`, nơi ghi đầy đủ các tham số); link cũ ghi khoá preset hoặc `preset=` vẫn chạy.

## Thêm hướng dẫn cho game mới

Tạo file `.md` hoặc `.mdx` trong `src/content/guide/` với frontmatter `title`, `summary`, `order`, `status` (`available` hoặc `soon`).
Nhớ đặt `summary` trong dấu nháy nếu có dấu hai chấm.

## Triển khai (Workers Static Assets)

Web không chạy trên Pages. `npm run build` ra `dist/`, và Worker `game-master` (cấu hình ở `apps/api/wrangler.toml`,
`[assets] directory = "../web/dist"`) phục vụ các file đó trên `game.kokoroou.com`; chỉ `/api/*` chạy mã Worker. Workflow
`.github/workflows/deploy.yml` build web rồi deploy Worker khi merge vào `main`. Cùng origin nên không cần CORS.
- `public/_headers` (Workers Static Assets hỗ trợ cùng định dạng với Pages) đặt CSP và các header bảo mật. CSP đã cho phép `'wasm-unsafe-eval'` và Worker cùng origin cho giai đoạn WASM; nếu thêm nguồn ảnh hay API ngoài thì sửa tại đây.

## Engine

Giao diện nằm ở `src/engine/EngineClient.ts`, phản chiếu interface engine ở ROADMAP mục 5 (`newGame`, `legalMoves`,
`apply`, `isTerminal`, `returns`), tất cả bất đồng bộ. `createEngine()` (`src/engine/index.ts`) trả `WasmEngine`, chạy
engine Rust (WASM) trong Web Worker `engine.worker.ts`. Nước đi là JSON `{ action, args }`; với m,n,k là
`{ action: "place", args: { cell } }`, `cell = row * cols + col`. Spec được import lúc build từ `games/` (`src/engine/specs.ts`).

## API dùng

- `GET /api/me` -> `{ user: { id, displayName, avatarUrl, providers } | null }`
- `GET /api/auth/google/login`
- `POST /api/auth/logout`
