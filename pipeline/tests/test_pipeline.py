from __future__ import annotations

import json

import pytest
from conftest import MISERE, OUTCOME, ROW, case, decomposed, diffed, op, place, repaired, with_cases

from gm_pipeline.llm import ScriptedLlm
from gm_pipeline.pipeline import ACCEPT, FIX, Pipeline, ask_nobody, assume_defaults

TEXT = "Chơi như caro nhưng ai tạo được k quân liền nhau trước thì thua."


def run(engine, store, replies, *, ask=assume_defaults, max_usd=5.0, text=TEXT, vid="thu-misere", **kw):
    llm = ScriptedLlm(replies)
    res = Pipeline(engine, llm, store, ask=ask, max_usd=max_usd, **kw).run(variant_id=vid, base="mnk", description=text)
    return res, llm


def steps(llm) -> list[str]:
    return [r.step for r in llm.requests]


def test_happy_path_finalizes_with_history(engine, store, tmp_path):
    res, llm = run(engine, store, [decomposed(), diffed(MISERE), with_cases(ROW)])
    assert (res.status, res.version, res.repairs) == ("finalized", 1, 0), res.detail
    assert steps(llm) == ["decompose", "generate_diff", "generate_tests"]
    diff = json.loads((res.path / "diff.json").read_text())
    assert diff["id"] == "thu-misere" and diff["base_hash"] == engine.base_hash("mnk")
    meta = store.meta("thu-misere", 1)
    assert meta["spec_hash"] == engine.apply(res.path / "diff.json", tmp_path / "again.json")
    assert [h["step"] for h in meta["history"]] == [
        "decompose",
        "generate_diff",
        "generate_tests",
        "check",
    ]
    assert meta["sims"] and meta["description"] == TEXT


def test_test_writer_does_not_see_the_diff(engine, store):
    _, llm = run(engine, store, [decomposed(), diffed(MISERE), with_cases(ROW)])
    text = llm.requests[2].full_text()
    assert '"winner":"current"' not in text.replace(" ", "")
    assert "variant_interface" in text


def test_cache_avoids_llm_and_new_text_makes_new_version(engine, store):
    replies = [decomposed(), diffed(MISERE), with_cases(ROW)]
    run(engine, store, replies)
    res, llm = run(engine, store, [], text=f"  {TEXT}\n")
    assert (res.status, res.version, res.cost_usd, llm.requests) == ("cached", 1, 0.0, [])
    res, _ = run(engine, store, replies, text=TEXT + " Hết.")
    assert (res.status, res.version) == ("finalized", 2)
    assert store.meta("thu-misere", 2)["parent_version"] == 1


def test_stale_cache_is_revalidated(engine, store):
    replies = [decomposed(), diffed(MISERE), with_cases(ROW)]
    first, _ = run(engine, store, replies)
    meta = json.loads((first.path / "meta.json").read_text())
    (first.path / "meta.json").write_text(json.dumps(meta | {"spec_hash": "0" * 64}))
    res, _ = run(engine, store, replies)
    assert (res.status, res.version) == ("finalized", 2)


@pytest.mark.parametrize(
    ("bad", "expect"),
    [
        (op("replace", "/termination/rules/9/outcome", "draw"), "[engine]"),
        ({"op": "add", "path": "/x", "value_json": "{"}, "value_json không phải JSON"),
        (op("replace", OUTCOME, {"winner": "last_mover"}), "không đổi luật nào"),
        (op("replace", OUTCOME, "draw"), "case trượt: hàng trên cùng"),
        (op("add", "/actions/@place/precondition/-", {"not": {"cell_empty": 0}}), "case trượt"),
    ],
)
def test_engine_feedback_reaches_repair(engine, store, bad, expect):
    replies = [decomposed(), diffed(bad), with_cases(ROW), repaired(MISERE)]
    if "case" not in expect:
        replies[2], replies[3] = replies[3], replies[2]  # chưa có spec thì sửa trước khi viết case
    res, llm = run(engine, store, replies)
    assert (res.status, res.repairs) == ("finalized", 1), res.detail
    request = next(r for r in llm.requests if r.step == "repair")
    assert expect in request.user


def test_simulation_catches_unplayable_spec(engine, store):
    # Bàn mặc định 15×15 không có nước đầu nào, nhưng case trên bàn 3×3 vẫn qua.
    dead = op(
        "add",
        "/actions/@place/precondition/-",
        {"compare": {"left": "cell_count", "op": "lt", "right": 100}},
    )
    replies = [decomposed(), diffed(MISERE, dead), with_cases(ROW), repaired(MISERE)]
    res, llm = run(engine, store, replies)
    assert res.status == "finalized", res.detail
    assert "[simulation] cấu hình mặc định" in llm.requests[3].user
    assert "không có nước nào" in llm.requests[3].user


