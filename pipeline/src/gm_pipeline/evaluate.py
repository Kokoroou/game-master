"""Chấm pipeline trên bộ biến thể tham chiếu viết tay.

`*.ref.json` vừa chứa đề bài (`rule_text`) vừa chứa đáp án (`cases`). `load_task` chỉ lấy đề bài; đường dẫn file chỉ
được đưa cho `gm reftest` sau khi pipeline đã chốt spec. Kết quả chấm không bao giờ quay lại LLM.
"""

from __future__ import annotations

import hashlib
import json
import tempfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from .checks import write_json
from .engine import Engine, EngineError, RefResult
from .llm import LLM
from .pipeline import Pipeline, assume_defaults
from .store import Store


@dataclass(frozen=True)
class Task:
    variant: str
    base: str
    rule_text: str
    suite_path: Path


def load_task(path: Path) -> Task:
    d = json.loads(path.read_text("utf-8"))
    return Task(d["variant"], d["base"], d["rule_text"], path)


def load_tasks(engine: Engine, only: list[str] | None = None) -> list[Task]:
    tasks = [load_task(p) for p in sorted(engine.root.glob("games/*/variants/*.ref.json"))]
    if only:
        if unknown := set(only) - {t.variant for t in tasks}:
            raise ValueError(f"không có biến thể tham chiếu: {', '.join(sorted(unknown))}")
        tasks = [t for t in tasks if t.variant in only]
    return tasks


def _names(suite: dict) -> tuple[set[str], set[str]]:
    actions, presets = set(), set()
    for c in suite["cases"]:
        e = c["expect"]
        for m in (*c.get("moves", []), *e.get("legal", []), *e.get("illegal", [])):
            actions.add(m["action"])
        if c.get("preset"):
            presets.add(c["preset"])
    return actions - {"chance", "pass"}, presets


def align_names(suite: dict, spec: dict, base: dict) -> tuple[dict, dict[str, str]] | None:
    """Đổi tên trong bộ test cho khớp spec sinh ra, khi ghép được duy nhất.

    Đề bài không nói tên hành động hay preset mới, nên LLM đặt tên khác bộ test không phải là sai luật. Chỉ ghép khi
    mỗi bên có đúng một tên mới; đối số cũng vậy. Trả None khi không ghép được, map rỗng khi không cần ghép.
    """
    want_actions, want_presets = _names(suite)
    acts = {a["id"]: [x["name"] for x in a.get("args", [])] for a in spec["actions"]}
    renames: dict[str, str] = {}

    def pair(wanted: set[str], have: set[str], known: set[str]) -> tuple[str, str] | None | bool:
        missing, new = wanted - have, have - known - wanted
        if not missing:
            return None
        return (missing.pop(), new.pop()) if len(missing) == len(new) == 1 else False

    action = pair(want_actions, set(acts), {a["id"] for a in base["actions"]})
    preset = pair(want_presets, set(spec.get("presets", {})), set(base.get("presets", {})))
    if action is False or preset is False:
        return None
    out = json.loads(json.dumps(suite))
    if action:
        renames[f"action {action[0]}"] = action[1]
    if preset:
        renames[f"preset {preset[0]}"] = preset[1]
    for c in out["cases"]:
        if preset and c.get("preset") == preset[0]:
            c["preset"] = preset[1]
        e = c["expect"]
        for m in (*c.get("moves", []), *e.get("legal", []), *e.get("illegal", [])):
            if action and m["action"] == action[0]:
                m["action"] = action[1]
                args = acts[action[1]]
                if len(m.get("args", {})) == len(args) == 1:
                    m["args"] = {args[0]: next(iter(m["args"].values()))}
    return out, renames


def _score(r: RefResult) -> dict:
    return {"passed": r.passed, "total": r.total, "failures": list(r.failures)}


def grade(engine: Engine, task: Task, spec_path: Path) -> dict:
    out: dict = {"strict": _score(engine.reftest(task.suite_path, spec_path)), "renames": {}, "aligned": None}
    if out["strict"]["failures"]:
        suite = json.loads(task.suite_path.read_text("utf-8"))
        spec = json.loads(spec_path.read_text("utf-8"))
        aligned = align_names(suite, spec, engine.base_spec(task.base))
        out["name_mismatch"] = aligned is None
        if aligned and aligned[1]:
            with tempfile.TemporaryDirectory(prefix="gm-eval-") as tmp:
                p = Path(tmp) / "suite.json"
                write_json(p, aligned[0])
                out["aligned"] = _score(engine.reftest(p, spec_path))
            out["renames"] = aligned[1]
    best = out["aligned"] or out["strict"]
    out["correct"] = best["passed"] == best["total"] > 0
    return out


def evaluate(
    engine: Engine,
    llm: LLM,
    store: Store,
    tasks: list[Task],
    *,
    max_usd: float,
    max_total_usd: float,
    use_cache: bool = False,
    log: Callable[[str], None] = lambda s: None,
) -> dict:
    rows, spent = [], 0.0
    for t in tasks:
        row: dict = {"variant": t.variant, "base": t.base}
        rows.append(row)
        left = max_total_usd - spent
        if left <= 0:
            row |= {"status": "skipped", "correct": False}
            continue
        # id trung tính: id thật ("mnk-gravity") đã gợi ý lời giải.
        neutral = f"eval-{t.base}-{hashlib.sha256(t.rule_text.encode()).hexdigest()[:8]}"
        p = Pipeline(engine, llm, store, ask=assume_defaults, max_usd=min(max_usd, left), use_cache=use_cache)
        res = p.run(variant_id=neutral, base=t.base, description=t.rule_text)
        spent += res.cost_usd
        row |= {"status": res.status, "detail": res.detail, "repairs": res.repairs, "correct": False}
        row |= {"cost_usd": round(res.cost_usd, 6), "questions": res.questions, "path": str(res.path)}
        if res.ok:
            try:
                row |= grade(engine, t, res.path / "spec.json")
            except EngineError as e:
                row["detail"] = str(e)
        log(f"{t.variant}: {res.status}, {'đúng' if row['correct'] else 'chưa đúng'}, ${res.cost_usd:.4f}")
    return {
        "model": llm.model,
        "correct": sum(r["correct"] for r in rows),
        "total": len(rows),
        "cost_usd": round(spent, 6),
        "variants": rows,
    }


def to_markdown(rep: dict) -> str:
    lines = [
        f"{rep['model']}: đúng {rep['correct']}/{rep['total']} biến thể, ${rep['cost_usd']:.4f}",
        "",
        "| Biến thể | Trạng thái | Đúng | Case (nguyên tên) | Case (ghép tên) | Vòng sửa | USD |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    for r in rep["variants"]:

        def frac(k: str, r: dict = r) -> str:
            return f"{r[k]['passed']}/{r[k]['total']}" if r.get(k) else "–"

        cells = [
            r["variant"],
            r["status"],
            "có" if r["correct"] else "không",
            frac("strict"),
            frac("aligned"),
        ]
        cells += [str(r.get("repairs", "–")), f"{r.get('cost_usd', 0):.4f}"]
        lines.append(f"| {' | '.join(cells)} |")
    return "\n".join(lines) + "\n"
