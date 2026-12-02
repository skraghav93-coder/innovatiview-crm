/* [27] SHEET BULK UPLOAD - every calling sheet and the Guard / OP List can be filled from a file
   Download the template: the rows in the current filter, their key columns and every column this login may edit, with today's values.
   Change it and upload it. Rows are matched by their key (Center Code, Exam Date, OP #; or State, City, VC Code).
   Empty cells are left as they are; a value is checked like a typed one (dropdown choices, 10 digit mobile, 6 digit PIN, dates).
   Each column follows the same edit rights as on screen, so a file cannot change what the login could not type.
   Operator Calling keeps its own "Bulk upload (RM, AM, operators)" as well. */

/* ===== [27.1] What the open sheet offers: rows, keys and the columns this login may edit ===== */
function suCtx() {
  const p = getP(S.pid); if (!p) return null;
  if (S.view === 'glist' || S.view === 'olist') {
    const g = GRPC; if (!g || !g.p || g.p.code !== p.code) return null;
    const act = Object.keys(GG).filter(k => GG[k]);
    const rows = g.rows.filter(r => act.every(j => g.cols[j] && fmatch(GG[j], opVal(g.cols[j], r))));
    const cols = g.cols.filter(k => k[1] && k[1][0] !== '$');
    return { p, sheet: S.gs, kind: 'grp', rows, keys: ['State', 'City', 'VC Code'], keyOf: r => [r.state, r.city, r.vc],
      rowKey: v => v.map(x => String(x ?? '').trim()).join('|'), cols, can: (k, r) => grpCanEdit(k, r), store: g.store };
  }
  if (S.view !== 'ops' || !SHEET_TABLES[S.otab]) return null;
  const sheet = S.otab, cm = cmapOf(p), all = opCols(p, cm), rows = opScan(p, all, cm, 0, 1e9).page;
  const ed = canOpsEdit(), sp = isSpecial(), adm = ADMIN_BULK[sheet] || [];
  const cols = all.filter(k => {
    if (!k[1] || k[1][0] === '$') return false;
    if (k[1][0] === '@') return !sp && k[1] !== '@$rm' && k[1] !== '@$am' && (k[1] !== '@csup' || canCsup());   // RM / AM: the RM, AM and operators upload
    return !adm.includes(k[1]) && !['age', 'sqst', 'sqon'].includes(k[1]);   // Admin bulk data and SeQRView values have their own way in
  });
  const can = k => ed && (!sp || spEdit(sheet, colKey(p, k[0])));
  const op = sheet === 'Operator Calling', ex = op || sheet === 'Exam day Calling';
  return { p, sheet, kind: 'ops', rows, keys: op ? ['Center Code', 'Exam Date', 'OP #'] : ex ? ['Center Code', 'Exam Date'] : ['Center Code'],
    keyOf: r => op ? [r.c, dayIso(p, r.d), r.n] : ex ? [r.c, dayIso(p, r.d)] : [r.c],
    rowKey: v => { const c = String(v[0] ?? '').trim(); if (!ex) return c; const iso = bulkIso(p, suDmy(v[1])); if (!iso) return null; const d = projDates(p).indexOf(iso); return op ? c + '|' + d + '|' + (+v[2] || 0) : c + '|' + d; },
    cols, can, store: opK(p) };
}
/* 01-12-2026 or 01/12/2026 (day first, as typed in India) -> 2026-12-01 */
const suDmy = v => { const m = String(v ?? '').trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/); return m ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : v; };
/* labels that repeat (Sent / Received in Mock Calling) get #2, #3 ... so every column of the file is unique */
function suHeads(cols) { const seen = {}; return cols.map(k => { const n = seen[k[0]] = (seen[k[0]] || 0) + 1; return n === 1 ? k[0] : k[0] + ' #' + n; }); }
const suEditable = c => c.cols.filter(k => c.rows.length ? c.rows.some(r => c.can(k, r)) : c.can(k, {}));

