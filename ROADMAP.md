# Lộ trình: Game Master Engine

Engine board game chạy luật dưới dạng dữ liệu (kể cả biến thể), có bot thích ứng khi luật đổi và báo cáo cân bằng cho
từng biến thể. Một lõi Rust dùng cho web, dòng lệnh, MCP (trợ lý AI) và về sau Python.

Trang này ghi các giai đoạn, trạng thái, kiến trúc và interface giữa các thành phần. Cách đóng góp ở
[CONTRIBUTING.md](CONTRIBUTING.md).

Trạng thái: ⬜ chưa làm · 🟡 đang làm · ✅ xong

---

## 1. Sản phẩm

Toàn bộ chạy trên một Cloudflare Worker `game-master` với Workers Static Assets: file tĩnh của web được phục vụ thẳng,
chỉ `/api/*` chạy mã Worker. Một tên miền, cùng origin, không cần CORS.

| Đường dẫn | Nội dung | Thành phần |
| --- | --- | --- |
| `game.kokoroou.com` | Landing page: engine làm gì, game đang host | `apps/web` (trang tĩnh) |
| `/guide` | Luật chơi, biến thể, số liệu cân bằng (có khoảng tin cậy), mẹo chơi; phả hệ game ở `/guide/tree` | `apps/web` (Markdown/MDX) |
| `/play` | Chơi với bot (bot chạy WASM trong Web Worker trên máy người chơi) và người với người trên cùng một máy; xem lại ván | `apps/web` + `crates/gm-wasm` |
| `/api/*` | Tài khoản, ghi ván (Worker phát lại ván bằng engine trước khi ghi), chơi người với người, xếp hạng | `apps/api` (Hono) + D1 |

### Tài khoản và dữ liệu ván

- **Cần tài khoản để chơi.** Người chơi tạo tài khoản (hiện bằng Google; đăng nhập bằng email sẽ bổ sung sau) rồi mới
  vào ván, kể cả ván với bot.
- **Ván với bot giữ trên máy chủ tối đa 1 tuần**, sau đó tự xoá. Ván nào muốn giữ lâu thì tải về máy; có thể nhập lại
  file đó để xem lại.
- Định hướng: tách hai loại lịch sử. **Lịch sử ván đấu** (mã ván, các nước đi) giữ tối đa 7 ngày; **kết quả đấu** (kết
  quả cuối trận, không kèm nước đi) lưu lâu dài. Chi tiết ở mục "Sổ kết quả đấu" (GĐ 1).
- Ván người với người qua `/api/matches` được máy chủ kiểm từng nước và là loại ván duy nhất tính hạng.
- Phiên đăng nhập là cookie `HttpOnly; Secure; SameSite=Lax`; máy chủ chỉ lưu mã băm của token phiên. Chi tiết ở
  [apps/api/README.md](apps/api/README.md).

## 2. Kiến trúc

| Mảng | Lựa chọn |
| --- | --- |
| Lõi | Rust. WASM (wasm-bindgen) cho web và Worker, rmcp cho MCP, CLI; về sau PyO3 + maturin cho Python. Song song bằng rayon |
| Tất định | `rand_chacha` theo seed; luật chỉ tính số nguyên; không duyệt `HashMap` trong logic luật (dùng `BTreeMap`/`IndexMap`) |
| Rule Spec | JSON có schema (kiểu Rust + serde, JSON Schema sinh bằng schemars); mỗi spec có phiên bản và mã băm nội dung. Viết theo kiểu **khai báo** (precondition/effect trên tập primitive cố định), không script. Xem [ADR 0002](docs/adr/0002-rule-spec-v0.md) |
| Bot | Ngẫu nhiên và MCTS/UCT có nút may rủi, max^n cho nhiều người ([ADR 0003](docs/adr/0003-mcts-multiplayer.md)); tìm kiếm có hàm đánh giá dạng dữ liệu `games/<id>/bot.json` ([ADR 0010](docs/adr/0010-bot-heuristics.md)). Bot công khai chạy trong trình duyệt người chơi; ván với bot không tính hạng |
| Giao diện | TypeScript. Astro (landing, guide) + React cho `/play`; bàn 2D bằng SVG |
| Hạ tầng | Một Cloudflare Worker: static assets cho web + Hono cho `/api/*`; D1 (người dùng, phiên, ván, xếp hạng) |
| Xếp hạng | Elo cho game 2 người, Weng-Lin cho game từ 3 người; chỉ ván đã kiểm chứng |
| Pipeline dịch luật (GĐ2) | Python: LLM đề xuất spec/diff, engine kiểm chứng bằng test và mô phỏng |

## 3. Cấu trúc repo

