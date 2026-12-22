"""AnthropicLlm chạy qua SDK thật với transport giả: kiểm đúng yêu cầu gửi đi, không ra mạng."""

from __future__ import annotations

import json

import anthropic
import httpx2
import pytest

from gm_pipeline import schemas
from gm_pipeline.budget import Budget, BudgetExceeded, Price, Usage
from gm_pipeline.llm import AnthropicLlm, LlmError, Request

REQ = Request("decompose", ("hướng dẫn", "spec gốc"), "mô tả", schemas.DECOMPOSE, 16_000)


def sse(text: str, stop: str) -> bytes:
    usage = {"input_tokens": 100, "output_tokens": 1}
    usage |= {"cache_read_input_tokens": 2000, "cache_creation_input_tokens": 300}
    message = {"id": "msg_1", "type": "message", "role": "assistant", "model": "claude-opus-5-6"}
    message |= {"content": [], "stop_reason": None, "stop_sequence": None, "usage": usage}
    events = [
        {"type": "message_start", "message": message},
        {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}},
        {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": text}},
        {"type": "content_block_stop", "index": 0},
        {
            "type": "message_delta",
            "delta": {"stop_reason": stop, "stop_sequence": None},
            "usage": {"output_tokens": 50},
        },
        {"type": "message_stop"},
    ]
    return "".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events).encode()


def make(handler) -> AnthropicLlm:
    http = anthropic.DefaultHttpxClient(transport=httpx2.MockTransport(handler))
    return AnthropicLlm(client=anthropic.Anthropic(api_key="test", http_client=http, max_retries=0))


def answer(text: str, stop: str = "end_turn"):
    return lambda request: httpx2.Response(200, headers={"content-type": "text/event-stream"}, content=sse(text, stop))


def test_request_shape_and_usage():
    sent = []

    def handler(request):
        sent.append(json.loads(request.content))
        return answer('{"clauses": [], "questions": []}')(request)

    reply = make(handler).complete(REQ)
    assert reply.data == {"clauses": [], "questions": []}
    assert reply.usage == Usage(100, 50, 2000, 300)
    body = sent[0]
    assert (body["model"], body["max_tokens"], body["stream"]) == ("claude-opus-5-6", 16_000, True)
    assert body["output_config"]["format"] == {"type": "json_schema", "schema": schemas.DECOMPOSE}
    assert "cache_control" in body["system"][-1] and "cache_control" not in body["system"][0]
    assert not {"temperature", "tool_choice", "tools"} & set(body)


@pytest.mark.parametrize(
    ("text", "stop", "retryable"),
    [("", "refusal", False), ('{"a', "max_tokens", False), ("", "schema_enforcement_failed", True)],
)
def test_unusable_replies_still_report_usage(text, stop, retryable):
    with pytest.raises(LlmError, match=stop) as e:
        make(answer(text, stop)).complete(REQ)
    assert e.value.usage.output_tokens == 50 and e.value.retryable is retryable


def test_http_and_connection_errors():
    body = {"type": "error", "error": {"type": "authentication_error", "message": "no"}}
    with pytest.raises(LlmError, match="không hợp lệ") as e:
        make(lambda r: httpx2.Response(401, json=body)).complete(REQ)
    assert not e.value.maybe_billed

    def drop(request):
        raise httpx2.ConnectError("x")

    with pytest.raises(LlmError, match="kết nối") as e:
        make(drop).complete(REQ)
    assert e.value.maybe_billed


def test_unknown_model_is_refused():
    with pytest.raises(LlmError, match="chưa có giá"):
        AnthropicLlm("mo-hinh-la", client=object())


ALLOWED = {"type", "properties", "required", "additionalProperties", "items", "enum"}


@pytest.mark.parametrize("name", ["DECOMPOSE", "GENERATE_DIFF", "GENERATE_TESTS", "REPAIR"])
def test_schemas_use_only_supported_keywords(name):
    def walk(s):
        assert set(s) <= ALLOWED
        if s["type"] == "object":
            assert s["additionalProperties"] is False and s["required"] == list(s["properties"])
            for v in s["properties"].values():
                walk(v)
        if s["type"] == "array":
            walk(s["items"])

    walk(getattr(schemas, name))


def test_budget_shrinks_then_refuses():
    b = Budget(1.0, Price(4.0, 20.0, 0.2, 5.0))
    tokens, worst = b.allow("x" * 1000, 32_000)
    assert tokens == 32_000 and worst < 1.0
    b.charge("s", 0.8)
    tokens, worst = b.allow("x" * 1000, 32_000)
    assert 4_000 <= tokens < 10_000 and b.spent_usd + worst <= 1.0
    b.charge("s", 0.15)
    with pytest.raises(BudgetExceeded):
        b.allow("x" * 1000, 32_000)
