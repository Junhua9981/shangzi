import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { fixture, open } from './harness.mjs';

const SZ = createRequire(import.meta.url)('../../extension/js/parse.js');
const HOTPOT = fixture('hotpot.vtt');
const cues = SZ.parse(fs.readFileSync(HOTPOT, 'utf8'));
const mid = (text) => {
  const c = cues.find((x) => x.l.some((y) => y.t.includes(text)));
  return (c.s + c.e) / 2;
};
let b;
before(async () => (b = await open()));
after(async () => {
  await b?.close();
});

test('一開始只有按鈕，不打擾', async () => {
  assert.equal(await b.panel.count(), 0);
  assert.equal(await b.page.locator('.shangzi-btn').count(), 2); // 子母視窗、字幕
});

test('不是字幕的檔案會說明原因', async () => {
  await b.drop('photo.png', 'x');
  assert.match(await b.toast(), /不是看得懂的字幕檔/);
  await b.drop('empty.srt', 'hello');
  assert.match(await b.toast(), /找不到有時間的字幕/);
  await b.drop('subs.idx', 'x');
  assert.match(await b.toast(), /圖片/);
});

test('載入後，每個時間點顯示的都是對的那句', async () => {
  await b.drop(HOTPOT);
  assert.match(await b.toast(), /載入 49 句，4 位講者/);
  for (const c of cues.filter((_, i) => i % 4 === 0)) {
    await b.seek((c.s + c.e) / 2);
    assert.deepEqual(await b.shown(), c.l.map((x) => x.t));
  }
});

test('兩個人同時說話會分兩行、兩種顏色', async () => {
  const two = cues.find((c) => c.l.length === 2);
  await b.seek((two.s + two.e) / 2);
  const colors = await b.overlay.locator('.line').evaluateAll((a) => a.map((e) => e.style.getPropertyValue('--c')));
  assert.equal(new Set(colors).size, 2);
});

test('沒人說話時不顯示；廣告時不顯示', async () => {
  const i = cues.findIndex((c, k) => cues[k + 1] && cues[k + 1].s - c.e > 1);
  await b.seek((cues[i].e + cues[i + 1].s) / 2);
  assert.deepEqual(await b.shown(), []);
  await b.seek(mid('印在桌上'));
  const ad = (on) =>
    b.page.evaluate((x) => {
      document.querySelector('#movie_player').classList.toggle('ad-showing', x);
      document.querySelector('video').dispatchEvent(new Event('timeupdate'));
    }, on);
  await ad(true);
  assert.deepEqual(await b.shown(), []);
  await b.row('丸子呢').locator('.tt').click();
  assert.match(await b.toast(), /廣告/);
  await ad(false);
  assert.equal((await b.shown()).length, 1);
});

test('開關：關掉時把 YouTube 原本的字幕還回來', async () => {
  const native = () => b.page.evaluate(() => getComputedStyle(document.querySelector('.ytp-caption-window-container')).visibility);
  assert.equal(await native(), 'hidden');
  await b.panel.locator('.sw').click();
  assert.equal(await native(), 'visible');
  assert.deepEqual(await b.shown(), []);
  await b.panel.locator('.sw').click();
  assert.equal(await native(), 'hidden');
});

test('點一句就跳過去；按數字鍵換講者，按鍵不會傳到 YouTube', async () => {
  await b.row('昆布很甜好不好').locator('.tt').click();
  await b.settle();
  assert.ok(Math.abs((await b.video('currentTime')) - cues.find((c) => c.l[0].t === '昆布很甜好不好').s) < 0.1);
  await b.page.evaluate(() => (window.keys = []));
  const names = await b.panel.locator('.lane button').allInnerTexts();
  const other = names.findIndex((n) => n !== '大鬍');
  await b.page.keyboard.press(String(other + 1));
  await b.settle();
  const who = () => b.panel.locator('.row').evaluateAll((rows) => rows.find((r) => r.innerText.includes('昆布很甜好不好')).style.getPropertyValue('--c'));
  const changed = await who();
  await b.page.keyboard.press('Control+z');
  await b.settle();
  assert.notEqual(await who(), changed);
  assert.deepEqual(await b.page.evaluate(() => window.keys), []);
});

