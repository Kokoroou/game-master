/** Dòng game trên trang chủ, trang Bot và Hướng dẫn: nhóm theo cách chơi, không theo lịch sử (phả hệ ở `/guide/tree`). */
import type { GameId } from '../engine/specs';
import type { Dict } from '../i18n';

export interface Family {
  id: string;
  name: Dict<string>;
  about: Dict<string>;
  games: GameId[];
}

export const FAMILIES: readonly Family[] = [
  {
    id: 'line',
    name: { vi: 'Nối hàng', en: 'In a row' },
    about: { vi: 'Đặt quân cho tới khi thẳng hàng.', en: 'Place pieces until they line up.' },
    games: ['mnk', 'mnk-gravity'],
  },
  {
    id: 'chess',
    name: { vi: 'Cờ chiếu vua', en: 'Chess' },
    about: { vi: 'Nhiều loại quân, dồn vua vào thế bí.', en: 'Many piece types; trap the king.' },
    games: ['chess', 'xiangqi', 'shatranj', 'makruk'],
  },
  {
    id: 'capture',
    name: { vi: 'Bắt quân và vây quân', en: 'Capture and block' },
    about: { vi: 'Ăn, lật hoặc chặn quân đối thủ.', en: 'Take, flip or trap the other side.' },
    games: ['draughts', 'reversi', 'nine-mens-morris', 'co-ganh', 'breakthrough', 'fox-and-hounds', 'alquerque', 'fanorona', 'fox-and-geese', 'bagh-chal', 'tafl'],
  },
  {
    id: 'sowing',
    name: { vi: 'Rải hạt', en: 'Sowing' },
    about: { vi: 'Họ mancala: bốc, rải và gom hạt.', en: 'The mancala family: lift, sow and collect.' },
    games: ['o-an-quan', 'kalah', 'oware', 'congkak'],
  },
  {
    id: 'dice',
    name: { vi: 'Xúc xắc', en: 'Dice' },
    about: { vi: 'May rủi và tính toán, 2 đến 4 người.', en: 'Luck and planning, 2 to 4 players.' },
    games: ['ludo', 'harvest', 'snakes-and-ladders', 'royal-game-of-ur', 'game-of-the-goose'],
  },
  {
    id: 'paper',
    name: { vi: 'Giấy và bút', en: 'Pencil and paper' },
    about: { vi: 'Kẻ từng nét trên lưới điểm.', en: 'Draw lines on a grid of dots.' },
    games: ['dots-and-boxes'],
  },
  {
    id: 'taking',
    name: { vi: 'Lấy vật', en: 'Taking' },
    about: { vi: 'Lấy dần tới món cuối cùng.', en: 'Take items away until none are left.' },
    games: ['nim'],
  },
];
