/**
 * Thống kê của người đang đăng nhập (`GET /api/me/stats`): đọc từ sổ kết quả đấu nên giữ lâu dài. Ván gần đây lấy từ ván
 * web tự lưu, chỉ còn trong hạn lưu; ván nhập từ tệp không phải ván đã chơi nên bỏ qua.
 */
import { call, type ArchivedGame } from './archive';

export interface Tally {
  wins: number;
  losses: number;
  draws: number;
}

export interface MyStats {
  /** Ván đã xong. */
  games: number;
  /** Trong đó số ván máy chủ chứng kiến từng nước; còn lại do trình duyệt tự gửi, chưa xác thực. */
  verifiedGames: number;
  vsBot: Tally;
  /** Nhiều ván nhất trước. */
  byGame: ({ gameId: string; games: number } & Tally)[];
}

const RECENT = 5;

/** Mới nhất trước. */
export function recentGames(games: readonly ArchivedGame[]): ArchivedGame[] {
  return games
    .filter((g) => g.source === 'play')
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, RECENT);
}

export function getMyStats(): Promise<MyStats> {
  return call<MyStats>('/api/me/stats');
}