test('改字、改時間、擋下錯的時間', async () => {
  await b.row('丸子呢').dblclick();
  await b.panel.locator('.edit textarea').fill('貢丸呢 j k');
  await b.page.keyboard.press('Enter');
  await b.settle();
  assert.equal(await b.panel.locator('.row', { hasText: '貢丸呢 j k' }).count(), 1);
  await b.row('貢丸呢').dblclick();
  await b.panel.locator('input.tm').nth(1).fill('0:01');
  await b.panel.locator('.acts .btn').first().click();
  assert.match(await b.panel.locator('[role=alert]').innerText(), /結束時間/);
  await b.panel.locator('input.tm').nth(0).fill('2:50');
  await b.panel.locator('input.tm').nth(1).fill('2:52');
  await b.panel.locator('.acts .btn').first().click();
  await b.settle();
  await b.seek(171);
  assert.deepEqual(await b.shown(), ['貢丸呢 j k']);
});

test('刪一句可以復原', async () => {
  const n = await b.panel.locator('.row').count();
  await b.row('白飯還是麵').dblclick();
  await b.panel.locator('.del').click();
  await b.settle();
  assert.equal(await b.panel.locator('.row').count(), n - 1);
  await b.panel.locator('.toast button').click();
  await b.settle();
  assert.equal(await b.panel.locator('.row').count(), n);
});

test('講者：改名、換色不撞色、只看一個人、合併', async () => {
  const lane = b.panel.locator('.lane button');
  const names = () => lane.allInnerTexts();
  const first = (await names())[0];
  const input = b.panel.locator('.pop input[type=text]');
  await lane.first().click();
  await input.fill('取消的名字');
  await b.page.keyboard.press('Escape');
  await b.settle();
  assert.ok((await names()).includes(first));
  await lane.first().click();
  await input.fill('新名字');
  await b.page.keyboard.press('Enter');
  await b.settle();
  assert.equal((await names())[0], '新名字');
  await lane.nth(1).click();
  await b.panel.locator('.chips button').first().click();
  await b.settle();
  const colors = await b.panel.locator('.lane').evaluateAll((a) => a.map((e) => e.style.getPropertyValue('--c')));
  assert.equal(new Set(colors).size, colors.length);
  await lane.nth(1).click();
  await b.panel.locator('.pop .menu button').click();
  await b.settle();
  assert.equal(await b.panel.locator('.tools output').innerText(), `${await b.panel.locator('.row:visible').count()} 句`);
  await lane.nth(1).click();
  await b.panel.locator('.pop .menu button').click();
  const count = (await names()).length;
  await lane.last().click();
  await input.fill('新名字');
  await b.page.keyboard.press('Enter');
  await b.settle();
  assert.equal((await names()).length, count - 1);
});

test('搜尋', async () => {
  const box = b.panel.locator('input[type=search]');
  await box.fill('昆布');
  await b.settle();
  const hits = await b.panel.locator('.row:visible').count();
  assert.ok(hits > 3);
  assert.equal(await b.panel.locator('mark').count(), hits);
  await box.fill('zzzz');
  assert.ok(await b.panel.locator('.none').isVisible());
  await box.fill('');
});

test('拖字幕改位置，點字幕是播放／暫停', async () => {
  await b.seek(mid('印在桌上'));
  const line = b.overlay.locator('.line').first();
  const from = await line.boundingBox();
  await b.page.mouse.move(from.x + 30, from.y + 10);
  await b.page.mouse.down();
  await b.page.mouse.move(from.x + 30, from.y - 190, { steps: 6 });
  await b.page.mouse.up();
  const to = await line.boundingBox();
  assert.ok(from.y - to.y > 150 && from.y - to.y < 230);
  assert.equal(await b.video('paused'), true);
  await line.click();
  await b.settle();
  assert.equal(await b.video('paused'), false);
  await b.page.evaluate(() => document.querySelector('video').pause());
});