```
crates/gm-core     lõi engine: Rule Spec, trình thông dịch, trạng thái, ghi/phát lại ván
crates/gm-bot      bot (ngẫu nhiên, MCTS), mô phỏng hàng loạt, Elo, báo cáo cân bằng
crates/gm-cli      dòng lệnh: chơi, mô phỏng, phát lại, benchmark, báo cáo
crates/gm-wasm     binding WASM cho web và Worker
crates/gm-mcp      máy chủ MCP qua stdio
crates/gm-py       binding PyO3 cho Python
games/             Rule Spec của từng game và biến thể (dữ liệu, không phải code)
apps/web           Astro: landing, /guide, /play
apps/api           Cloudflare Worker: tài khoản, ván, xếp hạng; migration D1
pipeline/          Python: luật chữ → spec/diff
docs/adr/          quyết định kiến trúc
docs/research/     kết quả đo đã công bố (báo cáo cân bằng)
research/          script chạy đo: đấu bot (Kaggle, máy riêng), sinh báo cáo cân bằng
```

---

## 4. Giai đoạn

| GĐ | Tên | Trạng thái | Tiêu chí hoàn thành |
| --- | --- | --- | --- |
| 0 | Nền móng | ✅ | Phát lại ván đúng kết quả; ≥ 1.000 ván ngẫu nhiên/giây/lõi với caro; web + API chạy cục bộ; CI xanh |
| 1 | Chơi được trên web, bot và đo lường | ✅ | Site chạy thật; chơi trọn ván caro và cá ngựa với bot MCTS; agent chơi hết ván chỉ qua MCP; số liệu có khoảng tin cậy |
| 2 | Luật chữ thành spec | 🟡 | Biến thể mô tả bằng lời được dịch thành spec qua bộ test tham chiếu viết tay |
| 3 | Thích ứng với biến thể | 🟡 | So sánh bot zero-shot / tinh chỉnh / học lại trên nhiều biến thể, có mốc và thống kê |
| 4 | Tích hợp và mở rộng | ⬜ | Thêm game mới chỉ bằng spec, không sửa lõi; xếp hạng giữa người chạy ổn định |
| 5 | Phát hành | ⬜ | Bộ biến thể chuẩn công khai; launch |

### Ưu tiên hiện tại: tích hợp và danh mục luật

Mục tiêu trước mắt: người dùng gắn được Game Master vào ứng dụng của họ. Hai mảng dưới đây làm trước các mục còn lại
của GĐ 1–5.

**API nước đi (tài liệu trước, bot sau)**

API v1 đã chạy trên máy chủ. Bản đầu chỉ cho game tất định, thông tin đầy đủ.

- ✅ Viết tài liệu API (OpenAPI + trang hướng dẫn tích hợp có ví dụ) trước khi thi công: [docs/api](docs/api/README.md),
  [ADR 0013](docs/adr/0013-integration-api.md)
- ✅ GMN1 cho ván chưa kết thúc và mã của từng nước
- ✅ Phiên ván 24 giờ (tối đa 10 mỗi tài khoản): tạo, liệt kê, xoá, gửi nước, lùi nước, khôi phục bằng `transcript`
- ✅ Gợi ý nước **ngẫu nhiên**; chưa chạy bot trên máy chủ
- ✅ Khoá API theo tài khoản (trang `/account/api-keys`), hạn mức lần gọi và credit
- ✅ Lớp `core` tách khỏi Cloudflare để sau đóng gói được thành container image
- 🟡 Nới trần: sinh mã nước đã rẻ hơn, bàn tối đa 625 ô và mỗi request nhận thêm nước. Trần `transcript` chưa nới được
  (khôi phục chủ yếu tốn ở kiểm luật), bàn từ 256 ô còn phải hạ
- ⬜ Sau đó: bot theo tier, game có ngẫu nhiên hoặc thông tin ẩn, MCP từ xa dùng chung hợp đồng

**Mức bot và bảng xếp hạng bot** (định hướng, chưa thi công)

Trên web, hầu hết các game có ba mức, lấy người chơi trung bình làm mốc:

| Mức | Trình độ nhắm tới |
| --- | --- |
| Dễ | Dưới người chơi trung bình |
| Trung bình | Xấp xỉ người chơi trung bình |
| Khó | Trên người chơi trung bình |

Mốc lấy từ kết quả ván thật giữa người và bot. Giai đoạn đầu chưa đủ kết quả thì dùng cấu hình mặc định hiện có.

Bot mạnh hơn mức Khó dành cho API sau này, có đánh số phiên bản và chia theo thời gian nghĩ mỗi nước:

| Tier | Thời gian mỗi nước |
| --- | --- |
| Thời gian thực | Dưới 1 giây |
| Suy nghĩ vừa | Từ 1 tới 10 giây |
| Suy nghĩ kỹ | Trên 10 giây, dưới 1 phút |

- ✅ Web chỉ còn ba mức Dễ, Trung bình, Khó
- ✅ Trên web, một mức bot chỉ bị tắt khi p90 thời gian đi nước trên 10 giây (90% số nước không lâu hơn), coi như thời
  gian người chơi quyết định nước tiếp theo. Còn tắt: Khó ở Cờ lật 10×10 và Cờ vua
