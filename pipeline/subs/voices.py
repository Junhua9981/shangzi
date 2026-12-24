# 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
# SPDX-License-Identifier: Apache-2.0
"""認出誰在說話。

辨識模型只會說「這一塊裡的 1 號、2 號」，每一塊編號都重來，也不知道名字。這裡分三步：

1. embed   把每段話變成一組數字（聲紋）。同一個人的數字會接近，跨集也一樣。用兩個模型一起看。
2. groups  不管名字，先把聲音分堆，每堆列幾句出來，讓你聽了知道那是誰。
3. label   你在 speakers.toml 寫下「這幾句是誰說的」，程式用這些當樣本去認其他句子。
           夠像才標名字，不夠像就留白。

名字是你給的，樣本給錯，那個人就會整批標錯。所以樣本要挑聽得清楚、沒有人搶話的句子。
"""
from __future__ import annotations

import os
import re
import tomllib
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from .project import Episode, Project, Stop, clock, read_json, write_json
from .text import to_traditional

URL = "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/"  # 對方的網址就是這樣拼
MODELS = ["3dspeaker_speech_eres2netv2_sv_zh-cn_16k-common.onnx", "3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx"]
MIN_RUN = 0.8  # 太短的聲音認不準，不算聲紋


def model_path(name: str) -> Path:
    path = Path.home() / ".cache" / "shangzi-subs" / name
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        print(f"下載聲紋模型 {name}")
        part = path.with_suffix(".part")
        urllib.request.urlretrieve(URL + name, part)
        part.replace(path)
    return path


# ---------- 1. 聲紋 ----------
def speech_runs(segs: list[dict]) -> list[dict]:
    """同一塊裡同一個編號連著說的幾句接成一段（最長 8 秒），聲音長一點比較好認。"""
    out, i = [], 0
    while i < len(segs):
        j = i
        while (
            j + 1 < len(segs)
            and segs[j + 1]["speaker"] == segs[i]["speaker"]
            and segs[j + 1]["start"] - segs[j]["end"] < 0.6
            and segs[j + 1]["end"] - segs[i]["start"] <= 8
        ):
            j += 1
        if segs[j]["end"] - segs[i]["start"] >= MIN_RUN:
            out.append({"s": segs[i]["start"], "e": segs[j]["end"], "local": segs[i]["speaker"], "ids": list(range(i, j + 1))})
        i = j + 1
    return out


