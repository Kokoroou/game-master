/** Gắn `core` vào Worker: D1 cho các kho, engine WASM do Wrangler nạp. */
import { apiBots, loadApiBotConfig, runnableBot } from "../../../admin/apiBotConfig";
import { errorCode, recordError } from "../../../admin/errorLog";
import {
  wasmApplyDiff,
  wasmFromSpec,
  wasmNotationDecode,
  wasmNotationEncodeMoves,
  wasmNotationHeader,
} from "../../../engine/wasm";
import { createV1App } from "../../core/app";
import { DAY_MS, USAGE_KEEP_DAYS } from "../../core/limits";
import { botSuggester, type BotResolver } from "../../core/suggester";
import { webClock, webRandom } from "../../core/web";
import type { Clock, Ports } from "../../ports";
import { CATALOG } from "../wasm/catalog";
import { wasmEngine } from "../wasm/engine";
import { d1KeyStore, d1SessionStore, d1UsageStore } from "./stores";

// Dùng chung trong isolate để giữ cache game đã biên dịch.
const engine = wasmEngine(
  {
    fromSpec: wasmFromSpec,
    applyDiff: wasmApplyDiff,
    notationHeader: wasmNotationHeader,
    notationDecode: wasmNotationDecode,
    notationEncodeMoves: wasmNotationEncodeMoves,
  },
  CATALOG,
);

/** Bản admin đã chọn cho game, nếu còn chạy được trên bàn này. Chỉ `realtime` có bot (ADR 0020). */
const configuredBot = (db: D1Database): BotResolver => async (gameId, cells, tier) => {
  if (tier !== "realtime") return null;
  const { config } = await loadApiBotConfig(db);
  const version = config.games[gameId]?.realtime;
  return version ? runnableBot(gameId, version, cells) : null;
};

export function cloudflarePorts(db: D1Database, clock: Clock = webClock): Ports {
  return {
    sessions: d1SessionStore(db),
    keys: d1KeyStore(db),
    usage: d1UsageStore(db),
    engine,
    suggester: botSuggester(webRandom, configuredBot(db), {
      list: (gameId) => apiBots(gameId).map(({ version, bot, runs }) => ({ version, bot, available: runs })),
      find: runnableBot,
    }),
    clock,
    random: webRandom,
    reportError: (route, error) => recordError(db, { source: "http", route, code: errorCode(error), status: 500 }),
  };
}

const apps = new WeakMap<D1Database, ReturnType<typeof createV1App>>();

export function handleV1(request: Request, db: D1Database): Response | Promise<Response> {
  let app = apps.get(db);
  if (!app) apps.set(db, (app = createV1App(cloudflarePorts(db))));
  return app.fetch(request);
}

/** Cron: xoá phiên hết hạn và bộ đếm hạn mức cũ. */
export async function purgeV1(db: D1Database, now = Date.now()): Promise<{ apiSessions: number; apiUsage: number }> {
  return {
    apiSessions: await d1SessionStore(db).purge(now),
    apiUsage: await d1UsageStore(db).purge(Math.floor(now / DAY_MS) - USAGE_KEEP_DAYS),
  };
}
