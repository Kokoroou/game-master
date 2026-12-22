import { defineDict } from './index';

/** Chuỗi của landing. */
export const home = defineDict({
  vi: {
    title: 'Game Master: bot cho nhiều dòng board game',
    heroLines: ['Bot cho nhiều', 'dòng board game.'],
    lead: 'Đấu với bot ngay trên trình duyệt. Luật chơi là dữ liệu: đổi cỡ bàn hay luật nhà, bot đánh theo luật mới.',
    playNow: 'Chơi ngay',
    account: 'Cần tài khoản Google để chơi.',
    games: 'Chọn một dòng game',
    rules: 'Luật',
    rulesOf: 'Luật {title}',
    playOf: 'Chơi {title}',
    devTitle: 'Đưa luật chơi vào ứng dụng của bạn',
    devText: 'API giữ ván, trả danh sách nước hợp lệ và kiểm mọi nước đi, nên bạn không phải viết luật. Gợi ý nước bằng bot đang được xây; hiện có gợi ý ngẫu nhiên.',
    devLink: 'Đọc hướng dẫn API',
    about: 'Cách hoạt động',
    facts: [
      { t: 'Luật là dữ liệu', d: 'Mỗi game và biến thể là một file mô tả. Thêm game không cần viết lại engine.' },
      { t: 'Bot chạy trên máy bạn', d: 'Engine Rust biên dịch sang WASM, tìm kiếm Monte Carlo (MCTS), ba mức Dễ, Trung bình, Khó.' },
      { t: 'Đo được', d: 'Bot tự đấu hàng loạt ván để đo lợi thế đi trước, kèm khoảng tin cậy.' },
      { t: 'Dùng được với AI', d: 'Cùng engine mở qua MCP và dòng lệnh để trợ lý AI tra luật và chơi.' },
    ],
  },
  en: {
    title: 'Game Master: bots for many board game families',
    heroLines: ['Bots for many', 'board game families.'],
    lead: 'Play against bots right in your browser. Rules are data: change the board size or the house rules and the bot plays by them.',
    playNow: 'Play now',
    account: 'A Google account is needed to play.',
    games: 'Pick a family',
    rules: 'Rules',
    rulesOf: 'Rules of {title}',
    playOf: 'Play {title}',
    devTitle: 'Put the rules inside your app',
    devText: 'The API keeps the game, lists legal moves and checks every move, so you do not write rules. Bot suggestions are being built; random suggestions work today.',
    devLink: 'Read the API guide',
    about: 'How it works',
    facts: [
      { t: 'Rules are data', d: 'Every game and variant is a description file. Adding a game does not mean rewriting the engine.' },
      { t: 'Bots run on your device', d: 'A Rust engine compiled to WASM, Monte Carlo tree search (MCTS), three levels: Easy, Medium and Hard.' },
      { t: 'Measured', d: 'Bots play many games to measure first-move advantage, with confidence intervals.' },
      { t: 'Works with AI', d: 'The same engine is exposed through MCP and a command line so AI assistants can look up rules and play.' },
    ],
  },
});
