/**
 * Song ngữ cho sơ đồ phả hệ (`/guide/tree`, `/en/guide/tree`).
 *
 * - `lineageUi`: chuỗi giao diện (trang, chú giải, panel, câu tự sinh mô tả luật và khác biệt).
 * - `NODE_NAMES`: tên hiển thị theo id nút trong `games/lineage.json`. `vi` chỉ ghi khi cần tên thân thiện hơn tên
 *   trong dữ liệu; `en` là bản dịch. Thiếu bản dịch thì giữ tên tiếng Việt (đánh dấu `lang="vi"`).
 * - `NODE_NOTES_EN`, `SPEC_TEXT_EN`, `VARIANT_TEXT_EN`: bản dịch văn bản tự do lấy từ `games/` (ghi chú, mô tả luật,
 *   `rule_text`, nhãn tham số, tên hành động, mô tả preset). Dữ liệu gốc trong `games/` chỉ có tiếng Việt.
 */
import { GAME_IDS } from '../engine/specs';
import { play } from './play';
import { defineDict, type Locale } from './index';

export const lineageUi = defineDict({
  vi: {
    page: {
      title: 'Phả hệ game · Hướng dẫn',
      description: 'Sơ đồ quan hệ giữa các game đang host: game nào là biến thể của game nào, khác nhau ở luật nào.',
      breadcrumb: 'Đường dẫn',
      guide: 'Hướng dẫn',
      heading: 'Phả hệ game',
      overlapShort: 'Chung cơ chế',
      overlapLink: 'Xem game nào chung cơ chế chơi',
      intro:
        'Mỗi biến thể là cùng một bộ luật gốc với vài tham số hoặc luật được đổi; game kết hợp lấy luật từ nhiều game. Engine đọc cả hai dạng từ dữ liệu, không cần viết mã riêng cho từng game.',
      derived:
        'Sơ đồ đang được suy từ các bộ luật có sẵn: mỗi bộ luật là một game gốc, mỗi cấu hình dựng sẵn là một biến thể.',
    },
    tree: {
      legend: 'Chú giải',
      legendGame: 'luật gốc (game có luật đầy đủ)',
      legendVariant: 'biến thể luật',
      legendPreset: 'cấu hình dựng sẵn',
      legendFamily: 'họ game, game lịch sử',
      legendListed: 'chưa có Rule Spec',
      legendCombines: 'kết hợp từ',
      legendVariantOf: 'biến thể của',
      legendRelated: 'liên quan',
      linksHeading: 'Liên kết tham khảo',
      legendPlayable: 'chơi được trên web',
      legendNotPlayable: 'chưa chơi được',
      caption:
        'Luật gốc ở trên, mũi tên chỉ xuống biến thể; đường đứt nét nối các mục liên quan. Bấm vào một game để xem luật, bấm vào đường nối để xem hai game khác nhau ở đâu.',
    },
    panel: {
      edgeLabel: 'Khác nhau giữa {from} và {to}',
      hintNode: 'Bấm vào một game',
      hintNodeRest: ' để xem tóm tắt luật.',
      hintEdge: 'Bấm vào đường nối',
      hintEdgeRest: ' (hoặc chấm tròn trên đường) để xem hai game khác nhau ở đâu.',
      close: 'Đóng chi tiết',
      play: 'Chơi',
      playVariant: 'Chơi biến thể này',
      playPreset: 'Chơi cấu hình này',
      familyLabel: 'Họ {name}',
      searchLabel: 'Tìm họ game hoặc game',
      searchEmpty: 'Không có họ game nào khớp.',
      groupPlayable: 'Chơi được trên web',
      groupOther: 'Chưa chơi được',
      items: '{n} mục',
      playableCount: '{n} chơi được',
      allFamilies: 'Tất cả họ game',
      switchFamily: 'Chuyển họ game',
      notPlayable: 'Chưa chơi được',
      notPlayableHint: 'Trang chơi chưa hỗ trợ mục này.',
      playableSr: 'chơi được',
      notPlayableSr: 'chưa chơi được',
      variantRules: 'Luật biến thể',
      intro: 'Giới thiệu',
      summary: 'Luật tóm tắt',
      changes: 'Đổi gì so với game gốc',
      params: 'Tham số',
      changedSr: ' (khác mặc định)',
      presets: 'Cấu hình dựng sẵn',
      edgeKicker: 'Khác nhau giữa hai game',
      roleRoot: 'Gốc',
      roleCombined: 'Game kết hợp',
      rolePreset: 'Cấu hình',
      roleVariant: 'Biến thể',
      diffCaption: 'Tham số khác nhau',
      colParam: 'Tham số',
      colRoot: 'Gốc',
      colPreset: 'Cấu hình',
      ruleChanges: 'Thay đổi trong luật',
      inWords: 'Diễn đạt bằng lời',
      relatedLabel: 'Liên quan giữa {from} và {to}',
      relatedKicker: 'Hai mục liên quan',
      roleRelated: 'Liên quan',
      baseTag: 'Luật gốc',
      links: 'Xem thêm ở nơi khác',
      newTabSr: ' (mở tab mới)',
    },
    detail: {
      kind: { game: 'Luật gốc', variant: 'Biến thể luật', preset: 'Cấu hình dựng sẵn', family: 'Họ game', listed: 'Chưa có Rule Spec' },
      players: 'Số người',
      board: 'Bàn',
      grid: 'Lưới {rows} × {cols} ô',
      winWhen: 'Thắng khi',
      inRow: 'Có {n} quân liền nhau',
      reach: 'Đạt {n} điểm',
      track: 'Đường đua{cells}, mỗi màu một đường về đích',
      trackCells: ' {n} ô',
      pieces: 'Quân',
      piecesValue: '{n} {piece} mỗi người',
      dice: 'Xúc xắc',
      diceValue: '{n} xúc xắc {faces} mặt',
      includes: 'Gồm',
      belongsTo: 'Thuộc',
      basedOn: 'Dựa trên',
      combines: 'Kết hợp',
      and: ' và ',
      yes: 'Có',
      no: 'Không',
      paramsDefault: 'Tham số (giá trị mặc định)',
      paramsPreset: 'Tham số của cấu hình này',
      fullRules: 'Đọc luật đầy đủ',
      gameRules: 'Luật {title}',
      relCombines: 'Kết hợp luật từ',
      relPreset: 'Cấu hình dựng sẵn của',
      relVariant: 'Biến thể luật của',
      relOther: 'Biến thể của',
      relRelated: 'Liên quan với',
      emptyPreset: 'Mọi tham số giữ giá trị mặc định: cấu hình này chỉ đặt tên cho luật gốc.',
      emptyNote: 'Chưa có ghi chú về điểm khác nhau.',
    },
    expr: {
      tokens: {
        move_count: 'số nước đã đi',
        players: 'số người chơi',
        last_cell: 'ô vừa đặt',
        last_mover: 'người vừa đi',
        current: 'người đến lượt',
        each: 'mỗi người',
      } as Record<string, string>,
      yes: 'có',
      no: 'không',
      or: ' hoặc ',
      and: ' và ',
      cellTaken: 'ô {cell} đã có quân',
      not: 'không phải ({x})',
      cellEmpty: 'ô {cell} trống',
      line: '{owner} có {exact}{len} quân liền nhau{note}',
      lineExact: 'đúng ',
      lineExactNote: ' (dài hơn không tính)',
      countPieces: 'số {piece} của {owner}{progress}',
      progress: ' đã đi ít nhất {n} bước',
      endTurn: 'kết thúc lượt',
      if: 'nếu {cond} thì {then}',
      addVar: 'cộng {value} vào {var}{who}',
      setVar: 'đặt {var}{who} = {value}',
      who: ' của {p}',
      forEach: 'với mỗi người: {x}',
      capture: 'đá quân đối phương',
      place: 'đặt quân',
      move: 'đi quân',
      effectNames: {
        capture: 'hiệu ứng đá quân',
        place: 'hiệu ứng đặt quân',
        move_piece: 'hiệu ứng đi quân',
        chance: 'bước tung xúc xắc',
      } as Record<string, string>,
      effectGeneric: 'hiệu ứng “{x}”',
      draw: 'hoà',
      lastMoverWins: 'người vừa đi thắng',
      currentWins: 'người đến lượt (đối thủ của người vừa đi) thắng',
      wins: '{x} thắng',
      directions: {
        '0,1': 'ngang',
        '1,0': 'dọc',
        '1,1': 'chéo xuống phải (↘)',
        '1,-1': 'chéo xuống trái (↙)',
      } as Record<string, string>,
    },
    diff: {
      action: 'hành động “{d}”',
      verbs: { add: 'Thêm', remove: 'Bỏ', replace: 'Đổi' } as Record<string, string>,
      newAction: 'Thêm hành động mới: “{d}”.',
      addPre: 'Thêm điều kiện cho {a}: chỉ được đi khi {c}.',
      removePre: 'Bỏ một điều kiện của {a}.',
      changePre: 'Đổi điều kiện của {a}: “{before}” thành “{after}”.',
      removeEffect: 'Bỏ {e} khỏi {a}.',
      addEffect: 'Thêm vào {a}{first}: {e}.',
      first: ' (làm trước tiên)',
      changeEffect: 'Đổi một hiệu ứng của {a}: {e}.',
      allowPhase: 'Cho phép {a} ở bước “{phase}” của lượt.',
      endNth: 'điều kiện kết thúc ván thứ {n}',
      end: 'điều kiện kết thúc ván',
      changeOutcome: 'Đổi kết quả của {name}: “{before}” thành “{after}”.',
      changeEnd: 'Đổi {name}: “{before}” thành “{after}”.',
      removeDirection: 'Bỏ hướng {d}: chuỗi quân theo hướng này không còn được tính.',
      addPreset: 'Thêm cấu hình dựng sẵn: “{d}”.',
      afterRoll: 'sau khi tung xúc xắc ({s})',
      removeBranchWhen: 'Bỏ nhánh “khi {c}” {where}.',
      removeBranch: 'Bỏ một nhánh {where}.',
      changeBranch: 'Đổi điều kiện một nhánh {where}: “{before}” thành “{after}”.',
    },
  },
  en: {
    page: {
      title: 'Game family tree · Guide',
      description: 'How the hosted games relate: which game is a variant of which, and which rules differ.',
      breadcrumb: 'Breadcrumb',
      guide: 'Guide',
      heading: 'Game family tree',
      overlapShort: 'Mechanics',
      overlapLink: 'See which games share mechanics',
      intro:
        'Each variant is the same base rule set with a few parameters or rules changed; a combined game takes rules from several games. The engine reads both kinds from data, with no game-specific code.',
      derived:
        'This tree is derived from the available rule sets: each rule set is a root game, and each preset is a variant.',
    },
    tree: {
      legend: 'Legend',
      legendGame: 'base rules (game with full rules)',
      legendVariant: 'rule variant',
      legendPreset: 'preset',
      legendFamily: 'game family, historical game',
      legendListed: 'no Rule Spec yet',
      legendCombines: 'combines',
      legendVariantOf: 'variant of',
      legendRelated: 'related',
      linksHeading: 'External links',
      legendPlayable: 'playable on the web',
      legendNotPlayable: 'not playable yet',
      caption:
        'Base rules at the top, arrows point down to variants; dashed lines join related entries. Click a game to see its rules; click a connecting line to see how two games differ.',
    },
    panel: {
      edgeLabel: 'Differences between {from} and {to}',
      hintNode: 'Click a game',
      hintNodeRest: ' to see a summary of its rules.',
      hintEdge: 'Click a connecting line',
      hintEdgeRest: ' (or the dot on it) to see how two games differ.',
      close: 'Close details',
      play: 'Play',
      playVariant: 'Play this variant',
      playPreset: 'Play this preset',
      familyLabel: '{name} family',
      searchLabel: 'Find a family or game',
      searchEmpty: 'No game family matches.',
      groupPlayable: 'Playable on the web',
      groupOther: 'Not playable yet',
      items: '{n} entries',
      playableCount: '{n} playable',
      allFamilies: 'All families',
      switchFamily: 'Switch family',
      notPlayable: 'Not playable yet',
      notPlayableHint: 'The play page does not support this one yet.',
      playableSr: 'playable',
      notPlayableSr: 'not playable yet',
      variantRules: 'Variant rules',
      intro: 'About',
      summary: 'Rules in brief',
      changes: 'What changes from the base game',
      params: 'Parameters',
      changedSr: ' (not the default)',
      presets: 'Presets',
      edgeKicker: 'Differences between two games',
      roleRoot: 'Base',
      roleCombined: 'Combined game',
      rolePreset: 'Preset',
      roleVariant: 'Variant',
      diffCaption: 'Parameters that differ',
      colParam: 'Parameter',
      colRoot: 'Base',
      colPreset: 'Preset',
      ruleChanges: 'Rule changes',
      inWords: 'In plain words',
      relatedLabel: 'Link between {from} and {to}',
      relatedKicker: 'Two related entries',
      roleRelated: 'Related',
      baseTag: 'Base rules',
      links: 'Read more elsewhere',
      newTabSr: ' (opens in a new tab)',
    },
    detail: {
      kind: { game: 'Base rules', variant: 'Rule variant', preset: 'Preset', family: 'Game family', listed: 'No Rule Spec yet' },
      players: 'Players',
      board: 'Board',
      grid: '{rows} × {cols} grid',
      winWhen: 'Win',
      inRow: '{n} in a row',
      reach: 'Reach {n} points',
      track: 'Race track{cells}, a home column for each colour',
      trackCells: ' of {n} squares',
      pieces: 'Pieces',
      piecesValue: '{n} {piece}s per player',
      dice: 'Dice',
      diceValue: '{n} × {faces}-sided die',
      includes: 'Includes',
      belongsTo: 'Belongs to',
      basedOn: 'Based on',
      combines: 'Combines',
      and: ' and ',
      yes: 'Yes',
      no: 'No',
      paramsDefault: 'Parameters (default values)',
      paramsPreset: 'Parameters of this preset',
      fullRules: 'Read the full rules',
      gameRules: '{title} rules',
      relCombines: 'Combines rules from',
      relPreset: 'Preset of',
      relVariant: 'Rule variant of',
      relOther: 'Variant of',
      relRelated: 'Related to',
      emptyPreset: 'Every parameter keeps its default value: this preset only names the base rules.',
      emptyNote: 'No notes on the differences yet.',
    },
    expr: {
      tokens: {
        move_count: 'moves played',
        players: 'number of players',
        last_cell: 'the cell just played',
        last_mover: 'the player who just moved',
        current: 'the player to move',
        each: 'each player',
      } as Record<string, string>,
      yes: 'yes',
      no: 'no',
      or: ' or ',
      and: ' and ',
      cellTaken: 'cell {cell} is occupied',
      not: 'not ({x})',
      cellEmpty: 'cell {cell} is empty',
      line: '{owner} has {exact}{len} in a row{note}',
      lineExact: 'exactly ',
      lineExactNote: ' (longer lines do not count)',
      countPieces: 'number of {piece}s of {owner}{progress}',
      progress: ' that have moved at least {n} steps',
      endTurn: 'end the turn',
      if: 'if {cond}, {then}',
      addVar: 'add {value} to {var}{who}',
      setVar: 'set {var}{who} = {value}',
      who: ' of {p}',
      forEach: 'for each player: {x}',
      capture: 'capture the opponent’s piece',
      place: 'place a piece',
      move: 'move a piece',
      effectNames: {
        capture: 'the capture effect',
        place: 'the placing effect',
        move_piece: 'the moving effect',
        chance: 'the dice roll step',
      } as Record<string, string>,
      effectGeneric: 'the effect “{x}”',
      draw: 'draw',
      lastMoverWins: 'the player who just moved wins',
      currentWins: 'the player to move (the opponent of the player who just moved) wins',
      wins: '{x} wins',
      directions: {
        '0,1': 'horizontal',
        '1,0': 'vertical',
        '1,1': 'down-right diagonal (↘)',
        '1,-1': 'down-left diagonal (↙)',
      } as Record<string, string>,
    },
    diff: {
      action: 'the action “{d}”',
      verbs: { add: 'Add', remove: 'Remove', replace: 'Change' } as Record<string, string>,
      newAction: 'New action: “{d}”.',
      addPre: 'New condition for {a}: allowed only when {c}.',
      removePre: 'Remove a condition of {a}.',
      changePre: 'Change the condition of {a}: “{before}” becomes “{after}”.',
      removeEffect: 'Remove {e} from {a}.',
      addEffect: 'Add to {a}{first}: {e}.',
      first: ' (done first)',
      changeEffect: 'Change an effect of {a}: {e}.',
      allowPhase: 'Allow {a} in the “{phase}” step of the turn.',
      endNth: 'end condition #{n}',
      end: 'the end condition',
      changeOutcome: 'Change the outcome of {name}: “{before}” becomes “{after}”.',
      changeEnd: 'Change {name}: “{before}” becomes “{after}”.',
      removeDirection: 'Remove the {d} direction: lines in this direction no longer count.',
      addPreset: 'New preset: “{d}”.',
      afterRoll: 'after the dice roll ({s})',
      removeBranchWhen: 'Remove the branch “when {c}” {where}.',
      removeBranch: 'Remove a branch {where}.',
      changeBranch: 'Change a branch condition {where}: “{before}” becomes “{after}”.',
    },
  },
});

