#!/usr/bin/env bash
# Mô phỏng hàng loạt để đo cân bằng và Elo (Kaggle CPU hoặc máy cá nhân).
#
#   bash research/kaggle/run_batch.sh <thư-mục-kết-quả> [quick|full]
#
# quick: kiểm tra pipeline (~3 phút trên 4 lõi). full: đợt đo thật (ước 2–3 giờ trên 4 lõi, ví dụ Kaggle CPU).
# Kết quả tất định theo seed, không phụ thuộc số luồng: chạy lại ở đâu cũng ra cùng số.
# Mỗi việc có giới hạn thời gian riêng (JOB_TIMEOUT giây) để cả đợt nằm trong phiên 12 giờ của Kaggle;
# việc bị cắt được ghi vào jobs.tsv với trạng thái "timeout" và bỏ qua.
set -uo pipefail

OUT="${1:?thư mục kết quả}"
PROFILE="${2:-quick}"
SEED=20261219
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
mkdir -p "$OUT/reports" "$OUT/sims"
cd "$ROOT"

cargo build --release -p gm-cli || exit 1
GM="$ROOT/target/release/gm"
"$GM" --version > "$OUT/gm-version.txt"
git rev-parse HEAD > "$OUT/commit.txt" 2>/dev/null || echo "unknown" > "$OUT/commit.txt"
nproc > "$OUT/cpus.txt"

if [ "$PROFILE" = "full" ]; then
  R_GAMES=20000; S_GAMES=1000; SELF_GAMES=4000; HARD_GAMES=1000; JOB_TIMEOUT=5400
else
  R_GAMES=500; S_GAMES=40; SELF_GAMES=60; HARD_GAMES=10; JOB_TIMEOUT=300
fi

printf "job\tstatus\tseconds\n" > "$OUT/jobs.tsv"

# job <tên> <lệnh...>: chạy có giới hạn thời gian, ghi trạng thái và thời gian.
job() {
  local name="$1"; shift
  local t0=$SECONDS status=ok
  echo ">> $name"
  timeout "$JOB_TIMEOUT" "$@" || status=$([ $? -eq 124 ] && echo timeout || echo error)
  printf "%s\t%s\t%s\n" "$name" "$status" "$((SECONDS - t0))" >> "$OUT/jobs.tsv"
}

# 1. Báo cáo cân bằng v0 (bot ngẫu nhiên + mcts:100) cho game gốc và 10 biến thể cấu trúc.
report() { # report <tên> <game> <số người> [--preset P | --param k=v ...]
  local name="$1" game="$2" players="$3"; shift 3
  job "report-$name" "$GM" report --game "$game" --players "$players" "$@" \
    --games "$R_GAMES" --skill-games "$S_GAMES" --skill-bot easy --seed "$SEED" \
    --out "$OUT/reports/$name"
}
report harvest-2            harvest          2 --preset chuan
report harvest-3            harvest          3 --preset chuan
report harvest-4            harvest          4 --preset chuan
report harvest-catchup-2    harvest-catchup  2
report harvest-catchup-4    harvest-catchup  4
report harvest-calm-2       harvest-calm     2
report mnk-tictactoe        mnk              2 --preset tictactoe
report mnk-exact-ttt        mnk-exact        2 --preset tictactoe
report mnk-misere-ttt       mnk-misere       2 --preset tictactoe
report mnk-no-diagonal-ttt  mnk-no-diagonal  2 --preset tictactoe
report mnk-center-first-ttt mnk-center-first 2 --preset tictactoe
report mnk-gravity-c4       mnk-gravity      2 --preset connect-4
report ludo-2               ludo             2 --preset dan-gian
report ludo-no-capture-2    ludo-no-capture  2
report ludo-first-home-2    ludo-first-home  2
report ludo-retreat-2       ludo-retreat     2

# 2. Lợi thế đi trước khi chơi có kỹ năng: bot giống nhau ở mọi ghế, ghế cố định.
selfplay() { # selfplay <tên> <game> <số người> <bot> <số ván> [tuỳ chọn thêm]
  local name="$1" game="$2" players="$3" bot="$4" games="$5"; shift 5
  job "self-$name" sh -c "\"$GM\" sim --game $game --players $players --bots $bot --no-rotate \
    --games $games --seed $SEED --json $* > \"$OUT/sims/self-$name.json\""
}
selfplay harvest-2-easy          harvest          2 easy   "$SELF_GAMES"
selfplay harvest-3-easy          harvest          3 easy   "$SELF_GAMES"
selfplay harvest-4-easy          harvest          4 easy   "$SELF_GAMES"
selfplay harvest-2-medium        harvest          2 medium "$((SELF_GAMES / 4))"
selfplay harvest-catchup-2-easy  harvest-catchup  2 easy   "$SELF_GAMES"
selfplay harvest-catchup-3-easy  harvest-catchup  3 easy   "$SELF_GAMES"
selfplay harvest-catchup-4-easy  harvest-catchup  4 easy   "$SELF_GAMES"
selfplay harvest-catchup-2-medium harvest-catchup 2 medium "$((SELF_GAMES / 4))"
selfplay harvest-calm-2-easy     harvest-calm     2 easy   "$SELF_GAMES"
selfplay tictactoe-medium        mnk              2 medium "$((SELF_GAMES / 4))" --preset tictactoe
selfplay connect4-medium         mnk-gravity      2 medium "$((SELF_GAMES / 8))" --preset connect-4
selfplay harvest-2-hard          harvest          2 hard   "$HARD_GAMES"
selfplay harvest-catchup-2-hard  harvest-catchup  2 hard   "$HARD_GAMES"
selfplay ludo-2-easy             ludo             2 easy   "$((SELF_GAMES / 20))" --preset dan-gian

# 3. Thang Elo giữa các mức bot (luân phiên ghế) cho Mùa vụ 2 người.
ladder() { # ladder <tên> <bot1,bot2> <số ván>
  job "ladder-$1" sh -c "\"$GM\" sim --game harvest --players 2 --bots $2 --games $3 --seed $SEED \
    --json > \"$OUT/sims/ladder-$1.json\""
}
ladder easy-random   easy,random   "$SELF_GAMES"
ladder medium-easy   medium,easy   "$((SELF_GAMES / 4))"
ladder hard-medium   hard,medium   "$HARD_GAMES"

tar -czf "$OUT.tar.gz" -C "$(dirname "$OUT")" "$(basename "$OUT")"
echo "Xong. Kết quả: $OUT (và $OUT.tar.gz). Trạng thái từng việc: $OUT/jobs.tsv"
