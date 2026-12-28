/**
 * Dữ liệu song ngữ của hai bảng viết tay trên `/developers`: hành động từng game và mã lỗi.
 * `apiGuide.test.ts` đối chiếu chúng với spec trong `games/`, danh mục và mã nguồn của API v1.
 */
import type { GameId } from '../engine/specs';
import type { Locale } from '../i18n';
import { play } from '../i18n/play';

type Text = Record<Locale, string>;

export interface GameActions {
  id: string;
  name: Text;
  /** Mỗi mục là `action` hoặc `action {arg, arg}`. */
  actions: string[];
  /** Cách đánh số ô và đối số. Đoạn trong dấu ` là mã. */
  numbering: Text;
  /** Tên tệp ADR có hình và chi tiết. */
  adr?: string;
}

const title = (id: GameId, note = ''): Text => ({ vi: play.vi.gameTitle[id] + note, en: play.en.gameTitle[id] + note });
const GRID: Text = { vi: 'Lưới.', en: 'Grid.' };
const DIAGONAL: Text = {
  vi: '`dir`: 0 = xuống phải, 1 = xuống trái, 2 = lên trái, 3 = lên phải.',
  en: '`dir`: 0 = down-right, 1 = down-left, 2 = up-left, 3 = up-right.',
};
const join = (a: Text, b: Text): Text => ({ vi: `${a.vi} ${b.vi}`, en: `${a.en} ${b.en}` });