export type LineageUi = (typeof lineageUi)['vi'];
export type PanelUi = LineageUi['panel'];

/** Chữ trên hình đại diện (nhãn viên thuốc). Hình là trang trí (`aria-hidden`), nhưng chữ vẫn theo ngôn ngữ trang. */
export const THUMB_TEXT: Record<Locale, { lose: string }> = { vi: { lose: 'thua' }, en: { lose: 'lose' } };

/** Tên hiển thị theo id nút. `vi` chỉ ghi khi muốn thay tên trong dữ liệu bằng tên thông dụng hơn. */
export const NODE_NAMES: Record<string, { vi?: string; en: string }> = {
  'harvest-calm': { en: 'Harvest without storms' },
  'harvest-catchup': { en: 'Harvest with catch-up' },
  'harvest/dai': { en: 'Long game: 15 points, up to 6 buildings of each type' },
  'harvest/nhanh': { en: 'Quick game: 7 points, trade 2 for 1' },
  'ludo-classic': { vi: 'Ludo (bản quốc tế)', en: 'Ludo (international)' },
  'ludo-first-home': { en: 'Ludo: first horse home wins' },
  'ludo-no-capture': { en: 'Ludo without captures' },
  'ludo-retreat': { en: 'Ludo with one-step retreat' },
  'ludo/nhanh-2-ngua': { en: 'Two horses each, short game' },
  'ludo/nhay-qua-o-an-toan': { en: 'Jump over horses, safe squares, extra roll on capture' },
  'ludo/ra-quan-1-6': { vi: 'Tung 1 hoặc 6 đều được ra quân', en: 'A 1 or a 6 brings a horse out' },
  'ludo/ve-dich-tu-do': { vi: 'Dư bước vẫn vào đích', en: 'Overshooting still reaches home' },
  'mnk-center-first': { en: 'Caro: centre opening' },
  'mnk-exact': { en: 'Caro: exactly k in a row' },
  'mnk-misere': { en: 'Misère caro (a line loses)' },
  'mnk-no-diagonal': { en: 'Caro: rows and columns only' },
  'mnk/caro-19': { en: 'Caro 19×19, five or more in a row' },
  'mnk/gomoku-freestyle': { en: 'Freestyle gomoku 15×15, five or more in a row' },
  'mnk/tictactoe': { en: 'Tic-tac-toe 3×3, three in a row' },
  'n-in-a-row': { en: 'N-in-a-row games' },
  pachisi: { en: 'Pachisi / Chaupar' },
  'reversi/6x6': { en: '6×6 board, short game' },
  'reversi/10x10': { en: '10×10 board, long game' },
  'dots-and-boxes/2x2': { en: '2×2 boxes (3×3 dots), very short game' },
  'dots-and-boxes/5x5': { en: '5×5 boxes (6×6 dots)' },
  mancala: { en: 'Mancala' },
  'kalah/3-hat': { en: '6 pits, 3 seeds each (short game)' },
  'kalah/6-hat': { en: '6 pits, 6 seeds each (long game)' },
  'o-an-quan/khong-quan-non': { en: 'No young-mandarin rule: a mandarin square can be captured at any time' },
  backgammon: { en: 'Backgammon' },
  battleship: { en: 'Battleship' },
  catan: { en: 'Catan' },
  carcassonne: { en: 'Carcassonne' },
  stratego: { en: 'Stratego' },
  cluedo: { en: 'Cluedo / Clue' },
  chaturanga: { en: 'Chaturanga' },
  shogi: { en: 'Shogi (Japanese chess)' },
  'nine-mens-morris/khong-bay': { en: 'No flying: with 3 pieces left you still move only to a neighbouring point' },
  go: { en: 'Go' },
  'co-ganh/khong-mo': { en: 'No opening rule: you may always choose any move' },
  'oware/an-sach': { en: 'Capturing all of the opponent’s seeds is allowed' },
  'breakthrough-6x6': { en: 'Breakthrough 6×6' },
  'nim/nguoc': { en: 'Misère: three heaps of 3, 5, 7' },
  'nim/bon-dong': { en: 'Four heaps of 1, 3, 5, 7' },
  'nim/bon-dong-nguoc': { en: 'Misère: four heaps of 1, 3, 5, 7' },
  'congkak/4-hat': { en: '7 holes, 4 seeds each (short game)' },
  'congkak/5-ho': { en: '5 holes, 5 seeds each (small board)' },
  'snakes-and-ladders/lui-lai': { en: 'Rolling too much goes to 100 and back by the surplus' },
  'snakes-and-ladders/ve-dich-tu-do': { en: 'Reaching or passing square 100 wins' },
  'snakes-and-ladders/gieo-them': { en: 'A 6 rolls again; square 100 needs the exact number' },
  'royal-game-of-ur/4-quan': { en: '4 pieces each (short game)' },
  'royal-game-of-ur/khong-an-toan': { en: '7 pieces, the central rosette gives no protection' },
  'game-of-the-goose/bay-nhe': { en: 'The well and prison cost only 1 turn' },
  // Game chơi được trên web: cùng tên với trang chơi.
  ...Object.fromEntries(GAME_IDS.map((id) => [id, { vi: play.vi.gameTitle[id], en: play.en.gameTitle[id] }])),
};

