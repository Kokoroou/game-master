#!/usr/bin/env python3
"""Đấu bot với bot trên máy khác (ví dụ notebook Kaggle) rồi tải Elo lên trang quản trị.

Chạy từ gốc repo:
    python3 docs/research/bot-ratings/run.py --hours 8 --upload

Engine và bot chạy bằng CPU, nên GPU không làm nhanh hơn. Chạy lại lệnh thì tiếp tục từ file kết quả đang có.
Khoá API của admin đọc từ biến môi trường GM_API_KEY hoặc Kaggle Secrets cùng tên; không nhận qua tham số dòng lệnh,
không in ra và không ghi vào file.
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
PUBLISHED = Path(__file__).resolve().parent / "ratings.json"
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
    request = urllib.request.Request(
        URL,
        data=Path(path).read_bytes(),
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
        sys.exit(f"Tải lên thất bại: HTTP {e.code} {e.read(2000).decode(errors='replace')}")
    except urllib.error.URLError as e:
        sys.exit(f"Tải lên thất bại: {e.reason}")
    print(f"Đã tải lên {done['games']} ván của {done['scales']} thang điểm.")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--out", type=Path, default=Path("bot-ratings-out/ratings"), help="ghi <out>.json và <out>.md")
    p.add_argument("--hours", type=float, default=8, help="ngừng bắt đầu ván mới sau chừng này giờ")
    p.add_argument("--shard", default="1/1", help="phần K/N khi chia nhiều máy")
    p.add_argument("--only", help="chỉ đấu các thang này, cách nhau bằng dấu phẩy, ví dụ chess,xiangqi")
    p.add_argument("--merge", type=Path, nargs="*", default=[], help="file kết quả của các phần khác")
    p.add_argument("--upload", action="store_true", help="tải kết quả lên sau khi đấu")
    args = p.parse_args()

    # Đọc khoá trước: thiếu khoá thì báo ngay thay vì sau nhiều giờ đấu.
    key = read_key() if args.upload else None
    # Tiến trình con không cần khoá.
    env = {k: v for k, v in os.environ.items() if k != KEY_NAME}

    cargo = shutil.which("cargo", path=f"{env.get('PATH', '')}{os.pathsep}{Path.home() / '.cargo' / 'bin'}")
    if not cargo:
        sys.exit("Chưa có Rust: cài theo https://rustup.rs rồi chạy lại.")
    out = args.out.resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    env["PATH"] = f"{Path(cargo).parent}{os.pathsep}{env.get('PATH', '')}"
    subprocess.run([cargo, "build", "--release", "--locked", "-p", "gm-cli"], cwd=REPO, env=env, check=True)

    merge = [PUBLISHED, *(m.resolve() for m in args.merge)]
    cmd = [str(REPO / "target/release/gm"), "ratings", "--out", str(out), "--shard", args.shard]
    cmd += ["--time-limit", str(int(args.hours * 3600)), "--merge", ",".join(map(str, merge))]
    if args.only:
        cmd += ["--only", args.only]
    subprocess.run(cmd, cwd=REPO, env=env, check=True)

    if key:
        upload(out.with_suffix(".json"), key)


if __name__ == "__main__":
    main()
