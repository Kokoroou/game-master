"""Kiểm một ứng viên (diff + case) bằng schema và engine; mỗi lỗi thành một `Issue` để đưa vào bước sửa."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

from jsonschema import Draft202012Validator

from .engine import Engine, EngineError, RefResult

SIM_GAMES = 40
SIM_MAX_MOVES = 2_000
MAX_CONFIGS = 8
RECORD_SEEDS = 5


@dataclass(frozen=True)
class Issue:
    stage: str  # schema | engine | tests | simulation
    message: str
    # Lỗi thì phải sửa; cảnh báo thì hỏi người dùng.
    warning: bool = False

    def __str__(self) -> str:
        return f"[{self.stage}] {self.message}"


@dataclass
class Report:
    issues: list[Issue] = field(default_factory=list)
    spec_hash: str | None = None
    tests: RefResult | None = None
    sims: list[dict] = field(default_factory=list)

    @property
    def errors(self) -> list[Issue]:
        return [i for i in self.issues if not i.warning]

    @property
    def warnings(self) -> list[Issue]:
        return [i for i in self.issues if i.warning]


def build_diff(raw: dict, *, variant_id: str, base: str, base_hash: str) -> tuple[dict, list[Issue]]:
    """Dạng LLM trả về (`value_json`) → định dạng spec-diff của engine. id, base, base_hash do pipeline đặt."""
    ops, issues = [], []
    for i, op in enumerate(raw["ops"]):
        out = {"op": op["op"], "path": op["path"]}
        if op["op"] != "remove":
            try:
                out["value"] = json.loads(op["value_json"])
            except json.JSONDecodeError as e:
                issues.append(Issue("schema", f"phép {i} ({op['path']}): value_json không phải JSON: {e}"))
        ops.append(out)
    diff = {
        "diff_version": "0",
        "id": variant_id,
        "name": raw["name"],
        "description": raw["description"],
        "base": base,
        "base_hash": base_hash,
        "relation_note": raw["relation_note"],
        "ops": ops,
    }
    return diff, issues


def _moves(raw: list[dict]) -> list[dict]:
    return [{"action": m["action"], "args": {a["name"]: a["value"] for a in m["args"]}} for m in raw]


def build_suite(cases: list[dict], *, variant_id: str, base: str, description: str) -> tuple[dict, list[Issue]]:
    """Case của LLM → bộ test cùng định dạng với `*.ref.json`, chạy được bằng `gm reftest`."""
    out, issues = [], []
    for c in cases:
        name = " ".join(c["name"].split())
        expect: dict = {}
        for k in ("legal", "illegal"):
            if c[k]:
                expect[k] = _moves(c[k])
        if c["legal_count"] >= 0:
            expect["legal_count"] = c["legal_count"]
        if c["terminal"] != "unchecked":
            expect["terminal"] = c["terminal"] == "yes"
        if c["winner"] != "unchecked":
            expect["winner"] = None if c["winner"] == "draw" else int(c["winner"])
        if c["returns"]:
            expect["returns"] = c["returns"]
        if c["state_json"].strip():
            try:
                expect["state"] = json.loads(c["state_json"])
            except json.JSONDecodeError as e:
                issues.append(Issue("tests", f"case `{name}`: state_json không phải JSON: {e}"))
        if not expect:
            issues.append(Issue("tests", f"case `{name}` không kiểm điều gì"))
        case: dict = {"name": name, "seed": max(c["seed"], 0), "moves": _moves(c["moves"]), "expect": expect}
        if c["preset"]:
            case["preset"] = c["preset"]
        if c["params"]:
            case["params"] = {p["name"]: p["value"] for p in c["params"]}
        if c["players"] > 0:
            case["players"] = c["players"]
        out.append(case)
    suite = {
        "ref_version": "0",
        "variant": variant_id,
        "base": base,
        "rule_text": description,
        "cases": out,
    }
    return suite, issues


def coverage_issues(cases: list[dict], clauses: list[dict]) -> list[Issue]:
    covered = {cid for c in cases for cid in c["clause_ids"]}
    return [
        Issue("tests", f"mệnh đề {c['id']} chưa có case nào: {c['text']}")
        for c in clauses
        if c["kind"] == "change" and c["id"] not in covered
    ]


def _schema_issues(stage: str, schema: dict, value: dict) -> list[Issue]:
    errors = sorted(Draft202012Validator(schema).iter_errors(value), key=lambda e: list(map(str, e.path)))
    return [Issue(stage, f"/{'/'.join(map(str, e.path))}: {e.message[:500]}") for e in errors[:10]]


def write_json(path: Path, value: object) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", "utf-8")


def check_spec(engine: Engine, diff: dict, work: Path) -> Report:
    """Schema của diff → áp bằng engine → schema của spec. Ghi `diff.json`, `spec.json` vào `work`."""
    rep = Report(_schema_issues("schema", engine.schema("spec-diff"), diff))
    if rep.issues:
        return rep
    write_json(work / "diff.json", diff)
    try:
        rep.spec_hash = engine.apply(work / "diff.json", work / "spec.json")
        unchanged = engine.same_rules(diff["base"], work / "spec.json")
    except EngineError as e:
        rep.issues.append(Issue("engine", str(e)))
        return rep
    spec = json.loads((work / "spec.json").read_text("utf-8"))
    rep.issues += _schema_issues("schema", engine.schema("rule-spec"), spec)
    if unchanged:
        rep.issues.append(Issue("engine", "diff không đổi luật nào so với game gốc"))
    return rep


def check_tests(engine: Engine, suite: dict, work: Path, rep: Report) -> None:
    rep.issues += _schema_issues("tests", engine.schema("ref-suite"), suite)
    if rep.errors:
        return
    write_json(work / "tests.json", suite)
    try:
        rep.tests = engine.reftest(work / "tests.json", work / "spec.json")
        rep.issues += [Issue("tests", f"case trượt: {f}") for f in rep.tests.failures]
        if not suite["cases"]:
            rep.issues.append(Issue("tests", "không có case nào"))
        elif rep.tests.ok and engine.reftest(work / "tests.json", suite["base"]).ok:
            rep.issues.append(
                Issue("tests", "mọi case cũng qua trên game gốc: chưa có case nào phân biệt biến thể với gốc")
            )
    except EngineError as e:
        rep.issues.append(Issue("tests", str(e)))


def check_simulation(engine: Engine, base: str, work: Path, rep: Report) -> None:
    """Vài chục ván ngẫu nhiên cho mỗi cấu hình: bắt spec chạy được nhưng không chơi được."""
    spec_path = work / "spec.json"
    spec = json.loads(spec_path.read_text("utf-8"))
    lo, hi = spec["players"]["min"], spec["players"]["max"]
    configs = [(p, n) for p in (None, *spec.get("presets", {})) for n in sorted({lo, hi})]
    base_spec = engine.base_spec(base)

    def base_rate(key: str) -> float:
        n = base_spec["players"]["min"]
        d = engine.sim(base, preset=None, players=n, games=SIM_GAMES, max_moves=SIM_MAX_MOVES)
        return d[key]["rate"]

    for preset, players in configs[:MAX_CONFIGS]:
        label = f"cấu hình {preset or 'mặc định'}, {players} người"

        def add(msg: str, warning: bool = False, label: str = label) -> None:
            rep.issues.append(Issue("simulation", f"{label}: {msg}", warning))

        try:
            d = engine.sim(spec_path, preset=preset, players=players, games=SIM_GAMES, max_moves=SIM_MAX_MOVES)
            length, draws, cut = d["decisions"], d["draws"]["rate"], d["truncated"]["rate"]
            wins = [b["wins"]["rate"] for b in d["bots"]]
            rep.sims.append(
                {"preset": preset, "players": players, "games": SIM_GAMES, "decisions": length}
                | {"draws": draws, "truncated": cut, "wins_by_seat": wins}
            )
            if length["max"] == 0:
                add("người đi trước không có nước nào, ván kết thúc ngay")
                continue
            if length["min"] == 0:
                add("có ván kết thúc khi chưa ai đi nước nào", warning=True)
            if cut > 0:
                add(
                    f"{cut:.0%} ván ngẫu nhiên không kết thúc sau {SIM_MAX_MOVES} nước",
                    warning=cut < 0.2 or base_rate("truncated") >= cut / 2,
                )
            if draws == 1:
                add("mọi ván ngẫu nhiên đều hoà", warning=base_rate("draws") > 0.9)
            if max(wins) == 1:
                add(f"ghế {wins.index(1)} thắng mọi ván ngẫu nhiên", warning=True)
        except EngineError as e:
            add(str(e))
    if rep.errors:
        return

    new_actions = {a["id"] for a in spec["actions"]} - {a["id"] for a in base_spec["actions"]}
    if not new_actions:
        return
    try:
        for seed in range(RECORD_SEEDS):
            rec = engine.random_record(spec_path, seed, lo, work / "record.json")
            new_actions -= {m["action"] for m in rec["moves"]}
        for a in sorted(new_actions):
            msg = f"hành động mới `{a}` không xuất hiện trong {RECORD_SEEDS} ván ngẫu nhiên"
            rep.issues.append(Issue("simulation", msg, warning=True))
    except EngineError as e:
        rep.issues.append(Issue("simulation", str(e)))