- 🟡 Ván với bot của mọi game tự ghi vào lịch sử, kèm mức, phiên bản bot và thời gian nghĩ (giữ 7 ngày); sổ kết
  quả giữ lâu dài số nước và tổng thời gian nghĩ
- ⬜ Hiệu chỉnh ba mức theo tỉ lệ thắng của người chơi khi đủ số ván, có khoảng tin cậy
- ✅ Đánh số phiên bản bot (`games/bots.json`); ván đã ghi luôn biết do phiên bản nào chơi
- 🟡 Trang quản trị: bảng xếp hạng bot theo game (OpenSkill, trung vị và p90 thời gian mỗi nước); còn một số game chưa đo
  ([cách chạy](research/bot-ratings/README.md))
- ⬜ Bot theo tier cho API, làm sau khi API chạy

**Trang quản trị** (`/admin`)

Đã có: danh sách người chơi (tìm, lọc), chi tiết, khoá và mở khoá; bật tắt mức bot, số mô phỏng, mức mặc định; nhật ký
thao tác.

Số liệu:
- ✅ Nối lại thống kê: số ván và tỉ lệ thắng thua đọc sổ kết quả đấu (mục dưới), ván gần đây đọc lịch sử 7 ngày
- 🟡 Trang tổng quan: người dùng mới và đang hoạt động, số ván theo game, lần gọi API, credit, mức dùng hạn mức API (đã
  có); lỗi máy chủ và dung lượng D1 (đã có); mức dùng hạn mức D1/Workers (chưa, không đo được từ trong Worker)

Quản lý bot:
- ✅ Cấu hình cho mọi game có bot trên web
- ✅ Mỗi game một bảng, hiện thuật toán và số vòng của từng phiên bản; số major của phiên bản là thuật toán
- 🟡 Trang chi tiết cho một bot: kết quả đối đầu, điểm qua các lần tải (đã có); lịch sử phiên bản (mới có danh sách phiên bản
  hiện hành, chưa lưu ngày phát hành và thay đổi)
- ✅ Đánh dấu bot có OpenSkill cao nhất của mỗi bảng
- ✅ Chọn phiên bản bot cho mỗi mức thay vì sửa số vòng tự do
- ✅ Cho biết cấu hình đang có hiệu lực (người chơi nhận khi tải lại `/play`)
- ✅ Bỏ mức Ngẫu nhiên khỏi bảng cấu hình
- ✅ Bảng xếp hạng hiện số ván thắng, hoà, thua của mỗi bot
- ⬜ Cấu hình bot cho từng tier của API (`realtime`, `standard`, `deep`) theo từng game; hiện gợi ý chỉ chơi ngẫu nhiên.
  Cần chỗ chạy bot phía máy chủ trong ngân sách CPU của hạ tầng trước khi mở các tier này
- 🟡 Đổi xếp hạng từ Elo sang OpenSkill Plackett-Luce (mục dưới): trang quản trị đã xếp theo OpenSkill và không hiện Elo; dòng tic-tac-toe đã đo xong, các game khác chưa

**Xếp hạng bằng OpenSkill Plackett-Luce**

Mỗi board game (mỗi bộ luật có thang riêng) có một bảng xếp hạng, bot và người chơi dùng chung. Không cộng rating giữa các
game; bảng tổng hợp toàn nền tảng, nếu có, đếm số game đứng hạng cao hoặc percentile theo từng game.

- Mỗi đối thủ có `mu` (trình độ) và `sigma` (độ bất định), khởi đầu mặc định 25 và 25/3, người và bot như nhau
- Bảng sắp theo `ordinal = mu - 3·sigma`, hiện thêm `mu`, `sigma`, trạng thái và số ván thắng, hoà, thua
- Plackett-Luce không tự tính lợi thế vị trí, nên engine xử lý theo loại game:

| Loại game | Cách xử lý |
| --- | --- |
| Hai bên cân bằng | Rating trực tiếp |
| Đi trước có lợi thế nhẹ | Cân bằng số trận mỗi vị trí |
| Đi trước có lợi thế lớn | Đấu theo cặp, đổi vị trí |
| Đi trước gần như chắc thắng | Đấu hai lượt đổi vị trí, tính kết quả tổng |
| Game nhiều người | Plackett-Luce theo thứ hạng |

Lượt đấu hai ván cộng điểm cả hai ván (thắng 1, hoà ½), bên nhiều điểm hơn thắng lượt. Ở game mà hai bên chơi tối ưu
không phân được thắng thua, rating tiến gần nhau là đúng.

Trạng thái của bot:

