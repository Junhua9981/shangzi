// 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
// SPDX-License-Identifier: Apache-2.0
// 字幕檔的讀與寫。純函式，不碰畫面。
// 讀：SRT、WebVTT、ASS/SSA、SBV、SUB、SMI、LRC、TTML/DFXP、YouTube 的 YTT/SRV、JSON（YouTube、Whisper）
// 寫：SRT、WebVTT、YTT
(() => {
  const SZ = (globalThis.SZ ||= {});

  // ---------- 編碼 ----------
  function decode(buf) {
    const b = new Uint8Array(buf);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      // 舊字幕檔常見 Big5／GB18030：挑壞字最少的
      const bad = (s) => (s.match(/\uFFFD/g) || []).length;
      const tries = ['big5', 'gb18030', 'shift_jis'].map((e) => new TextDecoder(e).decode(buf));
      return tries.reduce((a, c) => (bad(c) < bad(a) ? c : a));
    }
  }

  // ---------- 時間 ----------
  const TIME = String.raw`(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})`;
  const ARROW = new RegExp(`^\\s*${TIME}\\s*-->\\s*${TIME}`);
  const sec = (h, m, s, f) => (+h || 0) * 3600 + +m * 60 + +s + +(f || '0').padEnd(3, '0') / 1000;
  function stamp(t, sep) {
    const ms = Math.max(0, Math.round(t * 1000));
    const p = (n, w = 2) => String(n).padStart(w, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${sep}${p(ms % 1000, 3)}`;
  }

  // ---------- 文字 ----------
  const ENT = { amp: '&', lt: '<', gt: '>', nbsp: ' ', lrm: '', rlm: '', quot: '"', apos: "'" };
  const unent = (s) =>
    s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => {
      if (e[0] === '#') {
        const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
      }
      return e.toLowerCase() in ENT ? ENT[e.toLowerCase()] : m;
    });
  const strip = (s) => unent(s.replace(/<\/?[a-z][^>\n]*>|<\d[\d:.]*>/gi, '').replace(/\{\\[^}]*\}/g, ''));

  // ---------- 顏色 ----------
  const NAMED_COLOR = { red: '#ff0000', lime: '#00ff00', green: '#008000', blue: '#0000ff', yellow: '#ffff00', cyan: '#00ffff', aqua: '#00ffff', magenta: '#ff00ff', fuchsia: '#ff00ff', orange: '#ffa500', pink: '#ffc0cb', purple: '#800080' };
  // 白、灰、黑都當作沒上色
  function color(v) {
    if (!v) return null;
    v = String(v).trim().toLowerCase().replace(/^["']|["']$/g, '');
    let h = NAMED_COLOR[v] || (/^#?[\da-f]{3}$/.test(v) ? '#' + [...v.replace('#', '')].map((x) => x + x).join('') : (/^#?([\da-f]{6})(?:[\da-f]{2})?$/.exec(v) || [])[1]);
    const rgb = /^rgba?\((\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(v);
    if (rgb) h = rgb.slice(1, 4).map((x) => Math.min(255, +x).toString(16).padStart(2, '0')).join('');
    if (!h) return null;
    h = h.replace('#', '');
    const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    return Math.max(...c) - Math.min(...c) < 24 ? null : '#' + h;
  }

  // 一格字幕的原始文字 → [{sp, t, c}]，一個項目是一個人說的一段
  function utterances(raw) {
    const out = [];
    let voice = null;
    let tint = null; // <font color> 或 <c.yellow>
    let fresh = false; // 剛開了新的 <v>，就算同名也算另一段
    for (const row of raw.split('\n')) {
      let rest = row;
      let first = true;
      while (rest !== '') {
        const m = /<v(?:\.[^\s>]*)?(?:\s+([^>]*))?>|<\/v>/i.exec(rest);
        const head = m ? rest.slice(0, m.index) : rest;
        push(head, voice, first);
        if (head.trim()) first = false;
        if (!m) break;
        voice = m[0][1] === '/' ? null : unent(m[1] || '').trim() || null;
        rest = rest.slice(m.index + m[0].length);
        if (voice) first = fresh = true;
      }
    }
    function push(s, sp, lineStart) {
      const open = /<font[^>]*\bcolor\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)|<c((?:\.[\w-]+)+)>/i.exec(s);
      if (open) tint = color(open[1]) || (open[2] || '').split('.').map(color).find(Boolean) || null;
      const c = tint;
      if (/<\/(font|c)>\s*$/i.test(s)) tint = null;
      let t = strip(s).trim();
      if (!t) return;
      const dash = /^[-–—]\s+/.test(t);
      if (dash) t = t.replace(/^[-–—]\s+/, '');
      const last = out[out.length - 1];
      if (last && last.sp === sp && last.c === c && !dash && !fresh && lineStart) last.t += '\n' + t;
      else out.push({ sp, t, c, dash });
      fresh = false;
    }
    return out;
  }

  const tidy = (cues) =>
    cues
      .filter((c) => c.l.length && c.e > c.s)
      .map((c) => ({ s: c.s, e: c.e, l: c.l.map(({ sp, t, c }) => (c && !sp ? { sp: null, t, c } : { sp: sp || null, t })) }))
      .sort((a, b) => a.s - b.s || a.e - b.e);

  // ---------- 各格式 ----------
  function parseVtt(text) {
    const cues = [];
    for (const block of text.split(/\n[ \t]*\n+/)) {
      const rows = block.split('\n');
      const i = rows.findIndex((r) => ARROW.test(r));
      if (i < 0) continue;
      const m = ARROW.exec(rows[i]);
      cues.push({ s: sec(m[1], m[2], m[3], m[4]), e: sec(m[5], m[6], m[7], m[8]), l: utterances(rows.slice(i + 1).join('\n')) });
    }
    return cues;
  }

  function parseSrt(text) {
    const rows = text.split('\n');
    const at = [];
    rows.forEach((r, i) => ARROW.test(r) && at.push(i));
    return at.map((i, k) => {
      const m = ARROW.exec(rows[i]);
      const body = rows.slice(i + 1, at[k + 1] ?? rows.length);
      // 去掉下一格的編號
      if (k + 1 < at.length) {
        while (body.length && !body.at(-1).trim()) body.pop();
        if (body.length && /^\s*\d+\s*$/.test(body.at(-1)) && (body.length === 1 || !body.at(-2).trim())) body.pop();
      }
      return { s: sec(m[1], m[2], m[3], m[4]), e: sec(m[5], m[6], m[7], m[8]), l: utterances(body.filter((r) => r.trim()).join('\n')) };
    });
  }

  function parseAss(text) {
    const cues = [];
    let fmt = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
    let inEvents = false;
    let sfmt = [];
    const style = {};
    const bgr = (v) => {
      const m = /&?H?([\da-f]{1,8})&?/i.exec(v || '');
      const h = m && m[1].padStart(6, '0').slice(-6);
      return h ? color(h.slice(4) + h.slice(2, 4) + h.slice(0, 2)) : null;
    };
    for (const row of text.split('\n')) {
      if (/^\s*\[/.test(row)) inEvents = /^\s*\[events\]/i.test(row);
      if (!inEvents) {
        const sf = /^\s*Format:\s*(.*)$/i.exec(row);
        if (sf) sfmt = sf[1].split(',').map((x) => x.trim().toLowerCase());
        const st = /^\s*Style:\s*(.*)$/i.exec(row);
        if (st) {
          const v = st[1].split(',').map((x) => x.trim());
          style[v[Math.max(0, sfmt.indexOf('name'))]] = bgr(v[sfmt.indexOf('primarycolour')]);
        }
        continue;
      }
      const f = /^\s*Format:\s*(.*)$/i.exec(row);
      if (f) fmt = f[1].split(',').map((x) => x.trim().toLowerCase());
      const d = /^\s*Dialogue:\s*(.*)$/i.exec(row);
      if (!d) continue;
      const parts = d[1].split(',');
      const val = Object.fromEntries(fmt.map((k, i) => [k, i === fmt.length - 1 ? parts.slice(i).join(',') : parts[i]]));
      if (/\\p[1-9]/.test(val.text || '')) continue; // 向量繪圖，不是字
      const T = /^\s*(\d+):(\d{1,2}):(\d{1,2})[.:](\d{1,3})/;
      const a = T.exec(val.start || '');
      const b = T.exec(val.end || '');
      if (!a || !b) continue;
      const t = (val.text || '').replace(/\{[^}]*\}/g, '').replace(/\\N/gi, '\n').replace(/\\h/g, ' ').trim();
      const sp = (val.name || val.actor || '').trim() || null;
      const own = /\\1?c(&H[\da-f]+&?)/i.exec(val.text || '');
      const c = own ? bgr(own[1]) : style[(val.style || '').trim().replace(/^\*/, '')] || null;
      cues.push({ s: sec(a[1], a[2], a[3], a[4]), e: sec(b[1], b[2], b[3], b[4]), l: runs([{ t, c, sp }]) });
    }
    return cues;
  }

  // SBV（YouTube 舊格式）和 SubViewer 的 SUB：「開始,結束」一行，下面是字
  const PAIR = new RegExp(`^\\s*${TIME}\\s*,\\s*${TIME}\\s*$`);
  function parsePairs(text) {
    const cues = [];
    let cur = null;
    for (const row of text.split('\n')) {
      const m = PAIR.exec(row);
      if (m) cues.push((cur = { s: sec(m[1], m[2], m[3], m[4]), e: sec(m[5], m[6], m[7], m[8]), raw: [] }));
      else if (!row.trim()) cur = null;
      else cur?.raw.push(row.replace(/\[br\]/gi, '\n'));
    }
    return cues.map((c) => ({ s: c.s, e: c.e, l: utterances(c.raw.join('\n')) }));
  }

  // MicroDVD 的 SUB：{開始影格}{結束影格}字|第二行
  const FRAMES = /^\s*\{(\d+)\}\{(\d+)\}(.*)$/;
  function parseFrames(text) {
    let fps = 0;
    const cues = [];
    for (const row of text.split('\n')) {
      const m = FRAMES.exec(row);
      if (!m) continue;
      if (!cues.length && !fps && /^\s*\d{2}(\.\d+)?\s*$/.test(m[3])) {
        fps = parseFloat(m[3]);
        continue;
      }
      cues.push({ s: +m[1], e: +m[2], l: utterances(m[3].replace(/\{[^}]*\}/g, '').replace(/\|/g, '\n')) });
    }
    const note = fps ? '' : '檔案沒寫影格率，先當作每秒 23.976 格。時間越播越歪的話，請換 SRT。';
    fps ||= 23.976;
    for (const c of cues) {
      c.s /= fps;
      c.e /= fps;
    }
    cues.note = note;
    return cues;
  }

  // LRC 歌詞：[分:秒.百分秒]字，到下一句為止
  function parseLrc(text) {
    const shift = +(/^\s*\[offset:\s*([+-]?\d+)\s*\]/im.exec(text)?.[1] || 0) / 1000;
    const all = [];
    for (const row of text.split('\n')) {
      const m = /^\s*((?:\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]\s*)+)(.*)$/.exec(row);
      if (!m) {
        // 沒有時間的行接在前一句後面（[ti:] 這類標籤除外）
        if (all.length && row.trim() && !/^\s*\[\w+:/.test(row)) all.at(-1).t += '\n' + row.trim();
        continue;
      }
      const t = m[2].replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '').trim();
      for (const x of m[1].matchAll(/\[(\d+):(\d+)(?:[.:](\d+))?\]/g)) all.push({ s: Math.max(0, sec(0, x[1], x[2], x[3]) - shift), t });
    }
    all.sort((a, b) => a.s - b.s);
    // 同一個時間有好幾行（雙語歌詞、兩個人）→ 放在同一格
    const rows = [];
    for (const x of all) (rows.at(-1)?.s === x.s ? (rows.at(-1).t += '\n' + x.t) : rows.push({ ...x }));
    return rows.map((x, i) => ({ s: x.s, e: Math.min(rows[i + 1]?.s ?? Infinity, x.s + 12), l: utterances(x.t) }));
  }

  // SMI：每個 SYNC 顯示到下一個 SYNC；有好幾種語言時取第一種
  function parseSmi(text) {
    const parts = [...text.matchAll(/<sync\b[^>]*?\bstart\s*=\s*["']?(-?\d+)[^>]*>([\s\S]*?)(?=<sync\b|<\/body|$)/gi)];
    const lang = /<p\b[^>]*\bclass\s*=\s*["']?([\w-]+)/i.exec(parts.map((x) => x[2]).join(''))?.[1];
    const rows = [];
    for (const [, start, body] of parts) {
      const ps = body.split(/(?=<p\b)/i).filter((x) => x.trim());
      const mine = ps.filter((x) => !lang || !/^<p\b[^>]*\bclass/i.test(x) || new RegExp(`^<p\\b[^>]*\\bclass\\s*=\\s*["']?${lang}\\b`, 'i').test(x));
      if (!mine.length) continue;
      rows.push({ s: +start / 1000, raw: mine.join('').replace(/\s*\n\s*/g, ' ').replace(/<br\s*\/?>/gi, '\n') });
    }
    return rows.map((x, i) => ({ s: x.s, e: rows[i + 1]?.s ?? x.s + 4, l: utterances(x.raw) }));
  }

  // 小小的 XML 讀取器：夠讀字幕檔就好，在 Node 裡也能測
  function xml(text) {
    const root = { n: '', a: {}, k: [] };
    const path = [root];
    const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!\w[^>]*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
    for (const m of text.matchAll(re)) {
      const top = path.at(-1);
      if (m[1] != null || m[6] != null) top.k.push(m[1] ?? unent(m[6]));
      else if (m[2]) {
        const i = path.findLastIndex((x) => x.full === m[2]);
        if (i > 0) path.length = i;
      } else if (m[3]) {
        const a = {};
        for (const x of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[x[1].replace(/^.*:/, '')] = unent(x[2] ?? x[3]);
        const node = { n: m[3].replace(/^.*:/, '').toLowerCase(), full: m[3], a, k: [] };
        top.k.push(node);
        if (!m[5]) path.push(node);
      }
    }
    return root;
  }
  const all = (node, name, out = []) => {
    for (const x of node.k) if (x.n) (x.n === name && out.push(x), all(x, name, out));
    return out;
  };
  // 一串有顏色的片段 → 一段一段的話（換行又換顏色就算換人）
  function runs(list) {
    const rows = [[]];
    for (const { t, c, sp } of list) t.split('\n').forEach((x, i) => (i && rows.push([]), x && rows.at(-1).push({ t: x, c, sp })));
    const out = [];
    for (const row of rows) {
      const t = row.map((x) => x.t).join('').replace(/[\u200B\uFEFF]/g, '').trim();
      if (!t) continue;
      const main = row.reduce((a, b) => (b.t.length > a.t.length ? b : a));
      const dash = /^[-–—]\s+/.test(t);
      const last = out.at(-1);
      const one = { t: t.replace(/^[-–—]\s+/, ''), c: main.c || null, sp: main.sp || null, dash };
      if (last && !dash && last.c === one.c && last.sp === one.sp) last.t += '\n' + one.t;
      else out.push(one);
    }
    return out;
  }

  // YouTube 自己的格式：YTT/SRV3（<p t d>）和更舊的 SRV1（<text start dur>）
  function parseYtt(text) {
    const root = xml(text);
    const pens = Object.fromEntries(all(root, 'pen').map((p) => [p.a.id, color(p.a.fc)]));
    const old = all(root, 'text').filter((x) => x.a.start);
    if (old.length) return old.map((x) => ({ s: +x.a.start, e: +x.a.start + (+x.a.dur || 3), l: utterances(unent(x.k.filter((k) => !k.n).join(''))) }));
    return all(root, 'p').map((p) => {
      const list = p.k.map((x) => (x.n ? { t: x.k.join(''), c: x.a.p ? pens[x.a.p] : pens[p.a.p] } : { t: x, c: pens[p.a.p] }));
      return { s: +p.a.t / 1000, e: (+p.a.t + (+p.a.d || 0)) / 1000, l: runs(list) };
    });
  }

  function parseTtml(text) {
    const root = xml(text);
    const tt = all(root, 'tt')[0] || root;
    const mult = (tt.a.frameRateMultiplier || '1 1').split(/[\s:]+/).map(Number);
    const fps = (+tt.a.frameRate || 30) * (mult[0] / (mult[1] || 1));
    const tick = +tt.a.tickRate || 1e7;
    const time = (v) => {
      if (!v) return null;
      const c = /^(\d+):(\d+):(\d+)(?:([.,])(\d+)|:(\d+(?:\.\d+)?))?$/.exec(v.trim());
      if (c) return +c[1] * 3600 + +c[2] * 60 + +c[3] + (c[5] ? +`0.${c[5]}` : 0) + (c[6] ? +c[6] / fps : 0);
      const o = /^([\d.]+)(h|ms|m|s|f|t)$/.exec(v.trim());
      return o ? +o[1] * { h: 3600, m: 60, s: 1, ms: 0.001, f: 1 / fps, t: 1 / tick }[o[2]] : null;
    };
    const styles = Object.fromEntries(all(root, 'style').filter((x) => x.a.id).map((x) => [x.a.id, x.a.color]));
    const who = Object.fromEntries(all(root, 'agent').map((x) => [x.a.id, (all(x, 'name')[0]?.k.join('') || '').trim() || x.a.id]));
    const tint = (x, up) => color(x.a.color || styles[(x.a.style || '').split(/\s+/)[0]]) || up;
    const cues = [];
    const walk = (node, base, c, sp) => {
      for (const x of node.k) {
        if (!x.n) continue;
        const s = base + (time(x.a.begin) ?? 0);
        const c2 = tint(x, c);
        const sp2 = who[x.a.agent] || sp;
        if (x.n !== 'p') {
          if (x.n !== 'head') walk(x, s, c2, sp2);
          continue;
        }
        const list = [];
        const flat = (y, c3, sp3) =>
          y.k.forEach((z) => {
            if (!z.n) list.push({ t: z.replace(/\s+/g, ' '), c: c3, sp: sp3 });
            else if (z.n === 'br') list.push({ t: '\n' });
            else if (z.n !== 'metadata') flat(z, tint(z, c3), who[z.a.agent] || sp3);
          });
        flat(x, c2, sp2);
        // 有些檔案把時間寫在裡面的 span
        const inner = all(x, 'span').filter((y) => y.a.begin);
        const from = x.a.begin || !inner.length ? s : base + time(inner[0].a.begin);
        const to = x.a.end ? base + time(x.a.end) : x.a.dur ? s + time(x.a.dur) : inner.length ? base + (time(inner.at(-1).a.end) ?? 0) : s + 3;
        cues.push({ s: from, e: to, l: runs(list) });
      }
    };
    walk(root, 0, null, null);
    return cues;
  }

  // JSON：YouTube 的 json3，或 Whisper／WhisperX 的輸出（有 speaker 就當講者）
  function parseJson(text) {
    const d = JSON.parse(text);
    if (Array.isArray(d.events))
      return d.events
        .filter((x) => x.segs && x.tStartMs != null)
        .map((x) => ({ s: x.tStartMs / 1000, e: (x.tStartMs + (x.dDurationMs || 0)) / 1000, l: utterances(x.segs.map((y) => y.utf8 || '').join('').replace(/\u200B/g, '')) }));
    const list = Array.isArray(d) ? d : d.segments || d.chunks || d.cues || [];
    return list.map((x) => {
      const [s, e] = x.timestamp || [x.start ?? x.start_time ?? x.s, x.end ?? x.end_time ?? x.e];
      const t = String(x.text ?? x.t ?? '').trim();
      return { s: +s, e: +(e ?? +s + 3), l: runs([{ t, sp: x.speaker != null ? String(x.speaker) : null }]) };
    });
  }

  // SRT 沒有講者欄位，很多人寫成「名字：內容」。整份檔案都像這樣才拆。
  const NAMED = /^[[【(（]?([^\s：:[\]【】()（）,，。！？!?]{1,14})[\]】)）]?\s?[：:]\s*(\S[\s\S]*)$/;
  function splitNames(cues) {
    cues.colors = {};
    const all = cues.flatMap((c) => c.l);
    if (all.some((x) => x.sp)) return cues;
    const names = new Map();
    for (const x of all) {
      const m = NAMED.exec(x.t);
      if (m && !/^\d+$/.test(m[1])) names.set(m[1], (names.get(m[1]) || 0) + 1);
    }
    const hits = [...names.values()].reduce((a, b) => a + b, 0);
    if (all.length < 4 || hits < all.length * 0.25 || names.size > 40 || hits < names.size * 2) return cues;
    for (const c of cues) {
      c.l = c.l.flatMap((x) =>
        x.t.split('\n').reduce((acc, row) => {
          const m = NAMED.exec(row);
          if (m && names.has(m[1])) {
            acc.push({ sp: m[1], t: m[2] });
            if (x.c) cues.colors[m[1]] ||= x.c;
          } else if (acc.length) acc.at(-1).t += '\n' + row;
          else acc.push({ sp: null, t: row, c: x.c });
          return acc;
        }, []),
      );
    }
    return cues;
  }

  function parse(text) {
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\0/g, '');
    const has = (re) => re.test(text);
    let cues = [];
    try {
      if (has(/^\s*WEBVTT/)) cues = parseVtt(text);
      else if (has(/^\s*\[(Script Info|V4\+? Styles|Events)\]/im)) cues = parseAss(text);
      else if (has(/^\s*[[{]\s*["{[\]}]/)) cues = parseJson(text);
      else if (has(/<sync\b/i)) cues = parseSmi(text);
      else if (has(/<(timedtext|transcript)\b/i)) cues = parseYtt(text);
      else if (has(/<(\w+:)?tt[\s>]/i)) cues = parseTtml(text);
      else if (text.split('\n').some((x) => ARROW.test(x))) cues = parseSrt(text);
      else if (text.split('\n').some((x) => PAIR.test(x))) cues = parsePairs(text);
      else if (has(/^\s*\{\d+\}\{\d+\}/m)) cues = parseFrames(text);
      else if (has(/^\s*\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/m)) cues = parseLrc(text);
    } catch {
      cues = []; // 檔案壞掉：當作讀不到
    }
    const { note } = cues;
    cues = splitNames(cues);
    return Object.assign(tidy(cues), { colors: cues.colors, note });
  }

  // ---------- 匯出 ----------
  // withNames：在每段前面寫「名字：」
  function toSrt(cues, { names = false, offset = 0 } = {}) {
    return (
      cues
        .map((c, i) => {
          const body = c.l.map((x) => {
            const who = names && x.sp ? `${x.sp}：` : '';
            return (c.l.length > 1 && !who ? '- ' : '') + who + x.t;
          });
          return `${i + 1}\n${stamp(c.s + offset, ',')} --> ${stamp(c.e + offset, ',')}\n${body.join('\n')}\n`;
        })
        .join('\n')
    );
  }
  function toVtt(cues, { offset = 0 } = {}) {
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return (
      'WEBVTT\n\n' +
      cues
        .map((c, i) => {
          const body = c.l.map((x) => (x.sp ? `<v ${esc(x.sp)}>${esc(x.t)}</v>` : (c.l.length > 1 ? '- ' : '') + esc(x.t)));
          return `${i + 1}\n${stamp(c.s + offset, '.')} --> ${stamp(c.e + offset, '.')}\n${body.join('\n')}\n`;
        })
        .join('\n')
    );
  }

  // YouTube 自己的格式（.ytt），上傳後 CC 每位講者有顏色。
  // 幾個寫法是為了避開 YouTube 上傳時的毛病：編號遞增、不用純白、開始時間至少 1 毫秒、
  // 一句有兩種顏色時第一段後面放零寬空格（不然第一段的顏色會不見）。
  function toYtt(cues, { offset = 0, names = true, colors = {} } = {}) {
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const Z = '\u200B';
    const hex = (x) => {
      const c = ((x.sp ? colors[x.sp] : x.c) || '#FEFEFE').toUpperCase();
      return c === '#FFFFFF' ? '#FEFEFE' : c === '#000000' ? '#010101' : c;
    };
    const pen = new Map([['#FEFEFE', 1]]);
    for (const c of cues) for (const x of c.l) if (!pen.has(hex(x))) pen.set(hex(x), pen.size + 1);
    const pens = [...pen].map(([c, id]) => `<pen id="${id}" fc="${c}" fo="254"/>`);
    const body = cues.map((c) => {
      const t = Math.max(1, Math.round((c.s + offset) * 1000));
      const d = Math.max(1, Math.round((c.e + offset) * 1000) - t);
      const rows = c.l.map((x) => ({ id: pen.get(hex(x)), t: esc((x.sp && names ? `${x.sp}：` : c.l.length > 1 && !x.sp ? '- ' : '') + x.t) }));
      if (rows.every((r) => r.id === rows[0].id)) return `<p t="${t}" d="${d}" p="${rows[0].id}">${rows.map((r) => r.t).join('\n')}</p>`;
      return `<p t="${t}" d="${d}">${rows.map((r, i) => `<s p="${r.id}">${i ? `${Z}\n` : ''}${r.t}</s>${i ? '' : Z}`).join('')}</p>`;
    });
    return `<?xml version="1.0" encoding="utf-8"?>\n<timedtext format="3">\n<head>\n${pens.join('\n')}\n</head>\n<body>\n${body.join('\n')}\n</body>\n</timedtext>\n`;
  }

  const EXT = ['srt', 'vtt', 'ass', 'ssa', 'sbv', 'sub', 'smi', 'sami', 'lrc', 'ttml', 'dfxp', 'xml', 'ytt', 'srv1', 'srv2', 'srv3', 'json', 'json3', 'txt'];
  Object.assign(SZ, { decode, parse, toSrt, toVtt, toYtt, stamp, EXT });
  if (typeof module !== 'undefined') module.exports = SZ;
})();
