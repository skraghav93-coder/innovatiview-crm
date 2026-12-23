/* [35] SORTING FOR REPORT TABLES (14 Dec 2026)
   =====================================================================
   On Device master (every sub-tab), Stats and Project Dashboard, every table can be sorted:
     - click a column heading: sort by it (A to Z / smallest first); click again: Z to A; a third click: no sort;
     - Shift + click another heading: add it as the next sort level (multi-column sort; the heading shows 1, 2, 3 ...);
     - "Sort" button above the table: choose several levels (column + A to Z / Z to A), like Excel's Sort dialog.
   Numbers, percentages and dates sort as values; blanks always last; total rows stay at the bottom.
   The sort of each table is remembered in this browser. Tables with pages (Device master > Centers) are sorted before
   paging (tsortData) so the order runs across all pages; the others are sorted on screen.
   ===================================================================== */
const TS = (() => { try { return JSON.parse(localStorage.getItem('ec_tsort') || '{}') || {}; } catch (e) { return {}; } })();
const tsSave = () => { try { localStorage.setItem('ec_tsort', JSON.stringify(TS)); } catch (e) { } };
const tsOn = () => ['stats', 'pdash', 'reports', 'attendance'].includes(S.view) || (S.view === 'ops' && S.otab === 'Device master');
const TS_MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
/* a cell's text as a sortable value: [kind, value]; kind 0 = number / date, 1 = text, 2 = blank */
function tsKey(v) {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (!s || s === '-' || s === '–') return [2, 0];
  const n = s.replace(/[,₹\s]/g, '');
  if (/^-?\d+(\.\d+)?%?$/.test(n)) return [0, parseFloat(n)];
  let m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ ,-]+(\d{4})/); if (m && TS_MON[m[2].toLowerCase()] !== undefined) return [0, new Date(+m[3], TS_MON[m[2].toLowerCase()], +m[1]).getTime()];
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return [0, new Date(+m[1], +m[2] - 1, +m[3]).getTime()];
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return [0, new Date(+m[3], +m[2] - 1, +m[1]).getTime()];
  return [1, s.toLowerCase()];
}
function tsCmp(a, b, d) {
  if (a[0] === 2 || b[0] === 2) return a[0] === b[0] ? 0 : a[0] === 2 ? 1 : -1;   // blanks last, both directions
  if (a[0] !== b[0]) return (a[0] - b[0]) * d;
  return (a[0] === 0 ? a[1] - b[1] : String(a[1]).localeCompare(String(b[1]), undefined, { numeric: true })) * d;
}
/* sort data rows (paged tables): labels = column headings, val(row, i) = value of column i */
function tsortData(key, rows, labels, val) {
  const L = (TS[key] || []).map(s => ({ i: labels.indexOf(s.l), d: s.d })).filter(s => s.i >= 0); if (!L.length) return rows;
  return rows.map((r, n) => ({ r, n, k: L.map(s => tsKey(val(r, s.i))) })).sort((x, y) => { for (let j = 0; j < L.length; j++) { const c = tsCmp(x.k[j], y.k[j], L[j].d); if (c) return c; } return x.n - y.n; }).map(x => x.r);
}
const tsHeads = t => { const H = t.tHead && t.tHead.rows.length ? t.tHead.rows[t.tHead.rows.length - 1] : null; return H ? [...H.cells] : []; };
const tsLabel = th => { const c = th.cloneNode(true); c.querySelectorAll('button,.tsi').forEach(x => x.remove()); return c.textContent.replace(/\s+/g, ' ').trim(); };
const tsCell = td => { if (!td) return ''; const f = td.querySelector('input,select,textarea'); return f ? f.value : td.textContent; };
const tsPinned = tr => tr.classList.contains('tot') || tr.classList.contains('total') || /^(grand )?total\b/i.test((tr.cells[0] || {}).textContent || '') || (tr.cells.length === 1 && tr.cells[0].colSpan > 1);
function tsKeyOf(t, i) { return t.dataset.ts || [S.view, S.otab || '', typeof HY !== 'undefined' ? HY.sub : '', i, tsHeads(t).map(tsLabel).join('¦').slice(0, 300)].join('|'); }
function tsApplyDom(t, key) {
  const b = t.tBodies[0]; if (!b) return; const heads = tsHeads(t).map(tsLabel);
  const L = (TS[key] || []).map(s => ({ i: heads.indexOf(s.l), d: s.d })).filter(s => s.i >= 0); if (!L.length) return;
  const all = [...b.rows], pin = all.filter(tsPinned), rows = all.filter(r => !tsPinned(r));
  const sorted = rows.map((r, n) => ({ r, n, k: L.map(s => tsKey(tsCell(r.cells[s.i]))) })).sort((x, y) => { for (let j = 0; j < L.length; j++) { const c = tsCmp(x.k[j], y.k[j], L[j].d); if (c) return c; } return x.n - y.n; });
  sorted.forEach(x => b.appendChild(x.r)); pin.forEach(r => b.appendChild(r));
}
function tsMark(t, key) {
  const L = TS[key] || [];
  tsHeads(t).forEach(th => { let i = th.querySelector('.tsi'); const l = tsLabel(th), k = L.findIndex(s => s.l === l);
    if (!i) { i = document.createElement('span'); i.className = 'tsi'; (th.querySelector('.th-in') || th).appendChild(i); }
    i.textContent = k < 0 ? '' : (L[k].d > 0 ? '▲' : '▼') + (L.length > 1 ? k + 1 : ''); th.classList.toggle('ts-on', k >= 0); th.classList.add('ts-h');
    th.title = 'Click to sort, Shift + click to add as next sort level'; th.setAttribute('aria-sort', k < 0 ? 'none' : L[k].d > 0 ? 'ascending' : 'descending'); });
  const w = t.closest('.tw') || t; let bar = w.previousElementSibling;
  if (!bar || !bar.classList.contains('tsbar')) { bar = document.createElement('div'); bar.className = 'tsbar'; w.parentNode.insertBefore(bar, w); }
  bar.dataset.k = key;
  bar.innerHTML = `<button type="button" class="btn ghost sm" data-a="dlg">⇅ Sort</button>${L.length ? `<span class="muted">Sorted by: ${L.map(s => esc(s.l) + (s.d > 0 ? ' ▲' : ' ▼')).join(', ')}</span><button type="button" class="btn ghost sm" data-a="clr">Clear sort</button>` : '<span class="muted">Click a heading to sort · Shift + click for more columns</span>'}`;
}
function tsRedo() { render(); }   // redraw in the natural order; tsEnhance then sorts (also restores the order when a sort is removed)
let TS_OBS = null, TS_T = null, TS_BUSY = false;
function tsEnhance() {
  const v = document.getElementById('view'); if (!v || !tsOn()) return;
  TS_BUSY = true;
  try { [...v.querySelectorAll('table')].forEach((t, i) => { if (t.dataset.nosort !== undefined || !t.tBodies[0] || !tsHeads(t).length || t.closest('#fpop,#tspop,.modal')) return;
    const key = tsKeyOf(t, i); t.dataset.tsk = key; if (t.dataset.tsMode !== 'data') tsApplyDom(t, key); tsMark(t, key); }); }
  finally { setTimeout(() => { TS_BUSY = false; }, 0); }
}
function tsClick(th, add) {
  const t = th.closest('table'), key = t.dataset.tsk; if (!key) return; const l = tsLabel(th); let L = (TS[key] || []).slice(); const k = L.findIndex(s => s.l === l);
  if (add) { if (k < 0) L.push({ l, d: 1 }); else if (L[k].d > 0) L[k] = { l, d: -1 }; else L.splice(k, 1); }
  else { if (k >= 0 && L.length === 1) { if (L[0].d > 0) L = [{ l, d: -1 }]; else L = []; } else L = [{ l, d: 1 }]; }
  TS[key] = L; tsSave(); tsRedo(t, key);
}
/* the Sort dialog: levels of column + direction */
function tsDialog(bar) {
  const key = bar.dataset.k, t = [...document.querySelectorAll('#view table')].find(x => x.dataset.tsk === key); if (!t) return;
  const heads = tsHeads(t).map(tsLabel).filter(Boolean); let L = (TS[key] || []).map(s => ({ ...s })); if (!L.length) L = [{ l: heads[0], d: 1 }];
  const old = document.getElementById('tspop'); if (old) old.remove();
  const pop = document.createElement('div'); pop.id = 'tspop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Sort');
  const draw = () => { pop.innerHTML = `<b>Sort</b><p class="muted" style="margin:4px 0 8px;font-size:12px">First level first; the next levels break ties.</p>${L.map((s, i) => `<div class="tsl"><span class="muted">${i ? 'then by' : 'Sort by'}</span>
      <select data-i="${i}" data-f="l">${heads.map(h => `<option ${h === s.l ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select>
      <select data-i="${i}" data-f="d"><option value="1" ${s.d > 0 ? 'selected' : ''}>A to Z / smallest first</option><option value="-1" ${s.d < 0 ? 'selected' : ''}>Z to A / largest first</option></select>
      <button type="button" class="btn ghost sm" data-a="up" data-i="${i}" ${i ? '' : 'disabled'} aria-label="Move up">↑</button><button type="button" class="btn ghost sm" data-a="del" data-i="${i}" aria-label="Remove level">×</button></div>`).join('')}
    <div class="row" style="gap:8px;margin-top:10px"><button type="button" class="btn ghost sm" data-a="add">+ Add level</button><span style="flex:1"></span><button type="button" class="btn ghost sm" data-a="none">Clear</button><button type="button" class="btn ghost sm" data-a="x">Cancel</button><button type="button" class="btn or sm" data-a="ok">Apply</button></div>`; };
  pop.onchange = e => { const x = e.target, i = +x.dataset.i; if (x.dataset.f === 'l') L[i].l = x.value; if (x.dataset.f === 'd') L[i].d = +x.value; };
  pop.onclick = e => { const b = e.target.closest('button[data-a]'); if (!b) return; const a = b.dataset.a, i = +b.dataset.i;
    if (a === 'add') { L.push({ l: heads.find(h => !L.some(s => s.l === h)) || heads[0], d: 1 }); draw(); }
    else if (a === 'del') { L.splice(i, 1); draw(); } else if (a === 'up' && i) { [L[i - 1], L[i]] = [L[i], L[i - 1]]; draw(); }
    else if (a === 'x') pop.remove();
    else { const seen = new Set(); TS[key] = a === 'none' ? [] : L.filter(s => s.l && !seen.has(s.l) && seen.add(s.l)); tsSave(); pop.remove(); tsRedo(t, key); } };
  draw(); document.body.appendChild(pop);
  const r = bar.getBoundingClientRect(); pop.style.left = Math.max(8, Math.min(r.left, innerWidth - 560)) + 'px'; pop.style.top = Math.max(8, Math.min(r.bottom + 6, innerHeight - 320)) + 'px';
  const off = e => { if (!pop.contains(e.target) && !e.target.closest('.tsbar')) { pop.remove(); document.removeEventListener('mousedown', off, true); } }; document.addEventListener('mousedown', off, true);
}
document.addEventListener('click', e => {
  if (!tsOn()) return;
  const bb = e.target.closest && e.target.closest('.tsbar button[data-a]');
  if (bb) { const bar = bb.closest('.tsbar'); if (bb.dataset.a === 'dlg') tsDialog(bar); else { TS[bar.dataset.k] = []; tsSave(); tsRedo(); } return; }
  const th = e.target.closest && e.target.closest('#view thead th.ts-h'); if (!th || e.target.closest('button,input,select,a,.fbtn')) return;
  e.preventDefault(); tsClick(th, e.shiftKey || e.ctrlKey || e.metaKey);
});
(function tsWatch() {
  const go = () => { const v = document.getElementById('view'); if (!v) return setTimeout(go, 300);
    TS_OBS = new MutationObserver(() => { if (TS_BUSY) return; clearTimeout(TS_T); TS_T = setTimeout(tsEnhance, 30); }); TS_OBS.observe(v, { childList: true, subtree: true }); tsEnhance(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
