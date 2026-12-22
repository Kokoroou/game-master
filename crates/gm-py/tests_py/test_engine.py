import copy
import json
import pickle
import random
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

import gm_py
from gm_py import Game, GameRecord, Move

REPO = Path(__file__).resolve().parents[3]
TTT = Game.builtin("mnk", preset="tictactoe")


def place(state, *cells):
    for cell in cells:
        state = state.apply(Move("place", {"cell": cell}))
    return state


def test_tictactoe_win():
    start = TTT.new_game(1, 2)
    assert (start.current_player, start.returns(), start.winner) == (0, [0, 0], None)
    assert start.legal_moves() == [Move("place", {"cell": c}) for c in range(9)]
    end = place(start, 0, 3, 1, 4, 2)
    assert end.is_terminal()
    assert (end.current_player, end.returns(), end.winner) == (None, [1, -1], 0)
    assert end.legal_moves() == []
    assert start.move_count == 0, "apply không được đổi trạng thái cũ"


def test_errors():
    state = place(TTT.new_game(1, 2), 0)
    with pytest.raises(gm_py.RuleError):
        place(state, 0)
    with pytest.raises(gm_py.RuleError):
        TTT.new_game(1, 3)
    with pytest.raises(gm_py.RuleError):
        state.game.state_from_json("{}")
    with pytest.raises(gm_py.SpecError):
        Game("{}")
    with pytest.raises(gm_py.SpecError):
        Game.builtin("no-such-game")
    with pytest.raises(gm_py.SpecError):
        Game.builtin("mnk", params={"k": 10_000})
    with pytest.raises(gm_py.GameMasterError):
        state.bot_move("no-such-bot", 1)
    with pytest.raises(OverflowError):
        TTT.new_game(-1, 2)
    end = place(TTT.new_game(1, 2), 0, 3, 1, 4, 2)
    with pytest.raises(gm_py.RuleError):
        end.bot_move("random", 1)
    with pytest.raises(gm_py.RuleError):
        end.bot_search("easy", 1)
    assert issubclass(gm_py.RuleError, ValueError)


def test_parameter_variants():
    default = Game.builtin("mnk")
    wide = Game.builtin("mnk", params={"m": 7, "n": 6, "k": 4})
    assert TTT.params["k"] == 3 and TTT.cell_count == 9
    assert wide.cell_count == 42
    assert len({default.spec_hash, TTT.spec_hash, wide.spec_hash}) == 3
    again = Game(wide.spec_json())
    assert (again.spec_hash, again.params) == (wide.spec_hash, wide.params)


@pytest.mark.parametrize(
    "path",
    sorted(p for p in REPO.glob("games/*/variants/*.json") if not p.name.endswith(".ref.json")),
    ids=lambda p: p.stem,
)
def test_structural_variants(path):
    base = gm_py.builtin_spec(path.parent.parent.name)
    game = Game(gm_py.apply_diff(base, path.read_text(encoding="utf-8")))
    assert game.id == path.stem
    state, moves = game.random_playout(3, game.min_players)
    assert game.replay(GameRecord.from_game(state, moves)) == state


def test_bad_diff():
    with pytest.raises(gm_py.SpecError):
        gm_py.apply_diff(gm_py.builtin_spec("mnk"), "{}")


@pytest.mark.parametrize("game_id", gm_py.builtin_games())
def test_record_and_serialization_round_trip(game_id):
    game = Game.builtin(game_id)
    seed = 2**64 - 1
    state = game.new_game(seed, game.max_players)
    rng = random.Random(5)
    moves = []
    length = len(state.observation_names())
    while not state.is_terminal():
        if len(moves) < 40:
            assert game.state_from_json(state.to_json()) == state
            assert len(state.observation()) == length
        mv = state.sample_chance() or rng.choice(state.legal_moves())
        moves.append(mv)
        state = state.apply(mv)

    record = GameRecord.from_game(state, moves)
    assert (record.game_id, record.seed, record.players) == (game_id, seed, game.max_players)
    assert (record.moves, record.winner, record.returns) == (moves, state.winner, state.returns())
    loaded = GameRecord.from_json(record.to_json())
    assert loaded == record
    assert game.replay(loaded) == state


