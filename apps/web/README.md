# apps/web

Web của Game Master Engine: Astro (trang tĩnh) + React (đảo `/play`), TypeScript strict.

| Đường dẫn | Nội dung |
| --- | --- |
| `/` | Landing page |
| `/guide`, `/guide/mnk`, `/guide/ca-ngua` | Luật chơi và hướng dẫn (Markdown trong `src/content/guide/`) |
| `/play` | Chơi với bot (hiện: cờ caro m,n,k) |

## Lệnh

```bash
cd apps/web
npm ci
npm run dev      # http://localhost:4321, proxy /api -> http://localhost:8787 (Worker chạy bằng wrangler dev)
npm run check    # astro check + tsc --noEmit
npm test         # vitest run
npm run build    # ra dist/
```

Khi chưa chạy API, các nút đăng nhập tự chuyển sang trạng thái vô hiệu kèm ghi chú; chơi với bot vẫn dùng được.

## Thêm hướng dẫn cho game mới

Tạo file `.md` trong `src/content/guide/` với frontmatter `title`, `summary`, `order`, `status` (`available` hoặc `soon`).
Nhớ đặt `summary` trong dấu nháy nếu có dấu hai chấm.

## Triển khai (Workers Static Assets)

Web không chạy trên Pages. `npm run build` ra `dist/`, và Worker `game-master` (cấu hình ở `apps/api/wrangler.toml`,
`[assets] directory = "../web/dist"`) phục vụ các file đó trên `game.kokoroou.com`; chỉ `/api/*` chạy mã Worker. Workflow
`.github/workflows/deploy.yml` build web rồi deploy Worker khi merge vào `main`. Cùng origin nên không cần CORS.
- `public/_headers` (Workers Static Assets hỗ trợ cùng định dạng với Pages) đặt CSP và các header bảo mật. CSP đã cho phép `'wasm-unsafe-eval'` và Worker cùng origin cho giai đoạn WASM; nếu thêm nguồn ảnh hay API ngoài thì sửa tại đây.

## Engine và cách thay mock bằng WASM

Giao diện nằm ở `src/engine/EngineClient.ts`, phản chiếu ROADMAP mục 5 (`newGame`, `legalMoves`, `apply`, `isTerminal`, `returns`), tất cả bất đồng bộ.
Nước đi là JSON `{ action, args }`; với m,n,k là `{ action: "place", args: { cell } }`, `cell = row * cols + col`.

`MockMnkEngine` là bản TypeScript **tạm thời**, chỉ để dựng giao diện. Ở giai đoạn 1:

1. Build `crates/gm-wasm` ra gói WASM.
2. Viết `WasmEngineClient` (chạy trong Web Worker, giao tiếp qua `postMessage`) cài `EngineClient`.
3. Đổi một dòng trong `src/engine/index.ts` (`createEngine`) sang `WasmEngineClient`.
4. Xoá `MockMnkEngine` hoặc giữ làm bản đối chiếu trong test. Phần dữ liệu riêng của game (`GameState.data`) do engine Rust định nghĩa; `PlayApp` hiện đọc `board` và `winLine` từ mock nên cần chuyển sang đọc từ trạng thái JSON của engine.

## API dùng

- `GET /api/me` -> `{ user: { id, displayName, avatarUrl, providers } | null }`
- `GET /api/auth/google/login`
- `POST /api/auth/logout`
