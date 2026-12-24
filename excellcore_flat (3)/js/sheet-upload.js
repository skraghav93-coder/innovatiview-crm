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
    if (k[1][0] === '@') return !sp && k[1] !== '@$rm' && k[1] !== '@$am' && k[1] !== '@csup';   // RM / AM: the RM, AM and operators upload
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
    const wb = xlRead(ev.target.result), objs = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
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


/* ===== [47] Google Sheets copy: a fallback when the portal or the database has a problem =====
   Create: every sheet of the project (each service) becomes a tab in one Google spreadsheet in the person's Drive, with the same columns
   as the bulk upload (they can be changed) plus "ⓘ" columns to read; option columns get drop-downs. A hidden copy of each tab keeps the
   values as they were made, so "Bring changes back" writes only cells changed in Google (never older values over newer portal ones),
   through the same checks and rights as a bulk upload. */
const GS_OPS = ['Operator Calling', 'Mock Calling', 'Exam day Calling', 'TV Data Download Calling'];
const GS_GRP = { Biometric: ['OP List', 'olist'], Frisking: ['Guard List', 'glist'], CSO: ['OP List', 'olist', 'CSO List'] };
const GS_SV = { Biometric: 'Bio', Frisking: 'Frisking', CSO: 'CSO' };
let GS_TOKEN = null, GS_EXP = 0;
const canGs = p => !!p && (canCreateProjects() || (ROLE === 'Project Manager' && typeof opMine === 'function' && opMine(p)));
function gsLoad() { return new Promise((ok, no) => { if (window.google && google.accounts && google.accounts.oauth2) return ok();
  const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = () => ok(); s.onerror = () => no(new Error('Google sign-in could not load (network)')); document.head.appendChild(s); }); }
