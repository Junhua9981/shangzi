# 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
# SPDX-License-Identifier: Apache-2.0
"""句子 → 字幕格：太長的拆開，太短又搶話的併成兩行，並讓每一格停留夠久、不重疊。"""
from __future__ import annotations

from dataclasses import dataclass

LONG = 18  # 超過這個字數就找空格拆開
SHORT_LINE = 16  # 兩個人併成一格時，每行最多幾個字
MIN_GAP = 0.6  # 兩格開始時間至少差幾秒


@dataclass
class Cue:
    s: float
    e: float
    rows: list[list[dict]]  # 每一行由哪些句子組成；兩行就是兩個人

    def text(self) -> list[str]:
        return [" ".join(x["t"] for x in row) for row in self.rows]


def split_long(lines: list[dict]) -> list[dict]:
    out = []
    for x in lines:
        parts = [x]
        while len(parts[-1]["t"]) > LONG and " " in parts[-1]["t"]:
            y = parts.pop()
            t, n = y["t"], len(y["t"])
            target = n / 2 if n <= 34 else 15
            # 不拆英文片語（空格兩邊都是英數）
            spots = [k for k, c in enumerate(t) if c == " " and 4 <= k <= n - 4 and not (t[k - 1].isascii() and t[k + 1].isascii())]
            if not spots:
                parts.append(y)
                break
            k = min(spots, key=lambda k: abs(k - target))
            mid = round(y["s"] + (y["e"] - y["s"]) * k / n, 2)
            parts += [y | {"e": mid, "t": t[:k]}, y | {"s": mid, "t": t[k + 1 :]}]
            if n <= 34:
                break
        out += parts
    return out


def merge_short(lines: list[dict]) -> list[Cue]:
    out: list[Cue] = []
    queue = [Cue(x["s"], x["e"], [[x]]) for x in lines]
    i = 0
    while i < len(queue):
        a = queue[i]
        b = queue[i + 1] if i + 1 < len(queue) else None
        if b and b.s - a.e < 0.35 and min(a.e - a.s, b.e - b.s) < 1.0:
            ta, tb = a.text()[0], b.text()[0]
            if a.rows[0][-1]["sp"] != b.rows[0][0]["sp"]:
                if b.e - a.s <= 4.0 and max(len(ta), len(tb)) <= SHORT_LINE:
                    out.append(Cue(a.s, b.e, [a.rows[0], b.rows[0]]))
                    i += 2
                    continue
            elif b.e - a.s <= 3.6 and len(ta) + len(tb) <= SHORT_LINE:
                queue[i + 1] = Cue(a.s, b.e, [a.rows[0] + b.rows[0]])
                i += 1
                continue
        out.append(a)
        i += 1
    return out


def set_times(cues: list[Cue], end: float) -> list[Cue]:
    for a, b in zip(cues, cues[1:]):
        if b.s - a.s < MIN_GAP:
            b.s = min(round(a.s + MIN_GAP, 2), b.e - 0.3)
    for i, c in enumerate(cues):
        after = cues[i + 1].s if i + 1 < len(cues) else end
        need = max(1.0, sum(map(len, c.text())) / 9)  # 一秒大約讀 9 個字
        if c.e - c.s < need:
            c.e = min(c.s + need, after)
        if 0 < after - c.e < 0.25:  # 空隙太短會閃一下
            c.e = after
        c.e = min(c.e, after)
    return cues


def make_cues(lines: list[dict], end: float) -> list[Cue]:
    return set_times(merge_short(split_long(lines)), end)


def problems(cues: list[Cue]) -> list[str]:
    out = []
    if n := sum(a.e > b.s + 1e-6 for a, b in zip(cues, cues[1:])):
        out.append(f"{n} 格時間重疊")
    if n := sum(c.e - c.s < 0.5 for c in cues):
        out.append(f"{n} 格不到 0.5 秒")
    if n := sum(sum(map(len, c.text())) / max(c.e - c.s, 0.01) > 15 for c in cues):
        out.append(f"{n} 格字太多，可能來不及讀（每秒超過 15 字）")
    return out
