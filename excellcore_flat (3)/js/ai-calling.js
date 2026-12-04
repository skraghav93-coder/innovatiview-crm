/* =====================================================================
   [26] AI CALLING - AI calls and click-to-call through providers set up by a Super Admin
   26.1  Providers list (names only; keys stay on the server) and the call to the ai-calling server function
   26.2  One number: the phone button next to a number (Call / AI call / Click to call)
   26.3  Bulk: every row that matches the sheet's current filters (Operator Calling, Exam day, Mock, TV Data Download)
   26.4  Results: the provider's webhook writes the AI columns; the portal shows them over the saved values and refreshes
         while calls are running (the sync never sends these columns back unless an Admin changed them)
   26.5  Super Admin: Others > Calling providers (address, key, request format, Fetch format, test call, webhook, result fields)
   Server side: supabase/functions/ai-calling, supabase/functions/ai-calling-webhook, supabase/sql_011-020_people_access.sql (part 017)
   ===================================================================== */
const AI_SHEETS = ['Operator Calling', 'Exam day Calling', 'Mock Calling', 'TV Data Download Calling'];
const AI_COLS = { 'Operator Calling': ['aics', 'rec', 'aic'], 'Exam day Calling': ['ae1', 'ae2', 'apc', 'aeu', 'aes'], 'Mock Calling': ['aics', 'rec'], 'TV Data Download Calling': ['aics', 'rec', 'dd', 'trd', 'ub', 'ua'] };   /* TV device counts: written by harry-sync (PARAM) */
const AI_VARS = ['number', 'number_e164', 'name', 'center_code', 'center_name', 'city', 'state', 'project_id', 'project_name', 'exam', 'service', 'sheet', 'exam_date', 'shift', 'op_no', 'call_ref', 'callback_url', 'agent_number', 'agent_name', 'secret', 'calls'];
let CALLP = [];            // providers: id, name, kind, active, sheets
let AIR = {};              // project|service|sheet -> Map(row key -> latest AI values from the database)
let AI_WATCH = null;       // a bulk send being followed: { batch, key, until }
const canAiBulk = () => ['Super Admin', 'Admin', 'Project Manager', 'RM'].includes(ROLE);
const canAiOne = () => ['Super Admin', 'Admin', 'Project Manager', 'RM', 'AM'].includes(ROLE);
const provFor = (sheet, kind) => CALLP.filter(x => x.active && (x.sheets || []).includes(sheet) && (!kind || x.kind === kind));

