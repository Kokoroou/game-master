// Sơ đồ minh hoạ của từng trang Hướng dẫn, vẽ từ dữ liệu. Mỗi sơ đồ chỉ thể hiện điều đã viết trong phần
// "Luật chơi" của trang (thế khai cuộc, cách đi, bộ bài hợp lệ…).
import type { BoardSpec } from '../components/GameArt/MiniBoard';
import type { Locale } from '../i18n';

export type Text = Record<Locale, string>;
const t = (vi: string, en: string): Text => ({ vi, en });

/** Cách đi của một quân: `steps` đi tới đúng ô đó, `rays` đi xa theo hướng, `takes` chỉ để ăn. `[dx, dy]`, lên là âm. */
export interface Move {
  name: Text;
  man?: string;
  char?: string;
  steps?: readonly (readonly [number, number])[];
  rays?: readonly (readonly [number, number])[];
  takes?: readonly (readonly [number, number])[];
}

export type Diagram =
  | { type: 'board'; title: Text; board: BoardSpec }
  | { type: 'moves'; title: Text; moves: readonly Move[] }
  /** Bộ bài ví dụ: `'As'` = A bích; chất `s h d c`. */
  | { type: 'cards'; title: Text; groups: readonly (readonly [label: Text, cards: string])[] }
  /** Bàn rải hạt đầu ván: hai hàng `n` hố, mỗi hố `seeds` hạt; `ends` là hai kho (trống) hoặc hai ô quan. */
  | { type: 'pits'; title: Text; n: number; seeds: number; ends: 'stores' | 'quan' }
  /** Cặp "cái gì → được gì". */
  | { type: 'pairs'; title: Text; items: readonly (readonly [key: Text, value: Text])[] };

const board = (vi: string, en: string, b: BoardSpec): Diagram => ({ type: 'board', title: t(vi, en), board: b });
const cards = (vi: string, en: string, groups: [string, string, string][]): Diagram => ({
  type: 'cards',
  title: t(vi, en),
  groups: groups.map(([v, e, c]) => [t(v, e), c] as const),
});
const pairs = (vi: string, en: string, items: [string, string, string, string][]): Diagram => ({
  type: 'pairs',
  title: t(vi, en),
  items: items.map(([kv, ke, vv, ve]) => [t(kv, ke), t(vv, ve)] as const),
});

const pits = (vi: string, en: string, n: number, seeds: number, ends: 'stores' | 'quan'): Diagram => ({ type: 'pits', title: t(vi, en), n, seeds, ends });

const ORTHO = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const;
const DIAG = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
const ALL = [...ORTHO, ...DIAG];
const KNIGHT = [[1, -2], [2, -1], [2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2]] as const;
const KING = t('Vua', 'King');
const ROOK = t('Xe', 'Rook');
const HORSE = t('Mã', 'Knight');

const back = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'];
const CHESS_SETUP: BoardSpec = {
  w: 8, h: 8, mode: 'cells', checker: true,
  men: [
    ...back.map((p, x) => [x, 0, p, 'black'] as const),
    ...back.map((p, x) => [x, 7, p, 'white'] as const),
    ...back.map((_, x) => [x, 1, 'pawn', 'black'] as const),
    ...back.map((_, x) => [x, 6, 'pawn', 'white'] as const),
  ],
};

const xq = (y: number, chars: string, side: 'r' | 'b') => [...chars].flatMap((c, x) => (c === '.' ? [] : [[x, y, c, side] as const]));

