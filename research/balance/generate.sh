#!/usr/bin/env bash
# Sinh lại toàn bộ báo cáo cân bằng (JSON + Markdown) trong docs/research/balance.
# Chạy từ bất kỳ đâu: bash research/balance/generate.sh
# Kết quả tất định theo seed (không phụ thuộc số luồng). Mất vài phút trên máy 4 lõi.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/docs/research/balance"
SEED=20261219
cd "$ROOT"
cargo build --release -p gm-cli
GM="$ROOT/target/release/gm"

# run <tên file> <game> <preset> <số người> <ván ngẫu nhiên> <ván kỹ năng> <bot kỹ năng>
run() {
  local name="$1" game="$2" preset="$3" players="$4" games="$5" skill_games="$6" skill_bot="$7"
  echo ">> $name"
  "$GM" report --game "$game" --preset "$preset" --players "$players" \
    --games "$games" --skill-games "$skill_games" --skill-bot "$skill_bot" \
    --seed "$SEED" --format both --out "$OUT/$name"
}

#    tên                   game  preset               người  ván   kỹ năng  bot
run mnk-tictactoe          mnk   tictactoe            2      5000  500      medium
run mnk-gomoku-freestyle   mnk   gomoku-freestyle     2      2000  100      easy
run mnk-caro-19            mnk   caro-19              2      2000  60       easy
run ludo-dan-gian-2        ludo  dan-gian             2      3000  100     easy
run ludo-dan-gian-3        ludo  dan-gian             3      3000  100     easy
run ludo-dan-gian-4        ludo  dan-gian             4      3000  100     easy
run ludo-nhay-qua-o-an-toan-4 ludo nhay-qua-o-an-toan 4      3000  100     easy
run ludo-nhanh-2-ngua-2    ludo  nhanh-2-ngua         2      3000  100     easy
run harvest-chuan-2        harvest chuan              2      3000  200     easy
run harvest-chuan-3        harvest chuan              3      3000  200     easy
run harvest-chuan-4        harvest chuan              4      3000  200     easy

# Điểm Elo của bot chỉ dành cho admin, không công bố.
python3 "$ROOT/research/balance/strip_elo.py"