/* ===== [27.2] Screen ===== */
function suOpen() {
  const c = suCtx(); if (!c) return toast('Open a sheet and select a project first.', true);
  const E = suEditable(c); if (!E.length) return toast('Your login cannot edit any column of ' + c.sheet + '.', true);
  openModal('Bulk upload - ' + c.sheet,
    `<p class="lead">1. Download the template: ${c.rows.length} row(s) in the current filter, with ${E.length} column(s) you can edit.<br>2. Fill or change values; keep the first columns (${c.keys.join(', ')}) as they are.<br>3. Upload it.</p>
     <p class="muted">Empty cells are left unchanged. Dropdown columns take only their listed choices; mobile numbers follow the 10 digit rule.</p>
     <table class="qa"><tr><td>File</td><td><input type="file" id="su_file" accept=".xlsx,.xls,.csv"></td></tr></table><div id="su_res"></div>`,
    `<button class="btn ghost" onclick="closeModal()">Close</button><button class="btn ghost" onclick="suTemplate()">Download template</button><button class="btn or" onclick="suUpload()">Upload</button>`);
}
function suTemplate() {
  const c = suCtx(); if (!c) return; const E = suEditable(c), H = suHeads(c.cols), eh = E.map(k => H[c.cols.indexOf(k)]);
  const val = (k, r) => { const v = k[1][0] === '@' ? k[2](r) : r[k[1]]; return v ?? ''; };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[...c.keys, ...eh], ...c.rows.map(r => [...c.keyOf(r), ...E.map(k => val(k, r))])]), 'Data');
  const notes = E.filter(k => Array.isArray(k[2]) || (k[3] || {}).t || PHK.includes(k[1])).map(k => [H[c.cols.indexOf(k)], Array.isArray(k[2]) ? 'One of: ' + k[2].join(' / ') : ((k[3] || {}).t === 'date' ? 'Date (YYYY-MM-DD)' : (k[3] || {}).t === 'pin' ? '6 digit PIN' : '10 digit mobile')]);
  if (notes.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Column', 'Allowed values'], ...notes]), 'Allowed values');
  XLSX.writeFile(wb, fsafe(c.p.code) + '_' + c.sheet.replace(/ /g, '_') + '_upload.xlsx');
}
function suUpload() {
  const f = $('#su_file') && $('#su_file').files[0]; if (!f) return toast('Select a file first.', true);
  const rd = new FileReader(); rd.onload = ev => { try {
    const wb = XLSX.read(ev.target.result, { type: 'array' }), objs = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
    const c = suCtx(); if (!c) return toast('Open the sheet again and retry.', true);
    const res = suApply(c, objs);
    if (res.cells) { save(); render(); }
    const msg = `${res.rows} row(s), ${res.cells} value(s) applied and being saved` + (res.nokey ? `; ${res.nokey} row(s) not found` : '') + (res.denied ? `; ${res.denied} value(s) you cannot edit` : '') + (res.bad.length ? `; ${res.bad.length} value(s) not valid` : '') + '.';
    toast(msg, !!(res.nokey || res.denied || res.bad.length));
    const box = $('#su_res'); if (box) box.innerHTML = `<p>${esc(msg)}</p>` + (res.bad.length ? `<div class="tw" style="max-height:200px"><table><thead><tr><th>Row</th><th>Column</th><th>Problem</th></tr></thead><tbody>${res.bad.slice(0, 100).map(b => `<tr><td>${b[0]}</td><td>${esc(b[1])}</td><td>${esc(b[2])}</td></tr>`).join('')}</tbody></table></div>` : '');
  } catch (e) { toast('Error: ' + e.message, true); } }; rd.readAsArrayBuffer(f);
}

/* ===== [27.3] Applying a file (also used by the tests) ===== */
function suClean(k, v) {
  const t = (k[3] || {}).t || '';
  let s = String(v ?? '').trim(); if (!s) return { skip: true };
  if ((t === 'date' || /\bdate\b/i.test(k[0])) && /^\d{5}$/.test(s)) s = new Date(Math.round((+s - 25569) * 864e5)).toISOString().slice(0, 10);   // an Excel date
  if (Array.isArray(k[2])) { const o = k[2].find(x => String(x).toLowerCase() === s.toLowerCase()); if (o === undefined) return { err: 'not one of: ' + k[2].join(' / ') }; s = o; }
  if (t === 'mob' || PHK.includes(k[1])) { if (!mobileOk(s)) return { err: MOBILE_RULE }; s = normMobile(s); }
  if (TIMEK.includes(k[1])) { const tm = normTime(v); if (tm === null) return { err: TIME_RULE }; s = tm; }
  if (t === 'pin' && !/^[1-9]\d{5}$/.test(s)) return { err: 'a PIN code has 6 digits and does not start with 0' };
  if (t === 'date' || /\bdate\b/i.test(k[0])) s = suDmy(s);
  if (t === 'date' && !ISO_D.test(s)) { const d = new Date(s); if (isNaN(d)) return { err: 'not a date (use YYYY-MM-DD)' }; s = d.toISOString().slice(0, 10); }
  return { v: s };
}
function suApply(c, objs) {
  const res = { rows: 0, cells: 0, nokey: 0, denied: 0, bad: [] }, H = suHeads(c.cols), byKey = new Map();
  c.rows.forEach(r => { const k = c.rowKey(c.keyOf(r)); if (k !== null) byKey.set(k, r); });
  const st = ((db.opc = db.opc || {})[c.store] = db.opc[c.store] || {}), as = c.kind === 'ops' ? asgMapW(c.p) : null;
  objs.forEach((o, i) => {
    const rk = c.rowKey(c.keys.map(h => o[h])), r = rk === null ? null : byKey.get(rk);
    if (!r) { res.nokey++; return; }
    let any = false;
    c.cols.forEach((k, j) => {
      const h = H[j]; if (!(h in o)) return;
      const cl = suClean(k, o[h]); if (cl.skip) return;
      if (!c.can(k, r)) { res.denied++; return; }
      if (cl.err) { res.bad.push([i + 2, h, cl.err]); return; }
      if (k[1][0] === '@') { const a = (as[r.c] = as[r.c] || {}), f = k[1].slice(1); if (a[f] === cl.v) return; a[f] = cl.v; }   // center fields kept with the RM / AM assignment
      else { const row = (st[r.k] = st[r.k] || {}); if (row[k[1]] === cl.v) return; const was = row[k[1]]; row[k[1]] = cl.v; if (k[1] === 'num' && c.sheet === 'Operator Calling' && normMobile(was || '') !== normMobile(cl.v)) opNumReset(c.p, r.k, row); }
      res.cells++; any = true;
    });
    if (any) res.rows++;
  });
  return res;
}
const suButton = () => '<button class="btn ghost" onclick="suOpen()">⬆ Bulk upload</button>';
