# ADR 0005: Ký hiệu ghi ván GMN1 và lưu ván có hạn

- Trạng thái: chấp nhận (GĐ1)
- Ngày: 2026-12-19
- Phạm vi: `crates/gm-core` (module `notation`), `crates/gm-wasm`, `apps/api` (migration 0006, `/api/archive`),
  `apps/web` (component `GameArchive`)

## Bối cảnh

`GameRecord` JSON (ADR 0002) đầy đủ nhưng dài: mỗi nước là `{"action":"place","args":{"cell":112}}`, ván cá ngựa
4 người có ~1.900 nước kể cả tung và kết quả xúc xắc (~55 KB). Người chơi cần tải về và nhập lại các ván yêu thích,
còn máy chủ chỉ giữ ván với bot tối đa 1 tuần. Cần một dạng văn bản: ngắn, đọc được bằng mắt, phát lại đúng 100% bằng
engine, và không viết code riêng theo tên game (luật là dữ liệu).

### Khảo sát (2026-12-19, tóm tắt, không chép nguyên văn)

- **Cờ vua:** PGN gồm các cặp thẻ (tag pair) rồi phần nước đi SAN; là chuẩn trao đổi chung. Nhiều game khác làm
  định dạng riêng theo khuôn PGN: Portable Draughts Notation (cờ đam), Portable Tak Notation (Tak)
  ([PGN](https://en.wikipedia.org/wiki/Portable_Game_Notation), [PDN](https://en.wikipedia.org/wiki/Portable_Draughts_Notation),
  [PTN](https://ustak.org/portable-tak-notation/)).
- **Cờ cá ngựa / Ludo, Pachisi, Parcheesi, Mensch ärgere Dich nicht:** không tìm thấy ký hiệu ghi ván chuẩn nào;
  tài liệu về các game này chỉ nói luật, lịch sử và luật nhà (house rules) — một bản ghi phải nêu rõ luật nhà nào được
  dùng ([Mensch ärgere Dich nicht](https://en.wikipedia.org/wiki/Mensch_%C3%A4rgere_Dich_nicht), [Ludo](https://en.wikipedia.org/wiki/Ludo)).
- **Game xúc xắc gần nhất có chuẩn là cờ thỏ cáo (backgammon):** ký hiệu Magriel (từ 1976) ghi số xúc xắc trước rồi
  các bước `từ/đến`, `*` cho đá quân; GNU Backgammon và SGF cho backgammon dùng cùng ý
  ([Backgammon notation](https://en.wikipedia.org/wiki/Backgammon_notation), [SGF backgammon](https://www.red-bean.com/sgf/backgammon.html)).
  Ta lấy ý "xúc xắc rồi nước đi" từ đây.
- **Gomoku/Renju:** bàn 15×15, cột chữ `a`–`o`, hàng số 1–15 tính từ dưới, tâm là `h8`; Luật quốc tế của RIF có mục
  ghi biên bản ván ([RIF rules](https://renju.se/rif/rifrules.htm), [Renju](https://en.wikipedia.org/wiki/Renju)).
  Gomocup (giải bot, bàn 15×15 và 20×20) ghi nước dạng hai số `x,y` và lưu replay đuôi `.psq`
  ([Gomocup](https://gomocup.org/detail-information/), [kết quả 2009](https://gomocup.org/results/gomocup-result-2009/)).
  Go/Renju trên máy thường dùng SGF (cặp thuộc tính–giá trị) ([SGF](https://en.wikipedia.org/wiki/Smart_Game_Format)).
- **Ludii:** lưu "trial" (lịch sử nước đi + xếp hạng) trong bộ nhớ, không có ký hiệu văn bản gọn công bố
  ([Ludii terminology](https://ludiitutorials.readthedocs.io/en/latest/ludii_terminology.html)).

Hạn chế: môi trường làm việc chặn renju.se và wikipedia.org nên chi tiết RIF/PSQ lấy từ kết quả tìm kiếm, chưa đọc
toàn văn; cách đánh số `h8` theo quy ước phổ biến của renju.

## Quyết định

### 1. Định dạng GMN1

Văn bản UTF-8, phần mở rộng `.gmn`. Dòng đầu là header, phần còn lại là chuỗi nước đi (movetext).

```text
GMN1 mnk #51ff0cfe P2 W0
h8i8h9i9h10i10h7i7h6
```

**Header** — các trường cách nhau bởi dấu cách, theo thứ tự:

| Trường | Ví dụ | Ý nghĩa |
| --- | --- | --- |
| `GMN1` | | tên + phiên bản định dạng (bắt buộc, đứng đầu) |
| id game | `ludo` | `games/<id>/spec.json` (bắt buộc, thứ hai) |
| `@preset` | `@tictactoe` | preset (tuỳ chọn) |
| `tên=số` | `k=4` | ghi đè tham số sau preset; tên viết thường |
| `#hex` | `#51ff0cfe` | 8 ký tự đầu của mã băm spec đã giải; phải khớp khi đọc |
| `P<n>` | `P4` | số người chơi (bắt buộc) |
| `S<seed>` | `S42` | seed ván; bỏ khi bằng 0 |
| `S<seed>~` | `S42~` | như trên, và **không ghi kết quả may rủi**: đọc lại thì rút từ seed |
| `W<ghế>` / `W-` | `W0` | ghế thắng / hoà; không có khi ván chưa xong; phải khớp kết quả phát lại |
| `M<n>` | `M12` | số nước đã đi, kể cả nước bắt buộc và kết quả may rủi; bộ ghi chỉ thêm khi ván chưa xong (mục 5) |
| `N<ghế>=tên` | `N0=Lan%20Anh` | tên hiển thị; mã hoá `%XX` cho khoảng trắng, `%`, `=` (chữ Việt giữ nguyên) |
| `KHOÁ=giá trị` | `D=2026-12-19` | thẻ khác (khoá viết hoa); giữ lại, không kiểm |

Bộ ghi chọn cách viết biến thể ngắn nhất (ghi đè mặc định, hoặc preset + ghi đè preset); nếu người chơi đã chọn một
preset thì giữ tên preset cho dễ đọc.

**Movetext** — mỗi token là một nước; bảng chữ suy ra từ spec, không từ tên game:

- **Kết quả may rủi:** số mặt xúc xắc (`1`..`6`); mặt trùng nhau hoặc `weighted` thì ghi chỉ số kết quả.
- **Nước người chơi:** chỉ ghi đối số. Đối số `cell` trên bàn lưới → toạ độ: cột chữ (`a`..`z`, `aa`..), hàng số
  đếm từ dưới lên (hàng 0 của engine là hàng trên cùng, nên `h8` là tâm bàn 15×15 như renju). Đối số `range` có cận
  hằng và ≤ 26 giá trị → một chữ (`a` = giá trị nhỏ nhất, ví dụ ngựa số 0). Còn lại → số thập phân; hai số liền nhau
  cách bằng `,`.
- Khi hai nước hợp lệ có cùng chuỗi đối số, thêm chữ đầu viết hoa của hành động (`Ea`, `Ma`); vẫn trùng thì
  `[enter]a`. Bộ ghi luôn chọn dạng ngắn nhất phân biệt được trong các nước hợp lệ lúc đó.
- **Nước bắt buộc không ghi:** khi chỉ có một nước hợp lệ (tung xúc xắc, `pass` vì không đi được, ngựa duy nhất đi
  được, xúc xắc một mặt) thì bỏ qua; bộ đọc tự đi.
- **Ghép không dấu cách.** Chỉ chèn một dấu cách khi token là tiền tố của một token hợp lệ khác ở cùng thế cờ (ví dụ
  `a1` với `a10` trên bàn 15 hàng). Bộ đọc bỏ qua khoảng trắng và chú thích `;` tới cuối dòng, rồi so khớp dài nhất
  với các token hợp lệ của thế cờ hiện tại, nên không mơ hồ.
- Chế độ `pretty` (cho file tải về): thêm dấu cách khi đổi người chơi và xuống dòng ở 72 ký tự; đọc như bản gọn.

Cá ngựa luật gốc, ghi xúc xắc, bản pretty. Đọc: ghế 0 tung 3 (không đi được, tự bỏ lượt), ghế 1 tung 1, ...;
`6b5` = tung 6, ra ngựa `b`, được tung thêm 5 và chỉ có một nước nên tự đi; `6c66` = tung 6 ra ngựa `c`, tung thêm
6 (một nước, tự đi), lần 6 thứ ba thì mất lượt:

```text
GMN1 ludo #a8742cce P4 S1 W3
3 1 4 2 2 5 3 1 6b5 3 4 1 2 3 2 6c66 1 3 3 3 1 1 2 4 2 1 1 6a5a 1 4 5 5 ...
```

Cùng ván, xúc xắc suy từ seed (chỉ còn các lựa chọn ngựa khi có từ hai lựa chọn trở lên):

```text
GMN1 ludo #a8742cce P4 S1~ W3
bcaaabbacddddbacdcccbcbbcddbdbbcddbbdcaaaccbabbcccddabbdbcabbdaddada...
```

### 2. Độ dài (200 ván ngẫu nhiên mỗi loại, `cargo run -p gm-core --release --example notation_sizes`)

| Ván | JSON `GameRecord` | GMN1 gọn, `S~` | GMN1 gọn, ghi xúc xắc | GMN1 pretty |
| --- | --- | --- | --- | --- |
| Caro 15×15 (~110 nước) | 4.385 | 298 | 298 | 399 |
| Cá ngựa 2 người | 20.767 | 137 | 331 | 500 |
| Cá ngựa 4 người (~1.900 nước) | 55.635 | 271 | 800 | 1.256 |

(trung bình, số ký tự kể cả header ~30 ký tự). Ván thật với người hoặc bot giỏi ngắn hơn ván ngẫu nhiên.

### 3. Cài đặt và bảo đảm

- `gm_core::notation`: `encode` / `encode_with_variant` (record → văn bản, chọn chế độ `auto|explicit|seed`;
  `auto` dùng `S~` khi mọi kết quả may rủi khớp seed), `decode` (văn bản → nước đi + trạng thái, phát lại bằng
  engine, kiểm id game, mã băm, kết quả), `Header::parse`. Không có nhánh theo id game.
- Bộ đọc giới hạn 200.000 nước (kể cả nước tự đi) để đầu vào xấu không treo Worker.
- Property test (`crates/gm-core/tests/notation.rs`): caro m,n,k ngẫu nhiên, dice-race và cá ngựa với mọi tổ hợp
  tham số, xúc xắc theo seed hoặc tự do, gọn hoặc pretty: record → GMN1 → record giống hệt và `replay` qua được.
- `gm-wasm`: `notationEncode(spec, variant, record, options)`, `notationHeader(text)`, `notationDecode(spec, text)`;
  lỗi trả `{ok:false, code, message}` với mã ổn định (`bad_header`, `wrong_game`, `bad_variant`,
  `spec_hash_mismatch`, `setup_failed`, `bad_token`, `illegal_move`, `result_mismatch`, `move_count_mismatch`,
  `too_long`).

### 4. Lưu trữ có hạn (migration 0006)

- Bảng `archived_games`: mỗi ván người chơi ghi lại (thường là ván với bot) lưu **chuỗi GMN1 gọn** thay cho JSON
  nước đi, kèm cột tóm tắt (game, số người, kết quả, số nước) để liệt kê nhanh; `expires_at = created_at + 7 ngày`.
- `favorite` chỉ là dấu để người chơi lọc và nhớ tải về; **ván yêu thích cũng hết hạn sau 7 ngày** (không có lưu
  vĩnh viễn ở bản miễn phí). Nhập lại file `.gmn` tạo bản ghi mới, cũng hết hạn sau 7 ngày.
- Cron Trigger của Worker (mỗi giờ) xoá các dòng `expires_at < now`; các truy vấn đọc cũng lọc `expires_at > now`
  nên ván quá hạn không hiện ra kể cả khi cron chưa chạy.
- Máy chủ luôn phát lại bằng engine trước khi ghi (khi lưu ván và khi nhập file); file nhập sai bị từ chối 422.
- Ván ở đây không tính hạng (giống `POST /api/games`).
- "Ván của tôi" lọc theo người gửi đã đăng nhập (`user_id`), không theo `seats[].userId` tự khai; khi lưu, ghế người
  dùng chỉ được là chính người gửi.
- Hạn mức: tối đa 200 ván còn hạn mỗi người; đủ trần thì bỏ ván cũ nhất chưa yêu thích. Tệp nhập ≤ 64 KB (dưới trần 1 MiB
  chung của API).
- Cron cũng xoá lịch sử ván khác quá 7 ngày (trận trực tuyến, `games`; kết quả giữ trong sổ, xem
  [apps/api/README.md](../../apps/api/README.md)), phiên và đăng ký dở dang đã hết hạn.
- Web: `apps/web/src/components/GameArchive.tsx` gắn cuối bảng lịch sử và ở bước "Ván mới": ván xong tự lưu, danh
  sách ván, yêu thích, tải `.gmn`, mở tệp `.gmn` (máy chủ kiểm rồi lưu bản mới) hoặc tệp JSON cũ.

### 5. Ván chưa kết thúc và mã của từng nước (bổ sung 2026-12-22)

**Ván chưa kết thúc.** Movetext bỏ qua nước bắt buộc, nên với ván dở dang nó không cho biết các nước bắt buộc ở cuối
(tung, bỏ lượt, kết quả may rủi theo seed) đã đi hay chưa. Trường `M<n>` ghi rõ điều đó:

```text
GMN1 mnk #51ff0cfe P2 M2
h8i9
```

- Có `M<n>`: bộ đọc dừng đúng sau `n` nước. Movetext thiếu nước, hoặc ván kết thúc trước đó, thì báo
  `move_count_mismatch`; còn thừa chữ thì báo `bad_token`.
- Không có `M`: như trước, bộ đọc tự đi các nước bắt buộc tới khi gặp lựa chọn hoặc hết ván. Mọi tệp `.gmn` cũ đọc ra
  cùng kết quả, và ván đã xong vẫn được ghi y như cũ. Bộ đọc bản cũ từ chối `M<n>` (`bad_header`) chứ không đọc sai.
- `encode_moves` ghi từ danh sách nước, không cần kết quả ván.

**Mã nước** là token của một nước tại một thế cờ, dùng riêng ngoài movetext (ví dụ trong API):

- Luôn là dạng ngắn nhất phân biệt được trong các nước hợp lệ lúc đó. Nước bắt buộc cũng có mã, dù movetext không ghi
  (`R` = tung, `P` = bỏ lượt).
- Mã chỉ có nghĩa tại thế cờ của nó; cùng một nước có thể có mã khác ở thế cờ khác.
- Khi đọc, mã phải khớp trọn vẹn (không bỏ qua khoảng trắng hay chú thích) và nhận cả dạng dài (`[enter]a`). Mã không
  chỉ tới nước hợp lệ nào, kể cả ô đã có quân, báo `bad_token`; nước (object) không hợp lệ báo `illegal_move`.
- `gm_core::notation`: `coded_moves`, `move_code`, `move_from_code`. `gm-wasm`: `notationEncodeMoves`,
  `WasmGame.codedMoves`, `moveCode`, `moveFromCode`.

### 6. Tự ghi ván (bổ sung 2026-12-22)

- Web tự gửi ván khi kết thúc, và gửi ván dở khi người chơi mở ván khác hoặc rời trang (nếu người đã đi ít nhất một
  nước). Mỗi ván có một `id` do web sinh, nên gửi lại hay chơi tiếp thì cập nhật cùng bản ghi. Không cần cột mới: ván dở
  nhận ra từ header (không có `W`), mức và phiên bản bot nằm trong JSON `seats`.
- Máy chủ nhận mọi game trong danh mục của API v1, thử lần lượt các bản spec còn giữ tới bản khớp mã băm.
- Máy chủ phát lại cả ván khi lưu, nên việc ghi và đọc GMN1 không được tạo chuỗi cho mọi nước hợp lệ: `gm-core` chỉ dựng
  phần đối số trong một bộ đệm chung rồi so khớp. Văn bản ghi ra không đổi. Đo trong Node với ván ngẫu nhiên dài (ms):

  | Ván | Ghi: trước → sau | Đọc: trước → sau |
  | --- | --- | --- |
  | Caro 15×15, 162 nước | 17,5 → 1,6 | 17,4 → 1,8 |
  | Caro 19×19, 174 nước | 36,9 → 3,4 | 37,3 → 3,5 |
  | Cờ vua, 380 nước | 13,7 → 9,1 | 14,2 → 8,4 |
  | Cờ tướng, 565 nước | 21,2 → 9,3 | 20,9 → 10,5 |

## Phương án đã loại

- **PGN đầy đủ với thẻ `[Key "value"]` mỗi dòng:** quen thuộc nhưng header dài gấp ~3; GMN1 giữ ý tag pair trên một
  dòng.
- **SAN kiểu "từ ô → đến ô" cho cá ngựa:** dài hơn và thừa — với progress trên đường, chỉ cần biết ngựa nào; ô đích
  suy ra được.
- **Ghi chỉ số nước trong danh sách nước hợp lệ (base-N):** gọn hơn chút nhưng không đọc được và phụ thuộc thứ tự
  liệt kê của engine; đổi thứ tự là hỏng mọi file cũ.
- **Toạ độ kiểu Gomocup `x,y` hoặc số ô:** không đọc được bằng mắt như `h8`, dài hơn ~2 lần.
- **Luôn bỏ xúc xắc khi có seed:** ván qua `/api/matches` cũng theo seed, nhưng nếu một bản ghi có kết quả may rủi
  không khớp seed (ví dụ nhập tay), chế độ `auto` tự chuyển sang ghi xúc xắc thay vì báo lỗi.
- **Ghi cả nước bắt buộc ở cuối ván dở dang thay cho `M<n>`:** bộ đọc cũ đã tự đi các nước đó nên sẽ hiểu sai văn bản.
- **Thẻ tự do `KHOÁ=giá trị` cho số nước:** bộ đọc cũ bỏ qua thẻ lạ nên có thể đọc thừa nước mà không báo lỗi.
- **Lưu ván yêu thích vĩnh viễn:** tốn D1 và cần chính sách dữ liệu; người chơi tự giữ file `.gmn`.

## Hệ quả

- Ký hiệu đọc được phụ thuộc spec: đổi spec (mã băm khác) thì file cũ báo `spec_hash_mismatch`; cần giữ spec cũ nếu
  muốn đọc lại (giống `GameRecord`).
- Movetext của cá ngựa chế độ `S~` gần như không đọc được bằng mắt (chỉ còn lựa chọn ngựa); file tải về dùng chế độ
  ghi xúc xắc + pretty.
- Phase "tung" tự đi nên file không thấy chữ `roll`; chú thích `;` cho phép người chơi ghi nhận xét.