/* ---- [26.1] Providers and the server function ---- */
async function aiLoadProviders() {
  try { const { data, error } = await sb.from('call_providers').select('id,name,kind,active,sheets').order('name'); CALLP = error ? [] : (data || []); }
  catch (e) { CALLP = []; }
}
async function aiInvoke(body) {
  const { data, error } = await sb.functions.invoke('ai-calling', { body });
  if (error) { let m = error.message; try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch (e) { } throw new Error(m); }
  if (data && data.error) throw new Error(data.error);
  return data;
}
/* A sheet row (by its key) -> what the server needs: which row, which center, and values for the request */
function aiTarget(p, sv, sheet, rk, number, name, shift) {
  const def = SHEET_TABLES[sheet], kc = def && sheetKeyCols[def.kind](p, rk); if (!kc) return null;
  const c = centersOf(p, sv).find(x => String(x.code) === String(kc.center_code)) || {};   // the same center the row shows (CSO: from the Bio Center List)
  const rowData = (((db.opc || {})[p.code + '|' + sv + '|' + sheet] || {})[rk]) || {};
  const own = sheet === 'Operator Calling' && normMobile(rowData.num || '') === normMobile(number || '');
  /* the name the AI says is the row's own operator name (the call button may only know the column it sits in) */
  /* Operator Calling of every service (Biometric, Frisking = guards, CSO): always the "Biometric Operator Name" column of the row */
  if (sheet === 'Operator Calling') name = rowData.name || rowData.sqname || '';
  else if (!name || /number|mobile|contact|calling/i.test(name)) name = rowData.name || rowData.sqname || '';
  return { project_id: p.code, center_code: kc.center_code, number, name: name || '', shift: shift || 1, guard: own,
    pk: { project_code: pcodeOf(p, sv) || p.code, service: sv, ...kc },
    vars: { center_name: c.name || '', city: c.city || '', state: c.state || '', project_name: projTitle(p), exam: p.exam || p.name || '', service: sv, ...aiTimes(p, sv, kc.exam_date, shift || 1),
      center_address: c.addr || '', op_no: kc.op_no || '', designation: kc.op_no ? (typeof desOf === 'function' ? desOf(p, { n: kc.op_no, d: projDates(p).indexOf(kc.exam_date), x: aiCalc(p, sv, c) }, sv) : '') : '',
      exam_date_text: kc.exam_date && /^\d{4}-/.test(kc.exam_date) ? new Date(kc.exam_date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '',
      exam_date_dmy: kc.exam_date && /^\d{4}-\d{2}-\d{2}$/.test(kc.exam_date) ? kc.exam_date.split('-').reverse().map(x => String(+x)).join('/') : '',
      service_name: sv } };
}
const aiCalc = (p, sv, c) => { const s0 = S.svc; S.svc = sv; try { return calcCenter(p, c); } finally { S.svc = s0; } };   // guard numbers of the row's own service
/* exam and reporting time of a shift, from the project (day-wise timings when the project has them) */
function aiTimes(p, sv, iso, shift) {
  const pick = k => { const dw = p.dayWise && p[k + 'D'] && iso ? p[k + 'D'][iso] : null, a = Array.isArray(dw) ? dw : p[k]; return Array.isArray(a) ? (a[shift - 1] || []) : []; };
  const dur = pick('dur'), base = pick('bwin')[0] || pick('fwin')[0] || dur[0] || '';
  return { exam_time: dur[0] ? dur[0] + (dur[1] ? ' - ' + dur[1] : '') : '', exam_start: dur[0] || '', reporting_time: aiMinus(base, 120) };
}
/* reporting time = 2 hours before the start of the Biometric window (Frisking window, or the exam start, when there is none) */
function aiMinus(t, min) {
  const m = String(t || '').trim().match(/^(\d{1,2})[:.](\d{2})\s*(am|pm)?$/i); if (!m) return t || '';
  let h = +m[1] % 12 + ((m[3] || '').toLowerCase() === 'pm' ? 12 : 0); if (!m[3]) h = +m[1];
  const v = ((h * 60 + +m[2] - min) % 1440 + 1440) % 1440, H = Math.floor(v / 60), M = v % 60;
  return String((H % 12) || 12).padStart(2, '0') + ':' + String(M).padStart(2, '0') + (H < 12 ? ' AM' : ' PM');   // e.g. 05:30 AM
}
function aiReport(r, what) {
  const sk = (r.skipped || []).length, f = r.failed || 0;
  const why = [...new Set((r.skipped || []).map(x => x.reason))].join(', ');
  toast(`${what}: ${r.sent || 0} sent` + (r.waiting ? `, ${r.waiting} waiting their turn (the provider takes ${30} a minute; keep ExcellCore open or switch on the schedule)` : '') + (f ? `, ${f} failed${r.errors && r.errors[0] ? ' (' + r.errors[0] + ')' : ''}` : '') + (sk ? `, ${sk} skipped (${why})` : '') + (r.sent ? '. Results fill in as the calls end.' : ''), !r.sent);
}

/* ---- [26.2] One number ---- */
function aiPopExtra(btn, num, name) {   // buttons added to the call popup next to "Call"
  const rk = btn.dataset.rk, sheet = S.otab;
  if (!rk || S.view !== 'ops' || !AI_SHEETS.includes(sheet) || !canAiOne()) return '';
  const ai = provFor(sheet, 'ai'), cl = provFor(sheet, 'click'); if (!ai.length && !cl.length) return '';
  const b = (kind, label, list) => list.length ? `<button type="button" class="btn ghost sm" title="${esc(label + ' via ' + list[0].name)}" onclick="aiOne('${kind}','${esc(num)}','${esc(String(name || '').replace(/'/g, ''))}','${esc(rk)}')">${label}</button>` : '';
  return b('ai', 'AI call', ai) + b('click', 'Click to call', cl);
}
function aiPopHead(btn) {   // above the numbers: which provider (when there are several) and, on Exam day, which shift's ETA
  if (!btn.dataset.rk || S.view !== 'ops' || !AI_SHEETS.includes(S.otab) || !canAiOne()) return '';
  const all = provFor(S.otab); if (!all.length) return '';
  const pick = all.length > 1 ? `<select id="cp_prov" style="height:28px;font-size:12.5px">${all.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select>` : '';
  const sh = S.otab === 'Exam day Calling' ? `<select id="cp_shift" style="height:28px;font-size:12.5px"><option value="1">ETA S1</option><option value="2">ETA S2</option></select>` : '';
  return pick || sh ? `<div class="row" style="gap:6px;padding:2px 4px 6px">${pick}${sh}</div>` : '';
}
async function aiOne(kind, number, name, rk) {
  const p = getP(S.pid), sv = curSvc(p), sheet = S.otab, list = provFor(sheet, kind); if (!p || !list.length) return;
  const prov = list.length > 1 ? list.find(x => x.id === (document.getElementById('cp_prov') || {}).value) || list[0] : list[0];
  const t = aiTarget(p, sv, sheet, rk, number, name, +((document.getElementById('cp_shift') || {}).value || 1)); if (!t) return toast('This row cannot be called.', true);
  const pop = document.getElementById('cpop'); if (pop) pop.remove();
  try { const r = await aiInvoke({ action: 'call', provider_id: prov.id, sheet, bulk: false, targets: [t] }); aiReport(r, (kind === 'click' ? 'Click to call (your phone rings first)' : 'AI call') + ' to ' + number); if (r.sent || r.waiting) aiWatch(r.batch_id, opK(p)); }
  catch (e) { toast('Call not placed: ' + e.message, true); }
}
/* Phone button next to a typed number: opens the same popup for the number in the box */
function aiPopInput(btn) { const i = btn.parentElement.querySelector('input'); btn.dataset.t = (i && i.value) || ''; if (!phonesIn(btn.dataset.t).length) return toast('Type a valid 10 digit mobile number first.', true); callPop(btn); }

/* ---- [26.3] Bulk ---- */
function aiNumberCols(cols) {   // columns of this sheet that hold phone numbers
  return cols.map((k, j) => [k, j]).filter(([k]) => PHK.includes(k[1]) || (typeof CALLABLE !== 'undefined' && CALLABLE.test(k[0])) || /name\s*&\s*no/i.test(k[0]));
}
function aiBulkOpen() {
  const p = getP(S.pid), sheet = S.otab; if (!p) return toast('Select a project first.', true);
  const provs = provFor(sheet, 'ai'); if (!provs.length) return toast('No AI calling provider is set up for ' + sheet + '. A Super Admin adds one in Others > Calling providers.', true);
  const cm = cmapOf(p), cols = opCols(p, cm), nc = aiNumberCols(cols); if (!nc.length) return toast('This sheet has no number column.', true);
  const def = nc.find(([k]) => k[1] === 'num') || nc.find(([k]) => k[1] === 'mpn') || nc[0];
  openModal('AI calling - ' + sheet,
    `<p class="lead" style="margin-top:0">Calls every row that matches this sheet's current filters (all pages), in <b>${esc(projTitle(p))}</b> / ${esc(curSvc(p))}. Set the filters on the sheet first.</p>
     <table class="qa"><tr><td>Provider</td><td><select id="ab_prov">${provs.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></td></tr>
       <tr><td>Number to call</td><td><select id="ab_col" onchange="aiBulkPreview()">${nc.map(([k, j]) => `<option value="${j}" ${k === def[0] ? 'selected' : ''}>${esc(k[0])}</option>`).join('')}</select></td></tr>
       <tr><td>When a cell has several numbers</td><td><select id="ab_all" onchange="aiBulkPreview()"><option value="1">Call all of them</option><option value="0">Call the first only</option></select></td></tr>
       ${sheet === 'Exam day Calling' ? '<tr><td>ETA for shift</td><td><select id="ab_shift"><option value="1">Shift 1 (AI ETA S1)</option><option value="2">Shift 2 (AI ETA S2)</option></select></td></tr>' : ''}</table>
     <div id="ab_prev" class="muted" style="margin-top:8px"></div>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn or" id="ab_go" onclick="aiBulkSend()">Send calls</button>`, true);
  aiBulkPreview();
}
let AB = null;   // the calls about to be sent
function aiBulkPreview() {
  const p = getP(S.pid), sv = curSvc(p), sheet = S.otab, cm = cmapOf(p), cols = opCols(p, cm), j = +val('ab_col'), all = val('ab_all') === '1', k = cols[j];
  const rows = opScan(p, cols, cm, 0, 1e9).page, list = [], seen = new Set(); let none = 0, bad = 0, dup = 0;
  rows.forEach(r => {
    const raw = PHK.includes(k[1]) ? String(r[k[1]] || '') : String(opVal(k, r) || ''), found = phonesIn(raw);
    if (!found.length) { if (raw.replace(/\D/g, '').length) bad++; else none++; return; }
    (all ? found : found.slice(0, 1)).forEach(x => { const key = x.num + '|' + r.k; if (seen.has(key)) { dup++; return; } seen.add(key); list.push({ r, num: x.num, name: x.name || r.name || '' }); });
  });
  AB = { p, sv, sheet, list };
  const max = 2000, over = list.length > max;
  $('#ab_prev').innerHTML = `<b>${list.length}</b> call(s) from ${rows.length} row(s)` + (none ? `; ${none} row(s) have no number` : '') + (bad ? `; ${bad} not a valid mobile` : '') + (dup ? `; ${dup} repeated` : '') +
    (over ? `<div style="color:var(--err)">At most ${max} calls at a time: narrow the filters.</div>` : '') +
    (list.length ? `<div style="margin-top:6px">First: ${list.slice(0, 5).map(x => esc((x.name ? x.name + ' ' : '') + x.num + ' (' + x.r.c + ')')).join(', ')}${list.length > 5 ? ' ...' : ''}</div>` : '');
  const go = $('#ab_go'); if (go) go.disabled = !list.length || over;
}
async function aiBulkSend() {
  if (!AB || !AB.list.length) return; const { p, sv, sheet, list } = AB, prov = val('ab_prov'), shift = +(val('ab_shift') || 1);
  if (!confirm(`Send ${list.length} AI call(s) now? The provider starts calling straight away.`)) return;
  const go = $('#ab_go'); if (go) { go.disabled = true; go.textContent = 'Sending...'; }
  const tot = { sent: 0, failed: 0, skipped: [], errors: [] }; let batch = null;
  try {
    for (let i = 0; i < list.length; i += 500) {
      const targets = list.slice(i, i + 500).map(x => aiTarget(p, sv, sheet, x.r.k, x.num, x.name, shift)).filter(Boolean);
      const r = await aiInvoke({ action: 'call', provider_id: prov, sheet, bulk: true, targets });
      tot.sent += r.sent || 0; tot.waiting = (tot.waiting || 0) + (r.waiting || 0); tot.failed += r.failed || 0; tot.skipped.push(...(r.skipped || [])); tot.errors.push(...(r.errors || [])); batch = batch || r.batch_id;
      if (go) go.textContent = `Sending... ${Math.min(i + 500, list.length)} / ${list.length}`;
      if (r.sent || r.waiting) aiWatch(r.batch_id, opK(p));
    }
    closeModal(); aiReport(tot, 'AI calling');
  } catch (e) { toast('Calls stopped: ' + e.message + (tot.sent ? ` (${tot.sent} were already sent)` : ''), true); if (go) { go.disabled = false; go.textContent = 'Send calls'; } }
}

/* ---- [26.4] Results ---- */
const AI_DB_COLS = sheet => { const def = SHEET_TABLES[sheet]; return (AI_COLS[sheet] || []).map(k => [k, def.cols[k]]).filter(x => x[1]); };
async function aiFetchResults(p, sv, sheet) {   // the AI columns of this sheet as the database has them now
  const def = SHEET_TABLES[sheet], ac = AI_DB_COLS(sheet); if (!def || !ac.length) return;
  const or = ac.map(([, c]) => c + '.not.is.null').join(','), m = new Map();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(def.table).select([...def.pk, ...ac.map(x => x[1])].join(',')).eq('project_id', p.code).eq('service', sv).or(or).range(from, from + 999);
    if (error) return;
    (data || []).forEach(r => { const rk = sheetRowKey[def.kind](p, r); if (rk === null) return; const o = {}; ac.forEach(([k, c]) => { if (r[c] !== null && r[c] !== undefined) o[k] = r[c]; }); m.set(rk, o); });
    if (!data || data.length < 1000) break;
  }
  AIR[p.code + '|' + sv + '|' + sheet] = m; AIR_AT[p.code + '|' + sv + '|' + sheet] = Date.now();
}
const AIR_AT = {};
/* Called when a calling sheet opens: refresh its AI results now and then (not more than every 2 minutes) */
function aiOnSheet(p) {
  if (!p || !AI_SHEETS.includes(S.otab)) return; const sv = curSvc(p), key = p.code + '|' + sv + '|' + S.otab;
  if (AIR_AT[key] && Date.now() - AIR_AT[key] < 120000) return;
  AIR_AT[key] = Date.now(); aiFetchResults(p, sv, S.otab).then(() => aiRedraw(key), () => { });   // no results (e.g. 017 not run yet): the sheet just shows the saved values
}
function aiRedraw(key) {   // redraw only if that sheet is on screen and nobody is typing in it
  const p = getP(S.pid); if (!p || S.view !== 'ops' || key !== opK(p)) return;
  const a = document.activeElement; if (a && $('#view').contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) { setTimeout(() => aiRedraw(key), 4000); return; }
  if (typeof opRefresh === 'function') opRefresh(); else render();
}
/* After sending: check the calls every 20 seconds for up to an hour; new results are fetched and shown */
function aiWatch(batch, key) {
  const [pc, sv, ...rest] = key.split('|'), sheet = rest.join('|');
  AI_WATCH = { batches: [...new Set([...(AI_WATCH && AI_WATCH.key === key ? AI_WATCH.batches : []), batch])], key, pc, sv, sheet, until: Date.now() + 3600000, done: AI_WATCH && AI_WATCH.key === key ? AI_WATCH.done : -1 };
  if (!AI_WATCH.timer) aiTick();
}
async function aiTick() {
  const w = AI_WATCH; if (!w) return;
  if (Date.now() > w.until) { AI_WATCH = null; return; }
  try {
    const { data } = await sb.from('call_jobs').select('status').in('batch_id', w.batches);
    const st = (data || []).reduce((a, x) => (a[x.status] = (a[x.status] || 0) + 1, a), {}), done = (st.completed || 0) + (st.failed || 0);
    if (done !== w.done) { w.done = done; const p = getP(w.pc); if (p) { await aiFetchResults(p, w.sv, w.sheet).catch(() => { }); aiRedraw(w.key); } }
    w.status = st;
    /* Vocalis AI: calls waiting their turn are sent (30 a minute), and results are asked for when a message from the provider was missed */
    if (st.queued) aiInvoke({ action: 'drain' }).catch(() => { });
    if (st.sent && (!w.polled || Date.now() - w.polled > 60000)) { w.polled = Date.now(); aiInvoke({ action: 'poll' }).catch(() => { }); }
    const el = document.getElementById('ai_status'); if (el) el.textContent = aiStatusText();
    if ((data || []).length && !(st.queued || 0) && !(st.sent || 0)) { AI_WATCH = null; return; }   // every call has ended
  } catch (e) { }
  w.timer = setTimeout(() => { w.timer = null; aiTick(); }, 20000);
}
const aiStatusText = () => { const s = (AI_WATCH && AI_WATCH.status) || {}; const t = Object.values(s).reduce((a, b) => a + b, 0); return t ? `AI calls: ${t} sent, ${s.completed || 0} ended, ${s.failed || 0} failed, ${(s.sent || 0) + (s.queued || 0)} running` : ''; };
/* Buttons for the sheet's top bar */
function aiSheetButtons(p) {
  if (!p || !AI_SHEETS.includes(S.otab) || isSpecial()) return '';
  const b = canAiBulk() && provFor(S.otab, 'ai').length ? `<button class="btn ghost" onclick="aiBulkOpen()" title="AI call every row that matches the filters">AI calling</button>` : '';
  const s = AI_WATCH && AI_WATCH.key === opK(p) ? `<span class="muted" id="ai_status">${esc(aiStatusText())}</span>` : '';
  return b + s;
}