/** Khoá của ghi chú cạnh `related` (không phụ thuộc chiều). */
export const relatedKey = (a: string, b: string) => [a, b].sort().join('~');

/** Bản dịch `note` của các cạnh `related`, theo `relatedKey`. */
export const RELATED_NOTES_EN: Record<string, string> = {
  "catan~harvest": "Same kind of game: dice produce resources for everyone, which are spent on building to race to a target score. Harvest rolls only one die and has no hexagonal map, robber or trading between players",
  "ludo-first-home~ludo/nhanh-2-ngua": "Both shorten the game: one keeps 4 horses but needs only one home, the other gives each player 2 horses that must both get home",
  "ludo-classic~ludo/nhay-qua-o-an-toan": "Close to Western Ludo: you may pass other pieces and there are safe squares; an extra roll for capturing depends on the Ludo edition. This preset has no two-piece blocks as many Ludo editions do",
  "mnk-exact~mnk/gomoku-freestyle": "Both line up 5 on a 15×15 board; freestyle counts lines longer than 5, the exactly-k version does not",
  "mnk/caro-19~mnk/gomoku-freestyle": "Same rules: five or more in a row wins; only the board differs, 15×15 versus 19×19",
  "mnk-misere~mnk/tictactoe": "Same way of placing pieces to make lines; misère reverses the result, so whoever makes k in a row first loses (on a 3×3 board, reverse tic-tac-toe)",
};

/** Ghi chú quan hệ (trường `note` của nút, `relation_note` của spec/diff, ghi chú họ game) theo id nút. */
export const NODE_NOTES_EN: Record<string, string> = {
  harvest: 'Designed for this project: dice-driven resource production, building to race for points',
  'harvest-calm': 'Removes the storm event; a 6 becomes a fish season',
  'harvest-catchup': 'Adds a resource bonus for later players in the first round',
  ludo: 'Vietnamese folk rules: enter on a 6, no jumping over horses, exact roll to finish',
  'ludo-classic': 'A simplified Pachisi, popular in Europe since the late 19th century; Vietnamese Ludo is a variant of it',
  'ludo-first-home': 'Changes the win condition: one horse home is enough',
  'ludo-no-capture': 'Removes the capture effect when entering and when moving',
  'ludo-retreat': 'Adds a new action: move back one square on a roll of 1',
  mnk: 'Generalises tic-tac-toe and caro: an m×n board, k in a row to win',
  'mnk-center-first': 'Adds a condition: the first move must be in the centre cell',
  'mnk-exact': 'Changes the win condition: the line must be exactly k long (not freestyle)',
  'mnk-gravity': 'Adds gravity when placing pieces (column-drop style)',
  'mnk-misere': 'Reverses the result: making k in a row loses',
  'mnk-no-diagonal': 'Removes both diagonal directions from the board',
  'n-in-a-row':
    'Two players take turns placing pieces; the first to make a long enough line wins (tic-tac-toe, caro/gomoku, connect four…)',
  pachisi: 'An ancient Indian race game; pieces move by throws of cowrie shells or dice around a cross-shaped board',
  "backgammon": "A two-player race game on a 24-point board with two dice; part of a very old line of race games, with a form close to today’s recorded in 17th-century England",
  "battleship": "Each player hides a fleet on a coordinate grid, then they take turns guessing squares to fire at. Usually said to come from an early 20th-century pencil-and-paper game",
  "carcassonne": "Take turns laying map tiles and placing followers to score cities, roads, monasteries and fields; designed by Klaus-Jürgen Wrede, published in 2000",
  "catan": "Collect resources from dice rolls on a hexagonal map, trade and build to race for points; designed by Klaus Teuber, published in 1995",
  "chaturanga": "An ancient Indian strategy game (about the 6th century), usually regarded as the ancestor of chess, xiangqi and shogi; its original rules are not fully known",
  "chess": "Usually said to have developed from chaturanga through the shatranj of Persia and the Arab world; the modern rules took shape in Europe in the late 15th century",
  "cluedo": "Deduce the culprit, weapon and room by asking about cards; designed by Anthony E. Pratt in England in the 1940s, called Clue in North America",
  "dots-and-boxes": "Take turns joining neighbouring dots; whoever closes a box claims it and moves again. Usually credited to Édouard Lucas, late 19th century",
  "draughts": "Move diagonally, jump to capture, and promote on the far row. There are many rule sets (8×8 English and American, 10×10 international…); usually said to have formed in medieval Europe. This spec follows the 8×8 English/American rules: capturing is compulsory and kings move one square",
  "go": "Place stones on intersections to surround territory and capture; usually said to have originated in China more than 2,500 years ago",
  "kalah": "A modern mancala with a store at each end of the board, created by William Julius Champion Jr. and popular in the United States since the mid-20th century",
  "mancala": "A very old family of seed-sowing games played in rows of pits, widespread in Africa, the Middle East and Asia; its exact origin is still debated",
  "nine-mens-morris": "Place and then move pieces to line up three and remove an opponent’s piece; very old, usually said to have existed since Roman times",
  "o-an-quan": "A Vietnamese folk game of the mancala family: sow pieces around a board of field squares and two mandarin squares, and capture to score. It is not Kalah: the board, capturing and ending all differ",
  "reversi": "Place two-sided discs, trapping the opponent’s to flip them; whoever has more discs at the end wins. Reversi appeared in England in the 1880s; the standardised version, on an 8×8 board with four discs set diagonally in the centre, spread from Japan in the early 1970s",
  "shogi": "Captured pieces can be dropped back as your own. Usually said to descend from chaturanga through Asia; the route it took is still debated",
  "stratego": "Both sides hide the ranks of their pieces and attack to capture the enemy flag; usually said to have developed from the French game L’Attaque of the early 20th century",
  "xiangqi": "Chinese chess, very popular in Vietnam: pieces sit on intersections, with a river and palaces. Usually said to share an origin with chaturanga, though this is debated",
  "shatranj": "Descends from the Indian chaturanga; it went from Persia and the Arab world to Europe, where it grew into chess",
  "makruk": "The most popular form of chess in Thailand; believed to come from chaturanga or a close relative of it, though its origin is debated",
  "co-ganh": "A Vietnamese folk game linked with the Quang Nam – Da Nang area: move pieces on 25 points and turn the opponent’s pieces to your colour by carrying or trapping them. There are many local versions; this spec states the rule set the project chose",
  "oware": "A two-row mancala from West Africa and the Caribbean, also called awari or awalé. Unlike Kalah there is no store on the sowing track, you capture houses holding 2 or 3 seeds on the opponent’s side, and you must feed the opponent",
  "breakthrough": "A race across the board: advance straight or diagonally, capture diagonally, and the first to touch the far row wins. Designed by Dan Troyka in 2000; playable on many board sizes",
  "breakthrough-6x6": "Shrinks the board to 6×6 with 12 pieces per side",
  "fox-and-hounds": "One of the hunt games with unequal sides: a lone fox looks for a way through while four hounds work together to pin it down. Fox and Geese belongs to the same group; it can be played with a draughts board and pieces",
  nim: 'A very old stone-taking game of unclear origin; Charles L. Bouton published the winning strategy and gave it the name Nim in 1901',
  congkak: 'The mancala of Southeast Asia; also called congklak, dakon or sungka',
  'snakes-and-ladders': 'Grew out of ancient Indian race boards that taught morality; it reached England in the late 19th century',
  'royal-game-of-ur': 'Boards were excavated at Ur, from the early 3rd millennium BC; today’s rules are a reconstruction',
  'game-of-the-goose': 'A spiral race board printed in Italy since the 16th century, one of the first board games to be sold widely',
  "alquerque": "Move along the lines of a 5×5 board and jump to capture. Recorded in Spain in the 13th century and usually regarded as the ancestor of draughts and fanorona. The original rules are incomplete; this spec states the reconstruction the project chose",
  "fanorona": "Keeps the lined board of alquerque, stretched to 9×5, and replaces jumping with capture by approach and by withdrawal, each sweeping a whole row of pieces. Alquerque is usually regarded as its ancestor",
  "fox-and-geese": "A European folk game with one piece against a flock: the fox jumps to eat geese, the geese work together to shut it in. In the same group as fox and hounds; there are many versions with different numbers of geese and different moves",
  "bagh-chal": "A folk game from Nepal: 4 tigers jump to eat goats while 20 goats enter one by one to trap them. The lined board resembles alquerque’s and the unequal hunt resembles fox and geese; no common origin is claimed",
  "tafl": "Belongs to the old Norse tafl family: a king in the centre with a small army looks for a way out while an army twice as large surrounds him. The original rules are lost; this spec states the 11×11 reconstruction the project chose",
};

