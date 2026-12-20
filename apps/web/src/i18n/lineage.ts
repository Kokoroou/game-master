/**
 * Song ngữ cho sơ đồ phả hệ (`/guide/tree`, `/en/guide/tree`).
 *
 * - `lineageUi`: chuỗi giao diện (trang, chú giải, panel, câu tự sinh mô tả luật và khác biệt).
 * - `NODE_NAMES`: tên hiển thị theo id nút trong `games/lineage.json`. `vi` chỉ ghi khi cần tên thân thiện hơn tên
 *   trong dữ liệu; `en` là bản dịch. Thiếu bản dịch thì giữ tên tiếng Việt (đánh dấu `lang="vi"`).
 * - `NODE_NOTES_EN`, `SPEC_TEXT_EN`, `VARIANT_TEXT_EN`: bản dịch văn bản tự do lấy từ `games/` (ghi chú, mô tả luật,
 *   `rule_text`, nhãn tham số, tên hành động, mô tả preset). Dữ liệu gốc trong `games/` chỉ có tiếng Việt.
 */
import { defineDict, type Locale } from './index';

export const lineageUi = defineDict({
  vi: {
    page: {
      title: 'Phả hệ game · Hướng dẫn',
      description: 'Sơ đồ quan hệ giữa các game đang host: game nào là biến thể của game nào, khác nhau ở luật nào.',
      breadcrumb: 'Đường dẫn',
      guide: 'Hướng dẫn',
      heading: 'Phả hệ game',
      intro:
        'Mỗi biến thể là cùng một bộ luật gốc với vài tham số hoặc luật được đổi; game kết hợp lấy luật từ nhiều game. Engine đọc cả hai dạng từ dữ liệu, không cần viết mã riêng cho từng game.',
      derived:
        'Sơ đồ đang được suy từ các bộ luật có sẵn: mỗi bộ luật là một game gốc, mỗi cấu hình dựng sẵn là một biến thể.',
    },
    tree: {
      legend: 'Chú giải',
      legendGame: 'game có luật đầy đủ',
      legendVariant: 'biến thể luật',
      legendPreset: 'cấu hình dựng sẵn',
      legendFamily: 'họ game, game lịch sử',
      legendCombines: 'kết hợp từ',
      legendPlayable: 'chơi được trên web',
      legendNotPlayable: 'chưa chơi được',
      caption:
        'Gốc ở trên, biến thể ở dưới. Bấm “Mở rộng” để xem các biến thể của một họ game. Bấm vào một game để xem luật, bấm vào đường nối để xem hai game khác nhau ở đâu.',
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
      expand: 'Mở rộng',
      collapse: 'Thu gọn',
      hiddenVariant: '{n} biến thể',
      hiddenVariants: '{n} biến thể',
      hiddenPreset: '{n} cấu hình',
      hiddenPresets: '{n} cấu hình',
      hiddenOther: '{n} mục',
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
    },
    detail: {
      kind: { game: 'Game', root: 'Game gốc', variant: 'Biến thể luật', preset: 'Cấu hình dựng sẵn', family: 'Họ game' },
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
      intro:
        'Each variant is the same base rule set with a few parameters or rules changed; a combined game takes rules from several games. The engine reads both kinds from data, with no game-specific code.',
      derived:
        'This tree is derived from the available rule sets: each rule set is a root game, and each preset is a variant.',
    },
    tree: {
      legend: 'Legend',
      legendGame: 'game with full rules',
      legendVariant: 'rule variant',
      legendPreset: 'preset',
      legendFamily: 'game family, historical game',
      legendCombines: 'combines',
      legendPlayable: 'playable on the web',
      legendNotPlayable: 'not playable yet',
      caption:
        'Roots at the top, variants below. Press “Expand” to see the variants in a game family. Click a game to see its rules; click a connecting line to see how two games differ.',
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
      expand: 'Expand',
      collapse: 'Collapse',
      hiddenVariant: '{n} variant',
      hiddenVariants: '{n} variants',
      hiddenPreset: '{n} preset',
      hiddenPresets: '{n} presets',
      hiddenOther: '{n} more',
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
    },
    detail: {
      kind: { game: 'Game', root: 'Root game', variant: 'Rule variant', preset: 'Preset', family: 'Game family' },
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
  harvest: { en: 'Harvest' },
  'harvest-calm': { en: 'Harvest without storms' },
  'harvest-catchup': { en: 'Harvest with catch-up' },
  'harvest/chuan': { en: 'Standard: 10 points, 30 rounds, 3 actions per turn' },
  'harvest/dai': { en: 'Long game: 15 points, up to 6 buildings of each type' },
  'harvest/nhanh': { en: 'Quick game: 7 points, trade 2 for 1' },
  ludo: { en: 'Vietnamese Ludo' },
  'ludo-classic': { en: 'Ludo' },
  'ludo-first-home': { en: 'Ludo: first horse home wins' },
  'ludo-no-capture': { en: 'Ludo without captures' },
  'ludo-retreat': { en: 'Ludo with one-step retreat' },
  'ludo/dan-gian': { en: 'Original rules: enter on a 6, no jumping, exact roll to finish' },
  'ludo/nhanh-2-ngua': { en: 'Two horses each, short game' },
  'ludo/nhay-qua-o-an-toan': { en: 'Jump over horses, safe squares, extra roll on capture' },
  'ludo/ra-quan-1-6': { en: 'Like the original, but a 1 or a 6 brings a horse out' },
  'ludo/ve-dich-tu-do': { en: 'Like the original, but overshooting still reaches home' },
  mnk: { vi: 'Cờ caro', en: 'Caro (Gomoku)' },
  'mnk-center-first': { en: 'Caro: centre opening' },
  'mnk-exact': { en: 'Caro: exactly k in a row' },
  'mnk-gravity': { en: 'Gravity caro (drop pieces)' },
  'mnk-misere': { en: 'Misère caro (a line loses)' },
  'mnk-no-diagonal': { en: 'Caro: rows and columns only' },
  'mnk/caro-19': { en: 'Caro 19×19, five or more in a row' },
  'mnk/gomoku-freestyle': { en: 'Freestyle gomoku 15×15, five or more in a row' },
  'mnk/tictactoe': { en: 'Tic-tac-toe 3×3, three in a row' },
  'n-in-a-row': { en: 'N-in-a-row games' },
  pachisi: { en: 'Pachisi / Chaupar' },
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
      've-dich-tu-do': 'Like the original, but overshooting still reaches home',
      'ra-quan-1-6': 'Like the original, but a 1 or a 6 brings a horse out',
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
