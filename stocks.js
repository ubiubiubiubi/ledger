// 股票頁:持倉、交易、股息、存入資金;美元為主,港元顯示按 Frankfurter 最新 USD/HKD 匯率換算
import * as store from './db.js';
import * as calc from './calc.js';
import { toast, openSheet, closeSheet, esc, setSeg } from './ui.js';

const $ = id => document.getElementById(id);
const money = calc.formatMoney;
const st = {
  sub: 'holdings', cur: 'USD', fx: null,
  years: new Set(), knownYears: new Set(),
  months: new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
};
let trades = [], divs = [], deposits = [], prices = new Map(), method = 'average';

/* ---------- 資料同顯示輔助 ---------- */
async function load() {
  trades = await store.list('stock_trades');
  divs = await store.list('dividends');
  deposits = await store.list('deposits');
  prices = new Map((await store.list('prices')).map(p => [p.symbol, p]));
  method = await store.getSetting('costMethod', 'average');
  st.fx = await store.getSetting('fx_USDHKD', null);
}
async function reload() { await load(); render(); renderSettings(); }

const rate = () => (st.cur === 'HKD' && st.fx ? st.fx.rate : 1);
const m = v => money(Math.round(v * rate()));            // v 為 USD 分
const sg = v => (v >= 0 ? '+' : '') + m(v);
const cls = v => (v >= 0 ? 'inc' : 'exp');
const nowStr = () => {
  const d = new Date();
  return calc.todayStr(d) + ' ' + calc.pad(d.getHours()) + ':' + calc.pad(d.getMinutes());
};
function lastTradePrices() {
  const map = new Map();
  for (const t of calc.sortTrades(trades)) map.set(t.symbol, t.price);
  return map;
}
const kv = (label, val, c = '') => `<div class="kv"><span>${label}</span><b class="${c}">${val}</b></div>`;

/* ---------- 匯率 ---------- */
async function fetchJson(url) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(to); }
}
async function fetchFx() {
  let rate, date;
  try {
    const d = await fetchJson('https://api.frankfurter.dev/v2/rate/usd/hkd');
    rate = Number(d.rate); date = d.date;
  } catch {
    const d = await fetchJson('https://api.frankfurter.dev/v1/latest?base=USD&symbols=HKD');
    rate = Number(d.rates.HKD); date = d.date;
  }
  if (!(rate > 0)) throw new Error('匯率資料不正確');
  st.fx = { rate, date, fetchedAt: nowStr() };
  await store.setSetting('fx_USDHKD', st.fx);
}
async function refreshFx(silent) {
  try { await fetchFx(); render(); if (!silent) toast('匯率已更新'); }
  catch (e) { if (!silent) toast('匯率更新失敗:' + (e.message || '請檢查網絡')); }
}

