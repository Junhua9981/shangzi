# 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
# SPDX-License-Identifier: Apache-2.0
"""寫出字幕檔。每一格是 (開始, 結束, [(講者或 None, 文字)])。"""
from __future__ import annotations

from html import escape

Cell = tuple[float, float, list[tuple[str | None, str]]]
# 跟外掛用同一組顏色，順序是說話時間由多到少
COLORS = ["#ff6b9a", "#4db5ff", "#ffcb3d", "#3fd08f", "#b08bff", "#ff9142", "#35d3dc", "#b6db3b", "#ee7ceb", "#d9473f", "#6a80ff", "#d3bd9a"]


def stamp(t: float, sep: str) -> str:
    ms = max(0, round(t * 1000))
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02}{sep}{ms % 1000:03}"


def _row(who: str | None, text: str, two: bool, names: bool) -> str:
    if who and names:
        return f"{who}：{text}"
    return f"- {text}" if two else text


def srt(cells: list[Cell], names: bool = False) -> str:
    return "\n".join(
        f"{i}\n{stamp(a, ',')} --> {stamp(b, ',')}\n" + "\n".join(_row(w, t, len(rows) > 1, names) for w, t in rows) + "\n"
        for i, (a, b, rows) in enumerate(cells, 1)
    )


def vtt(cells: list[Cell]) -> str:
    def row(w, t, two):
        return f"<v {escape(w, False)}>{escape(t, False)}</v>" if w else ("- " if two else "") + escape(t, False)

    return "WEBVTT\n\n" + "\n".join(
        f"{i}\n{stamp(a, '.')} --> {stamp(b, '.')}\n" + "\n".join(row(w, t, len(rows) > 1) for w, t in rows) + "\n"
        for i, (a, b, rows) in enumerate(cells, 1)
    )


def ytt(cells: list[Cell], colors: dict[str, str]) -> str:
    """YouTube 自己的格式，上傳後 CC 每個人有顏色。寫法要避開它上傳時的毛病：
    編號遞增、不用純白、開始時間至少 1 毫秒、兩種顏色時第一段後面放零寬空格。"""

    def tint(who):
        c = colors.get(who, "#FEFEFE").upper() if who else "#FEFEFE"
        return {"#FFFFFF": "#FEFEFE", "#000000": "#010101"}.get(c, c)

    pens = {"#FEFEFE": 1}
    for _, _, rows in cells:
        for who, _ in rows:
            pens.setdefault(tint(who), len(pens) + 1)
    body = []
    for a, b, rows in cells:
        t = max(1, round(a * 1000))
        d = max(1, round(b * 1000) - t)
        parts = [(pens[tint(w)], escape(_row(w, x, len(rows) > 1, True))) for w, x in rows]
        if len({p for p, _ in parts}) == 1:
            body.append(f'<p t="{t}" d="{d}" p="{parts[0][0]}">' + "\n".join(x for _, x in parts) + "</p>")
        else:
            spans = [f'<s p="{p}">{chr(0x200B) + chr(10) if i else ""}{x}</s>{"" if i else chr(0x200B)}' for i, (p, x) in enumerate(parts)]
            body.append(f'<p t="{t}" d="{d}">' + "".join(spans) + "</p>")
    head = "\n".join(f'<pen id="{i}" fc="{c}" fo="254"/>' for c, i in pens.items())
    return f'<?xml version="1.0" encoding="utf-8"?>\n<timedtext format="3">\n<head>\n{head}\n</head>\n<body>\n' + "\n".join(body) + "\n</body>\n</timedtext>\n"


def pick_colors(cells: list[Cell], fixed: dict[str, str]) -> dict[str, str]:
    time: dict[str, float] = {}
    for a, b, rows in cells:
        for who, _ in rows:
            if who:
                time[who] = time.get(who, 0) + (b - a) / len(rows)
    free = [c for c in COLORS if c not in fixed.values()]
    out = {w: fixed[w] for w in time if w in fixed}
    for i, who in enumerate(sorted((w for w in time if w not in fixed), key=lambda w: -time[w])):
        out[who] = free[i % len(free)] if free else COLORS[i % len(COLORS)]
    return out
