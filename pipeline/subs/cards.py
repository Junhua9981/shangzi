# 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
# SPDX-License-Identifier: Apache-2.0
"""讀影片畫面上的字卡：人名、隊名、比數常常寫在畫面上，比用聽的準。"""
from __future__ import annotations

from .media import frames
from .project import Episode, Stop, write_json


def read_cards(ep: Episode, step: float = 10) -> None:
    try:
        from rapidocr_onnxruntime import RapidOCR
    except ImportError:
        raise Stop('讀字卡要多裝一個套件：pip install -e "pipeline[cards]"') from None
    ocr, seen, out = RapidOCR(), [], []
    for i, f in enumerate(frames(ep, step)):
        found, _ = ocr(str(f))
        texts = [t for _, t, score in found or [] if float(score) > 0.6 and len(t) > 1]
        out.append({"t": round((i + 0.5) * step), "texts": texts})
        if fresh := [t for t in texts if t not in seen]:
            seen += fresh
    write_json(ep.work / "cards.json", out)
    lines = [f"- {ep.link(c['t'])} {'｜'.join(c['texts'])}" for c in out if c["texts"]]
    (ep.work / "cards.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"{ep.id}：{len(out)} 張畫面，字卡內容在 {ep.work / 'cards.md'}")