def test_replay_rejects_wrong_records():
    end = place(TTT.new_game(1, 2), 0, 3, 1, 4, 2)
    moves = [Move("place", {"cell": c}) for c in (0, 3, 1, 4, 2)]
    record = GameRecord.from_game(end, moves)

    def tampered(**changes):
        return GameRecord.from_json(json.dumps(json.loads(record.to_json()) | changes))

    for bad in (
        tampered(spec_hash="0" * 64),
        tampered(result={"winner": 1, "returns": [-1, 1]}),
        tampered(moves=[json.loads(m.to_json()) for m in moves[:-1]]),
    ):
        with pytest.raises(gm_py.ReplayError):
            TTT.replay(bad)
    with pytest.raises(gm_py.ReplayError):
        GameRecord.from_game(TTT.new_game(1, 2), [])
    with pytest.raises(gm_py.ReplayError):
        # Cùng kết quả nhưng khác thế cờ cuối.
        GameRecord.from_game(end, [Move("place", {"cell": c}) for c in (6, 3, 7, 4, 8)])


def test_copy_and_pickle():
    state = place(TTT.new_game(9, 2), 4)
    copies = [state.clone(), copy.copy(state), copy.deepcopy(state)]
    for other in [*copies, pickle.loads(pickle.dumps(state))]:
        assert other == state and other is not state
        assert place(other, 0) != state
    assert pickle.loads(pickle.dumps(TTT)).spec_hash == TTT.spec_hash
    mv = state.legal_moves()[0]
    assert pickle.loads(pickle.dumps(mv)) == mv
    ended, moves = TTT.random_playout(1, 2)
    record = GameRecord.from_game(ended, moves)
    assert pickle.loads(pickle.dumps(record)) == record


def test_move_is_hashable_whatever_the_argument_order():
    a = Move.from_json('{"action":"go","args":{"from":1,"to":2}}')
    b = Move.from_json('{"action":"go","args":{"to":2,"from":1}}')
    assert a == b and hash(a) == hash(b) and len({a, b}) == 1
    assert (a.action, a.args) == ("go", {"from": 1, "to": 2})
    assert a != Move("go", {"from": 2, "to": 1})


def test_chance_nodes():
    before = Game.builtin("ludo").new_game(11, 2)
    assert not before.is_chance_node() and before.chance_outcomes() == []
    state = before.apply(Move("roll"))
    assert state.is_chance_node()
    outcomes = state.chance_outcomes()
    assert [m for m, _ in outcomes] == state.legal_moves()
    assert all(weight > 0 for _, weight in outcomes)
    assert state.sample_chance() == state.sample_chance()
    # Người tìm kiếm được thử mọi kết quả, không chỉ kết quả seed chọn.
    assert len({state.apply(m).to_json() for m, _ in outcomes}) == len(outcomes)
    assert TTT.new_game(1, 2).sample_chance() is None
    assert TTT.new_game(1, 2).chance_outcomes() == []


def test_bot_search():
    state = place(TTT.new_game(1, 2), 0, 3, 1, 4)  # ghế 0 thắng ngay ở ô 2
    best, stats = state.bot_search("mcts:300", 5)
    assert best == Move("place", {"cell": 2}) == state.bot_move("mcts:300", 5)
    assert {m for m, _, _ in stats} == set(state.legal_moves())
    assert sum(visits for _, visits, _ in stats) == 300
    assert {m: value for m, _, value in stats}[best] == 1.0


def test_play_bots_stops_at_the_limit():
    state, moves = TTT.play_bots(["random", "random"], 1, max_decisions=2)
    assert len(moves) == 2 and not state.is_terminal()
    with pytest.raises(gm_py.RuleError):
        TTT.play_bots(["random"], 1)


def test_threads_give_the_same_games():
    game = Game.builtin("reversi")

    def play(seed):
        state, _ = game.play_bots(["guided:5", "random"], seed)
        return state.to_json()

    seeds = range(6)
    with ThreadPoolExecutor(3) as pool:
        assert list(pool.map(play, seeds)) == [play(s) for s in seeds]


def test_readme_examples_run():
    text = (REPO / "crates/gm-py/README.md").read_text(encoding="utf-8")
    blocks = re.findall(r"```python\n(.*?)```", text, re.DOTALL)
    assert blocks
    for block in blocks:
        exec(compile(block, "README.md", "exec"), {"__name__": "readme"})
