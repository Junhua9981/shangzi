# 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
# SPDX-License-Identifier: Apache-2.0
"""讀 project.toml，並決定每個檔案放哪裡。

    myshow/
      project.toml        你寫：有哪幾集、人名、專有名詞、固定要改的字
      speakers.toml       你寫：每個人挑幾句確定是他說的
      edits/ep1.txt       你寫：校對時改的句子
      work/ep1/           程式產生，可以整個刪掉重跑
      out/                成品
"""
from __future__ import annotations

import json
import re
import tomllib
from dataclasses import dataclass, field
from pathlib import Path


class Stop(Exception):
    """要請使用者處理的狀況，只印訊息，不印一長串錯誤。"""


@dataclass
class Episode:
    id: str
    media: Path
    root: Path
    url: str = ""

    @property
    def work(self) -> Path:
        path = self.root / "work" / self.id
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def edits(self) -> Path:
        return self.root / "edits" / f"{self.id}.txt"

    @property
    def llm_edits(self) -> Path:
        return self.root / "edits" / f"{self.id}.llm.txt"

    def out(self, suffix: str) -> Path:
        folder = self.root / "out"
        folder.mkdir(exist_ok=True)
        return folder / f"{self.id}{suffix}"

    def link(self, t: float) -> str:
        """0:42，有網址的話變成點了會跳到前一秒的連結。"""
        label = clock(t)
        if not self.url:
            return label
        return f"[{label}]({self.url}{'&' if '?' in self.url else '?'}t={max(0, int(t) - 1)})"

    def load(self, name: str, need: str):
        path = self.work / name
        if not path.exists():
            raise Stop(f"{self.id} 還沒有 {name}，請先跑「subs {need}」。")
        return read_json(path)


@dataclass
class Project:
    root: Path
    title: str
    episodes: list[Episode]
    people: list[str] = field(default_factory=list)
    terms: list[str] = field(default_factory=list)
    main_terms: list[str] = field(default_factory=list)
    replace: dict[str, str] = field(default_factory=dict)
    patterns: list[tuple[re.Pattern, str]] = field(default_factory=list)
    colors: dict[str, str] = field(default_factory=dict)
    asr: dict = field(default_factory=dict)
    names: dict = field(default_factory=dict)
    llm: dict = field(default_factory=dict)

    @classmethod
    def load(cls, root: str | Path) -> "Project":
        root = Path(root).resolve()
        path = root / "project.toml"
        if not path.exists():
            raise Stop(f"找不到 {path}。用「subs init {root.name}」可以開一個新專案。")
        try:
            d = tomllib.loads(path.read_text(encoding="utf-8"))
        except tomllib.TOMLDecodeError as e:
            raise Stop(f"project.toml 的格式有錯：{e}") from None
        eps = [Episode(e["id"], root / e["media"], root, e.get("url", "")) for e in d.get("episode", [])]
        if not eps:
            raise Stop("project.toml 裡沒有 [[episode]]，至少要有一集。")
        words = d.get("words", {})
        return cls(
            root=root,
            title=d.get("title", root.name),
            episodes=eps,
            people=words.get("people", []),
            terms=words.get("terms", []),
            main_terms=words.get("main_terms", []),
            replace=d.get("replace", {}),
            patterns=[(re.compile(p["find"]), p["to"]) for p in d.get("pattern", [])],
            colors=d.get("colors", {}),
            asr={"window": 150, "hop": 140, "workers": 1, "second_pass": True} | d.get("asr", {}),
            names={"min_similarity": 0.55, "min_margin": 0.09} | d.get("names", {}),
            llm=d.get("llm", {}),
        )

    def pick(self, wanted: list[str] | None) -> list[Episode]:
        if not wanted:
            return self.episodes
        known = {e.id: e for e in self.episodes}
        if missing := [w for w in wanted if w not in known]:
            raise Stop(f"沒有這一集：{'、'.join(missing)}。project.toml 裡有：{'、'.join(known)}。")
        return [known[w] for w in wanted]


def clock(t: float) -> str:
    t = max(0, int(t))
    return f"{t // 3600}:{t // 60 % 60:02}:{t % 60:02}" if t >= 3600 else f"{t // 60}:{t % 60:02}"


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, data) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=0), encoding="utf-8")
