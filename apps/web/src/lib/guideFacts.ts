// Ba ý "nhìn nhanh" của mỗi game: dụng cụ, một lượt, cách thắng. Chỉ rút gọn từ phần "Luật chơi" của chính trang đó
// (`content/guide/`); đổi luật ở trang thì sửa dòng tương ứng ở đây.
import type { Locale } from '../i18n';

/** [dụng cụ và bàn, một lượt làm gì, thắng khi nào] */
export type Facts = readonly [gear: string, turn: string, win: string];

export const GUIDE_FACTS: Record<string, Record<Locale, Facts>> = {
  alquerque: {
    vi: ['Bàn đường kẻ 5×5, mỗi bên 12 quân', 'Đi 1 bước hoặc nhảy ăn; ăn được thì bắt buộc', 'Ăn hết hoặc chặn hết nước của đối phương'],
    en: ['5×5 line board, 12 pieces each', 'Step once or jump to capture; capturing is compulsory', 'Capture everything or leave no move'],
  },
  backgammon: {
    vi: ['Bàn 24 điểm, 15 quân mỗi người, 2 xúc xắc', 'Gieo 2 xúc xắc, mỗi số là một lần đi', 'Rút hết 15 quân ra khỏi bàn trước'],
    en: ['24 points, 15 checkers each, 2 dice', 'Roll 2 dice; each number is one move', 'Bear off all 15 checkers first'],
  },
  'bagh-chal': {
    vi: ['Lưới 5×5 điểm: 4 hổ, 20 dê', 'Dê đặt rồi đi; hổ đi hoặc nhảy ăn', 'Hổ ăn 5 dê; dê vây kín cả 4 hổ'],
    en: ['5×5 points: 4 tigers, 20 goats', 'Goats are placed, then move; tigers move or jump', 'Tigers eat 5 goats; goats trap all 4 tigers'],
  },
  belote: {
    vi: ['32 lá, 4 người chia 2 đôi', 'Theo chất, có chất chủ, ăn từng lượt', 'Đôi nhận chủ cần hơn nửa tổng điểm'],
    en: ['32 cards, 4 players in 2 pairs', 'Follow suit, trumps, trick by trick', 'The taking pair needs over half the points'],
  },
  'big-two': {
    vi: ['52 lá, mỗi người 13 lá; lá 2 lớn nhất', 'Đánh bộ cùng số lá và mạnh hơn, hoặc bỏ', 'Hết bài đầu tiên'],
    en: ['52 cards, 13 each; 2 ranks highest', 'Play a stronger set of the same size, or pass', 'Be first to empty your hand'],
  },
  blackjack: {
    vi: ['Bộ bài; mỗi người đấu riêng với nhà cái', 'Rút, dừng, gấp đôi, tách hoặc đầu hàng', 'Gần 21 hơn nhà cái mà không quá'],
    en: ['Cards; each player against the dealer', 'Hit, stand, double, split or surrender', 'Beat the dealer closer to 21 without going over'],
  },
  canasta: {
    vi: ['108 lá, hai đôi, 11 lá mỗi người', 'Bốc hoặc lấy chồng bỏ, hạ bộ, bỏ 1 lá', 'Đạt 5000 điểm trước'],
    en: ['108 cards, two pairs, 11 cards each', 'Draw or take the pile, meld, discard 1', 'Reach 5000 points first'],
  },
  'cao-va-cho-san': {
    vi: ['32 ô tối bàn 8×8: 1 cáo, 4 chó', 'Đi chéo 1 ô; chó chỉ đi xuống', 'Cáo lên hàng trên cùng, hoặc chó vây kín cáo'],
    en: ['32 dark squares: 1 fox, 4 hounds', 'Move one square diagonally; hounds only downward', 'Fox reaches the top row, or hounds trap it'],
  },
  caro: {
    vi: ['Bàn m×n (phổ biến 15×15 hoặc 3×3)', 'Đặt 1 quân vào ô trống; X đi trước', 'Nối đủ k quân liên tiếp; bàn đầy thì hoà'],
    en: ['An m×n board (often 15×15 or 3×3)', 'Place one mark on an empty cell; X starts', 'Get k in a row; a full board is a draw'],
  },
  chess960: {
    vi: ['Bàn cờ vua, hàng sau xếp ngẫu nhiên', 'Đi quân như cờ vua, nhập thành đặc biệt', 'Chiếu hết vua đối thủ'],
    en: ['Chess board, shuffled back rank', 'Move as in chess, with its own castling', 'Checkmate the opposing king'],
  },
  'chinese-checkers': {
    vi: ['Bàn sao 121 điểm, 10 quân mỗi người', 'Bước 1 điểm, hoặc nhảy liên tiếp', 'Lấp đầy cánh đối diện trước'],
    en: ['121-point star, 10 pieces each', 'Step once, or chain jumps', 'Fill the opposite arm first'],
  },
  'co-dam': {
    vi: ['32 ô tối bàn 8×8, 12 quân mỗi người', 'Đi chéo 1 ô hoặc nhảy ăn (bắt buộc)', 'Đối thủ hết quân hoặc hết nước đi'],
    en: ['32 dark squares, 12 pieces each', 'Move diagonally or jump (captures are forced)', 'Opponent has no pieces or no move'],
  },
  'co-ganh': {
    vi: ['25 giao điểm (5×5), 8 quân mỗi người', 'Đi 1 quân theo đường kẻ; gánh hoặc chẹt', 'Đổi hết quân đối thủ sang màu mình'],
    en: ['25 points (5×5), 8 pieces each', 'Move one piece along a line; sandwich or smother', 'Turn every opposing piece to your colour'],
  },
  'co-lat': {
    vi: ['Bàn 8×8, quân hai mặt đen trắng', 'Đặt quân để kẹp rồi lật quân đối thủ', 'Nhiều quân hơn khi hết ván'],
    en: ['8×8 board, two-sided discs', 'Place a disc to trap and flip opposing discs', 'Have more discs at the end'],
  },
  'co-mill': {
    vi: ['24 điểm, 9 quân mỗi người', 'Đặt rồi đi quân; xếp cối thì bắt 1 quân', 'Đối thủ còn dưới 3 quân hoặc hết nước'],
    en: ['24 points, 9 pieces each', 'Place, then move; a mill captures 1 piece', 'Opponent drops below 3 or cannot move'],
  },
  'co-tuong': {
    vi: ['9×10 giao điểm, có sông và cung, 16 quân', 'Đi 1 quân theo cách riêng; Đỏ đi trước', 'Làm đối thủ hết nước đi hợp lệ'],
    en: ['9×10 points with river and palaces, 16 pieces', 'Move one piece its own way; Red starts', 'Leave the opponent with no legal move'],
  },
  'co-up': {
    vi: ['Bộ cờ tướng, quân úp (trừ tướng)', 'Quân úp đi theo vị trí, đi xong lật ngửa', 'Chiếu hết hoặc làm đối thủ hết nước'],
    en: ['Xiangqi set, pieces face down (not generals)', 'Hidden pieces move by their square, then flip', 'Checkmate or leave no legal move'],
  },
  'co-vua': {
    vi: ['Bàn 8×8, 16 quân mỗi bên', 'Đi 1 quân; Trắng đi trước', 'Chiếu hết vua đối thủ'],
    en: ['8×8 board, 16 pieces each', 'Move one piece; White starts', 'Checkmate the opposing king'],
  },
  congkak: {
    vi: ['2 hàng 7 hố, 2 kho, 98 hạt', 'Bốc một hố, rải theo chiều kim đồng hồ', 'Đối phương không còn lấp được hố nào'],
    en: ['2 rows of 7 pits, 2 stores, 98 seeds', 'Lift one pit and sow clockwise', 'Opponent can no longer fill a single pit'],
  },
  'contract-bridge': {
    vi: ['52 lá, 4 người chia 2 đôi', 'Đấu giá, rồi đánh từng vòng theo chất', 'Ăn đủ số vòng của hợp đồng để ghi điểm'],
    en: ['52 cards, 4 players in 2 pairs', 'Bid, then play tricks following suit', 'Take the contracted tricks to score'],
  },
  'crazy-eights': {
    vi: ['52 lá, 2 đến 7 người', 'Đánh cùng chất hoặc số; lá 8 đổi chất', 'Hết bài trước'],
    en: ['52 cards, 2 to 7 players', 'Match suit or rank; an 8 changes suit', 'Empty your hand first'],
  },
  cribbage: {
    vi: ['52 lá và bảng cắm chốt, 2 người', 'Đánh cộng dồn tới 31, rồi đếm bài', 'Tới 121 điểm trước'],
    en: ['52 cards and a peg board, 2 players', 'Play up to 31, then count hands', 'Reach 121 points first'],
  },
  dominoes: {
    vi: ['28 quân đôi sáu', 'Nối quân trùng số ở đầu chuỗi, hoặc bốc', 'Đạt 100 điểm trước qua nhiều ván'],
    en: ['28 double-six tiles', 'Match an open end, or draw', 'Reach 100 points first over several hands'],
  },
  'dot-pha': {
    vi: ['Bàn 8×8, 16 quân mỗi người', 'Tiến 1 ô thẳng hoặc chéo; chỉ ăn chéo', 'Tới hàng cuối hoặc ăn hết quân'],
    en: ['8×8 board, 16 pieces each', 'Advance straight or diagonally; capture diagonally', 'Reach the far row or capture everything'],
  },
  'dou-dizhu': {
    vi: ['54 lá, 3 người: 1 địa chủ, 2 nông dân', 'Đánh cùng kiểu và lớn hơn, hoặc bỏ', 'Phe có người hết bài trước'],
    en: ['54 cards, 3 players: 1 landlord, 2 peasants', 'Beat with the same pattern, or pass', 'The side that empties a hand first'],
  },
  durak: {
    vi: ['36 lá, có chất chủ', 'Một người tấn, người bên trái đỡ', 'Không là người còn bài sau cùng'],
    en: ['36 cards with a trump suit', 'One attacks, the player to the left defends', 'Do not be the last holding cards'],
  },
  fanorona: {
    vi: ['45 giao điểm (9×5), 22 quân mỗi bên', 'Đi 1 bước; ăn tiến hoặc ăn lùi cả hàng', 'Ăn hết quân đối phương'],
    en: ['45 points (9×5), 22 pieces each', 'One step; capture a line by approach or withdrawal', 'Capture every opposing piece'],
  },
  'fox-and-geese': {
    vi: ['Bàn chữ thập 33 điểm: 1 cáo, 13 ngỗng', 'Ngỗng đi 1 bước; cáo đi hoặc nhảy ăn', 'Ngỗng vây kín cáo; cáo ăn đến hết vây được'],
    en: ['33-point cross: 1 fox, 13 geese', 'Geese step; the fox steps or jumps', 'Geese trap the fox; fox eats until they cannot'],
  },
  'game-of-the-goose': {
    vi: ['Đường xoắn ốc 63 ô, 2 xúc xắc', 'Đi theo tổng xúc xắc; ô đặc biệt có tác dụng', 'Tới đúng ô 63 trước'],
    en: ['63-square spiral, 2 dice', 'Move the total; special squares act', 'Land exactly on 63 first'],
  },
  'gin-rummy': {
    vi: ['52 lá, 2 người, 10 lá mỗi người', 'Bốc 1 lá rồi bỏ 1 lá; có thể gõ', 'Đạt 100 điểm trước'],
    en: ['52 cards, 2 players, 10 each', 'Draw one, discard one; you may knock', 'Reach 100 points first'],
  },
  'go-stop': {
    vi: ['Bài hoa, 2 hoặc 3 người', 'Đánh 1 lá, lật 1 lá; trùng tháng thì bắt', 'Đủ điểm tối thiểu rồi chọn Stop'],
    en: ['Flower cards, 2 or 3 players', 'Play one, flip one; capture matching months', 'Reach the minimum, then call Stop'],
  },
  go: {
    vi: ['Lưới 19×19 (hoặc 9×9, 13×13)', 'Đặt 1 quân lên giao điểm, hoặc bỏ lượt', 'Nhiều điểm hơn khi hai bên cùng bỏ lượt'],
    en: ['19×19 lines (or 9×9, 13×13)', 'Place a stone on a point, or pass', 'Score more after both pass'],
  },
  halma: {
    vi: ['Bàn 16×16, trại ở góc (19 hoặc 13 quân)', 'Bước 1 ô hoặc nhảy liên tiếp', 'Lấp đầy trại đối diện trước'],
    en: ['16×16 board, corner camps (19 or 13 pieces)', 'Step once or chain jumps', 'Fill the opposite camp first'],
  },
  hearts: {
    vi: ['52 lá, 4 người, không chất chủ', 'Chuyền 3 lá, rồi đánh theo chất', 'Ít điểm phạt nhất khi có người đạt 100'],
    en: ['52 cards, 4 players, no trumps', 'Pass 3 cards, then follow suit', 'Fewest penalty points when someone hits 100'],
  },
  hex: {
    vi: ['Bàn thoi ô lục giác 11×11', 'Đặt 1 quân vào ô trống', 'Nối hai cạnh đối diện của mình'],
    en: ['11×11 rhombus of hexagons', 'Place a stone on an empty cell', 'Connect your two opposite sides'],
  },
  'international-draughts': {
    vi: ['Ô tối bàn 10×10, 20 quân mỗi bên', 'Đi chéo; bắt buộc ăn nhiều quân nhất', 'Đối thủ hết quân hoặc hết nước đi'],
    en: ['Dark squares of 10×10, 20 pieces each', 'Move diagonally; must take the most', 'Opponent has no pieces or no move'],
  },
  janggi: {
    vi: ['9×10 giao điểm, hai cung, không sông', 'Đi 1 quân hoặc bỏ lượt; Xanh đi trước', 'Chiếu hết'],
    en: ['9×10 points, two palaces, no river', 'Move a piece or pass; Blue starts', 'Checkmate'],
  },
  jungle: {
    vi: ['Bàn 7×9 có sông, bẫy, hang; 8 cấp thú', 'Đi 1 ô ngang hoặc dọc', 'Vào hang đối thủ hoặc ăn hết quân'],
    en: ['7×9 board with rivers, traps, dens; 8 ranks', 'Move one square orthogonally', 'Enter the enemy den or capture everything'],
  },
  kalah: {
    vi: ['2 hàng 6 hố, 2 kho, 4 hạt mỗi hố', 'Rải ngược chiều kim đồng hồ; có thể đi thêm', 'Kho nhiều hạt hơn'],
    en: ['2 rows of 6 pits, 2 stores, 4 seeds each', 'Sow counter-clockwise; extra turns possible', 'More seeds in your store'],
  },
  'koi-koi': {
    vi: ['Bài hoa 12 tháng × 4 lá, 2 người', 'Đánh và lật lá, bắt lá cùng tháng', 'Nhiều điểm hơn sau thường 12 ván'],
    en: ['12 months × 4 flower cards, 2 players', 'Play and flip, capturing the same month', 'Most points after, usually, 12 rounds'],
  },
  'liars-dice': {
    vi: ['5 xúc xắc và 1 cốc mỗi người', 'Tố cao hơn hoặc bắt nói dối', 'Còn xúc xắc sau cùng'],
    en: ['5 dice and a cup each', 'Raise the bid or call the bluff', 'Be the last with dice'],
  },
  'ludo-classic': {
    vi: ['Đường vòng 52 ô, 4 quân, 1 xúc xắc', 'Gieo rồi đi; ra 6 mới xuất quân', 'Đưa đủ 4 quân vào đích trước'],
    en: ['52-square loop, 4 tokens, 1 die', 'Roll and move; a 6 brings a token out', 'Get all 4 tokens home first'],
  },
  ludo: {
    vi: ['Vòng 52 ô, 4 ngựa, 1 xúc xắc, 2–4 người', 'Tung rồi đi 1 ngựa; ra 6 được tung thêm', 'Đưa đủ ngựa về đích trước'],
    en: ['52-square loop, 4 pieces, 1 die, 2–4 players', 'Roll and move one piece; a 6 rolls again', 'Bring all your pieces home first'],
  },
  luzhanqi: {
    vi: ['Hai vùng 5×6, 25 quân giấu cấp bậc', 'Đi 1 quân trên đường bộ hoặc đường sắt', 'Chiếm quân kỳ đối phương'],
    en: ['Two 5×6 zones, 25 hidden-rank pieces', 'Move one piece by road or rail', 'Capture the enemy flag'],
  },
  mahjong: {
    vi: ['Quân số, gió, tam nguyên; 4 người', 'Bốc 1 quân, đánh 1 quân; được ăn quân vừa đánh', 'Ù: 4 bộ và 1 đôi'],
    en: ['Suit, wind and dragon tiles; 4 players', 'Draw and discard; you may claim discards', 'Win with 4 sets and a pair'],
  },
  makruk: {
    vi: ['Bàn 8×8, tốt ở hàng thứ ba', 'Đi 1 quân; Trắng đi trước', 'Chiếu hết'],
    en: ['8×8 board, pawns on the third rank', 'Move one piece; White starts', 'Checkmate'],
  },
  'mau-binh': {
    vi: ['13 lá mỗi người, 2 đến 4 người', 'Xếp thành 3 chi 5, 5, 3 lá rồi ngửa', 'Ăn từng chi trước mỗi đối thủ'],
    en: ['13 cards each, 2 to 4 players', 'Arrange rows of 5, 5 and 3, then reveal', 'Win each row against each opponent'],
  },
  'mua-vu': {
    vi: ['Làng có ruộng, rừng, ao; 2–4 người', 'Tung xúc xắc mùa vụ, làm tối đa 3 việc', 'Đạt 10 điểm trước'],
    en: ['A village of field, forest, pond; 2–4 players', 'Roll the season die, take up to 3 actions', 'Reach 10 points first'],
  },
  nim: {
    vi: ['Vài đống sỏi, ví dụ 3, 5, 7', 'Lấy ít nhất 1 viên từ một đống', 'Lấy viên cuối (bản ngược: thua)'],
    en: ['A few heaps, e.g. 3, 5, 7', 'Take at least 1 from one heap', 'Take the last one (misère: you lose)'],
  },
  'noi-diem-tao-o': {
    vi: ['Lưới điểm, mặc định 3×3 ô', 'Nối 1 cạnh; khép ô thì đi tiếp', 'Giành nhiều ô hơn'],
    en: ['A dot grid, 3×3 boxes by default', 'Draw one edge; closing a box grants another turn', 'Own more boxes'],
  },
  'o-an-quan': {
    vi: ['10 ô dân, 2 ô quan, 5 dân mỗi ô', 'Bốc 1 ô rải theo hướng chọn; ăn sau ô trống', 'Nhiều điểm hơn (1 quan = 10 dân)'],
    en: ['10 citizen pits, 2 mandarin pits, 5 each', 'Sow one pit either way; capture past a gap', 'More points (1 mandarin = 10 citizens)'],
  },
  oware: {
    vi: ['2 hàng 6 hố, 48 hạt', 'Rải ngược chiều kim đồng hồ; ăn hố 2–3 hạt', 'Được 25 hạt trở lên'],
    en: ['2 rows of 6 pits, 48 seeds', 'Sow counter-clockwise; capture pits of 2–3', 'Collect 25 or more seeds'],
  },
  pachisi: {
    vi: ['Bàn chữ thập, vỏ ốc; 2 phe, 4 người', 'Gieo vỏ ốc rồi đi quân', 'Phe đưa đủ 8 quân về trước'],
    en: ['Cross board, cowrie shells; 2 teams of 2', 'Throw the shells and move', 'Team that brings all 8 home first'],
  },
  phom: {
    vi: ['52 lá, 2 đến 4 người', 'Ăn hoặc bốc 1 lá, rồi đánh 1 lá', 'Ít điểm rác nhất, hoặc ù'],
    en: ['52 cards, 2 to 4 players', 'Take the discard or draw, then discard', 'Fewest deadwood points, or a full meld'],
  },
  president: {
    vi: ['52 lá chia hết, 3 đến 8 người', 'Đánh cùng số lá, lớn hơn, hoặc bỏ', 'Hết bài đầu tiên làm Tổng thống'],
    en: ['52 cards dealt out, 3 to 8 players', 'Play the same count, higher, or pass', 'First out becomes President'],
  },
  renju: {
    vi: ['Bàn 15×15, đặt trên giao điểm', 'Đặt 1 quân; Đen có nước cấm', 'Đen đúng 5; Trắng từ 5 trở lên'],
    en: ['15×15 board, stones on points', 'Place a stone; Black has forbidden moves', 'Black exactly 5; White 5 or more'],
  },
  'riichi-mahjong': {
    vi: ['136 quân, tường chết, 4 người', 'Bốc 1 đánh 1; chi, pon, kan', 'Ù bài có yaku'],
    en: ['136 tiles, a dead wall, 4 players', 'Draw and discard; chi, pon, kan', 'Complete a hand that has a yaku'],
  },
  'royal-game-of-ur': {
    vi: ['Bàn 20 ô, 7 quân, 4 xúc xắc tứ diện', 'Gieo rồi đi 1 quân (bắt buộc nếu được)', 'Đưa đủ 7 quân ra khỏi bàn trước'],
    en: ['20-square board, 7 pieces, 4 tetrahedral dice', 'Roll and move one piece (forced if possible)', 'Bear off all 7 first'],
  },
  rummy: {
    vi: ['Bộ bài, 6 đến 10 lá mỗi người', 'Bốc, hạ bộ nếu muốn, bỏ 1 lá', 'Hết bài trước thắng ván'],
    en: ['Cards, 6 to 10 each', 'Draw, meld if you wish, discard one', 'First to run out wins the round'],
  },
  scopa: {
    vi: ['40 lá, 3 lá trên tay, 4 lá ngửa', 'Đánh 1 lá, bắt lá bằng hoặc nhóm cùng tổng', 'Đạt 11 điểm trước và dẫn đầu'],
    en: ['40 cards, 3 in hand, 4 face up', 'Play a card; capture its value or a sum', 'Reach 11 first while leading'],
  },
  shatranj: {
    vi: ['Bàn 8×8, xếp như cờ vua', 'Đi 1 quân; tướng phụ, tượng rất yếu', 'Chiếu hết, hết nước hoặc trơ vua'],
    en: ['8×8 board, set up as in chess', 'Move a piece; weak counsellor and elephant', 'Mate, stalemate or bare the king'],
  },
  shogi: {
    vi: ['Bàn 9×9, 20 quân mỗi bên', 'Đi quân hoặc thả quân đã bắt', 'Chiếu hết'],
    en: ['9×9 board, 20 pieces each', 'Move a piece or drop a captured one', 'Checkmate'],
  },
  skat: {
    vi: ['32 lá, 3 người, 2 lá skat', 'Đấu giá, rồi 1 người đấu 2 người', 'Người chơi đơn đạt ít nhất 61 điểm'],
    en: ['32 cards, 3 players, a 2-card skat', 'Bid, then one plays against two', 'The declarer needs at least 61 points'],
  },
  'snakes-and-ladders': {
    vi: ['Bàn 100 ô, 1 xúc xắc', 'Gieo và tiến; leo thang, trượt theo rắn', 'Tới ô 100 trước'],
    en: ['100 squares, 1 die', 'Roll and advance; climb ladders, slide snakes', 'Reach square 100 first'],
  },
  spades: {
    vi: ['52 lá, 2 đôi, bích là chủ', 'Đoán số lượt, rồi đánh theo chất', 'Đạt 500 điểm trước'],
    en: ['52 cards, 2 pairs, spades are trumps', 'Bid your tricks, then follow suit', 'Reach 500 points first'],
  },
  tafl: {
    vi: ['11×11: vua + 12 quân thủ, 24 quân công', 'Đi như xe; ăn bằng cách kẹp', 'Vua ra góc, hoặc vua bị vây'],
    en: ['11×11: king + 12 defenders, 24 attackers', 'Move like a rook; capture by sandwiching', 'King reaches a corner, or is surrounded'],
  },
  'tam-cuc': {
    vi: ['32 lá đỏ và đen, 2 đến 4 người', 'Cái gọi 1, 2 hoặc 3 cây; đặt úp rồi lật', 'Ăn nhiều hơn phần chia đều'],
    en: ['32 red and black cards, 2 to 4 players', 'The leader calls 1, 2 or 3; reveal together', 'Capture more than an even share'],
  },
  'texas-holdem': {
    vi: ['52 lá, 2 lá riêng + 5 lá chung', 'Bỏ, xem, theo, cược hoặc tố qua 4 vòng', 'Bài 5 lá mạnh nhất, hoặc mọi người bỏ'],
    en: ['52 cards, 2 private + 5 shared', 'Fold, check, call, bet or raise over 4 rounds', 'Best 5-card hand, or everyone else folds'],
  },
  'tha-4-quan': {
    vi: ['Bàn dựng đứng 6 hàng × 7 cột', 'Thả 1 quân vào cột, quân rơi xuống đáy', 'Nối 4 quân liền nhau'],
    en: ['Upright board, 6 rows × 7 columns', 'Drop a disc into a column', 'Connect four in a row'],
  },
  'tien-len': {
    vi: ['52 lá, 13 lá mỗi người; heo lớn nhất', 'Đánh cùng kiểu lớn hơn, hoặc bỏ; có chặt', 'Hết bài đầu tiên'],
    en: ['52 cards, 13 each; 2 ranks highest', 'Beat the same pattern, or pass; bombs chop', 'Be first out'],
  },
  whist: {
    vi: ['52 lá, 2 đôi, 13 lá mỗi người', 'Theo chất; lá chủ lật từ lá cuối', 'Đạt 5 điểm trước'],
    en: ['52 cards, 2 pairs, 13 each', 'Follow suit; last card sets trumps', 'Reach 5 points first'],
  },
  yunnori: {
    vi: ['Bàn 29 điểm, 4 que yut, đội 4 quân', 'Tung que rồi đi; yut và mo được tung thêm', 'Đưa đủ 4 quân về trước'],
    en: ['29-point board, 4 yut sticks, 4 pieces per team', 'Throw and move; yut and mo throw again', 'Bring all 4 pieces home first'],
  },
};
