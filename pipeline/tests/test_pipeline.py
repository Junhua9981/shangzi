"""不用顯示卡、不用下載模型就能跑的測試。"""
import json
import re
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import numpy as np
import pytest
import soundfile as sf
from subs import build, cues, export, listen, llm, review, text, voices
from subs.cli import main
from subs.project import Project, Stop, write_json

TOML = """
title = "測試"
[[episode]]
id = "ep1"
media = "media/ep1.wav"
url = "https://youtu.be/xxxx"
[words]
people = ["阿芳", "小宇"]
terms = ["鴛鴦鍋"]
[replace]
"元央鍋" = "鴛鴦鍋"
[[pattern]]
find = '^嗯+$'
to = '-'
"""


def seg(s, e, who, t):
    return {"start": s, "end": e, "speaker": who, "text": t}


SEGS = [
    seg(0, 2.5, "0:S01", "今天只讨论一件事，汤头"),
    seg(2.6, 3.2, "0:S02", "麻辣"),
    seg(3.3, 3.6, "0:S01", "嗯嗯"),
    seg(5, 8, "0:S02", "我要點元央鍋"),
    seg(8.2, 11, "0:S01", "好 那就這樣決定"),
    seg(150, 153, "1:S01", "所以結論是點麻辣"),
    seg(153.5, 156, "1:S02", "不對 是鴛鴦鍋才對"),
]


@pytest.fixture
def project(tmp_path):
    (tmp_path / "project.toml").write_text(TOML, encoding="utf-8")
    p = Project.load(tmp_path)
    ep = p.episodes[0]
    write_json(ep.work / "segments.json", SEGS)
    sf.write(ep.work / "audio.wav", np.zeros(16000 * 160, dtype="float32"), 16000)
    return p


# ---------- 切塊與合併 ----------
def test_chunks_cover_everything_without_a_useless_tail():
    assert listen.chunk_starts(100, 150, 140) == [0]
    assert listen.chunk_starts(149, 150, 140) == [0]  # 第一塊已經整段蓋到
    assert listen.chunk_starts(300, 150, 140) == [0, 140, 280]
    assert listen.chunk_starts(300, 150, 140, first=70) == [0, 70, 210]


def test_overlap_is_split_in_the_middle_and_speakers_stay_separate():
    a = {"t0": 0, "dur": 150, "segs": [seg(1, 2, "S01", "一"), seg(142, 144, "S01", "重疊前半"), seg(146, 149, "S01", "重疊後半")]}
    b = {"t0": 140, "dur": 150, "segs": [seg(142, 144, "S01", "重疊前半"), seg(146, 149, "S01", "重疊後半"), seg(200, 201, "S02", "二")]}
    out = listen.merge_chunks([b, a])
    assert [(s["speaker"], s["text"]) for s in out] == [("0:S01", "一"), ("0:S01", "重疊前半"), ("1:S01", "重疊後半"), ("1:S02", "二")]


# ---------- 文字 ----------
def test_tidy(project):
    assert text.tidy("今天只讨论一件事，汤头", project) == "今天只討論一件事 湯頭"
    assert text.tidy("元央锅", project) == "鴛鴦鍋"
    assert text.tidy("嗯嗯嗯", project) == "-"


def test_edits_win_and_bad_lines_are_reported(project):
    ep = project.episodes[0]
    ep.edits.parent.mkdir()
    ep.llm_edits.write_text("1|麻辣鍋\n4|模型改的\n", encoding="utf-8")
    ep.edits.write_text("# 註解\n4|我改的\n0|-\n", encoding="utf-8")
    lines = {x["id"]: x["t"] for x in text.final_lines(project, ep, SEGS)}
    assert lines[1] == "麻辣鍋" and lines[4] == "我改的" and 0 not in lines and 2 not in lines
    ep.edits.write_text("沒有編號", encoding="utf-8")
    with pytest.raises(Stop, match="第 1 行"):
        text.final_lines(project, ep, SEGS)
    ep.edits.write_text("99|x", encoding="utf-8")
    with pytest.raises(Stop, match="不存在的編號"):
        text.final_lines(project, ep, SEGS)


# ---------- 字幕格 ----------
def line(i, s, e, who, t):
    return {"id": i, "s": s, "e": e, "sp": who, "t": t}


def test_long_lines_split_at_spaces_but_not_inside_english():
    out = cues.split_long([line(0, 0, 10, "a", "這一句話真的非常非常長 所以要在空格這裡拆開")])
    assert [x["t"] for x in out] == ["這一句話真的非常非常長", "所以要在空格這裡拆開"]
    assert out[0]["e"] == out[1]["s"]
    assert len(cues.split_long([line(0, 0, 10, "a", "Beyblade X Go Shoot Championship")])) == 1