export const GAME_ACTIONS: readonly GameActions[] = [
  { id: 'mnk', name: title('mnk', ', tic-tac-toe'), actions: ['place {cell}'], numbering: GRID },
  {
    id: 'mnk-gravity',
    name: title('mnk-gravity', ' (preset `connect-4`)'),
    actions: ['place {cell}'],
    numbering: {
      vi: 'Lưới, hàng 0 trên cùng; `cell` là ô quân dừng lại.',
      en: 'Grid, row 0 at the top; `cell` is where the piece comes to rest.',
    },
  },
  {
    id: 'kalah',
    name: title('kalah'),
    actions: ['sow {pit}'],
    numbering: { vi: '`pit` từ 0 bên mình theo chiều rải.', en: '`pit` counts from 0 on your side, in sowing direction.' },
    adr: '0008-arrays-and-bounded-loops.md',
  },
  {
    id: 'o-an-quan',
    name: title('o-an-quan'),
    actions: ['sow {cell, dir}'],
    numbering: {
      vi: '`cell` 0–4 là ô dân bên mình theo chiều tăng chỉ số ô; `dir` 1 (chiều tăng) hoặc -1 (chiều giảm).',
      en: '`cell` 0–4 is one of your small pits in increasing index order; `dir` 1 (increasing) or -1 (decreasing).',
    },
    adr: '0008-arrays-and-bounded-loops.md',
  },
  {
    id: 'dots-and-boxes',
    name: title('dots-and-boxes'),
    actions: ['draw {edge}'],
    numbering: {
      vi: 'Cạnh ngang (hàng r, cột c): `edge = r × cols + c`; cạnh dọc: `edge = (rows + 1) × cols + r × (cols + 1) + c`.',
      en: 'Horizontal edge (row r, column c): `edge = r × cols + c`; vertical edge: `edge = (rows + 1) × cols + r × (cols + 1) + c`.',
    },
    adr: '0008-arrays-and-bounded-loops.md',
  },
  {
    id: 'nine-mens-morris',
    name: title('nine-mens-morris'),
    actions: ['place {cell}', 'move {from, to}', 'remove {cell}'],
    numbering: {
      vi: '24 điểm, đánh số từ trái sang phải, từ trên xuống dưới.',
      en: '24 points, numbered left to right, top to bottom.',
    },
    adr: '0009-board-primitives.md',
  },
  { id: 'reversi', name: title('reversi'), actions: ['place {cell}', 'pass'], numbering: GRID },
  {
    id: 'draughts',
    name: title('draughts'),
    actions: ['step {from, dir}', 'jump {from, dir}'],
    numbering: join(GRID, DIAGONAL),
    adr: '0009-board-primitives.md',
  },
  {
    id: 'co-ganh',
    name: title('co-ganh'),
    actions: ['move {from, dir}'],
    numbering: {
      vi: 'Lưới 5×5 điểm. `dir`: 0 = phải, 1 = xuống, 2 = xuống phải, 3 = xuống trái, 4 = trái, 5 = lên, 6 = lên trái, 7 = lên phải.',
      en: '5×5 grid of points. `dir`: 0 = right, 1 = down, 2 = down-right, 3 = down-left, 4 = left, 5 = up, 6 = up-left, 7 = up-right.',
    },
    adr: '0012-data-only-games.md',
  },
  {
    id: 'oware',
    name: title('oware'),
    actions: ['sow {pit}'],
    numbering: { vi: '`pit` 0–5 bên mình theo chiều rải.', en: '`pit` 0–5 on your side, in sowing direction.' },
    adr: '0012-data-only-games.md',
  },
  {
    id: 'breakthrough',
    name: title('breakthrough'),
    actions: ['move {from, dir}'],
    numbering: {
      vi: 'Lưới. Ghế 0 (phía trên): `dir` 0 = xuống trái, 1 = xuống thẳng, 2 = xuống phải. Ghế 1: 3 = lên phải, 4 = lên thẳng, 5 = lên trái.',
      en: 'Grid. Seat 0 (top): `dir` 0 = down-left, 1 = straight down, 2 = down-right. Seat 1: 3 = up-right, 4 = straight up, 5 = up-left.',
    },
    adr: '0012-data-only-games.md',
  },
  {
    id: 'fox-and-hounds',
    name: title('fox-and-hounds'),
    actions: ['move {from, dir}'],
    numbering: join(join(GRID, DIAGONAL), { vi: 'Chó chỉ dùng 0 và 1.', en: 'Hounds use only 0 and 1.' }),
    adr: '0012-data-only-games.md',
  },
  {
    id: 'alquerque',
    name: title('alquerque'),
    actions: ['step {from, dir}', 'jump {from, dir}'],
    numbering: {
      vi: 'Lưới 5×5 điểm. `dir`: 0 = phải, 1 = xuống, 2 = xuống phải, 3 = xuống trái, 4 = trái, 5 = lên, 6 = lên trái, 7 = lên phải.',
      en: '5×5 grid of points. `dir`: 0 = right, 1 = down, 2 = down-right, 3 = down-left, 4 = left, 5 = up, 6 = up-left, 7 = up-right.',
    },
    adr: '0016-hunt-and-capture-games.md',
  },
  {
    id: 'fanorona',
    name: title('fanorona'),
    actions: ['step {from, dir}', 'approach {from, dir}', 'withdraw {from, dir}', 'stop'],
    numbering: {
      vi: 'Lưới 5 hàng × 9 cột điểm; ghế 0 (Trắng) ở phía dưới. `dir` như Alquerque.',
      en: 'Points in 5 rows × 9 columns; seat 0 (White) is at the bottom. `dir` as in Alquerque.',
    },
    adr: '0016-hunt-and-capture-games.md',
  },
  {
    id: 'fox-and-geese',
    name: title('fox-and-geese'),
    actions: ['step {from, dir}', 'jump {from, dir}', 'stop'],
    numbering: {
      vi: 'Khung 7×7, chỉ dùng 33 điểm của hình chữ thập. `dir`: 0 = phải, 1 = xuống, 2 = trái, 3 = lên; ngỗng không dùng 3.',
      en: '7×7 frame, using only the 33 points of the cross. `dir`: 0 = right, 1 = down, 2 = left, 3 = up; geese never use 3.',
    },
    adr: '0016-hunt-and-capture-games.md',
  },
  {
    id: 'bagh-chal',
    name: title('bagh-chal'),
    actions: ['place {cell}', 'step {from, dir}', 'jump {from, dir}'],
    numbering: {
      vi: 'Lưới 5×5 điểm. `dir` như Alquerque.',
      en: '5×5 grid of points. `dir` as in Alquerque.',
    },
    adr: '0016-hunt-and-capture-games.md',
  },
  {
    id: 'tafl',
    name: title('tafl'),
    actions: ['move {from, to}'],
    numbering: {
      vi: 'Lưới 11×11; ngai ở ô 60, bốn góc là 0, 10, 110, 120.',
      en: '11×11 grid; the throne is square 60, the corners are 0, 10, 110, 120.',
    },
    adr: '0016-hunt-and-capture-games.md',
  },
  {
    id: 'nim',
    name: title('nim'),
    actions: ['take {heap, count}'],
    numbering: {
      vi: '`heap` là đống, đánh số từ 0; `count` là số viên lấy, từ 1 tới hết đống.',
      en: '`heap` is the heap, counted from 0; `count` is how many stones to take, from 1 up to the whole heap.',
    },
  },
  {
    id: 'congkak',
    name: title('congkak'),
    actions: ['sow {pit}'],
    numbering: { vi: '`pit` từ 0 bên mình theo chiều rải.', en: '`pit` counts from 0 on your side, in sowing direction.' },
    adr: '0008-arrays-and-bounded-loops.md',
  },
  {
    id: 'chess',
    name: title('chess'),
    actions: ['move {from, to}', 'promote {from, to, into}', 'en_passant {from, to}', 'castle {from, to}'],
    numbering: {
      vi: 'Lưới 8×8; ghế 0 (Trắng) ở phía dưới, hàng 0 trên cùng. `into`: 0 = hậu, 1 = xe, 2 = tượng, 3 = mã.',
      en: '8×8 grid; seat 0 (White) is at the bottom, row 0 at the top. `into`: 0 = queen, 1 = rook, 2 = bishop, 3 = knight.',
    },
  },
  {
    id: 'xiangqi',
    name: title('xiangqi'),
    actions: ['move {from, to}'],
    numbering: {
      vi: 'Lưới 10 hàng × 9 cột; ghế 0 (Đỏ) ở phía dưới, hàng 0 trên cùng.',
      en: 'Grid of 10 rows × 9 columns; seat 0 (Red) is at the bottom, row 0 at the top.',
    },
  },
  {
    id: 'shatranj',
    name: { vi: 'Shatranj', en: 'Shatranj' },
    actions: ['move {from, to}'],
    numbering: {
      vi: 'Lưới 8×8; ghế 0 (Trắng) ở phía dưới, hàng 0 trên cùng. Tốt tới hàng cuối tự thành tướng phụ (`firz`).',
      en: '8×8 grid; seat 0 (White) is at the bottom, row 0 at the top. A pawn reaching the last row becomes a counsellor (`firz`) by itself.',
    },
  },
  {
    id: 'makruk',
    name: { vi: 'Cờ Thái (Makruk)', en: 'Makruk (Thai chess)' },
    actions: ['move {from, to}'],
    numbering: {
      vi: 'Lưới 8×8; ghế 0 (Trắng) ở phía dưới, hàng 0 trên cùng. Tốt tới hàng thứ sáu tự thành `met`. Biến `count`, `count_limit`: số đang đếm và giới hạn khi `counting` khác 0.',
      en: '8×8 grid; seat 0 (White) is at the bottom, row 0 at the top. A pawn reaching its sixth rank becomes a `met` by itself. Variables `count`, `count_limit`: the running count and its limit while `counting` is not 0.',
    },
  },
];

