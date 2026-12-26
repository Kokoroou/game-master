/** Bot của web: mỗi mức dùng một phiên bản, tên "<game> GM Bot <phiên bản>". Khớp `apps/web/src/engine/botNames.ts`. */

import { CONFIG_LEVELS, defaultVersion, RANDOM_VERSION } from "./botRegistry";

const LEVELS = ["Random", "Easy", "Medium", "Hard"] as const;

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
  alquerque: "Alquerque",
  fanorona: "Fanorona",
  "fox-and-geese": "Fox and Geese",
  "bagh-chal": "Bagh-chal",
  tafl: "Tafl",
  chess: "Chess",
  xiangqi: "Xiangqi",
  shatranj: "Shatranj",
  makruk: "Makruk",
  nim: "Nim",
  congkak: "Congkak",
  "snakes-and-ladders": "Snakes and Ladders",
  "royal-game-of-ur": "Royal Game of Ur",
  "game-of-the-goose": "Game of the Goose",
};

/** Phiên bản của một mức khi ván không ghi phiên bản. */
export function botVersion(gameId: string, level: number): string | undefined {
  if (level === 0) return RANDOM_VERSION;
  const name = CONFIG_LEVELS[level - 1];
  return name && defaultVersion(gameId, name);
}

/** Ví dụ "Chess GM Bot 1.1 (Easy)". */
export function botName(
  gameId: string,
  variant: { preset: string | null; params: Record<string, number> },
  level: number,
  version = botVersion(gameId, level),
): string {
  const { m, n, k } = variant.params;
  const tictactoe = gameId === "mnk" && (variant.preset === "tictactoe" || (m === 3 && n === 3 && k === 3));
  const game = tictactoe ? "TicTacToe" : (GAME_NAMES[gameId] ?? gameId);
  return `${game} GM Bot${version ? ` ${version}` : ""} (${LEVELS[level] ?? level})`;
}
