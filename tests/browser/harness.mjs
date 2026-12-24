// 用真的 Chromium 載入外掛，連到一個假的影片頁（不會連到 YouTube）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(here, '../..');
export const fixture = (name) => path.join(root, 'tests/fixtures', name);

export async function open({ width = 1440, height = 900, dark = false, scale = 1, prefs } = {}) {
  const ext = path.join(root, 'extension');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'shangzi-'));
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    viewport: { width, height },
    deviceScaleFactor: scale,
    locale: 'zh-TW',
    acceptDownloads: true,
    env: { ...process.env, LC_ALL: 'C.UTF-8' }, // 沒設語系的機器上，中文檔名會變成 download
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--autoplay-policy=no-user-gesture-required'],
  });
  const html = fs.readFileSync(path.join(here, 'watch-page.html'), 'utf8').replace('DARK', dark ? 'dark' : '');
  await context.route('https://www.youtube.com/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/blank.webm') return route.fulfill({ path: fixture('blank.webm'), contentType: 'video/webm' });
    if (url.pathname === '/scene.svg') return route.fulfill({ path: fixture('scene.svg'), contentType: 'image/svg+xml' });
    if (url.pathname === '/watch') return route.fulfill({ body: html, contentType: 'text/html' });
    return route.fulfill({ body: '<title>x</title>', contentType: 'text/html' });
  });
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
  if (prefs) await worker.evaluate((p) => chrome.storage.local.set({ prefs: p }), prefs);

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('https://www.youtube.com/watch?v=AAAAAAAAAAA');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2 && document.querySelector('.shangzi-btn'));
  await page.waitForTimeout(500);
  await page.bringToFront(); // 剛安裝時會自己打開說明頁，搶走焦點

  const panel = page.locator('.shangzi-panel');
  const overlay = page.locator('.shangzi-overlay');
  const api = {
    context,
    worker,
    page,
    panel,
    overlay,
    errors,
    row: (text) => panel.locator('.row', { hasText: text }).first(),
    shown: () => overlay.locator('.tx .f').allInnerTexts(),
    toast: () => panel.locator('.toast span').innerText(),
    tab: (name) => panel.locator('nav button', { hasText: name }).click(),
    settle: (ms = 200) => page.waitForTimeout(ms),
    // 模擬從桌面拖檔案進來
    async drop(name, content) {
      const data = Buffer.from(content ?? fs.readFileSync(name)).toString('base64');
      await page.evaluate(
        ([d, n]) => {
          const bytes = Uint8Array.from(atob(d), (c) => c.charCodeAt(0));
          const dt = new DataTransfer();
          dt.items.add(new File([bytes], n));
          for (const t of ['dragenter', 'dragover', 'drop']) document.querySelector('#movie_player').dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, composed: true, dataTransfer: dt }));
        },
        [data, path.basename(name)],
      );
      await page.waitForTimeout(400);
    },
    seek: (t) =>
      page.evaluate(
        (at) =>
          new Promise((done) => {
            const v = document.querySelector('video');
            v.pause();
            v.addEventListener('seeked', () => setTimeout(done, 120), { once: true });
            v.currentTime = at;
          }),
        t,
      ),
    video: (key) => page.evaluate((k) => document.querySelector('video')[k], key),
    async close() {
      await context.close();
      fs.rmSync(profile, { recursive: true, force: true });
    },
  };
  return api;
}
