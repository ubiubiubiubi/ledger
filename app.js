// 分頁切換
const tabs = document.querySelectorAll('.tab');
const views = document.querySelectorAll('.view');
tabs.forEach(tab => {
  tab.addEventListener('click', () => {
    tabs.forEach(t => t.classList.toggle('active', t === tab));
    views.forEach(v => v.classList.toggle('active', v.id === tab.dataset.view));
    document.getElementById('views').scrollTop = 0;
  });
});

// 以下為驗證用資訊(設定頁)
const $ = id => document.getElementById(id);
const standalone = window.navigator.standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches;
$('display-mode').textContent = standalone ? '主畫面 app(standalone)' : '瀏覽器分頁';

if ('serviceWorker' in navigator) {
  // updateViaCache:'none' 令瀏覽器每次都檢查最新 sw.js
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .then(() => navigator.serviceWorker.ready)
    .then(() => { $('sw-status').textContent = '已啟用,可離線使用'; })
    .catch(err => { $('sw-status').textContent = '啟用失敗:' + err.message; });

  // 向 service worker 查詢目前版本
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data && e.data.version) $('app-version').textContent = e.data.version;
  });
  navigator.serviceWorker.ready.then(reg => {
    (navigator.serviceWorker.controller || reg.active)?.postMessage('getVersion');
  });
} else {
  $('sw-status').textContent = '此瀏覽器不支援';
}