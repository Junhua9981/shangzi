// 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
// SPDX-License-Identifier: Apache-2.0
// 重拍商店截圖（1280×800）。畫面是自己畫的火鍋店，對話是虛構的。
import fs from 'node:fs';
import path from 'node:path';
import { fixture, open, root } from '../tests/browser/harness.mjs';

const colors = { 阿芳: '#ff6b9a', 小宇: '#4db5ff', 美玲: '#ffcb3d', 大鬍: '#3fd08f' };
const out = (name) => path.join(root, 'store/images', name);

async function shot(name, dark, line, prepare) {
  const b = await open({ width: 1280, height: 800, dark, prefs: { colors } });
  await b.drop(fixture('hotpot.vtt'));
  await b.row(line).locator('.tt').click();
  await b.settle(5000); // 等提示訊息消失
  await b.page.mouse.move(5, 790);
  await prepare?.(b);
  await b.settle(300);
  await b.page.screenshot({ path: out(name) });
  await b.close();
  console.log(name);
}

await shot('screenshot-1-speakers.png', false, '鴛鴦鍋是世界和平');
await shot('screenshot-2-overlap.png', true, '昆布？');
await shot('screenshot-3-styles.png', false, '這句可以印在桌上', async (b) => {
  await b.tab('樣式');
  await b.panel.locator('.presets button').nth(1).click();
  await b.panel.locator('.seg button', { hasText: '每句都顯示' }).click();
});
await shot('screenshot-4-edit.png', true, '三秒？你在涮空氣喔', (b) => b.row('三秒？你在涮空氣喔').dblclick());

// 第五張：子母視窗浮在別的程式上面。小視窗是實際截圖，後面的文件是示意
{
  const b = await open({ width: 1280, height: 800, scale: 2, prefs: { colors } });
  await b.drop(fixture('hotpot.vtt'));
  await b.row('三秒？你在涮空氣喔').locator('.tt').click();
  const [pip] = await Promise.all([b.context.waitForEvent('page'), b.panel.locator('.to-pip').click()]);
  await pip.locator('video').waitFor();
  await pip.setViewportSize({ width: 560, height: 315 });
  const scene = fs.readFileSync(fixture('scene.svg'), 'utf8');
  await pip.evaluate((svg) => {
    const img = document.createElement('img');
    img.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
    img.style.cssText = 'position:absolute;inset:0;width:100%';
    document.querySelector('video').after(img);
  }, scene);
  await pip.waitForTimeout(800);
  const shotOf = await pip.screenshot();
  const desk = await b.context.newPage();
  await desk.setViewportSize({ width: 1280, height: 800 });
  const line = (w) => `<p style="width:${w}%"></p>`;
  await desk.setContent(`<style>
    body{margin:0;background:#dfe5ee;font-family:Roboto,"Noto Sans TC",sans-serif;height:800px;position:relative;overflow:hidden}
    .doc{position:absolute;left:70px;top:48px;width:820px;height:800px;background:#fff;border-radius:12px 12px 0 0;box-shadow:0 8px 40px rgba(30,45,80,.18);padding:56px 72px;box-sizing:border-box}
    h1{font-size:30px;margin:0 0 28px;color:#222}h2{font-size:19px;margin:34px 0 16px;color:#333}p{height:12px;border-radius:6px;background:#e6e9ef;margin:0 0 14px}
    .pip{position:absolute;right:44px;bottom:44px;width:560px;border-radius:10px;overflow:hidden;box-shadow:0 18px 60px rgba(10,20,45,.45);background:#202124}
    .bar{height:32px;color:#e8eaed;font-size:13px;line-height:32px;padding:0 14px;display:flex;justify-content:space-between}img{display:block;width:560px}
  </style><div class="doc"><h1>專題報告草稿</h1>${[96, 88, 93, 61].map(line).join('')}<h2>研究方法</h2>${[90, 97, 84, 92, 40].map(line).join('')}<h2>預期結果</h2>${[95, 89, 52].map(line).join('')}</div>
  <div class="pip"><div class="bar"><span>youtube.com</span><span>×</span></div><img src="data:image/png;base64,${shotOf.toString('base64')}"></div>`);
  await desk.waitForTimeout(300);
  await desk.screenshot({ path: out('screenshot-5-floating.png'), scale: 'css' });
  await b.close();
  console.log('screenshot-5-floating.png');
}
