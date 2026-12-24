// 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
// SPDX-License-Identifier: Apache-2.0
// 從 store/icon.svg 產生外掛圖示，順便做 GitHub 的分享圖（1280×640）
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { fixture, open, root } from '../tests/browser/harness.mjs';

const uri = (type, data) => `data:${type};base64,${Buffer.from(data).toString('base64')}`;
const icon = uri('image/svg+xml', fs.readFileSync(path.join(root, 'store/icon.svg')));

// 分享圖右邊用外掛真的畫出來的字幕
const b = await open({
  width: 1280, height: 800, scale: 2,
  prefs: { size: 8, names: 'always', colors: { 阿芳: '#ff6b9a', 小宇: '#4db5ff', 美玲: '#ffcb3d', 大鬍: '#3fd08f' } },
});
await b.drop(fixture('hotpot.vtt'));
await b.row('昆布？').locator('.tt').click();
await b.settle(5000);
await b.page.mouse.move(5, 790);
await b.settle(300);
const scene = uri('image/png', await b.page.locator('#movie_player').screenshot());
await b.close();

const browser = await chromium.launch();
const page = await browser.newPage();

// 128 是商店用的，照規定四周留 16px；小的放滿
for (const size of [16, 32, 48, 128]) {
  const art = size === 128 ? 96 : size;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0;display:grid;place-items:center;height:${size}px"><img src="${icon}" width="${art}" height="${art}">`);
  await page.screenshot({ path: path.join(root, `extension/icons/${size}.png`), omitBackground: true });
}

const css = fs.readFileSync(path.join(root, 'extension/page.css'), 'utf8')
  .replace(/chrome-extension:\/\/__MSG_@@extension_id__\/fonts\/([\w-]+\.woff2)/g, (_, f) => uri('font/woff2', fs.readFileSync(path.join(root, 'extension/fonts', f))));
await page.setViewportSize({ width: 1280, height: 640 });
await page.setContent(`<style>${css}
  body{margin:0;width:1280px;height:640px;overflow:hidden;position:relative;background:#262a72;color:#fff;font-family:'Shangzi Huninn'}
  .t{position:absolute;left:80px;top:0;height:640px;display:flex;flex-direction:column;justify-content:center}
  h1{display:flex;align-items:center;gap:24px;margin:0 0 32px;font-size:128px;line-height:128px;font-weight:400}
  h1 img{width:128px;height:128px;border-radius:28px;box-shadow:0 0 0 3px rgba(255,255,255,.16)}
  p{margin:0;font-size:34px;line-height:52px}
  .v{position:absolute;left:576px;top:88px;height:464px;clip-path:inset(0 0 2px 0 round 20px)}
</style><div class="t"><h1><img src="${icon}">上字</h1><p>在 YouTube 載入自己的字幕<br>每個人有自己的顏色和名字</p></div><img class="v" src="${scene}">`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: path.join(root, 'store/images/social-preview.png') });
await browser.close();
