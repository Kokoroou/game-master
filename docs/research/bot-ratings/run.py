#!/usr/bin/env python3
"""Đấu bot với bot trên máy khác (ví dụ notebook Kaggle) rồi tải xếp hạng lên trang quản trị.

Chạy từ gốc repo:
    python3 docs/research/bot-ratings/run.py --line tictactoe --hours 10 --upload   # đánh giá cả một dòng game
    python3 docs/research/bot-ratings/run.py --hours 8 --upload                     # mọi thang trong plan.json

Với `--line`, báo cáo cân bằng của từng thang được sinh trước (báo cáo đã có thì bỏ qua), rồi đấu xếp hạng trong thời gian
còn lại. Engine và bot chạy bằng CPU, nên GPU không làm nhanh hơn. Chạy lại lệnh thì tiếp tục từ kết quả đang có;
`--previous <thư mục>` lấy thêm kết quả của lần chạy trước (ví dụ Output cũ gắn làm Input trên Kaggle).
Khoá API của admin đọc từ biến môi trường GM_API_KEY hoặc Kaggle Secrets cùng tên; không nhận qua tham số dòng lệnh,
không in ra và không ghi vào file.
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
PUBLISHED = Path(__file__).resolve().parent / "ratings.json"
PLAN = Path(__file__).resolve().parent / "plan.json"
BOTS = REPO / "games/bots.json"
# Cùng seed với báo cáo đã công bố trong docs/research/balance.
REPORT_SEED = 20261219
KEY_NAME = "GM_API_KEY"
URL = "https://game.kokoroou.com/api/admin/bot-ratings"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Không đi theo chuyển hướng, để khoá không bị gửi sang máy chủ khác."""

    def redirect_request(self, *args):
        return None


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


def upload(path, key):
    """Trả về `None` khi tải lên được, ngược lại là lý do."""
    # Gửi dạng gọn: máy chủ giới hạn cỡ body.
    body = json.dumps(json.loads(Path(path).read_text()), separators=(",", ":")).encode()
    request = urllib.request.Request(
        URL,
        data=body,
        method="POST",
        headers={
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "User-Agent": "game-master-ratings/1",
        },
    )
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=60) as res:
            done = json.load(res)
    except urllib.error.HTTPError as e:
        return f"HTTP {e.code} {e.read(2000).decode(errors='replace')}"
    except (urllib.error.URLError, OSError) as e:
        return str(getattr(e, "reason", e))
    print(f"Đã tải lên {done['games']} ván của {done['scales']} thang điểm; sổ kết quả thêm {done.get('recorded', 0)} dòng.")
    return None


def line_scales(plan_path, line):
    """Các thang của một dòng game, kèm game, preset và báo cáo cân bằng cần sinh."""
    plan = json.loads(Path(plan_path).read_text())
    bots = {g["id"]: g for g in json.loads(BOTS.read_text())["games"]}
    scales = [(bots[s["id"]], s.get("report")) for s in plan["scales"] if s.get("line") == line]
    if not scales:
        lines = sorted({s["line"] for s in plan["scales"] if "line" in s})
        sys.exit(f"Không có dòng game `{line}`; các dòng trong kế hoạch: {', '.join(lines)}.")
    return scales


def previous_files(folder, seed):
    """File kết quả đấu của lần chạy trước trong `folder`, chỉ lấy file cùng seed của kế hoạch."""
    found = []
    for path in sorted(Path(folder).rglob("*.json")) if folder and Path(folder).is_dir() else []:
        try:
            data = json.loads(path.read_text())
        except (OSError, ValueError):
            continue
        if isinstance(data, dict) and data.get("seed") == seed and "anchor_elo" in data:
            found.append(path.resolve())
    return found