| Trạng thái | Số ván | Điều kiện thêm | Trên bảng |
| --- | --- | --- | --- |
| Chưa xếp hạng | dưới 40 | | Không có hạng |
| Tạm tính | từ 40 | ≥ 5 đối thủ, ≥ 20 ván mỗi vị trí | Hiện, gắn nhãn chưa ổn định |
| Đã xếp hạng | từ 100 | ≥ 10 đối thủ ở nhiều mức sức mạnh; game bất cân xứng ≥ 50 ván mỗi vị trí | Bảng chính thức |
| Đã xác lập | từ 200 | `sigma` thấp, dữ liệu đa dạng | Bảng chính thức |

Trạng thái của người chơi theo số ván: 0–9 chưa xếp hạng, 10–19 tạm tính, 20–29 đủ điều kiện hiển thị, từ 30 đã xếp hạng.

Việc cần làm:

- ✅ Phân loại từng thang theo số liệu đo (tỉ lệ thắng theo ghế, tỉ lệ hoà), ghi trong dữ liệu xếp hạng ngoài Rule Spec để
  không đổi `spec_hash` làm mất kết quả đã đo
- 🟡 Đủ đối thủ: kế hoạch đấu của dòng tic-tac-toe đã có đấu vòng tròn đủ để đạt mốc đối thủ, đã chạy xong. Còn lại: các game
  khác, ghép cặp kiểu Swiss, bot chuẩn cố định làm tham chiếu
- ✅ Thứ tự cập nhật cố định và `tau = 0` cho bot (một phiên bản không đổi sức mạnh): rating kiểu này phụ thuộc thứ tự ván,
  mà cùng kết quả phải ra cùng số trên mọi máy
- ✅ Chuyển file kết quả của `gm ratings`, API nhận kết quả và trang quản trị sang `mu`, `sigma`; tính lại từ kết quả các ván đã có
- ⬜ Trước khi người chơi vào chung bảng với bot: máy chủ phải xác nhận được ván (nước của cả người và bot). Hiện ván với
  bot chạy trong trình duyệt, tự khai và không tính hạng; chỉ ván qua `/api/matches` tính hạng

**Sổ kết quả đấu (lưu lâu dài)**

Nguồn để tính lại điểm khi đổi thuật toán, phân tích độ cân bằng và sau này xếp hạng người chơi cùng bot. Điểm trên bảng
là số suy ra, tính lại được từ sổ.

| Loại lịch sử | Nội dung | Thời hạn |
| --- | --- | --- |
| Ván đấu | Mã ván, các nước đi | Tối đa 7 ngày |
| Kết quả đấu | Kết quả cuối trận, không có nước đi | Lâu dài |

Đã có một phần: máy chủ ghi mỗi ván bot được tải lên thành một dòng (thang, game, preset, `spec_hash`, seed, cấu hình hai
bot, ghế đi trước, kết quả, thời điểm). Dòng ván bot chưa có số nước, thời gian nghĩ và phiên bản bot. Ván của người đã ghi số nước và thời gian nghĩ từng ghế; chưa có lý do kết thúc khác ngoài luật.

- 🟡 Mỗi trận một dòng, chỉ thêm, không sửa: mã trận tăng dần do máy chủ cấp; game, preset, `spec_hash`, seed; từng ghế
  theo thứ tự đầu trận (người hay bot, phiên bản và cấu hình bot); thứ hạng cuối trận của từng ghế; lý do kết thúc (luật,
  chạm giới hạn nước, bỏ cuộc), số nước, số nước và tổng thời gian nghĩ của từng ghế, thời điểm, nguồn và mức xác thực; lượt đấu hai ván thì ghi mã lượt
- ✅ Gửi lại cùng kết quả không tạo dòng mới; kết quả từ nhiều máy được cấp mã theo một thứ tự cố định
- 🟡 Nạp các kết quả bot đã có vào sổ (nạp ở lần tải kết quả đầu tiên)
- ✅ Ghi kết quả ván của người ngay từ đầu dù chưa đưa lên bảng. Ván với bot do trình duyệt tự khai được đánh dấu chưa
  xác thực, không tính hạng
- ✅ Áp hạn 7 ngày cho mọi nơi đang giữ nước đi, kể cả ván người với người. Ghi kết quả vào sổ trước
  khi xoá
- ✅ Xoá tài khoản thì ẩn danh ghế trong sổ, không xoá dòng, để điểm của đối thủ vẫn tính lại được
- ⬜ Người chơi vào bảng khi điểm bot đã ổn định, tính từ các trận đã xác thực trong sổ

Sổ đủ để tính lại điểm và phân tích theo ghế, tỉ lệ hoà, độ dài ván. Phân tích từng nước thì không: ván giữa hai bot có
thể đấu lại từ seed và cấu hình khi engine và bot chưa đổi, ván của người thì không.

**Đấu bot phân tán**

