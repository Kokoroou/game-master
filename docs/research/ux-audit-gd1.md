# Đánh giá UI/UX và trợ năng của `apps/web` (đầu GĐ1)

Ngày: 2026-12-19. Phạm vi: `apps/web/src` (layout, trang `/`, `/guide`, `/guide/[slug]`, `/play`, bàn caro, nút đăng nhập) và `apps/web/public/_headers`.

## 1. Phương pháp

- **Skill `web-design-guidelines`** (Vercel Web Interface Guidelines, bản `references/command.md`): rà từng file UI theo các nhóm quy tắc Accessibility, Focus, Forms, Animation, Typography, Content, Touch, Layout, Dark mode, i18n, Hover, Copy.
- **Skill `wcag-audit-patterns`**: rà WCAG 2.2 AA theo các tiêu chí tương phản (1.4.3, 1.4.11), bàn phím (2.1.1), focus nhìn thấy (2.4.7, 2.4.11), kích thước đích chạm (2.5.8), nhãn và tên (1.3.1, 4.1.2), cấu trúc heading và landmark (1.3.1, 2.4.1, 2.4.6), ngôn ngữ (3.1.1), thông báo trạng thái (4.1.3), giảm chuyển động (2.3.3).
- **Kiểm bằng trình duyệt** (Chromium + Playwright, bản build `astro preview` cục bộ): chụp 5 trang (`/`, `/guide`, `/guide/mnk`, `/guide/ca-ngua`, `/play`) ở 375, 768, 1280 px (deviceScaleFactor 1); đo cuộn ngang, chiều cao header, đích chạm nhỏ hơn 24 px, thứ tự heading; chơi một ván 3×3 chỉ bằng bàn phím (Tab, Enter, mũi tên); thử bàn 15×15 ở 375 px. So đối chiếu với site thật (chỉ đọc). Không có API cục bộ nên nút đăng nhập ở trạng thái "chưa dùng được".
- Giới hạn: chưa chạy trình đọc màn hình thật (chỉ đối chiếu cây trợ năng và thuộc tính ARIA); chưa đo tương phản tự động toàn trang (kiểm tay các cặp màu trong `global.css`, đều đạt 4.5:1 trở lên).

## 2. Phát hiện

Mức: **N** nghiêm trọng, **S** nên sửa, **G** gợi ý. Cột "Trạng thái": Đã sửa (trong PR này) hoặc Để lại.

