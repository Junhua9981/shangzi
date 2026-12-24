# 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
# SPDX-License-Identifier: Apache-2.0
"""選用：請語言模型先校對一輪，或猜每堆聲音是誰。

任何 OpenAI 相容的服務都能接，自己架的 vLLM 也行。模型只能照編號改字，
改得跟原本差太多的會被擋下來；結果寫在 edits/ep1.llm.txt，跟你自己改的分開放。
"""
from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from difflib import SequenceMatcher

from .project import Episode, Project, Stop, read_json
from .review import format_block, review_blocks
from .text import bare, tidy

PROOFREAD = """你在校對一份台灣節目的逐字稿，節目裡很多人搶著說話。
每一段的第一行是目前的字幕，格式是「編號(講者)文字」，用 / 隔開。底下的「再聽」「另聽」是另外兩次辨識的結果，可能對也可能錯。

請找出聽錯的字並改正，規則：
1. 只改聽錯的字、錯的人名和專有名詞。不要潤飾、不要改語氣、不要補沒說的話。
2. 沒有把握就不要改。
3. 用台灣繁體中文，不加標點，停頓用空格。
4. 某一句其實是雜音或重複辨識，才寫「編號|-」刪掉。

人名：{people}
專有名詞：{terms}

只輸出要改的句子，一行一句，格式「編號|改好的整句」。沒有要改的就輸出「無」。

{blocks}"""

GUESS = """下面是一個節目的逐字稿片段，已經依聲音分成幾堆，但不知道誰是誰。
出場的人：{people}

請從內容推測每一堆是誰，線索例如：有人叫他名字而他回答、他說自己做過的事、他在主持或當裁判。
線索不夠就寫「不知道」，不要硬猜。標 > 的是這堆聲音說的，其他是前後文。

{groups}

只輸出 JSON，格式：[{{"voice": 1, "name": "名字或不知道", "why": "一句話的理由"}}]"""


def ask(project: Project, prompt: str) -> str:
    opt = project.llm
    if not opt.get("base_url") or not opt.get("model"):
        raise Stop("要用語言模型，請先在 project.toml 的 [llm] 填 base_url 和 model。")
    headers = {"Content-Type": "application/json"}
    if key := os.environ.get(opt.get("api_key_env", "LLM_API_KEY")):
        headers["Authorization"] = f"Bearer {key}"
    body = {"model": opt["model"], "temperature": 0, "messages": [{"role": "user", "content": prompt}]} | opt.get("extra", {})
    req = urllib.request.Request(opt["base_url"].rstrip("/") + "/chat/completions", json.dumps(body).encode(), headers)
    try:
        with urllib.request.urlopen(req, timeout=opt.get("timeout", 600)) as r:
            text = json.load(r)["choices"][0]["message"]["content"] or ""
    except urllib.error.HTTPError as e:
        raise Stop(f"語言模型回了 {e.code}：{e.read().decode(errors='replace')[:300]}") from None
    except OSError as e:
        raise Stop(f"連不上 {opt['base_url']}：{e}") from None
    return re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()


def accept(old: str, new: str, alts: list[str]) -> bool:
    """擋掉模型亂改的：新句子至少要跟其中一次聽到的有點像，刪除則要另外兩次也有人沒聽到。"""
    if new == "-":
        return bool(alts) and (len(bare(old)) <= 6 or not any(bare(old) in bare(a) for a in alts))
    n, o = bare(new), bare(old)
    if not n or not 0.4 <= (len(n) + 2) / (len(o) + 2) <= 2.5:
        return False
    heard = [o] + [bare(a) for a in alts]
    return any(SequenceMatcher(None, n, h, autojunk=False).find_longest_match().size >= min(2, len(n)) for h in heard) or len(o) <= 3


def proofread(project: Project, ep: Episode, size: int = 25) -> None:
    blocks = review_blocks(project, ep)
    kept, dropped = {}, []
    for i in range(0, len(blocks), size):
        part = blocks[i : i + size]
        reply = ask(project, PROOFREAD.format(people="、".join(project.people), terms="、".join(project.terms), blocks="\n".join(map(format_block, part))))
        known = {n: (t, [x for _, x in b["alts"]]) for b in part for n, _, t in b["lines"]}
        for m in re.finditer(r"^\s*(\d+)\s*[|｜]\s*(.+?)\s*$", reply, re.M):
            n, new = int(m[1]), m[2]
            if n not in known or new == known[n][0]:
                continue
            if new != "-":
                new = tidy(new, project)
            (kept.__setitem__(n, new) if accept(known[n][0], new, known[n][1]) else dropped.append(f"{n}|{new}　原本：{known[n][0]}"))
        print(f"{ep.id}：校對 {min(i + size, len(blocks))}/{len(blocks)} 段", flush=True)
    ep.llm_edits.parent.mkdir(exist_ok=True)
    lines = ["# 語言模型改的。要推翻哪一句，在同資料夾的 " + ep.edits.name + " 寫同一個編號就好。"]
    lines += [f"{n}|{t}" for n, t in sorted(kept.items())]
    lines += ["", "# 下面這些改得太多，沒有採用"] + [f"# {x}" for x in dropped] if dropped else []
    ep.llm_edits.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"{ep.id}：改了 {len(kept)} 句，擋掉 {len(dropped)} 句，寫到 {ep.llm_edits}")


def guess_names(project: Project, groups: list[dict]) -> dict[int, tuple[str, str]]:
    segs = {ep.id: read_json(ep.work / "segments.json") for ep in project.episodes}
    text = []
    for n, g in enumerate(groups, 1):
        text.append(f"## 聲音 {n}")
        for r in g["samples"]:
            lines, ids = segs[r["ep"].id], r["ids"]
            for i in range(max(0, ids[0] - 2), min(len(lines), ids[-1] + 3)):
                text.append(("> " if i in ids else "  ") + tidy(lines[i]["text"], project))
            text.append("")
    reply = ask(project, GUESS.format(people="、".join(project.people), groups="\n".join(text)))
    if not (m := re.search(r"\[.*\]", reply, re.S)):
        return {}
    try:
        return {int(x["voice"]): (str(x["name"]), str(x.get("why", ""))) for x in json.loads(m[0]) if x.get("name") and x["name"] != "不知道"}
    except (ValueError, KeyError, TypeError):
        return {}
