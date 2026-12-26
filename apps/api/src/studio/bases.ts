/** Game có sẵn trong repo làm gốc cho "biến thể": spec nhúng lúc build từ `games/<id>/spec.json`. */
import breakthrough from "../../../../games/breakthrough/spec.json";
import chess from "../../../../games/chess/spec.json";
import coGanh from "../../../../games/co-ganh/spec.json";
import congkak from "../../../../games/congkak/spec.json";
import dotsAndBoxes from "../../../../games/dots-and-boxes/spec.json";
import draughts from "../../../../games/draughts/spec.json";
import foxAndHounds from "../../../../games/fox-and-hounds/spec.json";
import gameOfTheGoose from "../../../../games/game-of-the-goose/spec.json";
import alquerque from "../../../../games/alquerque/spec.json";
import fanorona from "../../../../games/fanorona/spec.json";
import foxAndGeese from "../../../../games/fox-and-geese/spec.json";
import baghChal from "../../../../games/bagh-chal/spec.json";
import tafl from "../../../../games/tafl/spec.json";
import harvest from "../../../../games/harvest/spec.json";
import kalah from "../../../../games/kalah/spec.json";
import ludo from "../../../../games/ludo/spec.json";
import mnk from "../../../../games/mnk/spec.json";
import nim from "../../../../games/nim/spec.json";
import nineMensMorris from "../../../../games/nine-mens-morris/spec.json";
import oAnQuan from "../../../../games/o-an-quan/spec.json";
import oware from "../../../../games/oware/spec.json";
import reversi from "../../../../games/reversi/spec.json";
import royalGameOfUr from "../../../../games/royal-game-of-ur/spec.json";
import snakesAndLadders from "../../../../games/snakes-and-ladders/spec.json";
import xiangqi from "../../../../games/xiangqi/spec.json";
import shatranj from "../../../../games/shatranj/spec.json";
import makruk from "../../../../games/makruk/spec.json";

const SPECS = [mnk, chess, xiangqi, shatranj, makruk, draughts, reversi, breakthrough, coGanh, nineMensMorris, foxAndHounds, alquerque, fanorona, foxAndGeese, baghChal, tafl, dotsAndBoxes, kalah, oware, oAnQuan, ludo, harvest, nim, congkak, snakesAndLadders, royalGameOfUr, gameOfTheGoose];

export const BASES: ReadonlyMap<string, { id: string; name: string; spec: Record<string, unknown> }> = new Map(
  SPECS.map((s) => [s.id, { id: s.id, name: s.name, spec: s as unknown as Record<string, unknown> }]),
);

/** Spec gọn cho lời nhắc: bỏ phần chữ mô tả để đỡ token. Đường dẫn của diff không đổi. */
export function compact(spec: unknown): string {
  return JSON.stringify(spec, (key, value: unknown) => (key === "description" || key === "relation_note" ? undefined : value));
}
