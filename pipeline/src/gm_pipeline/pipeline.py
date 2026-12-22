"""Vòng chạy: phân rã → diff → kiểm → case → kiểm trên engine → sửa (≤ 3) → mô phỏng → hỏi → chốt."""

from __future__ import annotations

import json
import re
import tempfile
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from jsonschema import Draft202012Validator

from . import prompts
from .budget import Budget, BudgetExceeded
from .checks import (
    Issue,
    Report,
    build_diff,
    build_suite,
    check_simulation,
    check_spec,
    check_tests,
    coverage_issues,
)
from .engine import Engine, EngineError
from .llm import LLM, LlmError, Request
from .store import Store, cache_key, normalize

MAX_REPAIRS = 3
MAX_DESCRIPTION = 8_000
ACCEPT, FIX = "Chấp nhận", "Sửa"


@dataclass(frozen=True)
class Question:
    question: str
    options: tuple[str, ...]
    default: str
    reason: str
    source: str  # decompose | repair | simulation


# Trả câu trả lời, hoặc None khi không hỏi được ai (lần chạy dừng ở `needs_input`).
Asker = Callable[[Question], str | None]


def assume_defaults(q: Question) -> str | None:
    return q.default


def ask_nobody(q: Question) -> str | None:
    return None


@dataclass
class Result:
    # finalized | cached | needs_input | unsupported | failed | budget_exceeded | llm_error
    status: str
    detail: str = ""
    version: int | None = None
    path: Path | None = None
    cost_usd: float = 0.0
    repairs: int = 0
    questions: list[dict] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return self.status in ("finalized", "cached")


class _Stop(Exception):
    def __init__(self, status: str, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


class Pipeline:
    def __init__(self, engine: Engine, llm: LLM, store: Store, *, ask: Asker, max_usd: float, use_cache=True):
        self.engine = engine
        self.llm = llm
        self.store = store
        self.ask = ask
        self.max_usd = max_usd
        self.use_cache = use_cache

    def run(self, *, variant_id: str, base: str, description: str) -> Result:
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,62}", variant_id):
            raise ValueError("id biến thể chỉ gồm a-z, 0-9 và dấu gạch ngang, tối đa 63 ký tự")
        if (self.engine.root / "games" / variant_id).exists():
            raise ValueError(f"`{variant_id}` trùng id của game có sẵn")
        description = normalize(description)
        if not description or len(description) > MAX_DESCRIPTION:
            raise ValueError(f"mô tả phải có từ 1 đến {MAX_DESCRIPTION} ký tự")
        base_hash = self.engine.base_hash(base)
        key = cache_key(
            id=variant_id,
            base=base,
            base_hash=base_hash,
            description=description,
            model=self.llm.model,
            prompt=prompts.PROMPT_VERSION,
            assumed=self.ask is assume_defaults,
        )
        if self.use_cache and (hit := self.store.lookup(key)) and self._still_valid(*hit):
            return Result("cached", version=hit[1], path=self.store.path(*hit))
        with tempfile.TemporaryDirectory(prefix="gm-pipeline-") as tmp:
            run = _Run(self, variant_id, base, base_hash, description, Path(tmp))
            return run.execute(key)

    def _still_valid(self, variant_id: str, version: int) -> bool:
        """Engine có thể đã đổi từ lúc chốt: áp lại diff và chạy lại test (không tốn LLM)."""
        d = self.store.path(variant_id, version)
        try:
            with tempfile.TemporaryDirectory(prefix="gm-pipeline-") as tmp:
                same = (
                    self.engine.apply(d / "diff.json", Path(tmp) / "spec.json")
                    == self.store.meta(variant_id, version)["spec_hash"]
                )
            return same and self.engine.reftest(d / "tests.json", d / "spec.json").ok
        except (EngineError, OSError, KeyError, ValueError):
            return False