export interface ApiError {
  status: number;
  codes: string[];
  action: Text;
}

export const API_ERRORS: readonly ApiError[] = [
  { status: 400, codes: ['invalid_json', 'invalid_request'], action: { vi: 'Sửa request.', en: 'Fix the request.' } },
  { status: 401, codes: ['invalid_api_key'], action: { vi: 'Kiểm header `Authorization`.', en: 'Check the `Authorization` header.' } },
  {
    status: 403,
    codes: ['account_locked'],
    action: { vi: 'Tài khoản sở hữu khoá đang bị khoá.', en: 'The account that owns the key is locked.' },
  },
  { status: 404, codes: ['not_found'], action: { vi: 'Kiểm đường dẫn và phương thức.', en: 'Check the path and method.' } },
  {
    status: 404,
    codes: ['session_not_found'],
    action: { vi: 'Tạo phiên mới bằng `transcript` đã lưu.', en: 'Create a new session from the saved `transcript`.' },
  },
  {
    status: 409,
    codes: ['ply_conflict', 'ply_ahead', 'stale_revision'],
    action: { vi: 'Đọc lại phiên rồi gửi tiếp.', en: 'Read the session again, then continue.' },
  },
  { status: 409, codes: ['game_over'], action: { vi: 'Dừng: ván đã kết thúc.', en: 'Stop: the game is over.' } },
  {
    status: 409,
    codes: ['too_many_sessions'],
    action: {
      vi: 'Xoá bớt phiên bằng `DELETE`; tìm `session_id` bằng `GET /api/v1/sessions`.',
      en: 'Delete some sessions with `DELETE`; find each `session_id` with `GET /api/v1/sessions`.',
    },
  },
  { status: 413, codes: ['too_large'], action: { vi: 'Gửi ít nước hơn; xem Hạn mức.', en: 'Send fewer moves; see Limits.' } },
  {
    status: 422,
    codes: ['illegal_move', 'bad_move_code', 'wrong_seat'],
    action: {
      vi: 'Đối chiếu `legal_moves`; có thể bạn đã sót nước.',
      en: 'Compare with `legal_moves`; you may have missed a move.',
    },
  },
  {
    status: 422,
    codes: ['unknown_game', 'bad_variant', 'bad_players', 'bad_transcript'],
    action: { vi: 'Đối chiếu danh mục game và chuỗi đã lưu.', en: 'Check the game catalogue and your saved string.' },
  },
  {
    status: 422,
    codes: ['spec_hash_mismatch'],
    action: { vi: 'Luật của ván không còn; tạo ván mới.', en: 'The game’s rules version is gone; start a new game.' },
  },
  {
    status: 422,
    codes: ['game_not_supported'],
    action: { vi: 'Game có yếu tố ngẫu nhiên, chưa mở.', en: 'The game involves chance and is not open yet.' },
  },
  { status: 422, codes: ['tier_unavailable'], action: { vi: 'Dùng `random`, hoặc `realtime` ở game đã mở.', en: 'Use `random`, or `realtime` where it is open.' } },
  { status: 422, codes: ['bot_unavailable'], action: { vi: 'Chọn bản có `available` ở danh sách bot của game.', en: 'Pick a version marked `available` in the game’s bot list.' } },
  { status: 429, codes: ['rate_limited', 'out_of_credits'], action: { vi: 'Chờ theo `Retry-After`.', en: 'Wait as `Retry-After` says.' } },
  { status: 500, codes: ['internal_error'], action: { vi: 'Gửi lại cùng request.', en: 'Resend the same request.' } },
];
