/**
 * Danh mục game của API v1 và của ván đã lưu (`src/notation.ts`): spec nhúng lúc build. Tách khỏi `src/engine/specs.ts`
 * vì thêm game ở đó làm `/api/games` nhận thêm game.
 */
import breakthrough from "../../../../../../games/breakthrough/spec.json";
import chess from "../../../../../../games/chess/spec.json";
import coGanh from "../../../../../../games/co-ganh/spec.json";
import congkak from "../../../../../../games/congkak/spec.json";
import dotsAndBoxes from "../../../../../../games/dots-and-boxes/spec.json";
import draughts from "../../../../../../games/draughts/spec.json";
import foxAndHounds from "../../../../../../games/fox-and-hounds/spec.json";
import gameOfTheGoose from "../../../../../../games/game-of-the-goose/spec.json";
import alquerque from "../../../../../../games/alquerque/spec.json";
import fanorona from "../../../../../../games/fanorona/spec.json";
import foxAndGeese from "../../../../../../games/fox-and-geese/spec.json";
import baghChal from "../../../../../../games/bagh-chal/spec.json";
import tafl from "../../../../../../games/tafl/spec.json";
import harvest from "../../../../../../games/harvest/spec.json";
import kalah from "../../../../../../games/kalah/spec.json";
import ludo from "../../../../../../games/ludo/spec.json";
import mnk from "../../../../../../games/mnk/spec.json";
import mnkGravity from "../../../../../../games/mnk/variants/mnk-gravity.json";
import nim from "../../../../../../games/nim/spec.json";
import nineMensMorris from "../../../../../../games/nine-mens-morris/spec.json";
import oAnQuan from "../../../../../../games/o-an-quan/spec.json";
import oware from "../../../../../../games/oware/spec.json";
import reversi from "../../../../../../games/reversi/spec.json";
import royalGameOfUr from "../../../../../../games/royal-game-of-ur/spec.json";
import snakesAndLadders from "../../../../../../games/snakes-and-ladders/spec.json";
import xiangqi from "../../../../../../games/xiangqi/spec.json";
import shatranj from "../../../../../../games/shatranj/spec.json";
import makruk from "../../../../../../games/makruk/spec.json";

/** Spec đầy đủ, hoặc biến thể cấu trúc (ADR 0006) dựng từ spec gốc và diff. */
export type SpecSource = object | { base: object; diff: object };

/**
 * Các bản luật của từng game, bản hiện hành đứng đầu. Khi sửa một spec, thêm bản cũ vào sau và giữ ít nhất 30 ngày để
 * phiên, transcript và ván đã lưu đang ghim nó còn dùng được (ADR 0013, mục 9).
 */
export const CATALOG: ReadonlyMap<string, readonly [SpecSource, ...SpecSource[]]> = new Map([
  ["mnk", [mnk]],
  ["mnk-gravity", [{ base: mnk, diff: mnkGravity }]],
  ["ludo", [ludo]],
  ["harvest", [harvest]],
  ["kalah", [kalah]],
  ["o-an-quan", [oAnQuan]],
  ["dots-and-boxes", [dotsAndBoxes]],
  ["nine-mens-morris", [nineMensMorris]],
  ["reversi", [reversi]],
  ["draughts", [draughts]],
  ["co-ganh", [coGanh]],
  ["oware", [oware]],
  ["breakthrough", [breakthrough]],
  ["fox-and-hounds", [foxAndHounds]],
  ["alquerque", [alquerque]],
  ["fanorona", [fanorona]],
  ["fox-and-geese", [foxAndGeese]],
  ["bagh-chal", [baghChal]],
  ["tafl", [tafl]],
  ["chess", [chess]],
  ["xiangqi", [xiangqi]],
  ["shatranj", [shatranj]],
  ["makruk", [makruk]],
  ["nim", [nim]],
  ["congkak", [congkak]],
  ["snakes-and-ladders", [snakesAndLadders]],
  ["royal-game-of-ur", [royalGameOfUr]],
  ["game-of-the-goose", [gameOfTheGoose]],
] satisfies [string, [SpecSource]][]);
