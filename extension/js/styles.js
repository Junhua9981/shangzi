// 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
// SPDX-License-Identifier: Apache-2.0
// 樣式表都放在 shadow root 裡，不會跟 YouTube 互相影響
(() => {
  const SZ = (globalThis.SZ ||= {});
  const ROUND = `"Shangzi Huninn","Huninn","jf open 粉圓",`;
  const SANS = `"Noto Sans TC","Noto Sans CJK TC","PingFang TC","Microsoft JhengHei UI","Microsoft JhengHei",sans-serif`;
  const SERIF = `"Noto Serif TC","Noto Serif CJK TC","Songti TC","PMingLiU","MingLiU",serif`;

  SZ.PRESETS = {
    variety: { label: '綜藝', font: ROUND + SANS },
    strip: { label: '字卡', font: ROUND + SANS },
    clean: { label: '簡潔', font: SANS },
    film: { label: '電影', font: SERIF },
  };
  SZ.FONTS = { '': '跟著樣式', round: '粉圓', sans: '黑體', serif: '明體' };
  SZ.fontStack = (prefs) =>
    ({ round: ROUND + SANS, sans: SANS, serif: SERIF })[prefs.font] ||
    (prefs.font ? `"${prefs.font.replace(/["\\]/g, '')}",${SANS}` : SZ.PRESETS[prefs.preset].font);

  // 字幕本體：播放器上、樣式頁的預覽共用
  SZ.LINE_CSS = `
.line{--ink:#161b40;--deep:oklch(from var(--c) calc(l*.68) calc(c*1.12) h);display:flex;align-items:center;justify-content:center;gap:.34em;max-width:100%;color:#fff;line-height:1.28;text-align:center}
.line.anon{--deep:#3c4574}
.tx{position:relative;min-width:0;white-space:pre-line;overflow-wrap:anywhere;text-wrap:balance}
.f{position:relative}
.tag{position:relative;flex:none;align-self:center;color:var(--ink);background:var(--c);line-height:1.2;white-space:nowrap;max-width:9em;overflow:hidden;text-overflow:ellipsis}
/* 描邊用 SVG 畫：轉角是圓的，不會像 text-stroke 那樣長出尖刺 */
svg.o{position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none}
svg.o text{fill:none;stroke-linejoin:round;stroke-linecap:round;white-space:pre}
svg.o .k2{display:none}

.variety .tx{letter-spacing:.035em}
.variety .tx .f{-webkit-text-stroke:.028em #fff}
.variety svg.o .k1{stroke:var(--ink);stroke-width:.33em}
.variety svg.o .k2{display:inline;stroke:var(--deep);stroke-width:.21em}
.variety .tag{font-size:.58em;padding:.2em .72em .18em;clip-path:polygon(.42em 0,100% 0,calc(100% - .42em) 100%,0 100%)}

.strip .line{gap:0;align-items:stretch;font-size:.92em}
.strip .tx{background:rgb(18 23 56/.9);padding:.2em .62em .22em;border-left:.2em solid var(--c)}
.strip .line.anon .tx{border-left-color:transparent;padding-left:.42em}
.strip .tag{align-self:stretch;display:flex;align-items:center;font-size:.66em;padding:0 .7em}
.strip .tag+.tx{border-left:0}

.clean .line{align-items:baseline;gap:.42em;color:oklch(from var(--c) .93 .06 h);font-weight:600}
.clean .line.anon{color:#fff}
.clean svg.o{filter:drop-shadow(0 .04em .12em rgb(8 10 28/.6))}
.clean svg.o .k1{stroke:rgb(14 17 44/.94);stroke-width:.15em}
.clean .tag{align-self:auto;background:none;overflow:visible;color:oklch(from var(--c) max(l,.74) c h);font-size:.74em;font-weight:700}

.film .line{align-items:baseline;gap:.1em;color:#fbf7ea;font-weight:700;letter-spacing:.05em}
.film svg.o{filter:drop-shadow(0 .04em .12em rgb(0 0 0/.7))}
.film svg.o .k1{stroke:rgb(0 0 0/.9);stroke-width:.12em}
.film .tag{align-self:auto;background:none;color:oklch(from var(--c) max(l,.76) c h);font-size:.86em;overflow:visible}
`;

  SZ.OVERLAY_CSS = `
:host{all:initial;display:block;position:absolute;inset:0;z-index:36;pointer-events:none;container-type:size}
.stage{position:absolute;left:6%;right:6%;bottom:calc(100% - var(--y)*1%);display:flex;flex-direction:column;align-items:center;gap:.16em;font-size:calc(var(--size)*1cqh);font-weight:400;transition:transform .16s ease-out}
.stage.lift{transform:translateY(calc(-1*var(--lift,0px)))}
.stage.drag{transition:none}
.stage.small{font-size:max(calc(var(--size)*1cqh),calc(var(--size)*3.3px))} /* 小視窗裡字不能跟著縮到看不見 */
.stage .line{pointer-events:auto;cursor:grab;touch-action:none}
.stage.drag .line{cursor:grabbing}
.drop{position:absolute;inset:0;display:none;place-items:center;background:rgba(0,0,0,.72);color:#fff;font:500 clamp(18px,4.500cqh,28px)/1.4 ${SANS};text-align:center}
.drop.on{display:grid}
.drop b{display:block;font-weight:500}
.drop small{display:block;margin-top:.5em;font-size:.6em;font-weight:400;color:#ccc}
@media (prefers-reduced-motion:reduce){.stage{transition:none}}
${SZ.LINE_CSS}`;

  const UI = `"Roboto","Noto Sans TC","PingFang TC","Microsoft JhengHei UI","Microsoft JhengHei",Arial,sans-serif`;
  // 顏色直接用 YouTube 頁面上的變數，它改版或換深色時會跟著變；逗號後面是它沒定義時的值
  const THEME = `
  --bg:var(--yt-spec-base-background,#fff);--ink:var(--yt-spec-text-primary,#0f0f0f);--mute:var(--yt-spec-text-secondary,#606060);
  --rule:var(--yt-spec-10-percent-layer,rgba(0,0,0,.1));--fill:rgba(0,0,0,.05);--fill-h:rgba(0,0,0,.1);--ink-inv:var(--yt-spec-text-primary-inverse,#fff);
  --blue:var(--yt-spec-call-to-action,#065fd4);--blue-bg:var(--yt-spec-suggested-action,#def1ff);--menu:var(--yt-spec-menu-background,#fff);--red:#f03;--name-l:.5;
  color:var(--ink);font:400 14px/20px ${UI};-webkit-font-smoothing:antialiased`;
  const DARK = `
  --bg:var(--yt-spec-base-background,#0f0f0f);--ink:var(--yt-spec-text-primary,#f1f1f1);--mute:var(--yt-spec-text-secondary,#aaa);
  --rule:var(--yt-spec-10-percent-layer,rgba(255,255,255,.2));--fill:rgba(255,255,255,.1);--fill-h:rgba(255,255,255,.2);--ink-inv:var(--yt-spec-text-primary-inverse,#0f0f0f);
  --blue:var(--yt-spec-call-to-action,#3ea6ff);--blue-bg:var(--yt-spec-suggested-action,#263850);--menu:var(--yt-spec-menu-background,#282828);--name-l:.8;color-scheme:dark`;

  SZ.PANEL_CSS = `
:host{all:initial;display:block;margin-bottom:16px;${THEME}}
:host([data-theme=dark]){${DARK}}
*{box-sizing:border-box}
[hidden]{display:none!important}
button,input,select,textarea{font:inherit;color:inherit;margin:0}
button{border:0;background:none;padding:0;cursor:pointer;text-align:inherit}
:focus-visible{outline:2px solid var(--ink);outline-offset:1px}
.panel{background:var(--bg);border:1px solid var(--rule);border-radius:12px;overflow:hidden;position:relative}
.panel.over::after{content:"放開就載入字幕";position:absolute;inset:0;z-index:9;display:grid;place-items:center;font-size:18px;font-weight:500;background:color-mix(in srgb,var(--bg) 90%,transparent)}

header{display:flex;align-items:center;gap:4px;padding:8px 8px 4px 16px;min-height:52px}
.head-t{flex:1;min-width:0}
.brand{font-size:20px;line-height:28px;font-weight:700}
.file{color:var(--mute);font-size:12px;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.x{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;flex:none}
.x:hover{background:var(--fill-h)}
.x[aria-pressed=true]{color:var(--blue)}
.sw{position:relative;width:52px;height:40px;flex:none;border-radius:20px}
.sw::before{content:"";position:absolute;left:8px;right:8px;top:13px;height:14px;border-radius:7px;background:var(--mute);opacity:.4}
.sw::after{content:"";position:absolute;left:8px;top:10px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.4);transition:transform .12s,background .12s}
.sw[aria-checked=true]::before{background:var(--blue);opacity:.5}
.sw[aria-checked=true]::after{transform:translateX(16px);background:var(--blue)}

.empty{padding:4px 16px 20px;text-align:center}
.empty .zone{padding:32px 12px 24px;border-radius:12px;background:var(--fill)}
.empty p{margin:0}
.empty .big{font-size:16px;line-height:22px;font-weight:500}
.empty .hint{color:var(--mute);font-size:12px;line-height:18px;margin-top:12px}
.btn{display:inline-flex;align-items:center;justify-content:center;height:36px;padding:0 16px;border-radius:18px;font-weight:500;background:var(--ink);color:var(--ink-inv);white-space:nowrap}
.btn:hover{background:color-mix(in srgb,var(--ink) 85%,var(--bg))}
.btn.plain{background:var(--fill);color:var(--ink)}
.btn.plain:hover{background:var(--fill-h)}
.empty .btn{margin-top:16px}

nav,.seg{display:flex;flex-wrap:wrap;gap:8px}
nav{padding:4px 16px 12px}
nav button,.seg button{height:32px;padding:0 12px;border-radius:8px;font-weight:500;background:var(--fill)}
nav button:hover,.seg button:hover{background:var(--fill-h)}
nav button[aria-selected=true],nav button[aria-selected=true]:hover,.seg button[aria-pressed=true],.seg button[aria-pressed=true]:hover{background:var(--ink);color:var(--ink-inv)}

/* 聲軌：一人一條，看得出誰在什麼時候講話 */
.lanes{position:relative;padding:6px 16px 12px}
.lane{display:grid;grid-template-columns:64px 1fr;align-items:center;height:18px}
.lane button{display:flex;align-items:center;gap:6px;width:100%;height:18px;font-size:12px;line-height:18px;border-radius:4px}
.lane i{flex:none;width:8px;height:8px;border-radius:50%;background:var(--c)}
.lane span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lane button:not(:disabled):hover span{text-decoration:underline;text-underline-offset:2px}
.lanes.solo .lane:not(.on){opacity:.4}
.track{position:absolute;left:80px;right:16px;top:6px;bottom:12px;cursor:pointer}
.track canvas{display:block;width:100%;height:100%}
.head{position:absolute;top:-2px;bottom:-2px;left:0;width:2px;margin-left:-1px;background:var(--red);pointer-events:none}
.head::before{content:"";position:absolute;left:-4px;top:-5px;width:10px;height:10px;border-radius:50%;background:var(--red)}
.tip{position:absolute;top:-6px;transform:translate(-50%,-100%);background:rgba(28,28,28,.92);color:#fff;font-size:12px;font-weight:500;line-height:1;padding:5px 7px;border-radius:4px;pointer-events:none;display:none}
.track:hover .tip{display:block}

.tools{display:flex;gap:12px;align-items:center;padding:0 16px 8px}
.tools .find{flex:1;min-width:0;display:flex;align-items:center;gap:8px;height:36px;border:1px solid var(--rule);border-radius:18px;padding:0 12px;color:var(--mute)}
.tools .find:focus-within{border-color:var(--blue);box-shadow:inset 0 0 0 1px var(--blue)}
.tools input{flex:1;min-width:0;border:0;background:none;outline:0;color:var(--ink)}
.tools input::placeholder{color:var(--mute)}
.tools output{color:var(--mute);font-size:12px;white-space:nowrap}

.list{position:relative;height:clamp(240px,calc(100vh - 286px - var(--lanes-h,0px)),620px);overflow:auto;overscroll-behavior:contain;padding:0 0 48px;border-top:1px solid var(--rule);scrollbar-width:thin;scrollbar-color:var(--fill-h) transparent}
.row{position:relative;display:grid;grid-template-columns:auto 1fr;column-gap:12px;margin:0 8px;padding:4px 8px;border-radius:12px;cursor:pointer}
.row .t{min-width:38px;height:18px;margin-top:1px;padding:0 4px;border-radius:4px;background:var(--blue-bg);color:var(--blue);font-size:12px;font-weight:500;line-height:18px;text-align:center;font-variant-numeric:tabular-nums}
.row .t:empty{visibility:hidden}
.row .b{min-width:0;white-space:pre-line;overflow-wrap:anywhere}
.row.turn{margin-top:8px}
.row .who{display:flex;align-items:center;gap:6px;width:fit-content;max-width:100%;color:oklch(from var(--c) var(--name-l) .13 h);font-size:12px;font-weight:500;line-height:18px}
.row .who::before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:var(--c)}
.row .who span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.row .who:hover span{text-decoration:underline;text-underline-offset:2px}
.row:hover{background:var(--fill)}
.row.now{background:var(--fill-h)}
.row .ops{position:absolute;right:4px;bottom:1px;display:flex;opacity:0}
.row .ed{width:28px;height:28px;display:grid;place-items:center;border-radius:50%;background:var(--menu)}
.row .ed:hover{background:color-mix(in srgb,var(--ink) 14%,var(--menu))}
.row:hover .ops,.row:focus-within .ops{opacity:1}
.row:focus-visible{outline-offset:-2px}
.row mark{background:color-mix(in srgb,#fc0 45%,transparent);color:inherit;border-radius:2px}
.back{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);box-shadow:0 4px 16px rgba(0,0,0,.3)}
.none{padding:32px 16px;text-align:center;color:var(--mute)}

.edit{padding:12px;margin:8px;background:var(--fill);border-radius:12px;cursor:auto}
.edit textarea{display:block;width:100%;resize:vertical;min-height:60px;background:var(--bg);border:1px solid var(--rule);border-radius:8px;padding:8px 10px}
.edit textarea:focus,.fontname:focus,.pop input[type=text]:focus,.fld input:focus{outline:0;border-color:var(--blue);box-shadow:inset 0 0 0 1px var(--blue)}
.fld{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin-top:8px;color:var(--mute);font-size:12px}
.fld select,.fld input[type=text]{height:28px;background:var(--bg);color:var(--ink);border:1px solid var(--rule);border-radius:8px;padding:0 8px;max-width:150px}
.fld select option{background:var(--menu);color:var(--ink)}
.fld input.tm{width:84px;font-variant-numeric:tabular-nums}
.fld.err{color:var(--red)}
.mini{height:28px;padding:0 10px;border-radius:14px;font-weight:500;background:var(--fill);color:var(--ink)}
.mini:hover{background:var(--fill-h)}
.acts{display:flex;gap:8px;margin-top:12px;align-items:center}
.acts .del{margin-left:auto}
.link{height:36px;padding:0 12px;border-radius:18px;font-weight:500;color:var(--mute)}
.link:hover{background:var(--fill-h);color:var(--ink)}

.pop{position:absolute;z-index:8;width:252px;background:var(--menu);border-radius:12px;padding:12px 0 8px;box-shadow:0 4px 32px rgba(0,0,0,.24)}
.pop .in{padding:0 12px}
.pop input[type=text]{width:100%;height:36px;background:var(--bg);border:1px solid var(--rule);border-radius:8px;padding:0 10px}
.pop .hint{color:var(--mute);font-size:12px;line-height:18px;margin:8px 0 0}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}
.chips button,.chips label{width:24px;height:24px;border-radius:50%;background:var(--c);display:grid;place-items:center;cursor:pointer;position:relative}
.chips [aria-pressed=true]{outline:2px solid var(--ink);outline-offset:2px}
.chips label{background:conic-gradient(#ff6b9a,#ffcb3d,#3fd08f,#4db5ff,#b08bff,#ff6b9a)}
.chips label input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer}
.menu{display:grid}
.menu button{height:36px;padding:0 16px;display:flex;align-items:center;gap:12px}
.menu button:hover,.menu button:focus-visible{background:var(--fill-h);outline:0}
.menu i{flex:none;width:10px;height:10px;border-radius:50%;background:var(--c)}
.menu kbd{margin-left:auto;font:inherit;font-size:12px;color:var(--mute)}
.pop.pickp{padding-top:8px}
.pop .menu.pick{max-height:404px;overflow:auto;margin-bottom:8px}

.page{padding:4px 16px 20px;display:grid;gap:20px}
.opt>.lab{display:flex;justify-content:space-between;margin-bottom:8px;font-weight:500}
.opt>.lab span+span{color:var(--mute);font-weight:400}
.presets{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.presets button{height:78px;border-radius:8px;overflow:hidden;position:relative;background:linear-gradient(170deg,#7d92b8 0%,#59679a 55%,#3c4370 100%);display:grid;place-items:center;padding-bottom:16px;font-size:21px}
.presets button::after{content:attr(data-n);position:absolute;left:6px;bottom:6px;padding:0 5px;font:500 12px/18px ${UI};background:rgba(0,0,0,.72);border-radius:4px;color:#fff}
.presets [aria-pressed=true]{outline:2px solid var(--ink);outline-offset:2px}
input[type=range]{appearance:none;width:100%;height:20px;display:block;background:none;cursor:pointer}
input[type=range]::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:linear-gradient(var(--ink),var(--ink)) 0/calc(var(--at,50)*1%) 100% no-repeat,var(--fill-h)}
input[type=range]::-webkit-slider-thumb{appearance:none;width:14px;height:14px;margin-top:-5px;border-radius:50%;background:var(--ink)}
.fontname{width:100%;height:36px;background:none;border:1px solid var(--rule);border-radius:8px;padding:0 12px;margin-top:8px}
.fontname::placeholder{color:var(--mute)}
.step{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.step output{min-width:80px;text-align:center}
.files{display:grid;margin:0 -8px}
.files button{border-radius:8px;padding:8px;display:grid}
.files button:hover{background:var(--fill-h)}
.files small{color:var(--mute);font-size:12px;line-height:18px}
.danger{justify-self:start;margin-left:-12px}

.toast{position:absolute;left:12px;right:12px;bottom:12px;z-index:7;min-height:48px;background:var(--ink);color:var(--ink-inv);border-radius:8px;padding:8px 8px 8px 16px;display:flex;gap:8px;align-items:center}
.toast span{flex:1}
.toast button{height:32px;padding:0 12px;border-radius:16px;font-weight:500;white-space:nowrap}
.toast button:hover{background:color-mix(in srgb,var(--ink-inv) 16%,transparent)}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
${SZ.LINE_CSS}`;

  // 子母視窗：平常只有影片和字幕，滑鼠移進來才有控制列
  SZ.PIP_CSS = `
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:#000;overflow:hidden}
body{color:#fff;font:500 12px/16px ${UI};user-select:none}
#view{position:fixed;inset:0}
#view video{position:absolute!important;inset:0!important;left:0!important;top:0!important;width:100%!important;height:100%!important;margin:0!important;transform:none!important;object-fit:contain!important}
#ad{position:absolute;left:8px;top:8px;padding:4px 8px;border-radius:4px;background:rgba(0,0,0,.7);display:none}
.ad #ad{display:block}
#bar{position:absolute;left:0;right:0;bottom:0;z-index:40;padding:24px 8px 2px;background:linear-gradient(transparent,rgba(0,0,0,.72));opacity:0;transition:opacity .15s;pointer-events:none}
.show #bar{opacity:1;pointer-events:auto}
.show.idle{cursor:none}
#seek{position:relative;height:14px;margin:0 4px;cursor:pointer;touch-action:none}
#seek::before,#seek i{content:"";position:absolute;left:0;top:5px;height:4px;border-radius:2px;background:rgba(255,255,255,.35);width:100%}
#seek i{background:#f03;width:0}
#seek i::after{content:"";position:absolute;right:-6px;top:-4px;width:12px;height:12px;border-radius:50%;background:#f03}
.ad #seek{pointer-events:none;opacity:.5}
#row{display:flex;align-items:center;height:36px}
#row button{display:grid;place-items:center;width:36px;height:36px;border:0;border-radius:50%;background:none;color:#fff;cursor:pointer;padding:0;position:relative}
#row button:hover{background:rgba(255,255,255,.16)}
#row button:focus-visible{outline:2px solid #fff;outline-offset:-2px}
#row button[aria-pressed=true]::after{content:"";position:absolute;left:10px;right:10px;bottom:4px;height:2px;border-radius:1px;background:#f03}
#time{flex:1;padding-left:4px;white-space:nowrap;overflow:hidden;font-variant-numeric:tabular-nums}
@media (max-width:260px){#time{visibility:hidden}}
@media (prefers-reduced-motion:reduce){#bar{transition:none}}`;

  // 影片搬去子母視窗時，原本的位置放這個
  SZ.AWAY_CSS = `
:host{all:initial;position:absolute;inset:0;z-index:35}
.sign{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:16px;background:#0f0f0f;color:#fff;font:400 16px/22px ${UI};text-align:center}
button{height:36px;padding:0 16px;border:0;border-radius:18px;background:#f1f1f1;color:#0f0f0f;font:500 14px/36px ${UI};cursor:pointer}
button:hover{background:#d9d9d9}
button:focus-visible{outline:2px solid #fff;outline-offset:2px}`;

  // 樣式表綁在建立它的視窗上，每個視窗各存一份
  const cache = new WeakMap();
  SZ.sheet = (css, win = window) => {
    if (!cache.has(win)) cache.set(win, new Map());
    const mine = cache.get(win);
    if (!mine.has(css)) {
      const s = new win.CSSStyleSheet();
      s.replaceSync(css);
      mine.set(css, s);
    }
    return mine.get(css);
  };
})();
