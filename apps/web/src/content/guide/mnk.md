---
title: Cờ caro m,n,k
summary: "Hai người lần lượt đặt quân trên bàn m hàng n cột; ai nối được k quân liên tiếp trước thì thắng. Caro 15×15 và 3×3 (tic-tac-toe) đều là trường hợp riêng."
order: 1
status: available
---

## Luật chơi

Cờ caro m,n,k là một họ game chung, chỉ khác nhau ở ba con số.

- Bàn cờ có **m hàng** và **n cột**, ban đầu trống.
- Hai người chơi, quy ước X và O. X đi trước.
- Mỗi lượt, người chơi đặt đúng một quân vào một ô trống. Quân đã đặt không bị di chuyển hay ăn.
- Ai tạo được **k quân của mình liên tiếp** theo hàng ngang, cột dọc hoặc đường chéo trước thì thắng ngay.
- Nếu bàn đầy mà không ai đạt k quân liên tiếp, ván **hoà**.

### Tham số

| Tên gọi | m | n | k | Ghi chú |
| --- | --- | --- | --- | --- |
| Tic-tac-toe | 3 | 3 | 3 | Ván nhỏ, dùng để học khái niệm |
| Caro "5 quân" trên bàn 15×15 | 15 | 15 | 5 | Cỡ bàn phổ biến khi chơi giải trí |
| Tuỳ chọn | 1 đến 25 | 1 đến 25 | 2 trở lên | Trang `/play` cho chỉnh trong khoảng này |

Quy tắc ngầm: nếu k lớn hơn cả hai cạnh của bàn thì không thể thắng, nên k không được vượt cạnh lớn nhất.

### Biến thể thường gặp

- **Tự do (freestyle):** nối từ k quân trở lên đều thắng, kể cả dài hơn k. Đây là cách trang `/play` đang dùng.
- **Đúng k quân (exact):** chỉ thắng khi dãy dài đúng k quân; dãy dài hơn không tính. Luật này hay đi kèm với 5 quân.
- **Chặn hai đầu:** nhiều nơi chơi caro Việt Nam không tính thắng khi dãy 5 quân bị chặn cả hai đầu bởi quân đối phương. Luật nhà này khác nhau theo từng nhóm chơi, nên hãy thống nhất trước ván.
- **Hạn chế người đi trước:** một số bộ luật cấm người đi trước đi một vài thế để bớt lợi thế. Phần dưới nói về lợi thế đi trước.

Game Master Engine biểu diễn mỗi biến thể là một tập tham số trên cùng một mô tả luật, nên thêm biến thể không cần viết lại game.

## Chơi tối ưu cho người

> Các mục dưới đây là **nguyên tắc chung** rút từ kinh nghiệm chơi, chưa phải số liệu đo. <span class="note-tag">Nguyên tắc chung, số liệu từ engine sẽ cập nhật ở GĐ1.</span>

### 1. Kiểm soát trung tâm

Ô giữa bàn nằm trên nhiều đường (một hàng, một cột, hai đường chéo) hơn ô ở mép, nên một quân ở giữa có nhiều khả năng phát triển hơn. Khi chưa có gì để tấn công hay phòng thủ, hãy đặt quân gần trung tâm và gần các quân của mình.

### 2. Hiểu "ba mở" và "bốn mở"

Với k = 5 (và áp dụng tương tự cho k khác):

- **Ba mở:** ba quân liên tiếp mà hai đầu đều còn trống đủ chỗ. Nếu không bị chặn, ở lượt sau nó thành bốn mở.
- **Bốn mở:** bốn quân liên tiếp, hai đầu đều trống. Đối phương chỉ chặn được một đầu, lượt sau bạn đặt đầu còn lại và thắng. Đây gần như là thế thắng.
- **Bốn đóng:** bốn quân nhưng một đầu bị chặn. Chỉ còn một chỗ thắng, đối phương phải chặn ngay.

### 3. Thế cờ kép

Chiến thắng thường đến từ **hai đe doạ cùng lúc** mà đối phương chỉ chặn được một. Ví dụ: một nước vừa tạo ba mở theo một hướng vừa tạo ba mở hoặc bốn đóng theo hướng khác. Hãy tìm những ô giao nhau của hai đường chưa bị chặn và dần dựng thế để đến được các ô đó.

### 4. Thứ tự ưu tiên khi chặn

Khi đến lượt, nên tự hỏi theo thứ tự:

1. Mình có nước thắng ngay không?
2. Đối phương có nước thắng ngay không? Nếu có, chặn.
3. Mình có tạo được bốn mở hoặc thế kép không?
4. Đối phương có bốn mở, ba mở hay thế kép sắp thành không? Chặn ở ô vừa chặn vừa giúp thế của mình nếu có.
5. Còn lại, phát triển ở gần trung tâm.

Đừng chỉ chặn bị động. Một nước chặn vừa phá thế đối phương vừa nối thêm đường của mình là nước rất đáng giá.

### 5. Lợi thế người đi trước

Đi trước thường có lợi vì có nhịp tấn công sớm hơn. Một vài kết quả đã được công bố, nên hiểu với đúng phạm vi của chúng:

- **3,3,3:** nếu cả hai chơi hoàn hảo thì ván **hoà**. Vì thế người đi trước muốn thắng 3×3 phải trông chờ đối phương mắc lỗi.
- **Caro tự do 15×15 với k = 5 (gomoku tự do):** đã được chứng minh người đi trước thắng được với cách chơi hoàn hảo (Allis, 1994). Biến thể có thêm hạn chế cho người đi trước thì cân bằng hơn.
- Với các cỡ bàn và giá trị k khác, kết quả có thể khác. Chúng tôi chưa khẳng định gì ở đây; số liệu đo bằng engine sẽ được thêm ở GĐ1.

> Đây là nguyên tắc chung; số liệu từ engine sẽ cập nhật ở GĐ1.

### 6. Mẹo thực hành

- Khi chơi sau, ưu tiên phòng thủ chắc rồi mới phản công; khi chơi trước, giữ nhịp tấn công và đừng bỏ lỡ chặn bốn.
- Sau mỗi ván, xem lại bằng nút "xem lại ván" trên trang chơi để tìm nước bị bỏ lỡ.
- Trên bàn nhỏ như 3×3, ghi nhớ các thế hoà và thế thắng sẽ nhanh hơn tính toán từng nước.