test('四種匯出都讀得回來，時間偏移有算進去', async () => {
  await b.tab('檔案');
  for (let i = 0; i < 2; i++) await b.panel.locator('.step button').nth(1).click();
  assert.equal(await b.panel.locator('.step output').innerText(), '晚 0.2 秒');
  const out = [];
  for (let i = 0; i < 4; i++) {
    const [d] = await Promise.all([b.page.waitForEvent('download'), b.panel.locator('.files button').nth(i).click()]);
    out.push([d.suggestedFilename(), SZ.parse(fs.readFileSync(await d.path(), 'utf8'))]);
  }
  assert.deepEqual(out.map(([n]) => n.replace(/^.*(\.\w+)$/, '$1')), ['.srt', '.srt', '.ytt', '.vtt']);
  const [plain, named, ytt, vtt] = out.map((x) => x[1]);
  assert.equal(plain.length, vtt.length);
  assert.ok(Math.abs(plain[0].s - cues[0].s - 0.2) < 0.002);
  assert.deepEqual(named.map((c) => c.l), vtt.map((c) => c.l));
  assert.deepEqual(ytt.map((c) => c.l), vtt.map((c) => c.l));
  for (let i = 0; i < 2; i++) await b.panel.locator('.step button').nth(0).click();
  await b.tab('逐字稿');
});

test('重新整理、換影片、再回來，字幕和位置都還在', async () => {
  await b.settle(600);
  await b.page.reload();
  await b.panel.locator('.row').first().waitFor({ state: 'attached' });
  assert.equal(await b.panel.locator('.row', { hasText: '貢丸呢 j k' }).count(), 1);
  const y = await b.page.evaluate(() => document.querySelector('.shangzi-overlay').shadowRoot.querySelector('.stage').style.getPropertyValue('--y'));
  assert.ok(+y < 75);
  const go = (id) =>
    b.page.evaluate((v) => {
      history.pushState({}, '', `/watch?v=${v}`);
      document.dispatchEvent(new CustomEvent('yt-navigate-finish'));
    }, id);
  await go('BBBBBBBBBBB');
  await b.settle(400);
  assert.equal(await b.panel.count(), 0);
  await go('AAAAAAAAAAA');
  await b.settle(500);
  assert.ok((await b.panel.locator('.row').count()) > 40);
});

test('控制列出現時字幕讓開', async () => {
  await b.seek(mid('印在桌上'));
  await b.tab('樣式');
  await b.panel.locator('input[type=range]').nth(1).evaluate((e) => {
    e.value = 98;
    e.dispatchEvent(new Event('input'));
  });
  await b.settle(300);
  const y = async () => (await b.overlay.locator('.line').first().boundingBox()).y;
  const low = await y();
  await b.page.evaluate(() => document.querySelector('#movie_player').classList.remove('ytp-autohide'));
  await b.settle(500);
  assert.ok(low - (await y()) > 30);
});

test('全螢幕：字跟著放大，按鈕變成開關', async () => {
  await b.page.evaluate(() => void (document.querySelector('h1').onclick = () => document.querySelector('#movie_player').requestFullscreen()));
  await b.page.locator('h1').click();
  await b.settle(1000);
  await b.seek(mid('印在桌上'));
  assert.ok(await b.page.evaluate(() => !!document.fullscreenElement));
  const [font, height] = await Promise.all([
    b.overlay.locator('.line').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize)),
    b.page.evaluate(() => document.querySelector('#movie_player').clientHeight),
  ]);
  assert.ok(Math.abs(font / height - 0.054) < 0.003);
  await b.page.locator('.shangzi-btn').last().click();
  assert.deepEqual(await b.shown(), []);
  await b.page.locator('.shangzi-btn').last().click();
  assert.equal((await b.shown()).length, 1);
  await b.page.evaluate(() => document.exitFullscreen());
  await b.settle(300);
});

