# Khảo sát tài liệu (GĐ R)

Ngày: 2026-12-19. Phạm vi: câu hỏi nghiên cứu ứng viên của ROADMAP (GĐ R).

> **Cảnh báo về độ tin cậy.** Môi trường thực hiện không mở được `arxiv.org`, `ar5iv`, `huggingface.co` qua công cụ
> tải trang (lỗi phân giải tên miền). Chỉ công cụ tìm kiếm web dùng được, nên **mọi công trình dưới đây chỉ được đọc ở mức
> tóm tắt/đoạn trích kết quả tìm kiếm, không có bài nào đọc toàn văn**. Các con số, tên chỉ số và nhận định "chưa ai làm"
> là **chưa kiểm chứng toàn văn**; cần đọc lại các bài trọng yếu (đánh dấu ★) trước khi quyết định cuối.

## 1. Tóm tắt kết luận

- Câu 1 (LLM dịch biến thể chữ → spec diff, kiểm bằng mô phỏng): còn khoảng trống, nhưng gần nhất và rủi ro trùng cao nhất.
  Tanaka và cộng sự (2024, 2025) và Boardwalk (2025) dịch luật chữ sang Ludii/Python; Cardiverse (2025) tạo biến thể bài.
  Chưa thấy công trình đo **tỉ lệ đúng theo loại biến thể** với **diff trên một spec khai báo** và xác minh bằng mô phỏng/test.
- Câu 2 (bao nhiêu ván tự chơi để thích ứng biến thể): trùng một phần với Soemers và cộng sự (chuyển mạng giữa biến thể Ludii,
  zero-shot và fine-tune). Khoảng trống còn lại: đường cong số ván theo từng **loại** biến thể và so với MCTS thuần/học lại.
- Câu 3 (dự đoán mất cân bằng từ vài trăm ván): có công trình dùng ~10.000 ván/biến thể (AlphaZero, 7 Wonders Duel), GAVEL dùng 10 ván
  cho chỉ số thô, RuleSmith tối ưu cân bằng. Chưa thấy phân tích **độ chính xác theo số ván + khoảng tin cậy** như bài toán dự đoán.
- Câu 4 (kingmaking, chiến lược ổn định ≥3 người bằng quần thể bot): không tìm thấy công trình trực tiếp; còn trống nhiều nhất,
  nhưng khó đo và dễ thành bài lý thuyết trò chơi.
- **Đề xuất một câu hỏi chính:** Câu 1, gắn với Câu 3 làm phép xác minh: "Tỉ lệ biến thể mô tả bằng chữ được dịch đúng thành spec diff,
  phân theo lớp lỗi, khi dùng mô phỏng (invariant, test tham chiếu, chỉ số cân bằng) làm bộ kiểm", so với đường cơ sở sinh thẳng
  Ludii/Python. Câu 2 làm câu hỏi phụ.
- **Cổng ROADMAP: 4/4 câu hỏi còn khoảng trống ở mức tạm thời (cần đọc toàn văn để xác nhận); ≥ 1 ⇒ KHÔNG bỏ hướng bài báo.**

## 2. Bảng công trình

Mức trùng: cao / TB / thấp so với câu hỏi được ghi ở cột "Câu". Ngày là ngày nộp arXiv v1 nếu có.