/* ---------- 持倉 ---------- */
function holdingsHtml() {
  if (!trades.length && !divs.length) return '<p class="placeholder">未有記錄,按右下角 ＋ 新增買賣</p>';
  const res = calc.computeStock(trades, method);
  if (res.error) return `<div class="card err">買賣紀錄有問題:${esc(res.error.symbol)} 喺 ${res.error.date} 賣出超過持有量</div>`;
  const lastPx = lastTradePrices();
  let cost = 0, mv = 0, realized = 0;
  const rows = [];
  for (const p of [...res.positions.values()].sort((a, b) => a.symbol.localeCompare(b.symbol))) {
    realized += p.realized;
    if (p.shares <= 1e-9) continue;
    const pr = prices.get(p.symbol);
    const px = pr ? pr.price : lastPx.get(p.symbol);
    const tag = pr ? '更新於 ' + pr.updatedAt : '最後成交價';
    const value = p.shares * px * 100;
    const un = value - p.cost;
    cost += p.cost; mv += value;
    rows.push(`<div class="card hold" data-sym="${esc(p.symbol)}">
      <div class="hold-h"><b>${esc(p.symbol)}</b><span>${calc.formatShares(p.shares)} 股</span></div>
      ${kv('平均成本', calc.formatPrice((p.cost / p.shares / 100) * rate()))}
      ${kv('現價 <small>' + tag + '</small>', calc.formatPrice(px * rate()))}
      ${kv('成本', m(p.cost))}
      ${kv('市值', m(value))}
      ${kv('未實現損益', sg(un) + '(' + (un >= 0 ? '+' : '') + (p.cost > 0 ? (un / p.cost * 100).toFixed(2) : '0.00') + '%)', cls(un))}
      ${kv('此股已實現', sg(p.realized), cls(p.realized))}
      </div>`);
  }
  const unAll = mv - cost;
  const divNet = divs.reduce((a, d) => a + calc.dividendNet(d), 0);
  const total = realized + unAll + divNet;
  const unit = st.cur === 'HKD' ? `HKD(USD × ${rate().toFixed(4)})` : 'USD';
  const summary = `<div class="card"><div class="hint">單位:${unit} · 成本方法:${method === 'fifo' ? '先進先出' : '平均成本'}</div>
    ${kv('持倉成本', m(cost))}${kv('持倉市值', m(mv))}
    ${kv('未實現損益', sg(unAll), cls(unAll))}${kv('已實現損益(累計)', sg(realized), cls(realized))}
    ${kv('股息(實收)', sg(divNet), cls(divNet))}${kv('總回報', sg(total), cls(total))}</div>`;

  const dy = calc.dividendsByYear(divs);
  const years = [...new Set([...Object.keys(res.realizedByYear), ...Object.keys(dy)])].sort().reverse();
  const yearCard = years.length ? `<div class="card"><strong>按年統計</strong>
    <div class="kv"><span>年份</span><span>已實現 / 股息</span></div>` +
    years.map(y => `<div class="kv"><span>${y}</span><b><span class="${cls(res.realizedByYear[y] || 0)}">${sg(res.realizedByYear[y] || 0)}</span> / ${m(dy[y] || 0)}</b></div>`).join('') + '</div>' : '';
  return summary + (rows.length ? rows.join('') : '<p class="placeholder">目前冇持倉</p>') + yearCard +
    '<p class="hint">點一隻股票可更新現價。</p>';
}

/* ---------- 交易 ---------- */
function tradesHtml() {
  if (!trades.length) return '<p class="placeholder">未有買賣記錄</p>';
  const res = calc.computeStock(trades, method);
  const byDate = {};
  [...calc.sortTrades(trades)].reverse().forEach(t => (byDate[t.date] ||= []).push(t));
  return Object.keys(byDate).sort().reverse().map(d => {
    const rows = byDate[d].map(t => {
      const gross = t.shares * t.price * 100;
      const sell = res.perSell.get(t.id);
      return `<div class="row-item" data-tid="${t.id}"><div class="ri-main"><div>${esc(t.symbol)} ${t.side === 'buy' ? '買入' : '賣出'}</div>` +
        `<div class="ri-sub">${calc.formatShares(t.shares)} 股 @ ${calc.formatPrice(t.price * rate())} · 費用 ${m(t.fee)}${t.note ? ' · ' + esc(t.note) : ''}</div></div>` +
        `<div class="ri-amt">${m(gross)}${sell ? `<div class="ri-sub ${cls(sell.realized)}">已實現 ${sg(sell.realized)}</div>` : ''}</div></div>`;
    }).join('');
    return `<div class="card"><div class="day-h">${d}</div>${rows}</div>`;
  }).join('') + `<p class="hint">單位:${st.cur === 'HKD' ? 'HKD' : 'USD'}</p>`;
}