def embed(ep: Episode, wav: Path) -> None:
    if (ep.work / "voices.npy").exists():
        return
    import sherpa_onnx
    import soundfile as sf

    audio, sr = sf.read(wav, dtype="float32")
    runs = speech_runs(ep.load("segments.json", "listen"))
    print(f"{ep.id}：算 {len(runs)} 段聲紋（用 CPU，每十分鐘影片大約要一分鐘以上）", flush=True)

    def one(extractor, r):
        stream = extractor.create_stream()
        stream.accept_waveform(sr, audio[int(r["s"] * sr) : int(r["e"] * sr)])
        stream.input_finished()
        v = np.array(extractor.compute(stream), dtype=np.float32)
        return v / np.linalg.norm(v)

    columns = []
    # 一段一段平行算，只用一半的核心，別人也在用這台機器時才不會卡
    with ThreadPoolExecutor(max(1, (os.cpu_count() or 2) // 2)) as pool:
        for name in MODELS:
            extractor = sherpa_onnx.SpeakerEmbeddingExtractor(sherpa_onnx.SpeakerEmbeddingExtractorConfig(model=str(model_path(name)), num_threads=1))
            columns.append(np.array(list(pool.map(lambda r: one(extractor, r), runs))))
    write_json(ep.work / "runs.json", runs)
    np.save(ep.work / "voices.npy", np.hstack(columns) / np.sqrt(len(columns)))


class Voices:
    """所有集數的聲紋放在一起看。"""

    def __init__(self, episodes: list[Episode]):
        self.eps = episodes
        self.runs, parts = [], []
        for ep in episodes:
            runs = ep.load("runs.json", "voices")
            segs = read_json(ep.work / "segments.json")
            self.runs += [r | {"ep": ep, "text": to_traditional(" ".join(segs[i]["text"] for i in r["ids"]))} for r in runs]
            parts.append(np.load(ep.work / "voices.npy"))
        self.X = np.concatenate(parts)
        self.dur = np.array([r["e"] - r["s"] for r in self.runs])


def centers(X, labels, weight, k):
    C = np.array([np.average(X[labels == i], axis=0, weights=weight[labels == i]) for i in range(k)])
    return C / np.linalg.norm(C, axis=1, keepdims=True)


# ---------- 2. 分堆，給人聽 ----------
def group(X, weight, k: int, tries: int = 30):
    """球面 k-means，跑很多次取最好的。"""
    best = None
    for seed in range(tries):
        rng = np.random.default_rng(seed)
        C = X[[rng.integers(len(X))]]
        while len(C) < k:
            far = np.maximum(1 - (X @ C.T).max(1), 1e-9) ** 2
            C = np.vstack([C, X[rng.choice(len(X), p=far / far.sum())]])
        for _ in range(60):
            lab = (X @ C.T).argmax(1)
            C = np.array([np.average(X[lab == i], axis=0, weights=weight[lab == i]) if (lab == i).any() else X[rng.integers(len(X))] for i in range(k)])
            C /= np.linalg.norm(C, axis=1, keepdims=True)
        score = ((X @ C.T).max(1) * weight).sum() / weight.sum()
        if best is None or score > best[0]:
            best = (score, C)
    return best[1]


def make_groups(project: Project, k: int | None = None, samples: int = 8) -> list[dict]:
    v = Voices(project.episodes)
    long = np.where(v.dur >= 2)[0]
    k = min(k or max(2, len(project.people)), len(long))
    if k < 2:
        raise Stop("超過 2 秒的說話片段太少，沒辦法分堆。")
    S = v.X @ group(v.X[long], v.dur[long], k).T
    lab = S.argmax(1)
    out = []
    for i in sorted(range(k), key=lambda i: -v.dur[lab == i].sum()):
        mine = sorted((j for j in long if lab[j] == i), key=lambda j: -S[j, i])[:samples]
        out.append({"seconds": float(v.dur[lab == i].sum()), "samples": [v.runs[j] for j in mine]})
    return out


def write_groups(project: Project, groups: list[dict], guesses: dict[int, tuple[str, str]] | None = None) -> Path:
    out = [
        f"# {project.title}：聽聽看這些聲音是誰",
        "",
        f"程式把聲音分成 {len(groups)} 堆。點時間聽兩三句，知道是誰之後，把時間寫進 speakers.toml。",
        "一堆裡可能混了兩個人，也可能同一個人被拆成兩堆，以你聽到的為準。",
    ]
    for n, g in enumerate(groups, 1):
        out += ["", f"## 聲音 {n}：一共約 {g['seconds']:.0f} 秒", ""]
        if guesses and n in guesses:
            who, why = guesses[n]
            out += [f"語言模型猜是**{who}**，理由：{why}（要聽過才算數）", ""]
        out += [f"- {r['ep'].id} {r['ep'].link(r['s'])} {r['text'][:40]}" for r in g["samples"]]
    path = project.root / "work" / "voices.md"
    path.write_text("\n".join(out) + "\n", encoding="utf-8")
    return path


# ---------- 3. 樣本 → 名字 ----------
def _seconds(t: str) -> float:
    parts = [float(x) for x in t.split(":")]
    return sum(x * 60**i for i, x in enumerate(reversed(parts)))


def load_seeds(project: Project, v: Voices) -> tuple[list[str], np.ndarray]:
    """speakers.toml → 每一段聲音是誰的樣本（-1 代表不是樣本）。"""
    path = project.root / "speakers.toml"
    if not path.exists():
        raise Stop(f"還沒有 {path}。先跑「subs voices」，聽過 work/voices.md 之後再寫。")
    try:
        table = tomllib.loads(path.read_text(encoding="utf-8"))
    except tomllib.TOMLDecodeError as e:
        raise Stop(f"speakers.toml 的格式有錯：{e}") from None
    names = [n for n, where in table.items() if any(where.values())]
    if len(names) < 2:
        raise Stop("speakers.toml 至少要有兩個人的樣本，才分得出誰是誰。")
    seed = np.full(len(v.runs), -1)
    ids = {ep.id for ep in v.eps}
    for k, name in enumerate(names):
        for ep_id, spots in table[name].items():
            if ep_id not in ids:
                raise Stop(f"speakers.toml：{name} 底下的「{ep_id}」不是 project.toml 裡的集數。")
            for spot in spots:
                hits = find_runs(v.runs, ep_id, str(spot))
                if not hits:
                    print(f"  略過樣本：{name} 在 {ep_id} 的「{spot}」沒有一段完整、超過 {MIN_RUN} 秒的說話聲")
                for j in hits:
                    if seed[j] not in (-1, k):
                        raise Stop(f"speakers.toml：{ep_id} {clock(v.runs[j]['s'])} 同時寫給了 {names[seed[j]]} 和 {name}。")
                    seed[j] = k
    if empty := [n for k, n in enumerate(names) if not (seed == k).any()]:
        raise Stop(f"speakers.toml：{'、'.join(empty)} 沒有一個樣本能用，請換幾句長一點的。")
    return names, seed


def find_runs(runs: list[dict], ep_id: str, spot: str) -> list[int]:
    """「1:06」＝那一刻的那段；「5:58-6:10」＝這段時間內完整說完的；「#223-232」＝用句子編號。"""
    mine = [j for j, r in enumerate(runs) if r["ep"].id == ep_id]
    if m := re.fullmatch(r"#(\d+)(?:-(\d+))?", spot):
        lo, hi = int(m[1]), int(m[2] or m[1])
        return [j for j in mine if lo <= runs[j]["ids"][0] and runs[j]["ids"][-1] <= hi]
    try:
        if "-" in spot:
            a, b = map(_seconds, spot.split("-"))
            return [j for j in mine if runs[j]["s"] >= a - 0.5 and runs[j]["e"] <= b + 0.5]
        t = _seconds(spot)
    except ValueError:
        raise Stop(f"speakers.toml：看不懂時間「{spot}」。可以寫 1:06、5:58-6:10 或 #223-232。") from None
    near = [j for j in mine if runs[j]["s"] - 1.5 <= t <= runs[j]["e"] + 0.5]
    return [min(near, key=lambda j: abs(runs[j]["s"] - t))] if near else []


def learn(X, dur, seed, k):
    """用樣本算出每個人的平均聲音，再把很有把握的句子加進來重算，直到不再變動。樣本的份量永遠比較重。"""
    w = np.minimum(dur, 6)
    C = centers(X, seed, w, k)
    for _ in range(15):
        S = X @ C.T
        top = np.sort(S, 1)
        sure = (dur >= 1.5) & (top[:, -1] > 0.66) & (top[:, -1] - top[:, -2] > 0.09)
        lab = np.where(seed >= 0, seed, np.where(sure, S.argmax(1), -1))
        new = centers(X, lab, np.where(seed >= 0, 4 * w, w), k)
        moved = np.abs(new - C).max()
        C = new
        if moved < 1e-3:
            break
    return C


def judge(X, C, opt):
    """回傳（最像誰、像不像到可以標名字）。"""
    S = X @ C.T
    top = np.sort(S, 1)
    return S, S.argmax(1), (top[:, -1] > opt["min_similarity"]) & (top[:, -1] - top[:, -2] > opt["min_margin"])


def self_check(v: Voices, names, seed, opt) -> dict:
    """輪流藏起一個樣本，看認不認得回來。這只能檢查樣本之間合不合，樣本本身給錯是看不出來的。"""
    out = {"total": 0, "right": 0, "sure": 0, "sure_right": 0, "wrong": []}
    for j in np.where(seed >= 0)[0]:
        rest = seed.copy()
        rest[j] = -1
        if not (rest == seed[j]).any():
            continue
        _, who, sure = judge(v.X[[j]], learn(v.X, v.dur, rest, len(names)), opt)
        right = who[0] == seed[j]
        out["total"] += 1
        out["right"] += int(right)
        out["sure"] += int(sure[0])
        out["sure_right"] += int(sure[0] and right)
        if not right:
            r = v.runs[j]
            out["wrong"].append((names[seed[j]], names[who[0]], r["ep"].id, clock(r["s"]), r["text"][:24]))
    return out


def label(project: Project) -> tuple[dict[str, dict[int, tuple[str, int]]], dict]:
    """每一集：句子編號 → (名字, 把握程度 3 樣本／2 很像／1 靠同一塊的編號推的)。"""
    v = Voices(project.episodes)
    names, seed = load_seeds(project, v)
    S, who, sure = judge(v.X, learn(v.X, v.dur, seed, len(names)), project.names)
    out: dict[str, dict] = {}
    for ep in project.episodes:
        got: dict[int, tuple[str, int]] = {}
        mine = [j for j, r in enumerate(v.runs) if r["ep"] is ep]
        votes: dict[str, np.ndarray] = defaultdict(lambda: np.zeros(len(names)))
        for j in mine:
            if sure[j]:
                votes[v.runs[j]["local"]][who[j]] += v.dur[j]
        for j in mine:
            r = v.runs[j]
            pick = None
            if seed[j] >= 0:
                pick = (names[seed[j]], 3)
            elif sure[j]:
                pick = (names[who[j]], 2)
            else:
                # 自己不夠像，但同一塊裡同編號的其他句幾乎都是某個人，而且這句也接近他
                g = votes[r["local"]]
                t = g.argmax()
                if g.sum() >= 1.5 and g[t] / g.sum() >= 0.75 and S[j, t] > S[j].max() - 0.10:
                    pick = (names[t], 1)
            if pick:
                got |= {i: pick for i in r["ids"]}
        for i, s in enumerate(read_json(ep.work / "segments.json")):
            if i not in got and s["end"] - s["start"] < MIN_RUN:  # 「對」「喔」這種太短的
                g = votes[s["speaker"]]
                if g.sum() >= 4 and g.max() / g.sum() >= 0.9:
                    got[i] = (names[g.argmax()], 1)
        out[ep.id] = got
    return out, self_check(v, names, seed, project.names)
