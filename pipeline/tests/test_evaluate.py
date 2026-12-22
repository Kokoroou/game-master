from __future__ import annotations

import json

from conftest import raw_diff

from gm_pipeline.checks import _moves
from gm_pipeline.cli import main
from gm_pipeline.evaluate import align_names, evaluate, load_tasks, to_markdown
from gm_pipeline.llm import ScriptedLlm


def _llm_moves(moves):
    return [
        {"action": m["action"], "args": [{"name": k, "value": v} for k, v in m.get("args", {}).items()]} for m in moves
    ]


def golden_replies(task, rename=None) -> list[dict]:
    """Kịch bản "LLM hoàn hảo": diff và case viết tay của repo, chuyển sang dạng câu trả lời LLM."""

    def ren(x):
        return json.loads(json.dumps(x).replace(*rename)) if rename else x

    suite = ren(json.loads(task.suite_path.read_text("utf-8")))
    gold = ren(json.loads(task.suite_path.with_name(f"{task.variant}.json").read_text("utf-8")))
    ops = [
        {"op": o["op"], "path": o["path"], "value_json": json.dumps(o["value"]) if "value" in o else ""}
        for o in gold["ops"]
    ]
    cases = []
    for c in suite["cases"]:
        e = c["expect"]
        winner = "unchecked" if "winner" not in e else "draw" if e["winner"] is None else str(e["winner"])
        cases.append(
            {
                "name": c["name"],
                "clause_ids": ["c1"],
                "preset": c.get("preset", ""),
                "params": [{"name": k, "value": v} for k, v in c.get("params", {}).items()],
                "players": c.get("players", 0),
                "seed": c.get("seed", 0),
                "moves": _llm_moves(c.get("moves", [])),
                "legal": _llm_moves(e.get("legal", [])),
                "illegal": _llm_moves(e.get("illegal", [])),
                "legal_count": e.get("legal_count", -1),
                "terminal": {None: "unchecked", True: "yes", False: "no"}[e.get("terminal")],
                "winner": winner,
                "returns": e.get("returns", []),
                "state_json": json.dumps(e["state"]) if "state" in e else "",
            }
        )
    clause = {"id": "c1", "text": "Khác game gốc", "kind": "change"}
    return [
        {"step": "decompose", "data": {"clauses": [clause], "questions": []}},
        {"step": "generate_diff", "data": {"diff": raw_diff(*ops), "unsupported": []}},
        {"step": "generate_tests", "data": {"cases": cases}},
    ]


def _eval(engine, store, tasks, replies, **kw):
    llm = ScriptedLlm(replies)
    kw = {"max_usd": 5.0, "max_total_usd": 100.0} | kw
    return evaluate(engine, llm, store, tasks, **kw), llm


def test_golden_answers_score_full_marks_on_every_reference_variant(engine, store):
    tasks = load_tasks(engine)
    assert len(tasks) >= 10
    rep, _ = _eval(engine, store, tasks, [r for t in tasks for r in golden_replies(t)])
    wrong = [(r["variant"], r["status"], r.get("detail")) for r in rep["variants"] if not r["correct"]]
    assert not wrong
    assert f"đúng {len(tasks)}/{len(tasks)}" in to_markdown(rep)


def test_llm_never_sees_reference_answers(engine, store):
    """Lượt trả lời sai: có cả bước sửa, là nơi dễ lộ đáp án nhất."""
    tasks = load_tasks(engine)
    replies = []
    for t in tasks:
        a, d, _ = golden_replies(t)
        broken = raw_diff({"op": "remove", "path": "/khong-co", "value_json": ""})
        d["data"]["diff"] = broken
        fix = {"diagnosis": "diff_wrong", "explanation": "", "diff": broken, "cases": [], "questions": []}
        replies += [a, d, *[{"step": "repair", "data": fix}] * 3]
    rep, llm = _eval(engine, store, tasks, replies)
    assert rep["correct"] == 0 and any(r.step == "repair" for r in llm.requests)
    seen = "\n".join(r.full_text() for r in llm.requests)
    for t in tasks:
        suite = json.loads(t.suite_path.read_text("utf-8"))
        gold = json.loads(t.suite_path.with_name(f"{t.variant}.json").read_text("utf-8"))
        assert t.rule_text in seen
        for secret in (t.variant, str(t.suite_path), gold["relation_note"], gold["description"]):
            assert secret not in seen, secret
        for c in suite["cases"]:
            assert c["name"] not in seen


def test_different_names_are_aligned(engine, store):
    tasks = load_tasks(engine, ["ludo-retreat", "mnk-gravity"])
    replies = golden_replies(tasks[0], ('"retreat"', '"step_back"'))
    replies += golden_replies(tasks[1], ("connect-4", "drop-6x7"))
    rep, _ = _eval(engine, store, tasks, replies)
    for row, renames in zip(
        rep["variants"], ({"action retreat": "step_back"}, {"preset connect-4": "drop-6x7"}), strict=True
    ):
        assert row["strict"]["failures"] and row["renames"] == renames and row["correct"]


def test_align_gives_up_when_not_unique():
    suite = {"cases": [{"preset": "p", "moves": [], "expect": {}}]}
    base = {"actions": [], "presets": {}}
    assert align_names(suite, {"actions": [], "presets": {"a": {}, "b": {}}}, base) is None
    assert align_names(suite, {"actions": [], "presets": {"p": {}}}, base)[1] == {}


def test_wrong_rules_are_graded_wrong(engine, store):
    # Bản dịch tự nhất quán nhưng sai đề (caro thua thay vì cấm chuỗi dài): chỉ bộ tham chiếu phát hiện được.
    exact, misere = load_tasks(engine, ["mnk-exact", "mnk-misere"])
    rep, _ = _eval(engine, store, [exact], golden_replies(misere))
    row = rep["variants"][0]
    assert row["status"] == "finalized" and not row["correct"]


def test_total_budget_skips_the_rest(engine, store):
    tasks = load_tasks(engine, ["mnk-exact", "mnk-misere"])
    replies = golden_replies(tasks[0])
    replies[0]["usage"] = {"output_tokens": 50_000}
    rep, _ = _eval(engine, store, tasks, replies, max_total_usd=1.0)
    assert [r["status"] for r in rep["variants"]] == ["budget_exceeded", "skipped"]


def test_moves_roundtrip():
    m = [{"action": "chance", "args": {"outcome": 3}}, {"action": "pass", "args": {}}]
    assert _moves(_llm_moves(m)) == m


def test_cli_build_and_history(engine, tmp_path, capsys):
    task = load_tasks(engine, ["mnk-misere"])[0]
    script = tmp_path / "s.json"
    script.write_text(json.dumps(golden_replies(task)))
    base = ["--store", str(tmp_path / "store")]
    build = ["build", "--id", "caro-thua", "--base", "mnk", "--text", task.rule_text]
    assert main([*base, *build, "--llm", "scripted", "--script", str(script), "--no-input"]) == 0
    assert json.loads(capsys.readouterr().out)["status"] == "finalized"
    assert main([*base, "history", "caro-thua"]) == 0
    assert capsys.readouterr().out.startswith("v1 ")


def test_cli_needs_key_for_real_llm(tmp_path, capsys):
    args = ["--store", str(tmp_path), "build", "--id", "x", "--base", "mnk", "--text", "t"]
    assert main([*args, "--llm", "anthropic"]) == 1
    assert "ANTHROPIC_API_KEY" in capsys.readouterr().err
