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

// ===== 第 2 階段新增 =====
// 用動態 import,即使資料庫載入失敗,分頁切換仍然正常
const TEST_TAG = '[測試]';
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const money = cents => (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

import('./db.js').then(async store => {
  try {
    const p = await store.init();
    $('db-status').textContent = '正常(schema v' + store.SCHEMA_VERSION + ')';
    $('persist-status').textContent = !p.supported ? '此瀏覽器不支援'
      : p.persisted ? '已授予(較不易被系統清除)' : '未授予(請定期備份)';
  } catch (err) {
    $('db-status').textContent = '失敗:' + err.message;
    return;
  }

  const out = msg => { $('t-out').textContent = msg; };
  const testTx = async () => (await store.list('transactions')).filter(t => t.note === TEST_TAG);
  const counts = async () => {
    const names = ['accounts', 'categories', 'transactions', 'stock_trades', 'dividends', 'prices', 'settings'];
    const rows = await Promise.all(names.map(async n => n + ': ' + await store.count(n)));
    return rows.join('\n');
  };

  async function run(fn) {
    try { await fn(); } catch (err) { out('錯誤:' + err.message); }
  }

  $('t-add').addEventListener('click', () => run(async () => {
    let acc = (await store.list('accounts')).find(a => a.name === TEST_TAG + '帳戶');
    const accountId = acc ? acc.id : await store.add('accounts',
      { name: TEST_TAG + '帳戶', type: 'cash', currency: 'HKD', openingBalance: 0 });
    const id = await store.add('transactions', {
      date: today(), amount: 12345, currency: 'HKD', type: 'expense',
      categoryId: null, accountId, note: TEST_TAG
    });
    out('已新增測試交易 #' + id + '(123.45 元)\n\n' + await counts());
  }));

  $('t-edit').addEventListener('click', () => run(async () => {
    const all = await testTx();
    if (!all.length) return out('冇測試記錄,請先新增');
    const last = all[all.length - 1];
    await store.update('transactions', last.id, { amount: last.amount + 100 });
    out('已將 #' + last.id + ' 加 1.00 元,現為 ' + money(last.amount + 100) + ' 元');
  }));

  $('t-list').addEventListener('click', () => run(async () => {
    const all = await testTx();
    const lines = all.map(t => '#' + t.id + '  ' + t.date + '  ' + money(t.amount) + ' ' + t.currency);
    out((lines.length ? lines.join('\n') : '冇測試記錄') + '\n\n' + await counts());
  }));

  $('t-del').addEventListener('click', () => run(async () => {
    for (const t of await testTx()) await store.remove('transactions', t.id);
    for (const a of (await store.list('accounts')).filter(a => a.name === TEST_TAG + '帳戶')) {
      await store.remove('accounts', a.id);
    }
    out('已刪除全部測試記錄\n\n' + await counts());
  }));
}).catch(err => {
  $('db-status').textContent = '載入失敗:' + err.message;
});