/* ---------- 股息 ---------- */
function divsHtml() {
  if (!divs.length) return '<p class="placeholder">未有股息記錄</p>';
  const list = [...divs].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const net = list.reduce((a, d) => a + calc.dividendNet(d), 0);
  return `<div class="card">${kv('股息實收合計', m(net), 'inc')}</div><div class="card">` + list.map(d =>
    `<div class="row-item" data-did="${d.id}"><div class="ri-main"><div>${esc(d.symbol)}</div>` +
    `<div class="ri-sub">${d.date} · 股息 ${m(d.amount)} · 預扣稅 ${m(d.tax || 0)}${d.note ? ' · ' + esc(d.note) : ''}</div></div>` +
    `<div class="ri-amt inc">${m(calc.dividendNet(d))}</div></div>`).join('') + '</div>' +
    `<p class="hint">單位:${st.cur === 'HKD' ? 'HKD' : 'USD'}</p>`;
}

/* ---------- 存入資金(只用 HKD) ---------- */
function depositsHtml() {
  if (!deposits.length) return '<p class="placeholder">未有存入記錄,按右下角 ＋ 新增</p>';
  const ys = [...new Set(deposits.map(d => d.date.slice(0, 4)))].sort().reverse();
  ys.forEach(y => { if (!st.knownYears.has(y)) { st.knownYears.add(y); st.years.add(y); } });
  const list = deposits
    .filter(d => st.years.has(d.date.slice(0, 4)) && st.months.has(Number(d.date.slice(5, 7))))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  let dep = 0, wd = 0;
  list.forEach(d => { if (d.kind === 'withdraw') wd += d.amount; else dep += d.amount; });
  const yChips = ys.map(y => `<button class="chip ${st.years.has(y) ? 'on' : ''}" data-y="${y}">${y}</button>`).join('') +
    '<button class="chip all" data-all="y">全選</button>';
  const mChips = Array.from({ length: 12 }, (_, i) => i + 1).map(n =>
    `<button class="chip ${st.months.has(n) ? 'on' : ''}" data-mo="${n}">${n}月</button>`).join('') +
    '<button class="chip all" data-all="m">全選</button>';
  return `<div class="card"><strong>年份</strong><div class="chips">${yChips}</div>
    <strong style="display:block;margin-top:10px">月份</strong><div class="chips">${mChips}</div></div>
    <div class="card">${kv('存入合計(HKD)', money(dep))}${kv('提取合計(HKD)', money(wd))}${kv('淨投入(HKD)', money(dep - wd), 'inc')}${kv('筆數', list.length)}</div>` +
    (list.length ? '<div class="card">' + list.map(d =>
      `<div class="row-item" data-pid="${d.id}"><div class="ri-main"><div>${d.date}</div><div class="ri-sub">${d.kind === 'withdraw' ? '提取' : '存入'}${d.note ? ' · ' + esc(d.note) : ''}</div></div>` +
      `<div class="ri-amt ${d.kind === 'withdraw' ? 'exp' : ''}">${d.kind === 'withdraw' ? '-' : ''}${money(d.amount)}</div></div>`).join('') + '</div>'
      : '<p class="placeholder">所選年月冇記錄</p>');
}

function render() {
  setSeg($('st-sub'), 'sub', st.sub);
  setSeg($('cur-seg'), 'cur', st.cur);
  $('st-bar').classList.toggle('hidden', st.sub === 'deposits');
  $('fx-text').textContent = st.fx ? `USD/HKD ${st.fx.rate.toFixed(4)}(${st.fx.date})` : '未有匯率(連網後按「更新匯率」)';
  $('st-body').innerHTML = { holdings: holdingsHtml, trades: tradesHtml, divs: divsHtml, deposits: depositsHtml }[st.sub]();
}

function renderSettings() {
  $('stock-settings').innerHTML = `<strong>股票設定</strong>
    <div class="setrow"><span>成本計算方法</span><select id="set-method">
      <option value="average" ${method === 'average' ? 'selected' : ''}>平均成本法</option>
      <option value="fifo" ${method === 'fifo' ? 'selected' : ''}>先進先出(FIFO)</option></select></div>
    <p class="hint">切換會即時重新計算持倉同已實現損益,原始買賣記錄唔受影響。</p>`;
}