def test_crosstalk_becomes_two_rows():
    got = cues.make_cues([line(0, 0, 0.8, "a", "昆布？"), line(1, 0.9, 1.6, "b", "昆布？"), line(2, 5, 6, "a", "好")], 10)
    assert [c.text() for c in got] == [["昆布？", "昆布？"], ["好"]]


def test_timing_never_overlaps_and_is_readable():
    rng = np.random.default_rng(1)
    t, lines = 0.0, []
    for i in range(400):
        s = t + rng.choice([-0.3, 0, 0.05, 0.2, 1])
        e = s + rng.uniform(0.1, 3)
        lines.append(line(i, round(max(s, 0), 2), round(max(e, 0.1), 2), str(rng.integers(3)), "字" * int(rng.integers(1, 15))))
        t = e
    lines.sort(key=lambda x: (x["s"], x["e"]))
    got = cues.make_cues(lines, t + 1)
    assert all(a.e <= b.s + 1e-6 for a, b in zip(got, got[1:]))
    assert sorted(x["id"] for c in got for row in c.rows for x in row) == list(range(400))


# ---------- 輸出 ----------
CELLS = [(1.0, 2.0, [("阿芳", "昆布？"), (None, "蛤 <b>")]), (61.5, 63.25, [("小宇", "A & B")]), (0, 0.5, [(None, "開頭")])]


def test_srt_and_vtt():
    assert export.srt(CELLS[:2], names=True) == "1\n00:00:01,000 --> 00:00:02,000\n阿芳：昆布？\n- 蛤 <b>\n\n2\n00:01:01,500 --> 00:01:03,250\n小宇：A & B\n"
    assert export.srt(CELLS[:1]).splitlines()[2:] == ["- 昆布？", "- 蛤 <b>"]
    assert "<v 阿芳>昆布？</v>\n- 蛤 &lt;b&gt;" in export.vtt(CELLS)


def test_ytt_avoids_youtube_upload_quirks():
    out = export.ytt(CELLS, {"阿芳": "#ff6b9a", "小宇": "#ffffff"})
    assert re.findall(r'<pen id="(\d+)" fc="(#\w+)"', out) == [("1", "#FEFEFE"), ("2", "#FF6B9A")]
    assert '<s p="2">阿芳：昆布？</s>\u200b<s p="1">\u200b\n- 蛤 &lt;b&gt;</s>' in out
    assert '<p t="1" ' in out  # 從 0 開始的要改成 1 毫秒


def test_colors_fixed_first_then_by_talking_time():
    cells = [(0, 9, [("多話", "a")]), (9, 10, [("少話", "b")]), (10, 11, [("指定", "c")])]
    got = export.pick_colors(cells, {"指定": export.COLORS[0]})
    assert got == {"指定": export.COLORS[0], "多話": export.COLORS[1], "少話": export.COLORS[2]}


# ---------- 誰在說話 ----------
@pytest.fixture
def two_voices(project):
    """兩個人、兩塊，假的聲紋：第二塊的編號跟第一塊相反。"""
    ep = project.episodes[0]
    runs = voices.speech_runs(SEGS)
    truth = {0: 0, 3: 1, 4: 0, 5: 1, 6: 0}  # 第幾句 → 是誰
    rng = np.random.default_rng(0)
    base = np.eye(8)[:2]
    X = np.array([base[truth[r["ids"][0]]] + rng.normal(0, 0.05, 8) for r in runs])
    write_json(ep.work / "runs.json", runs)
    np.save(ep.work / "voices.npy", X / np.linalg.norm(X, axis=1, keepdims=True))
    return project


def test_short_lines_get_no_voiceprint():
    assert [r["ids"] for r in voices.speech_runs(SEGS)] == [[0], [3], [4], [5], [6]]


def test_names_follow_the_voice_not_the_local_number(two_voices):
    (two_voices.root / "speakers.toml").write_text('["阿芳"]\nep1 = ["0:01"]\n["小宇"]\nep1 = ["5-8"]\n'.replace("5-8", "0:05-0:08"), encoding="utf-8")
    who, _ = voices.label(two_voices)
    assert {i: n for i, (n, _) in who["ep1"].items() if i in (0, 3, 4, 5, 6)} == {0: "阿芳", 3: "小宇", 4: "阿芳", 5: "小宇", 6: "阿芳"}
    build.build_named(two_voices, who)
    out = (two_voices.root / "out/ep1.named.srt").read_text(encoding="utf-8")
    assert "小宇：我要點鴛鴦鍋" in out and "阿芳：不對 是鴛鴦鍋才對" in out
    assert "\n- 麻辣" in out or "\n麻辣" in out  # 太短的「麻辣」沒有把握，不標名字