class _Run:
    """Trạng thái của một lần chạy."""

    def __init__(self, p: Pipeline, variant_id: str, base: str, base_hash: str, description: str, work: Path):
        self.p = p
        self.engine = p.engine
        self.id = variant_id
        self.base = base
        self.base_hash = base_hash
        self.base_spec = p.engine.base_spec(base)
        self.rule_schema = p.engine.schema("rule-spec")
        self.description = description
        self.work = work
        self.budget = Budget(p.max_usd, p.llm.price)
        self.history: list[dict] = []
        self.answers: list[dict] = []
        self.questions: list[dict] = []
        self.clauses: list[dict] = []
        self.repairs = 0

    def execute(self, key: str) -> Result:
        try:
            meta = self._build()
            version = self.p.store.finalize(self.id, self.work, meta | self._record(), key)
            res = Result("finalized", version=version, path=self.p.store.path(self.id, version))
        except _Stop as e:
            res = Result(e.status, e.detail)
        except BudgetExceeded as e:
            res = Result("budget_exceeded", str(e))
        except LlmError as e:
            res = Result("llm_error", str(e))
        res.cost_usd = self.budget.spent_usd
        res.repairs = self.repairs
        res.questions = self.questions
        if not res.ok:
            record = {"status": res.status, "detail": res.detail} | self._record()
            res.path = self.p.store.save_run(self.id, record, self.work)
        return res

    def _record(self) -> dict:
        return {
            "base": self.base,
            "base_hash": self.base_hash,
            "description": self.description,
            "model": self.p.llm.model,
            "prompt_version": prompts.PROMPT_VERSION,
            "clauses": self.clauses,
            "answers": self.answers,
            "repairs": self.repairs,
            "cost_usd": round(self.budget.spent_usd, 6),
            "max_usd": self.budget.limit_usd,
            "llm_calls": self.budget.calls,
            "history": self.history,
        }

    # --- LLM ---

    def _call(self, req: Request) -> dict:
        for attempt in (0, 1):
            tokens, worst = self.budget.allow(req.full_text(), req.max_tokens)
            sent = Request(req.step, req.system, req.user, req.schema, tokens)
            try:
                reply = self.p.llm.complete(sent)
            except LlmError as e:
                if e.usage:
                    self.budget.charge(req.step, e.usage.cost(self.budget.price), e.usage)
                elif e.maybe_billed:
                    self.budget.charge(req.step, worst)
                if e.retryable and attempt == 0:
                    continue
                raise
            self.budget.charge(req.step, reply.usage.cost(self.budget.price), reply.usage)
            error = next(Draft202012Validator(req.schema).iter_errors(reply.data), None)
            if error is None:
                self.history.append({"step": req.step, "reply": reply.data})
                return reply.data
        raise LlmError(f"câu trả lời ở bước `{req.step}` sai schema: {error.message[:300]}")

    # --- Hỏi người dùng ---

    def _ask(self, q: Question) -> str:
        entry = {"source": q.source, "question": q.question, "options": list(q.options), "default": q.default}
        self.questions.append(entry)
        answer = self.p.ask(q)
        if answer is None:
            raise _Stop("needs_input", q.question)
        entry["answer"] = answer
        self.history.append({"step": "ask", **entry})
        return answer

    def _ask_all(self, raw: list[dict], source: str) -> None:
        if self.p.ask is ask_nobody and raw:
            # Không có ai trả lời: trả về cả danh sách một lần thay vì chỉ câu đầu.
            self.questions += [{"source": source, **q} for q in raw]
            raise _Stop("needs_input", "; ".join(q["question"] for q in raw))
        for q in raw:
            options = tuple(q["options"])
            default = q["default"] or (options[0] if options else "")
            answer = self._ask(Question(q["question"], options, default, q["reason"], source))
            self.answers.append({"question": q["question"], "answer": answer})

    # --- Các bước ---

    def _build(self) -> dict:
        d = self._call(prompts.decompose(self.base_spec, self.description))
        self.clauses = d["clauses"]
        if not any(c["kind"] == "change" for c in self.clauses):
            raise _Stop("failed", "mô tả không có điểm nào khác game gốc")
        self._ask_all(d["questions"], "decompose")

        rules = (self.description, self.clauses, self.answers)
        g = self._call(prompts.generate_diff(self.base_spec, self.rule_schema, *rules))
        if g["unsupported"]:
            why = "; ".join(f"{u['clause_id']}: {u['reason']}" for u in g["unsupported"])
            raise _Stop("unsupported", why)
        raw_diff, cases = g["diff"], None

        while True:
            rep, cases = self._check(raw_diff, cases)
            self.history.append(
                {"step": "check", "round": self.repairs, "issues": [vars(i) for i in rep.issues]}
                | {"spec_hash": rep.spec_hash, "sims": rep.sims}
            )
            blocking = rep.errors
            if not blocking and rep.warnings:
                blocking = self._confirm(rep.warnings)
            if not blocking:
                return {
                    "spec_hash": rep.spec_hash,
                    "tests": {"passed": rep.tests.passed, "total": rep.tests.total},
                    "warnings": [str(w) for w in rep.warnings],
                    "sims": rep.sims,
                }
            if self.repairs == MAX_REPAIRS:
                why = "; ".join(map(str, blocking[:5]))
                raise _Stop("failed", f"còn lỗi sau {MAX_REPAIRS} vòng sửa: {why}")
            self.repairs += 1
            raw_diff, cases = self._repair(raw_diff, cases or [], blocking)

    def _confirm(self, warnings: list[Issue]) -> list[Issue]:
        text = "Mô phỏng thấy điều bất thường: " + "; ".join(w.message for w in warnings)
        reason = "Có thể là chủ ý của luật, hoặc là lỗi khi dịch."
        answer = self._ask(Question(text, (ACCEPT, FIX), ACCEPT, reason, "simulation"))
        return [] if answer == ACCEPT else warnings

    def _repair(self, raw_diff: dict, cases: list[dict], issues: list[Issue]) -> tuple[dict, list[dict] | None]:
        req = prompts.repair(
            self.base_spec,
            self.rule_schema,
            self.description,
            self.clauses,
            self.answers,
            raw_diff,
            cases,
            [str(i) for i in issues],
        )
        r = self._call(req)
        if r["diagnosis"] == "ambiguous":
            self._ask_all(r["questions"], "repair")
        if not cases:
            return r["diff"], None  # chưa có case: để bước sinh case viết, không nhận case từ bước đã thấy diff
        # Không cho bước sửa qua cửa bằng cách bỏ bớt case.
        new = r["cases"] if len(r["cases"]) >= len(cases) else cases
        return r["diff"], new

    def _check(self, raw_diff: dict, cases: list[dict] | None) -> tuple[Report, list[dict] | None]:
        diff, issues = build_diff(raw_diff, variant_id=self.id, base=self.base, base_hash=self.base_hash)
        if issues:
            return Report(issues), cases
        rep = check_spec(self.engine, diff, self.work)
        if rep.errors:
            return rep, cases
        if cases is None:
            # Case viết từ luật bằng lời; chỉ biết tên trong spec ứng viên, không thấy diff.
            req = prompts.generate_tests(
                self.base_spec, self._interface(), self.description, self.clauses, self.answers
            )
            cases = self._call(req)["cases"]
        suite, issues = build_suite(cases, variant_id=self.id, base=self.base, description=self.description)
        rep.issues += issues + coverage_issues(cases, self.clauses)
        check_tests(self.engine, suite, self.work, rep)
        if not rep.errors:
            check_simulation(self.engine, self.base, self.work, rep)
        return rep, cases

    def _interface(self) -> dict:
        spec = json.loads((self.work / "spec.json").read_text("utf-8"))
        return {
            "players": spec["players"],
            "parameters": spec.get("parameters", []),
            "presets": spec.get("presets", {}),
            "actions": [{"id": a["id"], "args": a.get("args", [])} for a in spec["actions"]],
        }
