// 資料層:Dexie 由 index.html 以 <script> 載入,提供全域 Dexie
import { dueMonths } from './calc.js';

const Dexie = window.Dexie;
if (!Dexie) throw new Error('找不到 Dexie,請確認 dexie.min.js 已上載');

export const SCHEMA_VERSION = 2;
export const db = new Dexie('ledger-db');

// v1:第 2 階段(保留,Dexie 升級需要)
db.version(1).stores({
  accounts:     '++id, name, type',
  categories:   '++id, type, name',
  transactions: '++id, date, type, categoryId, accountId',
  stock_trades: '++id, date, symbol, accountId',
  dividends:    '++id, date, symbol',
  prices:       'symbol',
  settings:     'key'
});

// v2:取消帳戶;新增 deposits(存入資金)、recurring(固定開支);清走第 2 階段測試記錄
db.version(2).stores({
  accounts:     null,
  categories:   '++id, type, name',
  transactions: '++id, date, type, categoryId, recurringId',
  stock_trades: '++id, date, symbol',
  dividends:    '++id, date, symbol',
  prices:       'symbol',
  settings:     'key',
  deposits:     '++id, date',
  recurring:    '++id, categoryId'
}).upgrade(tx => tx.table('transactions').filter(t => t.note === '[測試]').delete());