Máy chạy đấu (Kaggle, Colab, máy cá nhân) xin việc từ máy chủ, thay cho việc chia phần bằng tay (`--shard`, vẫn giữ để
chạy không cần máy chủ). Chỉ nhận khoá API của quản trị.

- 🟡 Xin việc: client khai số lõi rảnh, RAM, thời gian định chạy, bản build engine và bot. Máy chủ giao lô (thang, hai
  bot, dải số thứ tự ván) vừa sức máy, theo chi phí ước tính mỗi ván; ưu tiên cặp còn thiếu ván hoặc đối thủ để đủ hạng.
  Đã có: khai số luồng và cỡ lô theo giây, lô lấy từ ván còn thiếu của kế hoạch; chưa khai RAM, chưa ưu tiên theo hạng
- ✅ Khoá lô có hạn: nhận lô bằng một lệnh ghi có điều kiện; client gia hạn khi còn chạy, hết hạn thì lô trở về hàng đợi.
  Ô nhớ tính theo lô, không theo từng ván
- ✅ Trả kết quả theo lô, mỗi lô chỉ được nhận một lần. Kết quả tới muộn được nhận nếu lô chưa có ai nộp; gửi lại không
  cộng hai lần
- ✅ Từ chối bản build khác bản máy chủ đang giao: khác mã thì cùng seed không còn ra cùng ván
- ✅ Huỷ khoá lô thủ công và theo dõi tiến độ, lô đang giữ trên trang quản trị
- ⬜ Đấu lại ngẫu nhiên một phần nhỏ số ván trên máy tin cậy để phát hiện kết quả sai

Đo tốc độ bot:

- 🟡 Trong sổ kết quả, mỗi ghế chỉ ghi số nước và tổng thời gian nghĩ (ván của người đã có, ván bot chưa)
- 🟡 Client đếm thời gian từng nước vào biểu đồ tần suất có các ô cố định theo thang log, gửi kèm lô; máy chủ cộng dồn
  theo (phiên bản bot, thang, bản build). Lấy trung vị và p90 từ đó: vài nước chậm bất thường không làm lệch, dung lượng
  không tăng theo số ván, không lưu thời gian từng nước
- 🟡 Chuẩn hoá theo máy: trước khi nhận việc client chạy một bài đo ngắn cố định, thời gian được quy về máy chuẩn trước
  khi vào ô. Số ván chạy song song không vượt số lõi vật lý
- 🟡 Trang quản trị hiện trung vị và p90 đo được thay cho ước lượng trong `apps/web/src/engine/bots.ts`, có hệ số quy đổi
  sang trình duyệt

Quản lý người chơi và ván:
- ✅ Xem lại ván trong lịch sử 7 ngày của người dùng khác (đi từng nước trên bàn cờ), và xoá ván
- ✅ Máy chủ ghi thời điểm từng nước của trận trực tuyến (ván với bot chơi trong trình duyệt vẫn do trình duyệt khai)
- ⬜ Hỗ trợ xét gian lận: thời gian từng nước, tỉ lệ trùng nước với bot mạnh, đánh dấu ván cần xem. Chỉ là dấu hiệu, người
  quản trị quyết định; ván do trình duyệt tự gửi không đủ làm bằng chứng
- ✅ Đăng xuất mọi phiên mà không khoá; xoá hẳn tài khoản đã khoá kèm dữ liệu
- ✅ Sắp xếp và lọc danh sách theo ngày tạo, lần hoạt động
- ✅ Lọc nhật ký theo người thực hiện, loại thao tác, thời gian

Quản lý API tích hợp:
- ✅ Mức dùng API của toàn hệ thống và từng tài khoản: lần gọi, credit đã dùng và còn lại theo ngày, phiên đang mở;
  xếp theo mức dùng, gồm cả tài khoản quản trị
- ✅ Xem khoá, phiên ván theo người dùng; thu hồi khoá, xoá phiên
- ✅ Đặt hạn mức riêng cho từng người dùng

**Trang cho người dùng và nhà phát triển**

Đã có: `/account` (tên hiển thị, handle, phiên đăng nhập, tải dữ liệu), `/account/api-keys` (tạo, đổi tên, thu hồi khoá,
tối đa 5 khoá; mức dùng và phiên ván).

Tích hợp API:
- ✅ Trang hướng dẫn tích hợp trên web `/developers` (tiếng Việt và tiếng Anh): bắt đầu nhanh, ví dụ curl và JavaScript,
  hành động của từng game, hạn mức, mã lỗi
- ✅ Tra cứu endpoint sinh từ `openapi.yaml`
- ✅ Liên kết từ trang chủ, thanh điều hướng và trang khoá API tới hướng dẫn
- ✅ Nhật ký thay đổi của API

Quản lý khoá và mức dùng:
- ✅ Lần dùng gần nhất của mỗi khoá, đổi tên khoá
- ✅ Credit còn lại hôm nay, lần gọi đã dùng, phiên đang mở và mức dùng vài ngày gần đây
- ✅ Liệt kê và xoá phiên ván API trên web
- ✅ Gọi thử API ngay trên trang