def test_stops_after_three_repairs(engine, store):
    wrong = op("replace", OUTCOME, "draw")
    res, llm = run(engine, store, [decomposed(), diffed(wrong), with_cases(ROW), *[repaired(wrong)] * 5])
    assert (res.status, res.repairs) == ("failed", 3)
    assert steps(llm).count("repair") == 3
    assert store.versions("thu-misere") == []
    saved = json.loads((res.path / "run.json").read_text())
    assert saved["status"] == "failed" and (res.path / "diff.json").is_file()


def test_tests_must_cover_clauses_and_differ_from_base(engine, store):
    weak = case("nước đầu", place(0), clause_ids=[], terminal="no")
    fixed = repaired(MISERE, diagnosis="tests_wrong", cases=[ROW])
    res, llm = run(engine, store, [decomposed(), diffed(MISERE), with_cases(weak), fixed])
    assert res.status == "finalized", res.detail
    assert "c1 chưa có case nào" in llm.requests[3].user


def test_repair_cannot_drop_cases(engine, store):
    wrong = case("tính nhầm", place(0, 3, 1, 4, 2), winner="0")
    drop = repaired(MISERE, diagnosis="tests_wrong", cases=[ROW])
    res, _ = run(engine, store, [decomposed(), diffed(MISERE), with_cases(ROW, wrong), *[drop] * 3])
    assert res.status == "failed" and "tính nhầm" in res.detail


QUESTION = {
    "question": "Chuỗi dài hơn k có tính không?",
    "options": ["Có", "Không"],
    "default": "Có",
    "reason": "r",
}


def test_question_answer_is_passed_on(engine, store):
    asked = []

    def ask(q):
        asked.append(q)
        return "Không"

    res, llm = run(engine, store, [decomposed(QUESTION), diffed(MISERE), with_cases(ROW)], ask=ask)
    assert res.ok and asked[0].options == ("Có", "Không")
    for r in llm.requests[1:]:
        assert '"answer":"Không"' in r.user


def test_without_anyone_to_ask_it_stops(engine, store):
    res, llm = run(engine, store, [decomposed(QUESTION)], ask=ask_nobody)
    assert res.status == "needs_input" and res.questions[0]["question"] == QUESTION["question"]
    assert steps(llm) == ["decompose"]


def test_ambiguity_found_while_repairing(engine, store):
    amb = repaired(MISERE, diagnosis="ambiguous", questions=[QUESTION])
    replies = [decomposed(), diffed(op("replace", OUTCOME, "draw")), with_cases(ROW), amb]
    res, _ = run(engine, store, replies)
    assert res.ok and store.meta("thu-misere", 1)["answers"][0]["answer"] == "Có"


UNUSED = op(
    "add",
    "/actions/-",
    {"id": "never", "args": [], "precondition": [{"compare": {"left": 0, "op": "eq", "right": 1}}]}
    | {"effects": ["end_turn"]},
)
IN_PHASE = op("add", "/turn/phases/@main/actions/-", "never")


@pytest.mark.parametrize("answer", [ACCEPT, FIX])
def test_simulation_warning_asks_user(engine, store, answer):
    asked = []

    def ask(q):
        asked.append(q)
        return answer

    replies = [decomposed(), diffed(MISERE, UNUSED, IN_PHASE), with_cases(ROW), repaired(MISERE)]
    res, _ = run(engine, store, replies, ask=ask)
    assert res.ok, res.detail
    assert "`never` không xuất hiện" in asked[0].question
    assert res.repairs == (0 if answer == ACCEPT else 1)


def test_unsupported_clause_stops(engine, store):
    reply = diffed(unsupported=[{"clause_id": "c1", "reason": "không có bài úp"}])
    res, _ = run(engine, store, [decomposed(), reply])
    assert res.status == "unsupported" and "không có bài úp" in res.detail


def test_budget_stops_before_the_call(engine, store):
    first = decomposed() | {"usage": {"input_tokens": 10_000, "output_tokens": 20_000}}
    res, llm = run(engine, store, [first, diffed(MISERE)], max_usd=0.5)
    assert res.status == "budget_exceeded"
    assert steps(llm) == ["decompose"]
    assert res.cost_usd == pytest.approx(0.44)
    assert json.loads((res.path / "run.json").read_text())["llm_calls"][0]["usd"] == pytest.approx(0.44)


def test_malformed_reply_is_retried_once(engine, store):
    bad = {"step": "decompose", "data": {"clauses": "?"}}
    res, _ = run(engine, store, [bad, decomposed(), diffed(MISERE), with_cases(ROW)])
    assert res.ok
    res, _ = run(engine, store, [bad, bad], vid="khac")
    assert res.status == "llm_error"


@pytest.mark.parametrize("vid", ["../x", "Hoa", "", "mnk"])
def test_rejects_bad_ids(engine, store, vid):
    with pytest.raises(ValueError):
        run(engine, store, [], vid=vid)
