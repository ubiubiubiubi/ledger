// 介面:記帳頁(月/全年、圓餅圖、新增編輯)、固定開支管理、分類管理
import * as store from './db.js';
import * as calc from './calc.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = calc.formatMoney;
const COLORS = ['#0f766e', '#2563eb', '#d97706', '#dc2626', '#7c3aed', '#059669', '#db2777', '#0891b2', '#65a30d', '#ea580c', '#4f46e5', '#9333ea', '#64748b', '#ca8a04'];
const CURRENCIES = ['USD', 'EUR', 'JPY', 'GBP', 'TWD', 'KRW', 'THB', 'CNY', 'SGD', 'AUD', 'CAD', 'MYR', 'VND', 'MOP'];
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

const state = { mode: 'month', period: calc.todayStr().slice(0, 7), kind: 'expense' };
let cats = [];
const catName = id => (cats.find(c => c.id === id) || { name: '(已刪除分類)' }).name;

/* ---------- 共用:提示、彈出表單 ---------- */
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), 2500);
}
function openSheet(title, html) {
  $('sheet-title').textContent = title;
  $('sheet-body').innerHTML = html;
  $('sheet').classList.remove('hidden');
}
function closeSheet() {
  $('sheet').classList.add('hidden');
  $('sheet-body').innerHTML = '';
}
const setSeg = (el, attr, value) =>
  el.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset[attr] === value));

/* ---------- 記帳頁 ---------- */
export async function refresh() {
  cats = await store.list('categories');
  const all = await store.list('transactions');
  const txs = all.filter(t => t.date.startsWith(state.period));
  renderControls();
  renderSummary(txs);
  renderPie(txs);
  renderDetail(txs);
}

function renderControls() {
  setSeg($('mode-seg'), 'mode', state.mode);
  setSeg($('kind-seg'), 'kind', state.kind);
  $('period-label').textContent = state.mode === 'month'
    ? state.period.slice(0, 4) + ' 年 ' + Number(state.period.slice(5)) + ' 月'
    : state.period + ' 年';
}

function renderSummary(txs) {
  const s = calc.totals(txs);
  $('summary').innerHTML =
    `<div class="sum-row"><span>收入</span><b class="inc">${money(s.income)}</b></div>` +
    `<div class="sum-row"><span>支出</span><b class="exp">${money(s.expense)}</b></div>` +
    `<div class="sum-row"><span>結餘(HKD)</span><b>${money(s.balance)}</b></div>`;
}

function slice(s, color) {
  if (s.fraction >= 0.9999) return `<circle cx="100" cy="100" r="90" fill="${color}"/>`;
  const a1 = s.start - Math.PI / 2, a2 = s.end - Math.PI / 2;
  const f = n => n.toFixed(2);
  const large = s.end - s.start > Math.PI ? 1 : 0;
  return `<path d="M100 100 L${f(100 + 90 * Math.cos(a1))} ${f(100 + 90 * Math.sin(a1))} ` +
         `A90 90 0 ${large} 1 ${f(100 + 90 * Math.cos(a2))} ${f(100 + 90 * Math.sin(a2))} Z" fill="${color}"/>`;
}

function renderPie(txs) {
  const items = calc.sumByCategory(txs, state.kind);
  const total = items.reduce((a, i) => a + i.total, 0);
  if (!total) { $('pie-card').innerHTML = '<p class="placeholder">呢段時間冇' + (state.kind === 'expense' ? '支出' : '收入') + '記錄</p>'; return; }
  const segs = calc.pieSegments(items.map(i => i.total));
  const svg = `<svg viewBox="0 0 200 200" class="pie">${segs.map((s, i) => slice(s, COLORS[i % COLORS.length])).join('')}</svg>`;
  const legend = items.map((it, i) =>
    `<div class="lg"><i style="background:${COLORS[i % COLORS.length]}"></i><span class="lg-n">${esc(catName(it.categoryId))}</span>` +
    `<span class="lg-a">${money(it.total)}</span><span class="lg-p">${(it.total / total * 100).toFixed(1)}%</span></div>`).join('');
  $('pie-card').innerHTML = svg + `<div class="legend">${legend}</div>`;
}