/* ---------- 表單:買賣 ---------- */
function openTradeForm(tr) {
  const isEdit = !!tr;
  const t = tr || { side: 'buy', date: calc.todayStr(), symbol: '', shares: '', price: '', fee: 0, note: '' };
  let side = t.side;
  const syms = [...new Set(trades.map(x => x.symbol))].sort();
  openSheet(isEdit ? '編輯買賣' : '新增買賣', `
    <div class="seg" id="s-side"><button type="button" data-v="buy">買入</button><button type="button" data-v="sell">賣出</button></div>
    <label>日期<input type="date" id="s-date" value="${t.date}"></label>
    <label>股票代號(例如 AAPL)<input id="s-sym" value="${esc(t.symbol)}" autocapitalize="characters" autocorrect="off" list="s-syms"></label>
    <datalist id="s-syms">${syms.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    <label>股數(最多 6 位小數)<input id="s-shares" inputmode="decimal" value="${t.shares}"></label>
    <label>單價(USD,最多 4 位小數)<input id="s-price" inputmode="decimal" value="${t.price}"></label>
    <label>手續費及稅項(USD)<input id="s-fee" inputmode="decimal" value="${(t.fee / 100).toFixed(2)}"></label>
    <div id="s-preview" class="hint"></div>
    <label>備註<input id="s-note" value="${esc(t.note || '')}"></label>
    <div id="sf-err" class="err"></div>
    <div class="btn-row"><button type="button" class="btn" id="s-save">儲存</button>${isEdit ? '<button type="button" class="btn danger" id="s-del">刪除</button>' : ''}</div>`);

  const upd = () => {
    const sh = calc.parseDecimal($('s-shares').value, 6), px = calc.parseDecimal($('s-price').value, 4);
    const fee = calc.parseCents($('s-fee').value) || 0;
    if (!sh || !px) { $('s-preview').textContent = ''; return; }
    const gross = sh * px * 100;
    $('s-preview').textContent = side === 'buy'
      ? `成交 USD ${money(Math.round(gross))} · 總成本(連費用)USD ${money(Math.round(gross + fee))}`
      : `成交 USD ${money(Math.round(gross))} · 淨收入(扣費用)USD ${money(Math.round(gross - fee))}`;
  };
  setSeg($('s-side'), 'v', side);
  upd();
  $('s-side').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    side = b.dataset.v; setSeg($('s-side'), 'v', side); upd();
  });
  ['s-shares', 's-price', 's-fee'].forEach(id => $(id).addEventListener('input', upd));

  $('s-save').addEventListener('click', async () => {
    const err = x => { $('sf-err').textContent = x; };
    const date = $('s-date').value;
    const symbol = $('s-sym').value.trim().toUpperCase();
    const shares = calc.parseDecimal($('s-shares').value, 6);
    const price = calc.parseDecimal($('s-price').value, 4);
    const fee = calc.parseCents($('s-fee').value);
    if (!date) return err('請輸入日期');
    if (!symbol) return err('請輸入股票代號');
    if (!shares) return err('股數須大於 0(最多 6 位小數)');
    if (!price) return err('單價須大於 0(最多 4 位小數)');
    if (fee === null) return err('手續費格式不正確');
    const rec = { date, symbol, side, shares, price, fee, currency: 'USD', note: $('s-note').value.trim() };
    const msg = calc.validateTrades(trades.filter(x => x.id !== t.id).concat([{ ...rec, id: t.id }]), method);
    if (msg) return err(msg);
    try {
      if (isEdit) await store.update('stock_trades', t.id, rec); else await store.add('stock_trades', rec);
    } catch (e) { return err(e.message); }
    closeSheet(); toast('已儲存'); await reload();
  });
  if (isEdit) $('s-del').addEventListener('click', async () => {
    const msg = calc.validateTrades(trades.filter(x => x.id !== t.id), method);
    if (msg) return ($('sf-err').textContent = '唔可以刪除:' + msg);
    if (!confirm('確定刪除呢筆買賣?')) return;
    await store.remove('stock_trades', t.id);
    closeSheet(); toast('已刪除'); await reload();
  });
}

