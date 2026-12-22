import * as glue from "../../../../crates/gm-wasm/pkg/bundler/gm_wasm_bg.js";
import wasmUrl from "../../../../crates/gm-wasm/pkg/bundler/gm_wasm_bg.wasm?inline";
import { CATALOG } from "../../src/v1/adapters/wasm/catalog";
import { wasmEngine } from "../../src/v1/adapters/wasm/engine";
import { randomSuggester } from "../../src/v1/core/random-suggester";
import { webRandom } from "../../src/v1/core/web";
import { contractSuite } from "./contract";
import { memoryStores } from "./memory";

const bytes = Uint8Array.from(atob(wasmUrl.slice(wasmUrl.indexOf(",") + 1)), (c) => c.charCodeAt(0));
const { instance } = (await WebAssembly.instantiate(bytes, {
  "./gm_wasm_bg.js": glue as unknown as WebAssembly.ModuleImports,
})) as unknown as { instance: WebAssembly.Instance };
glue.__wbg_set_wasm(instance.exports);
(instance.exports.__wbindgen_start as () => void)();

const engine = wasmEngine({ ...glue, fromSpec: (spec, variant) => glue.WasmGame.fromSpec(spec, variant) }, CATALOG);

contractSuite("Node, kho trong bộ nhớ", async (clock) => {
  const { owners, day, ...stores } = memoryStores();
  return {
    ports: { ...stores, engine, clock, random: webRandom, suggester: randomSuggester(webRandom) },
    async addKey(userId, keyHash) {
      owners.set(keyHash, { userId, locked: false });
    },
    async lock(userId) {
      for (const o of owners.values()) if (o.userId === userId) o.locked = true;
    },
    async setUsage(userId, d, calls, credits) {
      Object.assign(day(userId, d), { calls, credits });
    },
  };
});