async function gsToken() {
  if (GS_TOKEN && Date.now() < GS_EXP - 60000) return GS_TOKEN;
  if (!GOOGLE_CLIENT_ID) throw new Error('Google is not set up yet: a Super Admin adds the Google OAuth client ID in js/config.js (see the README).');
  await gsLoad();
  return new Promise((ok, no) => { const c = google.accounts.oauth2.initTokenClient({ client_id: GOOGLE_CLIENT_ID, scope: 'https://www.googleapis.com/auth/drive.file',
    callback: r => { if (r.error) return no(new Error(r.error_description || r.error)); GS_TOKEN = r.access_token; GS_EXP = Date.now() + (+r.expires_in || 3600) * 1000; ok(GS_TOKEN); },
    error_callback: e => no(new Error(e && (e.message || e.type) || 'Google sign-in was closed')) });
    c.requestAccessToken(); });
}
async function gsApi(url, body, method) {
  const t = await gsToken(), r = await fetch(url, { method: method || (body ? 'POST' : 'GET'), headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error((j.error && j.error.message) || 'Google answered ' + r.status); return j;
}
/* run fn with the portal looking at one sheet of the project (filters off), then put everything back */
function gsWith(p, svc, view, sheet, fn) {
  const k = { pid: S.pid, svc: S.svc, otab: S.otab, view: S.view, gs: S.gs, GF, GG: typeof GG !== 'undefined' ? GG : null };
  try { S.pid = p.code; S.svc = svc; S.view = view; if (view === 'ops') S.otab = sheet; GF = {}; if (typeof GG !== 'undefined') GG = {}; return fn(); }
  finally { S.pid = k.pid; S.svc = k.svc; S.otab = k.otab; S.view = k.view; S.gs = k.gs; GF = k.GF; if (k.GG !== null) GG = k.GG; }
}
const gsTitle = t => t.replace(/[\[\]\*\?\/\\:]/g, ' ').slice(0, 90);
/* the tabs of a project: [title, meta, rows (header first), option lists per column] */
function gsTabs(p) {
  const out = [];
  (p.services || []).forEach(svc => {
    GS_OPS.forEach(sheet => {
      if (!SHEET_TABLES[sheet] || (sheet === 'TV Data Download Calling' && svc !== 'Biometric')) return;
      gsWith(p, svc, 'ops', sheet, () => {
        const c = suCtx(); if (!c || !c.rows.length) return;
        const H = suHeads(c.cols), cm = cmapOf(p), all = opCols(p, cm), info = all.filter(k => k[0] && !c.cols.includes(k) && !c.keys.includes(k[0]));
        const val = (k, r) => { const v = k[1] && k[1][0] === '@' ? k[2](r) : k[1] ? r[k[1]] : ''; return v ?? ''; };
        const head = [...c.keys, ...H, ...info.map(k => 'ⓘ ' + k[0])];
        const rows = c.rows.map(r => [...c.keyOf(r), ...c.cols.map(k => val(k, r)), ...info.map(k => { try { return opVal(k, r) ?? ''; } catch (e) { return ''; } })].map(v => String(v ?? '')));
        out.push({ title: gsTitle(GS_SV[svc] + ' - ' + sheet), meta: { sheet, svc, view: 'ops' }, rows: [head, ...rows], opts: head.map((h, i) => { const k = c.cols[i - c.keys.length]; return k && Array.isArray(k[2]) ? k[2] : null; }), keys: c.keys.length, edit: H.length });
      });
    });
    const g = GS_GRP[svc]; if (!g) return;
    gsWith(p, svc, g[1], g[0], () => {
      try { grpView(g[0], svc, g[2] || g[0]); } catch (e) { return; }
      const c = suCtx(); if (!c || !c.rows.length) return; const H = suHeads(c.cols);
      const val = (k, r) => { try { return opVal(k, r) ?? ''; } catch (e) { return ''; } };
      out.push({ title: gsTitle(GS_SV[svc] + ' - ' + (g[2] || g[0])), meta: { sheet: g[0], svc, view: g[1], title: g[2] || g[0] }, rows: [[...c.keys, ...H], ...c.rows.map(r => [...c.keyOf(r), ...c.cols.map(k => val(k, r))].map(v => String(v ?? '')))],
        opts: [...c.keys.map(() => null), ...c.cols.map(k => Array.isArray(k[2]) ? k[2] : null)], keys: c.keys.length, edit: H.length });
    });
    if (svc !== 'CSO') {   // the center list: to read (it changes only by its own upload)
      const L = (db.sheets[p.code] || {})[svc] || []; if (!L.length) return;
      const head = ['ⓘ Center Code', 'ⓘ Center Name', 'ⓘ City', 'ⓘ State', 'ⓘ Address', 'ⓘ VC Code', 'ⓘ ZM', 'ⓘ City Head', 'ⓘ CSUP Name / Number', 'ⓘ Center Contact'];
      out.push({ title: gsTitle(GS_SV[svc] + ' - Center list (to read)'), meta: { sheet: 'Center list', svc, view: 'read' },
        rows: [head, ...L.map(c => [c.code, c.name, c.city, c.state, c.addr, c.vc, c.zm, c.ch, typeof csupOf === 'function' ? csupOf(p, c) : '', c.contact].map(v => String(v ?? '')))], opts: head.map(() => null), keys: 0, edit: 0 });
    }
  });
  return out;
}
async function gsCreate(code) {
  const p = getP(code); if (!canGs(p)) return toast('Only Super Admin, Admin or this project\'s PM can make the copy.', true);
  const box = document.getElementById('gs_box'); const say = t => { if (box) box.innerHTML = `<p class="muted">${esc(t)}</p>`; };
  try {
    say('Reading the sheets of the project...'); if (typeof SBX !== 'undefined' && SBX.projReady && !SBX.projReady(p.code)) await SBX.loadProject(p.code);
    const T = gsTabs(p); if (!T.length) throw new Error('This project has no sheet rows to copy yet.');
    say('Making the Google spreadsheet (' + T.length + ' tabs)...');
    const when = new Date().toLocaleString('en-IN'), sheets = [{ properties: { title: 'About this copy', index: 0 } },
      ...T.map(t => ({ properties: { title: t.title, gridProperties: { frozenRowCount: 1, frozenColumnCount: Math.max(1, t.keys), rowCount: t.rows.length + 5, columnCount: Math.max(t.rows[0].length, 1) } } })),
      ...T.map((t, i) => ({ properties: { title: '_base' + i, hidden: true, gridProperties: { rowCount: t.rows.length + 5, columnCount: Math.max(t.rows[0].length, 1) } } }))];
    const ss = await gsApi('https://sheets.googleapis.com/v4/spreadsheets', { properties: { title: 'ExcellCore copy - ' + projTitle(p) + ' - ' + when }, sheets });
    const id = ss.spreadsheetId, sid = Object.fromEntries(ss.sheets.map(x => [x.properties.title, x.properties.sheetId]));
    const about = [['ExcellCore - Google Sheets copy (fallback)'], ['Project', p.code, projTitle(p)], ['Made', when, ME_EMAIL || ''],
      ['How to use', 'Work in the tabs when the portal cannot be used. Orange columns can be changed; ⓘ columns are to read. When the portal is back: the project page → Google Sheets copy → Bring changes back (only the cells you changed are written back, with the same checks as a bulk upload).'],
      [], ['Tab', 'Sheet', 'Service', 'Kind'], ...T.map((t, i) => [t.title, t.meta.title || t.meta.sheet, t.meta.svc, t.meta.view, '_base' + i]),
      [], ['portal-map', JSON.stringify(T.map((t, i) => ({ tab: t.title, base: '_base' + i, ...t.meta })))]];
    const data = [{ range: "'About this copy'!A1", values: about }];
    T.forEach((t, i) => { for (let a = 0; a < t.rows.length; a += 4000) { const part = t.rows.slice(a, a + 4000); data.push({ range: `'${t.title}'!A${a + 1}`, values: part }, { range: `'_base${i}'!A${a + 1}`, values: part }); } });
    for (let a = 0; a < data.length; a += 40) { say('Writing the values... ' + Math.min(100, Math.round(a / data.length * 100)) + '%'); await gsApi(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values:batchUpdate`, { valueInputOption: 'RAW', data: data.slice(a, a + 40) }); }
    /* look and drop-downs: header colours (orange = can be changed, grey = to read), a filter on every tab */
    const req = [];
    T.forEach(t => { const s = sid[t.title], n = t.rows[0].length, ed = t.keys + t.edit;
      req.push({ repeatCell: { range: { sheetId: s, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: n }, cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: .9, green: .91, blue: .93 }, wrapStrategy: 'WRAP' } }, fields: 'userEnteredFormat(textFormat,backgroundColor,wrapStrategy)' } });
      if (t.edit) req.push({ repeatCell: { range: { sheetId: s, startRowIndex: 0, endRowIndex: 1, startColumnIndex: t.keys, endColumnIndex: ed }, cell: { userEnteredFormat: { backgroundColor: { red: 1, green: .86, blue: .7 } } }, fields: 'userEnteredFormat.backgroundColor' } });
      req.push({ setBasicFilter: { filter: { range: { sheetId: s, startRowIndex: 0, endRowIndex: t.rows.length, startColumnIndex: 0, endColumnIndex: n } } } });
      t.opts.forEach((o, j) => { if (o && o.length && o.length <= 500) req.push({ setDataValidation: { range: { sheetId: s, startRowIndex: 1, endRowIndex: t.rows.length, startColumnIndex: j, endColumnIndex: j + 1 },
        rule: { condition: { type: 'ONE_OF_LIST', values: o.filter(Boolean).slice(0, 500).map(v => ({ userEnteredValue: String(v) })) }, strict: false, showCustomUi: true } } }); });
      if (t.keys) req.push({ addProtectedRange: { protectedRange: { range: { sheetId: s, startRowIndex: 0, endRowIndex: t.rows.length, startColumnIndex: 0, endColumnIndex: t.keys }, description: 'Row keys: do not change', warningOnly: true } } });
    });
    for (let a = 0; a < req.length; a += 300) await gsApi(`https://sheets.googleapis.com/v4/spreadsheets/${id}:batchUpdate`, { requests: req.slice(a, a + 300) });
    p.gsheet = { id, url: ss.spreadsheetUrl, at: new Date().toISOString(), by: ME_EMAIL || '', tabs: T.length }; save();
    toast('Google Sheets copy made: ' + T.length + ' tabs'); window.open(ss.spreadsheetUrl, '_blank'); render();
  } catch (e) { say(''); toast('Google Sheets copy: ' + (e.message || e), true); }
}
async function gsBack(code) {
  const p = getP(code), g = p && p.gsheet; if (!g || !g.id) return toast('No Google Sheets copy for this project yet.', true);
  if (!canGs(p)) return toast('Only Super Admin, Admin or this project\'s PM can bring changes back.', true);
  if (!confirm('Bring back the cells changed in the Google Sheets copy?\nOnly cells changed in Google are written, with the same checks and rights as a bulk upload.')) return;
  const box = document.getElementById('gs_box'); const say = t => { if (box) box.innerHTML = t; };
  try {
    say('<p class="muted">Reading the Google spreadsheet...</p>');
    const a = await gsApi(`https://sheets.googleapis.com/v4/spreadsheets/${g.id}/values/${encodeURIComponent("'About this copy'!A1:B400")}`);
    const mr = (a.values || []).find(r => r[0] === 'portal-map'); if (!mr) throw new Error('This spreadsheet has no portal map (was the "About this copy" tab changed?)');
    const map = JSON.parse(mr[1]).filter(m => m.view !== 'read');
    if (typeof SBX !== 'undefined' && SBX.projReady && !SBX.projReady(p.code)) await SBX.loadProject(p.code);
    const ranges = map.flatMap(m => [`'${m.tab}'`, `'${m.base}'`]).map(r => 'ranges=' + encodeURIComponent(r)).join('&');
    const v = await gsApi(`https://sheets.googleapis.com/v4/spreadsheets/${g.id}/values:batchGet?${ranges}&valueRenderOption=FORMATTED_VALUE`);
    const out = [], tot = { cells: 0, rows: 0, denied: 0, nokey: 0, bad: 0 };
    map.forEach((m, i) => {
      const now = (v.valueRanges[i * 2] || {}).values || [], base = (v.valueRanges[i * 2 + 1] || {}).values || [];
      if (!now.length) return; const head = now[0].map(String), bh = (base[0] || []).map(String);

      gsWith(p, m.svc, m.view, m.sheet, () => {
        if (m.view !== 'ops') { try { grpView(m.sheet, m.svc, m.title || m.sheet); } catch (e) { return; } }
        const c = suCtx(); if (!c) return; const nk = c.keys.length, kj = r => r.slice(0, nk).map(x => String(x ?? '').trim()).join('\u0001'), bkey = new Map(base.slice(1).map(r => [kj(r), r]));
        /* only the cells changed in Google since the copy was made (same row keys, same column) */
        const objs = now.slice(1).map(r => { const b = bkey.get(kj(r)); const o = {}; let any = false;
          head.forEach((h, j) => { if (j < nk) { o[h] = r[j] ?? ''; return; } if (h.startsWith('ⓘ')) return; const bj = bh.indexOf(h), was = b && bj >= 0 ? String(b[bj] ?? '') : null, cur = String(r[j] ?? '');
            if (was === null || cur !== was) { o[h] = cur; any = true; } });
          return any ? o : null; }).filter(Boolean);
        if (!objs.length) { out.push([m.tab, 0, 0, 0, 0]); return; }
        const res = suApply(c, objs); out.push([m.tab, res.cells, res.denied, res.nokey, res.bad.length]);
        tot.cells += res.cells; tot.rows += res.rows; tot.denied += res.denied; tot.nokey += res.nokey; tot.bad += res.bad.length;
      });
    });
    if (tot.cells) { save(); }
    p.gsheet = { ...g, back: new Date().toISOString(), backBy: ME_EMAIL || '', backCells: tot.cells }; save(); render();
    openModal('Changes brought back from Google', `<p><b>${tot.cells}</b> value(s) written in ${tot.rows} row(s).${tot.denied ? ' ' + tot.denied + ' value(s) you cannot edit were left.' : ''}${tot.nokey ? ' ' + tot.nokey + ' row(s) not found.' : ''}${tot.bad ? ' ' + tot.bad + ' value(s) not valid.' : ''}</p>
      <div class="tw"><table><thead><tr><th>Tab</th><th>Written</th><th>Not allowed</th><th>Row not found</th><th>Not valid</th></tr></thead><tbody>${out.map(r => `<tr><td>${esc(r[0])}</td>${r.slice(1).map(x => `<td class="num">${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`, `<button class="btn or" onclick="closeModal()">OK</button>`);
  } catch (e) { say(''); toast('Bring changes back: ' + (e.message || e), true); }
}
function gsCard(p) {
  if (!canGs(p)) return ''; const g = p.gsheet;
  return `<div class="card"><h3>Google Sheets copy <small class="muted" style="font-weight:400">fallback when the portal or the database has a problem</small></h3>
    <p class="muted" style="margin-top:0">Makes one Google spreadsheet in your Drive with every sheet of this project (each service): change the orange columns there, then bring the changes back here.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn or" onclick="gsCreate('${esc(p.code)}')">${g ? 'Make a new copy' : 'Create Google Sheets copy'}</button>
    ${g ? `<a class="btn ghost" href="${esc(g.url)}" target="_blank" rel="noopener">Open copy</a><button class="btn ghost" onclick="gsBack('${esc(p.code)}')">Bring changes back</button>
      <span class="muted" style="font-size:12.5px">made ${esc(new Date(g.at).toLocaleString('en-IN'))}${g.by ? ' by ' + esc(g.by) : ''}${g.back ? ' · last brought back ' + esc(new Date(g.back).toLocaleString('en-IN')) + ' (' + (g.backCells || 0) + ' values)' : ''}</span>` : ''}</div><div id="gs_box"></div></div>`;
}
