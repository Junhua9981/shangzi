# 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
# SPDX-License-Identifier: Apache-2.0
"""校對稿：把三次聽到的不同結果排在一起，只要看有差異的地方。"""
from __future__ import annotations

from .project import Episode, Project, read_json
from .text import bare, tidy, to_traditional

HEAD = """# {title} {ep} 校對稿
#
# 每一段開頭是時間，後面是「編號(講者)文字」，字幕現在用的就是這個版本。
# 「再聽」是同一個模型換切點再聽一次，「另聽」是另一個模型聽的。沒寫代表一樣。
# 要改的句子寫到 edits/{ep}.txt，一行一句：編號|文字。寫「編號|-」代表刪掉。
"""


def review_blocks(project: Project, ep: Episode) -> list[dict]:
    from .listen import group_for_breeze

    segs = ep.load("segments.json", "listen")
    for i, s in enumerate(segs):
        s["i"] = i
    again = read_json(p) if (p := ep.work / "again.json").exists() else None
    other = read_json(p) if (p := ep.work / "breeze.json").exists() else None
    out = []
    for n, group in enumerate(group_for_breeze(segs)):
        a, z = group[0]["start"], group[-1]["end"]
        here = "".join(bare(s["text"]) for s in group)
        block = {"t": a, "lines": [(s["i"], s["speaker"].split(":")[-1], tidy(s["text"], project)) for s in group], "alts": []}
        if again is not None:
            alt = " ".join(to_traditional(s["text"]) for s in again if a - 0.2 <= (s["start"] + s["end"]) / 2 <= z + 0.2)
            if bare(alt) != here:
                block["alts"].append(("再聽", alt or "（沒聽到）"))
        if other is not None and n < len(other) and bare(other[n]["text"]) != here:
            block["alts"].append(("另聽", to_traditional(other[n]["text"]) or "（沒聽到）"))
        out.append(block)
    return out


def format_block(b: dict) -> str:
    rows = [f"@{int(b['t'] // 60)}:{b['t'] % 60:04.1f} " + " / ".join(f"{i}({sp}){t}" for i, sp, t in b["lines"])]
    return "\n".join(rows + [f"    {name}：{text}" for name, text in b["alts"]])


def write_review(project: Project, ep: Episode) -> None:
    blocks = review_blocks(project, ep)
    path = ep.work / "review.txt"
    path.write_text(HEAD.format(title=project.title, ep=ep.id) + "\n" + "\n".join(map(format_block, blocks)) + "\n", encoding="utf-8")
    if not ep.edits.exists():
        ep.edits.parent.mkdir(exist_ok=True)
        ep.edits.write_text("# 編號|改好的文字　　寫「編號|-」代表刪掉這句\n", encoding="utf-8")
    n = sum(bool(b["alts"]) for b in blocks)
    print(f"{ep.id}：{len(blocks)} 段裡有 {n} 段聽到的不一樣，校對稿在 {path}")