| # | Mức | File:dòng (trước khi sửa) | Phát hiện | Trạng thái |
| --- | --- | --- | --- | --- |
| 1 | N | `components/Board.tsx:30,36` (ban đầu `global.css` `.board { max-width:100% }`) | Bàn 15×15 trên 375 px bị co SVG, mỗi ô chỉ còn khoảng 21 px: dưới đích chạm tối thiểu 24 px (WCAG 2.5.8), khó bấm | Đã sửa: bàn giữ cỡ ô thật (42 px), `board-wrap` cuộn ngang |
| 2 | N | `layouts/Base.astro:43` | Link footer trỏ tới repo GitHub private: người dùng bấm vào gặp 404 | Đã sửa: bỏ link |
| 3 | N | `public/_headers:2` | CSP còn cho `https://avatars.githubusercontent.com` dù đã bỏ đăng nhập GitHub (nới lỏng thừa) | Đã sửa: bỏ nguồn này; chỉ còn `lh3.googleusercontent.com` |
| 4 | N | `components/AuthStatus.tsx:55`, `global.css:78` | Nút đăng nhập khi API chưa sẵn sàng là `<span role="link" tabindex=0>`: tên vai trò sai, bấm không làm gì; câu giải thích dài làm header xuống 2–3 dòng ở 375 và 768 px (cao 211 và 116 px) | Đã sửa: `<button aria-disabled aria-describedby>`, ghi chú rút còn "Tạm chưa dùng được", header gọn |
| 5 | S | `components/PlayApp.tsx:311` | Vùng `aria-live` chỉ được chèn vào DOM cùng lúc với nội dung nên nhiều trình đọc không đọc; nước đi của bot không được thông báo; `busy` chỉ là chữ ẩn không phải live region | Đã sửa: vùng live luôn có mặt, thêm vùng đọc "Bot đặt quân ở hàng x, cột y" và "Bot đang nghĩ…" |
| 6 | S | `components/Board.tsx:81` | Nhãn ô không nói ô nào là nước vừa đi, ô nào thuộc đường thắng (chỉ dùng màu/nét đứt) | Đã sửa: thêm vào `aria-label`; ô thắng có thêm viền xanh đậm (không chỉ dựa vào màu nền) |
| 7 | S | `styles/global.css:161-162` | Focus ô bàn cờ đổi sang nét viền 3 px bị ô kề vẽ đè (thứ tự vẽ SVG), khung focus không trọn vẹn | Đã sửa: dùng `outline` của `:focus-visible` |
| 8 | S | `components/Board.tsx:40-52` | Thiếu phím Home/End trong hàng | Đã sửa |
| 9 | S | `components/PlayApp.tsx:328-331` | Nhãn nút xem lại "Đầu / Lùi / Tiến / Hiện tại" mơ hồ khi đọc rời | Đã sửa: "Về đầu ván", "Lùi một nước", "Tiến một nước", "Về hiện tại" |
| 10 | S | `components/PlayApp.tsx:277-285` | Ô số thiếu `name`, `autocomplete="off"` | Đã sửa |
| 11 | S | `layouts/Base.astro:34` | `aria-current="page"` đặt cả trên "Hướng dẫn" khi đang ở `/guide/mnk` (không phải đúng trang) | Đã sửa: `page` chỉ khi khớp tuyệt đối, `true` cho mục cha |
| 12 | S | `pages/guide/[slug].astro:16` | Breadcrumb là `<p>`, không phải landmark điều hướng | Đã sửa: `<nav aria-label="Đường dẫn">` |
| 13 | S | `layouts/Base.astro:29,39` | Skip link nói "Bỏ qua điều hướng" (không rõ đích); `<main>` không nhận focus (`tabindex=-1`) | Đã sửa |
| 14 | S | `pages/index.astro:8,81` | Bảng tiến độ cũ (GĐ0 ghi "Đang làm" dù ROADMAP ghi xong); câu nhắc `ROADMAP.md` của repo private | Đã sửa: GĐ0 "Xong"; bỏ câu nhắc repo |
| 15 | S | `AuthStatus.tsx:37`, `global.css:78` | Tên hiển thị dài có thể đẩy header xuống dòng; header đổi cao khi chuyển từ "đang kiểm tra" sang trạng thái cuối (nhảy bố cục) | Đã sửa: cắt `…` ở 11 rem, `min-height` cố định |
| 16 | S | `layouts/Base.astro:22-27` | Thiếu `theme-color` và `color-scheme` meta (thanh trình duyệt di động không khớp nền, nhất là dark mode) | Đã sửa |
| 17 | S | `pages/play.astro:9` | Không có `<noscript>`: tắt JS thì trang `/play` trống | Đã sửa |
| 18 | G | nhiều file | Dấu nháy thẳng `"..."` trong nội dung tiếng Việt; heading chưa `text-wrap: balance`; số chưa `tabular-nums`; `transition` hợp lệ nhưng đổi sang thuộc tính cụ thể; `touch-action: manipulation`; `translate="no"` cho tên thương hiệu; style inline | Đã sửa |
| 19 | G | `global.css:156-157` | Không có `@media (forced-colors: active)`: ô bàn trong suốt, quân X/O có thể mất ở chế độ tương phản cao | Để lại (đợt sau, khi làm lại bàn) |
| 20 | G | `layouts/Base.astro` | Thiếu thẻ Open Graph, canonical, favicon PNG cho SEO/chia sẻ | Để lại |
| 21 | G | `components/PlayApp.tsx:256` | Nút "Cờ cá ngựa" `disabled` kèm `title` (title không đọc được trên nút disabled); người dùng bàn phím không tới được để biết lý do | Để lại; xử lý khi game có thật |
| 22 | G | `components/PlayApp.tsx:290` | `role="alert"` cho lỗi tham số bị kích hoạt sau mỗi lần gõ phím ở ô số | Để lại; nên chuyển sang `aria-describedby` + đọc khi blur |
| 23 | G | `guide/*.md` bảng | Bảng 5 cột ở 375 px rất hẹp (đã thêm `overflow-wrap`); nên cuộn ngang có nhãn hoặc dạng thẻ | Để lại |
| 24 | G | `components/Board.tsx` | Ô dùng `role="button"` trong `role="group"`; mẫu chuẩn hơn là `role="grid"` với `gridcell`, đọc được toạ độ bằng ngữ nghĩa thay vì nhãn dài | Để lại cho bàn WASM |

Không có vi phạm ở các mục: `lang="vi"`, thứ tự heading (H1 duy nhất mỗi trang, không nhảy cấp), nhãn bảng (`caption`, `scope`), tương phản màu chữ (sáng và tối), tôn trọng `prefers-reduced-motion` (chỉ có transition nền, chỉ bật khi không giảm chuyển động), không cuộn ngang trang ở cả ba viewport, chơi trọn ván caro bằng bàn phím được (Tab tới bàn, mũi tên, Enter; focus giữ nguyên ô sau khi đặt quân).

Điểm sửa đã kiểm: header ở 375 px còn 151 px (trước 211), ở 1280 px một dòng; bàn 15×15 ở 375 px cỡ ô 42 px, không tràn trang.

## 3. Khuyến nghị cho /play GĐ1

