# ADR 0014: Studio, từ luật bằng lời tới đánh giá cân bằng

Trạng thái: chấp nhận.

## Bối cảnh

Người làm game muốn đưa luật viết bằng lời vào engine và biết game có cân bằng không, ngay trên web. Worker có ngân sách
CPU mỗi request nhỏ, không chạy được hàng trăm ván bot; luật và câu trả lời của mô hình ngôn ngữ đều là dữ liệu không tin
cậy.

## Quyết định

1. **Chuyển đổi** chạy trong request, bằng Workers AI sau interface `AiProvider` (thêm nhà cung cấp khác không đổi phần
   còn lại). Mô hình viết diff trên một game có sẵn (ADR 0006) hoặc viết spec mới. Engine là nguồn chân lý:
   `gm-wasm::checkSpec` chặn spec quá lớn hay quá tốn, dựng ván và đi thử ngẫu nhiên; lỗi được gửi lại mô hình tối đa 2 lần.
2. **Đánh giá** là một hàng đợi trong D1. Máy chạy đấu ngoài Worker nhận việc bằng khoá API của admin, giữ bằng lượt có
   hạn, chạy `gm report` và `gm sim`, nộp một báo cáo gọn. Không có endpoint bot nào được lưu trữ.
3. **Bot** là random và MCTS của engine vì chạy được trên mọi spec; số ván và số mô phỏng giảm theo cỡ bàn.
4. **Chi phí** bị chặn bằng credit theo người mỗi ngày, trần lượt AI của cả hệ thống, và trần bản nháp, việc mở, hàng đợi.

## Hệ quả

- Engine chỉ xác nhận spec chạy được, không xác nhận nó đúng ý người viết; trang nói rõ điều này.
- Game cần cơ chế Rule Spec chưa có thì không chuyển được.
- Kết quả đánh giá chỉ có khi có máy chạy; bot MCTS ít mô phỏng chưa phải người chơi giỏi, nên con số trên bàn lớn chỉ
  để tham khảo.
- Bộ kiểm ước lượng chi phí theo cấu trúc spec, không đo CPU thật; trần nằm trong `crates/gm-wasm/src/check.rs`.
