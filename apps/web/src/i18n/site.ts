import { defineDict } from './index';

/** Chuỗi dùng chung toàn site: header, footer, chuyển ngôn ngữ. */
export const site = defineDict({
  vi: {
    skip: 'Bỏ qua, tới nội dung chính',
    navLabel: 'Chính',
    guide: 'Hướng dẫn',
    play: 'Chơi',
    studio: 'Studio',
    developers: 'Developers',
    // Nhãn ngắn dưới biểu tượng ở thanh bên và thanh đáy
    guideShort: 'Luật',
    developersShort: 'API',
    saved: 'Đã lưu',
    repo: 'Mã nguồn',
    footerNav: 'Chân trang',
    footer: 'dự án nghiên cứu và giải trí. Luật chơi trên trang do dự án tự viết.',
    langLabel: 'Ngôn ngữ',
    langName: 'Tiếng Việt',
    switchTo: 'English',
    switchHint: 'Switch to English',
    description: 'Game Master Engine: engine board game đọc luật dưới dạng dữ liệu, bot thích ứng khi luật đổi.',
  },
  en: {
    skip: 'Skip to main content',
    navLabel: 'Main',
    guide: 'Guide',
    play: 'Play',
    studio: 'Studio',
    developers: 'Developers',
    guideShort: 'Rules',
    developersShort: 'API',
    saved: 'Saved',
    repo: 'Source code',
    footerNav: 'Footer',
    footer: 'a research and entertainment project. The rules on this site are written by the project.',
    langLabel: 'Language',
    langName: 'English',
    switchTo: 'Tiếng Việt',
    switchHint: 'Chuyển sang tiếng Việt',
    description: 'Game Master Engine: a board-game engine that reads rules as data, with bots that adapt when the rules change.',
  },
});
