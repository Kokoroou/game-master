"""Engine Game Master cho Python: luật là dữ liệu, ván tất định theo seed, có bot để self-play."""

from typing import final

__version__: str

class GameMasterError(ValueError):
    """Lỗi chung của gm_py; cũng là lỗi khi mô tả bot sai."""

class SpecError(GameMasterError):
    """Spec, biến thể hoặc diff không hợp lệ."""

class RuleError(GameMasterError):
    """Nước đi, trạng thái hoặc cấu hình ván bị luật từ chối."""

class ReplayError(GameMasterError):
    """Biên bản không phát lại được hoặc sai kết quả."""

@final
class Move:
    """Một nước đi, hoặc một kết quả may rủi (`action == "chance"`). Dùng làm khoá dict được."""

    def __new__(cls, action: str, args: dict[str, int] | None = None) -> Move: ...
    @staticmethod
    def from_json(json: str) -> Move: ...
    @property
    def action(self) -> str: ...
    @property
    def args(self) -> dict[str, int]: ...
    def to_json(self) -> str: ...
    def __hash__(self) -> int: ...

@final
class GameRecord:
    """Biên bản ván đã xong, cùng định dạng JSON với CLI, web và API."""

    @staticmethod
    def from_game(final_state: State, moves: list[Move]) -> GameRecord:
        """Tạo từ trạng thái cuối và mọi nước (gồm kết quả may rủi); phát lại để kiểm."""
    @staticmethod
    def from_json(json: str) -> GameRecord:
        """Chỉ đọc JSON; kiểm bằng `Game.replay`."""
    @property
    def game_id(self) -> str | None: ...
    @property
    def spec_hash(self) -> str: ...
    @property
    def params(self) -> dict[str, int]: ...
    @property
    def seed(self) -> int: ...
    @property
    def players(self) -> int: ...
    @property
    def moves(self) -> list[Move]: ...
    @property
    def winner(self) -> int | None: ...
    @property
    def returns(self) -> list[int]: ...
    def to_json(self) -> str: ...

@final
class Game:
    """Luật đã biên dịch: spec + biến thể tham số."""

    def __new__(
        cls,
        spec_json: str,
        *,
        preset: str | None = None,
        params: dict[str, int] | None = None,
    ) -> Game: ...
    @staticmethod
    def builtin(
        game_id: str,
        *,
        preset: str | None = None,
        params: dict[str, int] | None = None,
    ) -> Game: ...
    @property
    def id(self) -> str: ...
    @property
    def spec_hash(self) -> str:
        """Mã băm luật sau khi giải biến thể."""
    @property
    def params(self) -> dict[str, int]: ...
    @property
    def min_players(self) -> int: ...
    @property
    def max_players(self) -> int: ...
    @property
    def cell_count(self) -> int: ...
    def spec_json(self) -> str:
        """Spec đã giải biến thể; nạp lại bằng `Game(...)` ra cùng `spec_hash`."""
    def new_game(self, seed: int, players: int) -> State: ...
    def state_from_json(self, json: str) -> State: ...
    def replay(self, record: GameRecord) -> State:
        """Phát lại, kiểm mã băm luật, từng nước và kết quả; trả trạng thái cuối."""
    def random_playout(self, seed: int, players: int) -> tuple[State, list[Move]]:
        """Một ván đi ngẫu nhiên đều, giống `gm simulate`."""
    def play_bots(
        self, bots: list[str], seed: int, *, max_decisions: int = 10_000
    ) -> tuple[State, list[Move]]:
        """Một ván giữa các bot (mỗi ghế một bot, seed bot là `bot_seed(seed, ghế)`).

        Hết `max_decisions` thì dừng: trạng thái trả về chưa kết thúc.
        """

@final
class State:
    """Một thế cờ, bất biến: `apply` trả trạng thái mới."""

    @property
    def game(self) -> Game: ...
    @property
    def seed(self) -> int: ...
    @property
    def players(self) -> int: ...
    @property
    def current_player(self) -> int | None:
        """Ghế đang đi; `None` khi hết ván."""
    @property
    def move_count(self) -> int: ...
    @property
    def winner(self) -> int | None:
        """Ghế thắng; `None` khi hoà hoặc chưa kết thúc."""
    def is_terminal(self) -> bool: ...
    def is_chance_node(self) -> bool: ...
    def returns(self) -> list[int]:
        """Điểm từng ghế; toàn 0 khi chưa kết thúc."""
    def legal_moves(self) -> list[Move]:
        """Nước hợp lệ theo thứ tự cố định; ở nút may rủi là các kết quả may rủi."""
    def apply(self, mv: Move) -> State: ...
    def chance_outcomes(self) -> list[tuple[Move, int]]:
        """Kết quả may rủi kèm trọng số nguyên; rỗng nếu không ở nút may rủi."""
    def sample_chance(self) -> Move | None:
        """Kết quả may rủi do seed của ván quyết định."""
    def bot_move(self, bot: str, seed: int) -> Move: ...
    def bot_search(self, bot: str, seed: int) -> tuple[Move, list[tuple[Move, int, float]]]:
        """Nước được chọn và `(nước, số lượt thăm, giá trị trong [0, 1] của ghế đang đi)`."""
    def observation(self) -> list[int]:
        """Vector số nguyên, độ dài cố định theo game và số người chơi."""
    def observation_names(self) -> list[str]: ...
    def to_json(self) -> str: ...
    def clone(self) -> State: ...
    def __copy__(self) -> State: ...
    def __deepcopy__(self, _memo: object) -> State: ...

def bot_seed(game_seed: int, seat: int) -> int:
    """Seed của bot ở ghế `seat`, giống mô phỏng hàng loạt của `gm-bot` và gói WASM."""

def builtin_games() -> tuple[str, ...]: ...
def builtin_spec(game_id: str) -> str:
    """Spec JSON gốc (chưa giải biến thể)."""

def apply_diff(base_spec_json: str, diff_json: str) -> str:
    """Áp diff của biến thể cấu trúc (ADR 0006), trả JSON của spec đầy đủ."""
