# 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
# SPDX-License-Identifier: Apache-2.0
"""文字整理：簡轉繁、專案裡固定要改的字、標點換成空格。"""
from __future__ import annotations

import re

from opencc import OpenCC

from .project import Episode, Project, Stop

_cc = OpenCC("s2tw")
# 轉換工具和模型常見的小毛病
COMMON = {"臺": "台", "贏瞭": "贏了", "哦": "喔", "哎": "欸", "誒": "欸"}


def to_traditional(t: str) -> str:
    return _cc.convert(t)


def tidy(t: str, project: Project) -> str:
    """回傳「-」代表這句整句不要。"""
    t = _cc.convert(t)
    for a, b in (COMMON | project.replace).items():
        t = t.replace(a, b)
    for find, to in project.patterns:
        t = find.sub(to, t)
    t = re.sub("[，。,]+", " ", t)
    return re.sub(" +", " ", t).strip()


def bare(t: str) -> str:
    """只留字，用來比較兩份稿是不是一樣。"""
    return re.sub(r"[\W_]", "", _cc.convert(t)).lower()


def parse_edits(text: str, where: str = "") -> dict[int, str]:
    """一行一句「編號|文字」。# 開頭是註解，文字寫 - 代表刪掉。"""
    out = {}
    for n, line in enumerate(text.splitlines(), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        i, sep, t = line.partition("|")
        if not sep or not i.strip().isdigit():
            raise Stop(f"{where} 第 {n} 行看不懂：「{line[:30]}」。格式是「編號|文字」。")
        out[int(i)] = t.strip()
    return out


def load_edits(ep: Episode) -> dict[int, str]:
    """先套模型改的，再套你改的；同一句以你的為準。"""
    out = {}
    for path in (ep.llm_edits, ep.edits):
        if path.exists():
            out |= parse_edits(path.read_text(encoding="utf-8"), path.name)
    return out


def final_lines(project: Project, ep: Episode, segs: list[dict]) -> list[dict]:
    edits, out = load_edits(ep), []
    if bad := [i for i in edits if i >= len(segs)]:
        raise Stop(f"{ep.id} 的校對檔裡有不存在的編號：{bad[:5]}。這一集只有 0 到 {len(segs) - 1}。")
    for i, s in enumerate(segs):
        t = edits[i] if i in edits else tidy(s["text"], project)
        if t and t != "-":
            out.append({"id": i, "s": s["start"], "e": s["end"], "sp": s["speaker"], "t": t})
    return out
