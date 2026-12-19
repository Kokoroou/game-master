---
title: Cờ cá ngựa
summary: "Game đua quân bằng xúc xắc cho 2 đến 4 người: đưa các quân ngựa đi hết một vòng và vào chuồng đích. Có đá quân, đi thêm lượt khi gieo 6. Đang được xây dựng, chưa chơi được trên trang."
order: 2
status: soon
---

> Cờ cá ngựa **chưa chơi được** trên trang này; dự kiến có ở giai đoạn 1. Phần dưới mô tả luật phổ biến ở Việt Nam để bạn biết trước, và là cơ sở để viết luật cho engine.

## Luật chơi

Cờ cá ngựa có nhiều cách chơi tuỳ vùng và tuỳ gia đình. Dưới đây là bộ luật thường gặp; mục "Luật nhà thường khác nhau" liệt kê những chỗ hay thoả thuận lại.

### Chuẩn bị

- 2 đến 4 người, mỗi người một màu và **4 quân ngựa**, đặt trong "chuồng" của mình.
- Bàn có một đường đi vòng tròn chung, mỗi người có một ô xuất phát, một đoạn "đường về" riêng dẫn vào ô đích.
- Dùng một xúc xắc sáu mặt.

### Xuất quân

Một quân chỉ rời chuồng, ra ô xuất phát, khi người chơi **gieo được 1 hoặc 6**. Nhiều nhà chỉ cho phép ra bằng 6, hoặc chỉ bằng 1; hãy thống nhất trước ván. Chưa có quân nào ngoài chuồng và không gieo được số ra quân thì mất lượt.

### Di chuyển

- Gieo xúc xắc rồi chọn một quân đã ra, đi lên đúng số ô bằng điểm gieo, theo chiều đường vòng.
- Sau khi đi hết một vòng, quân rẽ vào đường về của màu mình rồi tiến vào chuồng đích.

### Đá quân

Nếu quân của bạn dừng đúng ô có quân đối phương (không phải ô xuất phát được bảo vệ, nếu bộ luật của bạn có), quân đó **bị đá về chuồng** và chủ nó phải gieo lại 1 hoặc 6 mới ra quân được.

### Đi thêm lượt

Khi gieo được **6**, bạn được đi thêm một lượt sau khi đi xong. Nhiều nhà giới hạn số lần liên tiếp (thường là 3) và nếu gieo 6 lần thứ ba thì mất lượt hoặc bị phạt; đây là luật nhà.

### Vào chuồng đích

Quân vào đích khi tới đúng ô cuối của đường về; thường phải gieo **đúng số** còn thiếu, gieo dư thì không đi được quân đó. Ai đưa đủ 4 quân vào đích trước thì thắng.

### Luật nhà thường khác nhau

| Chỗ hay khác | Các lựa chọn thường gặp |
| --- | --- |
| Số cho phép ra quân | Chỉ 6; 1 hoặc 6; mọi số |
| Giới hạn gieo 6 liên tiếp | Không giới hạn; tối đa 2 hoặc 3 lần |
| Có ô an toàn không | Không; chỉ ô xuất phát; có thêm ô đánh dấu |
| Có chồng quân thành "cặp" cùng màu không | Không; có (cặp không bị đá) |
| Gieo dư khi vào đích | Mất lượt; được đi lùi |

Trong engine, mỗi lựa chọn như vậy sẽ là một tham số biến thể, nên cùng một bot có thể được đo trên nhiều bộ luật nhà.

## Chơi tối ưu cho người

> Phần này là **nguyên tắc chung**, chưa có số liệu đo. <span class="note-tag">Nguyên tắc chung, số liệu từ engine sẽ cập nhật ở GĐ1.</span> Vì có xúc xắc, kết quả luôn có yếu tố may rủi; chiến thuật chỉ giúp tăng xác suất, không đảm bảo thắng.

### 1. Phân tán rủi ro

Đưa tất cả quân ra cùng một đoạn đường làm chúng dễ bị đá liên tiếp. Thường nên có vài quân ở các vị trí khác nhau để mỗi số xúc xắc đều có nước đi hữu ích.

### 2. Dùng ô an toàn nếu bộ luật có

Nếu bộ luật của bạn có ô mà quân đứng trên đó không bị đá (ô xuất phát hoặc ô đánh dấu), hãy tính chúng như điểm dừng. Quân gần đích mà đang ở ô an toàn có thể chờ số gieo đúng thay vì đi liều.

### 3. Khi nào nên đá, khi nào nên tiến

- **Nên đá** khi quân bị đá đã đi được nhiều ô (đối phương mất nhiều công) hoặc khi nó đang đe doạ quân sắp về đích của bạn.
- **Nên tiến** khi nước đá làm quân bạn dừng ở nơi dễ bị đá trả (đứng ngay trước nhiều quân đối phương trong tầm 1 đến 6 ô).
- Nếu hai nước có giá trị gần nhau, ưu tiên nước vừa đá vừa đưa quân vào vị trí an toàn.

### 4. Giữ khả năng ra quân

Khi chưa đủ quân ngoài chuồng, đừng để lỡ cơ hội ra quân khi gieo đúng số. Ngược lại, khi đã có đủ quân ở ngoài, ưu tiên đưa quân về đích thay vì ra thêm.

### 5. Quản lý gần đích

Gần đích, số cần gieo thường phải khớp, nên đừng dồn mọi quân vào cuối cùng. Giữ ít nhất một quân còn linh hoạt để các số khác vẫn có nước đi.