function renderDetail(txs) {
  if (state.mode === 'year') {
    const rows = calc.monthlyTotals(txs, state.period);
    $('detail').innerHTML = '<div class="card"><strong>每月總覽</strong>' + rows.map(r =>
      `<div class="row-item" data-month="${r.month}"><div class="ri-main">${Number(r.month.slice(5))} 月</div>` +
      `<div class="ri-cols"><span class="inc">${money(r.income)}</span><span class="exp">${money(r.expense)}</span></div></div>`).join('') +
      '<p class="hint">左:收入 右:支出,點一個月份可睇明細</p></div>';
    return;
  }
  const list = txs.filter(t => t.type === state.kind);
  if (!list.length) { $('detail').innerHTML = ''; return; }
  const byDate = {};
  list.forEach(t => (byDate[t.date] ||= []).push(t));
  const html = Object.keys(byDate).sort().reverse().map(d => {
    const [y, m, dd] = d.split('-').map(Number);
    const rows = byDate[d].sort((a, b) => b.id - a.id).map(t => {
      const fx = t.currency && t.currency !== 'HKD' ? ` · ${t.currency} ${money(t.origAmount)} @${t.rate}` : '';
      return `<div class="row-item" data-id="${t.id}"><div class="ri-main"><div>${esc(catName(t.categoryId))}${t.recurringId ? ' 🔁' : ''}</div>` +
        `<div class="ri-sub">${esc(t.note)}${fx}</div></div><div class="ri-amt ${t.type === 'income' ? 'inc' : 'exp'}">${t.type === 'income' ? '+' : '-'}${money(t.amount)}</div></div>`;
    }).join('');
    return `<div class="card"><div class="day-h">${d}(週${WEEK[new Date(y, m - 1, dd).getDay()]})</div>${rows}</div>`;
  }).join('');
  $('detail').innerHTML = html;
}

