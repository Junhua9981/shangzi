# 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
# SPDX-License-Identifier: Apache-2.0
"""把校對好的句子和名字合起來，寫出成品。"""
from __future__ import annotations

from collections import Counter

import soundfile as sf

from . import export
from .cues import Cue, make_cues, problems
from .project import Episode, Project
from .text import final_lines, load_edits


def episode_cues(project: Project, ep: Episode) -> list[Cue]:
    segs = ep.load("segments.json", "listen")
    lines = final_lines(project, ep, segs)
    wav = ep.work / "audio.wav"
    end = sf.info(str(wav)).duration if wav.exists() else segs[-1]["end"] + 3
    return make_cues(lines, end)


def row_name(row: list[dict], who: dict[int, tuple[str, int]]) -> str | None:
    """一行可能由好幾小句組成：依把握程度和長度投票。"""
    votes = Counter()
    for x in row:
        if x["id"] in who:
            name, sure = who[x["id"]]
            votes[name] += sure * (x["e"] - x["s"] + 0.1)
    return votes.most_common(1)[0][0] if votes else None


def cells(cues: list[Cue], who: dict | None = None) -> list[export.Cell]:
    return [(c.s, c.e, [(row_name(row, who) if who else None, text) for row, text in zip(c.rows, c.text())]) for c in cues]


def build(project: Project, ep: Episode) -> None:
    cues = episode_cues(project, ep)
    path = ep.out(".srt")
    path.write_text(export.srt(cells(cues)), encoding="utf-8")
    note = "，".join(problems(cues))
    print(f"{ep.id}：{len(cues)} 格，改過 {len(load_edits(ep))} 句，寫到 {path}" + (f"\n  注意：{note}" if note else ""))


def build_named(project: Project, who: dict[str, dict]) -> None:
    done = {ep.id: cells(episode_cues(project, ep), who[ep.id]) for ep in project.episodes}
    colors = export.pick_colors([c for x in done.values() for c in x], project.colors)
    for ep in project.episodes:
        data = done[ep.id]
        ep.out(".named.srt").write_text(export.srt(data, names=True), encoding="utf-8")
        ep.out(".vtt").write_text(export.vtt(data), encoding="utf-8")
        ep.out(".ytt").write_text(export.ytt(data, colors), encoding="utf-8")
        rows = [w for _, _, r in data for w, _ in r]
        n = sum(w is not None for w in rows)
        tally = "、".join(f"{w} {c}" for w, c in Counter(w for w in rows if w).most_common())
        print(f"{ep.id}：{len(rows)} 行裡有 {n} 行標得出名字（{n / max(1, len(rows)):.0%}）：{tally}")
