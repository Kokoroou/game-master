# ROADMAP: Game Master Engine

Engine board game đọc luật (kể cả biến thể), chạy luật dưới dạng dữ liệu, có bot thích ứng khi luật đổi và
báo cáo cân bằng cho từng biến thể. Một lõi Rust dùng cho bốn mục đích: tự chơi qua web, trợ lý phân tích ván,
skill cho AI cá nhân (MCP/CLI) và đề tài nghiên cứu.

- Spec gốc: [Spec: Game Master Engine cho board game có biến thể](https://claude.ai/artifact/6JKJX2HHwjQ3r4f5hZB1ep)
- Đánh giá ý tưởng (2026-12-19): thư mục Google Drive `game-master` của dự án
- Cập nhật lần cuối: 2026-12-19 (GĐ0 xong; GĐ R xong một phần)

Trạng thái: ⬜ chưa làm · 🟡 đang làm · ✅ xong · ⛔ dừng theo cổng

---

## 1. Sản phẩm công khai và tên miền

Toàn bộ chạy trên **một Cloudflare Worker `game-master`** với Workers Static Assets (khuyến nghị của Cloudflare thay cho Pages,
đổi ngày 2026-12-19). File tĩnh của web được phục vụ thẳng, không tốn lượt gọi Worker; chỉ `/api/*` chạy mã Worker.
Custom domain `game.kokoroou.com` khai báo trong `apps/api/wrangler.toml`, wrangler tự tạo DNS. Một tên miền, cùng origin,
không cần CORS:

| Đường dẫn | Nội dung | Thành phần | Nơi chạy |
| --- | --- | --- | --- |
| `game.kokoroou.com` | Landing page giới thiệu dự án: engine làm gì, game đang host, link repo, bài báo (khi có) | `apps/web` (trang tĩnh) | Worker `game-master` (static assets) |
| `game.kokoroou.com/guide` | Luật chơi và hướng dẫn chơi từng game đang host; hướng dẫn cách chơi tối ưu cho con người (rút từ phân tích của engine, có số ván và khoảng tin cậy) | `apps/web` (nội dung Markdown) | Worker `game-master` (static assets) |
| `game.kokoroou.com/play` | Chơi với bot (bot chạy WASM trong Web Worker trên máy người chơi) và với người; xem lại ván | `apps/web` + `crates/gm-wasm` | Worker `game-master` (static assets) |
| `game.kokoroou.com/api/*` | Đăng nhập, ghi ván (Worker phát lại ván để kiểm tra trước khi ghi), xếp hạng | `apps/api` | Worker `game-master` (mã Hono, `run_worker_first` cho `/api/*`) + D1 |

**Đăng nhập:** chỉ Google (OIDC, PKCE). GitHub đã bỏ ngày 2026-12-19; mã vẫn để ngỏ interface nhà cung cấp nếu sau
này thêm lại. Phiên lưu bằng cookie
`HttpOnly; Secure; SameSite=Lax` trên `game.kokoroou.com`, bản ghi phiên trong D1. Spec gốc ghi GitHub OAuth;
đổi sang Google theo yêu cầu ngày 2026-12-19.

Mặc định đề xuất (cần chốt, xem mục 6): chơi với bot không cần đăng nhập (chế độ khách, ván lưu trong trình duyệt);
đăng nhập để lưu ván lên máy chủ, chơi với người và có xếp hạng.

Callback OAuth: `https://game.kokoroou.com/api/auth/google/callback` (thêm `http://localhost:8787/api/auth/google/callback`
cho dev). Client ID/secret nằm trong Cloudflare secrets (Worker đọc lúc chạy) và GitHub Actions secrets (workflow deploy đẩy
sang Cloudflare).

## 2. Quyết định đã chốt

| Mảng | Quyết định |
| --- | --- |
| Lõi | Rust. WASM (wasm-bindgen) cho web, PyO3 + maturin cho Python, rmcp cho MCP, CLI. Song song bằng rayon |
| Tất định | `rand_chacha` theo seed; luật chỉ tính số nguyên; không duyệt `HashMap` trong logic luật (dùng `BTreeMap`/`IndexMap`) |
| Rule Spec | JSON có schema; kiểu Rust + serde, JSON Schema sinh bằng schemars; mỗi spec có phiên bản và mã băm nội dung. Bản đầu dùng cách **khai báo** (precondition/effect trên tập primitive cố định), không script |
| Pipeline dịch luật | Python (LLM đề xuất, engine kiểm chứng) |
| Giao diện | TypeScript. Astro (trang tĩnh cho landing và guide) + React cho `/play`; bàn 2D bằng SVG, PixiJS khi cần hiệu ứng, Three.js về sau cho 3D |
| Hạ tầng | Một Cloudflare Worker `game-master`: static assets cho web + Hono cho `/api/*`; D1 (người dùng, phiên, ván, xếp hạng). Chỉ gói miễn phí ở bản đầu |
| Bot công khai | Chạy trong trình duyệt người chơi; không host endpoint bot. Ván với bot không tính hạng |
| Huấn luyện | Kaggle (chính), Colab (debug), máy cá nhân. Không host bot trên Colab |
| Lưu trữ | Mã trên GitHub (dự định public), checkpoint và log thô trên Hugging Face private, tài liệu làm việc trên Drive, bí mật chỉ trong kho bí mật của từng nền tảng |
| Game đầu | Cờ caro m,n,k (GĐ0), cờ cá ngựa (GĐ1), một game xúc xắc thu thập tài nguyên cỡ nhỏ (GĐ2) |

## 3. Cấu trúc repo

```
crates/gm-core     lõi engine: Rule Spec, trình thông dịch, trạng thái, ghi/phát lại ván
crates/gm-cli      dòng lệnh: chơi, mô phỏng hàng loạt, phát lại, benchmark
crates/gm-wasm     (GĐ1) binding WASM cho web và Worker
crates/gm-mcp      (GĐ1) máy chủ MCP qua rmcp
crates/gm-py       (GĐ3) binding PyO3
games/             Rule Spec của từng game và biến thể (dữ liệu, không phải code)
apps/web           Astro: landing, /guide, /play
apps/api           Cloudflare Worker: auth Google, ván, xếp hạng; migration D1
pipeline/          (GĐ2) Python: luật chữ → spec/diff
research/          (GĐ3) notebook huấn luyện Kaggle/Colab, script thí nghiệm
docs/adr/          quyết định kiến trúc
docs/research/     khảo sát tài liệu, kết quả thí nghiệm đã chốt
```

---

## 4. Lộ trình theo giai đoạn

Mỗi giai đoạn kết thúc ở một **cổng** đo được. Giờ làm là ước lượng từ bản đánh giá (chưa đo). Thời lượng tính theo
khoảng 20 giờ/tuần.

### Tổng quan

| GĐ | Tên | Tuần (ước) | Giờ (ước) | Cổng để sang giai đoạn sau |
| --- | --- | --- | --- | --- |
| R 🟡 | Khảo sát tài liệu | 1–2 (song song GĐ0) | 20 | Có ít nhất 1 câu hỏi nghiên cứu chưa có công trình trả lời |
| 0 ✅ | Nền móng | 1–4 | 80 | Phát lại ván đúng kết quả; ≥ 1.000 ván ngẫu nhiên/giây/lõi với caro; khung web + API chạy cục bộ, CI xanh |
| 1 | Chơi được trên web, bot và đo lường | 5–8 | 100 | `game.kokoroou.com` chạy thật; chơi trọn ván caro và cá ngựa với bot MCTS; agent chơi hết ván chỉ qua MCP; số liệu có khoảng tin cậy |
| 2 | Luật chữ thành spec | 9–12 | 100 | ≥ 50% trên 10 biến thể qua bộ test tham chiếu viết tay sau ≤ 3 vòng sửa |
| 3 | Thích ứng với biến thể | 13–20 | 150 | So sánh zero-shot / tinh chỉnh / học lại có mốc và thống kê; đủ để viết bản thảo |
| 4 | Tích hợp và mở rộng | 21–28 | 120 | Thêm game mới chỉ bằng spec, không sửa lõi; xếp hạng giữa người chạy ổn định |
| 5 | Phát hành và nghiên cứu | 29+ | 100–250 | Repo public, bản thảo arXiv, launch |

Đường găng: GĐ0 engine → GĐ1 WASM → `/play`. Web và API làm song song với engine nhờ interface cố định (mục 5).

### GĐ R · Khảo sát tài liệu (tuần 1–2)

Mục tiêu: chọn câu hỏi nghiên cứu còn trống trước khi đầu tư vào GĐ2–3.

- 🟡 Đọc khoảng 20 bài: Ludii/Digital Ludeme Project, GDL/GGP, OpenSpiel, GAVEL, Boardwalk, RuleSmith, Soemers và cộng sự, Tanaka và cộng sự, benchmark LLM chơi game
- ✅ Bảng: câu hỏi ứng viên × công trình gần nhất × khoảng trống còn lại
- ✅ Ghi `docs/research/literature-survey.md` (tóm tắt, không chép nguyên văn)
- ⬜ Chạy thử Ludii và OpenSpiel với caro và cá ngựa để có mốc so sánh

**Kết quả (2026-12-19):** [docs/research/literature-survey.md](docs/research/literature-survey.md). Đề xuất câu hỏi chính là số 1 (diff trên spec, kiểm bằng mô phỏng, phân loại lỗi), câu 3 làm phép kiểm chứng. Tạm thời 4/4 câu còn khoảng trống, nhưng ~25 bài mới đọc ở mức tóm tắt vì môi trường chặn arxiv.org; cần đọc toàn văn các bài ★ trước GĐ2.

**Cổng:** 0 câu hỏi còn trống → bỏ hướng bài báo, chỉ làm engine cá nhân (tối đa 60 giờ cho phần nghiên cứu).

### GĐ 0 · Nền móng (tuần 1–4)

**Engine (`crates/gm-core`, `crates/gm-cli`)**
- ✅ Cargo workspace, `rustfmt`, `clippy -D warnings`
- ✅ Rule Spec v0: thành phần (bàn là đồ thị ô), trạng thái, lượt, hành động (precondition/effect), sự kiện ngẫu nhiên, kết thúc, tham số biến thể; JSON Schema sinh bằng schemars
- ✅ Interface engine: `new_game(spec, seed, players)`, `legal_moves`, `apply`, `is_terminal`, `returns`, `clone`, `serialize`/`deserialize`; nút may rủi tường minh
- ✅ Spec cờ caro m,n,k trong `games/mnk/` kèm biến thể tham số (kích thước bàn, k)
- ✅ Biến thể tham số: áp tham số lên spec, kiểm bằng schema
- ✅ Mã băm nội dung spec (chuẩn hoá JSON rồi băm)
- ✅ Ghi ván (mã băm spec, seed, danh sách nước đi) và phát lại
- ✅ Property test (proptest): trạng thái kết thúc không còn nước đi; apply luôn trả trạng thái hợp lệ; phát lại đúng kết quả; cùng seed cùng ván
- ✅ Bộ test tham chiếu viết tay cho caro
- ✅ CLI: `gm play`, `gm simulate --games N --seed S`, `gm replay`, `gm bench`
- ✅ Benchmark ván ngẫu nhiên/giây/lõi

**Web (`apps/web`)**
- ✅ Astro + React + TypeScript; route `/`, `/guide`, `/guide/<game>`, `/play`
- ✅ Landing page: giới thiệu, game đang host, cách engine hoạt động
- ✅ `/guide`: luật chơi caro m,n,k và cá ngựa; mục "chơi tối ưu cho người" (nguyên tắc chung, đánh dấu chưa có số liệu engine)
- ✅ `/play`: bàn SVG cho caro, gọi qua interface `EngineClient`; bản mock TypeScript tạm thời cho tới khi có WASM
- ✅ Nút đăng nhập Google gọi `/api/auth/*`; hiển thị người dùng từ `/api/me`
- ✅ Build tĩnh ra `dist/`, phục vụ bằng Workers Static Assets

**API (`apps/api`)**
- ✅ Worker TypeScript (Hono), `wrangler.toml` với route `game.kokoroou.com/api/*`, binding D1
- ✅ Migration D1: `users`, `oauth_accounts`, `sessions`, `games`, `ratings`
- ✅ OAuth Google (OIDC, PKCE), kiểm `state` (GitHub đã làm rồi bỏ ngày 2026-12-19)
- ✅ Cookie phiên, `/api/me`, `/api/auth/logout`
- ✅ `POST /api/games` khung (kiểm tra đầu vào; phát lại bằng WASM để GĐ1)
- ✅ Test bằng vitest + pool Workers (miniflare), không gọi nhà cung cấp OAuth thật

**Repo**
- ✅ ROADMAP, CLAUDE.md, CI nền
- ✅ CI cho từng thành phần (Rust, web, API)

**Cổng GĐ0:** phát lại ván cho đúng kết quả; ≥ 1.000 ván ngẫu nhiên/giây/lõi với caro (đo trong CI chỉ để tham khảo, đo
chính trên máy cá nhân); web và API chạy cục bộ; CI xanh. Nếu 80 giờ chưa chạy được 2 game từ spec (tính tới đầu GĐ1)
thì xem lại hướng (chuyển sang OpenSpiel làm lõi).

**Kết quả GĐ0 (2026-12-19, PR #2–#5):** cổng đạt cho caro. Bench bản release 1 lõi: 15×15 k=5 khoảng 3.000 ván/giây (runner CI ~1.830), 3,3,3 khoảng 419.000 ván/giây; 10.000 ván tic-tac-toe ngẫu nhiên khớp tỉ lệ lý thuyết. Sai khác so với mục 5: `new_game` trả `Result`; khôi phục `State` từ JSON cần `Game` (`State::from_json`); `GameRecord` có thêm `game`, `params` tuỳ chọn. Hình JSON đầy đủ trong [ADR 0002](docs/adr/0002-rule-spec-v0.md). Web `/play` còn dùng mock TypeScript; Worker lưu ván với `verified=0`.

### GĐ 1 · Chơi được trên web, bot và đo lường (tuần 5–8)

**Tiến độ (2026-12-19):** đợt 1 (#11–#16) và đợt 2 (#18–#23) đã merge và deploy: `/play` chạy engine WASM trong Web Worker với caro và cá ngựa 2–4 người, bot Random/Dễ/Vừa/Khó (giới hạn mức theo cỡ bàn), xem lại ván; Worker phát lại ván bằng WASM (cá ngựa 4 người ~3,5 ms CPU đo cục bộ) và chơi người với người qua `/api/matches` (server gieo xúc xắc, giữ seed bí mật); `gm-mcp` 7 tool; `/guide/ludo` và số liệu cân bằng ([docs/research/balance](docs/research/balance/)). Quyết định: ván tự khai qua `POST /api/games` được kiểm luật nhưng **không tính hạng** (người gửi có thể tự đi cả hai bên; replay chưa đối chiếu xúc xắc với seed) — chỉ ván qua `/api/matches` tính hạng. Còn lại trước cổng: thử đăng nhập Google trọn vòng trên trình duyệt, chưa có UI cho chơi người với người, test Playwright tự động trong CI.

**Engine và bot**
- ✅ Spec cờ cá ngựa (2–4 người, xúc xắc, đá quân) + test tham chiếu viết tay (#15; primitive mới ở [ADR 0004](docs/adr/0004-ludo-primitives.md))
- ✅ Bot bậc 0 (ngẫu nhiên) và bậc 2 (MCTS/UCT có nút may rủi; chọn max^n, [ADR 0003](docs/adr/0003-mcts-multiplayer.md)) — crate `gm-bot` (#14)
- ✅ Độ khó theo số mô phỏng: Easy 100, Medium 1.000, Hard 5.000
- ✅ Mô phỏng hàng loạt song song (rayon) + Elo + khoảng tin cậy (Wilson); kết quả không phụ thuộc số luồng
- ✅ Báo cáo cân bằng một trang v0 (`gm report`): lợi thế người đi trước, độ dài ván, kỹ năng so với may rủi, tính kết thúc
- ✅ Đo lại: cá ngựa 4 người ~1.500 ván ngẫu nhiên/giây/lõi; phát lại một ván ~0,26 ms (native)

**WASM và web**
- ✅ `crates/gm-wasm` (wasm-bindgen), build trong CI (#12; ~160–190 KB gzip)
- ✅ `/play` thay mock bằng WASM trong Web Worker; caro và cá ngựa; chọn mức bot; xem lại ván
- ✅ `/guide` thêm số liệu từ báo cáo cân bằng (ví dụ lợi thế người đi trước, có khoảng tin cậy)

**API và triển khai**
- ✅ Worker phát lại ván bằng WASM trước khi ghi D1; ván với bot đánh dấu không tính hạng
- ✅ Chơi người với người không đồng bộ (mỗi nước là một request; chưa cần thời gian thực)
- ✅ Elo cho game 2 người, Weng-Lin cho game từ 3 người, cập nhật trong Worker (#11; bảng `rating_events`, idempotent; chỉ chạy với ván `verified`)
- 🟡 Tạo OAuth client Google (đã có secrets trong GitHub Actions); tạo `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (người dùng làm)
- ✅ Deploy từ GitHub Actions khi merge vào `main` (`.github/workflows/deploy.yml`): build web, D1 + migration, Worker `game-master` với custom domain `game.kokoroou.com`, secrets

**Skill cho AI cá nhân**
- ✅ `crates/gm-mcp` (rmcp): `list_games`, `new_game`, `legal_moves`, `play`, `suggest_move`; đầu ra JSON có schema ổn định
- ✅ Hướng dẫn cài MCP cục bộ trong `/guide` hoặc README

**Cổng GĐ1:** `game.kokoroou.com` chạy thật với landing, guide và play; chơi trọn một ván với luật gốc và một biến thể,
không có lỗi luật; một agent chơi hết ván chỉ qua MCP, không đọc mã; cùng seed chạy lại ra cùng số liệu.

### GĐ 2 · Luật chữ thành spec (tuần 9–12)

- ⬜ Game thứ ba: xúc xắc thu thập tài nguyên cỡ nhỏ (tự thiết kế, không chép game thương mại)
- ⬜ Biến thể cấu trúc trong Rule Spec (diff trên spec: thêm/bớt/sửa hành động hoặc điều kiện)
- ⬜ `pipeline/` Python: nhập → phân rã mệnh đề → sinh spec/diff → kiểm schema → sinh test → chạy test trên engine → sửa (≤ 3 vòng) → mô phỏng bắt lỗi cấu trúc → hỏi người dùng khi mơ hồ → chốt phiên bản kèm lịch sử quyết định
- ⬜ Bộ 10 biến thể có test tham chiếu viết tay, viết **trước** khi chạy thí nghiệm
- ⬜ Cache spec đã chốt; giới hạn chi phí LLM mỗi biến thể
- ⬜ MCP: `load_variant`, `explain_rules` (chỉ trả mệnh đề luật khớp, không gọi LLM khi chạy)
- ⬜ Web: trang tải biến thể từ mô tả bằng lời (chỉ người đã đăng nhập, có hạn mức)

**Cổng GĐ2:** ≥ 50% biến thể qua test tham chiếu sau tối đa 3 vòng sửa. Dưới 50% thì dừng câu hỏi nghiên cứu số 1, giữ
pipeline như công cụ hỗ trợ.

### GĐ 3 · Thích ứng với biến thể (tuần 13–20)

- ⬜ `crates/gm-py` (PyO3 + maturin); wheel build trong CI
- ⬜ Bot bậc 3: MCTS + mạng giá trị nhỏ học qua self-play; quần thể đối thủ cho game từ 3 người
- ⬜ Notebook Kaggle (chính) và Colab (debug); checkpoint lên Hugging Face private
- ⬜ Bộ thử: 3 game × ~5 biến thể ≈ 15 spec
- ⬜ So sánh zero-shot / tinh chỉnh / học lại: số ván self-play để đạt Elo mục tiêu
- ⬜ Xếp hạng quần thể (Nash averaging hoặc α-Rank) chạy theo lô ngoài Cloudflare
- ⬜ Báo cáo cân bằng đầy đủ: thêm người dẫn đầu bỏ xa, chiến lược thống trị; định nghĩa đo được cho kingmaking trước khi đưa vào
- ⬜ Kiểm sai lệch báo cáo nhanh (2.000 ván) so với mô phỏng dài (100.000 ván)
- ⬜ Cầu nối OpenSpiel (tuỳ chọn) để lấy bot chuẩn làm mốc
- ⬜ Checkpoint đã công bố đưa xuống trình duyệt cho `/play` mức khó nhất

**Cổng GĐ3:** kết quả đủ rõ để viết bản thảo (có mốc so sánh, ≥ 10.000 ván mỗi so sánh quan trọng, khoảng tin cậy).
Báo cáo nhanh lệch > 3 điểm % ở hơn 1/3 spec thì không viết bài cho câu hỏi số 3.

### GĐ 4 · Tích hợp và mở rộng (tuần 21–28)

- ⬜ MCP: `analyze_variant`; CLI có cùng bộ lệnh
- ⬜ Chế độ trợ lý "xem và gợi ý": nhập trạng thái hoặc dán biên bản nước đi; mặc định phân tích sau ván; không tự thao tác, không đọc màn hình
- ⬜ Bot bậc 4 (LLM đề xuất heuristic, engine đánh giá) ở chế độ thử nghiệm
- ⬜ Game có bài úp (thông tin ẩn)
- ⬜ Thêm game mới chỉ bằng spec; `/guide` sinh một phần từ spec
- ⬜ Lô kiểm tra định kỳ ván với bot nếu muốn tính hạng
- ⬜ PixiJS hoặc Three.js cho bàn cờ khi cần

**Cổng GĐ4:** agent chơi hết ván chỉ qua API; thêm game không phải sửa lõi.

### GĐ 5 · Phát hành và nghiên cứu (tuần 29+)

- ⬜ Chuyển repo sang public (kiểm secrets, giấy phép, không có rulebook có bản quyền)
- ⬜ Bộ biến thể chuẩn công khai + cách đo
- ⬜ Bản thảo arXiv; nhắm workshop hoặc IEEE CoG/AIIDE (kiểm lại hạn nộp)
- ⬜ Launch: landing cập nhật kết quả, bài viết, các kênh cộng đồng
- ⬜ Quan sát: log lỗi Worker, hạn mức D1/Workers

---

## 5. Interface giữa các thành phần (để làm song song)

**Engine (Rust, GĐ0)**
```
new_game(spec, seed: u64, players: u8) -> State
legal_moves(&State) -> Vec<Move>
apply(&State, &Move) -> Result<State, RuleError>
is_terminal(&State) -> bool
returns(&State) -> Vec<i64>        // điểm từng người, số nguyên
GameRecord { spec_hash, seed, players, moves: Vec<Move>, result }
```
`Move` và `State` serialize ra JSON ổn định để web, Worker và MCP dùng chung.

**Web ↔ engine (TypeScript, `apps/web/src/engine/`)**: interface `EngineClient` phản chiếu các hàm trên, trả Promise
(vì chạy trong Web Worker). GĐ0 dùng mock TS; GĐ1 thay bằng WASM mà không đổi interface.

**Web ↔ API (HTTP JSON, cùng origin)**
- `GET /api/auth/google/login` → chuyển hướng tới nhà cung cấp
- `GET /api/auth/google/callback` → tạo phiên, chuyển về `/play`
- `POST /api/auth/logout`
- `GET /api/me` → `{ user: { id, displayName, avatarUrl, providers: [...] } | null }`
- `POST /api/games` → nhận `GameRecord`; GĐ1 phát lại rồi ghi
- `GET /api/games/:id`, `GET /api/ratings/:game`

## 6. Câu hỏi mở

- Chơi với bot có bắt buộc đăng nhập không? (đề xuất: không)
- Ưu tiên sản phẩm dùng được hay đề tài báo? (ảnh hưởng thứ tự GĐ2 và GĐ3)
- Nhắm vai trọng tài/hướng dẫn hay đối thủ thích ứng trước?
- LLM nào để dịch luật, ngân sách mỗi lần dịch?
- ~~MCTS cho 3–4 người có may rủi~~ → chốt max^n UCT, mỗi ghế một giá trị (ADR 0003)
- Công thức đo kingmaking
- Thời điểm chuyển repo sang public (GitHub Actions miễn phí cho repo public; private có khoảng 2.000 phút/tháng)

## 7. Rủi ro chính

| Rủi ro | Cách giảm |
| --- | --- |
| Phạm vi phình to | Giữ cổng; bản đầu chỉ engine + 2 game + web + MCP |
| Rust làm chậm GĐ0–1 | Cổng 80 giờ; không tự viết lại thứ OpenSpiel/boardgame.io đã có |
| LLM hiểu sai luật nhưng qua test tự sinh | Test tham chiếu viết tay, duyệt test trọng yếu, hỏi lại khi mơ hồ |
| Trùng nghiên cứu đã có | GĐ R trước GĐ2 |
| Vượt gói miễn phí Cloudflare (10 ms CPU/request, 100k request/ngày, D1 100k ghi/ngày) | Đo thời gian phát lại ở GĐ1; bot chạy phía client; lô nặng chạy ngoài Cloudflare |
| Dùng trợ lý để gian lận trong game online | Không tự thao tác, không đọc màn hình; mặc định phân tích sau ván |
| Bản quyền luật | Không đưa nguyên văn rulebook vào repo; spec là mô tả tự viết |
