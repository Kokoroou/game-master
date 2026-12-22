"""Cùng spec + seed + bot phải ra cùng ván như bản native.

Ván mẫu do `examples/native_games.rs` in ra. CI tạo sẵn file và truyền qua GM_NATIVE_GAMES;
chạy tay thì test tự gọi cargo.
"""

import json
import os
import subprocess
from pathlib import Path

import pytest

import gm_py

REPO = Path(__file__).resolve().parents[3]


@pytest.fixture(scope="module")
def native_games():
    path = os.environ.get("GM_NATIVE_GAMES")
    if path:
        text = Path(path).read_text(encoding="utf-8")
    else:
        cmd = ["cargo", "run", "-q", "--release", "-p", "gm-py", "--example", "native_games"]
        text = subprocess.run(
            cmd, cwd=REPO, check=True, stdout=subprocess.PIPE, encoding="utf-8"
        ).stdout
    return [json.loads(line) for line in text.splitlines()]


def test_covers_every_builtin_game(native_games):
    assert {g["game"] for g in native_games} == set(gm_py.builtin_games())


def test_stepping_in_python_gives_the_native_game(native_games):
    """Vòng lặp viết bằng Python: may rủi theo seed, nước của bot tính lại từng bước."""
    for native in native_games:
        game = gm_py.Game.builtin(native["game"], params=native["params"])
        assert game.spec_hash == native["spec_hash"]
        seed = native["seed"]
        state = game.new_game(seed, native["players"])
        for expected, options in zip(native["moves"], native["options"], strict=True):
            legal = state.legal_moves()
            assert len(legal) == options
            if state.is_chance_node():
                mv = state.sample_chance()
            elif native["bots"]:
                seat = state.current_player
                mv = state.bot_move(native["bots"][seat], gm_py.bot_seed(seed, seat))
            else:
                mv = gm_py.Move(expected["action"], expected["args"])
            assert json.loads(mv.to_json()) == expected
            assert mv in legal
            state = state.apply(mv)
        assert json.loads(state.to_json()) == native["final"]


def test_whole_games_match_native(native_games):
    for native in native_games:
        game = gm_py.Game.builtin(native["game"], params=native["params"])
        if native["bots"]:
            state, moves = game.play_bots(native["bots"], native["seed"], max_decisions=40)
        else:
            state, moves = game.random_playout(native["seed"], native["players"])
        assert [json.loads(m.to_json()) for m in moves] == native["moves"]
        assert json.loads(state.to_json()) == native["final"]