Tài khoản:
- ✅ Xem và đăng xuất các phiên đăng nhập
- ✅ Tải dữ liệu của mình, tự xoá tài khoản

**Danh mục khoảng 100 game phổ biến**
- ✅ Bản đồ game: chọn khoảng 100 game phổ biến hợp với dự án, nhóm theo họ và cơ chế, ghi quan hệ giữa các game:
  [docs/game-map.md](docs/game-map.md)
- 🟡 Mỗi game có trang luật trên `/guide`; **chưa cần chơi được** trên web (72 trên 100 game đã có trang luật; 28 game chơi được)
- ✅ Ghi rõ trạng thái từng game trên `/guide`: chỉ có luật, có Rule Spec, chơi được trên web
- 🟡 Luật tự viết, không chép rulebook có bản quyền; các trang "chỉ có luật" cần được rà lại, nhất là chỗ có dị bản

### GĐ 0 · Nền móng ✅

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
- ✅ Landing page, `/guide` cho caro m,n,k và cá ngựa
- ✅ `/play`: bàn SVG, gọi engine qua interface `EngineClient`
- ✅ Nút đăng nhập Google gọi `/api/auth/*`; hiển thị người dùng từ `/api/me`
- ✅ Build tĩnh ra `dist/`, phục vụ bằng Workers Static Assets

**API (`apps/api`)**
- ✅ Worker TypeScript (Hono), binding D1
- ✅ Migration D1: `users`, `oauth_accounts`, `sessions`, `games`, `ratings`
- ✅ OAuth Google (OIDC, PKCE), kiểm `state`
- ✅ Cookie phiên, `/api/me`, `/api/auth/logout`
- ✅ `POST /api/games` (kiểm tra đầu vào)
- ✅ Test bằng vitest + pool Workers (miniflare), không gọi nhà cung cấp OAuth thật

**Repo**
- ✅ CI cho từng thành phần (Rust, web, API)

**Kết quả:** đạt cho caro. Bench bản release 1 lõi: 15×15 k=5 khoảng 3.000 ván/giây, 3,3,3 khoảng 419.000 ván/giây;
10.000 ván tic-tac-toe ngẫu nhiên khớp tỉ lệ lý thuyết. So với mục 5: `new_game` trả `Result`; khôi phục `State` từ JSON
cần `Game` (`State::from_json`); `GameRecord` có thêm `game`, `params` tuỳ chọn. Hình JSON đầy đủ trong
[ADR 0002](docs/adr/0002-rule-spec-v0.md).

### GĐ 1 · Chơi được trên web, bot và đo lường 🟡

**Tiến độ:** `/play` chạy engine WASM trong Web Worker với caro và cá ngựa 2–4 người, bot Ngẫu nhiên/Dễ/Vừa/Khó (giới
hạn mức theo cỡ bàn), xem lại ván; Worker phát lại ván bằng WASM (cá ngựa 4 người ~3,5 ms CPU đo cục bộ) và chơi người
với người qua `/api/matches` (máy chủ gieo xúc xắc, giữ seed bí mật); `gm-mcp` 9 tool; `/guide/ludo` và số liệu cân bằng
([docs/research/balance](docs/research/balance/)). Ván tự khai qua `POST /api/games` được kiểm luật nhưng không tính hạng;
chỉ ván qua `/api/matches` tính hạng. **Chơi người với người trực tuyến và xếp hạng đang tạm ẩn trên web** (cờ trong
`apps/web/src/lib/features.ts`; API vẫn giữ), trọng tâm hiện tại là chơi trên cùng một máy. Đợt 3: tài khoản người chơi, `/login`, bắt buộc đăng nhập để chơi, `/play` hai bước,
trang quản trị, ký hiệu ghi ván GMN1 ([ADR 0005](docs/adr/0005-game-notation.md)), lưu ván 7 ngày kèm tải/nhập ván.
Danh mục hiện có 16 game chơi được trên `/play`, đều có bot. Đăng nhập Google và chơi trên site thật đã được kiểm.

**Engine và bot**
- ✅ Spec cờ cá ngựa (2–4 người, xúc xắc, đá quân) + test tham chiếu viết tay (primitive mới ở [ADR 0004](docs/adr/0004-ludo-primitives.md))
- ✅ Bot bậc 0 (ngẫu nhiên) và bậc 2 (MCTS/UCT có nút may rủi; max^n, [ADR 0003](docs/adr/0003-mcts-multiplayer.md)) — crate `gm-bot`
- ✅ Độ khó theo số mô phỏng: Dễ 100, Vừa 1.000, Khó 5.000
- ✅ Mô phỏng hàng loạt song song (rayon) + Elo + khoảng tin cậy (Wilson); kết quả không phụ thuộc số luồng
- ✅ Báo cáo cân bằng một trang v0 (`gm report`): lợi thế người đi trước, độ dài ván, kỹ năng so với may rủi, tính kết thúc
- ✅ Đo lại: cá ngựa 4 người ~1.500 ván ngẫu nhiên/giây/lõi; phát lại một ván ~0,26 ms (native)