/* ---------- 表單:股息 ---------- */
function openDividendForm(dv) {
  const isEdit = !!dv;
  const t = dv || { date: calc.todayStr(), symbol: '', amount: 0, tax: 0, note: '' };
  const syms = [...new Set(trades.map(x => x.symbol))].sort();
  openSheet(isEdit ? '編輯股息' : '新增股息', `
    <label>日期<input type="date" id="v-date" value="${t.date}"></label>
    <label>股票代號<input id="v-sym" value="${esc(t.symbol)}" autocapitalize="characters" autocorrect="off" list="v-syms"></label>
    <datalist id="v-syms">${syms.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    <label>股息金額(USD,未扣稅)<input id="v-amt" inputmode="decimal" value="${t.amount ? (t.amount / 100).toFixed(2) : ''}"></label>
    <label>預扣稅(USD)<input id="v-tax" inputmode="decimal" value="${(t.tax / 100).toFixed(2)}"></label>
    <div id="v-preview" class="hint"></div>
    <label>備註<input id="v-note" value="${esc(t.note || '')}"></label>
    <div id="sf-err" class="err"></div>
    <div class="btn-row"><button type="button" class="btn" id="v-save">儲存</button>${isEdit ? '<button type="button" class="btn danger" id="v-del">刪除</button>' : ''}</div>`);
  const upd = () => {
    const a = calc.parseCents($('v-amt').value), x = calc.parseCents($('v-tax').value) || 0;
    $('v-preview').textContent = a ? '實收 USD ' + money(a - x) : '';
  };
  upd();
  ['v-amt', 'v-tax'].forEach(id => $(id).addEventListener('input', upd));
  $('v-save').addEventListener('click', async () => {
    const err = x => { $('sf-err').textContent = x; };
    const amount = calc.parseCents($('v-amt').value), tax = calc.parseCents($('v-tax').value);
    if (!amount) return err('股息金額須大於 0');
    if (tax === null) return err('預扣稅格式不正確');
    const rec = { date: $('v-date').value, symbol: $('v-sym').value.trim().toUpperCase(), amount, tax, currency: 'USD', note: $('v-note').value.trim() };
    try {
      if (isEdit) await store.update('dividends', t.id, rec); else await store.add('dividends', rec);
    } catch (e) { return err(e.message); }
    closeSheet(); toast('已儲存'); await reload();
  });
  if (isEdit) $('v-del').addEventListener('click', async () => {
    if (!confirm('確定刪除呢筆股息?')) return;
    await store.remove('dividends', t.id);
    closeSheet(); toast('已刪除'); await reload();
  });
}

/* ---------- 表單:存入 / 提取 ---------- */
function openDepositForm(dp) {
  const isEdit = !!dp;
  const t = dp || { date: calc.todayStr(), kind: 'deposit', amount: 0, note: '' };
  let kind = t.kind;
  openSheet(isEdit ? '編輯記錄' : '新增存入/提取', `
    <div class="seg" id="d-kind"><button type="button" data-v="deposit">存入</button><button type="button" data-v="withdraw">提取</button></div>
    <label>日期<input type="date" id="d-date" value="${t.date}"></label>
    <label>金額(HKD)<input id="d-amt" inputmode="decimal" value="${t.amount ? (t.amount / 100).toFixed(2) : ''}" placeholder="0.00"></label>
    <label>備註<input id="d-note" value="${esc(t.note || '')}"></label>
    <div id="sf-err" class="err"></div>
    <div class="btn-row"><button type="button" class="btn" id="d-save">儲存</button>${isEdit ? '<button type="button" class="btn danger" id="d-del">刪除</button>' : ''}</div>`);
  setSeg($('d-kind'), 'v', kind);
  $('d-kind').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    kind = b.dataset.v; setSeg($('d-kind'), 'v', kind);
  });
  $('d-save').addEventListener('click', async () => {
    const amount = calc.parseCents($('d-amt').value);
    if (!amount) return ($('sf-err').textContent = '金額須大於 0,最多兩位小數');
    const rec = { date: $('d-date').value, kind, amount, note: $('d-note').value.trim() };
    try {
      if (isEdit) await store.update('deposits', t.id, rec); else await store.add('deposits', rec);
    } catch (e) { return ($('sf-err').textContent = e.message); }
    closeSheet(); toast('已儲存'); await reload();
  });
  if (isEdit) $('d-del').addEventListener('click', async () => {
    if (!confirm('確定刪除呢筆記錄?')) return;
    await store.remove('deposits', t.id);
    closeSheet(); toast('已刪除'); await reload();
  });
}

