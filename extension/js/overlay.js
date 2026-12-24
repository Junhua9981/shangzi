// 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
// SPDX-License-Identifier: Apache-2.0
// 播放器上的字幕
(() => {
  const SZ = (globalThis.SZ ||= {});
  const { h } = SZ;

  // 一行字幕。樣式頁的預覽也用這個。放進畫面後要再呼叫 SZ.outline 畫描邊。
  SZ.lineEl = ({ sp, t, c }, color, showName, preset) =>
    h(
      'div',
      { class: 'line' + (sp || c ? '' : ' anon'), style: { '--c': color } },
      showName && sp ? h('span', { class: 'tag' }, h('span', { class: 'f' }, preset === 'film' ? `${sp}：` : sp)) : null,
      h('span', { class: 'tx' }, h('span', { class: 'f' }, t)),
    );

  const NS = 'http://www.w3.org/2000/svg';
  // 量出每一行字實際排在哪裡，在後面墊同樣的字當描邊
  SZ.outline = (root, preset) => {
    root.querySelectorAll('svg.o').forEach((x) => x.remove());
    // 折成兩行以上時，框縮到最長那行的寬度，名字才會貼著字
    for (const box of root.querySelectorAll('.tx')) {
      box.style.width = '';
      const range = document.createRange();
      range.selectNodeContents(box.querySelector('.f'));
      const rects = [...range.getClientRects()].filter((r) => r.width);
      if (rects.length && Math.max(...rects.map((r) => r.top)) - rects[0].top > rects[0].height * 0.5) {
        const wide = Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left));
        box.style.width = `${Math.ceil(wide) + 1}px`;
      }
    }
    if (preset === 'strip') return;
    for (const box of root.querySelectorAll(preset === 'variety' ? '.tx' : '.tx,.tag')) {
      const f = box.querySelector('.f');
      const node = f.firstChild;
      if (!node?.data) continue;
      const probe = h('span', { style: { display: 'inline-block', width: '0', height: '0' } });
      f.prepend(probe);
      const o = box.getBoundingClientRect();
      const base = probe.getBoundingClientRect().bottom - o.top; // 第一行的基線
      probe.remove();
      const size = parseFloat(getComputedStyle(f).fontSize);
      const rows = [];
      const range = document.createRange();
      let at = 0;
      for (const ch of node.data) {
        range.setStart(node, at);
        range.setEnd(node, (at += ch.length));
        if (ch === '\n') continue;
        const r = range.getClientRects()[0];
        if (!r) continue;
        const last = rows.at(-1);
        if (last && Math.abs(r.top - last.top) < size * 0.5) last.t += ch;
        else rows.push({ top: r.top, x: r.left - o.left, t: ch });
      }
      const s = document.createElementNS(NS, 'svg');
      s.setAttribute('class', 'o');
      s.setAttribute('aria-hidden', 'true');
      for (const k of ['k1', 'k2'])
        for (const r of rows) {
          const e = document.createElementNS(NS, 'text');
          e.setAttribute('class', k);
          e.setAttribute('x', r.x);
          e.setAttribute('y', base + r.top - rows[0].top);
          e.textContent = r.t;
          s.append(e);
        }
      box.prepend(s);
    }
  };

  // win 是字幕所在的視窗：平常是 YouTube 分頁，子母視窗打開時是那個小視窗
  class Overlay {
    constructor(app, win = window) {
      this.app = app;
      this.win = win;
      this.host = h('div', { class: 'shangzi-overlay' });
      const root = this.host.attachShadow({ mode: 'open' });
      this.stage = h('div', { class: 'stage' });
      this.drop = h('div', { class: 'drop' }, h('div', {}, h('b', {}, '放開就載入字幕'), h('small', {}, 'SRT、VTT、ASS、SMI、LRC⋯常見格式都可以')));
      root.append(this.stage, this.drop);
      this.root = root;
      this.key = '';
      this.stage.addEventListener('pointerdown', (e) => this.grab(e));
      for (const t of ['click', 'dblclick']) this.stage.addEventListener(t, (e) => e.stopPropagation());
      this.watch = new MutationObserver(() => this.lift());
      // 視窗大小變了、字體剛載好：重畫描邊
      const again = () => {
        SZ.outline(this.stage, app.prefs.preset);
        this.lift();
      };
      new win.ResizeObserver(again).observe(this.host);
      win.document.fonts.addEventListener('loadingdone', again);
    }

    mount(player) {
      if (this.host.parentElement === player) return;
      player.append(this.host);
      this.root.adoptedStyleSheets = [SZ.sheet(SZ.OVERLAY_CSS, this.win)]; // 樣式表不能跨視窗共用
      this.player = player;
      this.watch.disconnect();
      this.watch.observe(player, { attributes: true, attributeFilter: ['class'] });
      this.lift();
    }

    barHeight() {
      const p = this.player;
      const hidden = p.classList.contains('ytp-autohide') && !p.classList.contains('paused-mode');
      const bar = p.querySelector('.ytp-chrome-bottom');
      return !hidden && bar ? bar.offsetHeight + 14 : 0;
    }

    // 控制列出現時，字幕讓開
    lift() {
      const p = this.player;
      if (!p) return;
      const H = p.clientHeight;
      const gap = H * (1 - this.app.prefs.y / 100);
      const need = this.barHeight();
      this.stage.style.setProperty('--lift', `${Math.max(0, need - gap)}px`);
      this.stage.classList.toggle('lift', need > gap);
    }

    style() {
      const { prefs } = this.app;
      this.stage.className = `stage ${prefs.preset}${this.win === window ? '' : ' small'}`;
      this.stage.style.setProperty('--size', prefs.size);
      this.stage.style.setProperty('--y', prefs.y);
      this.stage.style.fontFamily = SZ.fontStack(prefs);
      this.key = '';
      this.lift();
    }

    // 現在該顯示哪幾句
    show(active) {
      const { app } = this;
      const list = app.on && app.doc && !app.isAd() ? active : [];
      const key = `${app.rev}|${list.join()}`;
      if (key === this.key) return;
      this.key = key;
      const out = [];
      for (const i of list) {
        const c = app.doc.cues[i];
        c.l.forEach((x, k) => out.push(SZ.lineEl(x, app.tint(x), this.named(i, k), app.prefs.preset)));
      }
      this.stage.replaceChildren(...out);
      SZ.outline(this.stage, app.prefs.preset);
    }

    // 直接給文字：子母視窗裡轉播 YouTube 原本的字幕時用
    text(lines) {
      const key = `t|${this.app.prefs.preset}|${lines.join('\n')}`;
      if (key === this.key) return;
      this.key = key;
      this.stage.replaceChildren(...lines.map((t) => SZ.lineEl({ sp: null, t }, SZ.NOBODY, false, this.app.prefs.preset)));
      SZ.outline(this.stage, this.app.prefs.preset);
    }

    // 「換人時」：跟前一段不同人，或隔了 4 秒以上，才寫名字
    named(i, k) {
      const mode = this.app.prefs.names;
      if (mode !== 'change') return mode === 'always';
      const { cues } = this.app.doc;
      const me = cues[i].l[k].sp;
      if (k > 0) return cues[i].l[k - 1].sp !== me;
      const prev = cues[i - 1];
      return !prev || cues[i].s - prev.e > 4 || prev.l.length > 1 || prev.l.at(-1).sp !== me;
    }

    // 上下拖動改位置；沒拖就當作點影片
    grab(e) {
      if (e.button) return;
      e.preventDefault();
      e.stopPropagation();
      const { win } = this;
      const H = this.player.clientHeight;
      const y0 = e.clientY;
      const start = this.app.prefs.y;
      let moved = false;
      const move = (ev) => {
        const d = ev.clientY - y0;
        if (!moved && Math.abs(d) < 5) return;
        moved = true;
        this.stage.classList.add('drag');
        this.app.prefs.y = Math.min(100, Math.max(12, Math.round((start + (d / H) * 100) * 10) / 10));
        this.stage.style.setProperty('--y', this.app.prefs.y);
        this.lift();
      };
      const up = () => {
        win.removeEventListener('pointermove', move, true);
        win.removeEventListener('pointerup', up, true);
        win.removeEventListener('pointercancel', up, true);
        this.stage.classList.remove('drag');
        if (moved) this.app.savePrefs();
        else if (this.app.video) this.app.video.paused ? this.app.video.play() : this.app.video.pause();
      };
      win.addEventListener('pointermove', move, true);
      win.addEventListener('pointerup', up, true);
      win.addEventListener('pointercancel', up, true);
    }
  }
  SZ.Overlay = Overlay;
})();