@pytest.mark.parametrize(
    ("toml", "message"),
    [
        ('["阿芳"]\nep1 = ["0:01"]\n', "至少要有兩個人"),
        ('["阿芳"]\nep9 = ["0:01"]\n["小宇"]\nep1 = ["0:05"]\n', "不是 project.toml"),
        ('["阿芳"]\nep1 = ["0:01"]\n["小宇"]\nep1 = ["0:01"]\n', "同時寫給了"),
        ('["阿芳"]\nep1 = ["0:01"]\n["小宇"]\nep1 = ["1:00"]\n', "沒有一個樣本能用"),
        ('["阿芳"]\nep1 = ["abc"]\n["小宇"]\nep1 = ["0:05"]\n', "看不懂時間"),
    ],
)
def test_bad_samples_are_explained(two_voices, toml, message):
    (two_voices.root / "speakers.toml").write_text(toml, encoding="utf-8")
    with pytest.raises(Stop, match=message):
        voices.label(two_voices)


def test_groups_page_links_to_the_moment(two_voices):
    page = voices.write_groups(two_voices, voices.make_groups(two_voices), {1: ("阿芳", "她在主持")}).read_text(encoding="utf-8")
    assert "[2:33](https://youtu.be/xxxx?t=152)" in page and page.count("## 聲音") == 2 and "**阿芳**" in page


# ---------- 語言模型（用假的伺服器） ----------
@pytest.fixture
def fake_llm(project):
    seen = {}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            seen["body"] = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            seen["auth"] = self.headers.get("Authorization")
            data = json.dumps({"choices": [{"message": {"content": seen["reply"]}}]}).encode()
            self.send_response(200)
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *_):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    project.llm = {"base_url": f"http://127.0.0.1:{server.server_port}/v1", "model": "m", "api_key_env": "TEST_KEY"}
    yield seen
    server.shutdown()


def test_proofread_keeps_small_fixes_and_blocks_rewrites(project, fake_llm, monkeypatch):
    monkeypatch.setenv("TEST_KEY", "secret")
    ep = project.episodes[0]
    fake_llm["reply"] = "<think>想一下 0|不算</think>\n1|麻辣鍋\n3|今天天氣真好我們一起出去玩吧大家覺得怎麼樣\n4|-\n88|沒有這句\n5|所以結論是點麻辣"
    llm.proofread(project, ep)
    assert text.load_edits(ep) == {1: "麻辣鍋"}
    assert "# 3|" in ep.llm_edits.read_text(encoding="utf-8")
    assert fake_llm["auth"] == "Bearer secret"
    assert "鴛鴦鍋" in fake_llm["body"]["messages"][0]["content"]


def test_guess_names(two_voices, fake_llm):
    fake_llm["reply"] = '好的：[{"voice": 1, "name": "阿芳", "why": "在主持"}, {"voice": 2, "name": "不知道", "why": ""}]'
    assert llm.guess_names(two_voices, voices.make_groups(two_voices)) == {1: ("阿芳", "在主持")}
    fake_llm["reply"] = "我不確定"
    assert llm.guess_names(two_voices, voices.make_groups(two_voices)) == {}


# ---------- 指令 ----------
def test_review_sheet_shows_only_differences(project):
    ep = project.episodes[0]
    write_json(ep.work / "again.json", [s | {"text": s["text"].replace("麻辣", "馬拉")} for s in SEGS])
    review.write_review(project, ep)
    sheet = (ep.work / "review.txt").read_text(encoding="utf-8")
    assert sheet.count("再聽：") == 2 and "3(S02)我要點鴛鴦鍋" in sheet and ep.edits.exists()


def test_command_line(tmp_path, capsys):
    show = tmp_path / "show"
    main(["init", str(show)])
    assert (show / "project.toml").exists() and (show / "speakers.toml").exists()
    Project.load(show)
    with pytest.raises(SystemExit, match="找不到"):
        main(["listen", str(show)])
    with pytest.raises(SystemExit, match="subs listen"):
        main(["build", str(show)])
    with pytest.raises(SystemExit, match="已經有"):
        main(["init", str(show)])
