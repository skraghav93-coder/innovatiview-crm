/* [28] DATA SAFETY - what did not save, cell history, edit conflicts, duplicates, data health
   [28.1] "Not saved" list: rows the database refused, with the reason; Retry, Download, Discard. */

const TLABEL = t => { const sh = Object.keys(SHEET_TABLES).find(k => SHEET_TABLES[k].table === t); return sh || t.replace(/_/g, ' '); };
function rejDesc(r) { const x = r.row || {}; return [x.project_id || x.project_code || '', x.center_code || x.group_key || x.code || x.name || '', x.exam_date && !/^1900/.test(x.exam_date) ? x.exam_date : '', x.op_no ? 'OP ' + x.op_no : ''].filter(Boolean).join(' · '); }
function rejOpen() {
  const L = SBX.rejList();
  if (!L.length) return toast(SBX.busy() ? 'Saving...' : 'Everything is saved.');
  const by = {}; L.forEach(r => { by[r.msg] = (by[r.msg] || 0) + 1; });
  openModal('Not saved (' + L.length + ')',
    `<p class="lead">These rows are on your screen and kept in this browser, but the database refused them. Nothing else is affected.</p>
     <ul>${Object.entries(by).map(([m, n]) => `<li><b>${n}</b> row(s): ${esc(m)}</li>`).join('')}</ul>
     <div class="tw" style="max-height:300px"><table><thead><tr><th>Sheet / table</th><th>Row</th><th>Reason</th></tr></thead><tbody>${
       L.slice(0, 300).map(r => `<tr><td>${esc(TLABEL(r.t))}</td><td>${esc(rejDesc(r))}</td><td>${esc(r.msg)}</td></tr>`).join('')}</tbody></table></div>${L.length > 300 ? `<p class="muted">First 300 of ${L.length}; Download has all.</p>` : ''}
     <p class="muted">Fix the cause (for example ask an Admin to assign the centers to you) and press Retry. Discard removes these changes from this browser and reloads what the database holds.</p>`,
    `<button class="btn ghost" onclick="closeModal()">Close</button><button class="btn ghost" onclick="rejDownload()">Download</button><button class="btn ghost" onclick="rejDiscard()">Discard and reload</button><button class="btn or" onclick="closeModal();SBX.retryAll()">Retry</button>`);
}
function rejDownload() {
  const L = SBX.rejList(), cols = [...new Set(L.flatMap(r => Object.keys(r.row || {}).filter(c => c !== 'extra')))];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Sheet / table', 'Reason', ...cols], ...L.map(r => [TLABEL(r.t), r.msg, ...cols.map(c => r.row[c] ?? '')])]), 'Not saved');
  XLSX.writeFile(wb, 'not_saved_' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.xlsx');
}
async function rejDiscard() {
  if (!confirm('Remove the ' + SBX.rejCount() + ' unsaved row(s) from this browser and reload what the database holds?')) return;
  await SBX.dropAll(); location.reload();
}
document.addEventListener('click', e => { if (e.target && e.target.id === 'syncst') rejOpen(); });

/* ===== [28.2] Cell history: right-click a cell of a calling sheet, the Guard List or the OP List ===== */
function histRowKey(p, sheet, rk) {   // the same row name the database writes into the change log (log_changes)
  const sv = curSvc(p), def = SHEET_TABLES[sheet]; if (!def) return null; const a = String(rk).split('|');
  if (def.kind === 'op') return { key: `${sv} ${sheet} ${a[0]} ${sheetDayIso(p, +a[1])} OP ${a[2]}`, center: a[0] };
  if (def.kind === 'ex') return { key: `${sv} ${sheet} ${a[0]} ${sheetDayIso(p, +a[1])}`, center: a[0] };
  if (def.kind === 'ctr') return { key: `${sv} ${sheet} ${a[0]}`, center: a[0] };
  return { key: `${sv} ${sheet} ${rk}`, center: '' };
}
async function cellHistory(td) {
  const tr = td.closest('tr[data-rk]'); if (!tr) return; const p = getP(S.pid); if (!p) return;
  const sheet = S.view === 'ops' ? S.otab : S.gs, def = SHEET_TABLES[sheet]; if (!def) return;
  const label = td.dataset.label, cols = S.view === 'ops' ? opCols(p, cmapOf(p)) : (GRPC && GRPC.cols) || [], k = cols.find(c => c[0] === label);
  const col = k && k[1] && k[1][0] !== '@' && k[1][0] !== '$' ? def.cols[k[1]] : null;
  if (!col) return toast(label + ': this value is worked out by the app, so it has no typed history.');
  const h = histRowKey(p, sheet, tr.dataset.rk);
  openModal('History - ' + label, '<p class="muted">Loading...</p>');
  const { data, error } = await sb.rpc('cell_history', { p_table: def.table, p_project: p.code, p_center: h.center, p_row_key: h.key, p_col: col });
  if (error) { $('#mb').innerHTML = `<p>${esc(/function .* does not exist|cell_history/i.test(error.message) ? 'Run supabase/sql_021-028_speed_calling.sql (part 021) to switch history on.' : error.message)}</p>`; return; }
  $('#mb').innerHTML = `<p class="muted">${esc(h.key)}</p>` + ((data || []).length ? `<div class="tw" style="max-height:360px"><table><thead><tr><th>When</th><th>Who</th><th>From</th><th>To</th></tr></thead><tbody>${
    data.map(x => `<tr><td>${esc(new Date(x.at).toLocaleString('en-IN'))}</td><td>${esc(x.actor_name || x.actor_email || 'system')}</td><td>${esc(x.old_value ?? '')}</td><td>${esc(x.new_value ?? (x.action === 'deleted' ? '(row deleted)' : ''))}</td></tr>`).join('')}</tbody></table></div>` : '<p>No changes recorded for this cell yet.</p>');
}
/* right-click on a row of a calling sheet / Guard List / OP List: history of the cell, files of the row */
document.addEventListener('contextmenu', e => {
  const td = e.target.closest && e.target.closest('#view td[data-label]'); if (!td || !td.closest('tr[data-rk]')) return;
  if (!['ops', 'glist', 'olist'].includes(S.view)) return;
  e.preventDefault(); ctxClose();
  const m = document.createElement('div'); m.id = 'ctxm'; m.className = 'card'; m.style.cssText = `position:fixed;z-index:999;left:${e.clientX}px;top:${e.clientY}px;padding:4px;min-width:200px;box-shadow:0 6px 20px rgba(0,0,0,.18)`;
  m.innerHTML = `<button class="btn ghost sm" style="display:block;width:100%;text-align:left">History of "${esc(td.dataset.label)}"</button><button class="btn ghost sm" style="display:block;width:100%;text-align:left">Files of this row</button>`;
  const [h, f] = m.querySelectorAll('button'); h.onclick = () => { ctxClose(); cellHistory(td); }; f.onclick = () => { ctxClose(); filesOpen(td.closest('tr').dataset.rk); };
  document.body.appendChild(m);
});
const ctxClose = () => { const m = $('#ctxm'); if (m) m.remove(); };
document.addEventListener('click', e => { if (!e.target.closest || !e.target.closest('#ctxm')) ctxClose(); });

/* ===== [28.6] Files of a row (photos, dockets, recordings): Supabase Storage, bucket "files", by project / sheet / row ===== */
const fPath = rk => { const p = getP(S.pid), sheet = S.view === 'ops' ? S.otab : S.gs; return [p.code, curSvc(p) + ' ' + sheet, rk].map(x => String(x).replace(/[\/|]/g, '~')).join('/'); };
async function filesOpen(rk) {
  const dir = fPath(rk); openModal('Files - ' + rk.split('|').join(' / '), '<p class="muted">Loading...</p>');
  const { data, error } = await sb.storage.from('files').list(dir, { limit: 200, sortBy: { column: 'created_at', order: 'desc' } });
  if (error) { $('#mb').innerHTML = `<p>${esc(error.message)}</p><p class="muted">Run 021 to create the "files" storage.</p>`; return; }
  const L = (data || []).filter(f => f.name && !f.name.startsWith('.'));
  $('#mb').innerHTML = `<div class="tw"><table><thead><tr><th>File</th><th>Size</th><th>Added</th><th></th></tr></thead><tbody>${L.map(f => `<tr><td>${esc(f.name)}</td><td>${f.metadata && f.metadata.size ? Math.ceil(f.metadata.size / 1024) + ' KB' : ''}</td><td>${f.created_at ? esc(new Date(f.created_at).toLocaleString('en-IN')) : ''}</td><td><button class="btn ghost sm" onclick="fileGet('${esc(dir)}','${esc(f.name)}')">Open</button> <button class="btn ghost sm" onclick="fileDel('${esc(dir)}','${esc(f.name)}','${esc(rk)}')">Delete</button></td></tr>`).join('') || '<tr><td colspan="4" class="empty">No files yet.</td></tr>'}</tbody></table></div>
    <div class="row" style="margin-top:10px"><input type="file" id="f_up" multiple accept="image/*,application/pdf,audio/*,.xlsx,.xls,.csv,.doc,.docx"><button class="btn or" onclick="fileUp('${esc(rk)}')">Upload</button></div><p class="muted">Up to 10 MB a file. Photos taken on a phone can be uploaded straight from the camera.</p>`;
}
async function fileUp(rk) {
  const fs = [...(($('#f_up') || {}).files || [])]; if (!fs.length) return toast('Choose a file first.', true);
  const dir = fPath(rk); let ok = 0;
  for (const f of fs) { if (f.size > 10 * 1024 * 1024) { toast(f.name + ' is over 10 MB.', true); continue; }
    const name = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '_' + f.name.replace(/[^\w.\- ]+/g, '_');
    const { error } = await sb.storage.from('files').upload(dir + '/' + name, f, { upsert: false }); if (error) toast(f.name + ': ' + error.message, true); else ok++; }
  if (ok) toast(ok + ' file(s) uploaded.'); filesOpen(rk);
}
async function fileGet(dir, name) { const { data, error } = await sb.storage.from('files').createSignedUrl(dir + '/' + name, 600); if (error) return toast(error.message, true); window.open(data.signedUrl, '_blank'); }
async function fileDel(dir, name, rk) { if (!confirm('Delete ' + name + '?')) return; const { error } = await sb.storage.from('files').remove([dir + '/' + name]); if (error) return toast(error.message, true); filesOpen(rk); }

/* ===== [28.3] Duplicates: the same operator mobile (or SeQRView number) on two rows of the same exam date ===== */
let DUP = null;   // {rev, keys:Set, list}
function dupScan(p) {
  if (DUP && DUP.rev === DATA_REV && DUP.p === p.code + curSvc(p)) return DUP;
  const st = (db.opc || {})[p.code + '|' + curSvc(p) + '|Operator Calling'] || {}, seen = new Map();
  Object.keys(st).forEach(k => { const r = st[k] || {}, d = String(k).split('|')[1];
    [['num', 'Operator number'], ['sqn', 'SeQRView number']].forEach(([f, what]) => { const n = String(r[f] || '').replace(/\D/g, '').slice(-10); if (n.length !== 10) return;
      const key = d + '|' + n; if (!seen.has(key)) seen.set(key, []); seen.get(key).push({ k, what, n, name: r.name || '' }); }); });
  const list = [], keys = new Set();
  seen.forEach((v, key) => { const rows = [...new Set(v.map(x => x.k))]; if (rows.length > 1) { rows.forEach(x => keys.add(x)); list.push({ day: +key.split('|')[0], n: v[0].n, rows: v }); } });
  return (DUP = { rev: DATA_REV, p: p.code + curSvc(p), keys, list });
}
const dupRow = r => { if (S.otab !== 'Operator Calling') return ''; const p = getP(S.pid); return p && dupScan(p).keys.has(r.k) ? 'dup' : ''; };
function dupOpen() {
  const p = getP(S.pid); if (!p) return; const L = dupScan(p).list;
  openModal('Same number on more than one row (' + L.length + ')', L.length ? `<p class="lead">One person cannot work two centers on the same date. Rows are marked in red on the sheet.</p><div class="tw" style="max-height:360px"><table><thead><tr><th>Exam date</th><th>Number</th><th>Rows (center | OP #)</th></tr></thead><tbody>${
    L.map(x => `<tr><td>${esc(dayLbl(p, x.day))}</td><td>${esc(x.n)}</td><td>${x.rows.map(y => esc(y.k.split('|')[0] + ' OP ' + y.k.split('|')[2] + (y.name ? ' (' + y.name + ')' : '') + (y.what === 'SeQRView number' ? ' [SeQRView no]' : ''))).join('<br>')}</td></tr>`).join('')}</tbody></table></div>` : '<p>No number is used twice on the same date.</p>');
}

/* ===== [28.4] Data health: what is still missing in a project, line by line ===== */
function healthRows(p) {
  const out = [], add = (sev, what, svc, c, extra) => out.push({ sev, what, svc, c: c ? c.code : '', name: c ? c.name || '' : '', extra: extra || '' });
  const today = new Date().toISOString().slice(0, 10), dates = projDates(p), next = dates.findIndex(d => d >= today);
  const S0 = S.svc;
  try {
    (p.services || []).filter(sv => sv !== 'CSO' || !csoFromBio(p)).forEach(sv => {
      S.svc = sv; const L = lst(p); if (!L.length && sv !== 'CSO') add('High', 'No center list uploaded', sv);
      const st = (db.opc || {})[p.code + '|' + sv + '|Operator Calling'] || {}, as = asgMap(p, sv);
      L.forEach(c => {
        if (!c.vc) add('High', 'No vendor (VC Code)', sv, c);
        if (sv === 'Biometric' && (p.services || []).includes('CSO') && !c.jvc) add('Medium', 'No JCO vendor', sv, c);
        if (!c.ch) add('Low', 'No City Head', sv, c);
        if (!(as[c.code] || {}).rm) add('Medium', 'No RM', sv, c);
        if (next >= 0) { const x = calcCenter(p, c), dy = x.days[next] || { m: 0 }; let noName = 0, noNum = 0;
          for (let n = 1; n <= dy.m; n++) { const r = st[c.code + '|' + next + '|' + n] || {}; if (!r.name) noName++; if (!r.num) noNum++; }
          if (noName) add('High', `${noName} operator(s) without name for ${dayLbl(p, next)}`, sv, c);
          else if (noNum) add('High', `${noNum} operator(s) without number for ${dayLbl(p, next)}`, sv, c); }
      });
    });
  } finally { S.svc = S0; }
  const ord = { High: 0, Medium: 1, Low: 2 }; return out.sort((a, b) => ord[a.sev] - ord[b.sev]);
}
let HQ = '';
function vHealth() {
  const ps = db.projects.filter(p => p.status !== 'Archived'), p = getP(S.pid) || null;
  const head = `<h2>Data health</h2><p class="lead">What is still missing, center by center. Fix it on the sheet named in each line.</p><div class="card"><div class="row">${pSel(ps, 'S.pid=this.value;render()')}${p ? `<button class="btn ghost" onclick="healthExport()">Export</button>` : ''}</div></div>`;
  if (!p) return head + '<div class="empty">Select a project.</div>';
  const R = healthRows(p), by = {}; R.forEach(r => { by[r.what.replace(/^\d+ /, 'N ')] = (by[r.what.replace(/^\d+ /, 'N ')] || 0) + 1; });
  const list = R.filter(r => !HQ || r.what === HQ || r.what.replace(/^\d+ /, 'N ') === HQ);
  return head + `<div class="card"><div class="row" style="flex-wrap:wrap;gap:6px">${Object.entries(by).map(([w, n]) => `<button class="btn ghost sm ${HQ === w ? 'or' : ''}" onclick="HQ=HQ==='${esc(w).replace(/'/g, '')}'?'':'${esc(w).replace(/'/g, '')}';render()">${esc(w)}: ${n}</button>`).join('') || '<span>All complete.</span>'}</div>
   <div class="tw"><table><thead><tr><th>Priority</th><th>Service</th><th>Center</th><th>Center name</th><th>What is missing</th></tr></thead><tbody>${
   list.slice(0, 500).map(r => `<tr><td><span class="pill ${r.sev === 'High' ? 'Cancelled' : r.sev === 'Medium' ? 'Upcoming' : 'Completed'}">${r.sev}</span></td><td>${esc(r.svc)}</td><td>${esc(r.c)}</td><td>${esc(r.name)}</td><td>${esc(r.what)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Nothing missing.</td></tr>'}</tbody></table></div>${list.length > 500 ? `<p class="muted">First 500 of ${list.length}; Export has all.</p>` : ''}</div>`;
}
function healthExport() { const p = getP(S.pid); const R = healthRows(p); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Priority', 'Service', 'Center', 'Center name', 'What is missing'], ...R.map(r => [r.sev, r.svc, r.c, r.name, r.what])]), 'Data health'); XLSX.writeFile(wb, fsafe(p.code) + '_data_health.xlsx'); }

/* ===== [28.5] Backups (Super Admin): list, back up now, download a table, put one project back ===== */
let BK = null;
async function bkLoad() { BK = { loading: true }; render(); const { data, error } = await sb.functions.invoke('daily-backup', { body: { action: 'list' } }); BK = error ? { error: error.message } : data; render(); }
function vBackups() {
  if (!BK) { setTimeout(bkLoad, 0); BK = { loading: true }; }
  const restorable = ['operator_calling', 'mock_calling', 'tv_data_download_calling', 'exam_day_calling', 'guard_list', 'op_list', 'centers', 'center_assignments', 'calling_log'];
  const L = (BK && BK.backups) || [];
  return `<h2>Backups</h2><p class="lead">Every table is copied once a day and kept for 30 days. You can download a copy, or put back one project's rows of one sheet as they were on a day.</p>
  <div class="card"><div class="row"><button class="btn or" onclick="bkRun()">Back up now</button><button class="btn ghost" onclick="bkLoad()">Refresh</button></div>
  ${BK && BK.loading ? '<p class="muted">Loading...</p>' : BK && BK.error ? `<p>${esc(BK.error)}</p><p class="muted">Deploy the daily-backup function and run 021 (see README).</p>` : ''}
  <div class="tw"><table><thead><tr><th>Date</th><th>Tables</th><th>Rows</th><th>Problems</th><th></th></tr></thead><tbody>${L.map(b => { const s = b.summary || {}, d = s.done || {}, f = s.failed || {};
    return `<tr><td>${esc(b.date)}</td><td>${Object.keys(d).length}</td><td>${Object.values(d).reduce((a, n) => a + n, 0)}</td><td>${esc(Object.keys(f).join(', '))}</td><td><select onchange="if(this.value)bkGet('${esc(b.date)}',this.value);this.value=''"><option value="">Download...</option>${Object.keys(d).map(t => `<option>${t}</option>`).join('')}</select></td></tr>`; }).join('') || '<tr><td colspan="5" class="empty">No backups yet.</td></tr>'}</tbody></table></div></div>
  <div class="card"><h3>Put back one project</h3><p>Rows of the chosen project in the chosen sheet are set back to the backup. Rows added since stay as they are. Everything else is untouched.</p>
  <div class="row"><select id="bk_d">${L.map(b => `<option>${esc(b.date)}</option>`).join('')}</select><select id="bk_t">${restorable.map(t => `<option value="${t}">${esc(TLABEL(t))}</option>`).join('')}</select><select id="bk_p">${db.projects.map(p => `<option value="${esc(p.code)}">${esc(p.code)}</option>`).join('')}</select><button class="btn or" onclick="bkRestore()">Put back</button></div></div>`;
}
async function bkRun() { toast('Backing up all tables... this can take a minute.'); const { data, error } = await sb.functions.invoke('daily-backup', { body: { action: 'run' } }); if (error) return toast('Backup failed: ' + error.message, true); toast('Backup done: ' + Object.keys(data.done || {}).length + ' tables' + (Object.keys(data.failed || {}).length ? ', problems: ' + Object.keys(data.failed).join(', ') : ''), !!Object.keys(data.failed || {}).length); bkLoad(); }
async function bkGet(date, t) { const { data, error } = await sb.storage.from('backups').createSignedUrl(`${date}/${t}.json`, 300); if (error) return toast(error.message, true); window.open(data.signedUrl, '_blank'); }
async function bkRestore() {
  const date = $('#bk_d').value, table = $('#bk_t').value, project = $('#bk_p').value; if (!date) return toast('No backup to use yet.', true);
  if (!confirm(`Put back ${TLABEL(table)} of ${project} as it was on ${date}? Current values of those rows are replaced.`)) return;
  const { data, error } = await sb.functions.invoke('daily-backup', { body: { action: 'restore', date, table, project } });
  if (error || data.error) return toast('Not restored: ' + ((error && error.message) || data.error), true);
  toast(`${data.rows} row(s) put back. Reloading...`); setTimeout(() => location.reload(), 1500);
}