export const GUIDE_DIAGRAMS: Record<string, readonly Diagram[]> = {
  alquerque: [
    board('Thế khai cuộc: 12 quân mỗi bên, điểm giữa trống', 'Opening: 12 pieces each, centre empty', { w: 5, h: 5, mode: 'points', diag: 'alt', pieces: ['bbbbb', 'bbbbb', 'bb.ww', 'wwwww', 'wwwww'] }),
    board('Ăn: nhảy qua quân kề sang điểm trống ngay sau', 'Capture: jump an adjacent piece to the empty point beyond', { w: 3, h: 3, mode: 'points', diag: 'alt', pieces: ['...', '.b.', 'w..'], arrows: [[0, 2, 2, 0]], crosses: [[1, 1]] }),
  ],
  backgammon: [pairs('Xếp quân: số quân ở mỗi điểm (đếm theo phía mình)', 'Setup: checkers per point (counted from your side)', [['Điểm 24', 'Point 24', '2 quân', '2'], ['Điểm 13', 'Point 13', '5 quân', '5'], ['Điểm 8', 'Point 8', '3 quân', '3'], ['Điểm 6', 'Point 6', '5 quân', '5']])],
  'bagh-chal': [board('Đầu ván: 4 hổ ở bốn góc, dê (chưa đặt) đi trước', 'Start: 4 tigers in the corners; goats (off board) move first', { w: 5, h: 5, mode: 'points', diag: 'alt', pieces: ['r...r', '.....', '.....', '.....', 'r...r'] })],
  belote: [cards('Thứ tự từ cao xuống', 'Ranking, high to low', [['Chất chủ', 'Trump suit', 'Js 9s As 10s Ks Qs 8s 7s'], ['Chất thường', 'Other suits', 'Ah 10h Kh Qh Jh 9h 8h 7h']])],
  'big-two': [cards('Các bộ 5 lá, yếu đến mạnh', 'Five-card sets, weakest first', [['Sảnh', 'Straight', '3d 4s 5h 6c 7d'], ['Thùng', 'Flush', '3h 6h 8h Jh Kh'], ['Cù lũ', 'Full house', '9s 9h 9d 4c 4d'], ['Tứ quý + 1', 'Four of a kind + 1', 'Qs Qh Qd Qc 3d'], ['Thùng phá sảnh', 'Straight flush', '5c 6c 7c 8c 9c']])],
  blackjack: [cards('Đếm điểm', 'Counting', [['Blackjack: A + lá 10 điểm', 'Blackjack: ace + ten-value card', 'As Kh'], ['17 mềm (A tính 11)', 'Soft 17 (ace as 11)', 'Ad 6c'], ['Quắc: 22', 'Bust: 22', 'Ks 8h 4d']])],
  canasta: [cards('Bộ từ 3 lá cùng số; 7 lá là canasta', 'Melds of one rank; 7 cards make a canasta', [['Canasta thuần (500)', 'Natural canasta (500)', '8s 8h 8d 8c 8s 8h 8d'], ['Canasta pha, 2 là lá thay thế (300)', 'Mixed canasta, 2s are wild (300)', 'Qs Qh Qd Qc Qs 2h 2d']])],
  'cao-va-cho-san': [board('Đầu ván: cáo ở hàng dưới đi trước, chó chỉ đi xuống', 'Start: the fox (bottom) moves first; hounds only move down', { w: 8, h: 8, mode: 'cells', checker: true, pieces: ['.h.h.h.h', '........', '........', '........', '........', '........', '........', '....f...'], arrows: [[4, 7, 3, 6], [4, 7, 5, 6], [3, 0, 2, 1], [3, 0, 4, 1]] })],
  caro: [board('Thắng: 5 quân liên tiếp theo hàng, cột hoặc chéo (k = 5)', 'Win: five in a row, column or diagonal (k = 5)', { w: 7, h: 7, mode: 'cells', marks: [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]], pieces: ['.......', '.XO....', '..XO...', '..OX...', '....XO.', '.....X.', '.......'] })],
  chess960: [board('Ví dụ một hàng sau: hai tượng khác màu ô, vua giữa hai xe', 'One back rank: bishops on opposite colours, king between rooks', { w: 8, h: 2, mode: 'cells', checker: true, men: ['bishop', 'rook', 'knight', 'king', 'bishop', 'queen', 'rook', 'knight'].flatMap((p, x) => [[x, 1, p, 'white'] as const, [x, 0, 'pawn', 'white'] as const]) })],
  'chinese-checkers': [board('Nhảy: qua quân liền kề sang điểm trống, được nhảy tiếp', 'Jump over an adjacent piece into the gap; chain jumps allowed', { w: 5, h: 3, mode: 'points', pieces: ['.....', '.....', 'rw.w.'], arrows: [[0, 2, 2, 2], [2, 2, 4, 2]] })],
  'co-dam': [
    board('Thế khai cuộc: 12 quân mỗi bên trên ô tối, Đen đi trước', 'Opening: 12 pieces each on dark squares; Black starts', { w: 8, h: 8, mode: 'cells', checker: true, pieces: ['.b.b.b.b', 'b.b.b.b.', '.b.b.b.b', '........', '........', 'w.w.w.w.', '.w.w.w.w', 'w.w.w.w.'] }),
    board('Ăn: nhảy chéo qua quân đối thủ, còn ăn được thì ăn tiếp', 'Capture diagonally, and keep jumping while you can', { w: 5, h: 5, mode: 'cells', checker: true, pieces: ['.....', '...b.', '.....', '.b...', 'w....'], arrows: [[0, 4, 2, 2], [2, 2, 4, 0]], crosses: [[1, 3], [3, 1]] }),
  ],
  'co-ganh': [
    board('Thế khai cuộc: 8 quân mỗi bên, Đen (trên) đi trước', 'Opening: 8 pieces each; Black (top) starts', { w: 5, h: 5, mode: 'points', diag: 'alt', pieces: ['bbbbb', 'b...b', 'w...b', 'w...w', 'wwwww'] }),
    board('Gánh, trước: Trắng đi vào giữa hai quân Đen', 'Sandwich, before: White moves between two Black pieces', { w: 3, h: 2, mode: 'points', pieces: ['b.b', '.w.'], arrows: [[1, 1, 1, 0]] }),
    board('Gánh, sau: cả hai quân Đen đổi thành Trắng', 'After: both Black pieces turn White', { w: 3, h: 2, mode: 'points', pieces: ['www', '...'], marks: [[0, 0], [2, 0]] }),
  ],
  'co-lat': [
    board('Đầu ván: bốn quân ở giữa, Đen đi trước', 'Start: four discs in the centre; Black starts', { w: 8, h: 8, mode: 'cells', pieces: ['........', '........', '........', '...wb...', '...bw...', '........', '........', '........'], dots: [[3, 2], [2, 3], [5, 4], [4, 5]] }),
    board('Đặt vào chỗ chấm: hai quân trắng bị kẹp lật thành đen', 'Play on the dot: the two trapped white discs flip', { w: 4, h: 1, mode: 'cells', pieces: ['bww.'], dots: [[3, 0]], marks: [[1, 0], [2, 0]] }),
  ],
  'co-mill': [board('Cối: ba quân thẳng hàng trên một đường, được bắt 1 quân', 'Mill: three in a line captures one piece', { w: 7, h: 7, mode: 'points', lines: [[0, 0, 6, 0], [6, 0, 6, 6], [6, 6, 0, 6], [0, 6, 0, 0], [1, 1, 5, 1], [5, 1, 5, 5], [5, 5, 1, 5], [1, 5, 1, 1], [2, 2, 4, 2], [4, 2, 4, 4], [4, 4, 2, 4], [2, 4, 2, 2], [3, 0, 3, 2], [3, 4, 3, 6], [0, 3, 2, 3], [4, 3, 6, 3]], pieces: ['w..w..w', '.......', '..b....', '.......', '....b..', '.......', 'b......'], crosses: [[4, 4]], marks: [[0, 0], [3, 0], [6, 0]] })],
  'co-tuong': [board('Thế khai cuộc: Đỏ (dưới) đi trước', 'Opening: Red (bottom) moves first', { w: 9, h: 10, mode: 'points', river: 5, palaces: true, chars: [...xq(0, '車馬象士將士象馬車', 'b'), ...xq(2, '.砲.....砲.', 'b'), ...xq(3, '卒.卒.卒.卒.卒', 'b'), ...xq(6, '兵.兵.兵.兵.兵', 'r'), ...xq(7, '.炮.....炮.', 'r'), ...xq(9, '俥傌相仕帥仕相傌俥', 'r')] })],
  'co-up': [board('Đầu ván: hai tướng ngửa, 15 quân còn lại úp và xáo', 'Start: generals face up, the other 15 pieces face down and shuffled', { w: 9, h: 10, mode: 'points', river: 5, palaces: true, pieces: ['????.????', '.........', '.?.....?.', '?.?.?.?.?', '.........', '.........', '?.?.?.?.?', '.?.....?.', '.........', '????.????'], chars: [[4, 0, '將', 'b'], [4, 9, '帥', 'r']] })],
  'co-vua': [
    board('Thế khai cuộc, Trắng đi trước', 'Opening position; White moves first', CHESS_SETUP),
    { type: 'moves', title: t('Cách đi của từng quân', 'How each piece moves'), moves: [
      { name: KING, man: 'king', steps: ALL },
      { name: t('Hậu', 'Queen'), man: 'queen', rays: ALL },
      { name: ROOK, man: 'rook', rays: ORTHO },
      { name: t('Tượng', 'Bishop'), man: 'bishop', rays: DIAG },
      { name: HORSE, man: 'knight', steps: KNIGHT },
      { name: t('Tốt', 'Pawn'), man: 'pawn', steps: [[0, -1], [0, -2]], takes: [[-1, -1], [1, -1]] },
    ] },
  ],
  congkak: [pits('Đầu ván: 7 hạt mỗi hố, hai kho trống', 'Start: 7 seeds per hole, empty stores', 7, 7, 'stores'), pairs('Hạt cuối rơi vào đâu', 'Where the last seed lands', [['Kho của mình', 'Your store', 'Chọn hố đi tiếp', 'Play again'], ['Hố đang có hạt', 'A filled pit', 'Bốc lên rải tiếp', 'Lift and keep sowing'], ['Hố trống phía mình', 'Your empty pit', 'Ăn hố đối diện', 'Capture opposite'], ['Hố trống phía đối phương', 'Their empty pit', 'Hết lượt', 'Turn ends']])],
  'contract-bridge': [cards('Thứ tự chất chủ khi rao, thấp đến cao', 'Bidding suit order, low to high', [['♣ rồi ♦ ♥ ♠ rồi NT', '♣, ♦, ♥, ♠, then no-trump', 'Ac Ad Ah As']])],
  'crazy-eights': [cards('Được đánh gì lên lá 6♥', 'What can go on 6♥', [['Cùng chất ♥', 'Same suit', 'Kh'], ['Cùng số 6', 'Same rank', '6s'], ['Lá 8: lúc nào cũng được', 'An 8: any time', '8c']])],
  cribbage: [cards('Tổ hợp ghi điểm', 'Scoring combinations', [['Tổng 15: 2 điểm', 'Fifteen: 2 points', 'Kh 5s'], ['Đôi: 2 điểm', 'Pair: 2 points', '7d 7c'], ['Dây 3 lá: 3 điểm', 'Run of three: 3 points', '4s 5h 6d']])],
  dominoes: [pairs('Kết thúc một ván', 'How a hand ends', [['Có người hết quân', 'Someone goes out', 'Cộng chấm còn trên tay đối thủ', 'Scores the pips left in other hands'], ['Bí', 'Blocked', 'Ít chấm nhất thắng', 'Fewest pips wins']])],
  'dot-pha': [
    board('Thế khai cuộc: hai hàng quân mỗi bên, Đen đi trước', 'Opening: two rows each; Black starts', { w: 8, h: 8, mode: 'cells', checker: true, pieces: ['bbbbbbbb', 'bbbbbbbb', '........', '........', '........', '........', 'wwwwwwww', 'wwwwwwww'] }),
    board('Tiến thẳng hoặc chéo; chỉ ăn khi tiến chéo', 'Advance straight or diagonally; capture only diagonally', { w: 3, h: 2, mode: 'cells', checker: true, pieces: ['bb.', '.w.'], arrows: [[1, 1, 0, 0], [1, 1, 2, 0]] }),
  ],
  'dou-dizhu': [cards('Một số bộ', 'Some of the sets', [['Sảnh (từ 5 lá)', 'Straight (5+)', '3s 4h 5d 6c 7s'], ['Đôi liên tiếp', 'Consecutive pairs', '4s 4h 5d 5c 6s 6h'], ['Ba kèm 1', 'Triple + 1', '9s 9h 9d 3c'], ['Bom: đè mọi bộ thường', 'Bomb: beats ordinary sets', 'Ks Kh Kd Kc']])],
  durak: [cards('Đỡ bài (chủ là ♠)', 'Defending (spades are trumps)', [['Lá cùng chất lớn hơn đỡ được 9♥', 'A higher heart beats 9♥', '9h Kh'], ['Lá chủ cũng đỡ được 9♥', 'So does any trump', '9h 6s']])],
  fanorona: [board('Thế khai cuộc: 22 quân mỗi bên, điểm giữa trống', 'Opening: 22 pieces each, centre empty', { w: 9, h: 5, mode: 'points', diag: 'alt', pieces: ['bbbbbbbbb', 'bbbbbbbbb', 'bwbw.bwbw', 'wwwwwwwww', 'wwwwwwwww'] })],
  'fox-and-geese': [board('Đầu ván: cáo ở giữa, 13 ngỗng ở một phía', 'Start: fox in the middle, 13 geese on one side', { w: 7, h: 7, mode: 'points', pieces: ['  www  ', '  www  ', 'wwwwwww', '...f...', '.......', '  ...  ', '  ...  '] })],
  'game-of-the-goose': [pairs('Ô đặc biệt', 'Special squares', [['Ngỗng', 'Goose', 'Đi tiếp đúng số vừa gieo', 'Move the same total again'], ['Cầu (6)', 'Bridge (6)', 'Nhảy tới 12', 'Jump to 12'], ['Quán trọ (19)', 'Inn (19)', 'Nghỉ 1 lượt', 'Miss a turn'], ['Giếng (31), nhà tù (52)', 'Well (31), prison (52)', 'Chờ quân khác tới, tối đa 3 lượt', 'Wait to be relieved, 3 turns at most'], ['Mê cung (42)', 'Maze (42)', 'Lùi về 30', 'Back to 30'], ['Đầu lâu (58)', 'Death (58)', 'Về xuất phát', 'Back to start']])],
  'gin-rummy': [cards('Bộ và bài lẻ', 'Melds and deadwood', [['Bộ cùng số', 'Set', '7s 7h 7d'], ['Dây cùng chất', 'Run', 'As 2s 3s'], ['Bài lẻ: tính 10 + 2', 'Deadwood: 10 + 2', 'Qc 2d']])],
  'go-stop': [pairs('Đủ bộ thì được điểm', 'What scores', [['3 lá quang', '3 brights', '3 điểm (2 nếu có lá mưa)', '3 points (2 with rain)'], ['5 lá con vật', '5 animals', '1 điểm, mỗi lá thêm +1', '1 point, +1 each extra'], ['5 dải giấy', '5 ribbons', '1 điểm, mỗi lá thêm +1', '1 point, +1 each extra'], ['10 lá thường', '10 plain cards', '1 điểm, mỗi lá thêm +1', '1 point, +1 each extra']])],
  go: [board('Bắt quân: đặt nốt khí cuối cùng thì nhấc quân trắng', 'Capture: fill the last liberty and the white stone comes off', { w: 3, h: 3, mode: 'points', pieces: ['.b.', 'bw.', '.b.'], dots: [[2, 1]] })],
  halma: [board('Bước 1 ô theo 8 hướng, hoặc nhảy qua quân kề', 'Step in 8 directions, or jump an adjacent piece', { w: 5, h: 5, mode: 'cells', pieces: ['.....', '...u.', '.....', '.r...', 'r....'], arrows: [[0, 4, 2, 2], [2, 2, 4, 0]] })],
  hearts: [cards('Lá phạt', 'Penalty cards', [['Mỗi lá cơ: 1 điểm', 'Each heart: 1 point', 'Ah 7h 2h'], ['Đầm bích: 13 điểm', 'Queen of spades: 13', 'Qs']])],
  hex: [board('Nối hai cạnh của mình bằng chuỗi quân liền nhau', 'Join your two sides with an unbroken chain', { w: 5, h: 5, mode: 'cells', pieces: ['..r..', '..ru.', '.ru..', '.r.u.', '.r...'] })],
  'international-draughts': [board('Thế khai cuộc: 20 quân mỗi bên, Trắng đi trước', 'Opening: 20 pieces each; White starts', { w: 10, h: 10, mode: 'cells', checker: true, pieces: ['.b.b.b.b.b', 'b.b.b.b.b.', '.b.b.b.b.b', 'b.b.b.b.b.', '..........', '..........', '.w.w.w.w.w', 'w.w.w.w.w.', '.w.w.w.w.w', 'w.w.w.w.w.'] })],
  janggi: [board('Một cách xếp: mã và tượng được đổi chỗ, Xanh đi trước', 'One setup: horses and elephants may swap; Blue starts', { w: 9, h: 10, mode: 'points', palaces: true, chars: [...xq(0, '車馬象士.士象馬車', 'r'), ...xq(1, '....漢....', 'r'), ...xq(2, '.包.....包.', 'r'), ...xq(3, '兵.兵.兵.兵.兵', 'r'), ...xq(6, '卒.卒.卒.卒.卒', 'b'), ...xq(7, '.包.....包.', 'b'), ...xq(8, '....楚....', 'b'), ...xq(9, '車馬象士.士象馬車', 'b')] })],
  jungle: [
    board('Bàn: hai sông, hang ở giữa hàng cuối, 3 bẫy quanh hang', 'Board: two rivers, a den on each back row with 3 traps', { w: 7, h: 9, mode: 'cells', water: [1, 2, 4, 5].flatMap((x) => [3, 4, 5].map((y) => [x, y] as const)), marks: [[3, 0], [3, 8]], dots: [[2, 0], [4, 0], [3, 1], [2, 8], [4, 8], [3, 7]] }),
    pairs('Cấp bậc (chuột ăn được voi)', 'Ranks (the rat can take the elephant)', [['8, 7, 6', '8, 7, 6', 'Voi, sư tử, hổ', 'Elephant, lion, tiger'], ['5, 4, 3', '5, 4, 3', 'Báo, sói, chó', 'Leopard, wolf, dog'], ['2, 1', '2, 1', 'Mèo, chuột', 'Cat, rat']]),
  ],
  kalah: [pits('Đầu ván (luật chuẩn): 6 hố, 4 hạt mỗi hố', 'Standard start: 6 pits of 4 seeds', 6, 4, 'stores'), pairs('Hạt cuối rơi vào đâu', 'Where the last seed lands', [['Kho mình', 'Your store', 'Đi thêm lượt', 'Extra turn'], ['Hố trống phía mình, đối diện có hạt', 'Your empty pit, opposite filled', 'Ăn cả hai', 'Capture both'], ['Một bên hết hạt', 'One side empties', 'Ván kết thúc', 'Game ends']])],
  'koi-koi': [pairs('Một số bộ (yaku)', 'Some yaku', [['5 lá quang', 'All 5 brights', '10 điểm', '10 points'], ['Trăng + chén rượu', 'Moon + sake cup', '5 điểm', '5 points'], ['3 dải xanh', '3 blue ribbons', '5 điểm', '5 points'], ['10 lá thường', '10 plain cards', '1 điểm', '1 point']])],
  'liars-dice': [pairs('Sau khi có người bắt', 'After a challenge', [['Đủ số đã tố', 'Bid holds', 'Người bắt mất 1 xúc xắc', 'Challenger loses a die'], ['Thiếu', 'Bid fails', 'Người tố mất 1 xúc xắc', 'Bidder loses a die']])],
  luzhanqi: [pairs('Giao chiến', 'Combat', [['Cấp cao hơn', 'Higher rank', 'Thắng', 'Wins'], ['Cùng cấp', 'Equal ranks', 'Cả hai rời bàn', 'Both removed'], ['Bom', 'Bomb', 'Cả hai cùng mất', 'Both removed'], ['Mìn', 'Landmine', 'Diệt quân tấn công, trừ công binh', 'Destroys the attacker, except an Engineer']])],
  mahjong: [pairs('Ăn quân vừa đánh', 'Claiming a discard', [['Phỗng', 'Pung', '3 quân giống nhau, lấy của bất kỳ ai', '3 alike, from anyone'], ['Khàn/Cống', 'Kong', '4 quân giống nhau, bốc bù', '4 alike, draw a replacement'], ['Ăn chi', 'Chow', '3 số liên tiếp, chỉ từ người ngay trước', '3 in sequence, previous player only'], ['Ù', 'Win', '4 bộ và 1 đôi', '4 sets and a pair']])],
  makruk: [
    board('Thế khai cuộc: tốt ở hàng thứ ba, Trắng đi trước', 'Opening: pawns on the third rank; White starts', { w: 8, h: 8, mode: 'cells', checker: true, men: [...['rook', 'knight', 'bishop', 'king', 'queen', 'bishop', 'knight', 'rook'].map((p, x) => [x, 7, p, 'white'] as const), ...['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'].map((p, x) => [x, 0, p, 'black'] as const), ...back.map((_, x) => [x, 5, 'pawn', 'white'] as const), ...back.map((_, x) => [x, 2, 'pawn', 'black'] as const)] }),
    { type: 'moves', title: t('Cách đi của từng quân', 'How each piece moves'), moves: [
      { name: t('Vua (khun)', 'King (khun)'), man: 'king', steps: ALL },
      { name: t('Met', 'Met'), man: 'queen', steps: DIAG },
      { name: t('Khon', 'Khon'), man: 'bishop', steps: [...DIAG, [0, -1]] },
      { name: HORSE, man: 'knight', steps: KNIGHT },
      { name: ROOK, man: 'rook', rays: ORTHO },
      { name: t('Tốt', 'Pawn'), man: 'pawn', steps: [[0, -1]], takes: [[-1, -1], [1, -1]] },
    ] },
  ],
  'mau-binh': [cards('Một cách xếp hợp lệ: chi trên mạnh hơn chi dưới', 'A legal arrangement: each row at least as strong as the next', [['Chi đầu (5 lá): sảnh', 'First (5): straight', '5s 6h 7d 8c 9s'], ['Chi giữa (5 lá): hai đôi', 'Middle (5): two pair', 'Ks Kh 4d 4c 2s'], ['Chi cuối (3 lá): đôi', 'Last (3): pair', 'Qd Qc 3h']])],
  'mua-vu': [
    pairs('Xúc xắc mùa vụ (áp dụng cho mọi người)', 'Season die (applies to everyone)', [['1–2', '1–2', 'Lúa theo số ruộng, người tung +1', 'Rice per field, roller +1'], ['3–4', '3–4', 'Gỗ theo số rừng, người tung +1', 'Wood per forest, roller +1'], ['5', '5', 'Cá theo số ao, người tung +1', 'Fish per pond, roller +1'], ['6', '6', 'Bão: mất 1 lúa, 1 gỗ; người tung +1 cá', 'Storm: lose 1 rice, 1 wood; roller +1 fish']]),
    pairs('Xây gì tốn gì', 'Build costs', [['Ruộng', 'Field', '1 gỗ + 1 cá → 1 điểm', '1 wood + 1 fish → 1 point'], ['Rừng', 'Forest', '1 lúa + 1 cá → 1 điểm', '1 rice + 1 fish → 1 point'], ['Ao', 'Pond', '1 lúa + 1 gỗ → 1 điểm', '1 rice + 1 wood → 1 point'], ['Nhà', 'House', '2 lúa + 2 gỗ + 2 cá → 2 điểm', '2 rice + 2 wood + 2 fish → 2 points']]),
  ],
  nim: [pairs('Hai cách tính thắng', 'Two ways to win', [['Luật thường', 'Normal play', 'Lấy viên cuối thì thắng', 'Taking the last wins'], ['Luật ngược', 'Misère', 'Lấy viên cuối thì thua', 'Taking the last loses']])],
  'noi-diem-tao-o': [board('Nối cạnh còn thiếu thì giành ô và đi thêm', 'Close the last side to claim the box and move again', { w: 4, h: 4, mode: 'points', lines: [[0, 0, 1, 0], [1, 0, 1, 1], [1, 1, 0, 1], [0, 1, 0, 0], [1, 0, 2, 0], [2, 0, 2, 1], [1, 1, 1, 2]], pieces: ['....', '....', '....', '....'], arrows: [[1, 1, 2, 1]] })],
  'o-an-quan': [pits('Đầu ván: 5 dân mỗi ô dân, 1 quan ở mỗi ô quan', 'Start: 5 citizens per pit, 1 mandarin at each end', 5, 5, 'quan'), pairs('Sau khi rải xong, nhìn ô kế tiếp', 'After sowing, look at the next pit', [['Ô dân còn quân', 'A filled citizen pit', 'Bốc lên rải tiếp', 'Lift it and keep sowing'], ['Ô quan còn quân', 'A filled mandarin pit', 'Hết lượt', 'Turn ends'], ['Ô trống, ô sau có quân', 'Gap, then filled pit', 'Ăn ô sau', 'Capture that pit'], ['Quan non (dưới 5 dân)', 'Young mandarin (under 5)', 'Chưa được ăn', 'Cannot be taken yet']])],
  oware: [pits('Đầu ván: 4 hạt mỗi hố, 48 hạt; kho là chỗ để hạt đã ăn', 'Start: 4 seeds per pit, 48 in all; stores hold captures', 6, 4, 'stores'), pairs('Ăn và nuôi', 'Capture and feeding', [['Hạt cuối ở hố đối thủ có 2–3 hạt', 'Last seed makes 2–3 in their pit', 'Ăn, rồi xét hố liền trước', 'Capture, then check back'], ['Đối thủ hết hạt', 'Opponent has no seeds', 'Phải đưa hạt sang', 'You must feed them'], ['25 hạt', '25 seeds', 'Thắng ngay', 'Win']])],
  phom: [cards('Phỏm và rác', 'Melds and deadwood', [['Phỏm ngang', 'Set', '8s 8h 8d'], ['Phỏm dọc', 'Run', '4h 5h 6h'], ['Q, K, A không tính là dọc', 'Q, K, A is not a run', 'Qc Kc Ac']])],
  president: [cards('Đánh đè: cùng số lá, số cao hơn', 'Beat it: same count, higher rank', [['Đôi 7', 'Pair of 7s', '7s 7h'], ['đè được bởi đôi J', 'beaten by a pair of jacks', 'Jd Jc'], ['2 là cao nhất', '2 is highest', '2s 2h']])],
  renju: [board('Khai cuộc: Đen đặt tâm, Trắng trong 3×3, Đen trong 5×5', 'Opening: Black centre, White within 3×3, Black within 5×5', { w: 7, h: 7, mode: 'points', marks: [[2, 2], [3, 2], [4, 2], [2, 3], [4, 3], [2, 4], [3, 4], [4, 4]], pieces: ['.......', '.......', '...w...', '...b...', '.......', '.....b.', '.......'] })],
  'riichi-mahjong': [pairs('Một số yaku (bài kín)', 'Some yaku (closed hand)', [['Riichi', 'Riichi', '1 han', '1 han'], ['Tanyao', 'Tanyao', '1 han', '1 han'], ['Bảy đôi', 'Seven pairs', '2 han', '2 han'], ['Honitsu', 'Honitsu', '3 han', '3 han'], ['Chinitsu', 'Chinitsu', '6 han', '6 han']])],
  'royal-game-of-ur': [pairs('Đường đi 14 ô của mỗi quân', 'Each piece’s 14-square path', [['4 ô', '4 squares', 'Riêng, ở hàng mình', 'Private, your row'], ['8 ô', '8 squares', 'Chung, hàng giữa: bắt được nhau', 'Shared middle row: captures happen'], ['2 ô', '2 squares', 'Riêng, rồi ra khỏi bàn', 'Private, then off the board']])],
  rummy: [cards('Bộ hợp lệ', 'Legal melds', [['Bộ: cùng số', 'Set', 'Ks Kh Kd'], ['Dây: cùng chất liên tiếp', 'Run', '5c 6c 7c 8c'], ['A chỉ đứng thấp', 'Ace is low', 'Ah 2h 3h']])],
  scopa: [cards('Đánh 7 thì bắt được gì', 'Playing a 7 captures', [['Lá cùng giá trị', 'A card of equal value', '7h'], ['Hoặc nhóm có tổng 7', 'Or a group adding to 7', '4s 3d']])],
  shatranj: [{ type: 'moves', title: t('Quân khác cờ vua', 'Pieces that differ from chess'), moves: [
    { name: t('Tướng phụ (firz)', 'Counsellor (firz)'), man: 'queen', steps: DIAG },
    { name: t('Tượng (alfil): nhảy đúng 2', 'Elephant (alfil): leaps 2'), man: 'bishop', steps: [[-2, -2], [2, -2], [-2, 2], [2, 2]] },
    { name: t('Tốt: chỉ 1 ô', 'Pawn: one square only'), man: 'pawn', steps: [[0, -1]], takes: [[-1, -1], [1, -1]] },
  ] }],
  shogi: [
    board('Thế khai cuộc (nhìn từ phía Sente, ở dưới)', 'Opening position (Sente at the bottom)', { w: 9, h: 9, mode: 'cells', chars: [...xq(0, '香桂銀金玉金銀桂香', 'b'), ...xq(1, '.飛.....角.', 'b'), ...xq(2, '歩歩歩歩歩歩歩歩歩', 'b'), ...xq(6, '歩歩歩歩歩歩歩歩歩', 'r'), ...xq(7, '.角.....飛.', 'r'), ...xq(8, '香桂銀金玉金銀桂香', 'r')] }),
    { type: 'moves', title: t('Cách đi (chưa phong)', 'Moves (unpromoted)'), moves: [
      { name: KING, char: '玉', steps: ALL },
      { name: ROOK, char: '飛', rays: ORTHO },
      { name: t('Tượng', 'Bishop'), char: '角', rays: DIAG },
      { name: t('Vàng', 'Gold'), char: '金', steps: [...ORTHO, [-1, -1], [1, -1]] },
      { name: t('Bạc', 'Silver'), char: '銀', steps: [...DIAG, [0, -1]] },
      { name: HORSE, char: '桂', steps: [[-1, -2], [1, -2]] },
      { name: t('Hương xa', 'Lance'), char: '香', rays: [[0, -1]] },
      { name: t('Tốt', 'Pawn'), char: '歩', steps: [[0, -1]] },
    ] },
  ],
  skat: [cards('Chủ trong ván chất (ví dụ cơ)', 'Trumps in a suit game (hearts)', [['Bốn lá J trước', 'The four jacks first', 'Jc Js Jh Jd'], ['Rồi tới chất chủ', 'then the trump suit', 'Ah 10h Kh Qh 9h 8h 7h']])],
  'snakes-and-ladders': [pairs('Đi xong thì', 'After you move', [['Chân thang', 'Foot of a ladder', 'Leo lên đỉnh', 'Climb up'], ['Đầu rắn', 'Head of a snake', 'Tụt xuống đuôi', 'Slide down'], ['Gieo quá ô 100', 'Past square 100', 'Đứng yên (luật hay dùng)', 'Stay put (usual rule)']])],
  spades: [pairs('Điểm', 'Scoring', [['Đạt hợp đồng', 'Make the contract', '10 × hợp đồng, dư +1', '10 × bid, +1 per extra'], ['Không đạt', 'Fail', '−10 × hợp đồng', '−10 × bid'], ['Nil', 'Nil', '±100', '±100'], ['10 bag', '10 bags', '−100', '−100']])],
  tafl: [board('Thế khai cuộc: vua ở ngai, phe công đi trước', 'Opening: king on the throne; attackers move first', { w: 11, h: 11, mode: 'cells', marks: [[0, 0], [10, 0], [0, 10], [10, 10], [5, 5]], pieces: ['...bbbbb...', '.....b.....', '...........', 'b....w....b', 'b...www...b', 'bb.wwkww.bb', 'b...www...b', 'b....w....b', '...........', '.....b.....', '...bbbbb...'] })],
  'tam-cuc': [pairs('Sức mạnh, mạnh xuống yếu (mỗi màu)', 'Strength, high to low (per colour)', [['Tướng', 'General', '1 lá', '1 card'], ['Sĩ, tượng', 'Guard, elephant', '2 lá mỗi loại', '2 each'], ['Xe, pháo, mã', 'Chariot, cannon, horse', '2 lá mỗi loại', '2 each'], ['Tốt', 'Soldier', '5 lá', '5 cards']])],
  'texas-holdem': [cards('Thứ hạng bài, mạnh đến yếu', 'Hand ranking, strongest first', [['Thùng phá sảnh', 'Straight flush', '5h 6h 7h 8h 9h'], ['Tứ quý', 'Four of a kind', 'Qs Qh Qd Qc 3d'], ['Cù lũ', 'Full house', '9s 9h 9d 4c 4d'], ['Thùng', 'Flush', '2c 6c 8c Jc Kc'], ['Sảnh', 'Straight', '4s 5h 6d 7c 8s'], ['Ba lá', 'Three of a kind', '7s 7h 7d Kc 2d'], ['Hai đôi', 'Two pair', 'Js Jh 5d 5c Ad'], ['Một đôi', 'One pair', '10s 10h Kd 7c 3d'], ['Mậu thầu', 'High card', 'As Jh 8d 5c 2d']])],
  'tha-4-quan': [board('Quân rơi xuống ô trống thấp nhất; 4 liền nhau thì thắng', 'Discs fall to the lowest empty cell; four in a row wins', { w: 7, h: 6, mode: 'cells', pieces: ['.......', '.......', '.......', '...u...', '..uur..', '.rrrru.'], marks: [[1, 5], [2, 5], [3, 5], [4, 5]], arrows: [[6, 0, 6, 4]] })],
  'tien-len': [cards('Các kiểu bài', 'Set types', [['Đôi', 'Pair', '6s 6h'], ['Sảnh (từ 3 lá, không có 2)', 'Straight (3+, no 2s)', '7d 8c 9s'], ['3 đôi thông (chặt 1 heo)', 'Three consecutive pairs (chops a 2)', '4s 4h 5d 5c 6s 6d'], ['Tứ quý', 'Four of a kind', 'Js Jc Jd Jh']])],
  whist: [pairs('Tính điểm', 'Scoring', [['Lượt trên 6', 'Tricks over 6', '1 điểm mỗi lượt', '1 point each'], ['Đạt 5 điểm trước', 'First to 5 points', 'Thắng ván', 'Wins the game']])],
  yunnori: [pairs('Kết quả tung que', 'Stick throws', [['do', 'do', 'Đi 1', 'Move 1'], ['gae', 'gae', 'Đi 2', 'Move 2'], ['geol', 'geol', 'Đi 3', 'Move 3'], ['yut', 'yut', 'Đi 4, tung thêm', 'Move 4, throw again'], ['mo', 'mo', 'Đi 5, tung thêm', 'Move 5, throw again']])],
};
