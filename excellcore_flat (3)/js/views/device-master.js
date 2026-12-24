/* [32] DEVICE MASTER - Harry (Trustview) figures per exam date, shift and center; replaces the Device Master Google Sheet
   =====================================================================
   The harry-sync server function fetches Harry's reports (tokens never reach the browser) into harry_center / harry_summary /
   harry_devices (supabase/sql_029-034_param_loginas_zmvc.sql (part 029)). This screen reads them, joins them with the center list, the Exam day sheet (CSR count) and
   Operator Calling (names), and shows the sheet's tabs:
     Centers         Center-CSR-Matching: one row per center for the chosen date and shift, with the typed columns
                     (Reason enrollment not started, AM & RM remark, PM remark, Remarks)
     RM summary      RM Summary S1 / S2 (and Vendor + RM)
     Device shortfall  Enrollment v2 and its dashboard bands
     CSR status      CSR uploaded / verified / pending for every exam shift
     Modality        Summary Modality, failure reasons, center-wise modality
     Training & DD   Harry_DD, Harry_Training, Harry_Aadhaar_Training (also written into TV Data Download Calling)
     MDM             devices seen by Harry with their MDM status (status list uploaded here)
   Harry setup (Super Admin, Admin, the project's PM): shift ids and tokens per date / shift, current shift, automatic refresh.
   ===================================================================== */
let DF = {};   // column filters of the Centers table (shared filter pop-up, mode 'DF')
const HY = { pid: '', date: '', shift: '', sub: 'Centers', list: null, rows: null, notes: null, sum: null, set: null, at: 0, busy: false, err: '', page: 0,
  dev: null, mdm: null, csr: null, mdmF: '', csrBy: 'RM', timer: null, sf: {} };
const HY_SUBS = ['Centers', 'RM summary', 'Device shortfall', 'CSR status', 'Modality', 'Training & DD', 'MDM'];
const hyCanSetup = p => ['Super Admin', 'Admin'].includes(ROLE) || (ROLE === 'Project Manager' && !!p && (p.pm || []).map(String).includes(String(MY_ID)));
const hyCanPmRemark = () => ['Super Admin', 'Admin', 'Project Manager'].includes(ROLE);
const hyNum = v => +v || 0;
const hyPct = (n, d) => d ? Math.round(n * 1000 / d) / 10 + '%' : '';
const hyTime = t => t ? new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const hySecs = s => s === null || s === undefined || s === '' ? '' : [Math.floor(s / 3600), Math.floor(s % 3600 / 60), Math.round(s % 60)].map(n => String(n).padStart(2, '0')).join(':');
const hyShiftNo = s => (+String(s || '').replace(/\D/g, '') || 1) - 1;

/* ---------- loading ---------- */
async function hyPaged(build) { const out = []; for (let f = 0; ; f += 1000) { const { data, error } = await build().range(f, f + 999); if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) break; } return out; }
function hyReset(p) { Object.assign(HY, { pid: p.code, date: '', shift: '', list: null, rows: null, notes: null, sum: null, set: null, at: 0, err: '', page: 0, dev: null, mdm: null, csr: null }); DF = {}; }
async function hyLoadList(p) {
  try {
    const [{ data, error }, st] = await Promise.all([sb.rpc('harry_shift_list', { pid: p.code }), sb.from('harry_settings').select('*').eq('project_id', p.code).maybeSingle()]);
    if (error) throw error; HY.list = Array.isArray(data) ? data : []; HY.set = st.data || null;
  } catch (e) { HY.list = []; HY.err = /harry_shift_list|does not exist|schema cache/.test(e.message || '') ? 'Run supabase/sql_029-034_param_loginas_zmvc.sql (part 029) first.' : (e.message || String(e)); }
  if (!HY.date) {   // the current exam shift, else today's first, else the last one synced, else the first exam date
    const es = HY.list.filter(s => s.kind === 'ES'), today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    const pick = es.find(s => s.is_current) || es.find(s => s.exam_date === today) || [...es].sort((a, b) => String(b.last_sync_at || '').localeCompare(String(a.last_sync_at || '')))[0];
    HY.date = pick ? pick.exam_date : (projDates(p)[0] || today); HY.shift = pick ? pick.shift : 'S1';
  }
}
async function hyLoad(p, quiet) {
  if (HY.busy) return; HY.busy = true; if (!quiet) HY.err = '';
  try {
    if (HY.pid !== p.code) hyReset(p);
    if (!HY.list) await hyLoadList(p);
    const [rows, notes, sum] = await Promise.all([
      hyPaged(() => sb.from('harry_center').select('center_code,d,updated_at').eq('project_id', p.code).eq('exam_date', HY.date).eq('shift', HY.shift)),
      hyPaged(() => sb.from('device_master_notes').select('center_code,reason,amrm_remark,pm_remark,remarks,updated_by_name,updated_at').eq('project_id', p.code).eq('exam_date', HY.date).eq('shift', HY.shift)),
      sb.from('harry_summary').select('d,updated_at').eq('project_id', p.code).eq('exam_date', HY.date).eq('shift', HY.shift).maybeSingle()]);
    HY.rows = new Map(rows.map(r => [normC(r.center_code), r])); HY.notes = new Map(notes.map(r => [normC(r.center_code), r])); HY.sum = sum.data || null; HY.at = Date.now();
    if (HY.sub === 'Training & DD' || HY.sub === 'MDM') HY.dev = null, HY.mdm = null;
    if (HY.sub === 'CSR status') HY.csr = null;
  } catch (e) { HY.err = /harry_center|device_master_notes|does not exist|schema cache/.test(e.message || '') ? 'Run supabase/sql_029-034_param_loginas_zmvc.sql (part 029) first (' + e.message + ').' : (e.message || String(e)); HY.rows = HY.rows || new Map(); HY.notes = HY.notes || new Map(); }
  finally { HY.busy = false; hyRedraw(); }
}
async function hyLoadExtra(p) {
  try {
    if (HY.sub === 'Training & DD' && !HY.dev) { const { data, error } = await sb.rpc('harry_device_counts', { pid: p.code }); if (error) throw error; HY.dev = new Map((data || []).map(r => [normC(r.center_code), r])); hyRedraw(); }
    if (HY.sub === 'MDM' && !HY.mdm) { const { data, error } = await sb.rpc('harry_mdm', { pid: p.code }); if (error) throw error; HY.mdm = data || []; hyRedraw(); }
    if (HY.sub === 'CSR status' && !HY.csr) { HY.csr = await hyPaged(() => sb.from('harry_center').select('exam_date,shift,center_code,n:d->csr_n,v:d->csr_v').eq('project_id', p.code).neq('shift', 'TS')); hyRedraw(); }
  } catch (e) { HY.err = e.message || String(e); hyRedraw(); }
}
function hyRedraw() {   // only while Device master is on screen and nobody is typing in it
  if (S.view !== 'ops' || S.otab !== 'Device master') return;
  const a = document.activeElement; if (a && $('#view') && $('#view').contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && a.closest('#hyBody')) { setTimeout(hyRedraw, 4000); return; }
  render();
}
/* the screen re-reads the database every 2 minutes while it is open (the server keeps it up to date) */
function hyTick() {
  clearInterval(HY.timer); HY.timer = setInterval(() => {
    if (S.view !== 'ops' || S.otab !== 'Device master') { clearInterval(HY.timer); HY.timer = null; return; }
    const p = getP(S.pid); if (p && Date.now() - HY.at > 120000) { HY.list = null; HY.dev = null; HY.mdm = null; HY.csr = null; hyLoad(p, true); }
  }, 30000);
}

