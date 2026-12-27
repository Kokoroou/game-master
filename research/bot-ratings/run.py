#!/usr/bin/env python3
"""Đấu bot với bot trên máy khác (ví dụ notebook Kaggle) rồi tải xếp hạng lên trang quản trị.

Chạy từ gốc repo:
    python3 research/bot-ratings/run.py --line tictactoe --hours 10 --upload   # đánh giá cả một dòng game
    python3 research/bot-ratings/run.py --only caro-19 --hours 10 --upload    # chỉ một game
    python3 research/bot-ratings/run.py --hours 8 --upload                     # mọi thang trong plan.json

Với `--line` hoặc `--only`, báo cáo cân bằng của từng thang được chọn được sinh trước (báo cáo đã có thì bỏ qua), rồi đấu xếp hạng trong thời gian
còn lại. Engine và bot chạy bằng CPU, nên GPU không làm nhanh hơn. Chạy lại lệnh thì tiếp tục từ kết quả đang có;
`--previous <thư mục>` lấy thêm kết quả của lần chạy trước (ví dụ Output cũ gắn làm Input trên Kaggle).
Repo không chứa kết quả đấu (điểm chỉ admin xem, trên máy chủ): muốn đấu tiếp thì phải đưa kết quả cũ vào bằng `--out`,
`--previous` hoặc `--merge`.

Với `--dispatch`, máy chủ chia việc thành lô: nhiều máy cùng chạy không đấu trùng, lô xong được nộp ngay nên mất phiên chỉ
mất lô đang dở. Mỗi job một game, không cần kết quả của lần chạy trước:
    python3 research/bot-ratings/run.py --only chess --dispatch --upload --hours 10
Game nặng thì chạy cùng lệnh đó ở nhiều phiên. Báo cáo cân bằng không sinh ở chế độ này, trừ khi thêm `--reports`. `--release` huỷ khoá các lô đang giữ (chỉ của `--worker` nếu có) rồi thoát.
Khoá API của admin đọc từ biến môi trường GM_API_KEY, Kaggle Secrets hoặc Colab Secrets cùng tên; không nhận qua tham số dòng lệnh,
không in ra và không ghi vào file.
"""

import argparse
import hashlib
import json
import os
import secrets
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
PLAN = Path(__file__).resolve().parent / "plan.json"
BOTS = REPO / "games/bots.json"
# Cùng seed với báo cáo đã công bố trong docs/research/balance.
REPORT_SEED = 20261219
KEY_NAME = "GM_API_KEY"
URL = "https://game.kokoroou.com/api/admin/bot-ratings"
LOTS_URL = "https://game.kokoroou.com/api/admin/bot-lots"
# Khoá lô trên máy chủ dài 20 phút.
RENEW_SECONDS = 300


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
        try:
            from google.colab import userdata

            key = userdata.get(KEY_NAME)
        except Exception:  # không ở Colab, hoặc chưa cấp quyền đọc secret
            key = None
    if not key:
        sys.exit(f"Thiếu khoá API: đặt biến môi trường hoặc Kaggle Secret tên {KEY_NAME}.")
    return key.strip()


class ServerError(Exception):
    def __init__(self, status, message):
        super().__init__(f"HTTP {status}: {message}" if status else message)
        self.status = status


def call(path, key, payload, tries=4):
    """POST tới máy chủ chia việc; lỗi mạng hoặc 5xx thì thử lại."""
    request = urllib.request.Request(
        f"{LOTS_URL}/{path}",
        data=json.dumps(payload, separators=(",", ":")).encode(),
        method="POST",
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "game-master-ratings/1"},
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


# Mã dùng chung cho mọi game: đổi một trong số này thì mọi thang đổi bản build.
SHARED = ["crates/gm-core", "crates/gm-bot", "crates/gm-cli", "Cargo.toml", "Cargo.lock", "rust-toolchain.toml"]
# Chỉ là danh sách game đi kèm: thêm game mới không được làm đổi bản build của game khác.
REGISTRIES = {"crates/gm-core/src/builtin_games.rs", "crates/gm-bot/src/heuristic_games.rs"}


def tree(*paths):
    """Mã nội dung của từng file đã commit dưới `paths`, trừ test và danh sách game."""
    out = subprocess.run(["git", "ls-tree", "-r", "HEAD", "--", *paths], cwd=REPO, capture_output=True, text=True,
                         check=True).stdout
    lines = []
    for line in out.splitlines():
        meta, path = line.split("\t", 1)
        if path not in REGISTRIES and "/tests/" not in path and not path.endswith(".ref.json"):
            lines.append(f"{meta.split()[2]} {path}")
    return "\n".join(lines)