/* ---------- 新增 / 編輯記錄 ---------- */
async function openTxForm(tx) {
  const isEdit = !!tx;
  const t = tx || { type: state.kind, date: calc.todayStr(), currency: 'HKD', note: '' };
  let type = t.type;
  const foreign = t.currency && t.currency !== 'HKD';
  const amtStr = foreign ? (t.origAmount / 100).toFixed(2) : (t.amount ? (t.amount / 100).toFixed(2) : '');

  openSheet(isEdit ? '編輯記錄' : '新增記錄', `
    <div class="seg" id="f-type"><button type="button" data-v="expense">支出</button><button type="button" data-v="income">收入</button></div>
    <label>日期<input type="date" id="f-date" value="${t.date}"></label>
    <label class="check"><input type="checkbox" id="f-travel" ${foreign ? 'checked' : ''}> 旅行(外幣)</label>
    <div id="f-fx" class="${foreign ? '' : 'hidden'}">
      <label>幣種<select id="f-cur">${CURRENCIES.map(c => `<option ${c === t.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <label>匯率(1 <span class="curlbl">外幣</span> = ? HKD)<input id="f-rate" inputmode="decimal" value="${foreign ? t.rate : ''}"></label>
    </div>
    <label><span id="f-amt-label">金額(HKD)</span><input id="f-amt" inputmode="decimal" value="${amtStr}" placeholder="0.00"></label>
    <div id="f-preview" class="hint"></div>
    <label>分類<select id="f-cat"></select></label>
    <label>備註<input id="f-note" value="${esc(t.note)}"></label>
    <div id="f-err" class="err"></div>
    <div class="btn-row"><button type="button" class="btn" id="f-save">儲存</button>${isEdit ? '<button type="button" class="btn danger" id="f-del">刪除</button>' : ''}</div>`);

  const fillCats = () => {
    const list = cats.filter(c => c.type === type && (!c.hidden || c.id === t.categoryId));
    $('f-cat').innerHTML = list.map(c =>
      `<option value="${c.id}" ${c.id === t.categoryId ? 'selected' : ''}>${esc(c.name)}${c.hidden ? '(已隱藏)' : ''}</option>`).join('');
  };
  const upd = () => {
    const trav = $('f-travel').checked;
    const cur = $('f-cur').value;
    $('f-fx').classList.toggle('hidden', !trav);
    $('f-amt-label').textContent = '金額(' + (trav ? cur : 'HKD') + ')';
    document.querySelectorAll('.curlbl').forEach(e => { e.textContent = cur; });
    const a = calc.parseCents($('f-amt').value), r = Number($('f-rate').value);
    $('f-preview').textContent = trav && a && r > 0 ? '約 HKD ' + money(calc.hkdFromOrig(a, r)) : '';
  };
  const loadRate = async () => { $('f-rate').value = await store.getSetting('rate_' + $('f-cur').value, ''); upd(); };

  setSeg($('f-type'), 'v', type);
  fillCats();
  upd();
  $('f-type').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    type = b.dataset.v; setSeg($('f-type'), 'v', type); fillCats();
  });
  $('f-travel').addEventListener('change', async () => { if ($('f-travel').checked && !$('f-rate').value) await loadRate(); upd(); });
  $('f-cur').addEventListener('change', loadRate);
  $('f-amt').addEventListener('input', upd);
  $('f-rate').addEventListener('input', upd);

  $('f-save').addEventListener('click', async () => {
    const err = m => { $('f-err').textContent = m; };
    const date = $('f-date').value;
    const cents = calc.parseCents($('f-amt').value);
    const categoryId = Number($('f-cat').value);
    const trav = $('f-travel').checked;
    if (!date) return err('請輸入日期');
    if (!cents) return err('金額須大於 0,最多兩位小數');
    if (!categoryId) return err('請揀分類');
    const rec = { date, type, categoryId, note: $('f-note').value.trim() };
    if (trav) {
      const rate = Number($('f-rate').value), cur = $('f-cur').value;
      if (!(rate > 0)) return err('請輸入匯率(須大於 0)');
      Object.assign(rec, { currency: cur, origAmount: cents, rate, amount: calc.hkdFromOrig(cents, rate) });
    } else {
      Object.assign(rec, { currency: 'HKD', amount: cents });
      if (isEdit) Object.assign(rec, { origAmount: undefined, rate: undefined });
    }
    try {
      if (isEdit) await store.update('transactions', t.id, rec); else await store.add('transactions', rec);
      if (trav) await store.setSetting('rate_' + rec.currency, rec.rate);
    } catch (e) { return err(e.message); }
    closeSheet(); toast('已儲存'); await refresh();
  });
  if (isEdit) $('f-del').addEventListener('click', async () => {
    if (!confirm('確定刪除呢筆記錄?')) return;
    await store.remove('transactions', t.id);
    closeSheet(); toast('已刪除'); await refresh();
  });
}

/* ---------- 固定開支 ---------- */
async function renderRecurring() {
  const list = await store.list('recurring');
  $('recurring-card').innerHTML =
    '<div class="card-head"><strong>固定開支</strong><button class="btn small" id="rec-add">新增</button></div>' +
    (list.length ? list.map(r =>
      `<div class="row-item" data-rid="${r.id}"><div class="ri-main"><div>${esc(r.name)}${r.active ? '' : ' (暫停)'}</div>` +
      `<div class="ri-sub">${esc(catName(r.categoryId))} · 每月 ${r.day} 號</div></div><div class="ri-amt">${money(r.amount)}</div></div>`).join('')
      : '<p class="placeholder">未有固定開支</p>');
}

async function openRecurringForm(r) {
  const isEdit = !!r;
  const today = calc.todayStr();
  const t = r || { name: '', amount: 0, day: Number(today.slice(8)), startMonth: today.slice(0, 7), active: true };
  const list = cats.filter(c => c.type === 'expense' && (!c.hidden || c.id === t.categoryId));
  openSheet(isEdit ? '編輯固定開支' : '新增固定開支', `
    <label>名稱(例如 Netflix)<input id="r-name" value="${esc(t.name)}"></label>
    <label>分類<select id="r-cat">${list.map(c => `<option value="${c.id}" ${c.id === t.categoryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
    <label>每月金額(HKD)<input id="r-amt" inputmode="decimal" value="${t.amount ? (t.amount / 100).toFixed(2) : ''}" placeholder="0.00"></label>
    <label>每月幾號加入(1-31)<input id="r-day" type="number" inputmode="numeric" min="1" max="31" value="${t.day}"></label>
    ${isEdit ? `<label class="check"><input type="checkbox" id="r-active" ${t.active ? 'checked' : ''}> 啟用</label>`
             : `<label>由邊個月開始<input type="month" id="r-start" value="${t.startMonth}"></label>`}
    <p class="hint">${isEdit ? '修改只影響之後加入嘅月份,已加入嘅記錄唔會改變。' : '到期日子自動加入支出;若該月冇呢個日子,就用該月最後一日。'}</p>
    <div id="r-err" class="err"></div>
    <div class="btn-row"><button type="button" class="btn" id="r-save">儲存</button>${isEdit ? '<button type="button" class="btn danger" id="r-del">刪除</button>' : ''}</div>`);

  $('r-save').addEventListener('click', async () => {
    const err = m => { $('r-err').textContent = m; };
    const amount = calc.parseCents($('r-amt').value);
    if (!amount) return err('金額須大於 0,最多兩位小數');
    const rec = { name: $('r-name').value.trim(), categoryId: Number($('r-cat').value), amount, day: Number($('r-day').value) };
    try {
      if (isEdit) {
        const active = $('r-active').checked;
        await store.update('recurring', t.id, { ...rec, active });
        if (active && !t.active) await store.resumeRecurring(t.id, today);
      } else {
        const startMonth = $('r-start').value;
        if (!/^\d{4}-\d{2}$/.test(startMonth)) return err('請揀開始月份');
        await store.add('recurring', { ...rec, startMonth, lastGenerated: null, active: true });
      }
    } catch (e) { return err(e.message); }
    const n = await store.generateRecurring(today);
    closeSheet(); toast(n ? `已加入 ${n} 筆固定開支` : '已儲存');
    await renderRecurring(); await refresh();
  });
  if (isEdit) $('r-del').addEventListener('click', async () => {
    if (!confirm('刪除固定開支?已加入嘅記錄會保留。')) return;
    await store.remove('recurring', t.id);
    closeSheet(); toast('已刪除'); await renderRecurring();
  });
}

/* ---------- 分類管理 ---------- */
function renderCategories() {
  const group = (type, title) => `<div class="day-h">${title}</div>` + cats.filter(c => c.type === type).map(c =>
    `<div class="row-item" data-cid="${c.id}"><div class="ri-main">${esc(c.name)}${c.hidden ? ' (已隱藏)' : ''}</div></div>`).join('');
  $('category-card').innerHTML =
    '<div class="card-head"><strong>分類管理</strong><button class="btn small" id="cat-add">新增</button></div>' +
    group('expense', '支出') + group('income', '收入');
}

function openCategoryForm(c) {
  const isEdit = !!c;
  const t = c || { name: '', type: 'expense', hidden: false };
  openSheet(isEdit ? '編輯分類' : '新增分類', `
    <label>名稱<input id="c-name" value="${esc(t.name)}"></label>
    ${isEdit ? `<p class="hint">類型:${t.type === 'expense' ? '支出' : '收入'}</p>
      <label class="check"><input type="checkbox" id="c-hidden" ${t.hidden ? 'checked' : ''}> 隱藏(新增記錄時唔再顯示)</label>`
      : '<label>類型<select id="c-type"><option value="expense">支出</option><option value="income">收入</option></select></label>'}
    <div id="c-err" class="err"></div>
    <div class="btn-row"><button type="button" class="btn" id="c-save">儲存</button>${isEdit ? '<button type="button" class="btn danger" id="c-del">刪除</button>' : ''}</div>
    ${isEdit ? '<p class="hint">已有記錄嘅分類只會被隱藏;冇記錄先會真正刪除。</p>' : ''}`);

  $('c-save').addEventListener('click', async () => {
    const err = m => { $('c-err').textContent = m; };
    const name = $('c-name').value.trim();
    const type = isEdit ? t.type : $('c-type').value;
    if (!name) return err('請輸入名稱');
    if (cats.some(x => x.type === type && x.name === name && x.id !== t.id)) return err('已有同名分類');
    try {
      if (isEdit) await store.update('categories', t.id, { name, hidden: $('c-hidden').checked });
      else await store.add('categories', { name, type, hidden: false });
    } catch (e) { return err(e.message); }
    closeSheet(); toast('已儲存'); await refresh(); renderCategories(); await renderRecurring();
  });
  if (isEdit) $('c-del').addEventListener('click', async () => {
    if (!confirm('確定刪除「' + t.name + '」?')) return;
    const r = await store.removeCategory(t.id);
    closeSheet(); toast(r === 'hidden' ? '已有記錄,改為隱藏' : '已刪除');
    await refresh(); renderCategories(); await renderRecurring();
  });
}

/* ---------- 啟動 ---------- */
export async function start(created) {
  $('mode-seg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.dataset.mode === state.mode) return;
    state.mode = b.dataset.mode;
    const cur = calc.todayStr().slice(0, 7);
    state.period = state.mode === 'year' ? state.period.slice(0, 4)
      : (state.period.startsWith(cur.slice(0, 4)) ? cur : state.period + '-01');
    refresh();
  });
  $('kind-seg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    state.kind = b.dataset.kind; refresh();
  });
  const shift = n => {
    state.period = state.mode === 'month' ? calc.addMonth(state.period, n) : String(Number(state.period) + n);
    refresh();
  };
  $('prev').addEventListener('click', () => shift(-1));
  $('next').addEventListener('click', () => shift(1));
  $('fab').addEventListener('click', () => openTxForm());
  $('sheet-close').addEventListener('click', closeSheet);

  $('detail').addEventListener('click', async e => {
    const row = e.target.closest('[data-id],[data-month]'); if (!row) return;
    if (row.dataset.month) { state.mode = 'month'; state.period = row.dataset.month; return refresh(); }
    const tx = await store.get('transactions', Number(row.dataset.id));
    if (tx) openTxForm(tx);
  });
  $('recurring-card').addEventListener('click', async e => {
    if (e.target.closest('#rec-add')) return openRecurringForm();
    const row = e.target.closest('[data-rid]');
    if (row) openRecurringForm(await store.get('recurring', Number(row.dataset.rid)));
  });
  $('category-card').addEventListener('click', e => {
    if (e.target.closest('#cat-add')) return openCategoryForm();
    const row = e.target.closest('[data-cid]');
    if (row) openCategoryForm(cats.find(c => c.id === Number(row.dataset.cid)));
  });

  await refresh();
  renderCategories();
  await renderRecurring();
  if (created) toast(`已自動加入 ${created} 筆固定開支`);
}

// 第 4 階段:俾 stocks.js 共用
export { toast, openSheet, closeSheet, esc, setSeg };