test('子母視窗：影片和字幕搬過去，關掉會放回原位', async () => {
  const text = '這句可以印在桌上';
  await b.seek(mid('印在桌上'));
  const place = () => b.page.evaluate(() => document.querySelector('.html5-video-container').firstElementChild?.tagName);
  assert.equal(await place(), 'VIDEO');
  const [pip] = await Promise.all([b.context.waitForEvent('page'), b.panel.locator('.to-pip').click()]);
  await pip.locator('video').waitFor();
  await pip.setViewportSize({ width: 480, height: 270 });
  const lines = () => pip.locator('.tx .f').allInnerTexts();
  assert.deepEqual(await lines(), [text]);
  assert.deepEqual(await b.shown(), [], '分頁上不重複顯示');
  assert.notEqual(await place(), 'VIDEO');
  assert.ok(await b.page.locator('.shangzi-away').isVisible());
  // 平常看不到控制列，滑鼠移進來才有；字幕會讓開
  const opacity = () => pip.locator('#bar').evaluate((e) => getComputedStyle(e).opacity);
  assert.equal(await opacity(), '0');
  const y = (await pip.locator('.line').first().boundingBox()).y;
  await pip.mouse.move(200, 100);
  await pip.waitForTimeout(400);
  assert.equal(await opacity(), '1');
  assert.ok(y - (await pip.locator('.line').first().boundingBox()).y > 15);
  // 播放、跳轉、開關字幕
  const state = (k) => pip.evaluate((x) => document.querySelector('video')[x], k);
  await pip.keyboard.press('k');
  await pip.waitForTimeout(300);
  assert.equal(await state('paused'), false);
  // 分頁被蓋住時，字幕照樣換句
  const other = await b.context.newPage();
  await other.goto('https://www.youtube.com/other');
  const next = cues.find((c) => c.l[0].t === '鴛鴦鍋是世界和平');
  await pip.evaluate((t) => void (document.querySelector('video').currentTime = t), next.s - 0.4);
  await pip.waitForTimeout(1200);
  assert.deepEqual(await lines(), next.l.map((x) => x.t));
  await other.close();
  await pip.keyboard.press('k');
  const t = await state('currentTime');
  await pip.keyboard.press('ArrowRight');
  await pip.waitForTimeout(200);
  assert.ok(Math.abs((await state('currentTime')) - t - 5) < 0.3);
  await pip.keyboard.press('c');
  assert.deepEqual(await lines(), []);
  // 自己的字幕關掉時，轉播 YouTube 原本的字幕
  await b.page.evaluate(() => {
    const s = document.createElement('span');
    s.className = 'ytp-caption-segment';
    s.textContent = '原本的字幕';
    document.querySelector('.ytp-caption-window-container').append(s);
  });
  await pip.waitForTimeout(200);
  assert.deepEqual(await lines(), ['原本的字幕']);
  await pip.keyboard.press('c');
  await b.page.evaluate(() => document.querySelector('.ytp-caption-segment').remove());
  await b.page.bringToFront();
  await b.page.locator('.shangzi-away button').click();
  await b.settle(400);
  assert.equal(await place(), 'VIDEO');
  assert.equal(await b.page.locator('.shangzi-away').count(), 0);
  await b.seek(mid('印在桌上'));
  assert.deepEqual(await b.shown(), [text]);
});

test('換成比較短的檔案不會出錯，也能換回來', async () => {
  await b.seek(160);
  await b.drop('short.srt', '1\n00:00:01,000 --> 00:00:04,000\n<font color="#3fd08f">綠色的人</font>\n<font color="yellow">黃色的人</font>\n');
  await b.seek(2);
  assert.deepEqual(await b.overlay.locator('.line').evaluateAll((a) => a.map((e) => e.style.getPropertyValue('--c'))), ['#3fd08f', '#ffff00']);
  await b.drop('short.srt', '1\n00:00:01,000 --> 00:00:04,000\n一\n');
  await b.panel.locator('.toast button').click();
  await b.settle();
  assert.equal(await b.panel.locator('.row').count(), 2);
});

test('檔案裡的 HTML 不會被執行', async () => {
  await b.drop('x.vtt', 'WEBVTT\n\n00:01.000 --> 00:04.000\n<v <img src=x onerror=alert(1)>>&lt;img src=x onerror=alert(1)&gt;</v>\n');
  assert.equal(await b.page.evaluate(() => document.querySelector('.shangzi-panel').shadowRoot.querySelectorAll('img').length), 0);
});

test('視窗變窄時面板移到影片下面', async () => {
  await b.page.evaluate(() => document.querySelector('ytd-watch-flexy').removeAttribute('is-two-columns_'));
  await b.page.setViewportSize({ width: 800, height: 900 });
  await b.settle(300);
  assert.equal(await b.page.evaluate(() => document.querySelector('.shangzi-panel').parentElement.id), 'below');
});

test('「我的字幕」列得出來，按兩次才刪', async () => {
  const id = b.worker.url().split('/')[2];
  await b.settle(500);
  const lib = await b.context.newPage();
  await lib.goto(`chrome-extension://${id}/library.html`);
  await lib.locator('#list li').first().waitFor();
  await lib.locator('#list button').click();
  assert.equal(await lib.locator('#list li').count(), 1);
  await lib.locator('#list button').click();
  await lib.waitForTimeout(200);
  assert.ok(await lib.locator('#mine').isHidden());
  await lib.close();
});

test('整個過程頁面沒有錯誤', () => assert.deepEqual(b.errors, []));
