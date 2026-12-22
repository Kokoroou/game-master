"""Interface LLM. Phần còn lại của pipeline chỉ biết `LLM.complete`."""

from __future__ import annotations

import json
import os
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Any, Protocol

from .budget import PRICES, Price, Usage

DEFAULT_MODEL = "claude-opus-5-6"
KEY_ENV = "ANTHROPIC_API_KEY"


@dataclass(frozen=True)
class Request:
    step: str
    # Phần ổn định (hướng dẫn, schema, spec gốc): đặt trước để dùng prompt cache.
    system: tuple[str, ...]
    user: str
    # JSON Schema của câu trả lời; chỉ dùng từ khoá mà structured outputs hỗ trợ.
    schema: dict
    max_tokens: int

    def full_text(self) -> str:
        return "\n".join((*self.system, self.user, json.dumps(self.schema)))


@dataclass(frozen=True)
class Reply:
    data: Any
    usage: Usage


class LlmError(Exception):
    """Không có câu trả lời dùng được.

    `usage`: phần đã tính tiền nếu biết. `maybe_billed`: có thể đã tính tiền nhưng không biết bao nhiêu
    (đứt kết nối giữa chừng). `retryable`: gửi lại đúng yêu cầu đó có thể thành công.
    """

    def __init__(self, message: str, *, usage: Usage | None = None, maybe_billed=False, retryable=False):
        super().__init__(message)
        self.usage = usage
        self.maybe_billed = maybe_billed
        self.retryable = retryable


class LLM(Protocol):
    model: str
    price: Price

    def complete(self, request: Request) -> Reply: ...


@dataclass
class ScriptedLlm:
    """LLM giả: trả lần lượt các câu trả lời đã soạn, không gọi mạng. Giữ lại mọi yêu cầu để test soi."""

    replies: Iterable[dict]
    model: str = "scripted"
    price: Price = PRICES[DEFAULT_MODEL]
    requests: list[Request] = field(default_factory=list)

    def __post_init__(self) -> None:
        self._it = iter(self.replies)

    def complete(self, request: Request) -> Reply:
        self.requests.append(request)
        item = next(self._it, None)
        if item is None:
            raise LlmError(f"kịch bản hết câu trả lời ở bước `{request.step}`")
        if item["step"] != request.step:
            raise LlmError(f"kịch bản có bước `{item['step']}` nhưng pipeline hỏi `{request.step}`")
        return Reply(item["data"], Usage(**item.get("usage", {})))


class AnthropicLlm:
    """Claude API qua SDK chính thức. Khoá chỉ lấy từ biến môi trường ANTHROPIC_API_KEY.

    Không bật `fallbacks` (chạy lại trên mô hình khác khi bị từ chối): lần chạy lại tính tiền theo mô hình
    khác nên trần chi phí không còn đúng. Bị từ chối thì pipeline dừng và báo lại.
    """

    def __init__(self, model: str = DEFAULT_MODEL, *, effort: str = "medium", client: Any = None):
        if model not in PRICES:
            raise LlmError(f"chưa có giá của `{model}` nên không giới hạn được chi phí; có: {', '.join(PRICES)}")
        try:
            import anthropic
        except ImportError as e:
            raise LlmError("thiếu SDK: cài bằng `pip install -e 'pipeline[anthropic]'`") from e
        if client is None:
            key = os.environ.get(KEY_ENV)
            if not key:
                raise LlmError(f"chưa đặt biến môi trường {KEY_ENV}")
            client = anthropic.Anthropic(api_key=key)
        self._sdk = anthropic
        self._client = client
        self.model = model
        self.price = PRICES[model]
        self.effort = effort

    def complete(self, request: Request) -> Reply:
        system: list[dict] = [{"type": "text", "text": t} for t in request.system]
        if system:
            system[-1]["cache_control"] = {"type": "ephemeral"}
        sdk = self._sdk
        try:
            with self._client.messages.stream(
                model=self.model,
                max_tokens=request.max_tokens,
                system=system,
                messages=[{"role": "user", "content": request.user}],
                thinking={"type": "adaptive"},
                output_config={
                    "effort": self.effort,
                    "format": {"type": "json_schema", "schema": request.schema},
                },
            ) as stream:
                message = stream.get_final_message()
        except sdk.AuthenticationError as e:
            raise LlmError(f"{KEY_ENV} không hợp lệ") from e
        except sdk.RateLimitError as e:
            raise LlmError("bị giới hạn tần suất sau các lần SDK thử lại; chạy lại sau") from e
        except sdk.APIStatusError as e:
            raise LlmError(f"API trả lỗi {e.status_code}: {e.message}", maybe_billed=e.status_code < 400) from e
        except sdk.APIConnectionError as e:
            raise LlmError(f"lỗi kết nối: {e}", maybe_billed=True) from e

        u = message.usage
        usage = Usage(
            input_tokens=u.input_tokens,
            output_tokens=u.output_tokens,
            cache_read_tokens=u.cache_read_input_tokens or 0,
            cache_write_tokens=u.cache_creation_input_tokens or 0,
        )
        if message.stop_reason != "end_turn":
            raise LlmError(
                f"mô hình dừng vì `{message.stop_reason}`",
                usage=usage,
                retryable=message.stop_reason == "schema_enforcement_failed",
            )
        text = next((b.text for b in reversed(message.content) if b.type == "text"), "")
        try:
            return Reply(json.loads(text), usage)
        except json.JSONDecodeError as e:
            raise LlmError(f"câu trả lời không phải JSON: {e}", usage=usage, retryable=True) from e