Đợt sau thay engine tạm bằng WASM và thêm cờ cá ngựa; các điểm dưới đây nên đưa vào yêu cầu.

1. **Bàn cá ngựa 2–4 người có xúc xắc.**
   - Mỗi quân là một nút thật (`button`) có tên "Ngựa đỏ số 2, ở chuồng / ô 14 / chuồng đích". Chỉ các quân đi được sau khi gieo mới focus được và có nhãn "đi được"; quân không đi được ghi `aria-disabled` kèm lý do ngắn.
   - Không dùng màu làm tín hiệu duy nhất: mỗi người một màu **và** một ký hiệu/hoa văn (hình tròn, vuông, tam giác, sao); kiểm tương phản 3:1 cho viền và quân ở cả chế độ sáng và tối.
   - Xúc xắc là nút "Gieo xúc xắc" có phím tắt (Space khi focus ở nút); kết quả ghi ra chữ ("Bạn gieo được 6, được đi thêm lượt"), hoạt ảnh lăn chỉ bật khi không có `prefers-reduced-motion`, và luôn bỏ qua được ngay.
   - Cho gieo bằng seed của engine (tất định): hiển thị seed của ván để chia sẻ và phát lại.
   - Bố cục mobile: bàn vẽ theo `viewBox` co giãn nhưng quân phải ≥ 32 px; nếu không đủ chỗ thì cuộn có ngữ cảnh, đừng thu nhỏ dưới 24 px (bài học từ lỗi 1).
2. **Chọn mức bot.** Một `<fieldset>` radio "Mức bot" (Ngẫu nhiên, Dễ, Vừa, Khó; về sau MCTS theo số lần mô phỏng) kèm mô tả một dòng và thời gian nghĩ ước lượng; mức đã chọn lưu trong `localStorage` và hiện lại trong tóm tắt ván. Với cá ngựa cần chọn mức riêng cho từng ghế bot (ghế 2–4), mặc định "Bot Vừa" cho tất cả; có lựa chọn "Người" cho từng ghế (chơi chung một máy).
3. **Xem lại ván.** Giữ mô hình hiện tại (danh sách nước đi dạng nút, `aria-current`) nhưng: thêm phím tắt mũi tên trái/phải khi focus ở danh sách; hiển thị mỗi nước bằng câu đầy đủ ("Bot gieo 4, đưa ngựa 2 từ ô 10 tới ô 14, đá ngựa xanh số 1"); nút "Chơi tiếp từ đây" (rẽ nhánh) chỉ khi bàn ở hiện tại; xuất/nhập ván bằng JSON (seed + danh sách nước + mã băm spec) để khớp với kiểm tra phát lại của API.
4. **Trạng thái lượt.** Một dải trạng thái cố định phía trên bàn, luôn cùng một chỗ: "Lượt của {tên, màu, ký hiệu}", bước hiện tại (cần gieo / chọn quân / bot đang nghĩ…), số lần gieo 6 liên tiếp, và ai còn bao nhiêu quân về đích. Dùng cả màu, ký hiệu, chữ; không chỉ bằng màu viền. Khi bot nghĩ lâu hơn khoảng 1 giây hiện chỉ báo tiến trình và nút "Dừng" (huỷ bot qua `AbortSignal` ở `EngineClient`).
5. **Thông báo cho trình đọc màn hình (`aria-live`).**
   - Đúng hai vùng, luôn có mặt trong DOM từ đầu (lỗi 5): `role="status"` (polite) cho sự kiện thường như gieo xúc xắc, nước của bot, đổi lượt; `role="alert"` (assertive) chỉ cho kết thúc ván và lỗi engine.
   - Mỗi thông báo là một câu đầy đủ, đã có chủ ngữ; gom các sự kiện trong cùng một lượt bot thành một thông báo (tránh bị đọc chồng); xoá nội dung cũ trước khi đặt cái mới nếu hai lượt giống hệt nhau.
   - Không dời focus khi bot đi; sau khi người đặt quân/chọn quân, giữ focus ở ô/quân đó (đã đúng ở caro hiện nay) hoặc chuyển tới nút "Gieo xúc xắc" khi tới lượt gieo.
6. **Chung.**
   - Giữ nguyên interface `EngineClient`; bọc các lời gọi WASM trong Web Worker và để UI luôn hiển thị trạng thái "đang tải engine…" có `aria-busy`, tránh nhảy bố cục.
   - Cần có kiểm thử trợ năng tự động bằng Playwright chạy được trong CI không cần mạng ngoài (build rồi `astro preview`): kiểm tra Tab thứ tự, không cuộn ngang ở 375 px, có đúng một `h1`, tên truy cập của mọi nút.
   - Thêm `forced-colors` cho bàn và quân (mục 19), cân nhắc chế độ "bàn lớn / quân lớn" cho người kém thị lực và mục "Phím tắt" (`?`) liệt kê phím.
