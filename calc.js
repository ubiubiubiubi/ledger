// 純函數:日期、金額、匯總、固定開支到期計算、圓餅圖角度(不碰資料庫,方便測試)
export const pad = n => String(n).padStart(2, '0');

export function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export const monthOf = dateStr => dateStr.slice(0, 7);

export function lastDayOfMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

// ym 為 'YYYY-MM',n 可為負數
export function addMonth(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}

// 文字金額 -> 整數「分」;格式不正確返回 null
export function parseCents(s) {
  const t = String(s).replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [i, f = ''] = t.split('.');
  return Number(i) * 100 + Number((f + '00').slice(0, 2));
}

export function formatMoney(cents) {
  return (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// 外幣(分) × 匯率 = HKD(分),四捨五入
export const hkdFromOrig = (origCents, rate) => Math.round(origCents * rate);

export function totals(txs) {
  let income = 0, expense = 0;
  for (const t of txs) {
    if (t.type === 'income') income += t.amount;
    else if (t.type === 'expense') expense += t.amount;
  }
  return { income, expense, balance: income - expense };
}

// 按分類加總,由大到細排序
export function sumByCategory(txs, type) {
  const m = new Map();
  for (const t of txs) if (t.type === type) m.set(t.categoryId, (m.get(t.categoryId) || 0) + t.amount);
  return [...m].map(([categoryId, total]) => ({ categoryId, total })).sort((a, b) => b.total - a.total);
}

// 全年 12 個月嘅收入/支出
export function monthlyTotals(txs, year) {
  const rows = Array.from({ length: 12 }, (_, i) => ({ month: `${year}-${pad(i + 1)}`, income: 0, expense: 0 }));
  for (const t of txs) {
    const i = Number(t.date.slice(5, 7)) - 1;
    if (!t.date.startsWith(year) || !rows[i]) continue;
    if (t.type === 'income') rows[i].income += t.amount;
    else rows[i].expense += t.amount;
  }
  return rows;
}

// 固定開支:列出已到期但未加入嘅月份。
// 該月冇指定日子(例如 31 號)就用該月最後一日;未到日子嘅月份唔加入。
export function dueMonths(t, today) {
  const cur = monthOf(today);
  let m = t.lastGenerated ? addMonth(t.lastGenerated, 1) : t.startMonth;
  const out = [];
  let guard = 0;
  while (m <= cur && guard++ < 600) {
    const date = `${m}-${pad(Math.min(t.day, lastDayOfMonth(m)))}`;
    if (date > today) break;
    out.push({ month: m, date });
    m = addMonth(m, 1);
  }
  return out;
}

// 圓餅圖:由數值計算每個扇形嘅起止弧度(0 至 2π)
export function pieSegments(values) {
  const total = values.reduce((a, b) => a + b, 0);
  let acc = 0;
  return values.map(v => {
    const start = (acc / total) * 2 * Math.PI;
    acc += v;
    return { start, end: (acc / total) * 2 * Math.PI, fraction: v / total };
  });
}

/* ===== 第 4 階段:股票(金額一律以 USD「分」計,可有小數,只喺顯示時四捨五入) ===== */
const EPS = 1e-9;

// 正數(最多 dp 位小數)文字 -> number;格式不正確返回 null
export function parseDecimal(s, dp) {
  const t = String(s).replace(/,/g, '').trim();
  if (!new RegExp('^\\d+(\\.\\d{1,' + dp + '})?$').test(t)) return null;
  return Number(t);
}
export const formatPrice = p => p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
export const formatShares = s => Number(s.toFixed(6)).toString();

// 同日:先買後賣;再按 id
export function sortTrades(trades) {
  return [...trades].sort((a, b) =>
    a.date.localeCompare(b.date) ||
    (a.side === b.side ? 0 : a.side === 'buy' ? -1 : 1) ||
    (a.id ?? 0) - (b.id ?? 0));
}

// 計算持倉、成本、已實現損益。method:'average'(平均成本)或 'fifo'
// 買入成本 = 股數 × 單價 + 手續費;賣出收入 = 股數 × 單價 − 手續費
export function computeStock(trades, method = 'average') {
  const positions = new Map(), perSell = new Map(), realizedByYear = {};
  let error = null;
  for (const t of sortTrades(trades)) {
    let p = positions.get(t.symbol);
    if (!p) { p = { symbol: t.symbol, shares: 0, cost: 0, realized: 0, lots: [] }; positions.set(t.symbol, p); }
    const gross = t.shares * t.price * 100;
    if (t.side === 'buy') {
      const cost = gross + t.fee;
      p.shares += t.shares;
      p.cost += cost;
      if (method === 'fifo') p.lots.push({ shares: t.shares, cost });
      continue;
    }
    if (t.shares > p.shares + EPS) { error = { id: t.id, symbol: t.symbol, date: t.date, held: p.shares }; break; }
    let removed = 0;
    if (method === 'fifo') {
      let rem = t.shares;
      while (rem > EPS && p.lots.length) {
        const lot = p.lots[0];
        const take = Math.min(lot.shares, rem);
        const part = take >= lot.shares - EPS ? lot.cost : (lot.cost * take) / lot.shares;
        removed += part; lot.shares -= take; lot.cost -= part; rem -= take;
        if (lot.shares <= EPS) p.lots.shift();
      }
    } else {
      removed = t.shares >= p.shares - EPS ? p.cost : (p.cost * t.shares) / p.shares;
    }
    p.shares -= t.shares;
    p.cost -= removed;
    if (p.shares <= EPS) { p.shares = 0; p.cost = 0; p.lots = []; }
    const realized = gross - t.fee - removed;
    p.realized += realized;
    perSell.set(t.id, { proceeds: gross - t.fee, cost: removed, realized });
    const y = t.date.slice(0, 4);
    realizedByYear[y] = (realizedByYear[y] || 0) + realized;
  }
  return { positions, perSell, realizedByYear, error };
}

// 檢查整份買賣紀錄有冇賣出超過持有量;冇問題返回 null
export function validateTrades(list, method) {
  const r = computeStock(list, method);
  return r.error
    ? `${r.error.symbol} 喺 ${r.error.date} 賣出股數超過持有量(當時持有 ${formatShares(r.error.held)} 股)`
    : null;
}

// 股息實收(分) = 股息 − 預扣稅
export const dividendNet = d => d.amount - (d.tax || 0);
export function dividendsByYear(divs) {
  const o = {};
  for (const d of divs) o[d.date.slice(0, 4)] = (o[d.date.slice(0, 4)] || 0) + dividendNet(d);
  return o;
}
