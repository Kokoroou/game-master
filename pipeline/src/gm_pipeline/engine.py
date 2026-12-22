"""Gọi engine qua `gm` CLI. Python không tự diễn giải luật; mọi kết luận đúng/sai đến từ engine."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path


class EngineError(Exception):
    """`gm` từ chối đầu vào (thông báo của engine) hoặc chạy quá giờ."""


def find_repo_root(start: Path | None = None) -> Path:
    here = (start or Path.cwd()).resolve()
    for d in (here, *here.parents, *Path(__file__).resolve().parents):
        if (d / "games" / "schema" / "rule-spec.v0.json").is_file():
            return d
    raise EngineError("không tìm thấy gốc repo (thư mục có games/schema); dùng --root")


def find_gm(root: Path) -> Path:
    if env := os.environ.get("GM_BIN"):
        return Path(env).resolve()
    for profile in ("release", "debug"):
        p = root / "target" / profile / "gm"
        if p.is_file():
            return p
    if found := shutil.which("gm"):
        return Path(found)
    raise EngineError("không thấy `gm`: chạy `cargo build --release -p gm-cli` hoặc đặt GM_BIN")


@dataclass(frozen=True)
class RefResult:
    passed: int
    total: int
    failures: tuple[str, ...]

    @property
    def ok(self) -> bool:
        return self.total > 0 and self.passed == self.total


class Engine:
    def __init__(self, root: Path | None = None, gm: Path | None = None, *, timeout: float = 60, threads=2):
        self.root = find_repo_root(root)
        self.gm = gm or find_gm(self.root)
        self.timeout = timeout
        self.threads = threads

    def _run(self, *args: str | Path) -> subprocess.CompletedProcess[str]:
        # Biến môi trường tối thiểu: tiến trình con không cần (và không thấy) khoá API.
        env = {"PATH": os.environ.get("PATH", ""), "RAYON_NUM_THREADS": str(self.threads)}
        try:
            return subprocess.run(
                [str(self.gm), *map(str, args)],
                cwd=self.root,
                env=env,
                capture_output=True,
                text=True,
                encoding="utf-8",
                timeout=self.timeout,
            )
        except subprocess.TimeoutExpired as e:
            raise EngineError(f"`gm {args[0]}` chạy quá {self.timeout:g} giây") from e
        except OSError as e:
            raise EngineError(f"không chạy được {self.gm}: {e}") from e

    def _ok(self, *args: str | Path) -> str:
        r = self._run(*args)
        if r.returncode != 0:
            raise EngineError(r.stderr.strip()[-2000:] or f"gm thoát với mã {r.returncode}")
        return r.stdout

    def schema(self, kind: str) -> dict:
        return json.loads((self.root / "games" / "schema" / f"{kind}.v0.json").read_text("utf-8"))

    def base_path(self, base: str) -> Path:
        p = self.root / "games" / base / "spec.json"
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", base) or not p.is_file():
            raise EngineError(f"không có game gốc `{base}`")
        return p

    def base_spec(self, base: str) -> dict:
        return json.loads(self.base_path(base).read_text("utf-8"))

    def base_hash(self, base: str) -> str:
        """Mã băm của spec gốc như đã viết (chưa giải tham số), do engine tính."""
        p = self.base_path(base)
        return json.loads(self._ok("variant", "diff", p, p))["base_hash"]

    def apply(self, diff: Path, out: Path) -> str:
        """Áp diff, ghi spec kết quả ra `out`, trả mã băm spec (đã giải với tham số mặc định)."""
        r = self._run("variant", "apply", diff, "--out", out)
        if r.returncode != 0:
            raise EngineError(r.stderr.strip()[-2000:])
        return self._hash(r.stderr)

    def same_rules(self, a: str | Path, b: str | Path) -> bool:
        """Hai spec giống nhau ngoài id, tên, mô tả, phả hệ."""
        return not json.loads(self._ok("variant", "diff", a, b))["ops"]

    @staticmethod
    def _hash(text: str) -> str:
        m = re.search(r"spec_hash=([0-9a-f]{64})", text)
        if not m:
            raise EngineError(f"không đọc được mã băm từ: {text[:200]}")
        return m[1]

    def reftest(self, suite: Path, spec: str | Path) -> RefResult:
        r = self._run("reftest", suite, "--spec", spec)
        m = re.search(r"(\d+)/(\d+) cases passed\s*$", r.stdout)
        if not m:
            raise EngineError(r.stderr.strip()[-2000:] or "gm reftest không có kết quả")
        fails = tuple(x[len("FAIL ") :] for x in r.stdout.splitlines() if x.startswith("FAIL "))
        return RefResult(int(m[1]), int(m[2]), fails)

    def sim(
        self, game: str | Path, *, preset: str | None, players: int, games: int, max_moves: int, seed: int = 0
    ) -> dict:
        args = ["sim", "--game", game, "--bots", "random", "--no-rotate", "--json"]
        args += [f"--games={games}", f"--seed={seed}", f"--max-moves={max_moves}", f"--players={players}"]
        if preset:
            args.append(f"--preset={preset}")
        return json.loads(self._ok(*args))

    def random_record(self, game: str | Path, seed: int, players: int, out: Path) -> dict:
        self._ok("simulate", "--game", game, "--games=1", f"--seed={seed}", f"--players={players}", "--record", out)
        return json.loads(out.read_text("utf-8"))
