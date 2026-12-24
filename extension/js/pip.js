// 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
// SPDX-License-Identifier: Apache-2.0
// 子母視窗：把影片搬到一個永遠在最上層的小視窗，裡面只有影片和字幕。
// 用的是 Chrome 的 Document Picture-in-Picture，一般的子母畫面放不了自己的字幕。
(() => {
  const SZ = (globalThis.SZ ||= {});
  const { h, svg, icon, clock } = SZ;
  const api = globalThis.documentPictureInPicture;
  const $ = (s) => document.querySelector(s);
  const solid = (d) => svg({ d, fill: 'currentColor' }, 24);
  const PLAY = 'M8 5v14l11-7z';
  const PAUSE = 'M7 5h3.500v14H7zM13.500 5H17v14h-3.500z';
  const SOUND = 'M4 9v6h4l5 5V4L8 9H4zm12.500 3A4.500 4.500 0 0014 8v8a4.500 4.500 0 002.500-4zM14 3.300v2a7 7 0 010 13.400v2a9 9 0 000-17.400z';
  const MUTED = 'M4 9v6h4l5 5V4L8 9H4zm17.500 0L20 7.500l-2.500 2.500L15 7.500 13.500 9l2.500 2.500-2.500 2.500 1.500 1.500 2.500-2.500 2.500 2.500 1.500-1.500-2.500-2.500z';

  class Pip {
    constructor(app) {
      this.app = app;
      this.win = null;
    }
    static get supported() {
      return !!api;
    }

    toggle() {
      return this.win ? this.win.close() : this.open();
    }

    async open() {
      const { app } = this;
      const { video } = app;
      if (!video || this.opening) return;
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      const ratio = video.videoWidth / video.videoHeight || 16 / 9;
      const width = ratio >= 1 ? 480 : 300;
      let win;
      this.opening = true;
      try {
        win = await api.requestWindow({ width, height: Math.round(width / ratio) });
      } catch (e) {
        return app.say(`Chrome 沒有打開子母視窗：${e.message}`);
      } finally {
        this.opening = false;
      }
      this.win = win;
      this.build(win, video);
      app.overlay.text([]);
      this.away();
      app.flag();
      app.pump(); // 之後改用小視窗的時鐘，切到別的分頁字幕才會繼續動
      win.addEventListener('pagehide', () => this.closed(), { once: true });
    }

    build(win, video) {
      const { app } = this;
      const doc = win.document;
      doc.documentElement.lang = 'zh-Hant-TW';
      doc.adoptedStyleSheets = [SZ.sheet(SZ.PIP_CSS, win)];

      this.view = h('div', { id: 'view' });
      const button = (label, onclick, ...kids) => h('button', { title: label, 'aria-label': label, onclick }, ...kids);
      this.playBtn = button('播放或暫停（空白鍵）', () => app.playPause());
      this.muteBtn = button('靜音（M）', () => (video.muted = !video.muted));
      this.time = h('div', { id: 'time' });
      this.fill = h('i', {});
      this.seekBar = h('div', { id: 'seek', onpointerdown: (e) => this.scrub(e) }, this.fill);
      this.ccBtn = button('字幕（C）', () => app.setOn(!app.on), icon.shang(22));
      this.bar = h('div', { id: 'bar' }, this.seekBar, h('div', { id: 'row' }, this.playBtn, this.muteBtn, this.time, this.ccBtn, button('放回分頁', () => win.close(), svg(['M4 5h16v14H4z', 'M9.500 14.500L15 9M10.500 9H15v4.500'], 22))));
      doc.body.append(this.view, this.bar, h('div', { id: 'ad' }, '廣告播放中，要略過請回到分頁'));

      // 影片整個搬過來，不是複製，所以聲音、畫質、播放進度都一樣
      const playing = !video.paused;
      this.home = { parent: video.parentNode, next: video.nextSibling };
      this.view.append(video);
      if (playing) video.play().catch(() => {});

      this.overlay = new SZ.Overlay(app, win);
      this.overlay.barHeight = () => (this.shown ? this.bar.offsetHeight - 14 : 0);
      this.overlay.mount(this.view);
      this.overlay.style();

      const root = doc.documentElement;
      let timer;
      const show = (on) => {
        win.clearTimeout(timer);
        if (on) timer = win.setTimeout(() => show(false), 2500);
        if (on === !!this.shown) return;
        this.shown = on;
        root.classList.toggle('show', on);
        this.overlay.lift();
      };
      doc.addEventListener('pointermove', () => show(true));
      doc.addEventListener('focusin', () => show(true));
      root.addEventListener('pointerleave', () => show(false));
      video.addEventListener('click', this.onVideoClick = () => this.win && app.playPause());
      doc.addEventListener('keydown', (e) => this.key(e));
      this.fonts();
      this.tick();
    }

    // 小視窗是另一份文件，分頁載好的字體它看不到。把字幕會用到的那幾片字體檔讀出來交給它。
    async fonts() {
      const { win, app } = this;
      if (!win || !globalThis.chrome?.runtime?.id) return;
      const chars = [...new Set((app.doc?.cues || []).flatMap((c) => c.l.map((x) => x.t + (x.sp || ''))).join(''))].map((c) => c.codePointAt(0));
      this.css ||= fetch(chrome.runtime.getURL('page.css')).then((r) => r.text());
      const faces = (await this.css).match(/@font-face\s*\{[^}]*\}/g) || [];
      this.given ||= new Set();
      for (const face of faces) {
        const file = /fonts\/[\w-]+\.woff2/.exec(face)?.[0];
        const range = /unicode-range:\s*([^;]+);/.exec(face)?.[1];
        if (!file || !range || this.given.has(file)) continue;
        const spans = range.split(',').map((x) => x.trim().slice(2).split('-').map((n) => parseInt(n, 16)));
        if (!chars.some((c) => spans.some(([lo, hi = lo]) => c >= lo && c <= hi))) continue;
        this.given.add(file);
        fetch(chrome.runtime.getURL(file))
          .then((r) => r.arrayBuffer())
          .then((data) => {
            if (this.win !== win) return;
            const f = new win.FontFace('Shangzi Huninn', data, { unicodeRange: range });
            win.document.fonts.add(f);
            return f.load().then(() => this.overlay && SZ.outline(this.overlay.stage, app.prefs.preset));
          })
          .catch(() => this.given.delete(file));
      }
    }

    key(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const { app } = this;
      const jump = { ArrowLeft: -5, ArrowRight: 5, j: -10, l: 10 }[e.key];
      const { video } = app;
      if (e.key === ' ' || e.key === 'k') {
        if (e.key === ' ' && e.target.closest?.('button')) return; // 空白鍵按在按鈕上，就是按那個按鈕
        app.playPause();
      } else if (jump && !app.isAd()) app.jump(video.currentTime + jump);
      else if (e.key === 'm') video.muted = !video.muted;
      else if (e.key === 'c') app.setOn(!app.on);
      else return;
      e.preventDefault();
    }

    scrub(e) {
      const { win, seekBar } = this;
      const { video } = this.app;
      if (this.app.isAd() || !Number.isFinite(video.duration)) return;
      e.preventDefault();
      const to = (ev) => {
        const r = seekBar.getBoundingClientRect();
        this.app.jump(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * video.duration);
      };
      const stop = () => {
        win.removeEventListener('pointermove', to);
        win.removeEventListener('pointerup', stop);
      };
      win.addEventListener('pointermove', to);
      win.addEventListener('pointerup', stop);
      to(e);
    }

    // 每一格畫面呼叫一次
    tick() {
      const { app, win } = this;
      const { video } = app;
      if (!win || !video) return;
      const ad = app.isAd();
      if (app.doc && app.on) this.overlay.show(app.active);
      else this.overlay.text(ad ? [] : this.native());
      const now = [video.paused, video.muted, ad, app.on, !!app.doc, Math.floor(video.currentTime), video.duration].join();
      if (now === this.last && !this.shown) return;
      this.last = now;
      const face = `${video.paused}${video.muted}`;
      if (face !== this.face) {
        this.face = face;
        this.playBtn.replaceChildren(solid(video.paused ? PLAY : PAUSE));
        this.muteBtn.replaceChildren(solid(video.muted ? MUTED : SOUND));
      }
      win.document.documentElement.classList.toggle('ad', ad);
      this.ccBtn.hidden = !app.doc;
      this.ccBtn.setAttribute('aria-pressed', String(app.on));
      const d = Number.isFinite(video.duration) ? video.duration : 0;
      this.time.textContent = d ? `${clock(video.currentTime)} / ${clock(d)}` : clock(video.currentTime);
      this.fill.style.width = d ? `${(video.currentTime / d) * 100}%` : '0';
    }

    // 沒載入自己的字幕（或關掉了）時，轉播 YouTube 原本的 CC
    native() {
      const box = $('#movie_player .ytp-caption-window-container');
      if (!box) return [];
      const rows = box.querySelectorAll('.caption-visual-line');
      return [...(rows.length ? rows : box.querySelectorAll('.ytp-caption-segment'))].map((x) => x.textContent.trim()).filter(Boolean);
    }

    away() {
      const player = $('#movie_player');
      if (!player) return;
      this.sign = h('div', { class: 'shangzi-away' });
      const root = this.sign.attachShadow({ mode: 'open' });
      root.adoptedStyleSheets = [SZ.sheet(SZ.AWAY_CSS)];
      root.append(h('div', { class: 'sign' }, h('div', {}, '影片在子母視窗播放'), h('button', { onclick: (e) => (e.stopPropagation(), this.win?.close()) }, '放回這裡')));
      player.append(this.sign);
    }

    closed() {
      const { app, home } = this;
      const { video } = app;
      const playing = video && !video.paused;
      this.win = null;
      this.sign?.remove();
      if (video) {
        video.removeEventListener('click', this.onVideoClick);
        const parent = home.parent?.isConnected ? home.parent : $('#movie_player .html5-video-container');
        parent?.insertBefore(video, home.next?.parentNode === parent ? home.next : null);
        if (playing) video.play().catch(() => {});
      }
      this.overlay = null;
      this.given = null;
      this.last = this.face = null;
      this.shown = false;
      app.flag();
      app.overlay.style();
      app.tick();
      app.pump();
    }
  }
  SZ.Pip = Pip;
})();
