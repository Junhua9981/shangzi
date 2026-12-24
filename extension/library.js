// 上字 shangzi  Copyright 2026 Junhua9981  https://github.com/Junhua9981/shangzi
// SPDX-License-Identifier: Apache-2.0
const { h, castOf, store } = globalThis.SZ;
async function draw() {
  const all = await chrome.storage.local.get(null);
  const docs = Object.entries(all)
    .filter(([k]) => k.startsWith('doc:'))
    .map(([k, d]) => ({ key: k, vid: k.slice(4), ...d }))
    .sort((a, b) => b.at - a.at);
  document.getElementById('mine').hidden = !docs.length;
  document.getElementById('list').replaceChildren(
    ...docs.map((d) => {
      const cast = castOf(d.cues, all.prefs?.colors);
      return h(
        'li',
        {},
        h('a', { href: `https://www.youtube.com/watch?v=${encodeURIComponent(d.vid)}` }, d.title || d.vid),
        h('button', { onclick: (e) => remove(e.target, d) }, '刪除'),
        h('small', {}, `${d.file}，${d.cues.length} 句，${new Date(d.at).toLocaleDateString('zh-TW')} 載入`),
        cast.names.length ? h('div', { class: 'cast' }, cast.names.map((n) => h('span', { style: { '--c': cast.colors[n] } }, h('i', {}), n))) : null,
      );
    }),
  );
}
// 按兩次才真的刪
async function remove(btn, d) {
  if (btn.dataset.sure) {
    await store.del(d.key);
    return draw();
  }
  btn.dataset.sure = 1;
  btn.textContent = '真的要刪？';
  setTimeout(() => {
    delete btn.dataset.sure;
    btn.textContent = '刪除';
  }, 3500);
}
draw();
