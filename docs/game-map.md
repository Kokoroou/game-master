<!-- Tệp sinh tự động từ games/catalog.json. Đừng sửa tay: chạy `node apps/web/scripts/game-map.mjs`. -->

# Bản đồ game

100 game dự kiến có trang luật trên `/guide`, xếp theo họ và cơ chế. Có tên ở đây **không** có nghĩa là đã chơi được:
xem ba cột trạng thái. Kế hoạch engine và bot ở [catalog-plan.md](catalog-plan.md).

## Tóm tắt

| Trạng thái | Số game |
| --- | --- |
| Có trang luật trên `/guide` | 14 |
| Có Rule Spec (dùng được qua engine và API) | 16 |
| Chơi được trên web | 14 |
| Chưa có gì trong ba mục trên | 84 |

| Loại | Số game | Nghĩa |
| --- | --- | --- |
| Cổ điển, dân gian | 63 | Truyền thống hoặc không gắn với một nhà phát hành |
| Dân gian Việt Nam | 8 | Ra đời hoặc có luật riêng quen thuộc ở Việt Nam |
| Hiện đại, tên gọi chung | 3 | Biết tác giả nhưng tên đã dùng chung, không coi là sản phẩm của một hãng |
| Thương mại | 26 | Sản phẩm của nhà phát hành; tên coi như nhãn hiệu |

## Tiêu chí chọn

1. **Hợp với dự án:** chơi theo lượt rời rạc, biểu đạt được bằng Rule Spec (kể cả khi engine còn thiếu
   primitive). Không nhận game vận động, phản xạ, vẽ, diễn xuất, thời gian thực.
2. **Phổ biến, phần đo được:** số phiên bản ngôn ngữ khác có bài Wikipedia về game (langlinkscount của MediaWiki API), đo ngày
   2026-12-22. Ngưỡng là **10**: 85 game đạt. Con số này chỉ đo mức được ghi chép ở nhiều ngôn ngữ, không
   phải số người chơi, và thiệt cho game chỉ phổ biến ở một nước.
