import { defineDict } from './index';
import { play } from './play';

/** Chuỗi của landing. */
export const home = defineDict({
  vi: {
    title: 'Game Master: bot cho nhiều dòng board game',
    heroLines: ['Đổi luật,', 'bot vẫn chơi được.'],
    tagline: 'Một engine, nhiều board game.',
    heroGame: `${play.vi.gameTitle.mnk} 9×9`,
    heroResult: 'X thắng',
    heroBoard: 'Bàn cờ caro 9×9, X nối năm quân theo đường chéo',
    lead: 'Game Master đọc luật board game dưới dạng dữ liệu. Chơi với bot, thử luật của bạn, hoặc gọi engine qua API.',
    playNow: 'Chơi ngay',
    account: 'Cần tài khoản Google để chơi.',
    paths: {
      play: {
        title: 'Chơi',
        text: 'Đấu với bot ngay trên trình duyệt ở ba mức. Đổi cỡ bàn hay luật nhà, bot đánh theo luật mới.',
        link: 'Mở trang chơi',
      },
      studio: {
        title: 'Studio',
        text: 'Tải luật lên, AI viết nháp Rule Spec để bạn đọc lại, rồi cho bot đấu nhau đo cân bằng (xếp hàng chờ). Cần đăng nhập, credit mỗi ngày có hạn.',
        link: 'Mở Studio',
      },
      developers: {
        title: 'Developers',
        text: 'API giữ ván, trả nước hợp lệ và kiểm mọi nước đi, nên bạn không phải viết luật. Hiện dành cho game không có may rủi và mọi người chơi thấy cả bàn.',
        link: 'Đọc hướng dẫn API',
      },
    },
    games: 'Các game đang có',
    rulesOf: 'Luật {title}',
    playOf: 'Chơi {title}',
  },
  en: {
    title: 'Game Master: bots for many board game families',
    heroLines: ['Change the rules,', 'the bot still plays.'],
    tagline: 'One engine, many board games.',
    heroGame: `${play.en.gameTitle.mnk} 9×9`,
    heroResult: 'X wins',
    heroBoard: 'A 9×9 gomoku board where X has five in a diagonal row',
    lead: 'Game Master reads board game rules as data. Play against bots, try your own rules, or call the engine through an API.',
    playNow: 'Play now',
    account: 'A Google account is needed to play.',
    paths: {
      play: {
        title: 'Play',
        text: 'Play against bots in your browser at three levels. Change the board size or the house rules and the bot plays by them.',
        link: 'Open the play page',
      },
      studio: {
        title: 'Studio',
        text: 'Upload your rules, AI drafts a Rule Spec for you to check, then bot matches measure balance (queued). Sign-in required, with limited daily credits.',
        link: 'Open the Studio',
      },
      developers: {
        title: 'Developers',
        text: 'The API keeps the game, lists legal moves and checks every move, so you do not write rules. For now it covers games without chance where every player sees the whole board.',
        link: 'Read the API guide',
      },
    },
    games: 'Games available',
    rulesOf: 'Rules of {title}',
    playOf: 'Play {title}',
  },
});