/* ---- [26.5] Super Admin: Calling providers ---- */
let CPV = { list: null, jobs: null, err: '' };
let CPPOLL = null;
async function cpLoad() {
  /* providers without a webhook (Vocalis): ask them about unfinished calls first, so the list shows their latest result */
  if (CPV.list && CPV.list.some(x => x.active && x.config && x.config.poll)) { try { await aiInvoke({ action: 'poll' }); } catch (e) { console.warn('poll: ' + e.message); } }
  const [a, b] = await Promise.all([sb.from('call_providers').select('*').order('name'), sb.from('call_jobs').select('id,provider_id,created_at,provider_name,sheet,number,name,status,error,result,created_by_name').order('created_at', { ascending: false }).limit(100)]);
  CPV.list = a.error ? [] : (a.data || []); CPV.jobs = b.error ? [] : (b.data || []); CPV.err = a.error ? a.error.message : '';
  if (S.view === 'calling') render();
  /* while calls are still running on a provider that has to be asked, the list refreshes itself every 15 seconds */
  clearTimeout(CPPOLL);
  const pollIds = new Set(CPV.list.filter(x => x.config && x.config.poll).map(x => x.id));
  if (S.view === 'calling' && CPV.jobs.some(j => j.status === 'sent' && pollIds.has(j.provider_id))) CPPOLL = setTimeout(() => { if (S.view === 'calling') cpLoad(); }, 15000);
}
function vCalling() {
  if (ROLE !== 'Super Admin') return '<div class="empty">Only a Super Admin manages calling providers.</div>';
  if (CPV.list === null) { cpLoad().then(() => { if (CPV.list.some(x => x.active && x.config && x.config.poll) && CPV.jobs.some(j => j.status === 'sent')) cpLoad(); }); return '<h2>Calling providers</h2><div class="empty">Loading...</div>'; }
  const when = d => new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `<div class="ph"><div><h2>Calling providers</h2><p class="lead">AI calling and click-to-call providers. The key stays on the server; the portal only sends the numbers and the details you map below.</p></div>
    <div class="row"><button class="btn ghost" onclick="CPV.list=null;render()">Refresh</button><button class="btn ghost" onclick="cpBolnaForm()" title="Real AI voice calls in India through Bolna (bolna.ai): needs a Bolna account, an agent and its API key">+ Add Bolna (real calls)</button><button class="btn ghost" onclick="cpVocalisAIForm()" title="Real AI voice calls in India through Vocalis by Avyxon (vocalis.avyxon.ai): needs a published agent and an API key">+ Add Vocalis AI (real AI calls)</button><button class="btn ghost" onclick="cpExotelForm()" title="Real click to call in India through Exotel (exotel.com): your phone rings first, then the number is connected">+ Add Exotel (real click to call)</button><button class="btn ghost" onclick="cpVocalisForm()" title="Real click to call in India through Vocalis by Avyxon: your phone rings first, then the number is connected">+ Add Vocalis (real click to call)</button><button class="btn ghost" onclick="cpServetelForm()" title="Real click to call in India through Servetel / Acefone (servetel.in): your phone rings first, then the number is connected">+ Add Servetel (real click to call)</button><button class="btn ghost" onclick="cpDemo()" title="A free test provider: no real phone calls, results come back in 5-15 seconds">+ Add demo provider (free, for testing)</button><button class="btn or" onclick="cpForm()">+ Add provider</button></div></div>
    ${CPV.err ? `<div class="card" style="color:var(--err)">Could not read providers: ${esc(CPV.err)}. Run supabase/sql_011-020_people_access.sql (part 017) first.</div>` : ''}
    <div class="card"><div class="tw"><table><thead><tr><th>Name</th><th>Kind</th><th>Sheets</th><th>Status</th><th>Actions</th></tr></thead><tbody>${CPV.list.map((x, i) => `<tr>
      <td data-label="Name"><b>${esc(x.name)}</b></td><td data-label="Kind">${x.kind === 'click' ? 'Click to call' : 'AI calling'}</td><td data-label="Sheets" style="white-space:normal">${esc((x.sheets || []).join(', '))}</td>
      <td data-label="Status"><span class="pill ${x.active ? 'Active' : 'Completed'}">${x.active ? 'On' : 'Off'}</span></td>
      <td data-label="Actions"><button class="btn ghost sm" onclick="cpForm(${i})">Edit</button> <button class="btn ghost sm" onclick="cpDelete(${i})">Delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No providers yet.</td></tr>'}</tbody></table></div></div>
    <div class="card"><h3>Latest calls</h3><div class="tw" style="max-height:420px"><table><thead><tr><th>When</th><th>By</th><th>Provider</th><th>Sheet</th><th>Number</th><th>Status</th><th>Result / error</th></tr></thead><tbody>${(CPV.jobs || []).map(j => `<tr>
      <td>${esc(when(j.created_at))}</td><td>${esc(j.created_by_name || '')}</td><td>${esc(j.provider_name || '')}</td><td>${esc(j.sheet || '')}</td><td>${esc((j.name ? j.name + ' ' : '') + j.number)}</td>
      <td><span class="pill ${j.status === 'completed' ? 'Active' : j.status === 'failed' ? 'Cancelled' : 'Upcoming'}">${esc(j.status)}</span></td>
      <td style="white-space:normal;max-width:360px">${esc(j.error || (j.result ? [j.result.status, j.result.answer, j.result.confirmation].filter(Boolean).join(' | ') : ''))}${j.result && /^https?:\/\//.test(j.result.recording || '') ? ` <a href="${esc(j.result.recording)}" target="_blank" rel="noopener">Recording</a>` : j.result && j.result.recording && j.id ? ` <button class="btn ghost sm" onclick="aiPlayRec('${esc(j.id)}')">Play recording</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">No calls yet.</td></tr>'}</tbody></table></div></div>`;
}
async function cpDelete(i) {
  const x = CPV.list[i]; if (!x || !confirm('Delete provider ' + x.name + '? Its key is deleted too; the call history stays.')) return;
  const { error } = await sb.from('call_providers').delete().eq('id', x.id); if (error) return toast('Not deleted: ' + error.message, true);
  toast('Provider deleted'); CPV.list = null; aiLoadProviders(); render();
}
const J = v => v === undefined || v === null || v === '' ? '' : (typeof v === 'string' ? v : JSON.stringify(v, null, 2));
const ta = (id, v, rows, ph) => `<textarea id="${id}" rows="${rows || 4}" spellcheck="false" style="width:100%;font-family:ui-monospace,monospace;font-size:12.5px" placeholder="${esc(ph || '')}">${esc(J(v))}</textarea>`;
function cpForm(i) {
  const x = i === undefined ? { name: '', kind: 'ai', active: true, sheets: AI_SHEETS.slice(), config: {} } : CPV.list[i], c = x.config || {}, s = c.send || {}, f = c.format || {}, w = c.webhook || {};
  CPV.edit = x.id || null;
  openModal(x.id ? 'Edit provider - ' + x.name : 'Add provider', `
    <table class="qa"><tr><td>Name *</td><td><input id="cp_name" value="${esc(x.name)}"></td></tr>
      <tr><td>Kind</td><td><select id="cp_kind"><option value="ai" ${x.kind !== 'click' ? 'selected' : ''}>AI calling (the bot calls the number)</option><option value="click" ${x.kind === 'click' ? 'selected' : ''}>Click to call (rings the user's mobile first)</option></select></td></tr>
      <tr><td>Status</td><td><select id="cp_active"><option value="1" ${x.active ? 'selected' : ''}>On</option><option value="0" ${x.active ? '' : 'selected'}>Off</option></select></td></tr>
      <tr><td>Sheets</td><td>${AI_SHEETS.map(sh => `<label class="chk" style="margin-right:12px"><input type="checkbox" class="cp_sh" value="${esc(sh)}" ${(x.sheets || []).includes(sh) ? 'checked' : ''}> ${esc(sh)}</label>`).join('')}</td></tr>
      <tr><td>Key / token</td><td><input id="cp_secret" type="password" autocomplete="new-password" placeholder="${x.id ? 'Leave empty to keep the saved key' : 'The provider\'s API key'}"><div class="muted" id="cp_hassec" style="font-size:12px"></div></td></tr></table>
    <h4 style="margin:10px 0 4px">1. Send a call</h4>
    <table class="qa"><tr><td>Address *</td><td><input id="cp_url" value="${esc(s.url || '')}" placeholder="https://api.provider.com/v1/calls"></td></tr>
      <tr><td>Method</td><td><select id="cp_method">${['POST', 'PUT', 'GET'].map(m => `<option ${m === (s.method || 'POST') ? 'selected' : ''}>${m}</option>`).join('')}</select></td></tr>
      <tr><td>Requests</td><td><select id="cp_mode"><option value="single" ${s.mode !== 'batch' ? 'selected' : ''}>One request per number</option><option value="batch" ${s.mode === 'batch' ? 'selected' : ''}>Many numbers per request (batch)</option></select> Batch size <input id="cp_bs" type="number" min="1" max="500" value="${esc(s.batch_size || 50)}" style="width:80px"></td></tr>
      <tr><td>Headers (JSON)</td><td>${ta('cp_headers', s.headers || { Authorization: 'Bearer {{secret}}' }, 3)}</td></tr>
      <tr><td>Body (JSON)</td><td>${ta('cp_body', s.body, 7, '{"phone": "{{number_e164}}", "name": "{{name}}", "metadata": {"call_ref": "{{call_ref}}"}, "webhook_url": "{{callback_url}}"}')}<div class="muted" style="font-size:12px">Batch: put "{{calls}}" where the list of calls goes, and fill one call below.</div></td></tr>
      <tr><td>One call in a batch (JSON)</td><td>${ta('cp_item', s.item, 4, '{"to": "{{number}}", "ref": "{{call_ref}}"}')}</td></tr>
      <tr><td>Call id in the reply</td><td><input id="cp_cid" value="${esc(s.call_id_path || '')}" placeholder="data.call_id   (batch: data.calls[].id)"></td></tr>
      <tr><td>Success in the reply</td><td><input id="cp_okp" value="${esc(s.ok_path || '')}" placeholder="optional, e.g. success"></td></tr></table>
    <div class="muted" style="font-size:12px;margin:4px 0 0">Values you can use: ${AI_VARS.map(v => '<code>{{' + v + '}}</code>').join(' ')}</div>
    <h4 style="margin:12px 0 4px">2. Format (what the provider needs)</h4>
    <table class="qa"><tr><td>Format address</td><td><input id="cp_furl" value="${esc(f.url || '')}" placeholder="optional: e.g. https://api.provider.com/v1/agents/123"></td></tr>
      <tr><td>Method / headers</td><td><select id="cp_fmethod">${['GET', 'POST'].map(m => `<option ${m === (f.method || 'GET') ? 'selected' : ''}>${m}</option>`).join('')}</select> ${ta('cp_fheaders', f.headers || { Authorization: 'Bearer {{secret}}' }, 2)}</td></tr>
      <tr><td></td><td><button class="btn ghost sm" type="button" onclick="cpFetchFormat()">Fetch format</button> <button class="btn ghost sm" type="button" onclick="cpBuildFromFormat()">Fill the body from the format</button><pre id="cp_fmt" style="display:none;max-height:200px;overflow:auto;background:var(--chip);padding:8px;border-radius:6px;font-size:12px"></pre></td></tr></table>
    <h4 style="margin:12px 0 4px">3. Results (webhook)</h4>
    <table class="qa"><tr><td>Webhook address</td><td><input id="cp_wh" readonly placeholder="Shown after saving"><div class="row" style="margin-top:4px"><button class="btn ghost sm" type="button" onclick="cpCopyWh()">Copy</button><button class="btn ghost sm" type="button" onclick="cpNewWh()" ${x.id ? '' : 'disabled'}>New address</button></div><div class="muted" style="font-size:12px">Give this address to the provider. Each call also sends it as {{callback_url}}.</div></td></tr>
      <tr><td>List of results at</td><td><input id="cp_wit" value="${esc(w.items_path || '')}" placeholder="optional, when one message carries several calls: results"></td></tr>
      <tr><td>Our call reference at</td><td><input id="cp_wref" value="${esc(w.ref_path || '')}" placeholder="metadata.call_ref"></td></tr>
      <tr><td>Provider call id at</td><td><input id="cp_wcid" value="${esc(w.call_id_path || '')}" placeholder="call_id"></td></tr>
      <tr><td>Status at</td><td><input id="cp_wst" value="${esc(w.status_path || '')}" placeholder="status  ->  AI Calling Status / AI ETA Status"></td></tr>
      <tr><td>Recording at</td><td><input id="cp_wrec" value="${esc(w.recording_path || '')}" placeholder="recording_url  ->  Recording URL / AI ETA URL"></td></tr>
      <tr><td>Answer at</td><td><input id="cp_wans" value="${esc(w.answer_path || '')}" placeholder="extracted_data.eta  ->  AI Calling / AI ETA (S1 or S2)"></td></tr>
      <tr><td>Confirmation at</td><td><input id="cp_wcf" value="${esc(w.confirmation_path || '')}" placeholder="extracted_data.principal_confirmed  ->  AI Principal Confirmation"></td></tr>
      <tr><td>Status words</td><td>${ta('cp_wmap', Object.entries(w.status_map || {}).map(([a, b]) => a + ' = ' + b).join('\n'), 3, 'completed = Connected\nno-answer = Not Connected\nbusy = Busy')}</td></tr>
      <tr><td>Call has ended when status is</td><td><input id="cp_wdone" value="${esc((w.done_statuses || []).join(', '))}" placeholder="completed, failed, no-answer   (empty: any result ends the call)"></td></tr></table>
    <h4 style="margin:12px 0 4px">4. Try it</h4>
    <div class="row"><input id="cp_tnum" placeholder="10 digit mobile" ${mobAttrs} style="width:170px"><button class="btn ghost sm" type="button" onclick="cpTest()">Send a test call</button><span class="muted" id="cp_tres"></span></div>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn or" onclick="cpSave()">Save</button>`, true);
  if (x.id) sb.rpc('call_provider_info', { pid: x.id }).then(({ data }) => { if (!data) return; $('#cp_wh').value = cpWhUrl(x.id, data.webhook_token); $('#cp_hassec').textContent = data.has_secret ? 'A key is saved.' : 'No key saved yet.'; });
}
const cpWhUrl = (id, t) => `${SB_URL}/functions/v1/ai-calling-webhook?p=${id}&t=${t}`;
function cpJson(id, label) { const t = val(id); if (!t) return undefined; try { return JSON.parse(t); } catch (e) { throw new Error(label + ' is not valid JSON: ' + e.message); } }
function cpRead() {
  const map = {}; val('cp_wmap').split('\n').forEach(l => { const m = l.split('='); if (m.length >= 2 && m[0].trim()) map[m[0].trim()] = m.slice(1).join('=').trim(); });
  /* settings the form has no box for (poll, recording, number_path, copy_to_calling_status ...) are kept from the saved provider */
  const old = ((CPV.list || []).find(x => x.id === CPV.edit) || {}).config || {};
  const keep = (o, n) => ({ ...(o || {}), ...n });
  const r = {
    name: val('cp_name'), kind: val('cp_kind'), active: val('cp_active') === '1', sheets: [...document.querySelectorAll('.cp_sh:checked')].map(x => x.value),
    config: {
      send: { url: val('cp_url'), method: val('cp_method'), mode: val('cp_mode'), batch_size: +val('cp_bs') || 50, headers: cpJson('cp_headers', 'Headers') || {}, body: cpJson('cp_body', 'Body'), item: cpJson('cp_item', 'One call in a batch'), call_id_path: val('cp_cid'), ok_path: val('cp_okp') },
      format: { url: val('cp_furl'), method: val('cp_fmethod'), headers: cpJson('cp_fheaders', 'Format headers') || {} },
      webhook: { items_path: val('cp_wit'), ref_path: val('cp_wref'), call_id_path: val('cp_wcid'), status_path: val('cp_wst'), recording_path: val('cp_wrec'), answer_path: val('cp_wans'), confirmation_path: val('cp_wcf'), status_map: map,
        done_statuses: val('cp_wdone').split(',').map(x => x.trim()).filter(Boolean) },
    },
  };
  r.config = { ...old, send: keep(old.send, r.config.send), format: keep(old.format, r.config.format), webhook: keep(old.webhook, r.config.webhook) };
  return r;
}
async function cpSave() {
  let rec; try { rec = cpRead(); } catch (e) { return toast(e.message, true); }
  if (!rec.name) return toast('Enter the provider name.', true);
  if (!/^https?:\/\//.test(rec.config.send.url)) return toast('Enter the address calls are sent to (https://...).', true);
  if (rec.config.send.mode === 'batch' && !JSON.stringify(rec.config.send.body || '').includes('{{calls}}')) return toast('Batch: the body must contain "{{calls}}" where the list of calls goes.', true);
  const q = CPV.edit ? sb.from('call_providers').update(rec).eq('id', CPV.edit).select('id').single() : sb.from('call_providers').insert(rec).select('id').single();
  const { data, error } = await q; if (error) return toast('Not saved: ' + error.message, true);
  const sec = val('cp_secret'); if (sec) { const r = await sb.rpc('set_call_provider_secret', { pid: data.id, new_secret: sec }); if (r.error) return toast('Saved, but the key was not: ' + r.error.message, true); }
  closeModal(); toast('Provider saved. Copy its webhook address (Edit) into the provider\'s settings.'); CPV.list = null; aiLoadProviders(); render();
}
/* [26.9] Demo provider: the demo-call-provider server function acts like an AI voice-bot provider without placing real calls.
   The result follows the last digit of the number: 0-4 Going, 5 Not Connected, 6 Switch off, 7 Denied to work, 8 Wrong Number, 9 random. */
async function cpDemo() {
  const url = SB_URL + '/functions/v1/demo-call-provider';
  const cfg = {
    send: { url, method: 'POST', mode: 'single', batch_size: 50, headers: {}, body: { to: '{{number_e164}}', name: '{{name}}', call_ref: '{{call_ref}}', callback_url: '{{callback_url}}', center_name: '{{center_name}}', exam_date: '{{exam_date}}', sheet: '{{sheet}}', agent: '{{agent_number}}' }, call_id_path: 'call_id', ok_path: 'success' },
    format: { url: url + '?format=1', method: 'GET', headers: {} },
    webhook: { items_path: '', ref_path: 'call_ref', call_id_path: 'call_id', status_path: 'status', recording_path: 'recording_url', answer_path: 'answer', confirmation_path: 'confirmation',
      status_map: { going: 'Going', no_answer: 'Not Connected', busy: 'Switch off', denied: 'Denied to work', wrong_number: 'Wrong Number' }, done_statuses: [] },
  };
  const have = (CPV.list || []).map(x => x.name), add = [];
  if (!have.includes('Demo AI caller (test)')) add.push({ name: 'Demo AI caller (test)', kind: 'ai', active: true, sheets: AI_SHEETS.slice(), config: cfg });
  if (!have.includes('Demo click to call (test)')) add.push({ name: 'Demo click to call (test)', kind: 'click', active: true, sheets: AI_SHEETS.slice(), config: cfg });
  if (!add.length) return toast('The demo providers are already there.');
  const { error } = await sb.from('call_providers').insert(add); if (error) return toast('Not added: ' + error.message, true);
  openModal('Demo providers added', `<p>Two test providers were added: <b>Demo AI caller</b> and <b>Demo click to call</b>. They place <b>no real phone calls</b> and cost nothing.</p>
    <p>Use the AI call / Click to call buttons next to any number (or AI calling on a sheet). About 5-15 seconds later the result appears in the sheet's AI Calling Status, with a short test recording.</p>
    <p>The result follows the <b>last digit</b> of the number, so you can test each case:</p>
    <ul><li>0-4: Going (with an answer such as "reaching in 35 minutes")</li><li>5: Not Connected</li><li>6: Switch off</li><li>7: Denied to work</li><li>8: Wrong Number</li><li>9: any of these at random</li></ul>
    <p class="muted">Needs the server function once: <code>supabase functions deploy demo-call-provider --no-verify-jwt</code>. Switch the demo providers off (Edit → Active) before going live.</p>`, `<button class="btn or" onclick="closeModal()">OK</button>`);
  CPV.list = null; aiLoadProviders(); render();
}
/* [26.10] Bolna (bolna.ai): an Indian AI voice-agent service. POST https://api.bolna.ai/call {agent_id, recipient_phone_number, user_data}
   -> {execution_id}; after the call Bolna posts the execution (id, status, telephony_data.recording_url, extracted_data, transcript)
   to the agent's webhook, which is this provider's webhook address. */
function cpBolnaForm() {
  if (!CPV.list) { CPV.list = []; sb.from('call_providers').select('*').then(({ data }) => { CPV.list = data || []; cpBolnaForm(); }); return; }
  openModal((CPV.list || []).some(x => x.name === 'Bolna AI calling') ? 'Update Bolna settings' : 'Add Bolna (real AI calls)', `<p class="lead">Calls go to real phones and use your Bolna credit. In Bolna: create an agent (prompt below), copy its <b>Agent ID</b>, and make an <b>API key</b> (Developers / API keys).</p>
    <table class="qa"><tr><td>Bolna API key</td><td><input id="bo_key" type="password" placeholder="${(CPV.list || []).some(x => x.name === 'Bolna AI calling') ? 'leave empty to keep the saved key' : 'bn-...'}" autocomplete="off"></td></tr>
    <tr><td>Agent ID</td><td><input id="bo_agent" placeholder="the agent's id (UUID)" value="${esc((((((CPV.list || []).find(x => x.name === 'Bolna AI calling') || {}).config || {}).send || {}).body || {}).agent_id || '')}"></td></tr>
    <tr><td>Calls from</td><td><input id="bo_from" placeholder="optional: one of your Bolna numbers, +91..."></td></tr></table>
    <details><summary>Suggested agent prompt (paste in Bolna)</summary><pre style="white-space:pre-wrap;font-size:12px">You are calling {{name}} ({{designation}}) on behalf of Innovatiview for the {{exam_name}} exam on {{exam_date}}, shift {{shift}} ({{exam_time}}),
at {{center_name}}, {{center_address}}, {{city}}. The reporting time at the center is {{reporting_time}}.
Ask politely, in Hindi or English as the person prefers:
1. Will you come to the center for duty on {{exam_date}}? (yes / no)
2. Tell them the reporting time {{reporting_time}} and ask at what time they will reach the center.
Keep it short, thank them and end the call.</pre>
    <p class="muted">Bolna "Extractions": <b>call_outcome</b> = one of Going, Not Going, Wrong Number, Family Member, Going to Different Center, Not Contactable; <b>reason_for_not_going</b>; <b>reporting_time_awareness</b> = Yes / No.
    The outcome fills AI Calling Status and Biometric Calling Status (Going, Denied to work, Wrong Number ...); all extracted answers go to the AI Calling column.</p></details>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn or" onclick="cpBolnaSave()">Add</button>`);
}
const BOLNA_CALLS = ['Going', 'Going to Different Center', "Doesn't Know Where to Go", 'Wrong Number', 'Not Connected', 'No. Not available but confirmed', 'Denied to work', 'Language Barrier', 'Switch off'];   // Biometric Calling Status choices
async function cpBolnaSave() {
  const key = val('bo_key'), agent = val('bo_agent'), from = val('bo_from'), old = (CPV.list || []).find(x => x.name === 'Bolna AI calling');
  if ((!key && !old) || !agent) return toast('Enter the Bolna API key and the Agent ID.', true);
  const body = { agent_id: agent, recipient_phone_number: '{{number_e164}}',
    /* the names used in the duty confirmation script (Operator_Name, service_name, exam_date, exam_name, center_name, Reporting_Time), and more */
    user_data: { Operator_Name: '{{name}}', service_name: '{{service_name}}', exam_date: '{{exam_date_dmy}}', exam_name: '{{exam}}', center_name: '{{center_name}}', Reporting_Time: '{{reporting_time}}',
      operator_name: '{{name}}', name: '{{name}}', designation: '{{designation}}', project: '{{project_name}}', exam_date_text: '{{exam_date_text}}', shift: '{{shift}}', exam_time: '{{exam_time}}', reporting_time: '{{reporting_time}}',
      center_code: '{{center_code}}', center_address: '{{center_address}}', city: '{{city}}', state: '{{state}}', call_ref: '{{call_ref}}' } };
  if (from) body.from_phone_number = from;
  const rec = { name: 'Bolna AI calling', kind: 'ai', active: true, sheets: AI_SHEETS.slice(), config: {
    send: { url: 'https://api.bolna.ai/call', method: 'POST', mode: 'single', batch_size: 50, headers: { Authorization: 'Bearer {{secret}}' }, body, call_id_path: 'execution_id', ok_path: 'execution_id' },
    format: { url: 'https://api.bolna.ai/v2/agent/' + agent, method: 'GET', headers: { Authorization: 'Bearer {{secret}}' } },
    /* the result: the call outcome the agent extracted (Going, Not Going ...) in the words of Biometric Calling Status; when the call was not
       answered, the call's own state. A final result also fills Biometric Calling Status. */
    webhook: { items_path: '', ref_path: 'context_details.recipient_data.call_ref', call_id_path: 'id', status_path: 'extracted_data.**.call_outcome || status', state_path: 'status',   /* Bolna Extractions: the field call_outcome, in any category */
      recording_path: 'telephony_data.recording_url', answer_path: 'extracted_data', confirmation_path: '', copy_to_calling_status: true, calling_choices: BOLNA_CALLS,
      status_map: { going: 'Going', 'going to different center': 'Going to Different Center', 'not going': 'Denied to work', 'wrong number': 'Wrong Number',
        'family member': 'Not Connected', 'not contactable': "Doesn't Know Where to Go", 'call back': 'Not Connected', 'not sure': "Doesn't Know Where to Go",
        completed: 'Call completed', 'no-answer': 'Not Connected', busy: 'Not Connected', failed: 'Switch off', canceled: 'Not Connected', error: 'Not Connected', 'balance-low': 'Bolna balance low', stopped: 'Not Connected',
        queued: 'Queued', initiated: 'Calling...', ringing: 'Ringing...', 'in-progress': 'On call...', 'call-disconnected': 'Call ended' },
      done_statuses: ['completed', 'no-answer', 'busy', 'failed', 'canceled', 'error', 'balance-low', 'stopped'] } } };
  /* already there: its settings are updated and its webhook address stays the same (nothing to change in Bolna) */
  const q = old ? sb.from('call_providers').update(rec).eq('id', old.id).select('id').single() : sb.from('call_providers').insert(rec).select('id').single();
  const { data, error } = await q; if (error) return toast('Not saved: ' + error.message, true);
  if (key) { const r = await sb.rpc('set_call_provider_secret', { pid: data.id, new_secret: key }); if (r.error) return toast('Saved, but the key was not: ' + r.error.message, true); }
  const info = await sb.rpc('call_provider_info', { pid: data.id }), wh = info.data ? cpWhUrl(data.id, info.data.webhook_token) : '';
  if (old) { closeModal(); toast('Bolna settings updated. The webhook address in Bolna stays the same.'); CPV.list = null; aiLoadProviders(); render(); return; }
  openModal('Bolna added - one step left', `<p>Paste this address in Bolna as the agent's <b>webhook URL</b> (agent → Analytics / Extractions → "Push all execution data to webhook"), so results come back into the sheets:</p>
    <p><input id="bo_wh" readonly value="${esc(wh)}" style="width:100%"></p><button class="btn ghost sm" onclick="navigator.clipboard.writeText($('#bo_wh').value).then(()=>toast('Copied'))">Copy</button>
    <p style="margin-top:12px">Then test: Calling providers → Bolna AI calling → Edit → <b>Send a test call</b> to your own mobile, or press <b>AI call</b> next to any number.</p>
    <p class="muted">The key is kept on the server only. Calls use your Bolna wallet; Indian rules (TRAI, DND) apply, so call only people who expect it.</p>`, `<button class="btn or" onclick="closeModal()">Done</button>`);
  CPV.list = null; aiLoadProviders(); render();
}
/* [26.11] Exotel (exotel.com) click to call: POST /v1/Accounts/<sid>/Calls/connect.json (form fields From, To, CallerId, StatusCallback),
   basic auth with the API key and token. Exotel rings From (the user's own mobile) first, then connects To. The status comes back as JSON. */
function cpExotelForm() {
  openModal('Add Exotel (real click to call)', `<p class="lead">With click to call, <b>your own phone rings first</b>; when you pick up, Exotel connects you to the number. Your mobile must be in the PM / RM / AM DB.</p>
    <table class="qa"><tr><td>Account SID</td><td><input id="ex_sid" placeholder="Exotel account SID"></td></tr>
    <tr><td>API key</td><td><input id="ex_key" autocomplete="off"></td></tr>
    <tr><td>API token</td><td><input id="ex_tok" type="password" autocomplete="off"></td></tr>
    <tr><td>ExoPhone (caller ID)</td><td><input id="ex_cid" placeholder="your Exotel virtual number, e.g. 080XXXXXXXX"></td></tr>
    <tr><td>Region</td><td><select id="ex_host"><option value="api.exotel.com">Singapore (api.exotel.com)</option><option value="api.in.exotel.com">Mumbai (api.in.exotel.com)</option></select></td></tr>
    <tr><td>Record the call</td><td><select id="ex_rec"><option value="true">Yes</option><option value="false">No</option></select></td></tr></table>
    <p class="muted">All of these are in the Exotel dashboard under API settings. The key and token stay on the server.</p>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn or" onclick="cpExotelSave()">Add</button>`);
}
async function cpExotelSave() {
  const sid = val('ex_sid'), key = val('ex_key'), tok = val('ex_tok'), cid = val('ex_cid'), host = val('ex_host'), rec = val('ex_rec');
  if (!sid || !key || !tok || !cid) return toast('Fill the account SID, API key, API token and ExoPhone.', true);
  const prov = { name: 'Exotel click to call', kind: 'click', active: true, sheets: AI_SHEETS.slice(), config: {
    send: { url: `https://${host}/v1/Accounts/${encodeURIComponent(sid)}/Calls/connect.json`, method: 'POST', mode: 'single', batch_size: 50,
      headers: { Authorization: 'Basic {{secret}}', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `From={{agent_number|url}}&To={{number_e164|url}}&CallerId=${encodeURIComponent(cid)}&Record=${rec}&StatusCallback={{callback_url|url}}&StatusCallbackContentType=application%2Fjson&StatusCallbackEvents[0]=terminal`,
      call_id_path: 'Call.Sid', ok_path: 'Call.Sid' },
    format: { url: `https://${host}/v1/Accounts/${encodeURIComponent(sid)}.json`, method: 'GET', headers: { Authorization: 'Basic {{secret}}' } },
    webhook: { items_path: '', ref_path: '', call_id_path: 'CallSid', status_path: 'Status', recording_path: 'RecordingUrl', answer_path: '', confirmation_path: '',
      status_map: { completed: 'Connected (click to call)', failed: 'Failed', busy: 'Busy', 'no-answer': 'Not Connected', 'in-progress': 'On call...', queued: 'Calling...' },
      done_statuses: ['completed', 'failed', 'busy', 'no-answer'] } } };
  const { data, error } = await sb.from('call_providers').insert(prov).select('id').single(); if (error) return toast('Not added: ' + error.message, true);
  const r = await sb.rpc('set_call_provider_secret', { pid: data.id, new_secret: btoa(key + ':' + tok) }); if (r.error) return toast('Added, but the key was not saved: ' + r.error.message, true);
  openModal('Exotel added', `<p>Click to call is ready: press <b>Click to call</b> next to any number. Your phone rings first, then the person is connected. After the talk, set Biometric Calling Status yourself. Click to call writes nothing into the sheet (AI Calling Status and Recording URL are for Bolna only); the call and its recording, if on, are kept in the database and listed in Latest calls.</p>
    <p>Test: Calling providers → Exotel click to call → Edit → <b>Send a test call</b> to a colleague's mobile.</p>
    <p class="muted">Calls use your Exotel balance. On an Exotel trial, calls may only be allowed to the numbers verified in the Exotel account.</p>`, `<button class="btn or" onclick="closeModal()">Done</button>`);
  CPV.list = null; aiLoadProviders(); render();
}
/* ---- Servetel (Acefone) click to call: POST api.servetel.in/v1/click_to_call {agent_number, destination_number, caller_id, custom_identifier}.
   Servetel's reply has no call id and its webhook is one address for the whole account (set in the Servetel portal), so the result is
   matched by our reference (custom_identifier) or else by the number called (latest open call to it, last 3 hours). ---- */
const SERVETEL_STATUS = { NORMAL_CLEARING: 'Connected (click to call)', '1': 'Connected (click to call)', '0': 'Not Connected', NO_ANSWER: 'Not Connected', NO_USER_RESPONSE: 'Not Connected',
  USER_BUSY: 'Not Connected', CALL_REJECTED: 'Not Connected', ORIGINATOR_CANCEL: 'Not Connected', RECOVERY_ON_TIMER_EXPIRE: 'Not Connected', ALLOTTED_TIMEOUT: 'Not Connected',
  SUBSCRIBER_ABSENT: 'Switch off', UNALLOCATED_NUMBER: 'Wrong Number', INVALID_NUMBER_FORMAT: 'Wrong Number', NORMAL_TEMPORARY_FAILURE: 'Failed', NETWORK_OUT_OF_ORDER: 'Failed' };
const SERVETEL_HOOK = '{"uuid":"$uuid","call_to_number":"$call_to_number","caller_id_number":"$caller_id_number","hangup_cause":"$hangup_cause","call_connected":"$call_connected","duration":"$duration","bridged_duration":"$bridged_duration","recording_url":"$recording_url","custom_identifier":"$custom_identifier","start_stamp":"$start_stamp","end_stamp":"$end_stamp"}';
function cpServetelForm() {
  openModal('Add Servetel (real click to call)', `<p class="lead">With click to call, <b>your own phone rings first</b>; when you pick up, Servetel connects you to the number. Each caller's mobile must be in the PM / RM / AM DB <b>and</b> added as an agent in Servetel.</p>
    <table class="qa"><tr><td>API token</td><td><input id="sv_tok" type="password" autocomplete="off" placeholder="Servetel portal → Services → Account API → Generate Token"></td></tr>
    <tr><td>Send the token as</td><td><select id="sv_auth"><option value="bearer">Bearer &lt;token&gt; (usual)</option><option value="raw">&lt;token&gt; only</option></select></td></tr>
    <tr><td>Caller ID (DID)</td><td><input id="sv_cid" placeholder="your Servetel number shown to the operator, e.g. 080XXXXXXXX (optional)"></td></tr>
    <tr><td>Hang up after (seconds)</td><td><input id="sv_to" type="number" value="600"></td></tr></table>
    <p class="muted">The token stays on the server. After adding, the portal shows the webhook address to paste in Servetel.</p>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn or" onclick="cpServetelSave()">Add</button>`);
}
async function cpServetelSave() {
  const tok = val('sv_tok').replace(/^bearer\s+/i, ''), auth = val('sv_auth'), cid = val('sv_cid').replace(/\D/g, ''), to = Math.max(60, +val('sv_to') || 600);
  if (!tok) return toast('Paste the Servetel API token.', true);
  const body = { agent_number: '{{agent_number}}', destination_number: '{{number}}', custom_identifier: '{{call_ref}}', async: 1, call_timeout: to };
  if (cid) body.caller_id = cid;
  const prov = { name: 'Servetel click to call', kind: 'click', active: true, sheets: AI_SHEETS.slice(), config: {
    send: { url: 'https://api.servetel.in/v1/click_to_call', method: 'POST', mode: 'single', batch_size: 50,
      headers: { Authorization: '{{secret}}', 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body), call_id_path: '', ok_path: 'success' },
    format: { url: '', method: 'GET', headers: {} },
    webhook: { items_path: '', ref_path: 'custom_identifier', call_id_path: 'uuid', number_path: 'call_to_number || $call_to_number || destination_number || customer_number',
      status_path: 'hangup_cause || $hangup_cause || call_connected || $call_connected', recording_path: 'recording_url', answer_path: '', confirmation_path: '',
      status_map: SERVETEL_STATUS, done_statuses: [] } } };
  const { data, error } = await sb.from('call_providers').insert(prov).select('id').single(); if (error) return toast('Not added: ' + error.message, true);
  const r = await sb.rpc('set_call_provider_secret', { pid: data.id, new_secret: auth === 'raw' ? tok : 'Bearer ' + tok }); if (r.error) return toast('Added, but the token was not saved: ' + r.error.message, true);
  CPV.list = null; aiLoadProviders();
  const info = await sb.rpc('call_provider_info', { pid: data.id }), hook = info.data ? cpWhUrl(data.id, info.data.webhook_token) : '(open Calling providers → Servetel click to call → Edit to see the webhook address)';
  openModal('Servetel added', `<p>Last step, in the <b>Servetel portal</b>: create a WebHook (ask Servetel support to switch WebHooks on if you don't see it).</p>
    <table class="qa"><tr><td>Trigger</td><td><b>Call Missed or Answered</b> (call hangup)</td></tr><tr><td>Method</td><td><b>POST</b>, content type JSON</td></tr>
    <tr><td>URL</td><td><textarea readonly rows="3" style="width:100%" onclick="this.select()">${esc(hook)}</textarea></td></tr>
    <tr><td>Body (if asked)</td><td><textarea readonly rows="4" style="width:100%" onclick="this.select()">${esc(SERVETEL_HOOK)}</textarea></td></tr></table>
    <p>Then press <b>Click to call</b> next to any number: your phone rings first, then the operator is connected. After the talk, set <b>Biometric Calling Status</b> yourself (Going, Denied to work ...). Click to call writes nothing into the sheet: AI Calling Status and Recording URL are only for the AI calls (Bolna). Each call, with its result and recording, is kept in the database and listed in Latest calls.</p>`, `<button class="btn or" onclick="closeModal();render()">Done</button>`);
}
/* ---- Vocalis (Avyxon) click to call: POST {base}/calling/calls. Vocalis sends no webhook, so the portal asks it about unfinished calls
   (action "poll", from Latest calls); its recordings need the key, so they are played through the server (action "recording"). ---- */
const VOCALIS_STATUS = { queued: 'Calling...', dialing: 'Calling...', connected: 'On call...', in_progress: 'On call...', completed: 'Completed', no_answer: 'Not answered',
  failed: 'Failed', not_started: 'Refused / not started', canceled: 'Canceled', unknown: 'Unknown' };
function cpVocalisForm() {
  openModal('Add Vocalis (real click to call)', `<p class="lead">With click to call, <b>your own phone rings first</b>; when you pick up, Vocalis connects you to the number. Your mobile must be in the PM / RM / AM DB.</p>
    <table class="qa"><tr><td>API key</td><td><input id="vo_key" type="password" autocomplete="off" placeholder="vk_live_... (Calling → API Keys)"></td></tr>
    <tr><td>Server</td><td><select id="vo_base"><option value="https://vocalis-api-staging.avyxon.ai/v1">Staging (vocalis-api-staging.avyxon.ai)</option><option value="https://vocalis-api.avyxon.ai/v1">Live (vocalis-api.avyxon.ai)</option></select></td></tr>
    <tr><td>Record the call</td><td><select id="vo_rec"><option value="true">Yes</option><option value="false">No</option></select></td></tr>
    <tr><td>Caller ID number ID</td><td><input id="vo_from" placeholder="optional: from_number_id (leave empty for the default virtual number)"></td></tr></table>
    <p class="muted">The key stays on the server. Nothing is written into the sheet: the call, its result and recording are listed in Latest calls; set Biometric Calling Status yourself.</p>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn or" onclick="cpVocalisSave()">Add</button>`);
}
async function cpVocalisSave() {
  const key = val('vo_key').replace(/^bearer\s+/i, ''), base = val('vo_base'), rec = val('vo_rec') === 'true', from = val('vo_from');
  if (!key) return toast('Paste the Vocalis API key.', true);
  const auth = { Authorization: 'Bearer {{secret}}' };
  const body = { caller_phone: '+91{{agent_number}}', customer_phone: '{{number_e164}}', purpose: 'service', record: rec, reference: '{{call_ref}}', dial_order: 'agent_first' };
  if (from) body.from_number_id = from;
  const prov = { name: 'Vocalis click to call', kind: 'click', active: true, sheets: AI_SHEETS.slice(), config: {
    send: { url: base + '/calling/calls', method: 'POST', mode: 'single', batch_size: 50, headers: { ...auth, 'Content-Type': 'application/json', 'Idempotency-Key': '{{call_ref}}' },
      body: JSON.stringify(body), call_id_path: 'id', ok_path: 'id' },
    format: { url: base + '/calling/status', method: 'GET', headers: auth },
    poll: { url: base + '/calling/calls/{{call_id}}', method: 'GET', headers: auth },
    recording: { url: base + '/calling/calls/{{call_id}}/recording?recording_id={{recording_id}}', headers: auth },
    webhook: { items_path: '', ref_path: 'reference', call_id_path: 'id', status_path: 'status', recording_path: 'recording_ids[0]', answer_path: 'outcome', confirmation_path: '',
      status_map: VOCALIS_STATUS, done_statuses: ['completed', 'no_answer', 'failed', 'not_started', 'canceled'] } } };
  const { data, error } = await sb.from('call_providers').insert(prov).select('id').single(); if (error) return toast('Not added: ' + error.message, true);
  const r = await sb.rpc('set_call_provider_secret', { pid: data.id, new_secret: key }); if (r.error) return toast('Added, but the key was not saved: ' + r.error.message, true);
  openModal('Vocalis added', `<p>Click to call is ready: press <b>Click to call</b> next to any number. Your phone rings first, then the operator is connected.</p>
    <p>Check it first: Calling providers → Vocalis click to call → Edit → <b>Fetch format</b> shows whether the account can place calls (<i>can_place_calls</i>, and any blockers). Then <b>Send a test call</b>.</p>
    <p>The result (Completed / Not answered / Refused ...) and the recording appear in <b>Latest calls</b>, which asks Vocalis every 15 seconds while a call is running. Nothing is written into the sheet.</p>`, `<button class="btn or" onclick="closeModal()">Done</button>`);
  CPV.list = null; aiLoadProviders(); render();
}
/* [26.11] Vocalis AI (vocalis.avyxon.ai/docs/agentic): POST {base}/calls {agent_id, to, variables, reference, metadata} -> {id, status};
   GET {base}/calls/{id} -> status, outcome, disposition, summary, transcript, extracted_data, recording_available; 30 new calls a minute.
   Results: Vocalis webhook (call.completed, data.extracted) -> ExcellCore reads the call from Vocalis with the key (refetch), and asks
   every minute for calls whose message was missed. Calls over 30 a minute wait their turn in call_jobs (sent by the 'drain' action). */
const VOCALIS_AI = 'Vocalis AI calling';
function cpVocalisAIForm() {
  if (!CPV.list) { CPV.list = []; sb.from('call_providers').select('*').then(({ data }) => { CPV.list = data || []; cpVocalisAIForm(); }); return; }
  const old = (CPV.list || []).find(x => x.name === VOCALIS_AI), oc = (old && old.config) || {}, ob = ((oc.send || {}).body) || {};
  const live = !(oc.send && /staging/.test(oc.send.url || ''));
  openModal(old ? 'Update Vocalis AI settings' : 'Add Vocalis AI (real AI calls)', `<p class="lead">Calls go to real phones and use your Vocalis balance. In Vocalis: publish an agent, copy its <b>Agent ID</b>, and make an <b>API key</b> (Settings → API Keys, scopes calls:read and calls:write).</p>
    <table class="qa"><tr><td>API key</td><td><input id="va_key" type="password" autocomplete="off" placeholder="${old ? 'leave empty to keep the saved key' : 'vk_live_...'}"></td></tr>
    <tr><td>Server</td><td><select id="va_base"><option value="https://vocalis-api.avyxon.ai/v1" ${live ? 'selected' : ''}>Live (vocalis-api.avyxon.ai)</option><option value="https://vocalis-api-staging.avyxon.ai/v1" ${live ? '' : 'selected'}>Staging (vocalis-api-staging.avyxon.ai)</option></select></td></tr>
    <tr><td>Agent ID</td><td><input id="va_agent" placeholder="the published agent's id (UUID)" value="${esc(ob.agent_id || '')}"></td></tr>
    <tr><td>Caller number ID</td><td><input id="va_from" placeholder="optional: from_number_id (empty = your default number)" value="${esc(ob.from_number_id || '')}"></td></tr>
    <tr><td>Calls per minute</td><td><input id="va_rate" type="number" min="1" max="30" value="${esc(String(((oc.send || {}).rate_per_min) || 28))}" style="width:80px"> <small class="muted">Vocalis takes 30 new calls a minute; more wait their turn</small></td></tr></table>
    <p class="muted">The agent gets these variables (only the ones it defines are sent): <code>Operator_Name, name, service_name, exam_date, exam_name, center_name, center_code, center_address, city, state, shift, exam_time, Reporting_Time, designation, project</code>.
    For results in the sheet, give the agent a data field <b>call_outcome</b> = Going / Not Going / Wrong Number / Going to Different Center / Not Contactable / Call Back (as for Bolna).</p>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn or" onclick="cpVocalisAISave()">${old ? 'Save' : 'Add'}</button>`);
}
async function cpVocalisAISave() {
  const key = val('va_key').replace(/^bearer\s+/i, ''), base = val('va_base'), agent = val('va_agent'), from = val('va_from'), rate = Math.max(1, Math.min(30, +val('va_rate') || 28));
  const old = (CPV.list || []).find(x => x.name === VOCALIS_AI);
  if ((!key && !old) || !agent) return toast('Enter the Vocalis API key and the Agent ID.', true);
  if (!/^[0-9a-f-]{36}$/i.test(agent)) return toast('The Agent ID is a UUID like 2c9e1f0a-2222-4d33-9444-555566667777.', true);
  const auth = { Authorization: 'Bearer {{secret}}' };
  const vars = { Operator_Name: '{{name}}', name: '{{name}}', service_name: '{{service_name}}', exam_date: '{{exam_date_dmy}}', exam_name: '{{exam}}', center_name: '{{center_name}}',
    center_code: '{{center_code}}', center_address: '{{center_address}}', city: '{{city}}', state: '{{state}}', shift: '{{shift}}', exam_time: '{{exam_time}}', Reporting_Time: '{{reporting_time}}',
    reporting_time: '{{reporting_time}}', designation: '{{designation}}', project: '{{project_name}}', exam_date_text: '{{exam_date_text}}' };
  const body = { agent_id: agent, to: '{{number_e164}}', variables: vars, reference: '{{call_ref}}', metadata: { call_ref: '{{call_ref}}', project_id: '{{project_id}}', center_code: '{{center_code}}', sheet: '{{sheet}}' } };
  if (from) body.from_number_id = from;
  const rec = { name: VOCALIS_AI, kind: 'ai', active: true, sheets: old ? old.sheets : AI_SHEETS.slice(), config: {
    send: { url: base + '/calls', method: 'POST', mode: 'single', batch_size: 50, rate_per_min: rate,
      headers: { ...auth, 'Content-Type': 'application/json; charset=utf-8', 'Idempotency-Key': '{{call_ref}}' }, body, call_id_path: 'id', ok_path: 'id' },
    format: { url: base + '/agents/' + agent, method: 'GET', headers: auth },
    poll: { url: base + '/calls/{{call_id}}', method: 'GET', headers: auth, min_age_sec: 30, max_per_run: 20 },
    recording: { url: base + '/calls/{{call_id}}/recording?track=mixed', headers: auth },
    webhook: { items_path: '', refetch: true, ref_path: 'reference || data.reference || call.reference || data.call.reference || metadata.call_ref || data.metadata.call_ref',
      call_id_path: 'call_id || data.call_id || call.id || data.call.id || data.id', status_path: 'extracted_data.**.call_outcome || disposition || status', state_path: 'status',
      recording_path: 'recording_available', recording_to_sheet: false, answer_path: 'extracted_data', confirmation_path: '', copy_to_calling_status: true, calling_choices: BOLNA_CALLS,
      status_map: { going: 'Going', 'going to different center': 'Going to Different Center', 'not going': 'Denied to work', 'wrong number': 'Wrong Number',
        'family member': 'Not Connected', 'not contactable': "Doesn't Know Where to Go", 'call back': 'Not Connected', 'not sure': "Doesn't Know Where to Go",
        completed: 'Call completed', answered: 'Call completed', no_answer: 'Not Connected', voicemail: 'Not Connected', failed: 'Switch off', queued: 'Queued' },
      done_statuses: ['completed', 'no_answer', 'voicemail', 'failed'] } } };
  const q = old ? sb.from('call_providers').update(rec).eq('id', old.id).select('id').single() : sb.from('call_providers').insert(rec).select('id').single();
  const { data, error } = await q; if (error) return toast('Not saved: ' + error.message, true);
  if (key) { const r = await sb.rpc('set_call_provider_secret', { pid: data.id, new_secret: key }); if (r.error) return toast('Saved, but the key was not: ' + r.error.message, true); }
  /* the agent's own variables (GET /agents/{id}): only those are sent, so Vocalis does not refuse the call for an unknown name */
  let note = '';
  try {
    const f = await aiInvoke({ action: 'format', provider_id: data.id }), a = (f && f.format) || {};
    if (f.status >= 400) note = `<p style="color:var(--err)">Vocalis answered HTTP ${f.status} for the agent: check the key, the server (live / staging) and the Agent ID.</p>`;
    else if (Array.isArray(a.variables)) {
      const names = a.variables.map(v => v.name).filter(Boolean), lc = n => String(n).toLowerCase();
      const keep = {}; names.forEach(n => { const k = Object.keys(vars).find(x => lc(x) === lc(n)); keep[n] = k ? vars[k] : ''; });
      const missing = a.variables.filter(v => v.required && !Object.keys(vars).some(x => lc(x) === lc(v.name))).map(v => v.name);
      rec.config.send.body = { ...body, variables: keep };
      await sb.from('call_providers').update({ config: rec.config }).eq('id', data.id);
      note = `<p>Agent <b>${esc(a.name || agent)}</b>${a.status ? ' (' + esc(a.status) + ')' : ''}: ${names.length ? 'variables sent: ' + names.map(esc).join(', ') : 'it uses no variables'}.</p>`
        + (missing.length ? `<p style="color:var(--err)">Required by the agent but not known to ExcellCore (sent empty): ${missing.map(esc).join(', ')}. Rename them in the agent to one of the names above.</p>` : '');
    }
  } catch (e) { note = `<p class="muted">The agent could not be checked now (${esc(e.message)}); all variables are sent.</p>`; }
  const info = await sb.rpc('call_provider_info', { pid: data.id });
  const wh = info.data && info.data.webhook_token ? cpWhUrl(data.id, info.data.webhook_token) : '(open Calling providers → Vocalis AI calling → Edit to see the address)';
  openModal(old ? 'Vocalis AI updated' : 'Vocalis AI added - one step left', `${note}
    <p>In Vocalis → <b>Settings → Webhooks</b>, add this address for the events <b>call.completed</b> and <b>data.extracted</b>, so results come back into the sheets at once:</p>
    <input readonly value="${esc(wh)}" style="width:100%" onclick="this.select()">
    <p class="muted" style="margin-top:8px">ExcellCore only uses the message to know which call changed and then reads that call from Vocalis with your key. Without the webhook, results still arrive: ExcellCore asks Vocalis every minute while calls are running.
    Up to ${rate} calls a minute are placed; the rest wait their turn while ExcellCore is open (or with the schedule in sql_036). The recording plays from Latest calls and the Call log (it needs the key, so it is not linked in the sheet).</p>
    <p>Then test: Calling providers → ${VOCALIS_AI} → Edit → <b>Send a test call</b> to your own mobile.</p>`, `<button class="btn or" onclick="closeModal()">Done</button>`);
  CPV.list = null; aiLoadProviders(); render();
}
/* plays a recording that the provider only gives with its key: fetched through the ai-calling function */
async function aiPlayRec(jobId) {
  try {
    const { data: { session } } = await sb.auth.getSession(); if (!session) return toast('Sign in again.', true);
    const r = await fetch(SB_URL + '/functions/v1/ai-calling', { method: 'POST', headers: { Authorization: 'Bearer ' + session.access_token, apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'recording', job_id: jobId }) });
    const ct = r.headers.get('content-type') || '';
    if (/json/.test(ct)) { const j = await r.json(); if (j.url) return window.open(j.url, '_blank', 'noopener'); throw new Error(j.error || ('HTTP ' + r.status)); }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const url = URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'audio/mpeg' }));
    openModal('Call recording', `<audio controls autoplay src="${url}" style="width:100%"></audio><p><a href="${url}" download="recording-${esc(jobId)}.mp3">Download</a></p>`, `<button class="btn" onclick="closeModal()">Close</button>`);
  } catch (e) { toast('Recording not available: ' + e.message, true); }
}
async function cpFetchFormat() {
  let cfg; try { cfg = cpRead().config; } catch (e) { return toast(e.message, true); }
  if (!cfg.format.url) return toast('Enter the format address first.', true);
  const box = $('#cp_fmt'); box.style.display = 'block'; box.textContent = 'Fetching...';
  try { const r = await aiInvoke({ action: 'format', provider_id: CPV.edit, config: cfg }); CPV.fmt = r.format; box.textContent = `HTTP ${r.status}\n` + J(r.format); }
  catch (e) { box.textContent = 'Not fetched: ' + e.message; }
}
/* Builds a body from the field names the format lists, guessing the value for each (the Super Admin checks it) */
function cpBuildFromFormat() {
  const f = CPV.fmt; if (!f) return toast('Fetch the format first.', true);
  const names = new Set(); const walk = (o, d) => { if (d > 4 || !o) return; if (Array.isArray(o)) o.forEach(x => typeof x === 'string' ? names.add(x) : (x && (x.name || x.key || x.field || x.variable)) ? names.add(x.name || x.key || x.field || x.variable) : walk(x, d + 1)); else if (typeof o === 'object') Object.entries(o).forEach(([k, v]) => { if (/var|field|param|input|placeholder|dynamic/i.test(k)) walk(v, d + 1); else if (typeof v === 'object') walk(v, d + 1); }); };
  walk(f, 0); if (!names.size) return toast('No field names found in the format; fill the body by hand.', true);
  const guess = n => { const s = n.toLowerCase(); return /phone|mobile|number|to$|^to_|msisdn/.test(s) ? '{{number_e164}}' : /center.*name|school/.test(s) ? '{{center_name}}' : /center|centre/.test(s) ? '{{center_code}}' : /city/.test(s) ? '{{city}}' : /state/.test(s) ? '{{state}}'
    : /(^|[_\s-])date([_\s-]|$)|date$/.test(s) && !/candidate/.test(s) ? '{{exam_date}}' : /shift/.test(s) ? '{{shift}}' : /exam|project/.test(s) ? '{{project_name}}' : /name/.test(s) ? '{{name}}' : /ref|external|id$/.test(s) ? '{{call_ref}}' : /callback|webhook/.test(s) ? '{{callback_url}}' : ''; };
  let body; try { body = cpJson('cp_body', 'Body') || {}; } catch (e) { body = {}; }
  names.forEach(n => { if (!(n in body)) body[n] = guess(n); });
  $('#cp_body').value = JSON.stringify(body, null, 2); toast(names.size + ' field(s) added to the body. Check each value, then save.');
}
function cpCopyWh() { const v = val('cp_wh'); if (!v) return toast('Save the provider first.', true); navigator.clipboard.writeText(v).then(() => toast('Webhook address copied'), () => toast('Copy it from the box', true)); }
async function cpNewWh() {
  if (!CPV.edit || !confirm('Make a new webhook address? The old one stops working, so update it at the provider.')) return;
  const { data, error } = await sb.rpc('new_call_webhook_token', { pid: CPV.edit }); if (error) return toast(error.message, true);
  $('#cp_wh').value = cpWhUrl(CPV.edit, data); toast('New webhook address made. Give it to the provider.');
}
async function cpTest() {
  let cfg; try { cfg = cpRead(); } catch (e) { return toast(e.message, true); }
  const n = val('cp_tnum'); if (!mobileOk(n)) return toast(MOBILE_RULE, true);
  const out = $('#cp_tres'); out.textContent = 'Sending...';
  try { const r = await aiInvoke({ action: 'test', provider_id: CPV.edit, config: cfg.config, kind: cfg.kind, number: normMobile(n) }); out.textContent = r.sent ? 'Sent. See Latest calls for the result.' : 'Not sent: ' + ((r.errors || [])[0] || (r.skipped || []).map(x => x.reason).join(', ')); }
  catch (e) { out.textContent = 'Not sent: ' + e.message; }
}