| # | Công trình | Năm | Nơi đăng | Link | Làm gì / kết quả chính (theo tóm tắt) | Câu | Trùng |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1★ | Tanaka, Simo-Serra: Grammar-based Game Description Generation (using LLMs) | 2024-07-24 (v2 2025-01-22) | IEEE Trans. on Games | https://arxiv.org/abs/2407.17404 | LLM sinh mô tả game Ludii từ câu chữ; vòng lặp dùng ngữ pháp GDL và parser để sửa lỗi cú pháp; hơn hẳn gọi LLM thẳng | 1 | Cao |
| 2★ | Tanaka, Simo-Serra: Grammar and Gameplay-aligned RL for Game Description Generation with LLMs | 2025-03 (v2 2025-06-27) | arXiv | https://arxiv.org/abs/2503.15783 | SFT rồi RL (GRPO); thưởng ngữ pháp + thưởng khái niệm gameplay; hơn SFT thuần | 1 | Cao |
| 3★ | Becker và cộng sự: Boardwalk: Towards a Framework for Creating Board Games with LLMs | 2025-08-22 (v2 2025-11-07) | SBGames 2025 | https://arxiv.org/abs/2508.16447 | 3 LLM viết 12 game (luật ẩn danh hóa) bằng Python, có/không API; kiểm chơi được và đúng luật; mức độ nghiêm trọng của lỗi phụ thuộc mô hình hơn API | 1 | TB |
| 4 | Cardiverse | 2025 | arXiv | https://arxiv.org/abs/2502.07128 | LLM biến game bài gốc thành biến thể, sinh code, kiểm với bản ghi ván, dựng AI để test | 1 | TB |
| 5 | Biến thể luật Tic-Tac-Toe do LLM viết (tiếng Bồ Đào Nha) | 2025-11 | arXiv | https://arxiv.org/abs/2511.05114 | Lặp lại so sánh 3 LLM, có yêu cầu đổi luật | 1 | TB |
| 6★ | Todd và cộng sự: GAVEL: Generating Games via Evolution and Language Models | 2024-07 (v2 2024-12) | NeurIPS 2024 | https://arxiv.org/abs/2407.09388 | Code LLM huấn luyện fill-in-the-middle trên Ludii làm toán tử đột biến cho MAP-Elites; chỉ số: balance, decisiveness, completion, agency (từ 10 ván), gộp bằng trung bình điều hòa; độ mới theo khái niệm Ludii | 3, 1 | TB |
| 7★ | Zeng và cộng sự: RuleSmith: Multi-Agent LLMs for Automated Game Balancing | 2026-02-05 | arXiv | https://arxiv.org/abs/2602.06232 | Engine + tự chơi đa tác tử LLM + tối ưu Bayes trên không gian luật; thử trên CivMini; hội tụ về cấu hình cân bằng | 3 | TB-Cao |
| 8★ | Soemers và cộng sự: Transfer of Fully Convolutional Policy-Value Networks Between Games and Game Variants (bản TMLR 2023: Towards a General Transfer Approach for Policy-Value Networks) | 2021-02-24; TMLR 2023 | TMLR | https://arxiv.org/abs/2102.12375 | Chuyển trọng số mạng policy-value tích chập giữa game/biến thể Ludii dựa trên ngữ nghĩa kênh; thử zero-shot và có fine-tune; cần ánh xạ không gian hành động | 2 | Cao |
| 9 | Piette và cộng sự: Ludii – The Ludemic General Game System | 2019-05 (arXiv 1905.05013); ECAI 2020 | ECAI 2020 | https://arxiv.org/abs/1905.05013 | Hệ thống GGP dựa trên "ludeme", >500 game, nhiều biến thể; nhanh hơn reasoner GDL propnet trên các game Tiltyard | nền | - |
| 10 | Browne, Maire: Evolutionary Game Design (Ludi) | 2010 | IEEE TCIAIG | https://www.academia.edu/80415661/Evolutionary_Game_Design | Sinh và đánh giá game tổ hợp tự động; sinh ra Yavalath | 3 | Thấp |
| 11 | Lanctot và cộng sự: OpenSpiel | 2019-08-26 | arXiv | https://arxiv.org/abs/1908.09453 | Khung RL/tìm kiếm cho game, nhiều thuật toán và game | nền | - |
| 12 | Omidshafiei và cộng sự: α-Rank: Multi-Agent Evaluation by Evolution | 2019-03 | Sci. Reports 2019 | https://arxiv.org/abs/1903.01373 | Xếp hạng tác tử bằng động lực tiến hóa (chuỗi Markov-Conley), dùng được cho game tổng quát K người; chi phí đa thức theo số hồ sơ chiến lược thuần | 4 | Thấp |
| 13 | Balduzzi và cộng sự: Re-evaluating Evaluation (Nash averaging) | 2018 | NeurIPS 2018 | (chưa xác minh link qua tìm kiếm) | Nash averaging cho đánh giá tác tử/tác vụ, hai người tổng bằng 0 | 4 | Thấp |
| 14 | Cipolina-Kun và cộng sự: Game Reasoning Arena (tên v1: Board Game Arena) | 2025-08-05 | arXiv | https://arxiv.org/abs/2508.03368 | Khung đánh giá LLM chơi game trên OpenSpiel (tic-tac-toe, Connect Four, Kuhn poker...), ghi nước đi bất hợp lệ | LLM chơi | Thấp |
| 15 | BotzoneBench: Scalable LLM Evaluation via Graded AI Anchors | 2026-01-22 | arXiv | https://arxiv.org/abs/2602.13214 | Chấm LLM theo thang bot AI cố định thay vì LLM đấu LLM, O(N) thay vì O(N²); 8 game | LLM chơi | Thấp |
| 16 | GVGAI-LLM | 2025-08 | arXiv | https://arxiv.org/abs/2508.08501 | Benchmark LLM chơi >100 game GVGAI, luật VGDL chuyển sang chữ, zero-shot | 1/2 | Thấp |
| 17 | Code World Models for General Game Playing | 2025-10 | arXiv | https://arxiv.org/abs/2510.04542 | LLM dịch luật chữ + quỹ đạo thành mô hình thế giới Python chạy được, rồi dùng để chơi | 1 | TB |
| 18 | Reasoning Capabilities of LLMs: Lessons Learned from General Game Playing | 2026-02 | arXiv | https://arxiv.org/abs/2602.19160 | LLM suy luận trên mô tả GDL; tương quan hiệu năng với 40 đặc trưng cấu trúc game | 1 | Thấp |
| 19 | Assessing Game Balance with AlphaZero: Exploring Alternative Rule Sets in Chess | 2020 | arXiv | https://arxiv.org/abs/2009.04374 | ~10.000 ván tự chơi AlphaZero mỗi biến thể luật cờ vua để đánh giá cân bằng | 3 | TB |
| 20 | Learning to Play 7 Wonders Duel Without Human Supervision | 2024-06 | arXiv | https://arxiv.org/abs/2406.00741 | Tự chơi 10k ván: người đi trước thắng ~66,8%; thử biến thể luật để kéo về 50% | 3 | TB |
| 21 | Adapting Rules of Official International Mahjong for Online Players | 2026-01 | arXiv | https://arxiv.org/abs/2601.08211 | Tự chơi AI: người đi trước hơn ~3,74% so với người cuối; đề xuất bù kiểu komi | 3 | Thấp-TB |
| 22 | Automatic Design of Balanced Board Games | 2021 | AIIDE | https://ojs.aaai.org/index.php/AIIDE/article/view/18777 | Giải thuật di truyền tìm luật mà GGP tự chơi thấy cân bằng hai phía, ít hòa | 3 | TB |
| 23 | Detecting and Adapting to Novelty in Games | 2021-06 | arXiv | https://arxiv.org/abs/2106.02204 | Đồ thị tri thức + RL theo mô hình thích ứng đổi luật nhanh hơn A2C; đổi luật nhỏ có thể làm RL chuẩn sụp | 2 | TB |
| 24 | EngineLab: Evaluating Strategic Generalization Under Rule Shifts | 2026 | ICML 2026 (danh mục) | https://icml.cc/virtual/2026/78726 | Dùng biến thể cờ vua làm nhiễu luật có kiểm soát; hiệu quả học theo biến thể chênh tới ~10 lần (theo đoạn tìm kiếm) | 2 | TB |
| 25 | Xiao, Yang: LLMs May Not Be Human-Level Players, But They Can Be Testers | 2024-10 | arXiv | https://arxiv.org/abs/2410.02829 | Tác tử LLM đo độ khó (Wordle, Slay the Spire) tương quan mạnh với độ khó do người báo | 3 | Thấp |
| 26 | arXiv 2205.00451 | - | - | - | **Không xác định được** qua tìm kiếm (không có bản ghi); cần người dùng xác nhận ID | ? | ? |

