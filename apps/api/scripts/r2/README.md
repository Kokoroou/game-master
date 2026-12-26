# Script dữ liệu đấu bot (D1 → R2)

Thiết kế: [ADR 0015](../../../../docs/adr/0015-bot-data-r2.md). Chạy trong `apps/api`, cần Node ≥ 22.18, đã `npm ci` và
(với `--remote`) đã `npx wrangler login` hoặc đặt `CLOUDFLARE_API_TOKEN` (đăng nhập có nhiều tài khoản thì đặt thêm
`CLOUDFLARE_ACCOUNT_ID`).

Mọi script bắt buộc chọn `--local` hoặc `--remote`, và **mặc định không đổi gì**: chỉ `--apply` mới ghi.

| Script | Làm gì | Xoá gì |
| --- | --- | --- |
| `migrate.mjs` | Chép dữ liệu cũ sang R2, đọc lại đối chiếu hash và số ván, điền bảng tổng hợp. Chạy lại được | Không |
| `cleanup.mjs` | Đối chiếu từng dòng, sao lưu, rồi dọn bản sao trong D1 | Chỉ allowlist bên dưới |
| `restore.mjs` | Đưa bản sao lưu của `cleanup.mjs` trở lại D1 | Không |
| `databases.mjs` | Xem mọi database D1 trên tài khoản; sao lưu; xoá đúng một database được gõ tên | Một database |

## Thứ tự chạy

1. **Cloudflare.** Bật R2 cho tài khoản (dashboard → R2; Cloudflare có thể đòi phương thức thanh toán dù dùng trong hạn
   mức miễn phí). Thêm quyền **Workers R2 Storage: Edit** cho API token của GitHub Actions.
2. **Deploy** (merge vào `main`). Bước "Ensure R2 bucket" tạo bucket `game-master` (dữ liệu đấu bot nằm trong thư mục `bot-data/`) và gắn binding. Nếu log có
   cảnh báo không mở được R2: web vẫn chạy như cũ, sửa bước 1 rồi chạy lại workflow. Chưa làm bước 3 khi còn cảnh báo.
3. **Tạm dừng máy đấu và chưa tải xếp hạng lên** cho tới khi xong bước 4. Vẫn đúng nếu có ghi chen, nhưng lần ghi đầu vào
   mỗi thang chưa chuyển phải gộp cả sổ cũ ngay trong một request, có thể vượt giới hạn CPU của gói Workers miễn phí.
4. **Xem trước rồi chép** (không cần máy riêng: tab Actions → `bot-data-r2` → Run workflow, chạy một lần để xem trước rồi
   chạy lại với ô `apply`; hoặc chạy tay như dưới):

   ```sh
   node scripts/r2/migrate.mjs --remote
   node scripts/r2/migrate.mjs --remote --apply
   ```

   Lần `--apply` phải kết thúc bằng dòng `Khớp: …`. Lỗi giữa chừng thì chạy lại đúng lệnh đó.
5. **Kiểm trang quản trị** (xếp hạng, chi tiết bot, lô đấu). Nên để vài ngày trước khi dọn.
6. **Chờ dấu của Worker.** Cron chạy ở phút 23 mỗi giờ, ghi rằng Worker đang chạy đọc được bucket. Không có dấu trong 2
   giờ thì `cleanup.mjs` từ chối.
7. **Dọn:**

   ```sh
   node scripts/r2/cleanup.mjs --remote          # chỉ đối chiếu và in số dòng sẽ dọn
   node scripts/r2/cleanup.mjs --remote --apply  # sao lưu, rồi hỏi câu xác nhận phải gõ đúng
   ```

`cleanup.mjs --apply` chỉ làm ba việc, trên các dòng vừa đối chiếu:

- `game_master_bot_ratings`: đặt `data = ''` (giữ dòng);
- `game_master_bot_results`: xoá dòng;
- `game_master_bot_timing`: xoá dòng.

Không `DROP`, không đụng bảng khác trong database dùng chung, không xoá object R2.

Gói D1 miễn phí giới hạn số dòng ghi mỗi ngày, mà xoá cũng là ghi (mỗi ván khoảng 2). Sổ lớn thì có thể phải dọn qua hai
ngày: chạy lại lệnh, script đối chiếu phần còn lại rồi xoá tiếp.

Với `--remote`, mỗi lệnh wrangler mất vài giây, nên chép và đối chiếu vài chục thang mất nhiều phút. `d1 export` làm database
(dùng chung) không phục vụ truy vấn trong lúc xuất: chọn lúc vắng.

## Khôi phục

Bản sao lưu nằm ở `apps/api/.r2-backups/<thời điểm>-remote/` (đổi bằng `--backup-dir`; thư mục mặc định đã được git bỏ
qua, chứa điểm bot nên đừng chia sẻ). Giữ tới khi chắc chắn không cần.

```sh
node scripts/r2/restore.mjs --backup .r2-backups/<thư mục>/d1-export.sql --remote          # xem trước
node scripts/r2/restore.mjs --backup .r2-backups/<thư mục>/d1-export.sql --remote --apply
```

`restore.mjs` chỉ thêm dòng thiếu và điền lại cột rỗng; `uploaded_by` để trống (tài khoản có thể đã bị xoá). Không nạp
thẳng `d1-export.sql` bằng `wrangler d1 execute`: bảng đã tồn tại và có dòng dài hơn giới hạn một câu lệnh.

**D1 Time Travel** (`npx wrangler d1 time-travel info entertainment`, `… restore entertainment --bookmark=<mốc>`; mốc được
in và lưu trong `time-travel.json` trước khi dọn) đưa **cả database dùng chung** về quá khứ, gồm dữ liệu của ứng dụng khác
và mọi thứ người chơi ghi sau mốc đó. Chỉ dùng khi không còn cách nào; thời gian giữ lịch sử tuỳ gói Cloudflare.

## Database thừa

```sh
node scripts/r2/databases.mjs list                       # chỉ đọc: mọi database, bảng, số dòng
node scripts/r2/databases.mjs backup <tên>               # chỉ đọc: d1 export cả database
node scripts/r2/databases.mjs delete <tên>               # xem trước
node scripts/r2/databases.mjs delete <tên> --apply       # sao lưu, nạp thử, rồi gõ "XOA DATABASE <tên>"
```

`delete` từ chối `entertainment` và mọi database có bảng hoặc view không mang tiền tố `game_master_` (kể cả
`d1_migrations`). Database `game-master` đời đầu dùng bảng không tiền tố (`users`, `games`…), nên script **cố ý không xoá
được**: xem bằng `list`, sao lưu bằng `backup`, kiểm không còn Worker nào gắn nó, rồi tự xoá trên dashboard.

Script không biết Worker nào đang gắn một database. Kiểm trên dashboard trước khi xoá.

## Lùi phiên bản Worker

Bản Worker cũ (trước ADR 0015) chỉ đọc các bảng D1. Trước khi dọn, lùi bản không mất gì. Sau khi dọn, bản cũ không thấy dữ
liệu đã chuyển (dữ liệu vẫn còn ở R2): chạy `restore.mjs` nếu cần. Ván bản cũ ghi thêm vào D1 được `migrate.mjs` gộp lại sau.

## Thử

`npm run test:r2` chạy cả bốn script trên D1/R2 cục bộ của wrangler (khoảng 20 phút, không chạy trong CI). `databases.mjs`
được thử với wrangler giả, vì `d1 list` và `d1 delete` chỉ có trên tài khoản thật.
