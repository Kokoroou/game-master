#!/usr/bin/env python3
"""Nhận việc đánh giá cân bằng của Studio từ máy chủ, chạy `gm` trên máy này rồi nộp báo cáo.

Chạy từ gốc repo, trên máy riêng hoặc notebook Kaggle:
    python3 research/studio-eval/run.py                 # làm cho tới khi hết việc
    python3 research/studio-eval/run.py --hours 8 --wait

Khoá API của admin đọc từ biến môi trường GM_API_KEY hoặc Kaggle Secret cùng tên; không nhận qua dòng lệnh, không in ra,
không truyền cho tiến trình con. Spec do người dùng viết được coi là không tin cậy: engine chỉ đọc nó như dữ liệu, mỗi
lệnh `gm` chạy có hạn giờ và trần bộ nhớ.
"""

import argparse
import json
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
KEY_NAME = "GM_API_KEY"
SEED = 20261219
# Lượt giữ trên máy chủ dài 10 phút.
RENEW_SECONDS = 180
MEMORY_BYTES = 6 * 1024**3


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Không đi theo chuyển hướng, để khoá không bị gửi sang máy chủ khác."""

    def redirect_request(self, *args):
        return None


class ServerError(Exception):
    def __init__(self, status, message):
        super().__init__(f"HTTP {status}: {message}" if status else message)
        self.status = status


class SpecFailure(Exception):
    """`timeout` hoặc `engine`: lỗi do spec, không phải do máy chạy."""


def read_key():
    key = os.environ.get(KEY_NAME)
    if not key:
        try:
            from kaggle_secrets import UserSecretsClient

            key = UserSecretsClient().get_secret(KEY_NAME)
        except Exception:  # không ở Kaggle, hoặc chưa gắn secret
            key = None
    if not key:
        sys.exit(f"Thiếu khoá API: đặt biến môi trường hoặc Kaggle Secret tên {KEY_NAME}.")
    return key.strip()


def call(base, path, key, payload, tries=4):
    request = urllib.request.Request(
        f"{base}/api/admin/studio-runner/{path}",
        data=json.dumps(payload, separators=(",", ":")).encode(),
        method="POST",
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "game-master-studio/1"},
    )
    for attempt in range(1, tries + 1):
        try:
            with urllib.request.build_opener(NoRedirect).open(request, timeout=60) as res:
                return json.load(res)
        except urllib.error.HTTPError as e:
            error = ServerError(e.code, e.read(2000).decode(errors="replace"))
            if e.code < 500:
                raise error
        except (urllib.error.URLError, OSError, ValueError) as e:
            error = ServerError(0, str(getattr(e, "reason", e)))
        if attempt < tries:
            time.sleep(5 * attempt)
    raise error


def sizes(cells):
    """Số ván và số mô phỏng theo cỡ bàn: bàn càng lớn, mỗi ván càng tốn."""
    if cells <= 16:
        return {"random": 2000, "skill": 400, "mcts": 1000, "strong": 400}
    if cells <= 81:
        return {"random": 1000, "skill": 200, "mcts": 400, "strong": 200}
    if cells <= 225:
        return {"random": 500, "skill": 100, "mcts": 200, "strong": 80}
    return {"random": 200, "skill": 60, "mcts": 100, "strong": 40}


def limit_memory():
    import resource

    resource.setrlimit(resource.RLIMIT_AS, (MEMORY_BYTES, MEMORY_BYTES))


def gm_run(gm, arguments, timeout):
    env = {k: v for k, v in os.environ.items() if k != KEY_NAME}
    try:
        done = subprocess.run(
            [gm, *arguments],
            cwd=REPO,
            env=env,
            capture_output=True,
            text=True,
            timeout=max(1.0, timeout),
            preexec_fn=limit_memory if os.name == "posix" else None,
        )
    except subprocess.TimeoutExpired:
        raise SpecFailure("timeout") from None
    if done.returncode != 0:
        print(f"  gm {arguments[0]} lỗi: {done.stderr.strip()[:500]}")
        raise SpecFailure("engine")
    return done.stdout


def evaluate(gm, job, seconds):
    """Báo cáo gọn cho một việc: ván ngẫu nhiên, bot MCTS đấu ngẫu nhiên, và MCTS đấu nhau (bỏ nếu quá giờ)."""
    players, cells = job["players"], job["cells"]
    n = sizes(cells)
    max_moves = min(10_000, max(400, cells * 20))
    end = time.monotonic() + seconds
    with tempfile.TemporaryDirectory(prefix="gm-studio-") as tmp:
        spec = Path(tmp) / "spec.json"
        spec.write_text(job["spec"], "utf-8")
        common = ["--game", str(spec), "--players", str(players), "--seed", str(SEED), "--max-moves", str(max_moves)]
        report = None
        for shrink in (1, 8):
            bot = f"mcts:{max(20, n['mcts'] // shrink)}"
            try:
                out = gm_run(
                    gm,
                    ["report", *common, "--games", str(max(40, n["random"] // shrink)),
                     "--skill-games", str(max(20, n["skill"] // shrink)), "--skill-bot", bot, "--format", "json"],
                    min(end - time.monotonic(), seconds * (0.6 if shrink == 1 else 0.3)),
                )
                report = json.loads(out)
                break
            except SpecFailure as e:
                if str(e) != "timeout" or shrink != 1:
                    raise
                print("  quá giờ, thử lại với ít ván và ít mô phỏng hơn…", flush=True)
        strong = None
        bot = report["skill_vs_luck"]["skill_bot"]
        try:
            strong = json.loads(
                gm_run(gm, ["sim", *common, "--bots", ",".join([bot] * players), "--no-rotate",
                            "--games", str(n["strong"]), "--json"], end - time.monotonic())
            )
        except SpecFailure as e:
            print(f"  bỏ phần bot đấu nhau ({e}).")
    return summarize(job, report, strong)


def rate(p):
    return {"rate": p["rate"], "ci95": p["ci95"]}


def length(d):
    return {k: d[k] for k in ("mean", "median", "p95", "min", "max")}


def summarize(job, report, strong):
    first, skill, ending = report["first_player_advantage"], report["skill_vs_luck"], report["termination"]
    return {
        "players": job["players"],
        "cells": job["cells"],
        "random": {
            "bot": first["bot"],
            "games": first["games"],
            "seats": [rate(s["wins"]) for s in first["seats"]],
            "draws": rate(first["draws"]),
            "truncated": rate(ending["truncated"]),
            "length": length(report["game_length"]["decisions"]),
        },
        "strong": strong
        and {
            "bot": strong["bots"][0]["bot"],
            "games": strong["config"]["games"],
            "seats": [rate(b["wins"]) for b in strong["bots"]],
            "draws": rate(strong["draws"]),
            "truncated": rate(strong["truncated"]),
            "length": length(strong["decisions"]),
        },
        "skill": {
            "bot": skill["skill_bot"],
            "games": skill["games"],
            "wins": rate(skill["wins"]),
            "draws": rate(skill["draws"]),
            "fairShare": skill["fair_share"],
        },
    }


def process(base, key, gm, job, seconds):
    """Chạy một việc và nộp kết quả; gia hạn lượt giữ ở luồng nền."""
    stop = threading.Event()
    held = {"job": job["id"], "lease": job["lease"]}

    def renew():
        while not stop.wait(RENEW_SECONDS):
            try:
                call(base, "renew", key, held, tries=2)
            except ServerError as e:
                print(f"  không gia hạn được: {e}")

    thread = threading.Thread(target=renew, daemon=True)
    thread.start()
    try:
        try:
            result = {"report": evaluate(gm, job, seconds)}
        except SpecFailure as e:
            result = {"error": str(e)}
        except Exception as e:  # lỗi của script hoặc máy này: để người gửi được hoàn credit
            print(f"  lỗi máy chạy: {type(e).__name__}: {e}")
            result = {"error": "runner"}
        try:
            call(base, "result", key, {**held, **result})
            print(f"Việc {job['id']}: {result.get('error', 'xong')}.", flush=True)
        except ServerError as e:
            if e.status != 409:
                raise
            print(f"Việc {job['id']} không còn do máy này giữ, bỏ kết quả.")
    finally:
        stop.set()


def build_gm():
    env = {k: v for k, v in os.environ.items() if k != KEY_NAME}
    cargo = shutil.which("cargo", path=f"{env.get('PATH', '')}{os.pathsep}{Path.home() / '.cargo' / 'bin'}")
    if not cargo:
        sys.exit("Chưa có Rust: cài theo https://rustup.rs rồi chạy lại, hoặc truyền --gm.")
    env["PATH"] = f"{Path(cargo).parent}{os.pathsep}{env.get('PATH', '')}"
    subprocess.run([cargo, "build", "--release", "--locked", "-p", "gm-cli"], cwd=REPO, env=env, check=True)
    return str(Path(env.get("CARGO_TARGET_DIR", REPO / "target")) / "release/gm")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--url", default="https://game.kokoroou.com", help="máy chủ (cục bộ: http://localhost:8787)")
    p.add_argument("--hours", type=float, default=8, help="ngừng nhận việc mới sau chừng này giờ")
    p.add_argument("--job-seconds", type=int, default=1800, help="thời gian tối đa cho một việc")
    p.add_argument("--wait", action="store_true", help="hết việc thì chờ việc mới thay vì thoát")
    p.add_argument("--gm", help="file `gm` có sẵn (mặc định: build từ repo)")
    p.add_argument("--worker", help="tên máy (mặc định: tên ngẫu nhiên)")
    args = p.parse_args()
    base = args.url.rstrip("/")
    if not (base.startswith("https://") or base.startswith("http://localhost") or base.startswith("http://127.0.0.1")):
        sys.exit("Chỉ gửi khoá qua https (hoặc máy cục bộ).")
    key = read_key()
    gm = str(Path(args.gm).resolve()) if args.gm else build_gm()
    worker = args.worker or f"may-{secrets.token_hex(3)}"
    deadline = time.monotonic() + args.hours * 3600
    while time.monotonic() < deadline:
        try:
            job = call(base, "claim", key, {"worker": worker})["job"]
            if job:
                print(f"Việc {job['id']}: bàn {job['cells']} ô, {job['players']} người…", flush=True)
                process(base, key, gm, job, args.job_seconds)
                continue
        except ServerError as e:
            sys.exit(f"Máy chủ: {e}")
        if not args.wait:
            print("Không còn việc.")
            break
        time.sleep(60)


if __name__ == "__main__":
    main()
