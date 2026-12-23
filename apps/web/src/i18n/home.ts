import { defineDict } from './index';

/** Chuỗi của landing. */
export const home = defineDict({
  vi: {
    title: 'Game Master: bot cho nhiều dòng board game',
    heroLines: ['Một engine,', 'nhiều board game.'],
    lead: 'Đấu với bot, đưa luật của bạn vào Studio để thử, hoặc gọi engine qua API. Luật chơi là dữ liệu chứ không phải code viết riêng cho từng game.',
    playNow: 'Chơi ngay',
    account: 'Cần tài khoản Google để chơi.',
    paths: {
      play: {
        title: 'Chơi',
        text: 'Đấu với bot ngay trên trình duyệt, ba mức Dễ, Trung bình, Khó. Đổi cỡ bàn hay luật nhà, bot đánh theo luật mới.',
        link: 'Mở trang chơi',
      },
      studio: {
        title: 'Studio',
        text: 'Tải luật lên để AI viết nháp Rule Spec; bạn cần đọc lại vì AI có thể hiểu sai. Đánh giá cân bằng bằng bot đấu nhau được xếp hàng chờ, không có ngay. Cần đăng nhập, credit mỗi ngày có hạn.',
        link: 'Mở Studio',
      },
      developers: {
        title: 'Developers',
        text: 'API giữ ván, trả nước hợp lệ và kiểm mọi nước đi, nên bạn không phải viết luật. Hiện dành cho game không có may rủi và mọi người chơi thấy cả bàn.',
        link: 'Đọc hướng dẫn API',
      },
    },
    games: 'Chọn một dòng game',
    rules: 'Luật',
    rulesOf: 'Luật {title}',
    playOf: 'Chơi {title}',
  },
  en: {
    title: 'Game Master: bots for many board game families',
    heroLines: ['One engine,', 'many board games.'],
    lead: 'Play against bots, try your own rules in the Studio, or call the engine through an API. Rules are data, not code written for each game.',
    playNow: 'Play now',
    account: 'A Google account is needed to play.',
    paths: {
      play: {
        title: 'Play',
        text: 'Play against bots right in your browser, at Easy, Medium or Hard. Change the board size or the house rules and the bot plays by them.',
        link: 'Open the play page',
      },
      studio: {
        title: 'Studio',
        text: 'Upload your rules and AI drafts a Rule Spec; read it through, because the AI can misread them. Bot-match balance checks wait in a queue rather than running instantly. Sign-in required, with limited daily credits.',
        link: 'Open the Studio',
      },
      developers: {
        title: 'Developers',
        text: 'The API keeps the game, lists legal moves and checks every move, so you do not write rules. For now it covers games without chance where every player sees the whole board.',
        link: 'Read the API guide',
      },
    },
    games: 'Pick a family',
    rules: 'Rules',
    rulesOf: 'Rules of {title}',
    playOf: 'Play {title}',
  },
});
