# gm-py

Binding Python (PyO3 + maturin) của engine và bot, dùng cho self-play và huấn luyện. Không có logic luật riêng: mọi lời
gọi đi thẳng vào `gm-core` và `gm-bot`, nên cùng spec + seed + bot ra cùng ván với CLI, web và API.

## Cài

Cần Rust và Python ≥ 3.10. Một wheel (`abi3`) dùng cho mọi phiên bản CPython từ 3.10.

```sh
cd crates/gm-py
python -m venv .venv && . .venv/bin/activate
pip install "maturin>=1.9.4,<2" pytest
maturin develop --release   # cài vào venv
pytest                      # so với bản native: cần cargo
```

Đóng wheel để mang sang máy khác: `maturin build --release`, file nằm ở `target/wheels/`. Wheel như vậy chỉ chạy trên hệ
có glibc không cũ hơn máy build. CI đóng wheel manylinux2014 (Linux x86_64) và đính kèm vào lần chạy workflow `python`
(artifact `gm-py-wheel`); chưa phát hành lên PyPI.

## Dùng

```python
from gm_py import Game, GameRecord

game = Game.builtin("mnk", preset="tictactoe")
state = game.new_game(seed=42, players=2)
moves = []
while not state.is_terminal():
    # Nút may rủi (xúc xắc) không có người chọn: lấy kết quả theo seed của ván.
    mv = state.sample_chance() or state.legal_moves()[0]
    moves.append(mv)
    state = state.apply(mv)  # trả trạng thái mới, trạng thái cũ giữ nguyên
print(state.returns())  # [1, -1]

record = GameRecord.from_game(state, moves)
assert game.replay(GameRecord.from_json(record.to_json())) == state
```

| Nhóm | API |
| --- | --- |
| Nạp luật | `Game(spec_json, preset=, params=)`, `Game.builtin(id, preset=, params=)`, `builtin_games()`, `builtin_spec(id)`, `apply_diff(base, diff)` |
| Ván | `Game.new_game(seed, players)`; `State.legal_moves()`, `apply(mv)`, `is_terminal()`, `returns()`, `current_player`, `winner`, `clone()` |
| May rủi | `State.is_chance_node()`, `chance_outcomes()` (kèm trọng số), `sample_chance()` (theo seed) |
| Lưu | `State.to_json()`, `Game.state_from_json(json)`; `GameRecord.from_game / to_json / from_json`, `Game.replay(record)` |
| Bot | `State.bot_move(bot, seed)`, `bot_search(bot, seed)` (kèm số lượt thăm từng nước), `Game.play_bots(bots, seed)`, `random_playout(seed, players)`, `bot_seed(seed, ghế)` |
| Học máy | `State.observation()`, `observation_names()` |

Chữ ký đầy đủ ở [gm_py.pyi](gm_py.pyi). Tên bot như ở CLI: `random`, `easy`, `medium`, `hard`, `mcts:N[:C]`, `guided:N[:C]`.
Lỗi là `SpecError`, `RuleError`, `ReplayError`, đều kế thừa `GameMasterError` (một `ValueError`).

Biến thể cấu trúc (diff trên spec, [ADR 0006](../../docs/adr/0006-structural-variants.md)):
`Game(apply_diff(builtin_spec("mnk"), open("games/mnk/variants/mnk-misere.json").read()))`.

## Self-play

```python
from gm_py import Game, bot_seed


def self_play(game, seed, bot="mcts:50", players=2):
    """Trả các mẫu (quan sát, ghế, phân bố lượt thăm, điểm cuối của ghế đó)."""
    state = game.new_game(seed, players)
    steps = []
    while not state.is_terminal():
        if state.is_chance_node():
            state = state.apply(state.sample_chance())
            continue
        seat = state.current_player
        best, stats = state.bot_search(bot, bot_seed(seed, seat))
        total = sum(visits for _, visits, _ in stats)
        policy = {mv: visits / total for mv, visits, _ in stats}
        steps.append((state.observation(), seat, policy))
        state = state.apply(best)
    returns = state.returns()
    return [(obs, seat, policy, returns[seat]) for obs, seat, policy in steps]


samples = self_play(Game.builtin("mnk", preset="tictactoe"), seed=1)
assert samples[0][3] in (-1, 0, 1)
```

- `observation()` là vector số nguyên, độ dài cố định theo game và số người chơi; `observation_names()` cho biết từng phần
  tử. Đây là số thô theo ghế tuyệt đối: chuẩn hoá và đổi góc nhìn thuộc về mã huấn luyện. Vector không gồm lịch sử thế cờ
  (luật lặp thế của Cờ vua, Cờ tướng, …).
- `Move` làm khoá dict được. Engine không gán sẵn chỉ số hành động cố định cho mạng policy.
- Bot và mô phỏng nhả GIL nên chạy song song bằng `ThreadPoolExecutor` được. Mọi đối tượng cũng `pickle` được cho
  `multiprocessing`; pickle một `State` kèm cả spec, nên gửi `Game` một lần rồi gửi `to_json()` nếu có nhiều trạng thái.
- Chạy trên CPU. Muốn đổi bot trong cây tìm kiếm bằng mạng của mình thì tự viết vòng tìm kiếm trên `apply` và
  `chance_outcomes`.

## Kiểm tra

Lớp PyO3 nằm sau feature `python`, mặc định tắt; maturin tự bật. Vì vậy `cargo test --workspace` và
`cargo clippy --workspace` không cần Python, và cũng **không** kiểm lớp binding. Workflow `python` làm việc đó:

```sh
cargo clippy -p gm-py --all-targets --features python -- -D warnings   # cần lệnh python3, không cần gói python-dev
pytest crates/gm-py
```

`tests_py/test_native_match.py` so từng nước với ván do engine native chơi (`examples/native_games.rs`) cho mọi game có sẵn.