const TABLES = ['categories', 'transactions', 'stock_trades', 'dividends', 'prices', 'settings', 'deposits', 'recurring'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function table(name) {
  if (!TABLES.includes(name)) throw new Error('未知資料表:' + name);
  return db.table(name);
}

// 基本驗證
function validate(name, o) {
  if (name === 'transactions') {
    if (!DATE_RE.test(o.date)) throw new Error('日期格式須為 YYYY-MM-DD');
    if (!Number.isInteger(o.amount) || o.amount <= 0) throw new Error('金額須大於 0');
    if (!['expense', 'income'].includes(o.type)) throw new Error('類型不正確');
    if (!Number.isInteger(o.categoryId)) throw new Error('請揀分類');
    if (o.currency && o.currency !== 'HKD') {
      if (!Number.isInteger(o.origAmount) || o.origAmount <= 0) throw new Error('外幣金額不正確');
      if (!(o.rate > 0)) throw new Error('匯率須大於 0');
    }
  }
  if (name === 'stock_trades') {
    if (!DATE_RE.test(o.date)) throw new Error('日期格式須為 YYYY-MM-DD');
    if (!/^[A-Z0-9.\-]{1,12}$/.test(o.symbol || '')) throw new Error('股票代號格式不正確(只可用英文字母、數字、. 或 -)');
    if (!(o.shares > 0)) throw new Error('股數須大於 0');
    if (!(o.price > 0)) throw new Error('單價須大於 0');
    if (!Number.isInteger(o.fee) || o.fee < 0) throw new Error('手續費不正確');
    if (!['buy', 'sell'].includes(o.side)) throw new Error('買/賣類型不正確');
  }
  if (name === 'dividends') {
    if (!DATE_RE.test(o.date)) throw new Error('日期格式須為 YYYY-MM-DD');
    if (!/^[A-Z0-9.\-]{1,12}$/.test(o.symbol || '')) throw new Error('股票代號格式不正確');
    if (!Number.isInteger(o.amount) || o.amount <= 0) throw new Error('股息金額須大於 0');
    if (!Number.isInteger(o.tax) || o.tax < 0 || o.tax > o.amount) throw new Error('預扣稅不正確(不可大於股息)');
  }
  if (name === 'deposits') {
    if (!DATE_RE.test(o.date)) throw new Error('日期格式須為 YYYY-MM-DD');
    if (!Number.isInteger(o.amount) || o.amount <= 0) throw new Error('金額須大於 0');
    if (!['deposit', 'withdraw'].includes(o.kind)) throw new Error('類型不正確');
  }
  if (name === 'prices') {
    if (!o.symbol) throw new Error('缺少股票代號');
    if (!(o.price > 0)) throw new Error('股價須大於 0');
  }
  if (name === 'recurring') {
    if (!o.name || !o.name.trim()) throw new Error('請輸入名稱');
    if (!Number.isInteger(o.amount) || o.amount <= 0) throw new Error('金額須大於 0');
    if (!Number.isInteger(o.day) || o.day < 1 || o.day > 31) throw new Error('日子須為 1 至 31');
    if (!Number.isInteger(o.categoryId)) throw new Error('請揀分類');
  }
  if (name === 'categories') {
    if (!o.name || !o.name.trim()) throw new Error('請輸入分類名稱');
  }
}

export const add    = (name, obj) => { validate(name, obj); return table(name).add(obj); };
export const get    = (name, id)  => table(name).get(id);
export const put    = (name, obj) => { validate(name, obj); return table(name).put(obj); };
export const list   = (name)      => table(name).toArray();
export const count  = (name)      => table(name).count();
export const update = async (name, id, changes) => {
  const old = await table(name).get(id);
  if (!old) throw new Error('找不到記錄');
  validate(name, { ...old, ...changes });
  return table(name).update(id, changes);
};
export const remove = (name, id) => table(name).delete(id);

export async function getSetting(key, fallback) {
  const r = await db.settings.get(key);
  return r ? r.value : fallback;
}
export const setSetting = (key, value) => db.settings.put({ key, value });

// 預設分類:只喺第一次執行時寫入;之後你刪除或改名都唔會被還原
const DEFAULT_CATEGORIES = [
  ...['家用', '餐飲', '訂閱/服務', 'Octopus', '日用品', '保養', '醫療', '購物', '娛樂', 'Bear', '節日', '旅行']
    .map(name => ({ name, type: 'expense', hidden: false })),
  ...['薪金', '其他'].map(name => ({ name, type: 'income', hidden: false }))
];

async function initDefaults() {
  if ((await db.settings.get('baseCurrency')) === undefined) await setSetting('baseCurrency', 'HKD');
  if ((await db.settings.get('costMethod')) === undefined) await setSetting('costMethod', 'average');
  await db.transaction('rw', db.categories, db.settings, async () => {
    if ((await db.settings.get('categoriesSeeded')) === undefined) {
      await db.categories.bulkAdd(DEFAULT_CATEGORIES);
      await db.settings.put({ key: 'categoriesSeeded', value: true });
    }
  });
}

// 已有記錄(或固定開支)用緊嘅分類只會隱藏;冇記錄先真正刪除
export async function removeCategory(id) {
  const used = (await db.transactions.where('categoryId').equals(id).count())
             + (await db.recurring.where('categoryId').equals(id).count());
  if (used) { await db.categories.update(id, { hidden: true }); return 'hidden'; }
  await db.categories.delete(id);
  return 'deleted';
}

// 自動加入已到期嘅固定開支(包括你一段時間冇開 app 而錯過嘅月份)
export async function generateRecurring(today) {
  let created = 0;
  await db.transaction('rw', db.transactions, db.recurring, async () => {
    for (const t of await db.recurring.toArray()) {
      if (!t.active) continue;
      let last = t.lastGenerated ?? null;
      for (const d of dueMonths(t, today)) {
        await db.transactions.add({
          date: d.date, amount: t.amount, currency: 'HKD', type: 'expense',
          categoryId: t.categoryId, note: t.name, recurringId: t.id, recurringMonth: d.month
        });
        last = d.month;
        created++;
      }
      if (last !== (t.lastGenerated ?? null)) await db.recurring.update(t.id, { lastGenerated: last });
    }
  });
  return created;
}

// 由暫停恢復:暫停期間嘅月份唔會補入;本月若已加入過就唔會重複
export async function resumeRecurring(id, today) {
  const cur = today.slice(0, 7);
  const t = await db.recurring.get(id);
  const done = (await db.transactions.where('recurringId').equals(id).toArray())
    .some(x => x.recurringMonth === cur);
  const [y, m] = cur.split('-').map(Number);
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  await db.recurring.update(id, { active: true, lastGenerated: done ? cur : prev, startMonth: t.startMonth });
}

export async function requestPersist() {
  if (!navigator.storage || !navigator.storage.persist) return { supported: false, persisted: false };
  let persisted = await navigator.storage.persisted();
  if (!persisted) persisted = await navigator.storage.persist();
  return { supported: true, persisted };
}

export async function init() {
  await db.open();
  await initDefaults();
  return requestPersist();
}