export interface SpecTextEn {
  description?: string;
  /** Nhãn tham số theo tên tham số (đã là nhãn hiển thị, không cần rút gọn như mô tả tiếng Việt). */
  params?: Record<string, string>;
  /** Tên quân (số ít, chữ thường) theo id quân. */
  pieces?: Record<string, string>;
  /** Mô tả hành động theo id. */
  actions?: Record<string, string>;
  /** Mô tả preset theo khoá. */
  presets?: Record<string, string>;
}

/** Văn bản tự do của từng spec (`games/<id>/spec.json`), theo id spec. */
export const SPEC_TEXT_EN: Record<string, SpecTextEn> = {
  mnk: {
    description:
      'Two players take turns placing pieces on a board of m rows × n columns. The first to make k pieces in a row horizontally, vertically or diagonally wins; lines longer than k also win (freestyle). If the board fills up with no winner, the game is a draw.',
    params: { m: 'Rows', n: 'Columns', k: 'Pieces in a row to win' },
    pieces: { stone: 'stone' },
    actions: { place: 'Place a piece on an empty cell' },
    presets: {
      tictactoe: 'Tic-tac-toe 3×3, three in a row',
      'gomoku-freestyle': 'Freestyle gomoku 15×15, five or more in a row',
      'caro-19': 'Caro 19×19, five or more in a row',
    },
  },
  ludo: {
    description:
      'Vietnamese folk rules (paraphrased and condensed). 2–4 players, each with 4 horses in their yard, using one six-sided die. Each turn, roll the die and move one horse. A 6 lets you bring a horse out onto your colour’s start square. Horses move clockwise exactly the number rolled around a shared 52-square loop; after almost a full lap they turn into their colour’s own 6-square home column, whose last square is home. You may not pass over another horse or stop on a square holding your own horse; stopping exactly on an opponent’s horse sends it back to its yard. Reaching home needs the exact roll. A 6 earns another roll, but three 6s in a row lose the turn. If you cannot move, you pass. The first to bring all their horses home wins. Parameters let you change individual rules to play variants.',
    params: {
      pieces: 'Horses per player',
      enter_on_one: 'A roll of 1 also brings a horse out (besides 6)',
      bonus_roll_on_six: 'A 6 earns another roll after moving',
      six_limit: 'With extra rolls for a 6: rolling this many 6s in a row in one turn loses the turn (10 means no limit)',
      exact_finish: 'Exact roll needed to reach home',
      no_jump: 'No passing over a square with a horse (any colour)',
      safe_cells: 'Horses on safe squares (start squares and star squares) cannot be captured',
      bonus_roll_on_capture: 'Capturing an opponent’s horse earns another roll',
    },
    pieces: { horse: 'horse' },
    actions: {
      roll: 'Roll the die',
      enter: 'Bring a horse out of the yard onto the start square',
      move: 'Move a horse on the track exactly the number rolled',
    },
    presets: {
      'dan-gian': 'Original rules: enter on a 6, no jumping, exact roll to finish',
      've-dich-tu-do': 'Overshooting still reaches home',
      'ra-quan-1-6': 'A 1 or a 6 brings a horse out',
      'nhay-qua-o-an-toan': 'Jump over other horses, safe squares, extra roll on capture',
      'nhanh-2-ngua': 'Two horses each, short game',
    },
  },
  harvest: {
    description:
      'A dice-and-resources game designed for this project, for 2–4 players. Each player has a village with a field (makes rice), a forest (makes wood) and a pond (makes fish), one of each, plus 1 rice, 1 wood and 1 fish. At the start of a turn, roll one six-sided die: 1–2 is rice season, 3–4 wood season, 5 fish season — everyone receives that resource, 1 for each building that produces it, and the roller gets 1 extra. A 6 is a storm: everyone loses 1 rice and 1 wood (if they have them), and the roller gets 1 fish. Then the player takes up to 3 actions: build a field (1 wood + 1 fish), a forest (1 rice + 1 fish) or a pond (1 rice + 1 wood), up to 4 of each, for 1 point; build a house (2 rice + 2 wood + 2 fish) for 2 points; or trade 3 of one resource for 1 of another. Everyone starts with 3 points. The first to reach 10 points wins; if nobody has after 30 rounds, the game is a draw.',
    params: {
      target: 'Points to win',
      max_rounds: 'Maximum rounds; a draw if nobody has won by then',
      actions_per_turn: 'Maximum actions (build, trade) per turn',
      max_producers: 'Maximum production buildings of each type',
      trade_rate: 'Resources of one type given to get 1 of another',
    },
    actions: {
      roll: 'Roll the season die',
      build: 'Build: 0 field, 1 forest, 2 pond, 3 house',
      trade: 'Trade resources (0 rice, 1 wood, 2 fish): give trade_rate of type give, get 1 of type get',
      end: 'End the turn',
    },
    presets: {
      chuan: 'Standard: 10 points, 30 rounds, 3 actions per turn',
      nhanh: 'Quick game: 7 points, trade 2 for 1',
      dai: 'Long game: 15 points, up to 6 buildings of each type',
    },
  },
  kalah: {
    description:
      'A two-player seed-sowing game of the mancala family (rules paraphrased). Each player has a row of pits on their side and a store at the right end of that row; by default 6 pits with 4 seeds each. On your turn, pick a pit on your side that has seeds, take them all and sow them one by one into the following pits counter-clockwise, including your own store but skipping your opponent’s. If the last seed lands in your store, you move again. If the last seed lands in an empty pit on your side and the opposite pit has seeds, you capture that seed and all the seeds opposite into your store. When one side has no seeds left in its pits, each player moves the seeds left on their side into their own store and the game ends; the player with more seeds in their store wins, equal stores are a draw.',
    params: { pits: 'Pits per side', seeds: 'Starting seeds per pit' },
    actions: { sow: 'Take all seeds from pit `pit` on your side (0 = first pit in sowing order) and sow them' },
    presets: {
      chuan: 'Kalah with 6 pits, 4 seeds each',
      '3-hat': '6 pits, 3 seeds each (short game)',
      '6-hat': '6 pits, 6 seeds each (long game)',
    },
  },
  'o-an-quan': {
    description:
      'A Vietnamese folk game for two players from the mancala family (one common rule set, paraphrased). The board has 10 villager squares in two rows, 5 on each player’s side, and a mandarin square at each end. At the start each villager square holds 5 villagers and each mandarin square holds 1 mandarin. On your turn, pick a villager square on your side that has pieces and a direction, take them all and sow one villager per square in that direction (mandarin squares included). After sowing, if the next square is a villager square with pieces, pick it up and keep sowing; if it is a mandarin square with pieces, the turn ends. If the next square is empty and the one after it has pieces, capture them all; after a capture, another empty square followed by a square with pieces is captured too. Two empty squares in a row end the turn. A mandarin square that still holds its mandarin but fewer than 5 villagers is a young mandarin and cannot be captured. If all 5 squares on your side are empty when your turn comes, place one captured villager on each, borrowing from your opponent if you are short and paying it back at the end. When both mandarin squares are empty the game ends and the villagers left on each side go to that side’s player. A mandarin counts as 10 villagers; the higher score wins.',
    params: {
      dan_per_cell: 'Starting villagers per villager square',
      quan_value: 'Villagers one mandarin is worth',
      quan_non: 'A mandarin square holding its mandarin and fewer villagers than this is young and cannot be captured yet (0 = no young-mandarin rule)',
      max_turns: 'Maximum turns; the game then ends as if the mandarins were gone',
    },
    actions: {
      sow: 'Take villager square `cell` on your side (0..4, in increasing square order) and sow in direction `dir` (1 = increasing square order, -1 = decreasing)',
    },
    presets: {
      chuan: '5 villagers per square, a mandarin worth 10, young-mandarin rule on',
      'khong-quan-non': 'No young-mandarin rule: a mandarin square can be captured at any time',
    },
  },
  'dots-and-boxes': {
    description:
      'A two-player pencil-and-paper game (rules paraphrased), usually called Dots and Boxes. The board is a grid of dots forming square boxes, by default 3×3 boxes (4×4 dots). On your turn, join two neighbouring dots horizontally or vertically with a line that is not drawn yet. If your line completes one or more boxes (all four sides drawn), you claim them, score one point per box and must move again; otherwise it is your opponent’s turn. When every line is drawn the game ends; the player with more boxes wins, equal counts are a draw.',
    params: { rows: 'Rows of boxes', cols: 'Columns of boxes' },
    actions: {
      draw: 'Draw line `edge`: horizontal line (row r, column c) is r·cols + c with r = 0..rows; vertical line (row r, column c) is (rows+1)·cols + r·(cols+1) + c with c = 0..cols',
    },
    presets: {
      chuan: '3×3 boxes (4×4 dots)',
      '2x2': '2×2 boxes (3×3 dots), very short game',
      '5x5': '5×5 boxes (6×6 dots)',
    },
  },
  'nine-mens-morris': {
    description:
      'A two-player game on 24 points: three nested squares joined at the midpoints of their sides (common rules, paraphrased). Each player has 9 pieces by default; seat 0 (White) moves first. Placing: take turns putting a piece from your hand on an empty point. Moving: once your hand is empty, slide one of your pieces along a line to an empty neighbouring point. A player with only 3 pieces left on the board may fly to any empty point. Whenever your move puts three of your pieces in a row along a line (a mill), remove one opposing piece from the board; pieces in a mill are protected unless all opposing pieces are in mills. A player with fewer than 3 pieces (on the board and in hand), or with no legal move, loses. The game is drawn when the same position occurs for the third time, or after a limit of moves in a row (100 by default, both sides together) without a capture.',
    params: {
      pieces: 'Pieces per player',
      flying: 'Flying with 3 pieces left (1 = yes, 0 = no)',
      quiet_limit: 'Moves in a row without a capture (both sides together) that make a draw',
    },
    pieces: { man: 'piece' },
    actions: {
      place: 'Placing: put a piece from your hand on the empty point `cell`',
      move: 'Moving: move the piece on point `from` to the empty neighbouring point `to` (with 3 pieces left, to any empty point if flying is on)',
      remove: 'After making a mill: remove the opposing piece on point `cell` (not one in a mill, unless all of them are)',
    },
    presets: {
      chuan: '9 pieces, flying with 3 pieces left',
      'khong-bay': 'No flying: with 3 pieces left you still move only to a neighbouring point',
    },
  },
  reversi: {
    description:
      'A two-player game on a square board, 8×8 by default (rules paraphrased). Four discs start in the centre, two black on one diagonal and two white on the other; Black moves first. On your turn, place a disc of your colour on an empty square so that at least one straight, unbroken run of opposing discs lies between it and another disc of yours, horizontally, vertically or diagonally. Every run trapped this way, in any number of directions, is flipped to your colour. If you have no legal placement you pass; when neither player can move (usually when the board is full) the game ends and the player with more discs wins, equal counts are a draw.',
    params: { half: 'Half the board side (the board has 2 × half rows and columns)' },
    pieces: { disc: 'disc' },
    actions: { place: 'Place a disc on square `cell` (index = row × columns + column) and flip every trapped run of opposing discs' },
    presets: { chuan: '8×8 board', '6x6': '6×6 board, short game', '10x10': '10×10 board, long game' },
  },
  draughts: {
    description:
      'A two-player game on the 32 dark squares of an 8×8 board (English/American rules, paraphrased), usually called checkers. Each player has 12 men on the three dark rows nearest them; seat 0 (Black) moves first. Men move one square diagonally forward to an empty square. Capture by jumping diagonally over an adjacent opposing piece to the empty square just behind it; the jumped piece is removed. Capturing is compulsory: while a capture is available you may not make an ordinary move. If the piece that jumped can capture again it must go on (each jump is recorded as one move). A man reaching the far row is crowned a king and the turn ends at once. Kings move and capture one square diagonally in all four directions. A player with no pieces or no legal move on their turn loses. The game is drawn when the same position occurs for the third time, or after a limit of moves in a row (80 by default, 40 per side) without a capture or a man move.',
    params: { quiet_limit: 'Moves in a row (both sides together) without a capture or a man move that make a draw' },
    pieces: { man: 'man', king: 'king' },
    actions: {
      step: 'Move the piece on square `from` one square diagonally in direction `dir` (0 = down-right, 1 = down-left, 2 = up-left, 3 = up-right); only when no capture is available',
      jump: 'Jump the piece on square `from` diagonally in direction `dir` over an adjacent opposing piece to the empty square behind it, capturing it; during a multiple capture only the piece that just jumped may go on',
    },
  },
  'co-ganh': {
    description:
      'A Vietnamese folk game for two, also called co chem (rules paraphrased; this is one of many local versions). The board has 25 points in 5 rows × 5 columns; every point is joined to its neighbours along rows and columns, and points whose row plus column is even are also joined diagonally. Each player has 8 pieces: five on their own back row, two at the ends of the next row and one at the left end (seen from their side) of the middle row. On your turn, move one piece along a line to an empty neighbouring point. Carrying (ganh): if the point you reach lies exactly between two opposing pieces next to it on one line, both turn to your colour; one move may carry along several lines. Trapping (chet): after carrying, any group of opposing pieces joined along lines that has no empty neighbouring point turns to your colour as a whole. The mover’s own pieces never change colour. Opening (mo): if a move creates a new carrying point that the opponent can enter at once, the opponent must enter such a new point on the next turn; carrying points that were already there are optional. Leaving the opponent with no pieces wins. The game is drawn when the same position occurs for the third time, after a limit of moves in a row (100 by default, both sides together) without a colour change, or when the game reaches its total move limit (400 by default).',
    params: {
      must_open: 'Opening rule (1 = a newly opened carrying point must be entered, 0 = optional)',
      quiet_limit: 'Moves in a row without a colour change (both sides together) that make a draw',
      max_moves: 'Total moves in the game (both sides together) that make a draw',
    },
    pieces: { man: 'piece' },
    actions: {
      move: 'Move the piece on point `from` along a line in direction `dir` to the empty neighbouring point (0 = right, 1 = down, 2 = down-right, 3 = down-left, 4 = left, 5 = up, 6 = up-left, 7 = up-right), then carry and trap; in phase `forced` you must enter a point with `open` = 1',
    },
    presets: {
      chuan: 'Opening rule on: a newly opened carrying point must be entered',
      'khong-mo': 'No opening rule: you may always choose any move',
    },
  },
  oware: {
    description:
      'A two-player seed-sowing game of the mancala family, in the Abapa style of West Africa (rules paraphrased). Each player has a row of 6 houses on their side with 4 seeds each, 48 seeds in all; captured seeds are kept aside. On your turn, pick one of your houses that has seeds, take them all and sow them one by one into the following houses anticlockwise, around both rows; the house you took from is always skipped, so 12 or more seeds go more than once around and still leave it empty. If the last seed lands in an opposing house and brings it to exactly 2 or 3 seeds, capture that house, then look back at each previous house: as long as it is on the opponent’s side and holds 2 or 3 seeds, capture it too, and stop at the first that does not. A move that would capture every seed on the opponent’s side is legal but captures nothing (by default). Feeding: if the opponent has no seeds you must play a move that gives them some; if there is none, the game ends. The game also ends after a limit of moves in a row (100 by default, both sides together) without a capture. In both cases each player takes the seeds left on their own side. Reaching 25 seeds wins at once; 24 each is a draw.',
    params: {
      grand_slam: 'Capturing every opposing seed (0 = legal but takes nothing, 1 = allowed)',
      quiet_limit: 'Moves in a row without a capture (both sides together) that end the game, each side keeping its own seeds',
    },
    actions: {
      sow: 'Take all seeds from house `pit` on your side (0 = first house in sowing direction) and sow them; if the opponent has no seeds you must pick a house that reaches them',
    },
    presets: {
      chuan: 'Capturing everything is legal but takes nothing',
      'an-sach': 'Capturing all of the opponent’s seeds is allowed',
    },
  },
  breakthrough: {
    description:
      'A two-player game on an 8×8 board (rules paraphrased). Each player has 16 pieces filling the two rows nearest them; seat 0 (Black, at the top) moves first. On your turn, advance one piece one square towards the opponent, straight or diagonally, to an empty square. Pieces capture only by advancing diagonally onto an opposing piece; they cannot capture straight ahead and are blocked by a piece in front of them. Capturing is optional and takes one piece per move. Getting a piece to the far row, or capturing every opposing piece, wins. Pieces never move back, so the game always ends and there are no draws.',
    pieces: { man: 'piece' },
    actions: {
      move: 'Advance the piece on square `from` one square in direction `dir` (Black: 0 = down-left, 1 = straight down, 2 = down-right; White: 3 = up-right, 4 = straight up, 5 = up-left); moving diagonally onto an opposing piece captures it',
    },
  },
  'fox-and-hounds': {
    description:
      'An unequal two-player game on the 32 dark squares of an 8×8 board (rules paraphrased). Seat 0 has one fox on the bottom row and moves first; seat 1 has four hounds on the dark squares of the top row. Each turn, move one piece one square diagonally to an empty square: the fox in all four diagonal directions, hounds only downwards, never back. There is no capturing and no jumping. The fox wins by reaching the top row, or when the hounds are to move and none of them can. The hounds win when the fox is to move and is shut in. Hounds only advance, so the game always ends and there are no draws.',
    params: { fox_start: 'Starting square of the fox on the bottom row, counting dark squares from the left (0 to 3)' },
    pieces: { fox: 'fox', hound: 'hound' },
    actions: {
      move: 'Move the piece on square `from` to the empty diagonal neighbour in direction `dir` (0 = down-right, 1 = down-left, 2 = up-left, 3 = up-right); hounds may only use 0 and 1',
    },
  },
  alquerque: {
    description:
      'A two-player game on 25 points, 5 rows × 5 columns (rules paraphrased; old books leave gaps, so this is a reconstruction). Every point is joined to its neighbours along rows and columns, and points whose row plus column is even are also joined diagonally. Each player has 12 pieces: the two rows nearest them and the two points on the right (seen from their side) of the middle row; only the centre is empty. Seat 0 (Black) sits at the top and moves first. On your turn, move one piece along a line to an empty neighbouring point, in any direction, backwards included. Capture by jumping straight along a line over an adjacent opposing piece to the empty point just behind it. Capturing is compulsory: while a capture is available you may not make an ordinary move. If the piece that captured can capture again it must go on, and may change direction (each jump is recorded as one move). You may choose any piece and any direction; the longest chain is not required. A player who is to move with no pieces or no legal move loses. The game is drawn when the same position occurs for the third time, or after the set number of moves in a row (60 by default, both sides together) without a capture.',
    params: { quiet_limit: 'Moves in a row (both sides together) without a capture that make a draw' },
    pieces: { man: 'piece' },
    actions: {
      step: 'Move the piece on point `from` along a line in direction `dir` to the empty neighbouring point (0 = right, 1 = down, 2 = down-right, 3 = down-left, 4 = left, 5 = up, 6 = up-left, 7 = up-right); only when no capture is available',
      jump: 'Jump the piece on point `from` in direction `dir` over an adjacent opposing piece to the empty point behind it, capturing it; during a multiple capture only the piece that just jumped may go on',
    },
  },
  fanorona: {
    description:
      'A two-player game from Madagascar, in the popular Fanoron-Sivy form on 45 points, 5 rows × 9 columns (rules paraphrased). Every point is joined to its neighbours along rows and columns, and points whose row plus column is even are also joined diagonally. Each player has 22 pieces: the two rows nearest them, plus alternating pieces in the middle row, whose centre is empty. Seat 0 (White) sits at the bottom and moves first. Each step takes one piece along a line to an empty neighbouring point. Approach: step towards an opposing piece that stands just beyond the destination in the same direction. Withdrawal: step straight away from an opposing piece directly behind you on the same line. Either way you also take every opposing piece that follows without a gap on that line, up to an empty point, one of your own pieces or the edge. If one step allows both, choose one. If a capture is available you must capture. After capturing, the same piece may capture again or stop; when it goes on it may not return to a point it has stood on this turn (the starting point included) and may not move in the same direction as its last step. Capturing every opposing piece wins; a player who cannot move loses. The game is drawn when the same position occurs for the third time, or after the set number of moves in a row (60 by default, both sides together) without a capture.',
    params: { quiet_limit: 'Moves in a row (both sides together) without a capture that make a draw' },
    pieces: { man: 'piece' },
    actions: {
      step: 'Move the piece on point `from` along a line in direction `dir` to the empty neighbouring point, capturing nothing (0 = right, 1 = down, 2 = down-right, 3 = down-left, 4 = left, 5 = up, 6 = up-left, 7 = up-right); only when no capture is available',
      approach: 'Step in direction `dir` and capture the row of opposing pieces directly ahead of the destination',
      withdraw: 'Step in direction `dir` and capture the row of opposing pieces directly behind the starting point',
      stop: 'Stop capturing and end the turn',
    },
  },
  'fox-and-geese': {
    description:
      'An unequal hunt game on a cross of 33 points (rules paraphrased; this is one of many versions). The board sits in a frame of 7 rows × 7 columns without its four 2×2 corners; points are joined along rows and columns, with no diagonals. Seat 0 has 13 geese filling the top arm and the whole row of 7 points next to it, and moves first; seat 1 has one fox on the centre point. A goose moves to an empty neighbouring point, forwards (down) or sideways, never back, and never captures. The fox moves to an empty neighbouring point in any of the four directions, or jumps straight over an adjacent goose to the empty point just behind it and eats that goose; after eating it may jump again or stop. The fox is never forced to capture. The geese win when the fox is to move and cannot. The fox wins when fewer than 4 geese are left, because fewer than 4 cannot shut it in at any point, or when the geese are to move and none can. The game is drawn when the same position occurs for the third time, or after the set number of moves in a row (60 by default, both sides together) in which no goose advances or is eaten.',
    params: {
      geese_needed: 'Fewest geese that must remain on the board; with fewer, the fox wins',
      quiet_limit: 'Moves in a row (both sides together) in which no goose advances or is eaten that make a draw',
    },
    pieces: { goose: 'goose', fox: 'fox' },
    actions: {
      step: 'Move the piece on point `from` in direction `dir` to the empty neighbouring point (0 = right, 1 = down, 2 = left, 3 = up); geese may not use 3',
      jump: 'The fox on point `from` jumps in direction `dir` over an adjacent goose to the empty point behind it and eats it',
      stop: 'The fox stops eating and ends its turn',
    },
  },
  'bagh-chal': {
    description:
      'A hunt game from Nepal for two unequal sides (rules paraphrased). The board has 25 points in 5 rows × 5 columns; every point is joined to its neighbours along rows and columns, and points whose row plus column is even are also joined diagonally. Seat 1 has 4 tigers, already on the four corners; seat 0 has 20 goats off the board and moves first. While goats remain to be placed, each goat turn puts one on any empty point, and goats on the board may not move. Once all 20 are placed, each goat turn moves one goat along a line to an empty neighbouring point. Tigers move from their first turn: to an empty neighbouring point along a line, or straight along a line over exactly one adjacent goat to the empty point just behind it, eating that goat. A tiger jumps once per turn, never over a tiger, and is not forced to eat; goats never capture. The tigers win by eating 5 goats. The goats win when the tigers are to move and none of the four can; if the goats have no move on their turn they lose. Many places forbid returning to an earlier position once all goats are placed; here that is replaced by a draw when the same position occurs for the third time, or after the set number of moves in a row (100 by default, both sides together) in which no goat is placed or eaten.',
    params: {
      goats_to_win: 'Goats the tigers must eat to win',
      quiet_limit: 'Moves in a row (both sides together) in which no goat is placed or eaten that make a draw',
    },
    pieces: { goat: 'goat', tiger: 'tiger' },
    actions: {
      place: 'Place a goat from hand on empty point `cell`; only while goats remain in hand',
      step: 'Move the piece on point `from` along a line in direction `dir` to the empty neighbouring point (0 = right, 1 = down, 2 = down-right, 3 = down-left, 4 = left, 5 = up, 6 = up-left, 7 = up-right); goats only once none remain in hand',
      jump: 'The tiger on point `from` jumps in direction `dir` over an adjacent goat to the empty point behind it and eats it',
    },
  },
  tafl: {
    description:
      'A Norse game for two unequal sides on an 11×11 board (rules paraphrased; the original rules are lost, and this is a reconstruction close to the Fetlar rules). The centre square is the throne; only the king may stop on the throne and the four corners. Seat 1 (defenders) has the king on the throne and 12 pieces in a diamond around it; seat 0 (attackers) has 24 pieces in four groups at the middle of the edges and moves first. Every piece, the king included, moves in a straight line along a row or column over any number of empty squares, without jumping; ordinary pieces may pass over the empty throne but not stop there. Capture: move a piece next to an ordinary opposing piece whose far side, on the same row or column, holds one of your pieces (the king included), a corner or the empty throne, and it is taken; one move can take up to three pieces. Moving in between two opposing pieces is safe. The king is captured only when the attackers have just moved a piece next to him and all four sides are attackers, or three are attackers and the fourth is the empty throne; a king on the edge therefore cannot be captured. The defenders win when the king reaches a corner. The attackers win by capturing the king, or by full encirclement: from all remaining defenders, walking over empty squares and defenders along rows and columns, no path is left to the edge of the board. A player who cannot move loses. The game is drawn when the same position occurs for the third time, or after the set number of moves in a row (100 by default, both sides together) without a capture.',
    params: { quiet_limit: 'Moves in a row (both sides together) without a capture that make a draw' },
    pieces: { attacker: 'attacker', defender: 'defender', king: 'king' },
    actions: {
      move: 'Move the piece on square `from` in a straight line along a row or column to empty square `to`, then capture the opposing pieces it traps',
    },
  },
  nim: {
    description:
      'Two players take turns removing stones from several heaps (rules paraphrased). On your turn choose a heap that still has stones and take at least one, as many as you like, up to the whole heap; only one heap per turn. Normal play: whoever takes the last stone wins. Misère play: whoever takes the last stone loses. By default there are three heaps of 3, 5 and 7. There are no draws.',
    params: {
      heap1: 'Stones in heap 1 at the start (0 = no such heap)',
      heap2: 'Stones in heap 2 at the start (0 = no such heap)',
      heap3: 'Stones in heap 3 at the start (0 = no such heap)',
      heap4: 'Stones in heap 4 at the start (0 = no such heap)',
      heap5: 'Stones in heap 5 at the start (0 = no such heap)',
      misere: '1: misère play, whoever takes the last stone loses',
    },
    actions: { take: 'Take `count` stones from heap `heap` (numbered from 0)' },
    presets: {
      chuan: 'Three heaps of 3, 5, 7',
      nguoc: 'Misère: three heaps of 3, 5, 7',
      'bon-dong': 'Four heaps of 1, 3, 5, 7',
      'bon-dong-nguoc': 'Misère: four heaps of 1, 3, 5, 7',
    },
  },
  congkak: {
    description:
      'A two-player seed-sowing game from Southeast Asia, in the mancala family (rules paraphrased). Each player has a row of 7 holes and a store at the left end of that row; every hole starts with 7 seeds. On your turn take all the seeds from one of your holes and sow them one by one clockwise, including your own store but skipping your opponent’s. If the last seed lands in a hole that already has seeds, on either side, pick up that whole hole and keep sowing. If it lands in your store, choose another hole and move again. If it lands in an empty hole on your side, put it and every seed in the opposite hole into your store, and your turn ends (if the opposite hole is empty, only the last seed is stored). If it lands in an empty hole on the other side, your turn ends and the seed stays there. When one side has no seeds left in its holes, the remaining seeds go to the player on whose side they are and the game ends; the bigger store wins, equal stores are a draw. One game here is one round, and players alternate from the very first move.',
    params: { pits: 'Holes per side', seeds: 'Seeds in each hole at the start' },
    actions: {
      sow: 'Take every seed from your hole `pit` (0 = the first in sowing order) and sow, picking up and sowing on until the last seed lands in the store or an empty hole',
    },
    presets: { chuan: '7 holes, 7 seeds each', '4-hat': '7 holes, 4 seeds each (short game)', '5-ho': '5 holes, 5 seeds each (small board)' },
  },
  'snakes-and-ladders': {
    description:
      'A pure-luck race for 2 to 4 players (rules paraphrased, with this project’s own layout of snakes and ladders). The board has 100 squares numbered back and forth from the bottom; each player has one token, starting off the board. On your turn roll one die and advance that many squares. Stop at the foot of a ladder and climb to its top; stop on a snake’s head and slide to its tail. Tokens may share a square. Whoever reaches square 100 first wins. By default square 100 needs the exact number, and a roll that is too high leaves you where you are. Players choose nothing beyond rolling.',
    params: {
      overshoot: 'Rolling past square 100: 0 = still finishes, 1 = stay put, 2 = go to 100 and back by the surplus',
      six_again: '1: a 6 grants another roll',
    },
    pieces: { token: 'token' },
    actions: { roll: 'Roll the die and advance that many squares' },
    presets: {
      chuan: 'Square 100 needs the exact number; roll too much and stay put',
      'lui-lai': 'Rolling too much goes to 100 and back by the surplus',
      've-dich-tu-do': 'Reaching or passing square 100 wins',
      'gieo-them': 'A 6 rolls again; square 100 needs the exact number',
    },
  },
  'royal-game-of-ur': {
    description:
      'A two-player race on the ancient 20-square board (rules paraphrased from the popular reconstruction based on Irving Finkel’s work). Each player has 7 pieces, starting off the board. On your turn throw four tetrahedral dice, each giving 0 or 1, then move one piece by the total (0 to 4) or enter a new one. The route has 14 squares: 4 private, 8 shared in the middle row, then 2 private. You must move if you can; a 0 or no legal move loses the turn. You may not stop on your own piece. Stopping on an opposing piece in the shared row sends it off the board. Stopping on a rosette (squares 4, 8 and 14 of the route) grants another throw; a piece on the central rosette cannot be captured, so nobody can stop there. Leaving the board needs the exact number. Whoever takes every piece off first wins.',
    params: { pieces: 'Pieces per player', safe_center: '1: a piece on the central rosette cannot be captured' },
    pieces: { piece: 'piece' },
    actions: {
      roll: 'Throw the four dice',
      move: 'Move piece `piece` by the throw, or enter it if it is still off the board (only the lowest-numbered waiting piece)',
    },
    presets: {
      chuan: '7 pieces, the central rosette is safe',
      '4-quan': '4 pieces each (short game)',
      'khong-an-toan': '7 pieces, the central rosette gives no protection',
    },
  },
  'game-of-the-goose': {
    description:
      'A pure-luck race for 2 to 4 players along a 63-square spiral (rules paraphrased). On your turn roll two dice and advance by the total. Goose squares (5, 9, 14, 18, 23, 27, 32, 36, 41, 45, 50, 54, 59): move again by the same total. Square 6 (bridge): jump to 12. Square 19 (inn): miss 1 turn. Square 31 (well) and square 52 (prison): stuck until another token lands there, or free again after missing 3 turns, so the game always moves on. Square 42 (maze): go back to 30. Square 58 (skull): back to the start. A 9 rolled from the start goes to square 26 with a 6 and a 3, or to 53 with a 5 and a 4. If you stop on an occupied square, that token goes to the square you just left. You must reach 63 exactly: any surplus is counted backwards, and landing on a goose while going back moves you back again. Whoever reaches 63 first wins.',
    params: { trap_turns: 'Most turns missed in the well or prison when nobody takes your place' },
    pieces: { token: 'token' },
    actions: { roll: 'Roll two dice and move by the total' },
    presets: {
      chuan: 'Stuck in the well or prison until another token arrives, 3 turns at most',
      'bay-nhe': 'The well and prison cost only 1 turn',
    },
  },
  chess: {
    description:
      'A two-player game on an 8×8 board (rules paraphrased). Seat 0 is White, moves first and sits at the bottom. Each side has a king, a queen, two rooks, two bishops, two knights and eight pawns. On each turn move one piece in its own way; moving onto an opposing piece captures it. Only knights jump over other pieces. Pawns move one square forward (two from their starting row), capture diagonally forward, and must be promoted to a queen, rook, bishop or knight on the last row. A pawn that has just moved two squares may be captured en passant by an opposing pawn beside it, on the very next move only. A king and rook that have never moved may castle. A king attacked by an opposing piece is in check; you may not make a move that leaves your own king in check. In check with no legal move is checkmate and loses; no legal move without being in check is a draw. The game is also drawn automatically when: a position occurs for the third time (same side to move, same castling and en passant rights); a limit of moves in a row passes without a capture or a pawn move (100 by default, 50 per side); or both sides have only a king, a king with one bishop or knight, or kings with bishops all on one square colour. Simplified from tournament rules: threefold repetition and the 50-move rule apply at once, without a claim; other positions in which nobody can mate are not detected; there is no clock, resignation or draw by agreement.',
    params: { quiet_limit: 'Moves in a row (both sides together) without a capture or a pawn move that make a draw' },
    pieces: { king: 'king', queen: 'queen', rook: 'rook', bishop: 'bishop', knight: 'knight', pawn: 'pawn' },
    actions: {
      move: 'Move the piece on square `from` to square `to` in its own way, capturing an opposing piece there. A pawn reaching the last row uses `promote` instead',
      promote: 'Move the pawn on `from` to `to` on the last row (straight ahead or capturing) and turn it into piece `into`: 0 = queen, 1 = rook, 2 = bishop, 3 = knight',
      en_passant: 'Capture en passant: right after an opposing pawn moves two squares, the pawn on `from` moves diagonally to `to`, the square it passed over (variable `ep`), and captures it',
      castle: 'Castle: the king on `from` (never moved) goes two squares sideways to `to` and the rook on that side (never moved) jumps to its other side. The squares between them must be empty; the king may not be in check, cross or reach an attacked square',
    },
  },
  xiangqi: {
    description:
      'A two-player game on a board of 9 columns × 10 rows, with pieces on the intersections (rules paraphrased). Seat 0 is Red, moves first and sits at the bottom. The river lies between the two middle rows; the palace is the 3×3 area around each general. Each side has a general, two advisors, two elephants, two horses, two chariots, two cannons and five soldiers. On each turn move one piece in its own way; moving onto an opposing piece captures it. Generals and advisors stay in the palace, elephants do not cross the river, a horse can be blocked at the leg and an elephant at the eye, a cannon captures only over exactly one screen, and soldiers may move sideways only after crossing the river. You may not make a move that leaves your own general in check, including leaving the two generals facing each other on an open file. A player with no legal move on their turn loses, in check or not. The game is drawn when a position occurs for the third time, after a limit of moves in a row without a capture (120 by default, 60 per side), or when neither side has a chariot, horse, cannon or soldier left. Simplified from tournament rules: perpetual check and perpetual chase are not judged, so a side that keeps giving check until the third repetition gets a draw instead of losing or having to change its move.',
    params: { quiet_limit: 'Moves in a row (both sides together) without a capture that make a draw' },
    pieces: { general: 'general', advisor: 'advisor', elephant: 'elephant', horse: 'horse', chariot: 'chariot', cannon: 'cannon', soldier: 'soldier' },
    actions: { move: 'Move the piece on point `from` to point `to` in its own way, capturing an opposing piece there' },
  },
  shatranj: {
    description:
      'A two-player game on an 8×8 board, the forerunner of chess in Persia and the Arab world (rules paraphrased). Seat 0 is White, moves first and sits at the bottom. Each side has a king, one counsellor (firz), two elephants (alfil), two knights, two rooks and eight pawns; the kings stand on the same file. The king moves one square in any direction; the counsellor exactly one square diagonally; the elephant leaps exactly two squares diagonally, over any piece between; knights and rooks move as in chess; pawns move one square forward and capture one square diagonally forward. There is no double pawn step, en passant or castling. A pawn reaching the last row becomes a counsellor at once. Moving onto an opposing piece captures it; you may not make a move that leaves your own king attacked. A player with no legal move on their turn loses, in check or not. A side left with only its king loses (bare king), unless on the very next move that king captures the opponent’s last piece, which makes a draw. The game is also drawn when a position occurs for the third time, or after a limit of moves in a row without a capture or a pawn move (140 by default, 70 per side). Historical rules varied by region and period; the last two draws are our choice, so that every game ends.',
    params: { quiet_limit: 'Moves in a row (both sides together) without a capture or a pawn move that make a draw' },
    pieces: { king: 'king', firz: 'counsellor (firz)', rook: 'rook', alfil: 'elephant (alfil)', knight: 'knight', pawn: 'pawn' },
    actions: { move: 'Move the piece on square `from` to square `to` in its own way, capturing an opposing piece there. A pawn reaching the last row becomes a counsellor by itself' },
  },
  makruk: {
    description:
      'Thailand’s two-player checkmating game on an 8×8 board (rules paraphrased). Seat 0 is White, moves first and sits at the bottom. Each side has a king (khun), one met, two khons, two horses, two boats and eight pawns; pawns start on the third rank and each king faces the opposing met. The king moves one square in any direction; the met one square diagonally; the khon one square diagonally or straight forward; horses and boats move like chess knights and rooks; pawns move one square forward and capture one square diagonally forward. There is no double pawn step, en passant or castling. A pawn reaching its sixth rank becomes a met at once. You may not make a move that leaves your own king attacked. In check with no legal move is checkmate and loses; no legal move without being in check is a draw. Counting is automatic: when no pawns are left and both sides still have something besides the king, the side to move starts counting its own moves from 1, and passing 64 is a draw. When one side has only its king and no pawns are left, the count restarts on that side’s moves, the first number being the pieces on the board plus 1; passing the limit is a draw. The limit is chosen once, from the stronger side’s pieces when that count starts: two boats 8, one boat 16, two khons 22, two horses 32, one khon 44, anything else 64. The game is also drawn when only the two kings are left, when a position occurs for the third time, or after a limit of moves in a row without a capture or a pawn move (200 by default, 100 per side; our choice, so that every game ends). Unlike tournament rules, counting starts by itself without a claim, and cannot be stopped or restarted.',
    params: { quiet_limit: 'Moves in a row (both sides together) without a capture or a pawn move that make a draw' },
    pieces: { king: 'king (khun)', met: 'met', rook: 'boat (rook)', khon: 'khon', knight: 'horse', pawn: 'pawn' },
    actions: { move: 'Move the piece on square `from` to square `to` in its own way, capturing an opposing piece there. A pawn reaching its sixth rank becomes a met by itself' },
  },
};

