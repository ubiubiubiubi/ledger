// 資料層:Dexie 由 index.html 以 <script> 載入,提供全域 Dexie
const Dexie = window.Dexie;
if (!Dexie) throw new Error('找不到 Dexie,請確認 dexie.min.js 已上載');

export const SCHEMA_VERSION = 1;
export const db = new Dexie('ledger-db');

// 只列出需要查詢/排序嘅欄位;其他欄位照樣可以儲存
db.version(1).stores({
  accounts:     '++id, name, type',
  categories:   '++id, type, name',
  transactions: '++id, date, type, categoryId, accountId',
  stock_trades: '++id, date, symbol, accountId',
  dividends:    '++id, date, symbol',
  prices:       'symbol',   // 主鍵為股票代號
  settings:     'key'       // 主鍵為設定名稱
});

const TABLES = ['accounts', 'categories', 'transactions', 'stock_trades', 'dividends', 'prices', 'settings'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function table(name) {
  if (!TABLES.includes(name)) throw new Error('未知資料表:' + name);
  return db.table(name);
}

// 基本驗證(第 3、4 階段會加強)
function validate(name, o) {
  if (name === 'transactions') {
    if (!DATE_RE.test(o.date)) throw new Error('日期格式須為 YYYY-MM-DD');
    if (!Number.isInteger(o.amount) || o.amount <= 0) throw new Error('金額須為大於 0 嘅整數(單位:分)');
    if (!['expense', 'income', 'transfer'].includes(o.type)) throw new Error('交易類型不正確');
  }
  if (name === 'stock_trades') {
    if (!DATE_RE.test(o.date)) throw new Error('日期格式須為 YYYY-MM-DD');
    if (!(o.shares > 0)) throw new Error('股數須大於 0');
    if (!['buy', 'sell'].includes(o.side)) throw new Error('買/賣類型不正確');
  }
}

export const add    = (name, obj)          => { validate(name, obj); return table(name).add(obj); };
export const get    = (name, id)           => table(name).get(id);
export const list   = (name)               => table(name).toArray();
export const count  = (name)               => table(name).count();
export const update = async (name, id, changes) => {
  const old = await table(name).get(id);
  if (!old) throw new Error('找不到記錄');
  validate(name, { ...old, ...changes });
  return table(name).update(id, changes);
};
export const remove = (name, id)           => table(name).delete(id);

export async function getSetting(key, fallback) {
  const r = await db.settings.get(key);
  return r ? r.value : fallback;
}
export const setSetting = (key, value) => db.settings.put({ key, value });

// 只喺未有設定時寫入預設值
async function initDefaults() {
  if ((await db.settings.get('baseCurrency')) === undefined) await setSetting('baseCurrency', 'HKD');
  if ((await db.settings.get('costMethod')) === undefined) await setSetting('costMethod', 'average');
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