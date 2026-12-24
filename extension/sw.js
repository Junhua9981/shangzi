// 按工具列圖示：在影片頁打開面板；其他地方打開「我的字幕」
chrome.action.onClicked.addListener(async (tab) => {
  try {
    const r = await chrome.tabs.sendMessage(tab.id, { type: 'shangzi:toggle' });
    if (r?.ok) return;
  } catch {
    // 這個分頁沒有我們的程式
  }
  chrome.tabs.create({ url: chrome.runtime.getURL('library.html') });
});
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('library.html') });
});
