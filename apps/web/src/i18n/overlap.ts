/**
 * Song ngữ cho biểu đồ cơ chế chung (`/guide/overlap`, `/en/guide/overlap`). Tên và định nghĩa cơ chế tiếng Việt lấy
 * từ `games/catalog.json`; bản tiếng Anh ở `MECHANICS_EN`.
 */
import { defineDict } from './index';

export const overlapUi = defineDict({
  vi: {
    title: 'Game chung cơ chế · Hướng dẫn',
    description: 'Biểu đồ cho thấy những cơ chế nào đi cùng nhau, và game nào dùng từng tổ hợp.',
    breadcrumb: 'Đường dẫn',
    guide: 'Hướng dẫn',
    heading: 'Game chung cơ chế',
    intro:
      'Phả hệ cho biết game nào sinh ra từ game nào. Trang này cho biết game nào giống nhau ở cách chơi: một game có thể dùng nhiều cơ chế cùng lúc. Mỗi hàng là một tổ hợp cơ chế, chấm đánh dấu cơ chế có trong tổ hợp.',
    note: 'Cột là các cơ chế có ở từ {min} game trở lên; cơ chế hiếm hơn ghi cạnh tên game. Mỗi game chỉ nằm ở một hàng.',
    tableLabel: 'Bảng tổ hợp cơ chế, cuộn ngang được',
    caption: '{games} game, {rows} tổ hợp, xếp từ tổ hợp đông nhất.',
    colCount: 'Số game',
    colGames: 'Game',
    yes: 'có',
    none: 'Không có cơ chế phổ biến',
    columnTotal: '{n} game',
    definitions: 'Các cơ chế',
    treeShort: 'Phả hệ',
    treeLink: 'Xem phả hệ game',
  },
  en: {
    title: 'Shared mechanics · Guide',
    description: 'A chart of which mechanics appear together, and which games use each combination.',
    breadcrumb: 'Breadcrumb',
    guide: 'Guide',
    heading: 'Shared mechanics',
    intro:
      'The family tree shows which game came from which. This page shows which games play alike: one game can use several mechanics at once. Each row is a combination of mechanics; dots mark the mechanics it contains.',
    note: 'Columns are mechanics found in {min} or more games; rarer ones are noted next to the game name. Each game appears in exactly one row.',
    tableLabel: 'Table of mechanic combinations, scrolls sideways',
    caption: '{games} games, {rows} combinations, largest first.',
    colCount: 'Games',
    colGames: 'Titles',
    yes: 'yes',
    none: 'No common mechanic',
    columnTotal: '{n} games',
    definitions: 'The mechanics',
    treeShort: 'Family tree',
    treeLink: 'See the game family tree',
  },
});

/** Khoá là `id` trong `mechanics` của catalog. */
export const MECHANICS_EN: Record<string, { name: string; definition: string }> = {
  placement: { name: 'Placement', definition: 'Put new pieces on the board' },
  movement: { name: 'Movement', definition: 'Move pieces already on the board' },
  capture: { name: 'Capture', definition: "Remove, seize or convert the opponent's pieces or seeds" },
  alignment: { name: 'Alignment', definition: 'Form a straight line of pieces' },
  connection: { name: 'Connection', definition: 'Link positions into an unbroken path' },
  territory: { name: 'Territory', definition: 'Win or score by the spaces or areas you hold' },
  race: { name: 'Race', definition: 'Get your pieces to the goal first' },
  sowing: { name: 'Sowing', definition: 'Pick up seeds and drop them one by one into the following pits' },
  taking: { name: 'Taking away', definition: 'Take turns removing objects from a shared pile' },
  asymmetric: { name: 'Asymmetric sides', definition: 'Sides have different pieces, goals or roles' },
  teams: { name: 'Teams', definition: 'Some players are on the same side' },
  cooperative: { name: 'Cooperative', definition: 'Everyone wins or loses together' },
  deduction: { name: 'Deduction', definition: 'Work out hidden information from clues' },
  bluffing: { name: 'Bluffing', definition: 'You gain when others believe something false' },
  bidding: { name: 'Bidding', definition: 'Commit to a level to win a right or a contract' },
  betting: { name: 'Betting', definition: 'Stake points or chips on the strength of your hand' },
  'trick-taking': { name: 'Trick-taking', definition: 'Each player plays a card and the strongest takes the trick' },
  climbing: { name: 'Climbing', definition: 'Play a higher combination of the same type, or pass' },
  shedding: { name: 'Shedding', definition: 'Aim to get rid of your cards or tiles' },
  melding: { name: 'Melding', definition: 'Build sets of matching pieces or runs' },
  fishing: { name: 'Fishing', definition: 'Use a card from hand to capture face-up cards on the table' },
  comparing: { name: 'Comparing hands', definition: 'Compare the strength or value of hands' },
  'push-your-luck': { name: 'Push your luck', definition: 'Stop to keep your points, or go on and risk losing them' },
  'dice-sets': { name: 'Dice combinations', definition: 'Reroll to make combinations of faces' },
  'dice-production': { name: 'Dice-driven production', definition: 'The roll decides who receives resources' },
  building: { name: 'Building and upgrades', definition: 'Spend resources on things that help in later turns' },
  trading: { name: 'Trading', definition: 'Players exchange resources or property' },
  'route-building': { name: 'Route building', definition: 'Claim edges on a map to link places' },
  'tile-laying': { name: 'Tile laying', definition: 'Place tiles or letters that fit what is already there' },
  'set-collection': { name: 'Set collection', definition: 'Collect matching cards to trade for points or powers' },
  drafting: { name: 'Drafting', definition: 'Keep one card and pass the rest on' },
  'deck-building': { name: 'Deck building', definition: 'Buy cards into your own deck during the game' },
};