**WASM và web**
- ✅ `crates/gm-wasm` (wasm-bindgen), build trong CI (~160–190 KB gzip)
- ✅ `/play` chạy WASM trong Web Worker; caro và cá ngựa; chọn mức bot; xem lại ván
- ✅ `/guide` thêm số liệu từ báo cáo cân bằng (có khoảng tin cậy)
- ✅ `/guide/tree`: sơ đồ phả hệ game vẽ từ `games/lineage.json`
- ✅ `/play` chia hai bước (cấu hình ván → trong ván), ẩn/hiện cài đặt và lịch sử, hộp thoại "Ván mới"
- ✅ UI chơi người với người trực tuyến qua `/api/matches` (caro, cá ngựa); đang tạm ẩn
- ✅ Test Playwright tự động trong CI
- ✅ Thả 4 quân, Mùa vụ, Kalah, Ô ăn quan, Nối điểm tạo ô, Cờ Mill, Cờ lật, Cờ đam, Cờ gánh, Oware, Đột phá, Cáo và chó săn trên
  `/play` và `/guide`
- ✅ Bot có hàm đánh giá cho mười game bàn cờ ([ADR 0010](docs/adr/0010-bot-heuristics.md))
- ✅ Giao diện và bot Cờ vua, Cờ tướng
- ✅ Lưu ván của mọi game lên máy chủ

**API và triển khai**
- ✅ Worker phát lại ván bằng WASM trước khi ghi D1; ván với bot đánh dấu không tính hạng
- ✅ Chơi người với người không đồng bộ (mỗi nước là một request)
- ✅ Elo cho game 2 người, Weng-Lin cho game từ 3 người, cập nhật trong Worker (bảng `rating_events`, idempotent; chỉ ván `verified`)
- ✅ Cấu hình OAuth và triển khai lần đầu lên `game.kokoroou.com`
- ✅ Deploy từ GitHub Actions khi merge vào `main` (`.github/workflows/deploy.yml`)
- ✅ Tài khoản người chơi (tạo khi đăng nhập lần đầu), `/login`, `/account`; chơi cần đăng nhập. Đăng nhập email: mới có interface
- ✅ Trang quản trị `/admin` (quyền theo danh sách email phía máy chủ): khoá tài khoản, nhật ký, cấu hình bot
- ✅ Ký hiệu ghi ván GMN1; lưu ván 7 ngày (`/api/archive`, cron dọn), yêu thích, tải và nhập tệp `.gmn`
- ✅ CI an ninh: action ghim SHA, gitleaks, zizmor, Dependabot, giới hạn body 1 MiB
- ✅ Giới hạn tần suất ghi cho `/api/*` và hạn mức tổng số ván mỗi người

**Skill cho AI cá nhân**
- ✅ `crates/gm-mcp` (rmcp): `list_games`, `new_game`, `legal_moves`, `play`, `suggest_move`, `load_variant`, `explain_rules`; đầu ra JSON có schema ổn định
- ✅ Hướng dẫn cài MCP cục bộ ([crates/gm-mcp/README.md](crates/gm-mcp/README.md))

**Tiêu chí:** site chạy thật với landing, guide và play; chơi trọn một ván với luật gốc và một biến thể, không có lỗi luật;
một agent chơi hết ván chỉ qua MCP, không đọc mã; cùng seed chạy lại ra cùng số liệu.

### GĐ 2 · Luật chữ thành spec 🟡

- ✅ Game thứ ba "Mùa vụ": xúc xắc thu thập tài nguyên, tự thiết kế ([ADR 0007](docs/adr/0007-harvest-and-for-each-player.md)); có trên web
- ✅ Biến thể cấu trúc trong Rule Spec: diff trên spec, `gm variant apply|diff` ([ADR 0006](docs/adr/0006-structural-variants.md))
- ✅ Phả hệ game trong spec (`lineage`), `gm lineage`
- 🟡 `pipeline/` Python: nhập → phân rã mệnh đề → sinh spec/diff → kiểm schema → sinh test → chạy test trên engine → sửa (≤ 3 vòng) → mô phỏng bắt lỗi cấu trúc → hỏi người dùng khi mơ hồ → chốt phiên bản kèm lịch sử. Mới kiểm với LLM giả; chỉ dịch biến thể của game đã có spec
- ✅ Bộ 10 biến thể có test tham chiếu viết tay (`gm reftest`), viết **trước** khi chạy pipeline
- ✅ Cache spec đã chốt; giới hạn chi phí LLM mỗi biến thể
- ✅ MCP: `load_variant`, `explain_rules` (chỉ trả mệnh đề luật khớp, không gọi LLM khi chạy)
- ⬜ Web: trang tải biến thể từ mô tả bằng lời (chỉ người đã đăng nhập, có hạn mức)

