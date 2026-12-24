// 字幕檔讀寫：不用瀏覽器，node --test 就能跑
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const SZ = require('../extension/js/parse.js');

const hotpot = SZ.parse(fs.readFileSync(path.join(__dirname, 'fixtures/hotpot.vtt'), 'utf8'));
const plain = (cues) => cues.map(({ s, e, l }) => ({ s, e, l }));
const texts = (cues) => cues.map((c) => c.l.map((x) => x.t));
const one = (text) => plain(SZ.parse(text));

test('VTT：讀得到每一句和四位講者', () => {
  assert.equal(hotpot.length, 49);
  assert.deepEqual([...new Set(hotpot.flatMap((c) => c.l.map((x) => x.sp)))].sort(), ['大鬍', '小宇', '美玲', '阿芳'].sort());
  assert.ok(hotpot.some((c) => c.l.length === 2), '有兩個人同時說話的格子');
});

test('匯出再讀回來，內容不變', () => {
  assert.deepEqual(plain(SZ.parse(SZ.toVtt(hotpot))), plain(hotpot));
  assert.deepEqual(plain(SZ.parse(SZ.toSrt(hotpot, { names: true }))), plain(hotpot));
  assert.deepEqual(texts(SZ.parse(SZ.toSrt(hotpot))), texts(hotpot));
});

test('YTT：名字、顏色、時間都能來回', () => {
  const colors = { 阿芳: '#ff6b9a', 小宇: '#4db5ff', 美玲: '#ffcb3d', 大鬍: '#3fd08f' };
  const text = SZ.toYtt(hotpot, { colors });
  const back = SZ.parse(text);
  assert.deepEqual(plain(back), plain(hotpot));
  assert.deepEqual(back.colors, colors);
  // YouTube 上傳時的毛病：編號要遞增、不能用純白、開始時間不能是 0
  assert.deepEqual([...text.matchAll(/<pen id="(\d+)"/g)].map((m) => +m[1]), [1, 2, 3, 4, 5]);
  assert.ok(!/FFFFFF/i.test(text));
  assert.ok(![...text.matchAll(/ t="(\d+)"/g)].some((m) => +m[1] < 1));
});

test('時間偏移只影響時間', () => {
  const moved = SZ.parse(SZ.toSrt(hotpot, { offset: 1.5 }));
  assert.ok(moved.every((c, i) => Math.abs(c.s - hotpot[i].s - 1.5) < 0.002));
});

test('SRT：編號、空行、標籤、數字開頭的字幕', () => {
  assert.deepEqual(one('1\r\n00:00:01,000 --> 00:00:02,000\r\nhello <i>w</i>\r\n\r\nsecond para\r\n\r\n2\r\n00:00:03,5 --> 00:00:04,000\r\n2026\r\n'), [
    { s: 1, e: 2, l: [{ sp: null, t: 'hello w\nsecond para' }] },
    { s: 3.5, e: 4, l: [{ sp: null, t: '2026' }] },
  ]);
});

test('SRT：「名字：內容」要整份都像才拆，「12:30」不是名字', () => {
  assert.equal(one('1\n00:00:01,000 --> 00:00:02,000\n時間是 12:30 喔\n\n2\n00:00:02,000 --> 00:00:03,000\n12:30 到\n').flatMap((c) => c.l).filter((x) => x.sp).length, 0);
  const named = one(['老闆：今天公休', '客人：蛤', '老闆：明天再來', '客人：好'].map((t, i) => `${i + 1}\n00:00:0${i},000 --> 00:00:0${i},900\n${t}\n`).join('\n'));
  assert.deepEqual(named.map((c) => c.l[0].sp), ['老闆', '客人', '老闆', '客人']);
});

test('SRT／VTT：檔案裡的顏色', () => {
  const [c] = one('1\n00:00:01,000 --> 00:00:02,000\n<font color="#ff0000">紅</font>\n<font color=yellow>黃</font>\n');
  assert.deepEqual(c.l, [{ sp: null, t: '紅', c: '#ff0000' }, { sp: null, t: '黃', c: '#ffff00' }]);
  assert.equal(one('WEBVTT\n\n00:01.000 --> 00:02.000\n<c.yellow.bg_blue>黃</c>\n')[0].l[0].c, '#ffff00');
  assert.equal(one('1\n00:00:01,000 --> 00:00:02,000\n<font color="#ffffff">白</font>\n')[0].l[0].c, undefined);
});

test('VTT：樣式、註解、行內時間、多行同一人', () => {
  assert.deepEqual(one('WEBVTT - x\n\nSTYLE\n::cue{}\n\nNOTE a\n\nid\n01:02.500 --> 01:03.000 align:start\n<v.loud 小明 王>嗨 &amp; <00:01:02.700><c>你</c>\n第二行</v>\n'), [
    { s: 62.5, e: 63, l: [{ sp: '小明 王', t: '嗨 & 你\n第二行' }] },
  ]);
});

