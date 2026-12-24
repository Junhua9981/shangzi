# 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
# SPDX-License-Identifier: Apache-2.0
"""語音辨識。

第一個模型 MOSS-Transcribe-Diarize 同時給文字、時間和講者編號，字幕以它為準。
它一次聽太長會漏掉後半段，所以切成 150 秒一塊、每塊重疊 10 秒，最後在重疊處中間接起來。

再聽兩次當對照：MOSS 換一組切點和提示詞重聽，Breeze-ASR-25 用另一套模型聽。
三份稿不一樣的地方，就是校對時要看的地方。
"""
from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path

from .project import Episode, Project, Stop, read_json, write_json

MOSS = "OpenMOSS-Team/MOSS-Transcribe-Diarize"
BREEZE = "MediaTek-Research/Breeze-ASR-25"
QUIET = {"PYTHONWARNINGS": "ignore", "TRANSFORMERS_VERBOSITY": "error", "HF_HUB_DISABLE_PROGRESS_BARS": "1"}


def chunk_starts(duration: float, window: float, hop: float, first: float = 0) -> list[float]:
    """每一塊的開始時間。最後一塊如果已經被前一塊蓋到，就不用再切。"""
    out, t = [0.0], first or hop
    while duration - t > window - hop:
        out.append(float(t))
        t += hop
    return out


def merge_chunks(chunks: list[dict]) -> list[dict]:
    """重疊的 10 秒從中間切開，一人一半。講者編號前面加上塊號：不同塊的 S01 不是同一個人。"""
    chunks = sorted(chunks, key=lambda c: c["t0"])
    out = []
    for i, c in enumerate(chunks):
        lo = 0 if i == 0 else (c["t0"] + chunks[i - 1]["t0"] + chunks[i - 1]["dur"]) / 2
        hi = (chunks[i + 1]["t0"] + c["t0"] + c["dur"]) / 2 if i + 1 < len(chunks) else float("inf")
        for s in c["segs"]:
            if lo <= (s["start"] + s["end"]) / 2 < hi:
                out.append(s | {"speaker": f"{i}:{s['speaker']}"})
    return sorted(out, key=lambda s: (s["start"], s["end"]))


def hotwords(project: Project, full: bool) -> str:
    words = project.people + (project.terms if full else project.main_terms or project.terms[:20])
    return "热词提示：" + ", ".join(words) if words else ""


def _moss_worker(wav: str, out: str, prompt: str, window: float, starts: list[float]) -> None:
    import soundfile as sf
    import torch
    from moss_transcribe_diarize import parse_transcript
    from moss_transcribe_diarize.inference_utils import DEFAULT_PROMPT, build_transcription_messages, generate_transcription
    from transformers import AutoModelForCausalLM, AutoProcessor

    processor = AutoProcessor.from_pretrained(MOSS, trust_remote_code=True)
    model = AutoModelForCausalLM.from_pretrained(MOSS, trust_remote_code=True, dtype=torch.bfloat16, attn_implementation="sdpa").to("cuda").eval()
    audio, sr = sf.read(wav, dtype="float32")
    total, chunks = len(audio) / sr, []
    for t0 in starts:
        part = Path(out).with_suffix(f".{int(t0)}.wav")
        sf.write(part, audio[int(t0 * sr) : int(min(total, t0 + window) * sr)], sr)
        began = time.time()
        result = generate_transcription(
            model,
            processor,
            build_transcription_messages(str(part), DEFAULT_PROMPT + prompt),
            max_new_tokens=int(window * 18) + 400,
            do_sample=False,
            device=torch.device("cuda"),
            dtype=torch.bfloat16,
        )
        part.unlink()
        segs = [{"start": round(s.start + t0, 2), "end": round(s.end + t0, 2), "speaker": s.speaker, "text": s.text} for s in parse_transcript(result["text"])]
        chunks.append({"t0": t0, "dur": min(total, t0 + window) - t0, "segs": segs})
        write_json(Path(out), chunks)
        print(f"  {int(t0) // 60}:{int(t0) % 60:02} 起 {len(segs)} 句，{time.time() - began:.0f} 秒", flush=True)


