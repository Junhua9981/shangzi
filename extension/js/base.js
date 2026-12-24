// 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
// SPDX-License-Identifier: Apache-2.0
// 共用：建 DOM、圖示、講者顏色、存檔
(() => {
  const SZ = (globalThis.SZ ||= {});

  // YouTube 有 Trusted Types，全部用 DOM API 建，不碰 innerHTML
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'style') for (const [a, b] of Object.entries(v)) el.style.setProperty(a, b);
      else if (k in el && !k.startsWith('aria') && k !== 'list' && k !== 'role') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat().filter((x) => x != null && x !== false));
    return el;
  }
  const NS = 'http://www.w3.org/2000/svg';
  function svg(paths, size = 20, box = '0 0 24 24') {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', box);
    s.setAttribute('width', size);
    s.setAttribute('height', size);
    s.setAttribute('aria-hidden', 'true');
    for (const p of [].concat(paths)) {
      const e = document.createElementNS(NS, 'path');
      const a = typeof p === 'string' ? { d: p, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } : p;
      for (const [k, v] of Object.entries(a)) e.setAttribute(k, v);
      s.append(e);
    }
    return s;
  }
  const ZI = 'M115 477Q75 477 75 524V618Q68 720 170 714H456V773Q456 823 500 823Q543 823 543 773V714H829Q931 720 924 618V524Q924 477 884 477Q845 477 845 524V592Q845 616 832 628Q819 639 796 639H203Q155 639 155 592V524Q155 477 115 477ZM371 -61Q325 -61 325 -20Q325 22 371 22H431Q450 22 460 32Q469 43 469 60V219H113Q66 219 66 256Q66 293 113 293H469V335Q469 358 475 372Q481 386 489 394Q494 399 500 402Q505 404 510 407L640 465Q658 472 658 476Q658 481 651 481H234Q195 481 195 516Q195 551 234 551H733Q804 551 804 512Q804 497 798 488Q792 478 771 467Q721 442 673 416Q625 391 576 373Q557 366 553 356Q549 347 549 336V293H887Q934 293 934 256Q934 219 887 219H549V50Q549 -11 524 -36Q499 -61 439 -61Z';
  const icon = {
    close: () => svg('M6 6l12 12M18 6L6 18', 18),
    pencil: () => svg('M4 20h4L19 9l-4-4L4 16v4zM13.500 6.500l4 4', 16),
    pip: () => svg(['M4 5h16v6M4 5v14h6', { d: 'M12.500 13.500h8a.8.8 0 01.8.8v4.900a.8.8 0 01-.8.8h-8a.8.8 0 01-.8-.8v-4.900a.8.8 0 01.8-.8z', fill: 'currentColor' }], 24),
    find: () => svg(['M10.500 17a6.500 6.500 0 100-13 6.500 6.500 0 000 13z', 'M15.500 15.500L20.500 20.500'], 18),
    zi: (size = 24) => svg({ d: ZI, fill: 'currentColor', transform: 'translate(1.500 20.700) scale(.021 -.021)' }, size),
  };

  // 講者顏色：前幾個彼此差最多。畫面上有深色描邊，面板深淺色都看得清楚。
  const COLORS = ['#ff6b9a', '#4db5ff', '#ffcb3d', '#3fd08f', '#b08bff', '#ff9142', '#35d3dc', '#b6db3b', '#ee7ceb', '#d9473f', '#6a80ff', '#d3bd9a'];
  const NOBODY = '#c9d0ea';

  const PREFS = {
    preset: 'variety', // variety | clean | strip | film
    size: 5.4, // 播放器高度的 %
    y: 92, // 字幕底邊離頂端幾 %
    names: 'change', // always | change | never
    font: '', // 空白 = 跟著樣式
    colors: {}, // 名字 → 顏色，每支影片共用
  };

  const alive = () => !!globalThis.chrome?.runtime?.id;
  const store = {
    async get(key) {
      return alive() ? (await chrome.storage.local.get(key))[key] : undefined;
    },
    async set(key, value) {
      if (alive()) await chrome.storage.local.set({ [key]: value });
    },
    async del(key) {
      if (alive()) await chrome.storage.local.remove(key);
    },
    async prefs() {
      return { ...PREFS, ...(await this.get('prefs')) };
    },
  };

  const clock = (t) => {
    t = Math.max(0, Math.floor(t + 1e-6));
    const hh = Math.floor(t / 3600);
    const mm = Math.floor(t / 60) % 60;
    const ss = String(t % 60).padStart(2, '0');
    return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
  };

  // 依說話長度排出講者名單，並配色（記得住的名字沿用上次的顏色）
  function castOf(cues, remembered = {}) {
    const time = new Map();
    for (const c of cues) for (const x of c.l) if (x.sp) time.set(x.sp, (time.get(x.sp) || 0) + (c.e - c.s) / c.l.length);
    const names = [...time.keys()].sort((a, b) => time.get(b) - time.get(a));
    const used = new Set();
    const cast = new Map();
    for (const n of names) {
      const c = remembered[n];
      if (c && !used.has(c)) {
        cast.set(n, c);
        used.add(c);
      }
    }
    let i = 0;
    for (const n of names) {
      if (cast.has(n)) continue;
      const free = COLORS.find((c) => !used.has(c)) || COLORS[i++ % COLORS.length];
      cast.set(n, free);
      used.add(free);
    }
    return { names, colors: Object.fromEntries(names.map((n) => [n, cast.get(n)])) };
  }

  Object.assign(SZ, { h, svg, icon, COLORS, NOBODY, PREFS, store, clock, castOf });
})();
