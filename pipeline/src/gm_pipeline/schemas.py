"""JSON Schema của câu trả lời LLM.

Structured outputs không nhận schema đệ quy, object có khoá tự do hay giá trị "bất kỳ". Vì vậy giá trị của phép
toán diff và ảnh chụp trạng thái đi dưới dạng chuỗi JSON (`value_json`, `state_json`), `args`/`params` là danh
sách cặp tên-giá trị. Trường không dùng có giá trị rỗng quy ước thay cho `null`.
"""

from __future__ import annotations


def _obj(**props: dict) -> dict:
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


def _list(items: dict) -> dict:
    return {"type": "array", "items": items}


STR = {"type": "string"}
INT = {"type": "integer"}

_PAIRS = _list(_obj(name=STR, value=INT))
_MOVES = _list(_obj(action=STR, args=_PAIRS))

QUESTIONS = _list(_obj(question=STR, options=_list(STR), default=STR, reason=STR))

CASE = _obj(
    name=STR,
    clause_ids=_list(STR),
    preset=STR,
    params=_PAIRS,
    players=INT,
    seed=INT,
    moves=_MOVES,
    legal=_MOVES,
    illegal=_MOVES,
    legal_count=INT,
    terminal={"type": "string", "enum": ["unchecked", "yes", "no"]},
    winner={"type": "string", "enum": ["unchecked", "draw", "0", "1", "2", "3", "4", "5", "6", "7"]},
    returns=_list(INT),
    state_json=STR,
)

DIFF = _obj(
    name=STR,
    description=STR,
    relation_note=STR,
    ops=_list(
        _obj(
            op={"type": "string", "enum": ["add", "remove", "replace", "test"]},
            path=STR,
            value_json=STR,
        )
    ),
)

DECOMPOSE = _obj(
    clauses=_list(_obj(id=STR, text=STR, kind={"type": "string", "enum": ["change", "keep"]})),
    questions=QUESTIONS,
)

GENERATE_DIFF = _obj(diff=DIFF, unsupported=_list(_obj(clause_id=STR, reason=STR)))

GENERATE_TESTS = _obj(cases=_list(CASE))

REPAIR = _obj(
    diagnosis={"type": "string", "enum": ["diff_wrong", "tests_wrong", "both_wrong", "ambiguous"]},
    explanation=STR,
    diff=DIFF,
    cases=_list(CASE),
    questions=QUESTIONS,
)