def moss(project: Project, ep: Episode, wav: Path, name: str, full: bool, first: float = 0) -> list[dict]:
    done = ep.work / f"{name}.json"
    if done.exists():
        return read_json(done)
    import soundfile as sf

    opt = project.asr
    starts = chunk_starts(sf.info(str(wav)).duration, opt["window"], opt["hop"], first)
    n = max(1, min(int(opt["workers"]), len(starts)))
    jobs = []
    for i in range(n):
        out = ep.work / f"{name}.{i}.part.json"
        args = [str(wav), str(out), hotwords(project, full), str(opt["window"]), ",".join(map(str, starts[i::n]))]
        jobs.append((out, subprocess.Popen([sys.executable, "-m", "subs.listen", "moss", *args], env=os.environ | QUIET)))
    if failed := [out for out, p in jobs if p.wait()]:
        raise Stop(f"MOSS 沒跑完（{len(failed)}/{n} 個程序失敗），錯誤訊息在上面。顯示卡記憶體不夠的話，把 project.toml 的 workers 改小。")
    segs = merge_chunks([c for out, _ in jobs for c in read_json(out)])
    write_json(done, segs)
    for out, _ in jobs:
        out.unlink()
    return segs


def group_for_breeze(segs: list[dict]) -> list[list[dict]]:
    """Breeze 適合聽 12 秒內的片段：盡量在換人或停頓的地方切。"""
    groups, cur = [], []
    for s in segs:
        if cur:
            span = s["end"] - cur[0]["start"]
            turn = s["speaker"] != cur[-1]["speaker"] and cur[-1]["end"] - cur[0]["start"] >= 4
            if span > 12 or s["start"] - cur[-1]["end"] > 0.8 or turn:
                groups.append(cur)
                cur = []
        cur.append(s)
    return groups + [cur] if cur else groups


def _breeze_worker(wav: str, src: str, out: str) -> None:
    import soundfile as sf
    import torch
    from transformers import WhisperForConditionalGeneration, WhisperProcessor

    processor = WhisperProcessor.from_pretrained(BREEZE)
    model = WhisperForConditionalGeneration.from_pretrained(BREEZE, dtype=torch.float16).to("cuda").eval()
    audio, sr = sf.read(wav, dtype="float32")
    groups, result = group_for_breeze(read_json(Path(src))), []
    for i in range(0, len(groups), 8):
        batch = groups[i : i + 8]
        clips = [audio[int(max(0, g[0]["start"] - 0.15) * sr) : int((g[-1]["end"] + 0.2) * sr)] for g in batch]
        f = processor(clips, sampling_rate=sr, return_tensors="pt", return_attention_mask=True).to("cuda")
        with torch.inference_mode():
            ids = model.generate(f["input_features"].half(), attention_mask=f["attention_mask"], language="zh", task="transcribe", max_new_tokens=200, no_repeat_ngram_size=6)
        for g, text in zip(batch, processor.batch_decode(ids, skip_special_tokens=True)):
            result.append({"start": g[0]["start"], "end": g[-1]["end"], "text": text.strip()})
    write_json(Path(out), result)


def breeze(ep: Episode, wav: Path) -> None:
    done = ep.work / "breeze.json"
    if done.exists():
        return
    part = ep.work / "breeze.part.json"
    code = subprocess.run([sys.executable, "-m", "subs.listen", "breeze", str(wav), str(ep.work / "segments.json"), str(part)], env=os.environ | QUIET).returncode
    if code:
        raise Stop("Breeze 沒跑完，錯誤訊息在上面。")
    part.replace(done)


def listen(project: Project, ep: Episode, wav: Path) -> None:
    print(f"{ep.id}：MOSS 第一次聽")
    segs = moss(project, ep, wav, "segments", full=True)
    if project.asr["second_pass"]:
        print(f"{ep.id}：MOSS 換切點再聽一次")
        moss(project, ep, wav, "again", full=False, first=project.asr["hop"] / 2)
        print(f"{ep.id}：Breeze 聽第三次")
        breeze(ep, wav)
    print(f"{ep.id}：{len(segs)} 句")


if __name__ == "__main__":
    kind, *rest = sys.argv[1:]
    if kind == "moss":
        _moss_worker(rest[0], rest[1], rest[2], float(rest[3]), [float(x) for x in rest[4].split(",")])
    else:
        _breeze_worker(*rest)
