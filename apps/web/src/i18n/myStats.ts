import { defineDict } from '.';

export const myStatsDict = defineDict({
  vi: {
    heading: 'Thống kê',
    note: 'Mọi ván đã xong có bạn, kể cả ván đã hết hạn lưu. Ván do trình duyệt tự gửi chưa được xác thực; số ván đã xác thực: {verified}. Thắng, thua, hoà chỉ tính ván giữa bạn và bot.',
    games: 'Ván đã xong',
    wins: 'Thắng',
    losses: 'Thua',
    draws: 'Hoà',
    winRate: 'Tỉ lệ thắng',
    byGame: 'Theo game',
    game: 'Game',
    record: 'Thắng / Hoà / Thua',
    recent: 'Ván gần đây ({days} ngày)',
    empty: 'Chưa có ván nào.',
    failed: 'Không tải được thống kê.',
  },
  en: {
    heading: 'Statistics',
    note: 'All your finished games, including expired ones. Games sent by the browser are unverified; verified games: {verified}. Wins, losses and draws only count games between you and bots.',
    games: 'Finished games',
    wins: 'Wins',
    losses: 'Losses',
    draws: 'Draws',
    winRate: 'Win rate',
    byGame: 'By game',
    game: 'Game',
    record: 'Win / Draw / Loss',
    recent: 'Recent games ({days} days)',
    empty: 'No games yet.',
    failed: 'Could not load your statistics.',
  },
});
