# CLAUDE.md

Hướng dẫn cho agent làm việc trong repo này. Đọc `ROADMAP.md` trước: nó ghi giai đoạn hiện tại, kiến trúc và interface
giữa các thành phần. Quy trình đóng góp chung ở `CONTRIBUTING.md`.

## Cấu trúc

- `crates/` — Rust: `gm-core` (engine), `gm-bot`, `gm-cli`, `gm-wasm`, `gm-mcp`; sau này `gm-py`
- `games/` — Rule Spec (JSON) của từng game và biến thể; là dữ liệu, không phải code
- `apps/web` — Astro + React + TypeScript: landing `/`, `/guide`, `/play`
- `apps/api` — Cloudflare Worker (Hono) + D1: tài khoản, ván, xếp hạng
- `docs/adr/` — quyết định kiến trúc; `docs/research/` — kết quả đo đã công bố (báo cáo cân bằng)
- `research/` — script chạy đo (đấu bot, sinh báo cáo cân bằng); code chạy được nằm ở đây, không nằm trong `docs/`

Mỗi app trong `apps/` có `package.json` và lockfile riêng; không có `package.json` ở gốc.

## Quy tắc bắt buộc

- **Tất định:** RNG chỉ dùng `rand_chacha` có seed; logic luật chỉ dùng số nguyên; không duyệt `HashMap`/`HashSet`
  trong logic luật (dùng `BTreeMap`, `IndexMap` hoặc `Vec`). Cùng spec + seed + bot phải ra cùng ván trên mọi nền tảng.
- **Luật là dữ liệu:** không viết code riêng cho từng game trong `gm-core`; game mới = file spec mới.
- **Engine là nguồn chân lý:** web, Worker, MCP đều hỏi engine xem nước đi có hợp lệ không.
- **Bí mật:** không bao giờ commit token/secret; dùng Cloudflare secrets, GitHub Actions secrets. File `.dev.vars` bị ignore.
- **Bản quyền:** không đưa nguyên văn rulebook có bản quyền vào repo.
- Không sửa `ROADMAP.md` trong PR tính năng; người điều phối cập nhật trạng thái sau khi merge.
- **Repo công khai:** chỉ ghi những gì cộng đồng cần (cách dùng, cách đóng góp, kiến trúc, ADR kỹ thuật, kết quả đã công
  bố). Không ghi vào repo: lịch sử quyết định cá nhân, ước lượng giờ làm, câu hỏi mở nội bộ, kế hoạch nghiên cứu chưa
  công bố, báo cáo audit nội bộ, tên tài khoản hay secret cụ thể. Những nội dung đó do người điều phối giữ ngoài repo.

## Lệnh kiểm tra (CI chạy đúng các lệnh này)

- Rust: `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
- Web: `cd apps/web && npm ci && npm run check && npm test && npm run build`
- API: `cd apps/api && npm ci && npm run check && npm test`

## Quy ước

- Tài liệu và nội dung hiển thị cho người chơi viết bằng tiếng Việt; tên định danh trong code bằng tiếng Anh.
- Commit theo Conventional Commits (`feat(core): ...`, `fix(web): ...`, `docs: ...`, `ci: ...`).
- Mỗi PR chỉ một tính năng, không gộp nhiều tính năng vào chung một PR; CI phải xanh trước khi merge vào `main`.