test('ASS：講者、樣式顏色、逗號、向量繪圖', () => {
  const head = '[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour\nStyle: Default,A,20,&H00FFFFFF\nStyle: Bob,A,20,&H0000FFFF\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n';
  assert.deepEqual(
    one(head + 'Dialogue: 0,0:00:01.00,0:00:02.50,Default,阿明,0,0,0,,{\\an8}早安，\\N各位\nDialogue: 0,0:00:02.00,0:00:03.00,Bob,,0,0,0,,黃, 逗號\nDialogue: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,{\\p1}m 0 0 l 1 1\n'),
    [
      { s: 1, e: 2.5, l: [{ sp: '阿明', t: '早安，\n各位' }] },
      { s: 2, e: 3, l: [{ sp: null, t: '黃, 逗號', c: '#ffff00' }] },
    ],
  );
});

test('TTML：影格時間、樣式顏色、講者', () => {
  const [a, b] = one('<?xml version="1.0"?><tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="x" xmlns:tts="y" ttp:frameRate="25"><head><metadata><ttm:agent xml:id="a1" type="person"><ttm:name type="full">小明</ttm:name></ttm:agent></metadata><styling><style xml:id="s1" tts:color="#00ff00"/></styling></head><body><div><p begin="00:00:01:05" end="2.5s" style="s1">綠<br/>二行 &amp; x</p><p begin="3s" dur="1s" ttm:agent="a1">名字</p></div></body></tt>');
  assert.deepEqual(a, { s: 1.2, e: 2.5, l: [{ sp: null, t: '綠\n二行 & x', c: '#00ff00' }] });
  assert.deepEqual(b, { s: 3, e: 4, l: [{ sp: '小明', t: '名字' }] });
});

test('SBV、SubViewer、MicroDVD', () => {
  assert.deepEqual(one('0:00:01.000,0:00:02.000\n一\n二\n\n0:00:03.000,0:00:04.000\n三\n').map((c) => c.l[0].t), ['一\n二', '三']);
  assert.deepEqual(one('[INFORMATION]\n[END INFORMATION]\n00:00:01.00,00:00:02.50\n一[br]二\n'), [{ s: 1, e: 2.5, l: [{ sp: null, t: '一\n二' }] }]);
  assert.deepEqual(one('{1}{1}25\n{25}{50}哈囉|{y:i}世界\n'), [{ s: 1, e: 2, l: [{ sp: null, t: '哈囉\n世界' }] }]);
  assert.match(SZ.parse('{24}{48}哈囉\n').note, /影格率/);
});

test('SMI：兩種語言取第一種，空白代表結束', () => {
  const cues = one('<SAMI><BODY><SYNC Start=1000><P Class=KRCC>안녕<P Class=ENCC>hi<SYNC Start=2000><P Class=KRCC>&nbsp;<P Class=ENCC>&nbsp;<SYNC Start=3000><P Class=KRCC><font color="#00ffff">둘</font><br>셋</BODY></SAMI>');
  assert.deepEqual(cues.map((c) => [c.s, c.l[0].t]), [[1, '안녕'], [3, '둘']]);
});

test('LRC：同一個時間兩行放同一格', () => {
  const cues = one('[ti:歌名]\n[00:01.00]- 第一句\n[00:01.00]- 對唱\n[00:03.50]第二句\n');
  assert.deepEqual(cues.map((c) => [c.s, c.e, c.l.map((x) => x.t)]), [[1, 3.5, ['第一句', '對唱']], [3.5, 15.5, ['第二句']]]);
});

test('JSON：YouTube json3 和 WhisperX', () => {
  assert.deepEqual(one('{"events":[{"tStartMs":0,"dDurationMs":9},{"tStartMs":1000,"dDurationMs":500,"segs":[{"utf8":"嗨"}]}]}'), [{ s: 1, e: 1.5, l: [{ sp: null, t: '嗨' }] }]);
  assert.deepEqual(one('{"segments":[{"start":1,"end":2,"text":" hi","speaker":"SPEAKER_01"}]}'), [{ s: 1, e: 2, l: [{ sp: 'SPEAKER_01', t: 'hi' }] }]);
});

test('編碼：Big5 和 UTF-16', () => {
  const buf = (...b) => Uint8Array.from(b).buffer;
  assert.equal(SZ.decode(buf(0xa4, 0xa4, 0xa4, 0xe5)), '中文');
  assert.equal(SZ.decode(buf(0xff, 0xfe, 0x2d, 0x4e)).replace('\uFEFF', ''), '中');
});

test('壞掉或沒有時間的檔案：回傳空的，不會丟錯', () => {
  for (const x of ['', '{"a":', '只是文字\n沒有時間', '<tt><body>', '[Events]\nDialogue: x']) assert.equal(SZ.parse(x).length, 0, x);
});
