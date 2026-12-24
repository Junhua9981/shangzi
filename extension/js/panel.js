// 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
// SPDX-License-Identifier: Apache-2.0
// 影片旁邊的面板：聲軌、逐字稿、樣式、檔案
(() => {
  const SZ = (globalThis.SZ ||= {});
  const { h, icon, COLORS, NOBODY, clock } = SZ;
  const person = () => SZ.svg(['M12 12a4 4 0 100-8 4 4 0 000 8z', 'M4.500 20c1-3.700 4-5.500 7.500-5.500s6.500 1.800 7.500 5.500'], 16);

  class Panel {
    constructor(app) {
      this.app = app;
      this.host = h('div', { class: 'shangzi-panel' });
      this.root = this.host.attachShadow({ mode: 'open' });
      this.root.adoptedStyleSheets = [SZ.sheet(SZ.PANEL_CSS)];
      this.box = h('section', { class: 'panel', 'aria-label': '上字' });
      this.root.append(this.box);
      this.tab = 'script';
      this.solo = null;
      this.query = '';
      this.follow = true;
      this.now = new Set();
      // 在面板裡打字時，別觸發 YouTube 的快捷鍵
      for (const t of ['keydown', 'keyup', 'keypress'])
        this.host.addEventListener(t, (e) => {
          if (t === 'keydown') this.keys(e);
          e.stopPropagation();
        });
      this.root.addEventListener('pointerdown', (e) => {
        if (this.pop && !e.composedPath().includes(this.pop)) this.closePop();
      });
      this.sizer = new ResizeObserver(() => this.drawLanes());
      document.fonts.addEventListener('loadingdone', () => this.trace());
      this.picker = h('input', {
        type: 'file',
        accept: SZ.EXT.map((x) => '.' + x).join(),
        hidden: true,
        onchange: () => {
          const f = this.picker.files[0];
          this.picker.value = '';
          if (f) app.loadFile(f);
        },
      });
      this.root.append(this.picker);
    }

    // ---------- 骨架 ----------
    render() {
      const { app } = this;
      this.closePop();
      this.box.replaceChildren(this.header());
      if (!app.doc) return void this.box.append(this.empty());
      if (this.solo && !app.cast.names.includes(this.solo)) this.solo = null;
      this.box.append(this.tabs());
      if (this.tab === 'script') this.box.append(...this.script());
      if (this.tab === 'style') {
        this.box.append(this.stylePage());
        this.trace();
      }
      if (this.tab === 'file') this.box.append(this.filePage());
      if (this.tab === 'script') {
        this.drawLanes();
        this.filter();
        this.now.clear();
        this.last = '';
        this.follow = true;
        this.tick(app.active, app.time);
      }
    }

    trace() {
      for (const b of this.box.querySelectorAll('.presets button')) SZ.outline(b, b.className);
    }

    header() {
      const { app } = this;
      return h(
        'header',
        {},
        h('div', { class: 'head-t' }, h('div', { class: 'brand' }, '上字'), app.doc && h('div', { class: 'file', title: app.doc.file }, app.doc.file)),
        SZ.Pip.supported &&
          h('button', { class: 'x to-pip', title: '子母視窗：只有影片和字幕，浮在最上層', 'aria-label': '子母視窗', 'aria-pressed': String(!!app.pip.win), onclick: () => app.pip.toggle() }, icon.pip()),
        app.doc &&
          h('button', {
            class: 'sw',
            role: 'switch',
            title: app.on ? '關掉影片上的字幕' : '打開影片上的字幕',
            'aria-label': '影片上的字幕',
            'aria-checked': String(app.on),
            onclick: () => app.setOn(!app.on),
          }),
        h('button', { class: 'x', title: '收起面板', 'aria-label': '收起面板', onclick: () => app.openPanel(false) }, icon.close()),
      );
    }

    empty() {
      return h(
        'div',
        { class: 'empty' },
        h('div', { class: 'zone' }, h('p', { class: 'big' }, '把字幕檔拖到影片上'), h('button', { class: 'btn', onclick: () => this.picker.click() }, '選擇檔案')),
        h('p', { class: 'hint' }, 'SRT、VTT、ASS、SBV、SMI、LRC、TTML、YTT 都可以。檔案只存在這個瀏覽器裡，不會上傳。'),
      );
    }

    tabs() {
      const T = { script: '逐字稿', style: '樣式', file: '檔案' };
      return h(
        'nav',
        { role: 'tablist' },
        Object.entries(T).map(([k, v]) =>
          h('button', { role: 'tab', 'aria-selected': String(this.tab === k), onclick: () => ((this.tab = k), this.render()) }, v),
        ),
      );
    }

    // ---------- 逐字稿 ----------
    script() {
      this.lanes = h('div', { class: 'lanes' });
      this.buildLanes();
      this.search = h('input', {
        type: 'search',
        placeholder: '搜尋字幕',
        'aria-label': '搜尋字幕',
        value: this.query,
        oninput: () => ((this.query = this.search.value.trim()), this.filter()),
      });
      this.count = h('output', {});
      this.list = h('div', { class: 'list', tabIndex: -1 });
      for (const t of ['wheel', 'touchmove']) this.list.addEventListener(t, () => this.setFollow(false), { passive: true });
      this.list.addEventListener('pointerdown', (e) => e.target === this.list && this.setFollow(false));
      this.list.addEventListener('click', (e) => this.clicked(e));
      this.list.addEventListener('dblclick', (e) => {
        const r = e.target.closest('.row');
        if (r) this.edit(r._i, r._k);
      });
      this.rows = this.app.doc.cues.map((_, i) => this.makeRows(i));
      this.list.append(...this.rows.flat());
      this.backBtn = h('button', { class: 'btn back', hidden: true, onclick: () => this.setFollow(true) }, '回到現在這句');
      return [this.lanes, h('div', { class: 'tools' }, h('label', { class: 'find' }, icon.find(), this.search), this.count), h('div', { style: { position: 'relative' } }, this.list, this.backBtn)];
    }

    makeRows(i) {
      const { cues } = this.app.doc;
      const c = cues[i];
      return c.l.map((x, k) => {
        const prev = k ? { sp: c.l[k - 1].sp, e: c.s } : i ? { sp: cues[i - 1].l.at(-1).sp, e: cues[i - 1].e } : null;
        const turn = !prev || prev.sp !== x.sp || c.s - prev.e > 4;
        const row = h(
          'div',
          { class: `row${x.sp || x.c ? '' : ' anon'}${turn ? ' turn' : ''}`, tabIndex: -1, style: { '--c': this.app.tint(x) } },
          h('span', { class: 't' }, k ? '' : clock(c.s + this.app.doc.offset)),
          h('div', { class: 'b' }, turn && x.sp ? h('button', { class: 'who', title: '換成別人說的' }, h('span', {}, x.sp)) : null, h('span', { class: 'tt' }, x.t)),
          h('span', { class: 'ops' }, h('button', { class: 'ed as', title: '這句是誰說的（按 1–9 也可以）', 'aria-label': '指定講者' }, person()), h('button', { class: 'ed', title: '改字（Enter）', 'aria-label': '編輯這句' }, icon.pencil())),
        );
        row._i = i;
        row._k = k;
        return row;
      });
    }

    refresh(i) {
      for (const n of [i, i + 1]) {
        if (!this.app.doc.cues[n] || !this.rows?.[n]) continue;
        const fresh = this.makeRows(n);
        const old = this.rows[n];
        old[0].before(...fresh);
        old.forEach((r) => r.remove());
        this.rows[n] = fresh;
      }
      this.now.clear();
      this.filter();
      this.last = '';
      this.tick(this.app.active, this.app.time);
    }

    clicked(e) {
      const row = e.target.closest('.row');
      if (!row) return;
      const btn = e.target.closest('button');
      if (btn?.classList.contains('who') || btn?.classList.contains('as')) return this.pickSpeaker(row, btn);
      if (btn) return this.edit(row._i, row._k);
      if (getSelection()?.toString() || e.detail > 1) return;
      row.focus({ preventScroll: true });
      this.app.seek(this.app.doc.cues[row._i].s);
    }

    filter() {
      if (!this.rows) return;
      const q = this.query.toLowerCase();
      let n = 0;
      this.app.doc.cues.forEach((c, i) =>
        c.l.forEach((x, k) => {
          const row = this.rows[i]?.[k];
          if (!row) return;
          const who = this.solo === null || (x.sp || '') === this.solo;
          const at = q ? x.t.toLowerCase().indexOf(q) : -1;
          row.hidden = !(who && (!q || at >= 0));
          row.style.display = row.hidden ? 'none' : '';
          n += !row.hidden;
          const tt = row.querySelector('.tt');
          if (at >= 0) tt.replaceChildren(x.t.slice(0, at), h('mark', {}, x.t.slice(at, at + q.length)), x.t.slice(at + q.length));
          else if (tt.firstElementChild) tt.replaceChildren(x.t);
        }),
      );
      this.count.textContent = `${n} 句`;
      this.noneEl?.remove();
      if (!n) this.list.append((this.noneEl = h('div', { class: 'none' }, '沒有符合的句子')));
      this.last = '';
    }

    setFollow(on) {
      if (on === this.follow) return;
      this.follow = on;
      if (this.backBtn) this.backBtn.hidden = on;
      if (on) {
        this.last = '';
        this.tick(this.app.active, this.app.time);
      }
    }

    // 每一格畫面呼叫一次
    tick(active, time) {
      if (this.tab !== 'script' || !this.app.doc || !this.headEl) return;
      const dur = this.span();
      this.headEl.style.left = `${Math.min(100, Math.max(0, (time / dur) * 100))}%`;
      // 沒人說話時，停在最近講完的那句
      const at = active.length ? active : this.app.lastBefore >= 0 ? [this.app.lastBefore] : [];
      const key = active.join() + '|' + at.join();
      if (key === this.last) return;
      this.last = key;
      for (const r of this.now) r.classList.remove('now');
      this.now.clear();
      for (const i of active) for (const r of this.rows[i] || []) this.now.add(r), r.classList.add('now');
      const target = this.rows[at[0]]?.find((r) => !r.hidden);
      if (this.follow && target && !this.editing) {
        const top = target.offsetTop - this.list.clientHeight * 0.36;
        const far = Math.abs(this.list.scrollTop - top) > this.list.clientHeight * 1.5;
        this.list.scrollTo({ top, behavior: far || matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth' });
      }
    }

    // ---------- 聲軌 ----------
    span() {
      const { video, doc } = this.app;
      const end = (doc.cues.at(-1)?.e || 1) + doc.offset;
      const d = video?.duration;
      return this.app.isAd() || !Number.isFinite(d) || d < end * 0.5 ? end : Math.max(d, 1);
    }

    buildLanes() {
      const { app } = this;
      const { names } = app.cast;
      const anon = app.doc.cues.some((c) => c.l.some((x) => !x.sp));
      this.laneKeys = names.length ? [...names, ...(anon ? [''] : [])] : [''];
      const lane = (k) =>
        h(
          'div',
          { class: 'lane' + (this.solo === k ? ' on' : ''), style: { '--c': app.color(k || null) } },
          names.length
            ? h('button', { title: k ? `${k}：改名、換顏色、只看他說的` : '還沒標名字的句子', onclick: (e) => this.speakerMenu(k, e.currentTarget) }, h('i', {}), h('span', {}, k || '沒標名'))
            : h('button', { disabled: true }, h('span', {}, '字幕')),
        );
      this.canvas = h('canvas', {});
      this.headEl = h('div', { class: 'head' });
      this.tip = h('div', { class: 'tip' });
      const track = h(
        'div',
        {
          class: 'track',
          onpointermove: (e) => {
            const r = track.getBoundingClientRect();
            const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
            this.tip.style.left = `${f * 100}%`;
            this.tip.textContent = clock(f * this.span());
          },
          onclick: (e) => {
            const r = track.getBoundingClientRect();
            this.setFollow(true);
            app.seek(((e.clientX - r.left) / r.width) * this.span() - app.doc.offset);
          },
        },
        this.canvas,
        this.headEl,
        this.tip,
      );
      this.box.style.setProperty('--lanes-h', `${this.laneKeys.length * 18}px`);
      this.lanes.classList.toggle('solo', this.solo !== null);
      this.lanes.replaceChildren(...this.laneKeys.map(lane), track);
      this.sizer.disconnect();
      this.sizer.observe(track);
    }

    drawLanes() {
      const { app, canvas } = this;
      if (this.tab !== 'script' || !app.doc || !canvas?.isConnected) return;
      const { width: w, height: H } = canvas.getBoundingClientRect();
      if (!w) return;
      const r = devicePixelRatio || 1;
      canvas.width = Math.round(w * r);
      canvas.height = Math.round(H * r);
      const g = canvas.getContext('2d');
      g.scale(r, r);
      const css = getComputedStyle(this.host);
      const dur = this.span();
      const step = 18;
      g.fillStyle = css.getPropertyValue('--fill-h');
      this.laneKeys.forEach((_, i) => g.fillRect(0, i * step + 3, w, step - 6));
      const idx = new Map(this.laneKeys.map((k, i) => [k, i]));
      for (const c of app.doc.cues)
        for (const x of c.l) {
          const i = idx.get(x.sp || '');
          g.globalAlpha = this.solo !== null && this.solo !== (x.sp || '') ? 0.25 : x.sp ? 1 : 0.55;
          g.fillStyle = x.sp || !app.cast.names.length ? app.color(x.sp || null) : css.getPropertyValue('--mute');
          if (!app.cast.names.length) g.fillStyle = css.getPropertyValue('--blue');
          const a = ((c.s + app.doc.offset) / dur) * w;
          g.fillRect(a, i * step + 3, Math.max(1.2, ((c.e - c.s) / dur) * w), step - 6);
        }
      g.globalAlpha = 1;
    }

    // ---------- 講者 ----------
    openPop(el, near) {
      this.closePop();
      this.pop = el;
      this.box.append(el);
      const b = this.box.getBoundingClientRect();
      const n = near.getBoundingClientRect();
      const top = n.bottom - b.top + 4;
      const room = b.height - top - 8;
      el.style.left = `${Math.max(8, Math.min(b.width - el.offsetWidth - 8, n.left - b.left))}px`;
      el.style.top = `${el.offsetHeight > room ? Math.max(8, Math.min(top, b.height - el.offsetHeight - 8)) : top}px`;
      this.popFrom = near;
    }
    closePop() {
      const el = this.pop;
      this.pop = null; // 先清掉：移除輸入框會觸發 change，可能又繞回這裡
      el?.remove();
    }

    speakerMenu(name, near) {
      const { app } = this;
      const solo = h('button', { onclick: () => this.setSolo(this.solo === name ? null : name) }, this.solo === name ? '看全部的句子' : name ? `只看${name}說的` : '只看沒標名的句子');
      if (!name) return this.openPop(h('div', { class: 'pop pickp' }, h('div', { class: 'menu' }, solo)), near);
      const input = h('input', { type: 'text', value: name, 'aria-label': '講者名字', maxLength: 24 });
      let settled = false;
      const save = () => {
        const to = input.value.trim();
        if (settled || !to || to === name) return;
        settled = true;
        app.rename(name, to);
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) save(), this.closePop();
        if (e.key === 'Escape') settled = true;
      });
      input.addEventListener('change', save);
      const chip = (c) => h('button', { style: { '--c': c }, 'aria-label': `顏色 ${c}`, 'aria-pressed': String(app.color(name) === c), onclick: () => (app.recolor(name, c), this.closePop()) });
      const free = h('label', { title: '自己選顏色' }, h('input', { type: 'color', value: app.color(name), 'aria-label': '自己選顏色', onchange: (e) => app.recolor(name, e.target.value) }));
      this.openPop(
        h('div', { class: 'pop' }, h('div', { class: 'in' }, input, h('p', { class: 'hint' }, '改成另一位講者的名字，兩個人就會合併。'), h('div', { class: 'chips' }, COLORS.map(chip), free)), h('div', { class: 'menu' }, solo)),
        near,
      );
      input.select();
    }

    setSolo(k) {
      this.solo = k;
      this.closePop();
      this.buildLanes();
      this.drawLanes();
      this.filter();
      this.tick(this.app.active, this.app.time);
    }

    pickSpeaker(row, near) {
      const { app } = this;
      const { _i: i, _k: k } = row;
      const set = (n) => {
        this.closePop();
        app.assign(i, k, n);
        this.rows[i]?.[k]?.focus({ preventScroll: true });
      };
      const input = h('input', { type: 'text', placeholder: '新的名字', 'aria-label': '新的名字', maxLength: 24 });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing && input.value.trim()) set(input.value.trim());
      });
      this.openPop(
        h(
          'div',
          { class: 'pop pickp' },
          h(
            'div',
            { class: 'menu pick' },
            app.cast.names.map((n, j) => h('button', { style: { '--c': app.color(n) }, onclick: () => set(n) }, h('i', {}), n, j < 9 ? h('kbd', {}, String(j + 1)) : null)),
            h('button', { style: { '--c': NOBODY }, onclick: () => set(null) }, h('i', {}), '不標名字', h('kbd', {}, '0')),
          ),
          h('div', { class: 'in' }, input),
        ),
        near,
      );
      this.pop.querySelector('button').focus({ preventScroll: true });
    }

    // ---------- 編輯 ----------
    edit(i, k) {
      const { app } = this;
      this.cancelEdit?.();
      const c = app.doc.cues[i];
      const x = c.l[k];
      const row = this.rows[i][k];
      const area = h('textarea', { value: x.t, 'aria-label': '字幕文字', rows: 2 });
      const NEW = '\u0000new';
      const who = h(
        'select',
        { 'aria-label': '講者' },
        h('option', { value: '' }, '不標名字'),
        app.cast.names.map((n) => h('option', { value: n }, n)),
        h('option', { value: NEW }, '新的名字⋯'),
      );
      who.value = x.sp || '';
      const fresh = h('input', { type: 'text', placeholder: '新的名字', hidden: true, maxLength: 24, 'aria-label': '新的名字' });
      who.addEventListener('change', () => {
        fresh.hidden = who.value !== NEW;
        if (!fresh.hidden) fresh.focus();
      });
      const show = (t) => SZ.stamp(t + app.doc.offset, '.').replace(/^00:/, '');
      const tm = (t, label) => {
        const el = h('input', { type: 'text', class: 'tm', value: show(t), 'aria-label': label });
        el.addEventListener('keydown', (e) => {
          const d = { ArrowUp: 0.1, ArrowDown: -0.1 }[e.key];
          if (!d) return;
          e.preventDefault();
          const v = read(el);
          if (v != null) el.value = show(v + d);
        });
        return el;
      };
      const read = (el) => {
        const m = /^\s*(?:(?:(\d+):)?(\d+):)?(\d+(?:[.,]\d+)?)\s*$/.exec(el.value);
        return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + parseFloat(m[3].replace(',', '.')) - app.doc.offset : null;
      };
      const a = tm(c.s, '開始時間');
      const b = tm(c.e, '結束時間');
      const nowBtn = (el) => h('button', { class: 'mini', title: '設成影片現在的時間', onclick: () => (el.value = show(app.time - app.doc.offset)) }, '現在');
      const err = h('div', { class: 'fld err', role: 'alert', hidden: true });
      const done = () => {
        const s = read(a);
        const e = read(b);
        if (s == null || e == null || e <= s) {
          err.hidden = false;
          err.textContent = s == null || e == null ? '時間寫成「分:秒」，例如 1:23.500' : '結束時間要比開始時間晚';
          return;
        }
        const t = area.value.trim();
        const sp = who.value === NEW ? fresh.value.trim() || null : who.value || null;
        close();
        if (!t) return app.remove(i, k);
        const timed = Math.abs(s - c.s) > 0.0006 || Math.abs(e - c.e) > 0.0006;
        if (t !== x.t || sp !== x.sp || timed) app.change(i, k, { t, sp, ...(timed ? { s, e } : {}) });
      };
      const form = h(
        'div',
        { class: 'edit', style: { '--c': app.tint(x) } },
        area,
        h('div', { class: 'fld' }, h('label', {}, '誰說的'), who, fresh),
        h('div', { class: 'fld' }, h('label', {}, '從'), a, nowBtn(a), h('label', {}, '到'), b, nowBtn(b)),
        err,
        h(
          'div',
          { class: 'acts' },
          h('button', { class: 'btn', onclick: done }, '完成'),
          h('button', { class: 'btn plain', onclick: () => close() }, '取消'),
          h('button', { class: 'link del', onclick: () => (close(), app.remove(i, k)) }, '刪掉這句'),
        ),
      );
      form.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        if (e.key === 'Escape') e.stopPropagation(), this.guard(e), close();
        if (e.key === 'Enter' && !e.shiftKey && (e.target === area || e.target.tagName === 'INPUT')) e.preventDefault(), done();
      });
      const close = () => {
        form.replaceWith(row);
        this.editing = false;
        this.cancelEdit = null;
        row.focus({ preventScroll: true });
      };
      this.cancelEdit = close;
      this.editing = true;
      row.replaceWith(form);
      area.focus({ preventScroll: true });
      area.setSelectionRange(area.value.length, area.value.length);
      const L = this.list;
      if (form.offsetTop < L.scrollTop || form.offsetTop + form.offsetHeight > L.scrollTop + L.clientHeight) L.scrollTop = form.offsetTop - 90;
    }
    guard(e) {
      e.preventDefault();
    }

    keys(e) {
      if (e.isComposing) return;
      if (e.key === 'Escape' && this.pop) {
        this.closePop();
        this.popFrom?.focus?.();
        return;
      }
      const target = this.root.activeElement;
      const typing = target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && target.type !== 'range';
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        return this.app.undo();
      }
      if (e.ctrlKey || e.metaKey || e.altKey || typing) return;
      const row = target?.classList?.contains('row') ? target : null;
      if (!row) return;
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (step) {
        e.preventDefault();
        let n = row;
        do n = step > 0 ? n.nextElementSibling : n.previousElementSibling;
        while (n && (n.hidden || !n.classList.contains('row')));
        if (n) {
          this.setFollow(false);
          n.focus({ preventScroll: true });
          n.scrollIntoView({ block: 'nearest' });
          const L = this.list;
          if (n.offsetTop - L.scrollTop > L.clientHeight - 80) L.scrollTop = n.offsetTop - L.clientHeight + 120;
          else if (n.offsetTop - L.scrollTop < 60) L.scrollTop = n.offsetTop - 80;
          this.app.seek(this.app.doc.cues[n._i].s);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this.edit(row._i, row._k);
      } else if (e.key === ' ') {
        e.preventDefault();
        this.app.playPause();
      } else if (/^[0-9]$/.test(e.key)) {
        const n = e.key === '0' ? null : this.app.cast.names[+e.key - 1];
        if (n === undefined) return;
        const { _i: i, _k: k } = row;
        this.app.assign(i, k, n);
        this.rows[i]?.[k]?.focus({ preventScroll: true });
      }
    }

    // ---------- 樣式 ----------
    stylePage() {
      const { app } = this;
      const { prefs } = app;
      const set = (o, redraw = true) => {
        Object.assign(prefs, o);
        app.savePrefs();
        app.repaint(true);
        if (redraw) this.render();
      };
      const cast = app.cast.names;
      const sample = (n) => {
        const name = cast[n % (cast.length || 1)] || '小字';
        return { line: { sp: name, t: '字幕上好了' }, color: app.color(cast.length ? name : null) };
      };
      const presets = Object.entries(SZ.PRESETS).map(([k, p], n) => {
        const { line, color } = sample(n);
        const el = SZ.lineEl(line, cast.length ? color : COLORS[n], false, k);
        return h('button', { class: k, 'data-n': p.label, 'aria-label': p.label, 'aria-pressed': String(prefs.preset === k), style: { 'font-family': p.font }, onclick: () => set({ preset: k }) }, el);
      });
      const range = (label, key, min, max, step, fmt) => {
        const out = h('span', {}, fmt(prefs[key]));
        return h(
          'div',
          { class: 'opt' },
          h('div', { class: 'lab' }, h('span', {}, label), out),
          h('input', {
            type: 'range',
            min,
            max,
            step,
            value: prefs[key],
            'aria-label': label,
            style: { '--at': ((prefs[key] - min) / (max - min)) * 100 },
            oninput: (e) => {
              e.target.style.setProperty('--at', ((e.target.value - min) / (max - min)) * 100);
              prefs[key] = +e.target.value;
              out.textContent = fmt(prefs[key]);
              set({}, false);
            },
          }),
        );
      };
      const seg = (label, key, opts) =>
        h(
          'div',
          { class: 'opt' },
          h('div', { class: 'lab' }, label),
          h('div', { class: 'seg' }, Object.entries(opts).map(([v, t]) => h('button', { 'aria-pressed': String(prefs[key] === v), onclick: () => set({ [key]: v }) }, t))),
        );
      const own = !(prefs.font in SZ.FONTS);
      const fonts = seg('字體', 'font', SZ.FONTS);
      fonts.append(
        h('input', {
          class: 'fontname',
          type: 'text',
          placeholder: '或打上電腦裡的字體名稱',
          'aria-label': '電腦裡的字體名稱',
          value: own ? prefs.font : '',
          onchange: (e) => set({ font: e.target.value.trim() }),
        }),
      );
      return h(
        'div',
        { class: 'page' },
        h('div', { class: 'presets' }, presets),
        range('字的大小', 'size', 3, 10, 0.1, (v) => `${Math.round((v / SZ.PREFS.size) * 100)}%`),
        range('上下位置', 'y', 12, 100, 0.5, (v) => (v >= 99 ? '最下面' : `離底部 ${Math.round(100 - v)}%`)),
        seg('講者名字', 'names', { change: '換人時顯示', always: '每句都顯示', never: '只用顏色' }),
        fonts,
      );
    }

    // ---------- 檔案 ----------
    filePage() {
      const { app } = this;
      const { doc } = app;
      const named = app.cast.names.length > 0;
      const out = h('output', {});
      const nudge = (d) => {
        app.setOffset(d === 0 ? 0 : Math.round((doc.offset + d) * 100) / 100);
        say();
      };
      const say = () => (out.textContent = doc.offset === 0 ? '沒有調整' : `${doc.offset > 0 ? '晚' : '早'} ${Math.abs(doc.offset).toFixed(1)} 秒`);
      say();
      const file = (title, note, kind) => h('button', { onclick: () => app.export(kind) }, h('span', {}, title), h('small', {}, note));
      return h(
        'div',
        { class: 'page' },
        h(
          'div',
          { class: 'opt' },
          h('div', { class: 'lab' }, '字幕跟聲音對不上時'),
          h('div', { class: 'step' }, h('button', { class: 'btn plain', onclick: () => nudge(-0.1) }, '早一點'), out, h('button', { class: 'btn plain', onclick: () => nudge(0.1) }, '晚一點'), doc.offset ? h('button', { class: 'link', onclick: () => (nudge(0), this.render()) }, '歸零') : null),
        ),
        h(
          'div',
          { class: 'opt' },
          h('div', { class: 'lab' }, '匯出'),
          h(
            'div',
            { class: 'files' },
            file('SRT', '純字幕，可以上傳到 YouTube 工作室', 'srt'),
            named && file('SRT，每句前面寫名字', '「名字：內容」，每個播放器都看得到', 'srt-names'),
            named && file('YTT，有顏色的 YouTube CC', '頻道主上傳到 YouTube，每位講者一個顏色', 'ytt'),
            named && file('VTT，保留講者', '再載入回來，名字和顏色都還在', 'vtt'),
          ),
        ),
        h('div', { class: 'opt' }, h('div', { class: 'lab' }, '換一份'), h('button', { class: 'btn plain', onclick: () => this.picker.click() }, '選擇別的字幕檔')),
        h('button', { class: 'link danger', onclick: () => app.unload() }, '移除這支影片的字幕'),
      );
    }

    toast(text, action) {
      this.toastEl?.remove();
      clearTimeout(this.toastT);
      this.toastEl = h(
        'div',
        { class: 'toast', role: 'status' },
        h('span', {}, text),
        action &&
          h(
            'button',
            {
              onclick: () => {
                this.toastEl.remove();
                action.run();
              },
            },
            action.label,
          ),
      );
      this.box.append(this.toastEl);
      this.toastT = setTimeout(() => this.toastEl?.remove(), action ? 7000 : 4500);
    }
  }
  SZ.Panel = Panel;
})();
