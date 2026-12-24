// 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
// SPDX-License-Identifier: Apache-2.0
// 接到 YouTube 頁面上：找影片、換頁、拖檔、存檔
(() => {
  const SZ = (globalThis.SZ ||= {});
  const { h, icon, store } = SZ;
  const $ = (s) => document.querySelector(s);

  const app = {
    prefs: { ...SZ.PREFS },
    doc: null, // { file, title, cues, offset, at }
    cast: { names: [], colors: {} },
    on: true,
    rev: 0,
    vid: null,
    video: null,
    active: [],
    lastBefore: -1,
    time: 0,
    past: [],
    open: false,

    color(name) {
      return (name && this.cast.colors[name]) || SZ.NOBODY;
    },
    // 有名字用講者的顏色；沒名字但檔案裡有上色，就用檔案的
    tint(x) {
      return x.sp ? this.color(x.sp) : x.c || SZ.NOBODY;
    },
    isAd: () => !!$('#movie_player')?.classList.contains('ad-showing'),

    // ---------- 時間 ----------
    index() {
      // 到第 i 句為止最晚的結束時間：往回找重疊的句子時知道何時停
      let m = 0;
      this.maxEnd = (this.doc?.cues || []).map((c) => (m = Math.max(m, c.e)));
    },
    // 先把這份字幕會用到的字體片段載好，播到時才不會閃一下
    warm() {
      if (!this.doc) return;
      const chars = [...new Set(this.doc.cues.flatMap((c) => c.l.map((x) => x.t + (x.sp || ''))).join(''))].join('');
      document.fonts.load('20px "Shangzi Huninn"', chars).catch(() => {});
      this.pip.fonts();
    },
    look(t) {
      const cues = this.doc.cues;
      let lo = 0;
      let hi = cues.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cues[mid].s <= t) lo = mid + 1;
        else hi = mid;
      }
      this.lastBefore = lo - 1;
      const out = [];
      for (let i = lo - 1; i >= 0 && this.maxEnd[i] > t; i--) if (cues[i].e > t) out.unshift(i);
      return out;
    },
    tick() {
      const { pip } = this;
      if (!this.video) return;
      if (!this.doc) return pip.win ? pip.tick() : undefined;
      if (!this.isAd()) {
        this.time = this.video.currentTime;
        this.active = this.look(this.time - this.doc.offset + 1e-4);
      }
      if (pip.win) pip.tick();
      else this.overlay.show(this.active);
      if (this.open) this.panel.tick(this.active, this.time);
    },
    seek(t) {
      if (!this.video) return;
      if (this.isAd()) return this.panel.toast('廣告播完才能跳到這一句');
      this.jump(t + this.doc.offset + 0.001);
      this.tick();
    },
    // 影片時間（不含字幕偏移）
    jump(t) {
      t = Math.min(Math.max(0, t), this.video.duration || Infinity);
      const e = new CustomEvent('shangzi:seek', { detail: t, cancelable: true });
      if (document.dispatchEvent(e)) this.video.currentTime = t; // 沒人接，自己來
    },
    playPause() {
      const v = this.video;
      if (v) v.paused ? v.play() : v.pause();
    },

    // ---------- 載入 ----------
    async loadFile(file) {
      const ext = file.name.split('.').pop().toLowerCase();
      if (['idx', 'sup'].includes(ext)) return this.say('這種字幕存的是圖片，不是文字，沒辦法載入。請換 SRT 或 ASS。');
      if (!SZ.EXT.includes(ext)) return this.say(`「${file.name}」不是看得懂的字幕檔。最常見的 SRT、VTT、ASS 都可以。`);
      if (file.size > 20e6) return this.say('這個檔案超過 20 MB，不像字幕檔。');
      const vid = this.vid;
      const cues = SZ.parse(SZ.decode(await file.arrayBuffer()));
      if (vid !== this.vid) return;
      if (!cues.length) return this.say(`「${file.name}」裡找不到有時間的字幕。請確認檔案內容，或換成 SRT 試試。`);
      const had = this.doc;
      const { colors, note } = cues;
      for (const [n, c] of Object.entries(colors)) this.prefs.colors[n] ||= c;
      this.remember();
      this.doc = { file: file.name, title: pageTitle(), cues: [...cues], offset: 0, at: Date.now() };
      this.on = true;
      this.panel.solo = null;
      this.panel.query = '';
      this.panel.tab = 'script';
      this.openPanel(true);
      this.changed();
      const n = this.cast.names.length;
      this.say(note || `載入 ${cues.length} 句${n ? `，${n} 位講者` : ''}`, had && { label: '換回原本的', run: () => this.undo() });
    },
    async unload() {
      this.remember();
      this.doc = null;
      this.changed();
      this.say('字幕移除了', { label: '復原', run: () => this.undo() });
    },
    say(text, action) {
      this.openPanel(true);
      this.panel.toast(text, action);
    },

    // ---------- 修改（都能復原） ----------
    remember() {
      this.past.push(this.doc && structuredClone(this.doc));
      if (this.past.length > 40) this.past.shift();
    },
    undo() {
      if (!this.past.length) return;
      this.doc = this.past.pop();
      const top = this.panel.list?.scrollTop;
      const { follow } = this.panel;
      this.changed();
      if (!follow && this.panel.list) {
        this.panel.setFollow(false);
        this.panel.list.scrollTop = top;
      }
      this.panel.toast('復原了');
    },
    changed({ rows } = {}) {
      this.rev++;
      const before = this.cast.names.join('\n');
      if (this.doc) {
        this.cast = SZ.castOf(this.doc.cues, { ...this.prefs.colors, ...this.cast.colors });
        const c = this.prefs.colors;
        const fresh = this.cast.names.filter((n) => c[n] !== this.cast.colors[n] && !(n in c));
        if (fresh.length) {
          for (const n of fresh) c[n] = this.cast.colors[n];
          this.savePrefs();
        }
      } else {
        this.cast = { names: [], colors: {} };
        this.active = [];
      }
      this.index();
      // 句子換了，先重算現在是哪幾句，不能沿用舊的編號
      this.active = this.doc ? this.look(this.time - this.doc.offset + 1e-4) : [];
      this.warm();
      this.save();
      if (this.open) {
        if (rows != null && this.doc && this.panel.tab === 'script') {
          if (before !== this.cast.names.join('\n')) this.panel.buildLanes();
          this.panel.drawLanes();
          this.panel.refresh(rows);
        } else this.panel.render();
      }
      this.repaint();
      this.flag();
      this.tick();
    },
    assign(i, k, sp) {
      if (this.doc.cues[i].l[k].sp === sp) return;
      this.remember();
      this.doc.cues[i].l[k].sp = sp;
      this.changed({ rows: i });
    },
    change(i, k, { t, sp, s, e }) {
      this.remember();
      const c = this.doc.cues[i];
      Object.assign(c.l[k], { t, sp });
      if (s == null) return this.changed({ rows: i });
      Object.assign(c, { s, e });
      this.doc.cues.sort((a, b) => a.s - b.s || a.e - b.e);
      this.keepScroll(() => this.changed());
    },
    remove(i, k) {
      this.remember();
      const c = this.doc.cues[i];
      c.l.splice(k, 1);
      if (!c.l.length) this.doc.cues.splice(i, 1);
      this.keepScroll(() => this.changed());
      this.say('刪掉一句', { label: '復原', run: () => this.undo() });
    },
    rename(from, to) {
      this.remember();
      for (const c of this.doc.cues) for (const x of c.l) if (x.sp === from) x.sp = to;
      if (!this.cast.colors[to] && !this.prefs.colors[to]) this.prefs.colors[to] = this.cast.colors[from];
      delete this.cast.colors[from];
      if (this.panel.solo === from) this.panel.solo = to;
      this.savePrefs();
      this.keepScroll(() => this.changed());
    },
    recolor(name, color) {
      // 顏色已經有人用了就跟他交換，兩個人才不會同色
      const other = this.cast.names.find((n) => n !== name && this.cast.colors[n] === color);
      if (other) this.prefs.colors[other] = this.cast.colors[other] = this.color(name);
      this.prefs.colors[name] = color;
      this.cast.colors[name] = color;
      this.savePrefs();
      this.keepScroll(() => {
        this.rev++;
        this.panel.render();
        this.repaint();
      });
    },
    keepScroll(fn) {
      const top = this.panel.list?.scrollTop;
      const { follow } = this.panel;
      fn();
      if (this.panel.list && top != null && !follow) {
        this.panel.setFollow(false);
        this.panel.list.scrollTop = top;
      }
    },
    setOffset(v) {
      this.doc.offset = v;
      this.rev++;
      this.save();
      this.tick();
    },
    setOn(on) {
      this.on = on;
      this.flag();
      if (this.open) {
        const old = this.panel.box.querySelector('header');
        old.replaceWith(this.panel.header());
      }
      this.repaint();
    },

    // 樣式或內容改了，重畫現在這句（分頁上的，或子母視窗裡的）
    repaint(restyle) {
      for (const o of [this.overlay, this.pip.overlay]) {
        if (!o?.player) continue;
        if (restyle) o.style();
        o.key = '';
      }
      if (this.pip.win) this.pip.tick();
      else this.overlay.show(this.active);
    },

    // ---------- 存 ----------
    save() {
      clearTimeout(this.saveT);
      const { vid, doc } = this;
      this.pending = async () => {
        this.pending = null;
        try {
          if (doc) await store.set(`doc:${vid}`, doc);
          else await store.del(`doc:${vid}`);
        } catch (e) {
          this.say(`字幕沒存起來：${e.message}。先到「檔案」匯出一份，以免不見。`);
        }
      };
      this.saveT = setTimeout(() => this.pending?.(), 350);
    },
    savePrefs() {
      clearTimeout(this.prefT);
      this.prefT = setTimeout(() => store.set('prefs', this.prefs).catch(() => {}), 250);
    },
    export(kind) {
      const { doc } = this;
      const o = { offset: doc.offset };
      const base = doc.file.replace(/\.[^.]+$/, '');
      const [ext, text] =
        kind === 'ytt' ? ['.ytt', SZ.toYtt(doc.cues, { ...o, colors: this.cast.colors })] : kind === 'vtt' ? ['.vtt', SZ.toVtt(doc.cues, o)] : kind === 'srt-names' ? ['_含名字.srt', SZ.toSrt(doc.cues, { ...o, names: true })] : ['.srt', SZ.toSrt(doc.cues, o)];
      const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
      h('a', { href: url, download: base + ext }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      this.panel.toast(`匯出「${base + ext}」`);
    },

    // ---------- 畫面 ----------
    openPanel(open) {
      if (open === this.open) return;
      this.open = open;
      if (open) {
        place();
        this.panel.render();
      } else this.panel.host.remove();
      this.flag();
    },
    flag() {
      document.documentElement.toggleAttribute('data-shangzi-on', !!(this.doc && this.on));
      this.btn?.setAttribute('aria-pressed', String(!!(this.doc && this.on)));
      this.pipBtn?.setAttribute('aria-pressed', String(!!this.pip.win));
      const p = this.panel.box.querySelector('.to-pip');
      p?.setAttribute('aria-pressed', String(!!this.pip.win));
    },
  };
  app.overlay = new SZ.Overlay(app);
  app.pip = new SZ.Pip(app);
  app.panel = new SZ.Panel(app);

  const pageTitle = () => $('ytd-watch-metadata h1')?.textContent.trim() || document.title.replace(/^\(\d+\)\s*/, '').replace(/ - YouTube$/, '');
  const watchId = () => (location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : null);

  // 播放器控制列上的按鈕
  app.btn = h('button', {
    class: 'ytp-button shangzi-btn',
    'aria-label': '上字：自己的字幕',
    title: '上字：自己的字幕',
    onclick: (e) => {
      e.stopPropagation();
      if (document.fullscreenElement && app.doc) return app.setOn(!app.on);
      if (document.fullscreenElement) document.exitFullscreen();
      app.openPanel(!app.open);
      if (app.open) app.panel.host.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    },
  });
  app.btn.append(icon.shang(24));
  if (SZ.Pip.supported) {
    app.pipBtn = h('button', {
      class: 'ytp-button shangzi-btn',
      'aria-label': '子母視窗：只有影片和字幕，浮在最上層',
      title: '子母視窗：只有影片和字幕，浮在最上層',
      onclick: (e) => {
        e.stopPropagation();
        app.pip.toggle();
      },
    });
    app.pipBtn.append(icon.pip());
  }

  function place() {
    const flexy = $('ytd-watch-flexy');
    const side = $('#secondary-inner');
    const wide = side && side.offsetWidth > 0 && (flexy?.hasAttribute('is-two-columns_') ?? true);
    const home = wide ? side : $('#below');
    if (home && app.panel.host.parentElement !== home) home.prepend(app.panel.host);
  }

  let tries;
  function attach() {
    clearInterval(tries);
    let n = 0;
    const go = () => {
      const player = $('#movie_player');
      const video = app.pip.win ? app.video : player?.querySelector('video'); // 在子母視窗裡時，影片不在播放器底下
      if (!player || !video) return ++n > 80 && clearInterval(tries);
      app.overlay.mount(player);
      app.overlay.style();
      if (app.video !== video) {
        app.video = video;
        for (const t of ['seeked', 'timeupdate', 'loadedmetadata', 'pause', 'play']) video.addEventListener(t, () => app.tick());
        video.addEventListener('loadedmetadata', () => app.open && app.panel.drawLanes());
      }
      if (!app.btn.isConnected) {
        const cc = player.querySelector('.ytp-subtitles-button');
        const ours = [app.pipBtn, app.btn].filter(Boolean);
        if (cc) cc.before(...ours);
        else player.querySelector('.ytp-right-controls')?.prepend(...ours);
      }
      if (app.open) place();
      if (app.btn.isConnected && (!app.open || app.panel.host.isConnected)) clearInterval(tries);
    };
    tries = setInterval(go, 250);
    go();
  }

  async function visit() {
    const vid = watchId();
    if (vid === app.vid) return;
    await app.pending?.();
    app.panel.cancelEdit?.();
    app.vid = vid;
    app.doc = null;
    app.past = [];
    app.active = [];
    app.on = true;
    app.panel.solo = null;
    app.panel.query = '';
    app.panel.tab = 'script';
    app.cast = { names: [], colors: {} };
    app.openPanel(false);
    app.flag();
    app.repaint();
    if (!vid) return;
    const doc = await store.get(`doc:${vid}`);
    if (app.vid !== vid) return;
    attach();
    if (!doc) return;
    app.doc = doc;
    app.rev++;
    app.cast = SZ.castOf(doc.cues, app.prefs.colors);
    app.index();
    app.warm();
    app.openPanel(true);
    app.flag();
    app.tick();
  }

  // 播放時每一格都對時間，換句才不會慢半拍
  // 子母視窗開著時用它的時鐘：分頁被蓋住，瀏覽器會讓分頁的時鐘停下來
  let turn = 0;
  app.pump = () => {
    const mine = ++turn;
    const win = app.pip.win || window;
    const beat = () => {
      if (mine !== turn) return;
      if (app.video && (app.pip.win || (app.doc && !app.video.paused))) app.tick();
      win.requestAnimationFrame(beat);
    };
    beat();
  };

  // ---------- 拖檔案進來 ----------
  let depth = 0;
  const isFile = (e) => app.vid && [...(e.dataTransfer?.types || [])].includes('Files');
  const glow = (on) => {
    app.overlay.drop.classList.toggle('on', on);
    app.panel.box.classList.toggle('over', on);
  };
  addEventListener('dragenter', (e) => isFile(e) && (++depth, glow(true)), true);
  addEventListener('dragleave', (e) => isFile(e) && (depth = Math.max(0, depth - 1)) === 0 && glow(false), true);
  addEventListener('dragover', (e) => isFile(e) && (e.preventDefault(), (e.dataTransfer.dropEffect = 'copy')), true);
  addEventListener(
    'drop',
    (e) => {
      if (!isFile(e)) return;
      e.preventDefault();
      e.stopPropagation();
      depth = 0;
      glow(false);
      if (e.dataTransfer.files[0]) app.loadFile(e.dataTransfer.files[0]);
    },
    true,
  );

  (async () => {
    app.prefs = await store.prefs();
    const theme = () => app.panel.host.setAttribute('data-theme', document.documentElement.hasAttribute('dark') ? 'dark' : 'light');
    theme();
    new MutationObserver(() => (theme(), app.panel.drawLanes())).observe(document.documentElement, { attributes: true, attributeFilter: ['dark'] });
    document.addEventListener('yt-navigate-finish', () => visit().then(() => app.vid && attach()));
    addEventListener('popstate', () => setTimeout(visit, 0));
    addEventListener('resize', () => (app.overlay.lift(), app.open && place()));
    addEventListener('pagehide', () => app.pending?.());
    document.addEventListener('fullscreenchange', () => setTimeout(() => app.overlay.lift(), 200));
    globalThis.chrome?.runtime?.onMessage?.addListener((m, _, reply) => {
      if (m?.type !== 'shangzi:toggle') return;
      if (app.vid) app.openPanel(!app.open);
      reply({ ok: !!app.vid });
    });
    visit();
    app.pump();
  })();
  SZ.app = app;
})();