export interface VariantTextEn {
  description?: string;
  /** `rule_text` của file `.ref.json`. */
  ruleText?: string;
  /** Mô tả hành động mà biến thể thêm vào, theo id. */
  actions?: Record<string, string>;
  /** Mô tả preset mà biến thể thêm vào, theo khoá. */
  presets?: Record<string, string>;
}

/** Văn bản tự do của từng spec-diff (`games/<game>/variants/<id>.json` và `.ref.json`), theo id biến thể. */
export const VARIANT_TEXT_EN: Record<string, VariantTextEn> = {
  'breakthrough-6x6': {
    description:
      'Like Breakthrough but on a 6×6 board: each player has 12 pieces filling the two rows nearest them. Moving, capturing and winning are the same; games are shorter.',
    ruleText:
      'Play as Breakthrough (advance one square straight or diagonally, capture only diagonally, win by reaching the opponent’s far row or capturing every piece) but on a board of 6 rows × 6 columns; each player has 12 pieces filling the two rows nearest them.',
  },
  'harvest-calm': {
    description:
      'Like Harvest but without storms: a 5 or a 6 is fish season (everyone gets fish for each pond, the roller gets 1 extra).',
    ruleText:
      'Play as Harvest but without the storm: a 6 counts the same as a 5, fish season — everyone gets as many fish as they have ponds and the roller gets 1 extra fish. Nobody loses rice or wood.',
  },
  'harvest-catchup': {
    description:
      'Like Harvest but compensating later players: on their first turn, before rolling, the player in seat k (counting from 0 in turn order) gets k fish. The first player gets nothing, the second 1 fish, the third 2, the fourth 3.',
    ruleText:
      'Play as Harvest with a catch-up rule for later players: on each player’s first turn, just before rolling, the k-th player (the first player is 0) gets k fish. From the second round on there is no more compensation.',
  },
  'ludo-first-home': {
    description:
      'Like Vietnamese Ludo, but whoever brings any one horse home first wins at once; there is no need to bring all horses home.',
    ruleText:
      'Play as Vietnamese Ludo, but you do not need all your horses home: the first player to get any one horse onto the home square wins at once.',
  },
  'ludo-no-capture': {
    description:
      'Like Vietnamese Ludo but without captures: a horse that stops on an opponent’s square shares it, and neither horse goes back to its yard. All other rules stay the same.',
    ruleText:
      'Play as Vietnamese Ludo without the capture rule: when a horse stops exactly on an opponent’s square (when moving or entering), the opponent’s horse is not sent back to its yard; the two horses share the square. All other rules stay the same.',
  },
  'ludo-retreat': {
    description:
      'Like Vietnamese Ludo, with one more option: on a roll of 1, instead of moving forward, a player may move a horse on the main loop (past its start square, not yet in the home column) back 1 square if that square is empty. Retreating does not capture and ends the turn.',
    ruleText:
      'Play as Vietnamese Ludo, with one more option on a roll of 1: instead of moving a horse forward 1 square, the player may move a horse on the shared loop (past its start square and not yet in the home column) back 1 square, as long as the square behind it is empty. Retreating does not capture and ends the turn.',
    actions: { retreat: 'Move a horse back 1 square on a roll of 1' },
  },
  'mnk-center-first': {
    description:
      'Like caro, but the first move of the game must be in the centre cell. Only for odd m and n (an even board has no centre cell, so the first player has no move and the game is drawn at once).',
    ruleText:
      'Play as caro with one extra rule: the first move of the game must go in the centre cell of the board. From the second move on, any empty cell may be used as usual. The rule only applies to boards with an odd number of rows and columns.',
  },
  'mnk-exact': {
    description:
      'Like caro, but only a line of exactly k pieces wins; a longer line (for example 6 pieces when k = 5) does not count.',
    ruleText:
      'Play as caro, but you win only with exactly k pieces in a row along a row, column or diagonal. If the piece just placed makes a line longer than k, it does not count as a win.',
  },
  'mnk-gravity': {
    description:
      'Like caro, but pieces fall under gravity: you may only place a piece in the bottom row or directly above an occupied cell. It plays like column-drop games (Connect Four style with m = 6, n = 7, k = 4).',
    ruleText:
      'Play as caro, but pieces fall under gravity: a piece may only go in the bottom row of the board, or in a cell directly above an occupied cell. Includes an extra preset with a 6-row × 7-column board and four in a row.',
    presets: { 'connect-4': '6×7 board, four in a row' },
  },
  'mnk-misere': {
    description: 'Like caro, but whoever makes k in a row first loses. If the board fills up with no line, the game is a draw.',
    ruleText:
      'Play as caro in reverse: whoever first makes k pieces in a row (row, column or diagonal) loses, and the opponent wins. If the board fills up with no line, the game is a draw.',
  },
  'mnk-no-diagonal': {
    description: 'Like caro, but only a line of k pieces along a row or a column wins; diagonals do not count.',
    ruleText:
      'Play as caro, but only lines along rows and columns count. Three (or k) in a row on a diagonal wins for nobody.',
  },
};