def game_folder(game):
    """Thư mục dữ liệu của một game; biến thể cấu trúc nằm trong thư mục của game gốc."""
    for variant in sorted(REPO.glob(f"games/*/variants/{game}.json")):
        return variant.parent.parent.relative_to(REPO).as_posix()
    return f"games/{game}"


def build_ids(scales):
    """Mã bản build của từng thang (`{thang: game}`): engine và bot dùng chung, cộng luật và `bot.json` của game đó."""
    shared = tree(*SHARED)
    return {scale: hashlib.sha256(f"{shared}\n{tree(game_folder(game))}".encode()).hexdigest()[:16]
            for scale, game in scales.items()}


def dispatch(gm, args, key, env, seed, ids, merge, ratings, deadline):
    """Xin lô, đấu, nộp cho tới khi hết việc hoặc hết giờ; rồi gộp kết quả của mọi máy vào `ratings`."""
    threads = os.cpu_count() or 1
    base = [gm, "ratings", "--plan", str(args.plan.resolve()), "--out", str(ratings)]
    ids_arg = ",".join(ids)
    quiet = {"cwd": REPO, "env": env, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
    subprocess.run([*base, "--no-play", *merge_args(merge)], cwd=REPO, env=env, check=True)
    file = ratings.with_suffix(".json")
    local = json.loads(file.read_text())
    pairs = [
        {"scale": s["id"], "game": s["game"], "preset": s["preset"], "spec_hash": s["spec_hash"],
         "bot_a": p["a_bot"], "bot_b": p["b_bot"], "results": p["results"]}
        for s in local["scales"] if s["id"] in ids
        for p in s["pairs"] if p["results"]
    ]
    builds = build_ids({s["id"]: s["game"] for s in local["scales"] if s["id"] in ids})
    call("plan", key, {"seed": seed, "builds": builds, "pairs": pairs})
    worker, run = args.worker, secrets.token_hex(8)
    print(f"Nhận việc từ máy chủ với tên `{worker}`.", flush=True)
    done = 0
    try:
        while (left := deadline - time.monotonic()) > 30:
            seconds = max(10, int(min(args.lot_seconds, left)))
            answer = call("claim", key, {"seed": seed, "builds": builds, "worker": worker, "threads": threads,
                                         "seconds": seconds, "scales": ids})
            lot = answer["lot"]
            if lot is None:
                if not answer["pending"]:
                    print("Không còn ván nào chưa đấu.")
                    break
                print(f"{answer['pending']} ván đang do máy khác giữ, chờ…", flush=True)
                time.sleep(min(60, max(0, left - 30)))
                continue
            span = f"{lot['scale']},{lot['bot_a']},{lot['bot_b']},{lot['from']},{lot['count']}"
            start = time.monotonic()
            process = subprocess.Popen([*base, "--lot", span, "--run-id", run, "--threads", str(threads)], **quiet)
            gone = False
            try:
                while process.poll() is None:
                    try:
                        process.wait(RENEW_SECONDS)
                    except subprocess.TimeoutExpired:
                        try:
                            call("renew", key, {"lot": lot["id"], "worker": worker})
                        except ServerError as e:
                            # Mất mạng thì cứ đấu tiếp; chỉ bỏ khi máy chủ nói lô không còn là của mình.
                            if e.status == 409:
                                gone = True
                                process.kill()
            finally:
                if process.poll() is None:
                    process.kill()
            if gone:
                print(f"Lô #{lot['id']} đã bị huỷ, bỏ qua.")
                continue
            if process.returncode != 0:
                sys.exit(f"Đấu lô #{lot['id']} lỗi ({span}).")
            elapsed = time.monotonic() - start
            scale = next(s for s in json.loads(file.read_text())["scales"] if s["id"] == lot["scale"])
            pair = next(p for p in scale["pairs"] if (p["a_bot"], p["b_bot"]) == (lot["bot_a"], lot["bot_b"]))
            results = pair["results"][lot["from"]:lot["from"] + lot["count"]]
            timing = [t for t in scale.get("timing", []) if t["run"] == run and t["bot"] in (lot["bot_a"], lot["bot_b"])]
            try:
                call("submit", key, {"lot": lot["id"], "worker": worker, "results": results,
                                     "seconds": round(elapsed, 3), "threads": threads, "timing": timing})
                done += len(results)
                print(f"Lô #{lot['id']}: {lot['scale']} {lot['bot_a']} – {lot['bot_b']}, {len(results)} ván, {elapsed:.0f}s "
                      f"(tổng {done} ván).", flush=True)
            except ServerError as e:
                if e.status != 409:
                    raise
                print(f"Lô #{lot['id']} đã bị huỷ, kết quả không được nhận.")
    finally:
        # Trả lô đang dở (dừng notebook, lỗi). Phiên bị tắt đột ngột thì khoá tự hết hạn.
        try:
            call("release", key, {"seed": seed, "worker": worker}, tries=1)
        except ServerError as e:
            print(f"CẢNH BÁO: không trả được lô: {e}")

    server = call("results", key, {"seed": seed, "scales": ids})
    local = json.loads(file.read_text())
    letters = {(p["scale"], p["bot_a"], p["bot_b"], p["spec_hash"]): p["results"] for p in server["pairs"]}
    for scale in local["scales"]:
        for p in scale["pairs"]:
            theirs = letters.get((scale["id"], p["a_bot"], p["b_bot"], scale["spec_hash"]), "")
            mine = p["results"]
            p["results"] = "".join(c if c != "-" or i >= len(theirs) else theirs[i] for i, c in enumerate(mine))
        times = {(t["run"], t["bot"]): t for t in scale.get("timing", [])}
        for t in server["timing"]:
            key_ = (t["run"], t["bot"])
            if t["scale"] == scale["id"] and sum(t["bins"]) > sum(times.get(key_, {}).get("bins", [])):
                times[key_] = {k: t[k] for k in ("run", "bot", "speed", "bins")}
        if times:
            scale["timing"] = list(times.values())
    file.write_text(json.dumps(local))
    subprocess.run([*base, "--no-play"], cwd=REPO, env=env, check=True)


def has_scale_games(scale):
    return any(c != "-" for p in scale["pairs"] for c in p["results"])


def upload_body(path):
    """Chỉ gửi thang đã có ván: máy chủ ghép theo thang, nên job một game không đụng số của game khác."""
    data = json.loads(Path(path).read_text())
    data["scales"] = [s for s in data["scales"] if has_scale_games(s)]
    # Gửi dạng gọn: máy chủ giới hạn cỡ body.
    return json.dumps(data, separators=(",", ":")).encode()


def upload(path, key):
    """Trả về `None` khi tải lên được, ngược lại là lý do."""
    body = upload_body(path)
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


def chosen_scales(plan_path, line, only):
    """Các thang được chọn (`only` thắng `line`; không chọn gì thì rỗng), kèm game, preset và báo cáo cân bằng cần sinh."""
    plan = json.loads(Path(plan_path).read_text())
    bots = {g["id"]: g for g in json.loads(BOTS.read_text())["games"]}
    ids = only.split(",") if only else []
    unknown = sorted(set(ids) - {s["id"] for s in plan["scales"]})
    if unknown:
        sys.exit(f"Không có thang `{', '.join(unknown)}`; các thang: {', '.join(s['id'] for s in plan['scales'])}.")
    chosen = [s for s in plan["scales"] if (s["id"] in ids if ids else line and s.get("line") == line)]
    if line and not chosen:
        lines = sorted({s["line"] for s in plan["scales"] if "line" in s})
        sys.exit(f"Không có dòng game `{line}`; các dòng trong kế hoạch: {', '.join(lines)}.")
    return [(bots[s["id"]], s.get("report")) for s in chosen]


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


def merge_args(files):
    return ["--merge", ",".join(map(str, files))] if files else []


def has_games(path):
    """File kết quả có ít nhất một ván đã đấu."""
    data = json.loads(Path(path).read_text())
    return any(map(has_scale_games, data["scales"]))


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
    p.add_argument("--only", help="chỉ đấu các thang này (thay cho --line), cách nhau bằng dấu phẩy, ví dụ caro-19")
    p.add_argument("--merge", type=Path, nargs="*", default=[], help="file kết quả của các phần khác")
    p.add_argument("--previous", type=Path, help="thư mục chứa kết quả lần chạy trước")
    p.add_argument("--plan", type=Path, default=PLAN, help="kế hoạch đấu")
    p.add_argument("--upload", action="store_true", help="tải kết quả lên sau khi đấu")
    p.add_argument("--dispatch", action="store_true", help="nhận việc theo lô từ máy chủ (không dùng --shard)")
    p.add_argument("--reports", action="store_true", help="vẫn sinh báo cáo cân bằng khi dùng --dispatch")
    p.add_argument("--worker", help="tên máy khi nhận lô (mặc định: tên ngẫu nhiên)")
    p.add_argument("--lot-seconds", type=int, default=300, choices=range(10, 601), metavar="10..600", help="cỡ lô theo giây")
    p.add_argument("--release", action="store_true", help="huỷ khoá các lô đang giữ rồi thoát")
    args = p.parse_args()

    # Đọc khoá và kế hoạch trước: sai thì báo ngay thay vì sau nhiều giờ đấu.
    key = read_key() if args.upload or args.dispatch or args.release else None
    if args.release:
        plan_seed = json.loads(args.plan.read_text())["seed"]
        worker = {"worker": args.worker} if args.worker else {}
        try:
            print(f"Đã huỷ khoá {call('release', key, {'seed': plan_seed, **worker})['cancelled']} lô.")
        except ServerError as e:
            sys.exit(f"Không huỷ được: {e}")
        return
    if args.dispatch and args.shard != "1/1":
        sys.exit("`--dispatch` đã chia việc, không dùng cùng `--shard`.")
    args.worker = args.worker or f"may-{secrets.token_hex(3)}"
    scales = chosen_scales(args.plan, args.line, args.only)
    seed = json.loads(args.plan.read_text())["seed"]
    out = args.out.resolve()
    ratings = out / "bot-ratings"
    merge = [*(m.resolve() for m in args.merge), *previous_files(args.previous, seed)]
    if not args.dispatch and not merge and not ratings.with_suffix(".json").exists():
        print("CẢNH BÁO: không thấy kết quả của lần chạy trước (--out, --previous, --merge), các ván được đấu từ đầu"
              + (" và bản tải lên sẽ thay số của các thang đó trên trang quản trị." if args.upload else "."), flush=True)
    # Tiến trình con không cần khoá.
    env = {k: v for k, v in os.environ.items() if k != KEY_NAME}

    cargo = shutil.which("cargo", path=f"{env.get('PATH', '')}{os.pathsep}{Path.home() / '.cargo' / 'bin'}")
    if not cargo:
        sys.exit("Chưa có Rust: cài theo https://rustup.rs rồi chạy lại.")
    out.mkdir(parents=True, exist_ok=True)
    env["PATH"] = f"{Path(cargo).parent}{os.pathsep}{env.get('PATH', '')}"
    subprocess.run([cargo, "build", "--release", "--locked", "-p", "gm-cli"], cwd=REPO, env=env, check=True)
    gm = str(REPO / "target/release/gm")
    commit = subprocess.run(["git", "rev-parse", "HEAD"], cwd=REPO, capture_output=True, text=True).stdout.strip()
    (out / "run.txt").write_text(f"commit {commit or 'unknown'}\ncpus {os.cpu_count()}\n")

    deadline = time.monotonic() + args.hours * 3600
    if scales and args.shard.split("/")[0] == "1" and (args.reports or not args.dispatch):
        reports(gm, scales, out, args.previous, env, deadline)

    only = ",".join(bots["id"] for bots, _ in scales)
    if args.dispatch:
        ids = only.split(",") if only else [s["id"] for s in json.loads(args.plan.read_text())["scales"]]
        try:
            dispatch(gm, args, key, env, seed, ids, merge, ratings, deadline)
        except ServerError as e:
            sys.exit(f"Máy chủ chia việc: {e}")
    else:
        cmd = [gm, "ratings", "--plan", str(args.plan.resolve()), "--out", str(ratings), "--shard", args.shard]
        cmd += ["--time-limit", str(max(0, int(deadline - time.monotonic()))), *merge_args(merge)]
        if only:
            cmd += ["--only", only]
        subprocess.run(cmd, cwd=REPO, env=env, check=True)

    archive = out.with_name(f"{out.name}.tar.gz")
    with tarfile.open(archive, "w:gz") as tar:
        tar.add(out, arcname=out.name)
    print(f"Kết quả ở {out} và {archive}.")

    if args.upload and not has_games(ratings.with_suffix(".json")):
        print("Chưa có ván nào, không tải lên.")
    elif args.upload:
        # Không làm hỏng cả đợt chạy vì lỗi tải lên: kết quả đã nằm trong Output, gửi lại được sau.
        error = upload(ratings.with_suffix(".json"), key)
        if error:
            print(f"CẢNH BÁO: tải lên thất bại: {error}\nKết quả vẫn còn; chạy lại với `--hours 0 --upload` để gửi lại.")


if __name__ == "__main__":
    main()
