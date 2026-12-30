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

// 設定頁狀態資訊
const $ = id => document.getElementById(id);
const standalone = window.navigator.standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches;
$('display-mode').textContent = standalone ? '主畫面 app(standalone)' : '瀏覽器分頁';

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .then(() => navigator.serviceWorker.ready)
    .then(() => { $('sw-status').textContent = '已啟用,可離線使用'; })
    .catch(err => { $('sw-status').textContent = '啟用失敗:' + err.message; });

  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data && e.data.version) $('app-version').textContent = e.data.version;
  });
  navigator.serviceWorker.ready.then(reg => {
    (navigator.serviceWorker.controller || reg.active)?.postMessage('getVersion');
  });
} else {
  $('sw-status').textContent = '此瀏覽器不支援';
}

// 動態載入:即使資料庫或介面載入失敗,分頁切換仍然正常
Promise.all([import('./db.js'), import('./ui.js'), import('./calc.js')]).then(async ([store, ui, calc]) => {
  try {
    const p = await store.init();
    $('db-status').textContent = '正常(schema v' + store.SCHEMA_VERSION + ')';
    $('persist-status').textContent = !p.supported ? '此瀏覽器不支援'
      : p.persisted ? '已授予(較不易被系統清除)' : '未授予(請定期備份)';
  } catch (err) {
    $('db-status').textContent = '失敗:' + err.message;
    return;
  }
  let created = 0;
  try { created = await store.generateRecurring(calc.todayStr()); } catch (err) { console.error(err); }
  await ui.start(created);
  try {
    const stocks = await import('./stocks.js');
    await stocks.start();
  } catch (err) {
    $('st-body').textContent = '股票功能載入失敗:' + err.message;
  }
}).catch(err => {
  $('db-status').textContent = '載入失敗:' + err.message;
});
