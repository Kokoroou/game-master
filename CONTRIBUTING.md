# Đóng góp cho Game Master

Cảm ơn bạn quan tâm. Trang này nói cách dựng môi trường, chạy kiểm tra, các quy tắc của engine và cách gửi thay đổi.
Tổng quan kiến trúc và giai đoạn hiện tại ở [ROADMAP.md](ROADMAP.md).

Tài liệu và nội dung hiển thị cho người chơi viết bằng tiếng Việt; tên định danh trong mã bằng tiếng Anh. Issue và PR
bằng tiếng Anh cũng được.

## Chuẩn bị môi trường

| Công cụ | Dùng cho | Cài |
| --- | --- | --- |
| Rust stable (kèm `rustfmt`, `clippy`) | mọi crate | <https://rustup.rs>; `rust-toolchain.toml` tự chọn kênh |
| Target `wasm32-unknown-unknown` | build `gm-wasm` cho web và API | `rustup target add wasm32-unknown-unknown` |
| `wasm-bindgen-cli` **0.2.130** (khớp bản ghim trong `Cargo.toml`) | tạo gói JS cho WASM | `cargo install wasm-bindgen-cli --version 0.2.130 --locked` |
| Node 22 | `apps/web`, `apps/api` | <https://nodejs.org> |
| `wasm-opt` (binaryen), tuỳ chọn | thu nhỏ và tăng tốc gói WASM | trình quản lý gói của hệ điều hành |

Mỗi app trong `apps/` có `package.json` và lockfile riêng; ở gốc repo không có `package.json`. Các lệnh `npm` của web và
API tự build gói WASM khi thiếu hoặc khi mã Rust mới hơn (`scripts/ensure-wasm.mjs`).

## Lệnh kiểm tra

CI chạy đúng các lệnh này; hãy chạy phần liên quan trước khi mở PR.

```sh
# Rust
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace

# Binding Python, khi sửa crates/gm-py (cần Python >= 3.10, maturin, pytest; lệnh Rust ở trên không kiểm phần này)
cargo clippy -p gm-py --all-targets --features python -- -D warnings
cd crates/gm-py && maturin develop --release && pytest

# Web
cd apps/web && npm ci && npm run check && npm test && npm run build
# Web E2E, sau build (lần đầu: npx playwright install --with-deps chromium)
cd apps/web && npm run test:e2e -- --trace off

# API
cd apps/api && npm ci && npm run check && npm test
```

Test API chạy trong miniflare với D1 cục bộ và nhà cung cấp OAuth giả; không cần tài khoản Google hay Cloudflare.

## Quy tắc của engine

- **Tất định.** RNG chỉ dùng `rand_chacha` có seed; logic luật chỉ dùng số nguyên; không duyệt `HashMap`/`HashSet` trong
  logic luật (dùng `BTreeMap`, `IndexMap` hoặc `Vec`). Cùng spec + seed + bot phải ra cùng ván trên mọi nền tảng.
- **Luật là dữ liệu.** Không viết mã riêng cho từng game trong `gm-core`. Game mới là một file spec mới; nếu spec cần khả
  năng engine chưa có, thêm một primitive tổng quát kèm ADR (xem [ADR 0004](docs/adr/0004-ludo-primitives.md) làm mẫu).
- **Engine là nguồn chân lý.** Web, Worker và MCP đều hỏi engine xem nước đi có hợp lệ không; không viết lại luật ở
  TypeScript.

## Thêm game hoặc biến thể

1. **Biến thể tham số** của game đã có: thêm một mục vào `presets` trong `games/<game>/spec.json` (tên, mô tả, `params`).
   Thêm cho preset đó một mã luật mới trong `games/rule-codes.json` (vd `ludo06`), dùng trong link `/play`. Mã đã công bố
   thì không đổi và không dùng lại cho luật khác.
2. **Game mới:** tạo `games/<id>/spec.json` theo schema `games/schema/rule-spec.v0.json`
   ([ADR 0002](docs/adr/0002-rule-spec-v0.md) mô tả từng phần). Thêm test tham chiếu viết tay cho các tình huống luật
   quan trọng.
3. **Hướng dẫn chơi:** thêm `apps/web/src/content/guide/<id>.mdx` (frontmatter `title`, `summary`, `order`, `status`).
4. **Phả hệ:** nếu game là biến thể hoặc kết hợp của game khác, ghi quan hệ vào `games/lineage.json` để hiện trên
   `/guide/tree` (định dạng ở [ROADMAP.md, mục 5](ROADMAP.md#5-interface-giữa-các-thành-phần)).
5. **Bản đồ game:** thêm mục vào `games/catalog.json` (hoặc `excluded_specs` kèm lý do), rồi chạy
   `node apps/web/scripts/game-map.mjs` để sinh lại [docs/game-map.md](docs/game-map.md). Test của `apps/web` kiểm cả hai.
6. Sinh báo cáo cân bằng nếu muốn có số liệu trên `/guide` ([docs/research/balance](docs/research/balance/README.md)).

**Bản quyền:** chỉ đưa vào repo luật do bạn tự diễn đạt. Không chép nguyên văn rulebook, sách hướng dẫn hay mô tả game
có bản quyền (kể cả từ các bộ sưu tập game có giấy phép hạn chế).

## Gửi thay đổi

- Mỗi PR chỉ một tính năng, không gộp nhiều tính năng vào chung một PR; CI phải xanh trước khi merge vào `main`.
- Commit theo [Conventional Commits](https://www.conventionalcommits.org): `feat(core): ...`, `fix(web): ...`,
  `docs: ...`, `ci: ...`.
- Quyết định kiến trúc lớn (định dạng spec, interface giữa các thành phần, thuật toán bot) ghi thành ADR mới trong
  `docs/adr/` theo mẫu các ADR hiện có: bối cảnh, quyết định, phương án đã cân nhắc, hệ quả.
- `ROADMAP.md` do người duy trì cập nhật sau khi merge; PR tính năng không sửa file này.
- Không commit token, mật khẩu hay secret. Cấu hình cục bộ của API đặt trong `apps/api/.dev.vars` (đã bị gitignore, có
  mẫu `.dev.vars.example`).

## Báo lỗi bảo mật

Đừng mở issue công khai cho lỗ hổng bảo mật. Hãy dùng chức năng
[Report a vulnerability](https://github.com/Kokoroou/game-master/security/advisories/new) (GitHub private security
advisory) của repo.
