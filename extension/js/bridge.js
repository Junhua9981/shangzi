// 這支在 YouTube 自己的環境裡執行，只做一件事：請它的播放器跳到某個時間。
// 直接改 video.currentTime 的話，暫停時播放器不會去載那個位置的畫面，會卡住。
document.addEventListener('shangzi:seek', (e) => {
  const player = document.querySelector('#movie_player');
  if (typeof e.detail !== 'number' || typeof player?.seekTo !== 'function') return;
  player.seekTo(e.detail, true);
  e.preventDefault(); // 告訴另一邊：已經跳了
});
