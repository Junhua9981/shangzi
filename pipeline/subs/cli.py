# 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
# SPDX-License-Identifier: Apache-2.0
"""subs：影音檔變成有名字和顏色的字幕。"""
from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

from . import build, cards, listen, llm, media, review, voices
from .project import Project, Stop

STEPS = """
流程（<專案> 是資料夾）：

  subs init <專案>      開一個新專案，照著 project.toml 填
  subs listen <專案>    聽寫三次（要 NVIDIA 顯示卡），產生校對稿
  subs build <專案>     套用你的校對，輸出沒有名字的 SRT
  subs voices <專案>    把聲音分堆，列出每堆的例句和時間讓你聽
  subs name <專案>      依 speakers.toml 標名字，輸出 SRT、VTT 和有顏色的 YTT

選用：
  subs cards <專案>     讀影片畫面上的字卡，找人名和專有名詞
  subs proofread <專案> 請語言模型先校對一輪
  subs voices <專案> --guess  請語言模型猜每堆聲音是誰
"""


def init(root: Path) -> None:
    if (root / "project.toml").exists():
        raise Stop(f"{root} 已經有 project.toml 了。")
    example = Path(__file__).with_name("template")
    root.mkdir(parents=True, exist_ok=True)
    (root / "media").mkdir(exist_ok=True)
    for f in ("project.toml", "speakers.toml"):
        shutil.copy(example / f, root / f)
    print(f"開好了：{root}\n1. 把影片或音檔放進 {root / 'media'}\n2. 改 {root / 'project.toml'}\n3. 跑「subs listen {root}」")


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(prog="subs", description=__doc__, epilog=STEPS, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("step", choices=["init", "listen", "cards", "proofread", "build", "voices", "name"], metavar="步驟")
    p.add_argument("project", type=Path, metavar="專案")
    p.add_argument("--episode", "-e", action="append", metavar="集", help="只做這一集，可以寫好幾次")
    p.add_argument("--groups", type=int, metavar="N", help="voices：分成幾堆，預設是 project.toml 的人數")
    p.add_argument("--guess", action="store_true", help="voices：請語言模型猜是誰")
    a = p.parse_args(argv)
    try:
        if a.step == "init":
            return init(a.project)
        project = Project.load(a.project)
        eps = project.pick(a.episode)
        if a.step == "listen":
            for ep in eps:
                listen.listen(project, ep, media.extract_audio(ep))
                review.write_review(project, ep)
        elif a.step == "cards":
            for ep in eps:
                cards.read_cards(ep)
        elif a.step == "proofread":
            for ep in eps:
                llm.proofread(project, ep)
        elif a.step == "build":
            for ep in eps:
                build.build(project, ep)
        elif a.step == "voices":
            for ep in eps:
                voices.embed(ep, media.extract_audio(ep))
            groups = voices.make_groups(project, a.groups)
            print(f"聽聽看是誰：{voices.write_groups(project, groups, llm.guess_names(project, groups) if a.guess else None)}")
        elif a.step == "name":
            who, check = voices.label(project)
            build.build_named(project, who)
            print(f"樣本自我檢查：{check['total']} 段裡認對 {check['right']} 段；程式有把握的 {check['sure']} 段裡認對 {check['sure_right']} 段")
            for truth, got, ep_id, when, text in check["wrong"]:
                print(f"  {ep_id} {when} 你寫 {truth}，聽起來像 {got}：{text}")
            print("這個數字只看樣本之間合不合。樣本如果一開始就給錯人，這裡看不出來，請挑幾句聽過。")
    except Stop as e:
        sys.exit(f"停下來了：{e}")


if __name__ == "__main__":
    main()