Ghi chú: kingmaking (Câu 4) chỉ tìm thấy bài thiết kế game (Duncan, quy tắc "Stop-Next") và bài tác tử Nash cho game 3 người
(https://arxiv.org/abs/1804.04789), không phải công trình thực nghiệm bằng quần thể bot trên game bàn.

## 3. Theo từng câu hỏi

### Câu 1: LLM dịch biến thể chữ thành spec diff

- **Gần nhất:** #1, #2 (Ludii, đo độ đúng ngữ pháp và khái niệm), #3 (Python, đếm lỗi), #4 (biến thể bài), #17.
- **Khoảng trống:** (a) các bài trên sinh *toàn bộ* mô tả game, không phải *diff* trên spec nền; (b) kiểm bằng ngữ pháp/so khái niệm/chơi thử
  thô, chưa thấy kiểm bằng mô phỏng có đối chiếu thống kê (ví dụ biến thể "ra 6 được thêm lượt" phải làm đổi phân phối độ dài ván đúng hướng);
  (c) chưa thấy phân loại lỗi theo loại biến thể (tham số / thêm sự kiện / đổi điều kiện thắng / đổi cấu trúc bàn).
- **Thí nghiệm tối thiểu:** 40–60 biến thể chữ do người viết, chia ≥ 5 loại; 3 chế độ: sinh thẳng, diff + test, diff + test + mô phỏng; đo tỉ lệ đúng
  (so với bộ test tham chiếu viết tay) có khoảng tin cậy Wilson, phân loại lỗi, số vòng sửa; đường cơ sở Ludii-GDG nếu chạy được (tái hiện #1 trên cùng biến thể).
- **Rủi ro trùng:** cao nếu bị đọc là "LLM dịch luật sang DSL". Cần nhấn mạnh diff + kiểm bằng mô phỏng + phân loại lỗi.

### Câu 2: bot thích ứng biến thể

- **Gần nhất:** #8 (chuyển mạng giữa biến thể Ludii, zero-shot và fine-tune), #23, #24.
- **Khoảng trống:** đường cong *số ván tự chơi cần thiết* theo từng loại biến thể, so MCTS thuần/zero-shot/fine-tune/học lại; các bài trên không
  gắn với biến thể do LLM sinh (đối tượng có lỗi dịch).
- **Thí nghiệm tối thiểu:** 3 game × ~6 biến thể × 4 chế độ × 5 seed, báo số ván để đạt ngưỡng sức mạnh (so với MCTS cố định) có khoảng tin cậy.
- **Rủi ro trùng:** cao với #8 nếu chỉ lặp lại chuyển mạng; thấp nếu nhấn loại biến thể và chi phí.

### Câu 3: dự đoán mất cân bằng từ vài trăm ván

- **Gần nhất:** #6 (chỉ số thô từ 10 ván), #7 (đo cân bằng bằng tự chơi + Bayes), #19, #20, #22.
- **Khoảng trống:** độ chính xác dự đoán *theo số ván* (hàng trăm so với hàng chục nghìn), có khoảng tin cậy, và với bot yếu/mạnh khác nhau
  (bot yếu có thể cho chỉ số cân bằng sai so với bot mạnh).
- **Thí nghiệm tối thiểu:** chọn ~30 biến thể; lấy "sự thật nền" từ 20.000+ ván bot mạnh; xem N = 100, 300, 1.000 ván với bot yếu/mạnh có dự đoán đúng
  dấu và độ lớn lợi thế người đi trước, độ dài ván, tỉ lệ kết thúc không.
- **Rủi ro trùng:** trung bình; bài toán nhỏ nhưng khó thành đóng góp độc lập.

### Câu 4: kingmaking và chiến lược ổn định ≥ 3 người

- **Gần nhất:** #12, #13 (đánh giá, chưa phải kingmaking), bài tác tử Nash 3 người, bài thiết kế kingmaking.
- **Khoảng trống:** chưa tìm thấy thước đo kingmaking định lượng trên quần thể bot cho game bàn; định nghĩa chuẩn còn thiếu.
- **Thí nghiệm tối thiểu:** định nghĩa thước đo (ví dụ mức người thứ ba đổi được người thắng bằng nước đi không làm lợi cho chính mình), áp lên cá ngựa 3–4 người với
  quần thể bot, α-Rank cho xếp hạng.
- **Rủi ro trùng:** thấp về công trình đã có, nhưng rủi ro cao về khả năng đo (bot chưa mạnh thì kết luận vô nghĩa) và chi phí.

## 4. Mốc so sánh và giấy phép

- **Ludii:** dùng làm mốc cho Câu 1 (GDG) và Câu 2 (chuyển mạng, #8 có kho mã Transfer-DNNs-Ludii-Polygames). Brief nhắc giấy phép
  CC BY-NC-ND của Digital Ludeme Project; **tìm kiếm không xác nhận được** điều khoản này (cần đọc LICENSE/trang tải Ludii). Nếu đúng: không
  sao chép/biến đổi mô tả game DLP vào repo hoặc làm bộ dữ liệu phái sinh phân phối công khai; chỉ chạy làm đường cơ sở nội bộ và trích dẫn kết quả.
- **OpenSpiel:** mốc bot (MCTS, AlphaZero) và game cơ sở (tic-tac-toe, Connect Four; không có cá ngựa sẵn). Giấy phép mã chưa xác minh trong khảo sát này
  (cần kiểm tra LICENSE kho mã).
- **Bộ dữ liệu:** bộ game Ludii (có nguồn gốc DLP) dùng cho huấn luyện của #1, #2, #6 — cùng ràng buộc giấy phép trên; không dùng để huấn luyện/phân phối.
- Mọi bộ biến thể chữ và spec của dự án nên **tự viết** (ROADMAP đã quy định không đưa nguyên văn rulebook).

## 5. Gợi ý cho Rule Spec và thước đo

- **Chỉ số cân bằng** nên có tối thiểu: lợi thế người đi trước (hiệu tỉ lệ thắng giữa chỗ ngồi), tỉ lệ hòa/decisiveness, completion (ván kết thúc trong giới hạn),
  agency (tỉ lệ lượt có > 1 nước hợp lệ), độ dài ván; thêm kỹ năng so với may rủi (thắng của MCTS so với ngẫu nhiên), runaway leader, kingmaking. Bốn chỉ số đầu
  giống GAVEL nên dễ so sánh; báo cáo kèm khoảng tin cậy (khác GAVEL dùng 10 ván).
- **Gắn thẻ khái niệm** cho từng primitive/hành động trong spec (kiểu "concepts" của Ludii) để: đo độ mới/đa dạng, phân loại biến thể (tham số / sự kiện / điều kiện thắng /
  cấu trúc bàn) cho Câu 1–2, và phân tích lỗi theo lớp.
- **Biểu diễn diff:** lưu biến thể dưới dạng (spec nền, danh sách thay đổi) kèm mã băm, để đo "kích thước diff" và so sánh với sinh toàn bộ như #1–#3.
- **Không gian hành động có ánh xạ ổn định** giữa biến thể (kênh trạng thái/hành động có nghĩa cố định) để chuyển mạng như #8; ghi rõ trong interface.
- **Bộ kiểm cho pipeline:** invariant (tất định, nước hợp lệ), test tham chiếu viết tay, và "kiểm hướng" bằng mô phỏng (đổi luật thì chỉ số nào phải đổi).

## 6. Hạn chế của khảo sát

- **Không bài nào đọc toàn văn.** Không truy cập được arxiv.org/ar5iv/huggingface qua công cụ tải trang; thông tin lấy từ đoạn tóm tắt kết quả tìm kiếm (có phần do công cụ tìm kiếm
  tóm lược lại), nên chi tiết phương pháp, số liệu, giới hạn có thể thiếu hoặc sai.
- Bài #13 (Balduzzi), #10 (Browne & Maire, chỉ thấy bản academia.edu), giấy phép OpenSpiel và Ludii: **chưa xác minh**.
- arXiv 2205.00451 (trong brief): không tìm thấy; có thể sai ID. Chưa đưa vào đánh giá.
- Danh mục #24 (EngineLab) chỉ thấy trang danh mục hội nghị; #17 và #18 mới thấy ở mức tóm tắt; một bài mang ID dạng 2609.33115 xuất hiện trong tìm kiếm nhưng có dấu hiệu bất thường, **không dùng**.
- Chưa chạy thử Ludii và OpenSpiel (mục GĐ R còn lại); chưa kiểm cá ngựa/caro.
- Có thể còn bỏ sót công trình 2026 gần đây về biến thể luật do LLM sinh; nên tìm lại khi có truy cập arXiv.

## 7. Nguồn

- https://arxiv.org/abs/2407.17404
- https://arxiv.org/abs/2503.15783
- https://arxiv.org/abs/2508.16447
- https://arxiv.org/abs/2502.07128
- https://arxiv.org/abs/2511.05114
- https://arxiv.org/abs/2407.09388
- https://proceedings.neurips.cc/paper_files/paper/2024/file/c7b04e4e13bb77996d3ae2ff667231ac-Paper-Conference.pdf
- https://arxiv.org/abs/2602.06232
- https://arxiv.org/abs/2102.12375
- https://github.com/DennisSoemers/Transfer-DNNs-Ludii-Polygames
- https://arxiv.org/abs/1905.05013
- https://www.academia.edu/80415661/Evolutionary_Game_Design
- https://arxiv.org/abs/1908.09453
- https://arxiv.org/abs/1903.01373
- https://arxiv.org/abs/2508.03368
- https://arxiv.org/abs/2602.13214
- https://arxiv.org/abs/2508.08501
- https://arxiv.org/abs/2510.04542
- https://arxiv.org/abs/2602.19160
- https://arxiv.org/abs/2009.04374
- https://arxiv.org/abs/2406.00741
- https://arxiv.org/abs/2601.08211
- https://ojs.aaai.org/index.php/AIIDE/article/view/18777
- https://arxiv.org/abs/2106.02204
- https://icml.cc/virtual/2026/78726
- https://arxiv.org/abs/2410.02829
- https://arxiv.org/abs/1804.04789