/* ---------- one row per center for the chosen date and shift ---------- */
function hyBuild(p) {
  const dIdx = projDates(p).indexOf(HY.date), sIdx = hyShiftNo(HY.shift), list = centersOf(p, 'Biometric');
  const ex = ((db.opc || {})[p.code + '|Biometric|Exam day Calling']) || {};
  const sched = dIdx >= 0 && list.some(c => candAt(c, dIdx, sIdx) > 0);   // centers that have candidates in this shift, when the list says so
  const seen = new Set(), out = [];
  const csoN = c => { const s = svcOps(p, 'CSO', c, dIdx); return s ? s.split(', ').filter(Boolean).length : ''; };
  list.forEach(c => { const k = normC(c.code), h = HY.rows && HY.rows.get(k);
    if (sched && !(candAt(c, dIdx, sIdx) > 0) && !h) return; seen.add(k);
    const x = calcCenter({ ...p, services: ['Biometric'] }, c), dy = dIdx >= 0 ? x.days[dIdx] : null;
    const op = dy ? (dy.s && dy.s[sIdx] !== undefined ? dy.s[sIdx] : dy.m) : x.all;
    const e = dIdx >= 0 ? (ex[c.code + '|' + dIdx] || {}) : {};
    out.push({ code: c.code, cc: c, h: h ? h.d : null, hAt: h ? h.updated_at : '', n: (HY.notes && HY.notes.get(k)) || {}, op, csr: e['csr' + (sIdx + 1)], d: dIdx, cso: csoN });
  });
  (HY.rows || new Map()).forEach((h, k) => { if (!seen.has(k)) out.push({ code: h.center_code, cc: { code: h.center_code }, h: h.d, hAt: h.updated_at, n: (HY.notes && HY.notes.get(k)) || {}, op: '', csr: undefined, d: dIdx, cso: () => '' }); });
  return out;
}
/* the figures of a row, as the Center-CSR-Matching tab worked them out */
function hyCalc(r) {
  if (r._c) return r._c; const h = r.h || {}, has = !!r.h, n = k => has ? hyNum(h[k]) : '';
  const op = r.op === '' ? '' : hyNum(r.op), csrB = r.csr === undefined || r.csr === null || String(r.csr).trim() === '', csr = csrB ? '' : hyNum(r.csr);
  const enr = n('present'), uniq = n('op_phone'), pend = csrB ? '' : csr - hyNum(enr), pp = csrB || !csr ? '' : pend / csr;
  return (r._c = { op, has, csr, csrB, enr, uniq, pend, pp,
    match: csrB ? 'Pending From Client' : (pp !== '' && pp <= 0) || (csr === 0 && pend <= 0) ? 'Matching' : 'Not Matching',
    pendProf: op && has && op - uniq > 0 ? (op - uniq) / op : (has && op ? 0 : ''),
    uniqPct: has && op ? uniq / op : '',   // Unique Profile % = Unique Profile / OP
    working: n('op_dev_enr'), enrDev: n('en_dev') });
}
const hyA = p => (r) => asg(p, r.code, 'Biometric');
function hyCols(p) {
  const A = hyA(p), cc = r => r.cc || {}, c = hyCalc, n = k => r => r.h ? hyNum(r.h[k]) : '', pf = v => v === '' ? '' : Math.round(v * 1000) / 10 + '%';
  const yes = k => r => r.h ? (hyNum(r.h[k]) > 0 ? 'Yes' : 'No') : '';
  const rolls = (k, kn) => r => r.h && r.h[kn] !== undefined ? hyNum(r.h[kn]) : '';
  /* grouped for the screen (a coloured heading per group); Exam Date / Exam Shift are in Excel only (chosen above the table) */
  const G = (g, L) => L.map(k => [k[0], k[1], { ...(k[2] || {}), g }]);
  return [
    ...G('', [['Exam Date', () => HY.date ? fmtDate(new Date(HY.date)) : '', { xl: true }], ['Exam Shift', () => HY.shift, { xl: true }]]),
    ...G('Center', [['Center Code', r => r.code], ['Center Name', r => cc(r).name || '', { w: true }], ['Client Code', r => cc(r).client || ''], ['City', r => cc(r).city || ''], ['State', r => cc(r).state || '']]),
    ...G('People', [['RM Name', r => A(r).rm, { w: true }], ['AM Name', r => A(r).am, { w: true }], ['AM ID', r => A(r).amId], ['ZM / VM Name', r => cc(r).zm || '', { w: true }],
      ['Vendor Name', r => cc(r).vc ? (vcOf(cc(r)).holder || '') : '', { w: true }], ['ACH Name & No', r => cc(r).ch || '', { w: true }], ['CSUP Name & No', r => A(r).csup, { w: true }], ['Observer / DR Name & No', r => A(r).dr, { w: true }],
      ['Bio OP Name & No', r => r.d >= 0 ? svcOps(p, 'Biometric', r.code, r.d) : '', { w: true }], ['FIR Guard Name & No', r => r.d >= 0 ? svcOps(p, 'Frisking', r.code, r.d) : '', { w: true }], ['CSO OP Name & No', r => r.d >= 0 ? svcOps(p, 'CSO', r.code, r.d) : '', { w: true }]]),
    ...G('Profiles & devices', [['OP', r => c(r).op], ['Profile By Devices', n('op_dev')], ['Difference', r => c(r).has && c(r).op !== '' ? Math.max(0, c(r).op - hyNum(r.h.op_dev)) : ''], ['Unique Profile', r => c(r).uniq],
      ['Unique Profile %', r => pf(c(r).uniqPct)], ['Working Devices', r => c(r).working], ['Not Working Devices', r => c(r).has && c(r).op !== '' ? c(r).op - hyNum(c(r).working) : '']]),
    ...G('Enrollment (PARAM)', [['Allotted Candidate Count', n('total')], ['# Enrollment', r => c(r).enr], ['Enrollment %', r => r.h && hyNum(r.h.total) ? hyPct(hyNum(r.h.present), hyNum(r.h.total)) : ''], ['Not Scanned', n('scan_no')],
      ['FR Mismatch', r => r.h ? hyNum(r.h.present) - hyNum(r.h.fr) : ''], ['Unsynced', n('unsynced')], ['Aadhaar Enrollment', n('aadhaar')], ['Non Aadhaar Enrollment', n('non_aadhaar')],
      ['Non Aadhaar Roll Nos', rolls('na_rolls', 'na_n'), { list: 'na_rolls', title: 'Non-Aadhaar roll numbers' }]]),
    ...G('CSR', [['CSR Count', r => c(r).csr, { csr: true }], ['Count Pending', r => c(r).pend], ['% Pending', r => pf(c(r).pp)], ['Match / Not Match', r => c(r).match, { tag: true }],
      ['CSR Uploaded', yes('csr_n')], ['CSR Approved', yes('csr_v')], ['CSR First Upload', r => r.h ? r.h.csr_first || '' : ''], ['CSR Last Upload', r => r.h ? r.h.csr_last || '' : ''], ['CSO Count', r => r.d >= 0 ? r.cso(r.code) : '']]),
    ...G('Shift check (PARAM roll nos)', [['Enrolled Here, Not In Next Shift', rolls('x_next_rolls', 'x_next'), { list: 'x_next_rolls', title: 'Enrolled in this shift, not in the next shift' }],
      ['Enrolled Here, Not In Previous Shift', rolls('x_prev_rolls', 'x_prev'), { list: 'x_prev_rolls', title: 'Enrolled in this shift, not in the previous shift' }]]),
    ...G('Remarks', [['Reason Enrollment Not Started', r => r.n.reason || '', { edit: 'reason' }], ['AM & RM Remark', r => r.n.amrm_remark || '', { edit: 'amrm_remark' }],
      ['PM Remark', r => r.n.pm_remark || '', { edit: 'pm_remark', pm: true }], ['Remarks', r => r.n.remarks || '', { edit: 'remarks' }], ['PARAM Updated', r => hyTime(r.hAt)]])];
}
const hyVal = (k, r) => { const v = k[1](r); return v === undefined || v === null ? '' : v; };
function hyFiltered(p, cols, skip) {
  const act = Object.keys(DF).filter(j => DF[j] && +j !== skip);
  return hyBuild(p).filter(r => act.every(j => cols[j] && fmatch(DF[j], hyVal(cols[j], r))));
}
/* values for the shared filter pop-up (operations.js filterVals, kind 'dm') */
const hyScreenCols = p => hyCols(p).filter(k => !(k[2] || {}).xl);
const hySort = (cols, rows) => typeof tsortData === 'function' ? tsortData('dm-centers', rows, cols.map(k => k[0]), (r, i) => hyVal(cols[i], r)) : rows;   // Centers: sorted before paging (table-sort.js)   // filters are by position in the screen columns
function hyFilterVals(j) { const p = getP(S.pid), cols = hyScreenCols(p); return hyFiltered(p, cols, j).map(r => hyVal(cols[j], r)); }