3. **Phổ biến, phần biên tập:** 15 game dưới ngưỡng hoặc không đo được vẫn được chọn, có lý do ở
   [mục dưới](#chọn-theo-biên-tập).
4. **Cân bằng:** không phải mọi game đạt ngưỡng đều được chọn; danh sách được cân để có đủ họ và cơ chế, và để game
   thương mại không lấn át. Bước này là lựa chọn biên tập, không phải xếp hạng.

## Dữ liệu nằm ở đâu

| Thông tin | Nguồn |
| --- | --- |
| Danh mục, tên hiển thị, họ, cơ chế, may rủi, thông tin ẩn, loại, mức phổ biến | `games/catalog.json` |
| Luật máy chạy, số người chơi của game đã có spec | `games/<id>/spec.json` |
| Tổ tiên không có spec và quan hệ hiện trên `/guide/tree` | `games/families.json`, trường `lineage` của spec; gộp thành `games/lineage.json` |
| Quan hệ khác giữa các game trong bản đồ | `relations` trong `games/catalog.json` (không lặp lại cạnh của `lineage.json`) |
| Nguồn đối chiếu | `games/links.json` nếu nút đã có ở đó, không thì `sources` trong `games/catalog.json` |
| Trạng thái | Suy từ `games/*/spec.json`, trang trong `/guide` và danh sách game của web; không ghi tay |

Mục có `node` là game đã nằm trong phả hệ dưới id khác, ví dụ `connect-four` là biến thể `mnk-gravity`. Sửa catalog xong
thì chạy `node apps/web/scripts/game-map.mjs`; `npm test` của `apps/web` kiểm dữ liệu và kiểm tài liệu này không lệch.

## Tên và bản quyền

26 game ghi `trademark: true`: tên được coi như nhãn hiệu và chỉ dùng để nhận diện, đánh dấu ™ trong bảng. Đây
là phân loại thận trọng của dự án, không phải kết quả tra cứu đăng ký nhãn hiệu hay ý kiến pháp lý. Theo
[mục 5 của kế hoạch](catalog-plan.md#5-tên-hình-ảnh-và-luật), game loại này phát hành dưới tên riêng (`release_name`), hình
vẽ riêng và luật tự diễn đạt. Tên riêng đã có:
Connect Four → **Thả 4 quân**; các game còn lại chưa đặt.

## Theo họ

Cột "Phổ biến" là số đo ở trên, ᵇ nghĩa là chọn theo biên tập. "May rủi": có ngẫu nhiên ở đầu ván hay trong ván. "Ẩn": có
thông tin mà chỉ một số người chơi biết. "Engine thiếu" là ước lượng ban đầu; chữ cái là bước A–H của
[catalog-plan.md](catalog-plan.md#4-thứ-tự-thực-hiện), phần chữ là nhu cầu nằm ngoài các bước đó. (*) xem ghi chú trong catalog.

### Xếp hàng (5)

Đặt quân để tạo một hàng đủ dài trước đối thủ.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Tic-tac-toe | đặt quân, xếp hàng | 2 | Không | Không | 50 | Có | Có | Có | — |
| Cờ caro (Gomoku) | đặt quân, xếp hàng | 2 | Không | Không | 26 | Có | Có | Có | — |
| Renju (Liên Châu) | đặt quân, xếp hàng | 2 | Không | Không | 17 | — | — | — | đủ (ước lượng) |
| Thả 4 quân ™ | đặt quân, xếp hàng | 2 | Không | Không | 23 | Có | Có | Có | — |
| Quarto ™ | đặt quân, xếp hàng | 2 | Không | Không | 16 | — | — | — | đủ (ước lượng) |

### Mancala (rải hạt) (5)

Bốc hạt trong một hố rồi rải lần lượt vào các hố kế tiếp.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Kalah | rải hạt, ăn quân | 2 | Không | Không | 13 | Có | Có | Có | — |
| Ô ăn quan | rải hạt, ăn quân | 2 | Không | Không | 2 ᵇ | Có | Có | Có | — |
| Oware | rải hạt, ăn quân | 2 | Không | Không | 20 | Có | Có | Có | — |
| Bao | rải hạt, ăn quân | 2 | Không | Không | 12 | — | — | — | đủ (ước lượng) |
| Congkak | rải hạt, ăn quân | 2 | Không | Không | 12 | — | — | — | đủ (ước lượng) |

### Đua quân (8)

Đưa quân đi hết đường theo kết quả xúc xắc, que hoặc vỏ ốc.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Pachisi | đua đích, ăn quân | 2–4 | Trong ván | Không | 34 | — | — | — | E |
| Ludo | đua đích, ăn quân | 2–4 | Trong ván | Không | 30 | — | — | — | E |
| Cờ cá ngựa | đua đích, ăn quân | 2–4 | Trong ván | Không | 5 ᵇ | Có | Có | Có | — |
| Backgammon | đua đích, ăn quân | 2 | Trong ván | Không | 98 | — | — | — | E |
| Trò chơi hoàng gia Ur | đua đích, ăn quân | 2 | Trong ván | Không | 34 | — | — | — | đủ (ước lượng) |
| Rắn và thang | đua đích | 2+ | Trong ván | Không | 39 | — | — | — | đủ (ước lượng) |
| Trò con ngỗng | đua đích | chưa ghi | Trong ván | Không | 24 | — | — | — | đủ (ước lượng) |
| Yunnori | đua đích, ăn quân, chia phe | chưa ghi | Trong ván | Không | 16 | — | — | — | E |

### Cờ quân có cấp bậc (9)

Mỗi loại quân đi một kiểu; phần lớn thắng bằng cách bắt quân chủ.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Cờ vua | đi quân, ăn quân | 2 | Không | Không | 201 | — | Có | — | — |
| Cờ vua 960 | đi quân, ăn quân | 2 | Đầu ván | Không | 42 | — | — | — | đủ (ước lượng) |
| Shatranj | đi quân, ăn quân | 2 | Không | Không | 38 | — | — | — | đủ (ước lượng) |
| Cờ tướng | đi quân, ăn quân | 2 | Không | Không | 57 | — | Có | — | — |
| Cờ úp | đi quân, ăn quân | 2 | Đầu ván | Có | 2 ᵇ | — | — | — | H |
| Cờ tướng Triều Tiên (Janggi) | đi quân, ăn quân | 2 | Không | Không | 24 | — | — | — | đủ (ước lượng) |
| Cờ Nhật (Shogi) | đi quân, ăn quân, đặt quân | 2 | Không | Không | 54 | — | — | — | đủ (ước lượng) |
| Cờ Thái (Makruk) | đi quân, ăn quân | 2 | Không | Không | 25 | — | — | — | đủ (ước lượng) |
| Cờ thú (Đấu thú kỳ) | đi quân, ăn quân | 2 | Không | Không | 11 | — | — | — | đủ (ước lượng) |

### Vây đất, nối đường, lật quân (5)

Thắng nhờ vùng chiếm được, đường nối được hoặc số quân trên bàn.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Cờ vây | đặt quân, ăn quân, chiếm vùng | 2 | Không | Không | 120 | — | — | — | G |
| Cờ lật (Reversi) | đặt quân, ăn quân, chiếm vùng | 2 | Không | Không | 31 | Có | Có | Có | — |
| Hex | đặt quân, nối đường | 2 | Không | Không | 27 | — | — | — | G |
| Nối điểm tạo ô | đặt quân, chiếm vùng | 2 | Không | Không | 21 | Có | Có | Có | — |
| Blokus ™ | đặt quân, chiếm vùng | 2–4 | Không | Không | 16 | — | — | — | mảnh nhiều ô |

### Cờ đam và cờ nhảy (7)

Quân giống nhau, đi từng bước hoặc nhảy qua quân khác.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Cờ đam (8×8) | đi quân, ăn quân | 2 | Không | Không | 14 | Có | Có | Có | — |
| Cờ đam quốc tế (10×10) | đi quân, ăn quân | 2 | Không | Không | 12 | — | — | — | E |
| Alquerque | đi quân, ăn quân | 2 | Không | Không | 20 | — | — | — | đủ (ước lượng) |
| Fanorona | đi quân, ăn quân | 2 | Không | Không | 15 | — | — | — | đủ (ước lượng) |
| Halma | đi quân, đua đích | 2–4 (*) | Không | Không | 24 | — | — | — | đủ (ước lượng) |
| Cờ nhảy (bàn sao) | đi quân, đua đích | 2–6 (*) | Không | Không | 28 | — | — | — | đủ (ước lượng) |
| Đột phá (Breakthrough) | đi quân, ăn quân, đua đích | 2 | Không | Không | 6 ᵇ | Có | Có | Có | — |

### Xếp cối, vây bắt, săn đuổi (6)

Đi quân trên bàn đường kẻ hoặc hai bên không đều quân.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Cờ Mill (Nine Men's Morris) | đặt quân, đi quân, xếp hàng | 2 | Không | Không | 39 | Có | Có | Có | — |
| Cờ gánh | đi quân, ăn quân | 2 | Không | Không | 1 ᵇ | Có | Có | Có | — |
| Cáo và ngỗng | đi quân, ăn quân, hai bên khác nhau | 2 | Không | Không | 12 | — | — | — | đủ (ước lượng) |
| Cáo và chó săn | đi quân, hai bên khác nhau | 2 | Không | Không | 12 | Có | Có | Có | — |
| Cờ hổ và dê (Bagh-chal) | đặt quân, đi quân, ăn quân, hai bên khác nhau | 2 | Không | Không | 14 | — | — | — | đủ (ước lượng) |
| Tafl (Hnefatafl) | đi quân, ăn quân, hai bên khác nhau | 2 | Không | Không | 19 | — | — | — | đủ (ước lượng) |

### Cờ trừu tượng khác (3)

Thông tin đầy đủ, không may rủi, không thuộc các họ trên.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Nim (bốc sỏi) | bốc bớt | 2 | Không | Không | 30 | — | — | — | đủ (ước lượng) |
| Abalone ™ | đi quân, ăn quân | 2 | Không | Không | 17 | — | — | — | đủ (ước lượng) |
| Quoridor ™ | đi quân, đặt quân, đua đích | 2–4 (*) | Không | Không | 17 | — | — | — | G |

### Giấu và suy luận (8)

Trọng tâm là thông tin ẩn và loại trừ.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Bắn tàu ™ | suy luận | 2 | Không | Có | 33 | — | — | — | H |
| Stratego ™ | đi quân, ăn quân, suy luận, nói dối, đánh lừa | 2 | Không | Có | 25 | — | — | — | H |
| Cờ lục chiến (Luzhanqi) | đi quân, ăn quân, suy luận, nói dối, đánh lừa | 2 (*) | Không | Có | 10 | — | — | — | H |
| Cluedo ™ | suy luận, đi quân | 2–6 (*) | Trong ván | Có | 40 | — | — | — | H |
| Mastermind ™ | suy luận | 2 | Không | Có | 25 | — | — | — | H |
| Love Letter ™ | suy luận, nói dối, đánh lừa | 2–4 (*) | Trong ván | Có | 10 | — | — | — | H |
| Hanabi ™ | hợp tác, suy luận | 2–5 | Trong ván | Có | 14 | — | — | — | H |
| Scotland Yard ™ | đi quân, suy luận, hai bên khác nhau, chia phe | 3–6 | Đầu ván | Có | 12 | — | — | — | H |

### Bài ăn lượt (7)

Mỗi người ra bài, bộ mạnh nhất ăn cả lượt.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Whist | ăn lượt, chia phe | 4 | Đầu ván | Có | 29 | — | — | — | H |
| Bridge | ăn lượt, gọi bài, đấu giá, chia phe | 4 | Đầu ván | Có | 56 | — | — | — | H |
| Hearts | ăn lượt | 3–6 | Đầu ván | Có | 13 | — | — | — | H |
| Spades | ăn lượt, gọi bài, đấu giá, chia phe | 4 | Đầu ván | Có | 18 | — | — | — | H |
| Skat | ăn lượt, gọi bài, đấu giá | 3 | Đầu ván | Có | 29 | — | — | — | H |
| Belote | ăn lượt, gọi bài, đấu giá, ghép bộ, chia phe | 4 | Đầu ván | Có | 19 | — | — | — | H |
| Tam cúc | ăn lượt | 2–4 | Đầu ván | Có | 2 ᵇ | — | — | — | H, nước đi nhiều lá |

### Bài đánh hết (7)

Ai hết bài trên tay trước thì thắng.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Tiến lên | đánh lớn dần, đánh hết bài | 2–4 (*) | Đầu ván | Có | 2 ᵇ | — | — | — | H, nước đi nhiều lá |
| Big Two (Capsa) | đánh lớn dần, đánh hết bài | 2–4 | Đầu ván | Có | 7 ᵇ | — | — | — | H, nước đi nhiều lá |
| Đấu địa chủ | đánh lớn dần, đánh hết bài, chia phe, hai bên khác nhau, gọi bài, đấu giá | 3 | Đầu ván | Có | 9 ᵇ | — | — | — | H, nước đi nhiều lá |
| President | đánh lớn dần, đánh hết bài | 3–8 | Đầu ván | Có | 9 ᵇ | — | — | — | H, nước đi nhiều lá |
| Crazy Eights | đánh hết bài | 2–7 | Trong ván | Có | 14 | — | — | — | H |
| Uno ™ | đánh hết bài | 2–10 | Trong ván | Có | 45 | — | — | — | H |
| Bài tấn (Durak) | đánh hết bài | 2–6 | Trong ván | Có | 22 | — | — | — | H |

### Bài và quân ghép bộ (9)

Bốc và đánh để ghép thành bộ giống nhau hoặc dây liên tiếp.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Rummy | ghép bộ | chưa ghi | Trong ván | Có | 35 | — | — | — | H, nước đi nhiều lá |
| Gin Rummy | ghép bộ | 2 | Trong ván | Có | 13 | — | — | — | H, nước đi nhiều lá |
| Canasta | ghép bộ, chia phe | 2–4 | Trong ván | Có | 27 | — | — | — | H, nước đi nhiều lá |
| Phỏm (tá lả) | ghép bộ | 2+ | Trong ván | Có | 0 ᵇ | — | — | — | H, nước đi nhiều lá |
| Tổ tôm | ghép bộ | 5 (*) | Trong ván | Có | 2 ᵇ | — | — | — | H, nước đi nhiều lá, chen lượt |
| Chắn | ghép bộ | 4 | Trong ván | Có | ? ᵇ | — | — | — | H, nước đi nhiều lá, chen lượt |
| Mạt chược | ghép bộ | 2–4 | Trong ván | Có | 58 | — | — | — | H, nước đi nhiều lá, chen lượt |
| Mạt chược Nhật (Riichi) | ghép bộ, đặt cược | chưa ghi | Trong ván | Có | 8 ᵇ | — | — | — | H, nước đi nhiều lá, chen lượt |
| Rummikub ™ | ghép bộ, đánh hết bài | 2–4 | Trong ván | Có | 27 | — | — | — | H, nước đi nhiều lá |

### So bài và bắt bài (7)

So độ mạnh của bộ bài, hoặc dùng bài trên tay bắt bài trên bàn.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Poker Texas Hold'em | so bộ, đặt cược, nói dối, đánh lừa | 2–10 (*) | Trong ván | Có | 41 | — | — | — | H |
| Blackjack | so bộ, đặt cược, thử vận, hai bên khác nhau | 2–7 (*) | Trong ván | Có | 53 | — | — | — | H |
| Mậu binh | so bộ | 2–4 | Đầu ván | Có | 11 | — | — | — | H, chọn đồng thời, nước đi nhiều lá |
| Cribbage | so bộ | 2–4 (*) | Đầu ván | Có | 15 | — | — | — | H, nước đi nhiều lá |
| Scopa | bắt bài trên bàn, chia phe | 2–6 (*) | Trong ván | Có | 18 | — | — | — | H, nước đi nhiều lá |
| Koi-Koi | bắt bài trên bàn, thử vận | chưa ghi | Trong ván | Có | 11 | — | — | — | H, nước đi nhiều lá |
| Go-Stop | bắt bài trên bàn, thử vận | 2–4 (*) | Trong ván | Có | 12 | — | — | — | H, nước đi nhiều lá |

### Xúc xắc và domino (3)

Dụng cụ chính là xúc xắc hoặc quân domino, không thuộc họ đua quân.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Yahtzee ™ | ghép mặt xúc xắc, thử vận | 2–10 | Trong ván | Không | 27 | — | — | — | đủ (ước lượng) |
| Xúc xắc nói dối (Liar's Dice) | gọi bài, đấu giá, nói dối, đánh lừa, suy luận | 2+ | Trong ván | Có | 7 ᵇ | — | — | — | H |
| Domino | đánh hết bài | chưa ghi | Trong ván | Có | 76 | — | — | — | H |

### Board game hiện đại (11)

Game thương mại có tác giả hoặc nhà phát hành, thường kết hợp nhiều cơ chế.

| Game | Cơ chế | Người | May rủi | Ẩn | Phổ biến | Trang luật | Rule Spec | Web | Engine thiếu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Catan ™ | xúc xắc sinh tài nguyên, xây dựng, mua nâng cấp, trao đổi, xây tuyến | 3–4 | Trong ván | Có | 41 | — | — | — | G, H, thương lượng |
| Carcassonne ™ | ghép mảnh, chiếm vùng | 2–5 | Trong ván | Không | 31 | — | — | — | G, H, bàn mở rộng |
| Cờ tỷ phú (Monopoly) ™ | đua đích, trao đổi | 2–6 | Trong ván | Không | 75 | — | — | — | H, thương lượng |
| Risk ™ | đi quân, ăn quân, chiếm vùng | 2–6 | Trong ván | Có | 36 | — | — | — | G, H |
| Ticket to Ride ™ | xây tuyến, gom bộ | 2–5 | Trong ván | Có | 25 | — | — | — | G, H |
| Pandemic ™ | hợp tác, đi quân, gom bộ | 2–4 | Trong ván | Không | 20 | — | — | — | H, thẻ có luật riêng |
| Splendor ™ | gom bộ, xây dựng, mua nâng cấp | 2–4 | Trong ván | Có | 16 | — | — | — | H |
| 7 Wonders ™ | chọn rồi chuyền bài, gom bộ, xây dựng, mua nâng cấp | 2–7 | Trong ván | Có | 18 | — | — | — | H, chọn đồng thời, thẻ có luật riêng |
| Dominion ™ | xây bộ bài | 2–4 | Trong ván | Có | 18 | — | — | — | H, thẻ có luật riêng |
| Exploding Kittens ™ | thử vận, nói dối, đánh lừa | 2–5 | Trong ván | Có | 15 | — | — | — | H, chen lượt, thẻ có luật riêng |
| Scrabble ™ | ghép mảnh | 2–4 | Trong ván | Có | 65 | — | — | — | H, danh sách từ |

## Theo cơ chế

| Cơ chế | Nghĩa | Game |
| --- | --- | --- |
| Đặt quân | Đặt quân mới lên bàn | Tic-tac-toe, Cờ caro (Gomoku), Renju (Liên Châu), Thả 4 quân, Quarto, Cờ Nhật (Shogi), Cờ vây, Cờ lật (Reversi), Hex, Nối điểm tạo ô, Blokus, Cờ Mill (Nine Men's Morris), Cờ hổ và dê (Bagh-chal), Quoridor |
| Đi quân | Di chuyển quân đã có trên bàn | Cờ vua, Cờ vua 960, Shatranj, Cờ tướng, Cờ úp, Cờ tướng Triều Tiên (Janggi), Cờ Nhật (Shogi), Cờ Thái (Makruk), Cờ thú (Đấu thú kỳ), Cờ đam (8×8), Cờ đam quốc tế (10×10), Alquerque, Fanorona, Halma, Cờ nhảy (bàn sao), Đột phá (Breakthrough), Cờ Mill (Nine Men's Morris), Cờ gánh, Cáo và ngỗng, Cáo và chó săn, Cờ hổ và dê (Bagh-chal), Tafl (Hnefatafl), Abalone, Quoridor, Stratego, Cờ lục chiến (Luzhanqi), Cluedo, Scotland Yard, Risk, Pandemic |
| Ăn quân | Loại, bắt hoặc đổi chủ quân (hạt) của đối phương | Kalah, Ô ăn quan, Oware, Bao, Congkak, Pachisi, Ludo, Cờ cá ngựa, Backgammon, Trò chơi hoàng gia Ur, Yunnori, Cờ vua, Cờ vua 960, Shatranj, Cờ tướng, Cờ úp, Cờ tướng Triều Tiên (Janggi), Cờ Nhật (Shogi), Cờ Thái (Makruk), Cờ thú (Đấu thú kỳ), Cờ vây, Cờ lật (Reversi), Cờ đam (8×8), Cờ đam quốc tế (10×10), Alquerque, Fanorona, Đột phá (Breakthrough), Cờ gánh, Cáo và ngỗng, Cờ hổ và dê (Bagh-chal), Tafl (Hnefatafl), Abalone, Stratego, Cờ lục chiến (Luzhanqi), Risk |
| Xếp hàng | Tạo hàng quân thẳng | Tic-tac-toe, Cờ caro (Gomoku), Renju (Liên Châu), Thả 4 quân, Quarto, Cờ Mill (Nine Men's Morris) |
| Nối đường | Nối các vị trí thành một đường liền | Hex |
| Chiếm vùng | Tính thắng thua hoặc điểm theo ô, vùng giữ được | Cờ vây, Cờ lật (Reversi), Nối điểm tạo ô, Blokus, Carcassonne, Risk |
| Đua đích | Đưa quân tới đích trước | Pachisi, Ludo, Cờ cá ngựa, Backgammon, Trò chơi hoàng gia Ur, Rắn và thang, Trò con ngỗng, Yunnori, Halma, Cờ nhảy (bàn sao), Đột phá (Breakthrough), Quoridor, Cờ tỷ phú (Monopoly) |
| Rải hạt | Bốc hạt rồi rải vào các hố kế tiếp | Kalah, Ô ăn quan, Oware, Bao, Congkak |
| Bốc bớt | Lần lượt lấy vật khỏi đống chung | Nim (bốc sỏi) |
| Hai bên khác nhau | Các bên có quân, mục tiêu hoặc vai trò khác nhau | Cáo và ngỗng, Cáo và chó săn, Cờ hổ và dê (Bagh-chal), Tafl (Hnefatafl), Scotland Yard, Đấu địa chủ, Blackjack |
| Chia phe | Có người chơi cùng phe | Yunnori, Scotland Yard, Whist, Bridge, Spades, Belote, Đấu địa chủ, Canasta, Scopa |
| Hợp tác | Mọi người cùng thắng hoặc cùng thua | Hanabi, Pandemic |
| Suy luận | Tìm thông tin ẩn qua manh mối | Bắn tàu, Stratego, Cờ lục chiến (Luzhanqi), Cluedo, Mastermind, Love Letter, Hanabi, Scotland Yard, Xúc xắc nói dối (Liar's Dice) |
| Nói dối, đánh lừa | Có lợi khi làm người khác tin sai | Stratego, Cờ lục chiến (Luzhanqi), Love Letter, Poker Texas Hold'em, Xúc xắc nói dối (Liar's Dice), Exploding Kittens |
| Gọi bài, đấu giá | Cam kết một mức để giành quyền hoặc hợp đồng | Bridge, Spades, Skat, Belote, Đấu địa chủ, Xúc xắc nói dối (Liar's Dice) |
| Đặt cược | Đặt điểm hoặc chip theo sức mạnh bài | Mạt chược Nhật (Riichi), Poker Texas Hold'em, Blackjack |
| Ăn lượt | Mỗi người ra bài, bộ mạnh nhất ăn cả lượt | Whist, Bridge, Hearts, Spades, Skat, Belote, Tam cúc |
| Đánh lớn dần | Phải ra bộ cùng kiểu và lớn hơn, hoặc bỏ lượt | Tiến lên, Big Two (Capsa), Đấu địa chủ, President |
| Đánh hết bài | Mục tiêu là hết bài hoặc quân trên tay | Tiến lên, Big Two (Capsa), Đấu địa chủ, President, Crazy Eights, Uno, Bài tấn (Durak), Rummikub, Domino |
| Ghép bộ | Ghép bộ giống nhau hoặc dây liên tiếp | Belote, Rummy, Gin Rummy, Canasta, Phỏm (tá lả), Tổ tôm, Chắn, Mạt chược, Mạt chược Nhật (Riichi), Rummikub |
| Bắt bài trên bàn | Dùng bài trên tay để lấy bài ngửa trên bàn | Scopa, Koi-Koi, Go-Stop |
| So bộ | So độ mạnh hoặc điểm của bộ bài | Poker Texas Hold'em, Blackjack, Mậu binh, Cribbage |
| Thử vận | Chọn dừng để giữ điểm hoặc tiếp tục và có thể mất | Blackjack, Koi-Koi, Go-Stop, Yahtzee, Exploding Kittens |
| Ghép mặt xúc xắc | Gieo lại để tạo tổ hợp mặt | Yahtzee |
| Xúc xắc sinh tài nguyên | Kết quả gieo quyết định ai nhận tài nguyên | Catan |
| Xây dựng, mua nâng cấp | Dùng tài nguyên lấy thứ giúp các lượt sau | Catan, Splendor, 7 Wonders |
| Trao đổi | Người chơi đổi tài nguyên, tài sản với nhau | Catan, Cờ tỷ phú (Monopoly) |
| Xây tuyến | Chiếm cạnh trên bản đồ để nối các điểm | Catan, Ticket to Ride |
| Ghép mảnh | Đặt mảnh hoặc chữ khớp với phần đã có | Carcassonne, Scrabble |
| Gom bộ | Gom thẻ cùng loại để đổi điểm hoặc quyền | Ticket to Ride, Pandemic, Splendor, 7 Wonders |
| Chọn rồi chuyền bài | Giữ một lá, chuyền phần còn lại | 7 Wonders |
| Xây bộ bài | Mua thẻ vào bộ bài của mình trong ván | Dominion |

## Quan hệ

Sơ đồ chỉ vẽ dòng dõi: mũi tên đi từ game gốc tới biến thể hoặc hậu duệ. Bảng bên dưới có thêm các quan hệ "liên quan",
tức là giống nhau về cơ chế hoặc dụng cụ, không khẳng định cùng nguồn gốc.

```mermaid
flowchart LR
  subgraph f_n_in_a_row["Xếp hàng"]
    n_gomoku["Cờ caro (Gomoku)"]
    n_renju["Renju (Liên Châu)"]
    n_connect_four["Thả 4 quân"]
  end
  subgraph f_mancala["Mancala (rải hạt)"]
    n_kalah["Kalah"]
    n_o_an_quan["Ô ăn quan"]
    n_oware["Oware"]
    n_bao["Bao"]
    n_congkak["Congkak"]
  end
  subgraph f_race["Đua quân"]
    n_pachisi["Pachisi"]
    n_ludo_classic["Ludo"]
    n_ludo["Cờ cá ngựa"]
  end
  subgraph f_chess_like["Cờ quân có cấp bậc"]
    n_chess["Cờ vua"]
    n_chess960["Cờ vua 960"]
    n_shatranj["Shatranj"]
    n_xiangqi["Cờ tướng"]
    n_co_up["Cờ úp"]
    n_janggi["Cờ tướng Triều Tiên (Janggi)"]
    n_shogi["Cờ Nhật (Shogi)"]
    n_makruk["Cờ Thái (Makruk)"]
  end
  subgraph f_draughts_like["Cờ đam và cờ nhảy"]
    n_draughts["Cờ đam (8×8)"]
    n_alquerque["Alquerque"]
    n_fanorona["Fanorona"]
    n_halma["Halma"]
    n_chinese_checkers["Cờ nhảy (bàn sao)"]
  end
  subgraph f_trick_taking["Bài ăn lượt"]
    n_whist["Whist"]
    n_contract_bridge["Bridge"]
    n_hearts["Hearts"]
    n_spades["Spades"]
  end
  subgraph f_shedding["Bài đánh hết"]
    n_crazy_eights["Crazy Eights"]
    n_uno["Uno"]
  end
  subgraph f_melding["Bài và quân ghép bộ"]
    n_rummy["Rummy"]
    n_gin_rummy["Gin Rummy"]
    n_canasta["Canasta"]
    n_mahjong["Mạt chược"]
    n_riichi_mahjong["Mạt chược Nhật (Riichi)"]
    n_rummikub["Rummikub"]
  end
  n_chaturanga["Chaturanga"]
  n_mancala["Mancala"]
  n_mnk["Cờ caro m,n,k"]
  n_chaturanga --> n_chess
  n_mancala --> n_kalah
  n_ludo_classic --> n_ludo
  n_pachisi --> n_ludo_classic
  n_mnk --> n_connect_four
  n_mancala --> n_o_an_quan
  n_mancala --> n_oware
  n_chaturanga --> n_shogi
  n_chaturanga --> n_xiangqi
  n_gomoku --> n_renju
  n_mancala --> n_bao
  n_mancala --> n_congkak
  n_chess --> n_chess960
  n_chaturanga --> n_shatranj
  n_xiangqi --> n_co_up
  n_xiangqi --> n_janggi
  n_chaturanga --> n_makruk
  n_alquerque --> n_draughts
  n_alquerque --> n_fanorona
  n_halma --> n_chinese_checkers
  n_whist --> n_contract_bridge
  n_whist --> n_hearts
  n_whist --> n_spades
  n_crazy_eights --> n_uno
  n_rummy --> n_gin_rummy
  n_rummy --> n_canasta
  n_mahjong --> n_riichi_mahjong
  n_rummy -->|kết hợp| n_rummikub
  n_mahjong -->|kết hợp| n_rummikub
```

| Quan hệ | Ghi chú | Căn cứ |
| --- | --- | --- |
| Cờ vua biến thể hoặc hậu duệ của Chaturanga | — | phả hệ |
| Kalah biến thể hoặc hậu duệ của Mancala | — | phả hệ |
| Cờ cá ngựa biến thể hoặc hậu duệ của Ludo | — | phả hệ |
| Ludo biến thể hoặc hậu duệ của Pachisi | — | phả hệ |
| Thả 4 quân biến thể hoặc hậu duệ của Cờ caro m,n,k | — | phả hệ |
| Ô ăn quan biến thể hoặc hậu duệ của Mancala | — | phả hệ |
| Oware biến thể hoặc hậu duệ của Mancala | — | phả hệ |
| Cờ Nhật (Shogi) biến thể hoặc hậu duệ của Chaturanga | — | phả hệ |
| Cờ tướng biến thể hoặc hậu duệ của Chaturanga | — | phả hệ |
| Renju (Liên Châu) biến thể hoặc hậu duệ của Cờ caro (Gomoku) | Thêm các nước cấm cho bên đi trước để giảm lợi thế; chơi trên bàn 15×15 | [nguồn](https://en.wikipedia.org/wiki/Renju) |
| Quarto liên quan tới Tic-tac-toe | Cùng mục tiêu xếp hàng, nhưng hai bên dùng chung một bộ quân, và đối thủ chọn quân cho mình đặt | so sánh của dự án |
| Bao biến thể hoặc hậu duệ của Mancala | Mancala của Đông Phi | [nguồn](https://en.wikipedia.org/wiki/Bao_(game)) |
| Congkak biến thể hoặc hậu duệ của Mancala | Mancala của Đông Nam Á | [nguồn](https://en.wikipedia.org/wiki/Southeast_Asian_mancala) |
| Trò chơi hoàng gia Ur liên quan tới Backgammon | Đều là game đua hai người tung vật may rủi; không khẳng định game này sinh ra game kia | [nguồn](https://en.wikipedia.org/wiki/Royal_Game_of_Ur) |
| Rắn và thang liên quan tới Trò con ngỗng | Đều chỉ gieo xúc xắc rồi đi, có ô thưởng và ô phạt | so sánh của dự án |
| Yunnori liên quan tới Pachisi | Cùng kiểu đua nhiều quân về đích và đá quân đối phương; không khẳng định cùng nguồn gốc | so sánh của dự án |
| Cờ vua liên quan tới Shatranj | Cờ vua hiện đại phát triển dần từ shatranj sau khi game này vào châu Âu | [nguồn](https://en.wikipedia.org/wiki/Shatranj) |
| Cờ vua 960 biến thể hoặc hậu duệ của Cờ vua | Xáo thứ tự quân ở hàng cuối đầu ván, còn lại theo luật cờ vua | [nguồn](https://en.wikipedia.org/wiki/Chess960) |
| Shatranj biến thể hoặc hậu duệ của Chaturanga | Bắt nguồn từ chaturanga của Ấn Độ | [nguồn](https://en.wikipedia.org/wiki/Shatranj) |
| Cờ úp biến thể hoặc hậu duệ của Cờ tướng | Các quân trừ tướng đặt úp và xáo vị trí; quân đi theo vị trí ban đầu cho tới khi lật | [nguồn](https://vi.wikipedia.org/wiki/C%E1%BB%9D_%C3%BAp) |
| Cờ tướng Triều Tiên (Janggi) biến thể hoặc hậu duệ của Cờ tướng | Rất giống cờ tướng, cùng cỡ bàn 9×10 nhưng không có sông | [nguồn](https://en.wikipedia.org/wiki/Janggi) |
| Cờ Thái (Makruk) biến thể hoặc hậu duệ của Chaturanga | Được cho là xuất phát từ chaturanga hoặc một game họ hàng gần của nó **(còn tranh luận)** | [nguồn](https://en.wikipedia.org/wiki/Makruk) |
| Cờ thú (Đấu thú kỳ) liên quan tới Cờ lục chiến (Luzhanqi) | Đều so cấp bậc quân khi ăn; cờ thú để ngửa quân | [nguồn](https://en.wikipedia.org/wiki/Luzhanqi) |
| Cờ đam (8×8) biến thể hoặc hậu duệ của Alquerque | Alquerque thường được coi là tổ tiên của cờ đam | [nguồn](https://en.wikipedia.org/wiki/Alquerque) |
| Cờ đam quốc tế (10×10) liên quan tới Cờ đam (8×8) | Cùng nhóm cờ đam: bàn 10×10, mỗi bên 20 quân, thay vì 8×8 và 12 quân | [nguồn](https://en.wikipedia.org/wiki/International_draughts) |
| Fanorona biến thể hoặc hậu duệ của Alquerque | Alquerque thường được coi là tổ tiên của fanorona | [nguồn](https://en.wikipedia.org/wiki/Alquerque) |
| Cờ nhảy (bàn sao) biến thể hoặc hậu duệ của Halma | Bản hiện đại, đơn giản hơn của Halma trên bàn hình sao | [nguồn](https://en.wikipedia.org/wiki/Chinese_checkers) |
| Cờ Mill (Nine Men's Morris) liên quan tới Tic-tac-toe | Đều xếp ba quân thẳng hàng; Cờ Mill còn di chuyển quân và loại quân đối phương | so sánh của dự án |
| Cáo và chó săn liên quan tới Cáo và ngỗng | Cùng nhóm game cáo: một bên một quân, bên kia nhiều quân | [nguồn](https://en.wikipedia.org/wiki/Fox_games) |
| Cờ hổ và dê (Bagh-chal) liên quan tới Cáo và ngỗng | Đều là game săn đuổi hai bên không đều quân; không khẳng định cùng nguồn gốc | so sánh của dự án |
| Cờ lục chiến (Luzhanqi) liên quan tới Stratego | Đều giấu cấp bậc quân và săn cờ của đối phương | [nguồn](https://en.wikipedia.org/wiki/Luzhanqi) |
| Mastermind liên quan tới Cluedo | Đều tìm đáp án ẩn bằng cách loại trừ qua từng câu trả lời | so sánh của dự án |
| Bridge biến thể hoặc hậu duệ của Whist | Thuộc họ whist; thêm đấu giá để chọn hợp đồng | [nguồn](https://en.wikipedia.org/wiki/Spades_(card_game)) |
| Hearts biến thể hoặc hậu duệ của Whist | Thuộc nhóm whist, nhưng tránh ăn các lá bị phạt | [nguồn](https://en.wikipedia.org/wiki/Hearts_(card_game)) |
| Spades biến thể hoặc hậu duệ của Whist | Thuộc họ whist; bích luôn là chất chủ, mỗi bên gọi trước số lượt ăn | [nguồn](https://en.wikipedia.org/wiki/Spades_(card_game)) |
| Tam cúc liên quan tới Cờ tướng | Bộ bài 32 lá mang tên và số lượng quân như một bộ cờ tướng; cách chơi khác hẳn | [nguồn](https://vi.wikipedia.org/wiki/Tam_c%C3%BAc) |
| Big Two (Capsa) liên quan tới Tiến lên | Cùng kiểu đánh bài lớn dần, 2 là lá lớn nhất | [nguồn](https://en.wikipedia.org/wiki/Big_two) |
| Đấu địa chủ liên quan tới Tiến lên | Cùng kiểu đánh bài lớn dần; ở đây hai người hợp sức chống một "địa chủ" | [nguồn](https://en.wikipedia.org/wiki/Ti%E1%BA%BFn_l%C3%AAn) |
| President liên quan tới Tiến lên | Được mô tả là bản phương Tây của các game đánh lớn dần châu Á, trong đó có tiến lên | [nguồn](https://en.wikipedia.org/wiki/President_(card_game)) |
| Uno biến thể hoặc hậu duệ của Crazy Eights | Bộ bài riêng, phát triển từ họ crazy eights | [nguồn](https://en.wikipedia.org/wiki/Uno_(card_game)) |
| Gin Rummy biến thể hoặc hậu duệ của Rummy | Bản rummy cho hai người | [nguồn](https://en.wikipedia.org/wiki/Gin_rummy) |
| Canasta biến thể hoặc hậu duệ của Rummy | Thuộc họ rummy, dùng hai bộ bài; được cho là biến thể của 500 rum | [nguồn](https://en.wikipedia.org/wiki/Canasta) |
| Phỏm (tá lả) liên quan tới Rummy | Cùng cách ghép bộ ba và dây, bốc và đánh một lá mỗi lượt; chưa tìm được nguồn về dòng dõi | so sánh của dự án |
| Chắn liên quan tới Tổ tôm | Dùng bộ bài tổ tôm bỏ bớt 5 hàng quân, còn 100 lá | [nguồn](https://vi.wikipedia.org/wiki/T%E1%BB%95_t%C3%B4m) |
| Mạt chược liên quan tới Rummy | Cùng kiểu bốc, đánh và ghép bộ; mạt chược dùng quân thay cho lá bài | [nguồn](https://en.wikipedia.org/wiki/Mahjong) |
| Mạt chược Nhật (Riichi) biến thể hoặc hậu duệ của Mạt chược | Thêm riichi (đặt cược khi bài chờ) và dora (quân thưởng) | [nguồn](https://en.wikipedia.org/wiki/Japanese_mahjong) |
| Rummikub kết hợp từ Rummy | Ghép bộ và dây số như rummy | [nguồn](https://en.wikipedia.org/wiki/Rummikub) |
| Rummikub kết hợp từ Mạt chược | Chơi bằng quân thay cho lá bài như mạt chược | [nguồn](https://en.wikipedia.org/wiki/Rummikub) |
| Mậu binh liên quan tới Poker Texas Hold'em | Cùng bảng xếp hạng bộ bài poker, nhưng xếp 13 lá thành ba chi và không có vòng đặt cược | [nguồn](https://en.wikipedia.org/wiki/Chinese_poker) |
| Koi-Koi liên quan tới Scopa | Đều dùng bài trên tay để bắt bài ngửa trên bàn; bộ bài và cách tính điểm khác hẳn | so sánh của dự án |
| Go-Stop liên quan tới Koi-Koi | Cùng bộ bài hoa và cùng lựa chọn dừng hay chơi tiếp; nguồn ghi mỗi game chịu ảnh hưởng của game kia, thứ tự trước sau chưa rõ **(còn tranh luận)** | [nguồn](https://en.wikipedia.org/wiki/Go-Stop) |

## Thứ tự đề xuất viết trang luật

Xếp theo đợt; trong mỗi đợt, game phổ biến hơn (theo số đo ở trên) đi trước. Game liên quan với nhau nên viết liền nhau để
dùng chung cách giải thích.

1. **Đã có Rule Spec, chưa có trang luật** (2): Cờ vua, Cờ tướng.
2. **Dân gian Việt Nam** (5): Tam cúc, Tiến lên, Tổ tôm, Phỏm (tá lả), Chắn.
3. **Cổ điển và tên gọi chung** (54): Cờ vây, Backgammon, Domino, Mạt chược, Bridge, Cờ Nhật (Shogi), Blackjack, Cờ vua 960, Poker Texas Hold'em, Rắn và thang, Shatranj, Rummy, Pachisi, Trò chơi hoàng gia Ur, Ludo, Nim (bốc sỏi), Skat, Whist, Cờ nhảy (bàn sao), Canasta, Hex, Cờ Thái (Makruk), Trò con ngỗng, Halma, Cờ tướng Triều Tiên (Janggi), Bài tấn (Durak), Alquerque, Belote, Tafl (Hnefatafl), Scopa, Spades, Renju (Liên Châu), Yunnori, Cribbage, Fanorona, Cờ hổ và dê (Bagh-chal), Crazy Eights, Gin Rummy, Hearts, Bao, Congkak, Cáo và ngỗng, Go-Stop, Cờ đam quốc tế (10×10), Cờ thú (Đấu thú kỳ), Koi-Koi, Mậu binh, Cờ lục chiến (Luzhanqi), Đấu địa chủ, President, Mạt chược Nhật (Riichi), Big Two (Capsa), Xúc xắc nói dối (Liar's Dice), Cờ úp.
4. **Thương mại: đặt tên riêng trước khi viết** (25): Cờ tỷ phú (Monopoly), Scrabble, Uno, Catan, Cluedo, Risk, Bắn tàu, Carcassonne, Rummikub, Yahtzee, Mastermind, Stratego, Ticket to Ride, Pandemic, 7 Wonders, Dominion, Abalone, Quoridor, Blokus, Quarto, Splendor, Exploding Kittens, Hanabi, Scotland Yard, Love Letter.

Trang luật không cần đợi engine. Nếu muốn viết luôn Rule Spec thì 23 game sau được ước lượng là engine đã đủ
primitive (chưa thử viết spec): Renju (Liên Châu), Quarto, Bao, Congkak, Trò chơi hoàng gia Ur, Rắn và thang, Trò con ngỗng, Cờ vua 960, Shatranj, Cờ tướng Triều Tiên (Janggi), Cờ Nhật (Shogi), Cờ Thái (Makruk), Cờ thú (Đấu thú kỳ), Alquerque, Fanorona, Halma, Cờ nhảy (bàn sao), Cáo và ngỗng, Cờ hổ và dê (Bagh-chal), Tafl (Hnefatafl), Nim (bốc sỏi), Abalone, Yahtzee.

## Chọn theo biên tập

| Game | Số đo | Lý do |
| --- | --- | --- |
| Ô ăn quan | 2 | Trò dân gian Việt Nam, đã có Rule Spec |
| Cờ cá ngựa | 5 | Rất quen thuộc ở Việt Nam, đã có Rule Spec |
| Cờ úp | 2 | Phổ biến với người chơi cờ tướng ở Việt Nam |
| Đột phá (Breakthrough) | 6 | Đã có Rule Spec |
| Cờ gánh | 1 | Cờ dân gian Việt Nam, đã có Rule Spec |
| Tam cúc | 2 | Bài lá dân gian miền Bắc Việt Nam |
| Tiến lên | 2 | Game bài phổ biến ở Việt Nam |
| Big Two (Capsa) | 7 | Họ hàng gần của tiến lên, phổ biến ở Đông Á và Đông Nam Á |
| Đấu địa chủ | 9 | Một trong những game bài phổ biến nhất Trung Quốc, họ hàng của tiến lên |
| President | 9 | Đại diện phương Tây của nhóm bài đánh lớn dần |
| Phỏm (tá lả) | 0 | Game bài phổ biến ở Việt Nam |
| Tổ tôm | 2 | Bài lá dân gian Việt Nam |
| Chắn | không đo được | Bài lá dân gian miền Bắc Việt Nam; không có bài Wikipedia riêng nên không đo được |
| Mạt chược Nhật (Riichi) | 8 | Biến thể mạt chược ngày càng được chơi nhiều nhờ manga, anime và nền tảng trực tuyến |
| Xúc xắc nói dối (Liar's Dice) | 7 | Đại diện cho cơ chế nói dối và bắt lỗi bằng xúc xắc |

## Đạt ngưỡng nhưng chưa chọn

Danh sách này không đầy đủ: chỉ gồm game đã được đo và cân nhắc.

| Game | Số đo | Lý do |
| --- | --- | --- |
| Poker (nói chung) | 86 | Đã đại diện bằng Texas Hold'em |
| Senet | 35 | Luật gốc không còn, chỉ có bản phục dựng |
| Puerto Rico | 21 | Giữ cân bằng với game hiện đại đã chọn |
| Agricola | 16 | Nhiều luật và thẻ riêng, giữ cân bằng |
| Power Grid | 16 | Giữ cân bằng |
| Terraforming Mars | 14 | Nhiều thẻ có luật riêng, giữ cân bằng |
| Wingspan | 13 | Nhiều thẻ có luật riêng, giữ cân bằng |
| Citadels | 14 | Giữ cân bằng |
| Briscola | 18 | Họ ăn lượt đã có nhiều đại diện |
| Pinochle | 11 | Họ ăn lượt đã có nhiều đại diện |
| Euchre | 10 | Họ ăn lượt đã có nhiều đại diện |
| Mau-Mau | 14 | Rất gần Crazy Eights |
| Go Fish | 12 | Họ ghép bộ đã có nhiều đại diện |
| Lines of Action | 10 | Vừa đủ ngưỡng; họ trừu tượng đã có đại diện |

Rule Spec có trong repo nhưng không nằm trong bản đồ:

- `harvest`: Game tự thiết kế cho dự án, không phải game phổ biến có sẵn.
