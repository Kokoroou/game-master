// Đo CPU mỗi nước của từng bot đã đăng ký trong gói WASM, để biết bot nào API chạy được trong giới hạn 10 ms CPU mỗi
// request của Worker gói miễn phí (ADR 0020). Ghi `games/api-bots.json`. Chạy lại khi đổi engine, bot hoặc luật:
//   bash crates/gm-wasm/build.sh web && node apps/api/scripts/measure-api-bots.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const pkg = join(root, "crates/gm-wasm/pkg/web");
const wasm = await import(join(pkg, "gm_wasm.js"));
wasm.initSync({ module: readFileSync(join(pkg, "gm_wasm_bg.wasm")) });

const json = (p) => readFileSync(join(root, p), "utf8");
const registry = JSON.parse(json("games/bots.json"));
/** Số ván đo mỗi bot và số nước tối đa mỗi ván. */
const GAMES = 3;
const PLIES = 80;
/** Gặp một nước lâu hơn chừng này thì thôi đo: chắc chắn quá ngân sách. */
const GIVE_UP_MS = 60;

function specOf(id) {
  if (id !== "mnk-gravity") return json(`games/${id}/spec.json`);
  return wasm.applyDiff(json("games/mnk/spec.json"), json("games/mnk/variants/mnk-gravity.json"));
}

/** RNG nhỏ, tất định, chỉ để chọn nước khi dựng thế cờ đo. */
function rng(seed) {
  let x = seed * 2654435761 >>> 0 || 1;
  return (n) => {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return x % n;
  };
}

function measure(game, players, bot) {
  const times = [];
  for (let g = 0; g < GAMES; g++) {
    const pick = rng(g + 1);
    let state = game.newGame("0", players);
    for (let ply = 0; ply < PLIES; ply++) {
      if (game.isTerminal(state)) break;
      const legal = JSON.parse(game.legalMoves(state));
      if (legal.length > 1) {
        const at = performance.now();
        game.botSearch(state, bot, String(ply));
        const ms = performance.now() - at;
        times.push(ms);
        if (ms > GIVE_UP_MS) return { p90: ms, max: ms };
      }
      state = game.apply(state, JSON.stringify(legal[pick(legal.length)]));
    }
  }
  times.sort((a, b) => a - b);
  if (times.length === 0) return { p90: 0, max: 0 };
  return { p90: times[Math.min(times.length - 1, Math.floor(times.length * 0.9))], max: times.at(-1) };
}

const round = (ms) => Math.round(ms * 100) / 100;
const out = {};
for (const id of [...new Set(registry.games.map((g) => g.game))]) {
  const spec = JSON.parse(specOf(id === "mnk-gravity" || !id.startsWith("mnk-") ? id : "mnk"));
  // API chỉ nhận game không có may rủi; thang chỉ để đánh giá (mnk-exact…) không phải game của API.
  if ((id.startsWith("mnk-") && id !== "mnk-gravity") || (spec.chance?.length ?? 0) > 0) continue;
  const game = wasm.WasmGame.fromSpec(specOf(id), "{}");
  const cells = JSON.parse(game.newGame("0", spec.players.min)).board.cells.length;
  const bots = {};
  for (const { bot } of registry.games.find((g) => g.game === id).bots) {
    if (bot === "random") continue;
    measure(game, spec.players.min, bot); // làm nóng, không lấy số
    const { p90 } = measure(game, spec.players.min, bot);
    bots[bot] = round(p90);
    process.stderr.write(`${id} ${bot} p90=${round(p90)}ms\n`);
  }
  out[id] = { cells, bots };
}
writeFileSync(join(root, "games/api-bots.json"), `${JSON.stringify(out, null, 1)}\n`);