/* ---------- 表單:現價 ---------- */
function openPriceForm(sym) {
  const pr = prices.get(sym);
  openSheet(sym + ' 現價', `
    <label>現價(USD,最多 4 位小數)<input id="p-px" inputmode="decimal" value="${pr ? pr.price : ''}"></label>
    <p class="hint">${pr ? '上次更新:' + pr.updatedAt : '未有手動股價,目前以最後成交價計算'}</p>
    <div id="sf-err" class="err"></div>
    <div class="btn-row"><button type="button" class="btn" id="p-save">儲存</button></div>`);
  $('p-save').addEventListener('click', async () => {
    const price = calc.parseDecimal($('p-px').value, 4);
    if (!(price > 0)) return ($('sf-err').textContent = '股價須大於 0');
    try { await store.put('prices', { symbol: sym, price, updatedAt: nowStr(), source: 'manual' }); }
    catch (e) { return ($('sf-err').textContent = e.message); }
    closeSheet(); toast('已更新股價'); await reload();
  });
}

/* ---------- 啟動 ---------- */
export async function start() {
  await load();
  st.cur = await store.getSetting('stockCur', 'USD');
  if (st.cur === 'HKD' && !st.fx) st.cur = 'USD';

  $('st-sub').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    st.sub = b.dataset.sub; render();
  });
  $('cur-seg').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.cur === 'HKD' && !st.fx) return toast('未有匯率,請連網後按「更新匯率」');
    st.cur = b.dataset.cur;
    await store.setSetting('stockCur', st.cur);
    render();
  });
  $('fx-refresh').addEventListener('click', () => { toast('更新匯率中…'); refreshFx(false); });
  $('fab2').addEventListener('click', () => {
    if (st.sub === 'divs') openDividendForm();
    else if (st.sub === 'deposits') openDepositForm();
    else openTradeForm();
  });
  $('st-body').addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (chip) {
      if (chip.dataset.y) { const y = chip.dataset.y; st.years.has(y) ? st.years.delete(y) : st.years.add(y); }
      else if (chip.dataset.mo) { const n = Number(chip.dataset.mo); st.months.has(n) ? st.months.delete(n) : st.months.add(n); }
      else if (chip.dataset.all === 'y') deposits.forEach(d => st.years.add(d.date.slice(0, 4)));
      else if (chip.dataset.all === 'm') for (let i = 1; i <= 12; i++) st.months.add(i);
      return render();
    }
    const row = e.target.closest('[data-sym],[data-tid],[data-did],[data-pid]');
    if (!row) return;
    if (row.dataset.sym) openPriceForm(row.dataset.sym);
    else if (row.dataset.tid) openTradeForm(trades.find(x => x.id === Number(row.dataset.tid)));
    else if (row.dataset.did) openDividendForm(divs.find(x => x.id === Number(row.dataset.did)));
    else if (row.dataset.pid) openDepositForm(deposits.find(x => x.id === Number(row.dataset.pid)));
  });
  $('stock-settings').addEventListener('change', async e => {
    if (e.target.id !== 'set-method') return;
    await store.setSetting('costMethod', e.target.value);
    toast('已切換成本方法');
    await reload();
  });

  render();
  renderSettings();
  refreshFx(true);
}
