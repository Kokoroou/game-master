// Bảo đảm có gói WASM `crates/gm-wasm/pkg/web` (gitignored) trước khi check/test/build/dev.
// Build lại khi thiếu hoặc cũ hơn mã Rust. Cần Rust + target wasm32 + wasm-bindgen-cli (xem crates/gm-wasm/README.md).
// GM_WASM_SKIP_BUILD=1: không build, chỉ kiểm tra gói có tồn tại.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const wasm = join(root, 'crates/gm-wasm/pkg/web/gm_wasm_bg.wasm');

function newest(path) {
  if (!existsSync(path)) return 0;
  const st = statSync(path);
  if (!st.isDirectory()) return st.mtimeMs;
  return Math.max(0, ...readdirSync(path).map((n) => newest(join(path, n))));
}

const sources = ['Cargo.toml', 'Cargo.lock', 'crates/gm-core', 'crates/gm-bot', 'crates/gm-wasm/src', 'crates/gm-wasm/Cargo.toml', 'games'];
const have = existsSync(wasm);
const stale = have && Math.max(...sources.map((p) => newest(join(root, p)))) > statSync(wasm).mtimeMs;

if (process.env.GM_WASM_SKIP_BUILD === '1') {
  if (!have) {
    console.error('Thiếu crates/gm-wasm/pkg/web; chạy crates/gm-wasm/build.sh web');
    process.exit(1);
  }
} else if (!have || stale) {
  console.log(have ? 'gm-wasm cũ hơn mã Rust, build lại…' : 'Chưa có gói gm-wasm, đang build…');
  try {
    execFileSync('bash', [join(root, 'crates/gm-wasm/build.sh'), 'web'], { stdio: 'inherit' });
  } catch (e) {
    if (!have) {
      console.error('Không build được gm-wasm. Cần rustup target wasm32-unknown-unknown và wasm-bindgen-cli 0.2.130.');
      process.exit(1);
    }
    console.warn('Không build lại được gm-wasm, dùng gói cũ.');
  }
}
