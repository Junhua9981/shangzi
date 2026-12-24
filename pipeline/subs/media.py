# 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
# SPDX-License-Identifier: Apache-2.0
"""影音檔 → 16 kHz 單聲道 wav，也負責從影片裡抓畫面。"""
from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

from .project import Episode, Stop


def ffmpeg() -> str:
    if found := shutil.which("ffmpeg"):
        return found
    from static_ffmpeg import run  # 系統沒裝 ffmpeg 時用這個

    return run.get_or_fetch_platform_executables_else_raise()[0]


def run_ffmpeg(*args: str) -> None:
    done = subprocess.run([ffmpeg(), "-nostdin", "-v", "error", "-y", *args], stdin=subprocess.DEVNULL, capture_output=True, text=True)
    if done.returncode:
        raise Stop(f"ffmpeg 失敗：{done.stderr.strip()[-400:]}")


def extract_audio(ep: Episode) -> Path:
    wav = ep.work / "audio.wav"
    if wav.exists():
        return wav
    if not ep.media.exists():
        raise Stop(f"找不到 {ep.media}。請把影片或音檔放到這個位置。")
    part = wav.with_suffix(".part.wav")
    run_ffmpeg("-i", str(ep.media), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(part))
    part.replace(wav)
    return wav


def frames(ep: Episode, step: float) -> list[Path]:
    folder = ep.work / "frames"
    folder.mkdir(exist_ok=True)
    run_ffmpeg("-i", str(ep.media), "-vf", f"fps=1/{step}", str(folder / "%05d.jpg"))
    return sorted(folder.glob("*.jpg"))
