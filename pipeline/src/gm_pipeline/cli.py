"""`gm-pipeline`: build (một biến thể), eval (bộ tham chiếu), history (các phiên bản đã chốt)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .engine import Engine, EngineError
from .evaluate import evaluate, load_tasks, to_markdown
from .llm import DEFAULT_MODEL, LLM, AnthropicLlm, LlmError, ScriptedLlm
from .pipeline import Pipeline, Question, ask_nobody, assume_defaults
from .store import Store

EXIT = {"finalized": 0, "cached": 0, "needs_input": 3}


def ask_terminal(q: Question) -> str | None:
    print(f"\n{q.question}\n  ({q.reason})", file=sys.stderr)
    for i, o in enumerate(q.options, 1):
        print(f"  {i}. {o}{' [mặc định]' if o == q.default else ''}", file=sys.stderr)
    print("Số, câu trả lời khác, hoặc Enter để lấy mặc định: ", end="", file=sys.stderr, flush=True)
    line = sys.stdin.readline()
    if not line:
        return None
    line = line.strip()
    if line.isdigit() and 1 <= int(line) <= len(q.options):
        return q.options[int(line) - 1]
    return line or q.default


def _llm(args: argparse.Namespace) -> LLM:
    if args.llm == "scripted":
        if not args.script:
            raise ValueError("--llm scripted cần --script <file>")
        return ScriptedLlm(json.loads(args.script.read_text("utf-8")))
    return AnthropicLlm(args.model, effort=args.effort)


def _usd(s: str) -> float:
    v = float(s)
    if not 0 < v < 1000:
        raise argparse.ArgumentTypeError("phải lớn hơn 0 và nhỏ hơn 1000")
    return v


def _parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="gm-pipeline", description=__doc__)
    ap.add_argument("--root", type=Path, help="gốc repo (mặc định: tự tìm)")
    ap.add_argument("--store", type=Path, help="kho kết quả (mặc định: <gốc>/pipeline/.store)")
    sub = ap.add_subparsers(dest="cmd", required=True)

    llm = argparse.ArgumentParser(add_help=False)
    llm.add_argument("--llm", choices=("anthropic", "scripted"), required=True, help="anthropic tốn tiền")
    llm.add_argument("--script", type=Path, help="file JSON các câu trả lời cho --llm scripted")
    llm.add_argument("--model", default=DEFAULT_MODEL)
    llm.add_argument("--effort", choices=("low", "medium", "high", "xhigh", "max"), default="medium")
    llm.add_argument("--max-usd", type=_usd, default=2.0, help="trần chi phí mỗi biến thể (mặc định 2)")

    b = sub.add_parser("build", parents=[llm], help="dịch một mô tả thành biến thể")
    b.add_argument("--id", required=True)
    b.add_argument("--base", required=True, help="id game gốc, ví dụ mnk")
    text = b.add_mutually_exclusive_group(required=True)
    text.add_argument("--text")
    text.add_argument("--file", type=Path)
    who = b.add_mutually_exclusive_group()
    who.add_argument("--assume-defaults", action="store_true", help="tự lấy lựa chọn mặc định, không hỏi")
    who.add_argument("--no-input", action="store_true", help="có câu hỏi thì dừng, in câu hỏi (mã thoát 3)")
    b.add_argument("--no-cache", action="store_true")

    e = sub.add_parser("eval", parents=[llm], help="chấm trên bộ biến thể tham chiếu viết tay")
    e.add_argument("--only", nargs="+", metavar="ID")
    e.add_argument("--max-total-usd", type=_usd, default=10.0, help="trần chi phí cả lượt (mặc định 10)")
    e.add_argument("--cache", action="store_true", help="dùng lại spec đã chốt ở lượt trước")
    e.add_argument("--out", type=Path, help="ghi báo cáo JSON")

    h = sub.add_parser("history", help="các phiên bản đã chốt của một biến thể")
    h.add_argument("id")
    return ap


def _run(args: argparse.Namespace) -> int:
    engine = Engine(args.root)
    store = Store((args.store or engine.root / "pipeline" / ".store").resolve())
    if args.cmd == "history":
        for v in store.versions(args.id):
            m = store.meta(args.id, v)
            print(f"v{v}  {m['created_at']}  {m['spec_hash'][:12]}  {m['model']}  ${m['cost_usd']:.4f}")
        return 0
    if args.cmd == "eval":
        tasks = load_tasks(engine, args.only)
        rep = evaluate(
            engine,
            _llm(args),
            store,
            tasks,
            max_usd=args.max_usd,
            max_total_usd=args.max_total_usd,
            use_cache=args.cache,
            log=lambda s: print(s, file=sys.stderr),
        )
        if args.out:
            args.out.write_text(json.dumps(rep, ensure_ascii=False, indent=2) + "\n", "utf-8")
        print(to_markdown(rep), end="")
        return 0
    ask = assume_defaults if args.assume_defaults else ask_nobody if args.no_input else ask_terminal
    text = args.text if args.text is not None else args.file.read_text("utf-8")
    p = Pipeline(engine, _llm(args), store, ask=ask, max_usd=args.max_usd, use_cache=not args.no_cache)
    res = p.run(variant_id=args.id, base=args.base, description=text)
    out = {k: v for k, v in vars(res).items() if v not in ("", None, [])}
    print(json.dumps(out, ensure_ascii=False, indent=2, default=str))
    return EXIT.get(res.status, 1)


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        return _run(args)
    except (EngineError, LlmError, ValueError, OSError) as e:
        print(f"lỗi: {e}", file=sys.stderr)
        return 1
