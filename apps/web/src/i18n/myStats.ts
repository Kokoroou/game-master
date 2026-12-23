import { defineDict } from '.';

export const myStatsDict = defineDict({
  vi: {
    heading: 'Thống kê',
    note: 'Tính từ ván web tự lưu trong {days} ngày gần đây. Thắng, thua, hoà chỉ tính ván đã xong giữa bạn và bot.',
    games: 'Số ván',
    wins: 'Thắng',
    losses: 'Thua',
    draws: 'Hoà',
    winRate: 'Tỉ lệ thắng',
    byGame: 'Theo game',
    game: 'Game',
    recent: 'Ván gần đây',
    empty: 'Chưa có ván nào trong {days} ngày gần đây.',
    failed: 'Không tải được thống kê.',
  },
  en: {
    heading: 'Statistics',
    note: 'Based on games the web saved in the last {days} days. Wins, losses and draws only count finished games between you and bots.',
    games: 'Games',
    wins: 'Wins',
    losses: 'Losses',
    draws: 'Draws',
    winRate: 'Win rate',
    byGame: 'By game',
    game: 'Game',
    recent: 'Recent games',
    empty: 'No games in the last {days} days.',
    failed: 'Could not load your statistics.',
  },
});