def reports(gm, scales, out, previous, env, deadline):
    """Báo cáo cân bằng vào `out/balance`; chép lại báo cáo đã sinh ở lần trước."""
    folder = out / "balance"
    folder.mkdir(parents=True, exist_ok=True)
    for bots, report in scales:
        if not report:
            continue
        name = "-".join(filter(None, [bots["game"], bots.get("preset")]))
        target = folder / name
        done = [target.with_suffix(".json"), target.with_suffix(".md")]
        old = sorted(Path(previous).rglob(f"balance/{name}.json")) if previous and Path(previous).is_dir() else []
        if old and not done[0].exists() and old[-1].with_suffix(".md").exists():
            for to in done:
                shutil.copyfile(old[-1].with_suffix(to.suffix), to)
        if all(f.exists() for f in done):
            print(f"Báo cáo {name}: đã có.")
            continue
        if time.monotonic() >= deadline:
            print(f"Báo cáo {name}: hết giờ, để lần chạy sau.")
            continue
        print(f"Báo cáo {name}…", flush=True)
        cmd = [gm, "report", "--game", bots["game"], "--players", "2", "--seed", str(REPORT_SEED)]
        if bots.get("preset"):
            cmd += ["--preset", bots["preset"]]
        cmd += ["--games", str(report["games"]), "--skill-games", str(report["skill_games"])]
        cmd += ["--skill-bot", report["skill_bot"], "--format", "both"]
        # Ghi tên tạm rồi đổi: báo cáo dở dang không bị coi là đã xong.
        part = folder / f"{name}-part"
        if subprocess.run([*cmd, "--out", str(part)], cwd=REPO, env=env).returncode != 0:
            print(f"CẢNH BÁO: báo cáo {name} lỗi, bỏ qua.")
            continue
        for to in done:
            part.with_suffix(to.suffix).replace(to)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--out", type=Path, default=Path("bot-ratings-out"), help="thư mục kết quả")
    p.add_argument("--line", help="đánh giá cả một dòng game của plan.json, ví dụ tictactoe")
    p.add_argument("--hours", type=float, default=8, help="ngừng nhận việc mới sau chừng này giờ")
    p.add_argument("--shard", default="1/1", help="phần K/N khi chia nhiều máy (báo cáo cân bằng chỉ sinh ở phần 1)")
    p.add_argument("--only", help="chỉ đấu các thang này, cách nhau bằng dấu phẩy, ví dụ chess,xiangqi")
    p.add_argument("--merge", type=Path, nargs="*", default=[], help="file kết quả của các phần khác")
    p.add_argument("--previous", type=Path, help="thư mục chứa kết quả lần chạy trước")
    p.add_argument("--plan", type=Path, default=PLAN, help="kế hoạch đấu")
    p.add_argument("--upload", action="store_true", help="tải kết quả lên sau khi đấu")
    args = p.parse_args()

    # Đọc khoá và kế hoạch trước: sai thì báo ngay thay vì sau nhiều giờ đấu.
    key = read_key() if args.upload else None
    scales = line_scales(args.plan, args.line) if args.line else []
    seed = json.loads(args.plan.read_text())["seed"]
    # Tiến trình con không cần khoá.
    env = {k: v for k, v in os.environ.items() if k != KEY_NAME}

    cargo = shutil.which("cargo", path=f"{env.get('PATH', '')}{os.pathsep}{Path.home() / '.cargo' / 'bin'}")
    if not cargo:
        sys.exit("Chưa có Rust: cài theo https://rustup.rs rồi chạy lại.")
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    env["PATH"] = f"{Path(cargo).parent}{os.pathsep}{env.get('PATH', '')}"
    subprocess.run([cargo, "build", "--release", "--locked", "-p", "gm-cli"], cwd=REPO, env=env, check=True)
    gm = str(REPO / "target/release/gm")
    commit = subprocess.run(["git", "rev-parse", "HEAD"], cwd=REPO, capture_output=True, text=True).stdout.strip()
    (out / "run.txt").write_text(f"commit {commit or 'unknown'}\ncpus {os.cpu_count()}\n")

    deadline = time.monotonic() + args.hours * 3600
    if args.line and args.shard.split("/")[0] == "1":
        reports(gm, scales, out, args.previous, env, deadline)

    merge = [PUBLISHED, *(m.resolve() for m in args.merge), *previous_files(args.previous, seed)]
    ratings = out / "bot-ratings"
    cmd = [gm, "ratings", "--plan", str(args.plan.resolve()), "--out", str(ratings), "--shard", args.shard]
    cmd += ["--time-limit", str(max(0, int(deadline - time.monotonic()))), "--merge", ",".join(map(str, merge))]
    only = args.only or ",".join(bots["id"] for bots, _ in scales)
    if only:
        cmd += ["--only", only]
    subprocess.run(cmd, cwd=REPO, env=env, check=True)

    archive = out.with_name(f"{out.name}.tar.gz")
    with tarfile.open(archive, "w:gz") as tar:
        tar.add(out, arcname=out.name)
    print(f"Kết quả ở {out} và {archive}.")

    if key:
        # Không làm hỏng cả đợt chạy vì lỗi tải lên: kết quả đã nằm trong Output, gửi lại được sau.
        error = upload(ratings.with_suffix(".json"), key)
        if error:
            print(f"CẢNH BÁO: tải lên thất bại: {error}\nKết quả vẫn còn; chạy lại với `--hours 0 --upload` để gửi lại.")


if __name__ == "__main__":
    main()
