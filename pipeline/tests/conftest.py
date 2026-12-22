from __future__ import annotations

import json
import socket

import pytest

from gm_pipeline.engine import Engine
from gm_pipeline.store import Store


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    """Test không được gọi mạng và không thấy khoá thật của máy."""

    def refuse(*a, **k):
        raise AssertionError("test không được mở kết nối mạng")

    monkeypatch.setattr(socket.socket, "connect", refuse)
    monkeypatch.setattr(socket, "getaddrinfo", refuse)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)


@pytest.fixture(scope="session")
def engine() -> Engine:
    return Engine()


@pytest.fixture
def store(tmp_path) -> Store:
    return Store(tmp_path / "store")


def op(kind: str, path: str, value: object = None) -> dict:
    return {"op": kind, "path": path, "value_json": "" if kind == "remove" else json.dumps(value)}


def raw_diff(*ops: dict) -> dict:
    return {"name": "Biến thể thử", "description": "Mô tả.", "relation_note": "Ghi chú", "ops": list(ops)}


def place(*cells: int) -> list[dict]:
    return [{"action": "place", "args": [{"name": "cell", "value": c}]} for c in cells]


def case(name: str, moves: list[dict], clause_ids=("c1",), **kw) -> dict:
    c = {"name": name, "clause_ids": list(clause_ids), "preset": "tictactoe", "params": [], "players": 0}
    c |= {"seed": 0, "moves": moves, "legal": [], "illegal": [], "legal_count": -1, "terminal": "unchecked"}
    return c | {"winner": "unchecked", "returns": [], "state_json": ""} | kw


def decomposed(*questions: dict) -> dict:
    clauses = [{"id": "c1", "text": "Ai tạo chuỗi k quân trước thì thua", "kind": "change"}]
    return {"step": "decompose", "data": {"clauses": clauses, "questions": list(questions)}}


def diffed(*ops: dict, unsupported=()) -> dict:
    return {"step": "generate_diff", "data": {"diff": raw_diff(*ops), "unsupported": list(unsupported)}}


def with_cases(*cases: dict) -> dict:
    return {"step": "generate_tests", "data": {"cases": list(cases)}}


def repaired(*ops: dict, diagnosis="diff_wrong", cases=(), questions=()) -> dict:
    data = {"diagnosis": diagnosis, "explanation": "", "diff": raw_diff(*ops)}
    return {"step": "repair", "data": data | {"cases": list(cases), "questions": list(questions)}}


OUTCOME = "/termination/rules/0/outcome"
MISERE = op("replace", OUTCOME, {"winner": "current"})
# Ghế 0 có hàng trên cùng: thắng ở game gốc, thua ở biến thể.
ROW = case("hàng trên cùng", place(0, 3, 1, 4, 2), winner="1")
