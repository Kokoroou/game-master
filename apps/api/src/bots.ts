/** Bot của web: mỗi mức là một phiên bản, tên "<game> GM Bot <phiên bản>". Khớp `apps/web/src/engine/botNames.ts`. */

const LEVELS = ["Random", "Easy", "Medium", "Hard"] as const;
/** Phiên bản của từng mức khi ván không ghi phiên bản. */
const VERSIONS = ["1.0", "1.1", "1.2", "1.3"] as const;

const GAME_NAMES: Record<string, string> = {
  mnk: "Gomoku",
  "mnk-gravity": "Gravity Four",
  ludo: "Ludo",
  harvest: "Harvest",
  kalah: "Kalah",
  "o-an-quan": "O An Quan",
  "dots-and-boxes": "Dots and Boxes",
  "nine-mens-morris": "Nine Men's Morris",
  reversi: "Reversi",
  draughts: "Checkers",
  "co-ganh": "Co Ganh",
  oware: "Oware",
  breakthrough: "Breakthrough",
  "fox-and-hounds": "Fox and Hounds",
  chess: "Chess",
  xiangqi: "Xiangqi",
};

export function botVersion(level: number): string | undefined {
  return VERSIONS[level];
}

/** Ví dụ "Chess GM Bot 1.1 (Easy)". */
export function botName(
  gameId: string,
  variant: { preset: string | null; params: Record<string, number> },
  level: number,
  version = botVersion(level),
): string {
  const { m, n, k } = variant.params;
  const tictactoe = gameId === "mnk" && (variant.preset === "tictactoe" || (m === 3 && n === 3 && k === 3));
  const game = tictactoe ? "TicTacToe" : (GAME_NAMES[gameId] ?? gameId);
  return `${game} GM Bot${version ? ` ${version}` : ""} (${LEVELS[level] ?? level})`;
}
