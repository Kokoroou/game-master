// Bảo đảm gói WASM của engine (crates/gm-wasm/pkg/bundler) tồn tại và mới hơn mã Rust trước khi check/test/build.
// Thiếu hoặc cũ → chạy crates/gm-wasm/build.sh (cần rustup target wasm32-unknown-unknown và wasm-bindgen-cli đúng bản
// ghim trong Cargo.toml). Đặt GM_WASM_SKIP_BUILD=1 để bỏ qua (khi gói đã được build ở bước khác).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const artifact = join(root, "crates/gm-wasm/pkg/bundler/gm_wasm_bg.wasm");

function newestMtime(path) {
  if (!existsSync(path)) return 0;
  const st = statSync(path);
  if (!st.isDirectory()) return st.mtimeMs;
  let max = 0;
  for (const name of readdirSync(path)) max = Math.max(max, newestMtime(join(path, name)));
  return max;
}

if (process.env.GM_WASM_SKIP_BUILD === "1") {
  if (!existsSync(artifact)) {
    console.error(`GM_WASM_SKIP_BUILD=1 nhưng chưa có ${artifact}`);
    process.exit(1);
  }
  process.exit(0);
}

const sources = ["crates/gm-core/src", "crates/gm-core/Cargo.toml", "crates/gm-bot/src", "crates/gm-bot/Cargo.toml", "crates/gm-wasm/src", "crates/gm-wasm/Cargo.toml", "Cargo.toml", "Cargo.lock"];
const built = existsSync(artifact) ? statSync(artifact).mtimeMs : 0;
const newest = Math.max(...sources.map((s) => newestMtime(join(root, s))));
if (built > 0 && built >= newest) process.exit(0);

console.log(built === 0 ? "Chưa có gói WASM, đang build…" : "Mã Rust mới hơn gói WASM, đang build lại…");
execFileSync("bash", [join(root, "crates/gm-wasm/build.sh")], { stdio: "inherit" });
