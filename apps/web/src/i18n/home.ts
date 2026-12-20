import { defineDict } from './index';

/** Chuỗi của landing. `gameFallback` dùng cho bản en khi mục hướng dẫn chưa có bản dịch riêng. */
export const home = defineDict({
  vi: {
    title: 'Game Master: chơi board game với bot ngay trên trình duyệt',
    heroLines: ['Đặt quân.', 'Đổi luật.', 'Bot vẫn theo kịp.'],
    lead: 'Chơi cờ caro và cờ cá ngựa với bot ngay trên trình duyệt. Luật chơi là dữ liệu: đổi cỡ bàn hay số quân cần nối, bot vẫn đánh theo luật mới.',
    playNow: 'Chơi ngay',
    seeRules: 'Xem luật chơi',
    games: 'Game',
    rules: 'Luật',
    play: 'Chơi',
    soon: 'Sắp có',
    rulesOf: 'Luật {title}',
    playOf: 'Chơi {title}',
    about: 'Về dự án',
    facts: [
      { t: 'Luật là dữ liệu', d: 'Mỗi game và biến thể là một file mô tả. Thêm game không cần viết lại engine.' },
      { t: 'Bot thích ứng', d: 'Đổi cỡ bàn, số quân cần nối hay luật nhà, bot đánh theo luật mới.' },
      { t: 'Báo cáo cân bằng', d: 'Bot tự đánh hàng nghìn ván để đo lợi thế đi trước và mức may rủi, kèm khoảng tin cậy.' },
      { t: 'Dùng được với AI', d: 'Cùng engine mở qua MCP và dòng lệnh để trợ lý AI tra luật và chơi.' },
    ],
    note: 'Bot trên trang là engine Rust (WASM) chạy ngay trong trình duyệt của bạn, có bốn mức từ ngẫu nhiên tới tìm kiếm Monte Carlo (MCTS); cờ caro và cờ cá ngựa đều chơi được. Cần tạo tài khoản (đăng nhập bằng Google) để chơi. Ván với bot được giữ trên máy chủ một tuần; ván yêu thích thì tải về máy và nhập lại khi muốn xem.',
    gameFallback: {} as Record<string, { title: string; summary: string }>,
  },
  en: {
    title: 'Game Master: play board games against bots right in your browser',
    heroLines: ['Place a piece.', 'Change the rules.', 'The bot keeps up.'],
    lead: 'Play Gomoku and Ludo against bots right in your browser. Rules are data: change the board size or how many in a row you need, and the bot plays by the new rules.',
    playNow: 'Play now',
    seeRules: 'Read the rules',
    games: 'Games',
    rules: 'Rules',
    play: 'Play',
    soon: 'Coming soon',
    rulesOf: 'Rules of {title}',
    playOf: 'Play {title}',
    about: 'About the project',
    facts: [
      { t: 'Rules are data', d: 'Every game and variant is a description file. Adding a game does not mean rewriting the engine.' },
      { t: 'Bots that adapt', d: 'Change the board size, the number in a row, or house rules, and the bot plays by the new rules.' },
      { t: 'Balance reports', d: 'Bots play thousands of games to measure first-move advantage and luck, with confidence intervals.' },
      { t: 'Works with AI', d: 'The same engine is exposed through MCP and a command line so AI assistants can look up rules and play.' },
    ],
    note: 'The bots on this site run on a Rust engine (compiled to WASM) right in your browser, with four levels from random to Monte Carlo tree search (MCTS). Both Gomoku and Ludo are playable. You need an account (sign in with Google) to play. Games against bots are kept on the server for a week; save the ones you like to your device and import them back to review.',
    gameFallback: {
      mnk: {
        title: 'Gomoku & tic-tac-toe',
        summary: 'Two players take turns placing a piece on an m-by-n board; whoever first gets k in a row wins. 15×15 Gomoku and 3×3 tic-tac-toe are both special cases.',
      },
      ludo: {
        title: 'Ludo',
        summary: 'A dice race for 2 to 4 players: bring your whole team once around the board and home before your opponents. Roll a 6 to leave the yard, capture pieces and roll again.',
      },
    },
  },
});