### GĐ 3 · Thích ứng với biến thể

- ✅ `crates/gm-py` (PyO3 + maturin); wheel build trong CI
- ⬜ Bot bậc 3: MCTS + mạng giá trị nhỏ học qua self-play; quần thể đối thủ cho game từ 3 người
- ⬜ Notebook huấn luyện
- ⬜ So sánh zero-shot / tinh chỉnh / học lại: số ván self-play để đạt Elo mục tiêu
- ⬜ Xếp hạng quần thể (Nash averaging hoặc α-Rank) chạy theo lô ngoài Cloudflare
- ⬜ Báo cáo cân bằng đầy đủ: thêm người dẫn đầu bỏ xa, chiến lược thống trị, kingmaking (sau khi có định nghĩa đo được)
- ⬜ Kiểm sai lệch báo cáo nhanh (2.000 ván) so với mô phỏng dài (100.000 ván)
- ⬜ Cầu nối OpenSpiel (tuỳ chọn) để lấy bot chuẩn làm mốc
- ⬜ Đưa mô hình đã huấn luyện xuống trình duyệt cho `/play` mức khó nhất

### GĐ 4 · Tích hợp và mở rộng

- ✅ MCP: `analyze_variant`; CLI có cùng bộ lệnh
- ⬜ Chế độ trợ lý "xem và gợi ý": nhập trạng thái hoặc dán biên bản nước đi; mặc định phân tích sau ván; không tự thao tác, không đọc màn hình
- ⬜ Bot bậc 4 (LLM đề xuất heuristic, engine đánh giá) ở chế độ thử nghiệm
- ⬜ Game có bài úp (thông tin ẩn)
- 🟡 Thêm game mới chỉ bằng spec ([kế hoạch danh mục](docs/catalog-plan.md)): đã thêm mảng và vòng lặp có chặn
  ([ADR 0008](docs/adr/0008-arrays-and-bounded-loops.md)), primitive bàn cờ ([ADR 0009](docs/adr/0009-board-primitives.md)),
  đi quân và chiếu ([ADR 0011](docs/adr/0011-check-and-sliding.md)); bốn game mới chỉ bằng spec
  ([ADR 0012](docs/adr/0012-data-only-games.md))
- ⬜ `/guide` sinh một phần từ spec
- ⬜ Lô kiểm tra định kỳ ván với bot nếu muốn tính hạng
- ⬜ PixiJS hoặc Three.js cho bàn cờ khi cần

### GĐ 5 · Phát hành

- ⬜ Bộ biến thể chuẩn công khai + cách đo
- ⬜ Landing cập nhật kết quả, bài viết giới thiệu
- 🟡 Quan sát: đã đếm lỗi Worker và dung lượng D1; mức dùng hạn mức D1/Workers chưa đo

---

## 5. Interface giữa các thành phần

**Engine (Rust)**
```
new_game(spec, seed: u64, players: u8) -> Result<State>
legal_moves(&State) -> Vec<Move>
apply(&State, &Move) -> Result<State, RuleError>
is_terminal(&State) -> bool
returns(&State) -> Vec<i64>        // điểm từng người, số nguyên
GameRecord { spec_hash, seed, players, moves: Vec<Move>, result }
```
`Move` và `State` serialize ra JSON ổn định để web, Worker và MCP dùng chung (hình đầy đủ ở
[ADR 0002](docs/adr/0002-rule-spec-v0.md)).

**Web ↔ engine (TypeScript, `apps/web/src/engine/`)**: interface `EngineClient` phản chiếu các hàm trên, trả Promise
(vì chạy trong Web Worker).

**Phả hệ game (`games/lineage.json`)**: `{ "nodes": [{ "id", "name", "spec"? }], "edges": [{ "from", "to", "kind" }] }`,
`kind` là `variant_of` (from là biến thể của to) hoặc `combines` (from kết hợp từ to). Trang `/guide/tree` vẽ từ file này;
khi chưa có file thì suy từ các `games/*/spec.json`.

**Web ↔ API (HTTP JSON, cùng origin)**
- `GET /api/auth/google/login` → chuyển hướng tới nhà cung cấp
- `GET /api/auth/google/callback` → tạo phiên, chuyển về `/play`
- `POST /api/auth/logout`
- `GET /api/me` → `{ user: { id, displayName, avatarUrl, providers: [...] } | null }`
- `POST /api/games` → nhận `GameRecord`, phát lại rồi ghi
- `GET /api/games/:id`, `GET /api/ratings/:game`
- `/api/matches/*` → chơi người với người; danh sách đầy đủ ở [apps/api/README.md](apps/api/README.md)
