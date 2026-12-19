#!/usr/bin/env bash
# Tái tạo gói WASM cục bộ. Cần: rustup target wasm32-unknown-unknown, wasm-bindgen-cli ĐÚNG phiên bản
# ghim trong Cargo.toml (0.2.130), tuỳ chọn wasm-opt (binaryen).
#   ./build.sh            build cả hai đích: web và bundler
#   ./build.sh web        chỉ build đích web (apps/web gọi qua scripts/ensure-wasm.mjs)
#   ./build.sh test       chạy wasm-bindgen-test trong Node
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT="crates/gm-wasm/pkg"   # được .gitignore

if [[ "${1:-}" == "test" ]]; then
  export CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUNNER=wasm-bindgen-test-runner
  exec cargo test -p gm-wasm --target wasm32-unknown-unknown --test wasm
fi

TARGETS=(web bundler)
if [[ "${1:-}" == "web" ]]; then TARGETS=(web); fi

cargo build -p gm-wasm --lib --target wasm32-unknown-unknown --profile wasm
WASM=target/wasm32-unknown-unknown/wasm/gm_wasm.wasm
for target in "${TARGETS[@]}"; do
  rm -rf "${OUT:?}/$target"
  wasm-bindgen "$WASM" --target "$target" --out-dir "$OUT/$target" --out-name gm_wasm
  if command -v wasm-opt >/dev/null; then
    # -O3: bot MCTS cần tốc độ hơn vài chục KB (xem README, mục Kích thước và tốc độ).
    wasm-opt -O3 --all-features \
      "$OUT/$target/gm_wasm_bg.wasm" -o "$OUT/$target/gm_wasm_bg.wasm"
  fi
done
for target in "${TARGETS[@]}"; do
  f="$OUT/$target/gm_wasm_bg.wasm"
  echo "$target: $(wc -c <"$f") byte, gzip $(gzip -9 -c "$f" | wc -c) byte"
done
