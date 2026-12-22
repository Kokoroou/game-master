"""Kho biến thể đã chốt (có phiên bản, lịch sử) và cache.

<store>/variants/<id>/v<N>/{diff,spec,tests,meta}.json   không sửa sau khi ghi
<store>/cache/<khoá>.json                                {id, version}
<store>/runs/<thời điểm>-<id>/run.json                    mọi lần chạy, kể cả thất bại
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import tempfile
import unicodedata
from datetime import UTC, datetime
from pathlib import Path

FILES = ("diff.json", "spec.json", "tests.json")


def normalize(text: str) -> str:
    return " ".join(unicodedata.normalize("NFC", text).split())


def cache_key(**parts: object) -> str:
    return hashlib.sha256(json.dumps(parts, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _write_atomic(path: Path, value: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(value, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(tmp, path)


class Store:
    def __init__(self, root: Path):
        self.root = root

    def versions(self, variant_id: str) -> list[int]:
        d = self.root / "variants" / variant_id
        return sorted(int(p.name[1:]) for p in d.glob("v*") if p.name[1:].isdigit())

    def path(self, variant_id: str, version: int) -> Path:
        return self.root / "variants" / variant_id / f"v{version}"

    def meta(self, variant_id: str, version: int) -> dict:
        return json.loads((self.path(variant_id, version) / "meta.json").read_text("utf-8"))

    def lookup(self, key: str) -> tuple[str, int] | None:
        try:
            d = json.loads((self.root / "cache" / f"{key}.json").read_text("utf-8"))
        except FileNotFoundError:
            return None
        return (d["id"], d["version"]) if self.path(d["id"], d["version"]).is_dir() else None

    def finalize(self, variant_id: str, work: Path, meta: dict, key: str) -> int:
        """Chép ứng viên thành phiên bản mới rồi trỏ cache tới đó."""
        parent = self.root / "variants" / variant_id
        parent.mkdir(parents=True, exist_ok=True)
        while True:
            old = self.versions(variant_id)
            version = (old[-1] if old else 0) + 1
            tmp = Path(tempfile.mkdtemp(dir=parent, prefix=".tmp-"))
            for f in FILES:
                shutil.copyfile(work / f, tmp / f)
            info = {"id": variant_id, "version": version, "parent_version": old[-1] if old else None}
            _write_atomic(tmp / "meta.json", info | {"created_at": now()} | meta)
            try:
                tmp.rename(self.path(variant_id, version))
                break
            except OSError:
                shutil.rmtree(tmp)
                if not self.path(variant_id, version).is_dir():
                    raise
                # Tiến trình khác vừa lấy số này: thử số kế tiếp.
        _write_atomic(self.root / "cache" / f"{key}.json", {"id": variant_id, "version": version})
        return version

    def save_run(self, variant_id: str, run: dict, work: Path) -> Path:
        runs = self.root / "runs"
        runs.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S")
        d = Path(tempfile.mkdtemp(dir=runs, prefix=f"{stamp}-{variant_id}-"))
        for f in FILES:
            if (work / f).is_file():
                shutil.copyfile(work / f, d / f)
        _write_atomic(d / "run.json", run)
        return d