/* ---------- screen ---------- */
function hyView(p, head) {
  if (HY.pid !== p.code) hyReset(p);
  if (!HY.rows && !HY.busy) hyLoad(p);
  if (!HY.timer) hyTick();
  hyLoadExtra(p);
  const es = (HY.list || []).filter(s => s.kind === 'ES'), dates = [...new Set([...es.map(s => s.exam_date), ...projDates(p), HY.date].filter(Boolean))].sort();
  const shifts = [...new Set([...es.filter(s => s.exam_date === HY.date).map(s => s.shift), ...Array.from({ length: Math.max(1, +p.shifts || 1) }, (_, i) => 'S' + (i + 1)), HY.shift].filter(Boolean))].sort();
  const cur = es.find(s => s.exam_date === HY.date && s.shift === HY.shift), setup = hyCanSetup(p);
  const st = cur ? `${cur.last_sync_at ? 'Last synced ' + hyTime(cur.last_sync_at) : 'Not synced yet'}${cur.last_status && cur.last_status !== 'ok' ? ` <span class="tag ${cur.last_status === 'failed' ? 'red' : 'amber'}">${esc(cur.last_status)}</span>` : ''}${cur.last_error ? ` <small class="muted">${esc(cur.last_error.slice(0, 160))}</small>` : ''}`
    : (HY.list && !HY.list.length ? 'PARAM is not set up for this project yet.' : 'This date / shift has no PARAM shift id.');
  const auto = HY.set && HY.set.auto ? `Automatic refresh every ${HY.set.every_min} min` : 'Automatic refresh off';
  const bar = `<div class="row" style="align-items:center;gap:8px;flex-wrap:wrap"><label>Exam date <select onchange="HY.date=this.value;HY.page=0;HY.rows=null;render()">${dates.map(d => `<option value="${esc(d)}" ${d === HY.date ? 'selected' : ''}>${esc(fmtDate(new Date(d)))}</option>`).join('')}</select></label>
    <label>Shift <select onchange="HY.shift=this.value;HY.page=0;HY.rows=null;render()">${shifts.map(s => `<option ${s === HY.shift ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
    ${setup ? `<button class="btn or" id="hySync" onclick="hySync()">Sync from PARAM now</button><button class="btn ghost" onclick="hySetup()">PARAM setup</button>` : ''}
    <button class="btn ghost" onclick="HY.list=null;HY.rows=null;HY.dev=null;HY.mdm=null;HY.csr=null;render()">Refresh</button><button class="btn ghost" onclick="hyExport()">Export to Excel</button>
    <span class="muted" style="font-size:13px">${st} · ${auto}</span></div>`;
  const tabs = `<div class="seg">${HY_SUBS.map(t => `<button class="${t === HY.sub ? 'on' : ''}" onclick="HY.sub='${t}';HY.page=0;render()">${t}</button>`).join('')}</div>`;
  let body = '';
  if (HY.err) body += `<div class="card" style="border-color:var(--err)"><b>PARAM:</b> ${esc(HY.err)}</div>`;
  if (!HY.rows) body += '<div class="empty">Loading PARAM data...</div>';
  else body += ({ 'Centers': hyCenters, 'RM summary': hyRmSummary, 'Device shortfall': hyShortfall, 'CSR status': hyCsrStatus, 'Modality': hyModality, 'Training & DD': hyTraining, 'MDM': hyMdm })[HY.sub](p);
  return head + `<div class="card"><h3>Device master - Biometric</h3><p>Figures come from PARAM for the chosen exam date and shift; CSR Count comes from Exam day Calling, OP and names from the center list and Operator Calling.</p>${bar}</div>${tabs}<div id="hyBody">${body}</div>`;
}
function hyCards(rows) {
  const a = { t: rows.length, m: 0, nm: 0, pc: 0, miss: 0, prof: 0, ns: 0, un: 0, nsc: 0, na: 0 };
  rows.forEach(r => { const c = hyCalc(r); if (c.match === 'Matching') a.m++; else if (c.match === 'Not Matching') { a.nm++; if (c.pend > 0) a.miss += c.pend; } else a.pc++;
    if (c.has && !c.uniq) a.prof++; if (c.has && !c.enr) a.ns++; if (r.h) { a.un += hyNum(r.h.unsynced); a.nsc += hyNum(r.h.scan_no); a.na += hyNum(r.h.non_aadhaar); } });
  return cardsHtml2([['Centers', cardNo(a.t), 'this shift'], ['Matching', cardNo(a.m), pctOf(a.m, a.t)], ['Not Matching', cardNo(a.nm), cardNo(a.miss) + ' candidates missed'], ['Pending From Client', cardNo(a.pc), 'no CSR count yet'],
    ['Profile not created', cardNo(a.prof), 'centers'], ['Enrollment not started', cardNo(a.ns), 'centers'], ['Unsynced', cardNo(a.un), 'enrollments'], ['Not scanned', cardNo(a.nsc), 'enrollments'], ['Non Aadhaar', cardNo(a.na), 'enrollments']]);
}
function hyCenters(p) {
  const cols = hyScreenCols(p), rows = hySort(cols, hyFiltered(p, cols, -1)), per = 100, pages = Math.max(1, Math.ceil(rows.length / per)); if (HY.page >= pages) HY.page = 0;
  const ed = canOpsEdit() && !isSpecial(), page = rows.slice(HY.page * per, HY.page * per + per);
  const cell = (k, r) => { const v = hyVal(k, r), o = k[2] || {};
    if (o.edit) return ed && hyMine(r) && (!o.pm || hyCanPmRemark()) ? `<input data-c="${esc(r.code)}" data-f="${o.edit}" value="${esc(v)}" onchange="hyNote(this)" style="min-width:160px">` : esc(v);
    if (o.csr) return hyCanCsr() && hyMine(r) && r.d >= 0 && r.cc && r.cc.name !== undefined ? `<input data-c="${esc(r.code)}" data-d="${r.d}" value="${esc(v)}" inputmode="numeric" onchange="hyCsr(this)" style="min-width:70px;width:80px" aria-label="CSR Count ${esc(r.code)}">` : esc(v);
    if (o.w) return `<div class="w2">${/(name|ach|csup|observer|op|guard).*(no|&)/i.test(k[0]) && phonesIn(String(v ?? '')).length ? callCell(v, 'Call ' + k[0]) : esc(v)}</div>`;   /* [45] a cell with a mobile: call button, as on the other sheets */
    if (o.list && v !== '' && +v > 0) return `<button class="btn ghost sm" onclick="hyRolls('${esc(r.code)}','${o.list}','${esc(o.title)}')">${esc(v)}</button>`;
    if (o.tag && v) return `<span class="tag nw ${v === 'Matching' ? 'green' : v === 'Not Matching' ? 'red' : 'amber'}">${esc(v)}</span>`;
    return esc(v); };
  const isNum = (k, r) => { const o = k[2] || {}; if (o.w || o.edit || o.tag) return false; const v = hyVal(k, r); return typeof v === 'number' || /^-?\d+(\.\d+)?%$/.test(String(v)) || (o.list && v !== ''); };
  const grp = [{ g: '', n: 2, fz: 1 }]; cols.slice(2).forEach(k => { const g = (k[2] || {}).g || ''; if (grp.length > 1 && grp[grp.length - 1].g === g) grp[grp.length - 1].n++; else grp.push({ g, n: 1 }); });   // the 2 frozen columns have their own heading cell
  const all = hyBuild(p);
  return `<div class="card">${hyCards(all)}<div class="row" style="margin-bottom:10px"><button class="btn ghost" onclick="DF={};render()">Clear filters</button><span class="muted">${cardNo(rows.length)} of ${cardNo(all.length)} centers</span></div>
    <div class="tw hyw hyc" style="max-height:70vh"><table data-ts="dm-centers" data-ts-mode="data"><thead><tr class="hyg">${grp.map((g, i) => `<th colspan="${g.n}" class="hyg${g.fz ? 0 : (i - 1) % 6}${g.fz ? ' fz fz0 hygf' : ''}"><span class="hygl">${esc(g.fz ? 'Center' : g.g)}</span></th>`).join('')}</tr>
    <tr>${cols.map((k, j) => `<th class="${j < 2 ? 'fz fz' + j : ''}${(k[2] || {}).w ? ' hw' : ''}">${fth(k[0], j, 'DF', 'dm', 'render()', 'HY.page')}</th>`).join('')}</tr></thead>
    <tbody>${page.map(r => `<tr>${cols.map((k, j) => `<td class="${j < 2 ? 'fz fz' + j : ''}${isNum(k, r) ? ' num' : ''}" data-label="${esc(k[0])}">${cell(k, r)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}" class="empty">No centers for this date and shift.</td></tr>`}</tbody></table></div>
    <div class="row" style="margin-top:10px"><button class="btn ghost sm" onclick="HY.page=Math.max(0,HY.page-1);render()">Prev</button><span>Page ${HY.page + 1} of ${pages}</span><button class="btn ghost sm" onclick="HY.page=Math.min(${pages - 1},HY.page+1);render()">Next</button></div></div>`;
}
/* CSR Count: typed here by the AM / RM / PM (and Super Admin / Admin); it is the same value as Exam day Calling → CSR S<n> of that date */
const hyMine = r => typeof opMine !== 'function' || opMine(getP(S.pid), r.code, 'Biometric');   // notes and CSR Count: the person's own centers only
const hyCanCsr = () => ['Super Admin', 'Admin', 'Project Manager', 'RM', 'AM'].includes(ROLE) && canOpsEdit() && !isSpecial();
function hyCsr(el) {
  const v = el.value.trim(); if (v !== '' && !/^\d+$/.test(v)) { toast('CSR Count must be a whole number.', true); el.value = el.defaultValue || ''; return; }
  const p = getP(S.pid), o = (db.opc = db.opc || {}), st = (o[p.code + '|Biometric|Exam day Calling'] = o[p.code + '|Biometric|Exam day Calling'] || {}), k = el.dataset.c + '|' + el.dataset.d;
  (st[k] = st[k] || {})['csr' + (hyShiftNo(HY.shift) + 1)] = v; el.defaultValue = v; save(); DATA_REV++; toast('CSR Count saved'); hyRedraw();
}
async function hyNote(el) {
  const p = getP(S.pid), row = { project_id: p.code, exam_date: HY.date, shift: HY.shift, center_code: el.dataset.c, [el.dataset.f]: el.value.trim() || null };
  const { error } = await sb.from('device_master_notes').upsert(row, { onConflict: 'project_id,exam_date,shift,center_code' });
  if (error) return toast('Not saved: ' + error.message, true);
  const k = normC(el.dataset.c), n = HY.notes.get(k) || { center_code: el.dataset.c }; n[el.dataset.f] = row[el.dataset.f]; HY.notes.set(k, n); toast('Saved');
}
function hyRolls(code, key, title) {
  const h = (HY.rows.get(normC(code)) || {}).d || {}, a = h[key] || [];
  const more = key === 'na_rolls' ? hyNum(h.na_n) - a.length : key === 'x_next_rolls' ? hyNum(h.x_next) - a.length : hyNum(h.x_prev) - a.length;
  openModal(`${title} - ${code} (${HY.shift})`, `<p class="muted">${a.length} roll numbers${more > 0 ? ` (first ${a.length}; ${more} more not shown)` : ''}${key !== 'na_rolls' && h[key.replace('_rolls', '_shift')] ? ' · compared with ' + esc(h[key.replace('_rolls', '_shift')]) : ''}</p><textarea readonly style="width:100%;min-height:260px">${esc(a.join('\n'))}</textarea>`, '<button class="btn" onclick="closeModal()">Close</button>');
}

/* ---------- RM summary ---------- */
function hyGroup(rows, keyFn) {
  const m = new Map();
  rows.forEach(r => { const k = keyFn(r), c = hyCalc(r); let a = m.get(k); if (!a) { a = { k, t: 0, m: 0, nm: 0, pc: 0, miss: 0, prof: 0, ns: 0, un: 0, pp30: 0 }; m.set(k, a); }
    a.t++; if (c.match === 'Matching') a.m++; else if (c.match === 'Not Matching') { a.nm++; if (c.pend > 0) a.miss += c.pend; } else a.pc++;
    if (c.has && !c.uniq) a.prof++; if (c.has && !c.enr) a.ns++; if (r.h) a.un += hyNum(r.h.unsynced); if (c.pendProf !== '' && c.pendProf > .3 && c.pendProf < .99) a.pp30++; });
  return [...m.values()].sort((x, y) => String(x.k).localeCompare(String(y.k)));
}
function hyTable(head, rows, total) {
  return `<div class="tw hyw"><table class="nofilter hyt"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(v => `<td>${v}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${head.length}" class="empty">No data.</td></tr>`}${total ? `<tr class="tot">${total.map(v => `<td><b>${v}</b></td>`).join('')}</tr>` : ''}</tbody></table></div>`;
}
const hyRed = v => v ? `<span class="tag red">${cardNo(v)}</span>` : '0', hyAmb = v => v ? `<span class="tag amber">${cardNo(v)}</span>` : '0';
function hyRmSummary(p) {
  const rows = hyBuild(p), A = hyA(p), g = hyGroup(rows, r => A(r).rm || '(no RM)'), T = hyGroup(rows, () => 'Grand Total')[0] || { t: 0, m: 0, nm: 0, pc: 0, miss: 0, prof: 0, ns: 0, un: 0, pp30: 0 };
  const line = a => [esc(a.k), cardNo(a.t), cardNo(a.m), hyRed(a.nm), hyAmb(a.pc), cardNo(a.miss), hyRed(a.prof), hyRed(a.ns), cardNo(a.un), cardNo(a.miss - a.un), hyAmb(a.pp30)];
  const vg = hyGroup(rows, r => (r.cc && r.cc.vc ? (vcOf(r.cc).holder || '') : '') + '\u0001' + (A(r).rm || '(no RM)'));
  return `<div class="card"><h3>RM summary - ${esc(fmtDate(new Date(HY.date)))} ${esc(HY.shift)}</h3>${hyTable(['RM Name', 'Total Center', 'Matched', 'Mis matched', 'Pending From Client', 'Candidate Missed', 'Profile Not Created', 'Enrollment not started', 'Unsynced', 'Candidate Missed - Unsynced', 'Pending Profile >30% Pendency'], g.map(line), line({ ...T, k: 'Grand Total' }).map(String))}</div>
    <div class="card"><h3>Vendor and RM</h3>${hyTable(['Vendor Name', 'RM Name', 'Total Center', 'Matched', 'Mis matched', 'Pending From Client', 'Candidate Missed'], vg.map(a => { const [v, rm] = String(a.k).split('\u0001'); return [esc(v || '(no vendor)'), esc(rm), cardNo(a.t), cardNo(a.m), hyRed(a.nm), hyAmb(a.pc), cardNo(a.miss)]; }))}</div>`;
}

/* ---------- Device shortfall (Enrollment v2) ---------- */
function hyShortRows(p) {
  const A = hyA(p);
  return hyBuild(p).map(r => { const h = r.h || {}, op = r.op === '' ? 0 : hyNum(r.op), wd = r.h ? hyNum(h.en_dev) : '', sf = wd === '' ? '' : op - wd;
    return { r, A: A(r), allot: hyNum(h.total), aad: hyNum(h.aadhaar), na: hyNum(h.non_aadhaar), pres: hyNum(h.present), op, uniq: r.h ? hyNum(h.op_phone) : '', wd, sf, sfp: sf === '' || !op ? '' : sf / op,
      ap: hyNum(h.present) ? hyNum(h.aadhaar) / hyNum(h.present) : '', att: hyNum(h.total) ? hyNum(h.present) / hyNum(h.total) : '' }; });
}
const HY_SFB = [['', 'All'], ['80', 'Shortfall 80-100%'], ['60', 'Shortfall 60-79%'], ['40', 'Shortfall 40-59%'], ['0', 'Shortfall below 40%'], ['none', 'No PARAM data']];
const hySfBand = s => s === '' ? 'none' : s > .79 ? '80' : s > .59 ? '60' : s > .39 ? '40' : '0';
const hySfKeys = { rm: x => x.A.rm, am: x => x.A.am, vendor: x => x.r.cc.vc ? vcOf(x.r.cc).holder || '' : '', state: x => x.r.cc.state || '', city: x => x.r.cc.city || '' };
function hySfFilter(L) {   // filters of the center-wise shortfall table (screen and Excel)
  const f = HY.sf || {}, q = String(f.q || '').trim().toLowerCase();
  return L.filter(x => (!f.band || hySfBand(x.sfp) === f.band) && Object.keys(hySfKeys).every(k => !f[k] || hySfKeys[k](x) === f[k])
    && (!q || [x.r.code, x.r.cc.client, x.r.cc.name].some(v => String(v || '').toLowerCase().includes(q))));
}
function hySfBar(L) {
  const f = HY.sf || {}, opt = (k, lbl) => { const v = [...new Set(L.map(hySfKeys[k]).filter(Boolean))].sort();
    return `<label>${lbl} <select onchange="HY.sf.${k}=this.value;render()"><option value="">All</option>${v.map(o => `<option ${o === f[k] ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`; };
  return `<div class="row" style="gap:10px;flex-wrap:wrap;align-items:center;margin:0 0 10px">
    <input placeholder="Center code / name" value="${esc(f.q || '')}" onchange="HY.sf.q=this.value;render()" style="width:190px">
    <label>Shortfall <select onchange="HY.sf.band=this.value;render()">${HY_SFB.map(([v, l]) => `<option value="${v}" ${v === (f.band || '') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${opt('rm', 'RM')}${opt('am', 'AM')}${opt('vendor', 'Vendor')}${opt('state', 'State')}${opt('city', 'City')}
    <button class="btn ghost sm" onclick="HY.sf={};render()">Clear</button></div>`;
}
function hyShortfall(p) {
  const L = hyShortRows(p).sort((a, b) => (b.sfp === '' ? -1 : b.sfp) - (a.sfp === '' ? -1 : a.sfp)), pf = v => v === '' ? '' : Math.round(v * 1000) / 10 + '%';
  const bands = new Map(); L.forEach(x => { const k = x.A.rm || '(no RM)'; let b = bands.get(k); if (!b) { b = [k, 0, 0, 0, 0, 0, 0, 0]; bands.set(k, b); } b[1]++;
    const s = x.sfp, a = x.att; if (s !== '') { if (s > .79) b[2]++; else if (s > .61 && s < .8) b[3]++; else if (s > .41 && s < .6) b[4]++; }
    if (a !== '') { if (a < .21) b[5]++; else if (a < .41 && a > .2) b[6]++; else if (a < .61 && a > .41) b[7]++; } });
  const B = [...bands.values()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))), tot = B.reduce((t, b) => t.map((v, i) => i ? v + b[i] : v), ['Grand Total', 0, 0, 0, 0, 0, 0, 0]);
  return `<div class="card"><h3>By RM</h3><p class="muted">Device shortfall % = (Total Manpower − Working Device) ÷ Total Manpower. Attendance % = Present ÷ Allotted.</p>${hyTable(['RM Name', 'Centers', 'Shortfall 80-100%', 'Shortfall 60-79%', 'Shortfall 40-59%', 'Attendance 0-20%', 'Attendance 21-40%', 'Attendance 41-60%'], B.map(b => b.map((v, i) => i ? (i > 1 && v ? `<span class="tag ${i < 5 ? 'red' : 'amber'}">${v}</span>` : String(v)) : esc(v))), tot.map(String))}</div>
    <div class="card"><h3>Device shortfall report - ${esc(fmtDate(new Date(HY.date)))} ${esc(HY.shift)}</h3>${hySfBar(L)}<p class="muted" style="margin:0 0 8px">${cardNo(hySfFilter(L).length)} of ${cardNo(L.length)} centers</p>${hyTable(['Center Code', 'Client Code', 'Center Name', 'City', 'State', 'RM Name', 'AM Name', 'Vendor Name', 'Allotted', 'Aadhaar', 'Non Aadhaar', 'Present', 'Aadhaar %', 'Attendance %', 'Total Manpower', 'Unique Profiles', 'Working Device', 'Device Shortfall', 'Device Shortfall %'],
      hySfFilter(L).map(x => [esc(x.r.code), esc(x.r.cc.client || ''), esc(x.r.cc.name || ''), esc(x.r.cc.city || ''), esc(x.r.cc.state || ''), esc(x.A.rm), esc(x.A.am), esc(x.r.cc.vc ? vcOf(x.r.cc).holder || '' : ''), x.allot, x.aad, x.na, x.pres, pf(x.ap), pf(x.att), x.op, x.uniq, x.wd, x.sf, x.sfp !== '' && x.sfp > .4 ? `<span class="tag red">${pf(x.sfp)}</span>` : pf(x.sfp)]))}</div>`;
}

/* ---------- CSR status (every exam shift) ---------- */
function hyCsrRows(p) {
  const A = hyA(p), list = centersOf(p, 'Biometric'), byK = new Map(list.map(c => [normC(c.code), c])), m = new Map();
  (HY.csr || []).forEach(x => m.set(x.exam_date + '|' + x.shift + '|' + normC(x.center_code), x));
  let es = (HY.list || []).filter(s => s.kind === 'ES'); const out = [];
  if (!es.length) {   // no exam shift in PARAM setup yet: every exam date and shift of the project, so centers still show as pending
    const ns = Math.max(1, +p.shifts || 1); es = []; projDates(p).forEach((dt, d) => { for (let i = 0; i < ns; i++) if (list.some(c => candAt(c, d, i) > 0)) es.push({ exam_date: dt, shift: 'S' + (i + 1) }); });
    (HY.csr || []).forEach(x => { if (!es.some(s => s.exam_date === x.exam_date && s.shift === x.shift)) es.push({ exam_date: x.exam_date, shift: x.shift }); });
  }
  es.forEach(s => { const d = projDates(p).indexOf(s.exam_date), si = hyShiftNo(s.shift), sched = d >= 0 && list.some(c => candAt(c, d, si) > 0);
    const codes = new Set(list.filter(c => !sched || candAt(c, d, si) > 0).map(c => normC(c.code)));
    (HY.csr || []).filter(x => x.exam_date === s.exam_date && x.shift === s.shift).forEach(x => codes.add(normC(x.center_code)));
    codes.forEach(k => { const c = byK.get(k) || { code: k }, x = m.get(s.exam_date + '|' + s.shift + '|' + k) || {}, a = A({ code: c.code });
      out.push({ date: s.exam_date, shift: s.shift, rm: a.rm, am: a.am, vendor: c.vc ? vcOf(c).holder || '' : '', state: c.state || '', city: c.city || '', up: hyNum(x.n) > 0 ? 1 : 0, ver: hyNum(x.v) > 0 ? 1 : 0, n: hyNum(x.n) }); }); });
  return out;
}
function hyCsrNote() {   // why the counts can be 0: no exam shift set up, or PARAM's CSR report not read yet
  const es = (HY.list || []).filter(s => s.kind === 'ES'), got = (HY.csr || []).some(x => x.n !== null && x.n !== undefined);
  if (!es.length) return '<p class="tag amber" style="display:inline-block;margin:0 0 8px">No exam shift in PARAM setup for this project: all centers show as pending until the shifts are added and synced.</p>';
  if (!got) { const err = es.map(s => s.last_error).filter(Boolean)[0];
    return `<p class="tag amber" style="display:inline-block;margin:0 0 8px">PARAM has not returned CSR data for this project yet${es.some(s => s.last_sync_at) ? '' : ' (no exam shift synced yet)'}${err ? ' - last sync error: ' + esc(String(err).slice(0, 160)) : ''}.</p>`; }
  return '';
}
function hyCsrStatus(p) {
  if (!HY.csr) return '<div class="empty">Loading CSR status...</div>';
  const by = HY.csrBy, key = r => r[{ RM: 'rm', AM: 'am', Vendor: 'vendor', State: 'state', City: 'city' }[by]] || '(blank)', g = new Map();
  hyCsrRows(p).forEach(r => { const k = r.date + '|' + r.shift + '|' + key(r); let a = g.get(k); if (!a) { a = { date: r.date, shift: r.shift, k: key(r), t: 0, up: 0, ver: 0, n: 0 }; g.set(k, a); } a.t++; a.up += r.up; a.ver += r.ver; a.n += r.n; });
  const L = [...g.values()].sort((a, b) => a.date.localeCompare(b.date) || a.shift.localeCompare(b.shift) || String(a.k).localeCompare(String(b.k)));
  const T = L.reduce((t, a) => ({ t: t.t + a.t, up: t.up + a.up, ver: t.ver + a.ver, n: t.n + a.n }), { t: 0, up: 0, ver: 0, n: 0 });
  return `<div class="card"><div class="row" style="align-items:center"><h3 style="margin:0">CSR status - every exam shift</h3><label>Group by <select onchange="HY.csrBy=this.value;render()">${['RM', 'AM', 'Vendor', 'State', 'City'].map(x => `<option ${x === by ? 'selected' : ''}>${x}</option>`).join('')}</select></label></div>
    <p class="muted">CSR uploaded = centers with at least one CSR in PARAM; verified = at least one verified by RM; pending = centers without a CSR.</p>
    ${hyCsrNote()}
    ${hyTable(['Exam Date', 'Shift', by, 'Center Count', 'CSR Uploaded', 'CSR Verified by RM', 'CSR Pending', 'CSR files'], L.map(a => [esc(fmtDate(new Date(a.date))), esc(a.shift), esc(a.k), cardNo(a.t), cardNo(a.up), cardNo(a.ver), hyRed(a.t - a.up), cardNo(a.n)]), ['Grand Total', '', '', cardNo(T.t), cardNo(T.up), cardNo(T.ver), cardNo(T.t - T.up), cardNo(T.n)])}</div>`;
}

/* ---------- Modality ---------- */
function hyModality(p) {
  const s = (HY.sum && HY.sum.d) || null, rows = hyBuild(p).filter(r => r.h), A = hyA(p);
  const tot = rows.reduce((t, r) => ({ allot: t.allot + hyNum(r.h.total), pres: t.pres + hyNum(r.h.present), na: t.na + hyNum(r.h.non_aadhaar) }), { allot: 0, pres: 0, na: 0 });
  if (!s) return `<div class="card"><div class="empty">No modality data for ${esc(HY.shift)} yet. Sync from PARAM.</div></div>`;
  const R = Object.entries(s.reasons || {}).sort((a, b) => b[1].total - a[1].total), RT = R.reduce((t, [, v]) => [t[0] + v.total, t[1] + v.fp, t[2] + v.face, t[3] + v.iris], [0, 0, 0, 0]);
  return `<div class="card"><h3>Summary - ${esc(fmtDate(new Date(HY.date)))} ${esc(HY.shift)}</h3>${cardsHtml2([['Unique roll numbers verified', cardNo(s.uniq), 'success'], ['Success responses', cardNo(s.success_rows), 'rows'], ['Face', cardNo(s.face), hyPct(s.face, s.uniq)], ['Iris', cardNo(s.iris), hyPct(s.iris, s.uniq)], ['Fingerprint', cardNo(s.fp), hyPct(s.fp, s.uniq)], ['Never verified', cardNo(s.failed_rolls), 'roll numbers with only failures']])}
    ${hyTable(['Allotted Candidate', 'Face Success', 'IRIS Success', 'FPS Success', 'Non Aadhaar', 'Total Enrollment', 'Face %'], [[cardNo(tot.allot), cardNo(s.face), cardNo(s.iris), cardNo(s.fp), cardNo(tot.na), cardNo(tot.pres), hyPct(s.face, tot.pres)]])}</div>
    <div class="card"><h3>Failure reasons (roll numbers never verified)</h3>${hyTable(['Reason', 'Count', 'Fingerprint', 'Face', 'Iris'], R.map(([k, v]) => [esc(k), cardNo(v.total), cardNo(v.fp), cardNo(v.face), cardNo(v.iris)]), ['Total', ...RT.map(cardNo)])}</div>
    <div class="card"><h3>Center wise modality</h3>${hyTable(['Center Code', 'RM Name', 'Vendor Name', 'Present', 'Face', 'Iris', 'Fingerprint', 'Never verified', 'Non Aadhaar roll nos'],
      rows.map(r => [esc(r.code), esc(A(r).rm), esc(r.cc.vc ? vcOf(r.cc).holder || '' : ''), cardNo(hyNum(r.h.present)), cardNo(hyNum(r.h.tx_face)), cardNo(hyNum(r.h.tx_iris)), cardNo(hyNum(r.h.tx_fp)), hyNum(r.h.tx_fail) ? hyRed(hyNum(r.h.tx_fail)) : '0',
        hyNum(r.h.na_n) ? `<button class="btn ghost sm" onclick="hyRolls('${esc(r.code)}','na_rolls','Non-Aadhaar roll numbers')">${cardNo(hyNum(r.h.na_n))}</button>` : '0']))}</div>`;
}

/* ---------- Training & DD ---------- */
function hyTrainRows(p) {
  const A = hyA(p), list = centersOf(p, 'Biometric'), seen = new Set(), out = [];
  list.forEach(c => { const k = normC(c.code); seen.add(k); const x = calcCenter({ ...p, services: ['Biometric'] }, c), d = (HY.dev && HY.dev.get(k)) || null, h = HY.rows && HY.rows.get(k);
    out.push({ c, a: A({ code: c.code }), op: x.all, d, sh: h ? h.d : null }); });
  (HY.dev || new Map()).forEach((d, k) => { if (!seen.has(k)) out.push({ c: { code: d.center_code }, a: {}, op: '', d, sh: null }); });
  return out;
}
function hyTraining(p) {
  if (!HY.dev) return '<div class="empty">Loading devices...</div>';
  const L = hyTrainRows(p), less = (op, v) => op === '' || v === '' ? '' : Math.max(0, op - v), sum = k => L.reduce((t, x) => t + (x.d ? hyNum(x.d[k]) : 0), 0);
  const zero = L.filter(x => !x.d || !hyNum(x.d.dd)).length;
  return `<div class="card">${cardsHtml2([['Centers', cardNo(L.length), ''], ['Data download devices', cardNo(sum('dd')), 'all exam shifts'], ['Centers with 0 login', cardNo(zero), 'no data download'], ['Training devices', cardNo(sum('train')), cardNo(sum('train_bio')) + ' bio devices'], ['Aadhaar training devices', cardNo(sum('train_tx')), 'unique devices']])}
    <p class="muted">These counts are also written into TV Data Download Calling (# Devices Data Download, # Devices Transaction Done, # Unique Bio Device, # Unique Aadhar Transaction). This shift's data download: ${esc(HY.shift)} columns.</p>
    ${hyTable(['Center Code', 'Center Name', 'RM Name', 'Total Operator', 'DD Devices (all)', 'DD Less Than OP', 'Avg Battery', 'Avg Download Time', `DD Devices ${HY.shift}`, 'Training Devices', 'Training Bio Devices', 'Training Less Than OP', 'Aadhaar Training Devices'],
      L.map(x => { const dd = x.d ? hyNum(x.d.dd) : 0, tr = x.d ? hyNum(x.d.train) : 0; return [esc(x.c.code), esc(x.c.name || ''), esc(x.a.rm || ''), x.op, dd ? cardNo(dd) : '<span class="tag red">0</span>', less(x.op, dd) || '', x.d && x.d.dd_battery !== null ? x.d.dd_battery + '%' : '', x.d ? hySecs(x.d.dd_secs) : '', x.sh ? hyNum(x.sh.dd_dev) : '', cardNo(tr), cardNo(x.d ? hyNum(x.d.train_bio) : 0), less(x.op, tr) || '', cardNo(x.d ? hyNum(x.d.train_tx) : 0)]; }))}</div>`;
}

/* ---------- MDM ---------- */
function hyMdm(p) {
  if (!HY.mdm) return '<div class="empty">Loading devices...</div>';
  const A = hyA(p), cm = new Map(centersOf(p, 'Biometric').map(c => [normC(c.code), c])), cnt = new Map();
  HY.mdm.forEach(x => { const s = x.status || 'Not in MDM list'; cnt.set(s, (cnt.get(s) || 0) + 1); });
  const L = HY.mdm.filter(x => !HY.mdmF || (x.status || 'Not in MDM list') === HY.mdmF).sort((a, b) => String(a.center_code).localeCompare(String(b.center_code), undefined, { numeric: true }));
  const up = ['Super Admin', 'Admin', 'Project Manager'].includes(ROLE);
  return `<div class="card">${cardsHtml2([['Devices seen', cardNo(HY.mdm.length), 'data download + enrollments'], ...[...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => [k, cardNo(v), hyPct(v, HY.mdm.length)])])}
    <div class="row" style="align-items:center;margin-bottom:10px">${up ? `<input type="file" id="hyMdmFile" accept=".xlsx,.xls,.csv" style="width:auto"><button class="btn or" onclick="hyMdmUpload()">Upload MDM status list</button><span class="muted" style="font-size:13px">First column device id, second column status (as the MDM status sheet). Devices match on their first 8 characters.</span>` : ''}
    <label>Status <select onchange="HY.mdmF=this.value;render()"><option value="">All</option>${[...cnt.keys()].sort().map(k => `<option ${k === HY.mdmF ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></label></div>
    ${hyTable(['Center Code', 'Center Name', 'RM Name', 'Device ID (8)', 'Seen in', 'MDM Status'], L.slice(0, 3000).map(x => { const c = cm.get(normC(x.center_code)) || {}; return [esc(x.center_code), esc(c.name || ''), esc(A({ code: c.code || x.center_code }).rm), esc(x.device_key), esc(String(x.srcs || '').replace('dd', 'Data download').replace('enroll', 'Enrollment')), x.status ? esc(x.status) : '<span class="tag amber">Not in MDM list</span>']; }))}
    ${L.length > 3000 ? `<p class="muted">First 3,000 of ${cardNo(L.length)} shown; Export to Excel has all.</p>` : ''}</div>`;
}
async function hyMdmUpload() {
  const f = $('#hyMdmFile') && $('#hyMdmFile').files[0]; if (!f) return toast('Choose the MDM status file first.', true);
  try {
    const wb = xlRead(await f.arrayBuffer()), aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
    const m = new Map(); aoa.forEach((r, i) => { const id = String(r[0] || '').trim(), st = String(r[1] || '').trim(); if (!id || (i === 0 && /device|imei|serial/i.test(id))) return; m.set(id.slice(0, 8).toUpperCase(), { device_key: id.slice(0, 8).toUpperCase(), device_id: id, status: st || null, updated_at: new Date().toISOString() }); });
    const rows = [...m.values()]; if (!rows.length) return toast('No device ids found in the first column.', true);
    for (let i = 0; i < rows.length; i += 500) { const { error } = await sb.from('mdm_status').upsert(rows.slice(i, i + 500), { onConflict: 'device_key' }); if (error) throw error; }
    toast(`MDM status saved for ${rows.length} devices.`); HY.mdm = null; render();
  } catch (e) { toast('MDM upload failed: ' + (e.message || e), true); }
}

/* ---------- sync and setup ---------- */
/* the reason a server function call failed: its JSON "error", else its text, else the client's message */
async function hyErr(error, data) {
  if (data && data.error) return data.error; const c = error && error.context;
  try { if (c && typeof c.clone === 'function') { const t = await c.clone().text(); try { const j = JSON.parse(t); if (j && j.error) return j.error; } catch (e) { } if (t) return t.slice(0, 300); } } catch (e) { }
  const m = (error && error.message) || String(error || 'unknown error');
  return /Failed to send|non-2xx|not found|404/i.test(m) ? m + ' - check that the harry-sync function is deployed (Verify JWT off) and supabase/sql_029-034_param_loginas_zmvc.sql (part 029) was run' : m;
}
async function hySync(opt = {}) {
  const p = getP(S.pid); if (!p) return; const b = $('#hySync'), lbl = t => { if (b) { b.disabled = true; b.textContent = t; } };
  lbl('Syncing...'); const R = []; let from = 0, note = '';
  try {
    for (let round = 0; round < 20; round++) {   // the server stops after ~100 s and says where to go on
      const { data, error } = await sb.functions.invoke('harry-sync', { body: { action: 'sync', project_id: p.code, ...opt, from } });
      if (error) throw new Error(await hyErr(error, data));
      if (data.error) throw new Error(data.error);
      R.push(...(data.results || [])); note = data.note || '';
      if (data.next === null || data.next === undefined) break;
      from = data.next; lbl(`Syncing... ${R.length} done, ${data.remaining} left`);
    }
    const bad = R.filter(r => r.status !== 'ok');
    toast(note || (`PARAM: ${R.length - bad.length} of ${R.length} synced` + (bad.length ? ' - ' + bad.map(r => r.shift + ': ' + (r.error || r.status)).join('; ') : '')), !!bad.length);
  } catch (e) { toast('PARAM sync failed: ' + (e.message || e), true); }
  finally { HY.list = null; HY.rows = null; HY.dev = null; HY.mdm = null; HY.csr = null; render(); if ($('#hyset')) hySetup(); }
}
let HYS = null;   // the setup dialog: shift rows (with tokens, from the database; never shown) and settings
async function hySetup() {
  const p = getP(S.pid); if (!p || !hyCanSetup(p)) return;
  const [sh, st] = await Promise.all([sb.from('harry_shifts').select('*').eq('project_id', p.code).order('kind', { ascending: false }).order('exam_date').order('shift'), sb.from('harry_settings').select('*').eq('project_id', p.code).maybeSingle()]);
  if (sh.error) return toast('PARAM setup: ' + (/does not exist|schema cache/.test(sh.error.message) ? 'run supabase/sql_029-034_param_loginas_zmvc.sql (part 029) first.' : sh.error.message), true);
  HYS = { p, rows: sh.data || [], set: st.data || { project_id: p.code, auto: false, every_min: 15 } };
  openModal('PARAM setup - ' + projTitle(p), hySetupHtml(), `<button class="btn ghost" onclick="hySync({all:true})">Sync all shifts</button><button class="btn or" onclick="hySync()">Sync now (current + today)</button><button class="btn" onclick="closeModal();render()">Close</button>`, true);
}
function hySetupHtml() {
  const S2 = HYS, st = S2.set, mins = [5, 10, 15, 20, 30, 45, 60, 120, 240];
  const row = r => `<tr data-id="${r.id}"><td><select data-f="kind" onchange="hyShiftSave(this)">${['ES', 'TS'].map(k => `<option ${k === r.kind ? 'selected' : ''}>${k}</option>`).join('')}</select></td>
    <td><input type="date" min="2020-01-01" max="2099-12-31" data-f="exam_date" value="${esc(r.exam_date)}" onchange="hyShiftSave(this)"></td><td><input data-f="shift" value="${esc(r.shift)}" style="width:60px" onchange="hyShiftSave(this)" ${r.kind === 'TS' ? 'disabled' : ''}></td>
    <td><input data-f="shift_id" value="${esc(r.shift_id)}" style="width:90px" onchange="hyShiftSave(this)"></td>
    <td><input type="password" data-f="token" value="" placeholder="${r.token ? 'saved - type to replace' : 'paste token'}" autocomplete="new-password" onchange="hyShiftSave(this)" style="width:140px"></td>
    <td style="text-align:center"><input type="checkbox" data-f="is_current" ${r.is_current ? 'checked' : ''} onchange="hyShiftSave(this)" aria-label="Current shift"></td>
    <td style="font-size:12px;max-width:220px;white-space:normal">${r.last_sync_at ? hyTime(r.last_sync_at) : ''} ${r.last_status ? `<span class="tag ${r.last_status === 'ok' ? 'green' : r.last_status === 'partial' ? 'amber' : 'red'}">${esc(r.last_status)}</span>` : ''}${r.last_error ? `<br><small class="muted">${esc(String(r.last_error).slice(0, 120))}</small>` : ''}</td>
    <td style="white-space:nowrap"><button class="btn ghost sm" onclick="hyShiftTest('${r.id}')">Test</button><button class="btn ghost sm" onclick="hySync({shift_row_id:'${r.id}'})">Sync</button><button class="btn ghost sm" style="color:var(--err)" onclick="hyShiftDel('${r.id}')">Delete</button></td></tr>`;
  return `<div id="hyset"><p class="muted">One row per PARAM shift. ES = exam shift (date + S1, S2 ...), TS = training shift. Each row has its own token (it is saved on the server and never shown again). Tick <b>Current</b> for the shift running now; "Sync now" syncs the current shift(s) and every exam shift of today.</p>
    <div class="row" style="align-items:center;gap:10px;margin-bottom:12px"><label><input type="checkbox" id="hyAuto" ${st.auto ? 'checked' : ''}> Automatic refresh</label><label>every <select id="hyEvery">${mins.map(m => `<option value="${m}" ${m === +st.every_min ? 'selected' : ''}>${m} minutes</option>`).join('')}</select></label><button class="btn ghost sm" onclick="hySetSave()">Save refresh setting</button>
    <span class="muted" style="font-size:12px">${st.last_auto_at ? 'Last automatic run ' + hyTime(st.last_auto_at) : 'Automatic refresh needs the schedule in supabase/sql_029-034_param_loginas_zmvc.sql (part 029) (PART 2).'}</span></div>
    <div class="tw"><table class="nofilter"><thead><tr><th>Kind</th><th>Date</th><th>Shift</th><th>PARAM shift id</th><th>Token</th><th>Current</th><th>Last sync</th><th></th></tr></thead><tbody>${S2.rows.map(row).join('') || '<tr><td colspan="8" class="empty">No shifts yet. Add them below.</td></tr>'}</tbody></table></div>
    <h4 style="margin-top:16px">Add shifts</h4>
    <div class="row" style="gap:8px;align-items:flex-end"><label>Kind <select id="hyK"><option>ES</option><option>TS</option></select></label><label>Date <input type="date" id="hyD" min="2020-01-01" max="2099-12-31"></label><label>Shift <input id="hyS" placeholder="S1" style="width:60px"></label><label>PARAM shift id <input id="hyI" style="width:100px"></label><label>Token <input type="password" id="hyT" autocomplete="new-password" style="width:170px"></label><button class="btn or" onclick="hyShiftAdd()">Add</button></div>
    <details style="margin-top:12px"><summary>Paste several rows (as in the Param tab)</summary><p class="muted" style="font-size:13px">One row per line: kind, shift id, date, shift - separated by tabs, commas or spaces, e.g. <code>ES 67035 01-12-2026 S1</code> or <code>TS 67041 27-11-2026</code>. Optionally a token as the 5th value. Rows without a token get the token typed here:</p>
    <textarea id="hyPaste" style="width:100%;min-height:110px" placeholder="ES	67035	01-12-2026	S1"></textarea><div class="row" style="gap:8px;margin-top:6px"><label>Token for rows without one <input type="password" id="hyPT" autocomplete="new-password" style="width:200px"></label><button class="btn or" onclick="hyShiftPaste()">Add these rows</button></div></details></div>`;
}
const hyDate = s => { s = String(s || '').trim(); let m; if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if ((m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/))) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if ((m = s.match(/^(\d{1,2})[\s\-]([A-Za-z]{3})[a-z]*[\s\-',]*(\d{2,4})$/))) { const mo = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2].toLowerCase()) / 3; if (mo >= 0) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${String(mo + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  const d = new Date(s); return isNaN(d) ? '' : d.toISOString().slice(0, 10); };
async function hyShiftWrite(rows) {
  const p = HYS.p, { error } = await sb.from('harry_shifts').upsert(rows.map(r => ({ project_id: p.code, updated_at: new Date().toISOString(), ...r })), { onConflict: 'project_id,kind,shift_id' });
  if (error) { toast('Not saved: ' + error.message, true); return false; } return true;
}
async function hyShiftAdd() {
  const k = val('hyK'), r = { kind: k, exam_date: val('hyD'), shift: k === 'TS' ? '' : (val('hyS') || 'S1').toUpperCase(), shift_id: val('hyI'), token: val('hyT') };
  if (!r.exam_date || !r.shift_id) return toast('Date and PARAM shift id are needed.', true);
  if (!dateOk(r.exam_date)) return toast(DATE_RULE, true);
  if (await hyShiftWrite([r])) { toast('Shift added'); hySetup(); HY.list = null; }
}
async function hyShiftPaste() {
  const tok = val('hyPT'), rows = [], bad = [];
  String($('#hyPaste').value || '').split(/\r?\n/).forEach(line => { const a = line.trim().split(/\t|,|\s{2,}|\s(?=\S)/).map(x => x.trim()).filter(Boolean); if (!a.length) return;
    const k = String(a[0]).toUpperCase(); if (!['ES', 'TS'].includes(k)) { if (!/^(token|currentshift)$/i.test(a[0])) bad.push(line); return; }
    let rest = a.slice(2), date = ''; for (let n = 3; n >= 1 && !date; n--) { const d = hyDate(rest.slice(0, n).join(' ')); if (d) { date = d; rest = rest.slice(n); } }
    const sh = k === 'ES' ? String(rest.find(x => /^S\d+$/i.test(x)) || 'S1').toUpperCase() : '', t = rest.find(x => !/^S\d+$/i.test(x) && x.length > 12) || tok;
    if (!a[1] || !date || !dateOk(date)) { bad.push(line); return; } rows.push({ kind: k, shift_id: String(a[1]).replace(/\.0+$/, ''), exam_date: date, shift: sh, ...(t ? { token: t } : {}) }); });
  if (!rows.length) return toast('No ES / TS rows found' + (bad.length ? ': ' + bad[0] : ''), true);
  if (await hyShiftWrite(rows)) { toast(`${rows.length} shift(s) added${bad.length ? `, ${bad.length} line(s) skipped` : ''}`); hySetup(); HY.list = null; }
}
async function hyShiftSave(el) {
  const id = el.closest('tr').dataset.id, f = el.dataset.f; let v = el.type === 'checkbox' ? el.checked : el.value.trim();
  if (f === 'token' && !v) return; if (f === 'shift') v = String(v).toUpperCase();
  if (f === 'exam_date' && !dateOk(v)) { const r0 = HYS.rows.find(x => x.id === id); el.value = r0 ? r0.exam_date : ''; return toast(DATE_RULE, true); }
  const { error } = await sb.from('harry_shifts').update({ [f]: v, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) return toast('Not saved: ' + error.message, true);
  if (f === 'token') { el.value = ''; el.placeholder = 'saved - type to replace'; }
  const r = HYS.rows.find(x => x.id === id); if (r) r[f] = f === 'token' ? 'x' : v; toast('Saved'); HY.list = null;
}
async function hyShiftDel(id) {
  const r = HYS.rows.find(x => x.id === id); if (!r || !confirm(`Delete ${r.kind} ${r.exam_date} ${r.shift} (${r.shift_id})? The figures already synced stay.`)) return;
  const { error } = await sb.from('harry_shifts').delete().eq('id', id); if (error) return toast('Not deleted: ' + error.message, true); toast('Deleted'); hySetup(); HY.list = null;
}
async function hyShiftTest(id) {
  toast('Checking with PARAM...');
  const { data, error } = await sb.functions.invoke('harry-sync', { body: { action: 'test', project_id: HYS.p.code, shift_row_id: id } });
  if (error) return toast('Test failed: ' + await hyErr(error, data), true);
  toast(data.ok ? `Token and shift id work (${(data.headers || []).length} columns in the report).` : 'PARAM says: ' + (data.error || 'not working'), !data.ok);
}
async function hySetSave() {
  const row = { project_id: HYS.p.code, auto: $('#hyAuto').checked, every_min: +val('hyEvery') || 15, updated_at: new Date().toISOString() };
  const { error } = await sb.from('harry_settings').upsert(row, { onConflict: 'project_id' }); if (error) return toast('Not saved: ' + error.message, true);
  HYS.set = { ...HYS.set, ...row }; HY.set = HYS.set; toast(row.auto ? `Automatic refresh every ${row.every_min} minutes` : 'Automatic refresh off');
}

/* ---------- export (the tab on screen) ---------- */
function hyExport() {
  const p = getP(S.pid); if (!p || !HY.rows) return; const wb = XLSX.utils.book_new(), add = (name, aoa) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name.slice(0, 31));
  const strip = v => String(v ?? '').replace(/<[^>]+>/g, '');
  if (HY.sub === 'Centers' || HY.sub === 'RM summary' || HY.sub === 'Modality') { const cols = hyCols(p); add('Center-CSR-Matching', [cols.map(k => k[0]), ...hySort(hyScreenCols(p), hyFiltered(p, hyScreenCols(p), -1)).map(r => cols.map(k => { const v = hyVal(k, r); return typeof v === 'number' ? v : strip(v); }))]); }
  if (HY.sub === 'RM summary') { const A = hyA(p); add('RM Summary', [['RM Name', 'Total Center', 'Matched', 'Mis matched', 'Pending From Client', 'Candidate Missed', 'Profile Not Created', 'Enrollment not started', 'Unsynced', 'Candidate Missed - Unsynced', 'Pending Profile >30% Pendency'], ...hyGroup(hyBuild(p), r => A(r).rm || '(no RM)').map(a => [a.k, a.t, a.m, a.nm, a.pc, a.miss, a.prof, a.ns, a.un, a.miss - a.un, a.pp30])]); }
  if (HY.sub === 'Device shortfall') add('Device Shortfall', [['Center Code', 'Client Code', 'Center Name', 'City', 'State', 'RM Name', 'AM Name', 'Allotted', 'Aadhaar', 'Non Aadhaar', 'Present', 'Aadhaar %', 'Attendance %', 'Total Manpower', 'Unique Profiles', 'Working Device', 'Device Shortfall', 'Device Shortfall %'], ...hySfFilter(hyShortRows(p)).map(x => [x.r.code, x.r.cc.client || '', x.r.cc.name || '', x.r.cc.city || '', x.r.cc.state || '', x.A.rm, x.A.am, x.allot, x.aad, x.na, x.pres, x.ap === '' ? '' : x.ap, x.att === '' ? '' : x.att, x.op, x.uniq, x.wd, x.sf, x.sfp])]);
  if (HY.sub === 'CSR status' && HY.csr) add('CSR Status', [['Exam Date', 'Shift', 'RM Name', 'AM Name', 'Vendor Name', 'State', 'City', 'Center Count', 'CSR Uploaded', 'CSR Verified by RM', 'CSR Pending', 'CSR files'], ...hyCsrRows(p).map(r => [r.date, r.shift, r.rm, r.am, r.vendor, r.state, r.city, 1, r.up, r.ver, 1 - r.up, r.n])]);
  if (HY.sub === 'Modality' && HY.sum) { const s = HY.sum.d; add('Summary Modality', [['Metric', 'Count'], ['Unique Roll No Count', s.uniq], ['SUCCESS Response Count', s.success_rows], ['Face Count (Unique Roll No)', s.face], ['Iris Count (Unique Roll No)', s.iris], ['Fingerprint Count (Unique Roll No)', s.fp], ['Never verified', s.failed_rolls]]);
    add('Failure reasons', [['Reasons', 'Count', 'FINGERPRINT', 'FACE', 'IRIS'], ...Object.entries(s.reasons || {}).map(([k, v]) => [k, v.total, v.fp, v.face, v.iris])]); }
  if (HY.sub === 'Training & DD' && HY.dev) add('Training & DD', [['Center Code', 'Center Name', 'RM Name', 'Total Operator', 'DD Devices', 'Avg Battery', 'Avg Download Time', 'Training Devices', 'Training Bio Devices', 'Aadhaar Training Devices'], ...hyTrainRows(p).map(x => [x.c.code, x.c.name || '', x.a.rm || '', x.op, x.d ? x.d.dd : 0, x.d ? x.d.dd_battery : '', x.d ? hySecs(x.d.dd_secs) : '', x.d ? x.d.train : 0, x.d ? x.d.train_bio : 0, x.d ? x.d.train_tx : 0])]);
  if (HY.sub === 'MDM' && HY.mdm) add('MDM Report', [['Center Code', 'Device ID', 'Seen in', 'Status'], ...HY.mdm.map(x => [x.center_code, x.device_key, x.srcs, x.status || 'Not in MDM list'])]);
  if (!wb.SheetNames.length) return toast('Nothing to export yet.', true);
  XLSX.writeFile(wb, `${fsafe(p.code)}_Device_master_${HY.date}_${HY.shift}_${HY.sub.replace(/\W+/g, '_')}.xlsx`);
}
