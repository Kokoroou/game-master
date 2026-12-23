#!/usr/bin/env python3
"""Bỏ điểm Elo của bot khỏi báo cáo cân bằng trước khi công bố (điểm chỉ dành cho quản trị viên)."""

import re
from pathlib import Path

for path in sorted(Path(__file__).resolve().parent.glob("*.json")):
    text = path.read_text(encoding="utf-8")
    path.write_text(re.sub(r'"elo": \{[^{}]*\}', '"elo": null', text), encoding="utf-8")
for path in sorted(Path(__file__).resolve().parent.glob("*.md")):
    if path.name != "README.md":
        text = path.read_text(encoding="utf-8")
        path.write_text(re.sub(r"(?m)^- Elo [^\n]*\n", "", text), encoding="utf-8")
