"""Giới hạn chi phí LLM: ước lượng trần trước mỗi lần gọi, ghi chi phí thật sau khi gọi."""

from __future__ import annotations

from dataclasses import dataclass, field

MTOK = 1_000_000
# Dưới mức này câu trả lời gần như chắc chắn bị cắt giữa chừng, nên không gọi.
MIN_OUTPUT_TOKENS = 4_000


@dataclass(frozen=True)
class Price:
    """USD cho một triệu token."""

    input: float
    output: float
    cache_read: float
    cache_write: float


# Giá công bố của Claude API (2026-12). Mô hình không có trong bảng thì không áp được trần nên bị từ chối.
PRICES: dict[str, Price] = {
    "claude-opus-5-6": Price(4.0, 20.0, 0.20, 5.0),
    "claude-opus-5-5": Price(4.0, 20.0, 0.20, 5.0),
    "claude-sonnet-5-6": Price(2.0, 10.0, 0.10, 2.5),
}


@dataclass(frozen=True)
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0

    def cost(self, p: Price) -> float:
        return (
            self.input_tokens * p.input
            + self.output_tokens * p.output
            + self.cache_read_tokens * p.cache_read
            + self.cache_write_tokens * p.cache_write
        ) / MTOK


class BudgetExceeded(Exception):
    """Lần gọi kế tiếp có thể vượt trần chi phí."""


@dataclass
class Budget:
    limit_usd: float
    price: Price
    spent_usd: float = 0.0
    calls: list[dict] = field(default_factory=list)

    @staticmethod
    def input_token_bound(text: str) -> int:
        """Ước lượng dư số token đầu vào: 1 token cho 2 byte UTF-8."""
        return len(text.encode()) // 2 + 500

    def allow(self, prompt: str, wanted_output: int) -> tuple[int, float]:
        """Trả `(max_tokens, chi phí tối đa)`; giảm max_tokens cho vừa phần tiền còn lại."""
        worst_input = self.input_token_bound(prompt) * max(self.price.input, self.price.cache_write) / MTOK
        left = self.limit_usd - self.spent_usd - worst_input
        affordable = int(left * MTOK / self.price.output) if self.price.output else wanted_output
        tokens = min(wanted_output, affordable)
        if tokens < min(MIN_OUTPUT_TOKENS, wanted_output):
            raise BudgetExceeded(
                f"đã dùng ${self.spent_usd:.4f} trên trần ${self.limit_usd:.2f}; không đủ cho lần gọi kế tiếp"
            )
        return tokens, worst_input + tokens * self.price.output / MTOK

    def charge(self, step: str, usd: float, usage: Usage | None = None) -> None:
        self.spent_usd += usd
        self.calls.append({"step": step, "usd": round(usd, 6), "usage": vars(usage) if usage else None})
