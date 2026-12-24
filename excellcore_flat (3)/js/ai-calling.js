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
/* [41] every sheet of the portal: the calling sheets, Device master, the lists, the center list, the masters and the Process Excellence sheets */
const AI_PE = ['ACH Audit', 'RM & AM Audit', 'Selfie Audit', 'Reporting Time', 'Project Stats', 'Project Stats (VM)', 'Project Stats (AM)', 'Rating by PM', 'Final Dashboard', 'Vendor Score', 'VM Score', 'AM Score', 'PM Score', 'Escalations'];
const AI_SHEETS = ['Operator Calling', 'Exam day Calling', 'Mock Calling', 'TV Data Download Calling', 'Device master', 'OP List', 'Guard List', 'CSO List', 'Center List', 'Vendor DB', 'Vendors', 'PM / RM / AM DB', ...AI_PE.map(n => 'PE: ' + n)];
/* the services a sheet exists for (none: not per service) */
const AI_SHEET_SVC = { 'TV Data Download Calling': ['Biometric'], 'Device master': ['Biometric'], 'OP List': ['Biometric'], 'Guard List': ['Frisking'], 'CSO List': ['CSO'], 'Vendor DB': [], 'Vendors': [], 'PM / RM / AM DB': [] };
const aiSheetSvcs = sh => AI_SHEET_SVC[sh] || ['Biometric', 'Frisking', 'CSO'];
const AI_OPS = ['Operator Calling', 'Exam day Calling', 'Mock Calling', 'TV Data Download Calling'];   // the calling sheets (call buttons on the sheet itself)
const AI_COLS = { 'Operator Calling': ['aics', 'rec', 'aic'], 'Exam day Calling': ['ae1', 'ae2', 'apc', 'aeu', 'aes'], 'Mock Calling': ['aics', 'rec'], 'TV Data Download Calling': ['aics', 'rec', 'dd', 'trd', 'ub', 'ua'] };   /* TV device counts: written by harry-sync (PARAM) */
const AI_VARS = ['number', 'number_e164', 'name', 'center_code', 'center_name', 'city', 'state', 'project_id', 'project_name', 'exam', 'service', 'sheet', 'exam_date', 'shift', 'op_no', 'call_ref', 'callback_url', 'agent_number', 'agent_name', 'secret', 'calls'];
let CALLP = [];            // providers: id, name, kind, active, sheets
let AIR = {};              // project|service|sheet -> Map(row key -> latest AI values from the database)
let AI_WATCH = null;       // a bulk send being followed: { batch, key, until }
const canAiBulk = () => ['Super Admin', 'Admin', 'Project Manager'].includes(ROLE);   // [37] AI calls: PM, Admin, Super Admin only
const canAiStart = canAiBulk;
const canAiOne = () => ['Super Admin', 'Admin', 'Project Manager', 'RM', 'AM'].includes(ROLE);
const provFor = (sheet, kind) => CALLP.filter(x => x.active && (x.sheets || []).includes(sheet) && (!kind || x.kind === kind));
/* [26.12] Agents: a provider (one key) can have several agents, each a type of call with its own agent ID, caller number and the
   sheets / number columns it calls from. The AI call choices for a number column: every agent mapped to it (providers without agents: the provider). */
const aiAgentsOf = x => (Array.isArray(x && x.agents) ? x.agents : []).filter(a => a && a.key && a.agent_id && a.active !== false);
const aiCovers = (a, sheet, col) => { const c = (a.map || {})[sheet]; return Array.isArray(c) && c.length > 0 && (c.includes('*') || !col || c.includes(col)); };
/* the agents aligned to a number column: those mapped to that very column first, then those mapped to all number columns of the sheet.
   One agent: it calls. Several: the caller chooses among them (call popup, bulk AI calling). */
function aiAgentsFor(x, sheet, col) {
  const ag = aiAgentsOf(x), m = a => (a.map || {})[sheet] || [];
  if (!col) return ag.filter(a => m(a).length);
  return [...ag.filter(a => m(a).includes(col)), ...ag.filter(a => !m(a).includes(col) && m(a).includes('*'))];
}
/* an AI call choice as the caller sees it: the agent, with its provider when several providers serve the column (two "Duty confirmation"s) */
const aiProvShort = x => String(x.name || '').replace(/ calling$/i, '');
function aiOptLabel(o, all) { const many = new Set((all || []).map(y => y.prov.id)).size > 1; return o.agent ? o.label + (many ? ' – ' + aiProvShort(o.prov) : '') : o.label; }
function aiOpts(sheet, col, svc) {
  const out = []; if (svc === undefined) svc = S.view === 'aicall' ? AIM.svc : (getP(S.pid) ? curSvc(getP(S.pid)) : '');
  const svcOk = a => !a.service || a.service === 'All' || !svc || !aiSheetSvcs(sheet).length || a.service === svc;   /* [41] a type of call made for one service */
  provFor(sheet, 'ai').forEach(x => { if (!aiAgentsOf(x).length) { out.push({ prov: x, label: x.name }); return; }
    aiAgentsFor(x, sheet, col).filter(svcOk).forEach(a => out.push({ prov: x, agent: a, label: a.name || x.name })); });
  return out;
}

/* ---- [26.1] Providers and the server function ---- */
async function aiLoadProviders() {
  try { const { data, error } = await sb.from('call_providers').select('id,name,kind,active,sheets,agents:config->agents').order('name'); CALLP = error ? [] : (data || []).map(x => ({ ...x, agents: x.agents !== undefined ? x.agents : (x.config && x.config.agents) || null, config: undefined })); }
  catch (e) { CALLP = []; }
}
async function aiInvoke(body) {
  if (body && body.action === 'call') body = { ...body, portal: location.origin + location.pathname };   /* the play link written to Recording URL opens ExcellCore */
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
    vars: { ...aiProjVars(p, sv), center_name: c.name || '', city: c.city || '', state: c.state || '', project_name: projTitle(p), exam: p.exam || p.name || '', service: sv, ...aiTimes(p, sv, kc.exam_date, shift || 1),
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
  if (!rk || S.view !== 'ops' || !AI_OPS.includes(sheet) || !canAiOne()) return '';
  const ai = aiOpts(sheet, btn.dataset.h || ''), cl = provFor(sheet, 'click'); if (!ai.length && !cl.length) return '';
  const b = (kind, label, list) => list.length ? `<button type="button" class="btn ghost sm" title="${esc(label + ' via ' + (list.length > 1 ? 'the choice above' : list[0].label || list[0].name))}" onclick="aiOne('${kind}','${esc(num)}','${esc(String(name || '').replace(/'/g, ''))}','${esc(rk)}')">${label}</button>` : '';
  return (canAiStart() ? b('ai', 'AI call', ai) : '') + b('click', 'Click to call', cl);
}
function aiPopHead(btn) {   // above the numbers: which provider (when there are several) and, on Exam day, which shift's ETA
  if (!btn.dataset.rk || S.view !== 'ops' || !AI_OPS.includes(S.otab) || !canAiOne()) return '';
  const ai = aiOpts(S.otab, btn.dataset.h || ''), cl = provFor(S.otab, 'click'); if (!ai.length && !cl.length) return '';
  AIPOP = ai; AIPOP_COL = btn.dataset.h || '';   /* the AI call choices of this column: a type of call (agent) each */
  const pick = (ai.length > 1 ? `<select id="cp_agent" title="Agent for this AI call (aligned to this column)" style="height:28px;font-size:12.5px">${ai.map((o, i) => `<option value="${i}">${esc(aiOptLabel(o, ai))}</option>`).join('')}</select>` : '')
    + (cl.length > 1 ? `<select id="cp_prov" title="Click to call through" style="height:28px;font-size:12.5px">${cl.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select>` : '');
  const sh = S.otab === 'Exam day Calling' ? `<select id="cp_shift" style="height:28px;font-size:12.5px"><option value="1">ETA S1</option><option value="2">ETA S2</option></select>` : '';
  return pick || sh ? `<div class="row" style="gap:6px;padding:2px 4px 6px">${pick}${sh}</div>` : '';
}
let AIPOP = [], AIPOP_COL = '';
async function aiOne(kind, number, name, rk) {
  const p = getP(S.pid), sv = curSvc(p), sheet = S.otab, col = AIPOP_COL;
  let prov, agent = null;
  if (kind === 'ai') { const o = AIPOP[+((document.getElementById('cp_agent') || {}).value || 0)] || AIPOP[0]; if (!p || !o) return; prov = o.prov; agent = o.agent || null; }
  else { const list = provFor(sheet, kind); if (!p || !list.length) return; prov = list.length > 1 ? list.find(x => x.id === (document.getElementById('cp_prov') || {}).value) || list[0] : list[0]; }
  const t = aiAddCols(aiTarget(p, sv, sheet, rk, number, name, +((document.getElementById('cp_shift') || {}).value || 1)), agent, () => aiRowVals(p, sv, sheet, rk)); if (!t) return toast('This row cannot be called.', true);
  const pop = document.getElementById('cpop'); if (pop) pop.remove();
  if (kind === 'ai' && agent && (agent.ask || []).length) {   /* [42] values to check / change before this call */
    AIONE = { kind, number, prov, agent, col, sheet, t };
    return openModal('AI call to ' + number + ' – ' + agent.name, `<p class="lead" style="margin-top:0">Check the values for this call; change any of them if needed.</p>${aiAskHtml(agent, { ...(t.vars || {}), name: t.name || '', number })}`,
      `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn or" onclick="aiOneAsk()">Call</button>`);
  }
  return aiOneSend(kind, number, prov, agent, col, sheet, t);
}
let AIONE = null;
function aiOneAsk() { const x = AIONE, ask = aiAskRead(); closeModal(); const m = document.getElementById('mb'); if (m) m.innerHTML = ''; if (x) aiOneSend(x.kind, x.number, x.prov, x.agent, x.col, x.sheet, x.t, ask); }
async function aiOneSend(kind, number, prov, agent, col, sheet, t, ask) {
  try { const r = await aiInvoke({ action: 'call', provider_id: prov.id, agent_key: agent ? agent.key : undefined, column: col, sheet, bulk: false, targets: [t], ask }); aiReport(r, (kind === 'click' ? 'Click to call (your phone rings first)' : (agent ? agent.name + ' (' + aiProvShort(prov) + ')' : 'AI call')) + ' to ' + number); if (r.sent || r.waiting) aiWatch(r.batch_id, opK(p)); }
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
  if (!provFor(sheet, 'ai').length) return toast('No AI calling provider is set up for ' + sheet + '. A Super Admin adds one in Others > Calling providers.', true);
  const cm = cmapOf(p), cols = opCols(p, cm), nc = aiNumberCols(cols); if (!nc.length) return toast('This sheet has no number column.', true);
  const def = nc.find(([k]) => k[1] === 'num') || nc.find(([k]) => k[1] === 'mpn') || nc[0];
  openModal('AI calling - ' + sheet,
    `<p class="lead" style="margin-top:0">Calls every row that matches this sheet's current filters (all pages), in <b>${esc(projTitle(p))}</b> / ${esc(curSvc(p))}. Set the filters on the sheet first.</p>
     <table class="qa"><tr><td>Number to call</td><td><select id="ab_col" onchange="aiBulkAgents();aiBulkPreview()">${nc.map(([k, j]) => `<option value="${j}" ${k === def[0] ? 'selected' : ''}>${esc(k[0])}</option>`).join('')}</select></td></tr>
       <tr><td>Agent</td><td><select id="ab_prov" style="display:none" onchange="aiBulkAsk()"></select><b id="ab_agent"></b><div class="muted" id="ab_none" style="font-size:12px"></div></td></tr>
       <tr id="ab_askrow" hidden><td>Values for this call</td><td id="ab_ask"></td></tr>
       <tr><td>When a cell has several numbers</td><td><select id="ab_all" onchange="aiBulkPreview()"><option value="1">Call all of them</option><option value="0">Call the first only</option></select></td></tr>
       ${sheet === 'Exam day Calling' ? '<tr><td>ETA for shift</td><td><select id="ab_shift"><option value="1">Shift 1 (AI ETA S1)</option><option value="2">Shift 2 (AI ETA S2)</option></select></td></tr>' : ''}</table>
     <div id="ab_prev" class="muted" style="margin-top:8px"></div>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn or" id="ab_go" onclick="aiBulkSend()">Send calls</button>`, true);
  AB_COLS = cols; aiBulkAgents(); aiBulkPreview();
}
/* the types of call (agents) set up for the chosen number column */
let AB_COLS = [], AB_OPTS = [];
function aiBulkAgents() {
  const k = AB_COLS[+val('ab_col')], el = $('#ab_prov'); if (!el) return;
  AB_OPTS = aiOpts(S.otab, k ? k[0] : '');
  el.innerHTML = AB_OPTS.map((o, i) => `<option value="${i}">${esc(aiOptLabel(o, AB_OPTS) + (o.agent && o.agent.from_label ? ' (from ' + o.agent.from_label + ')' : ''))}</option>`).join('');
  el.style.display = AB_OPTS.length > 1 ? '' : 'none';   /* one agent aligned to the column: it calls; several: choose one */
  $('#ab_agent').textContent = AB_OPTS.length === 1 ? AB_OPTS[0].label + ' – ' + aiProvShort(AB_OPTS[0].prov) + (AB_OPTS[0].agent && AB_OPTS[0].agent.from_label ? ' (from ' + AB_OPTS[0].agent.from_label + ')' : '') : '';
  $('#ab_none').textContent = AB_OPTS.length ? '' : 'No agent is mapped to this column. A Super Admin maps agents to columns in Calling providers → Agents.';
  aiBulkAsk();
}
function aiBulkAsk() { const o = AB_OPTS[+val('ab_prov')] || AB_OPTS[0], a = o && o.agent, row = $('#ab_askrow'); if (!row) return; const p = getP(S.pid);
  row.hidden = !(a && (a.ask || []).length); $('#ab_ask').innerHTML = row.hidden ? '' : aiAskHtml(a, p ? aiProjVars(p, curSvc(p)) : {}, true); }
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
  const go = $('#ab_go'); if (go) go.disabled = !list.length || over || !AB_OPTS.length;
}
async function aiBulkSend() {
  if (!AB || !AB.list.length) return; const { p, sv, sheet, list } = AB, o = AB_OPTS[+val('ab_prov')], shift = +(val('ab_shift') || 1), k = AB_COLS[+val('ab_col')];
  if (!o) return toast('No agent is mapped to this column.', true);
  const prov = o.prov.id, agentKey = o.agent ? o.agent.key : undefined, column = k ? k[0] : '';
  BULK_ASK = aiAskRead();
  if (!confirm(`Send ${list.length} AI call(s) now as "${o.label}"? The provider starts calling straight away.`)) return;
  const go = $('#ab_go'); if (go) { go.disabled = true; go.textContent = 'Sending...'; }
  const tot = { sent: 0, failed: 0, skipped: [], errors: [] }; let batch = null;
  try {
    for (let i = 0; i < list.length; i += 500) {
      const targets = list.slice(i, i + 500).map(x => aiAddCols(aiTarget(p, sv, sheet, x.r.k, x.num, x.name, shift), o.agent, () => aiRowVals(p, sv, sheet, x.r.k))).filter(Boolean);
      const r = await aiInvoke({ action: 'call', provider_id: prov, agent_key: agentKey, column, sheet, bulk: true, targets, ask: BULK_ASK });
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
  if (!p || !AI_OPS.includes(S.otab)) return; const sv = curSvc(p), key = p.code + '|' + sv + '|' + S.otab;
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
  if (!p || !AI_OPS.includes(S.otab) || isSpecial()) return '';
  const b = canAiBulk() && aiOpts(S.otab).length ? `<button class="btn ghost" onclick="aiBulkOpen()" title="AI call every row that matches the filters">AI calling</button>` : '';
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
    <div class="row"><button class="btn ghost" onclick="CPV.list=null;render()">Refresh</button><button class="btn ghost" onclick="cpBolnaForm()" title="Real AI voice calls in India through Bolna (bolna.ai): needs a Bolna account, an agent and its API key">+ Add Bolna (real calls)</button><button class="btn ghost" onclick="cpVoaForm()" title="Real AI voice calls through Voice of AI (voiceofai.io): needs an account, agents and an API key">+ Add Voice of AI</button><button class="btn ghost" onclick="cpVocalisAIForm()" title="Real AI voice calls in India through Vocalis by Avyxon (vocalis.avyxon.ai): needs a published agent and an API key">+ Add Vocalis AI (real AI calls)</button><button class="btn ghost" onclick="cpExotelForm()" title="Real click to call in India through Exotel (exotel.com): your phone rings first, then the number is connected">+ Add Exotel (real click to call)</button><button class="btn ghost" onclick="cpVocalisForm()" title="Real click to call in India through Vocalis by Avyxon: your phone rings first, then the number is connected">+ Add Vocalis (real click to call)</button><button class="btn ghost" onclick="cpServetelForm()" title="Real click to call in India through Servetel / Acefone (servetel.in): your phone rings first, then the number is connected">+ Add Servetel (real click to call)</button><button class="btn ghost" onclick="cpDemo()" title="A free test provider: no real phone calls, results come back in 5-15 seconds">+ Add demo provider (free, for testing)</button><button class="btn or" onclick="cpForm()">+ Add provider</button></div></div>
    ${CPV.err ? `<div class="card" style="color:var(--err)">Could not read providers: ${esc(CPV.err)}. Run supabase/sql_011-020_people_access.sql (part 017) first.</div>` : ''}
    <div class="card"><div class="tw"><table><thead><tr><th>Name</th><th>Kind</th><th>Sheets</th><th>Status</th><th>Actions</th></tr></thead><tbody>${CPV.list.map((x, i) => `<tr>
      <td data-label="Name"><b>${esc(x.name)}</b></td><td data-label="Kind">${x.kind === 'click' ? 'Click to call' : 'AI calling'}</td><td data-label="Sheets" style="white-space:normal">${esc((x.sheets || []).join(', '))}${aiAgentsOf({ agents: (x.config || {}).agents }).map(a => `<div class="muted" style="font-size:12px">${esc(a.name)}${a.from_label ? ' · from ' + esc(a.from_label) : ''}: ${esc(Object.entries(a.map || {}).map(([sh, c]) => sh + (c.includes('*') ? '' : ' (' + c.join(', ') + ')')).join('; ') || 'not mapped')}</div>`).join('')}</td>
      <td data-label="Status"><span class="pill ${x.active ? 'Active' : 'Completed'}">${x.active ? 'On' : 'Off'}</span></td>
      <td data-label="Actions">${x.config && x.config.lookup ? `<button class="btn ghost sm" onclick="cpAgents('${esc(x.id)}')">Agents (${aiAgentsOf({ agents: x.config.agents }).length})</button> ` : ''}<button class="btn ghost sm" onclick="${x.name === VOCALIS_AI ? 'cpVocalisAIForm()' : x.name === VOA_AI ? 'cpVoaForm()' : `cpForm(${i})`}">Edit</button> <button class="btn ghost sm" onclick="cpDelete(${i})">Delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No providers yet.</td></tr>'}</tbody></table></div></div>
    <div class="card"><h3>Latest calls</h3><div class="tw" style="max-height:420px"><table><thead><tr><th>When</th><th>By</th><th>Provider</th><th>Sheet</th><th>Number</th><th>Status</th><th>Result / error</th></tr></thead><tbody>${(CPV.jobs || []).map(j => `<tr>
      <td>${esc(when(j.created_at))}</td><td>${esc(j.created_by_name || '')}</td><td>${esc(j.provider_name || '')}</td><td>${esc(j.sheet || '')}</td><td>${esc((j.name ? j.name + ' ' : '') + j.number)}</td>
      <td>${aiJobPill(j)}</td>
      <td style="white-space:normal;max-width:360px">${esc(j.error || (j.result ? [j.result.status, j.result.answer && !/^unknown$/i.test(j.result.answer) ? j.result.answer : '', j.result.confirmation, aiWhy(j)].filter(Boolean).join(' | ') : ''))}${j.result && /^https?:\/\//.test(j.result.recording || '') ? ` <a href="${esc(j.result.recording)}" target="_blank" rel="noopener">Recording</a>` : j.result && j.result.recording && j.id ? ` <button class="btn ghost sm" onclick="aiPlayRec('${esc(j.id)}')">Play recording</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">No calls yet.</td></tr>'}</tbody></table></div></div>`;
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
    The outcome fills AI Calling Status (shown in red / amber / green); the AM copies it to Biometric Calling Status with the copy button next to it. All extracted answers go to the AI Calling column.</p></details>`,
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
/* [38] Latest calls: a call the provider reports as failed / not answered shows that (not just "completed" = finished), with the
   provider's own reason taken from its saved reply (failure reason, error, hang-up cause ...) */
const AI_BAD = /fail|not answered|no.?answer|refused|not started|cancel|busy|unreach|invalid|reject|error/i;
function aiJobPill(j) {
  const r = String((j.result && j.result.status) || ''), done = j.status === 'completed', bad = j.status === 'failed' || (done && AI_BAD.test(r));
  return `<span class="pill ${bad ? 'Cancelled' : done ? 'Active' : 'Upcoming'}">${esc(done && r ? (bad ? 'finished: ' + r : r) : j.status)}</span>`;
}
function aiWhy(j) {
  const raw = j.result && j.result.raw; if (!raw || typeof raw !== 'object') return '';
  const K = ['outcome_message', 'status_label', 'failure_reason', 'failed_reason', 'fail_reason', 'failure_code', 'error_message', 'error_code', 'error', 'reason', 'hangup_cause', 'hangup_reason', 'end_reason', 'disconnect_reason', 'termination_reason', 'sip_status', 'blockers', 'message'];
  const out = []; const look = (o, d) => { if (!o || typeof o !== 'object' || d > 4) return; for (const [k, v] of Object.entries(o)) {
    if (K.includes(k.toLowerCase()) && v !== null && v !== '' && v !== false) { const t = typeof v === 'object' ? JSON.stringify(v) : String(v); if (t && !/^unknown$/i.test(t) && !out.includes(t)) out.push(k.replace(/_/g, ' ') + ': ' + t.slice(0, 160)); }
    else if (v && typeof v === 'object') look(v, d + 1); } };
  look(raw, 0); return out.slice(0, 3).join('; ');
}
const VOCALIS_STATUS = { queued: 'Calling...', dialing: 'Calling...', connected: 'On call...', in_progress: 'On call...', completed: 'Completed', no_answer: 'Not answered',
  failed: 'Failed', not_started: 'Refused / not started', canceled: 'Canceled', unknown: 'Unknown' };
function cpVocalisForm() {
  openModal('Add Vocalis (real click to call)', `<p class="lead">With click to call, <b>your own phone rings first</b>; when you pick up, Vocalis connects you to the number. Your mobile must be in the PM / RM / AM DB.</p>
    <table class="qa"><tr><td>API key</td><td><input id="vo_key" type="password" autocomplete="off" placeholder="vk_live_... (Calling → API Keys)"></td></tr>
    <tr><td>Server</td><td><input id="vo_base" type="hidden" value="https://vocalis-api.avyxon.ai/v1">Live (vocalis-api.avyxon.ai)</td></tr>
    <tr><td>Record the call</td><td><select id="vo_rec"><option value="true">Yes</option><option value="false">No</option></select></td></tr>
    <tr><td>Caller ID number ID</td><td><input id="vo_from" placeholder="leave empty: Vocalis uses the number set up for your account"></td></tr></table>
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
/* [26.12] Voice of AI (voice.voiceofai.co.in, API v1, OpenAPI spec): POST /calls {agentId, toNumber, fromNumber, engine, metadata}
   -> {success, data: {callId, status}}; GET /calls/{id} -> {data: {status, duration, transcript, aiSummary, recordingUrl, sentiment ...}};
   webhooks call.started / call.completed / call.failed (the call is read back with our key, not taken from the message). Key: agl_sk_...
   (Authorization: Bearer). Every ExcellCore value goes in metadata (text). */
const VOA_AI = 'Voice of AI calling';
const VOA_OUT = [['status', 'Call status (completed, no-answer ...)'], ['aiSummary', 'AI summary'], ['sentiment', 'Sentiment'], ['duration', 'Duration (seconds)'],
  ['transcript', 'Transcript (full text)'], ['toNumber', 'Number called'], ['fromNumber', 'Called from'], ['creditsUsed', 'Credits used'], ['recording_link', 'Recording (▶ Play link in ExcellCore)']];
function cpVoaForm() {
  if (!CPV.list) { CPV.list = []; sb.from('call_providers').select('*').then(({ data }) => { CPV.list = data || []; cpVoaForm(); }); return; }
  const old = (CPV.list || []).find(x => x.name === VOA_AI), oc = (old && old.config) || {}, base = (((oc.send || {}).url) || 'https://voice.voiceofai.co.in/api/v1/calls').replace(/\/calls?$/, '').replace('https://api.voiceofai.io', 'https://voice.voiceofai.co.in/api/v1');
  openModal(old ? 'Update Voice of AI settings' : 'Add Voice of AI (real AI calls)', `<p class="lead">Calls go to real phones and use your Voice of AI credits. In Voice of AI: create your agents (active) and an <b>API key</b> (Settings → Developer, scopes calls:read, calls:write, agents:read, campaigns:read). The agents (one per type of call), caller numbers and the sheets / columns they call are set in the next step.</p>
    <table class="qa"><tr><td>API key</td><td><input id="vo_key" type="password" autocomplete="new-password" placeholder="${old ? 'leave empty to keep the saved key' : 'agl_sk_...'}"></td></tr>
    <tr><td>Server</td><td><input id="vo_base" value="${esc(base)}"></td></tr>
    <tr><td>Calls per minute</td><td><input id="vo_rate" type="number" min="1" max="60" value="${esc(String(((oc.send || {}).rate_per_min) || 5))}" style="width:80px"> <small class="muted">more wait their turn</small></td></tr></table>
    <p class="muted" style="font-size:12.5px">Each call carries the operator's details as metadata: name, exam_name, exam_date, center_name, reporting_time, shift, center_address, designation ... (ask Voice of AI how the agent's prompt reads call metadata). Give the agent an extraction <b>call_outcome</b> (Going, Not Going, Wrong Number ...) for AI Calling Status; otherwise the call status is shown.</p>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn or" onclick="cpVoaSave()">${old ? 'Save' : 'Add'} and set up agents</button>`);
}
async function cpVoaSave() {
  const key = val('vo_key').replace(/^bearer\s+/i, ''), base = val('vo_base').replace(/\/+$/, '') || 'https://voice.voiceofai.co.in/api/v1', rate = Math.max(1, Math.min(60, +val('vo_rate') || 5));
  const old = (CPV.list || []).find(x => x.name === VOA_AI), oc = (old && old.config) || {};
  if (!key && !old) return toast('Enter the Voice of AI API key.', true);
  if (!/^https:\/\/[a-z0-9.-]+(\/[\w./-]*)?$/i.test(base)) return toast('The server is an https address, e.g. https://api.voiceofai.io', true);
  const auth = { Authorization: 'Bearer {{secret}}' }, agents = Array.isArray(oc.agents) ? oc.agents : [];
  const first = agents.find(a => a.active !== false && a.agent_id);
  const body = { agentId: first ? first.agent_id : '', toNumber: '{{number_e164}}', engine: 'voiceofai',
    metadata: { ...VOC_VARS, Operator_Name: '{{name}}', operator_name: '{{name}}', call_ref: '{{call_ref}}', project_id: '{{project_id}}', sheet: '{{sheet}}' } };
  const calls = { status_map: { going: 'Going', 'going to different center': 'Going to Different Center', 'not going': 'Denied to work', 'wrong number': 'Wrong Number',
    'family member': 'Not Connected', 'not contactable': "Doesn't Know Where to Go", 'call back': 'Not Connected', 'not sure': "Doesn't Know Where to Go",
    completed: 'Call completed', 'no-answer': 'Not Connected', busy: 'Not Connected', failed: 'Switch off', queued: 'Queued', ringing: 'Ringing...', 'in-progress': 'On call...' } };
  const rec = { name: VOA_AI, kind: 'ai', active: true, sheets: agents.length ? aiAgentSheets(agents) : [], config: { ...oc, agents, agent_vars: 'all', out_fields: VOA_OUT,
    lookup: { agents: base + '/agents', numbers: base + '/phone-numbers?pageSize=100', number_value: 'phoneNumber', headers: auth },
    send: { url: base + '/calls', method: 'POST', mode: 'single', batch_size: 50, rate_per_min: rate, headers: { ...auth, 'Content-Type': 'application/json' }, body,
      agent_fields: { agent_id: 'agentId', from: 'fromNumber', variables: 'metadata' }, text_maps: ['metadata'], call_id_path: 'data.callId || data.id', ok_path: 'data.callId || data.id' },
    format: { url: base + '/credits/balance', method: 'GET', headers: auth },
    /* the recording (recordingUrl: a path such as /recordings/x.mp3 on the Voice of AI server) is read with the key: ▶ Play in ExcellCore */
    recording: { url: base.replace(/^(https?:\/\/[^/]+).*$/, '$1') + '{{recording_id}}', headers: auth },
    poll: { url: base + '/calls/{{call_id}}', method: 'GET', headers: auth, min_age_sec: 30, max_per_run: 20 },
    /* the call is read back (GET /calls/{id}) and its "data" is the result: status, aiSummary, transcript, recordingUrl, extracted answers if any */
    webhook: { items_path: '', refetch: true, unwrap: 'data', merge: { collectedData: 'data.collectedData', classification: 'data.call.classification' }, ref_path: 'data.metadata.call_ref || data.call.metadata.call_ref || metadata.call_ref', call_id_path: 'data.callId || data.id || data.call.id || callId || id',
      status_path: 'extracted_data.**.call_outcome || extractedData.**.call_outcome || extractions.**.call_outcome || status', state_path: 'status',
      recording_path: 'recordingUrl', recording_to_sheet: false, answer_path: 'aiSummary', confirmation_path: '', copy_to_calling_status: true, calling_choices: BOLNA_CALLS, ...calls,
      done_statuses: ['completed', 'failed', 'no-answer', 'busy'] } } };
  const q = old ? sb.from('call_providers').update(rec).eq('id', old.id).select('*').single() : sb.from('call_providers').insert(rec).select('*').single();
  const { data, error } = await q; if (error) return toast('Not saved: ' + error.message, true);
  if (key) { const r = await sb.rpc('set_call_provider_secret', { pid: data.id, new_secret: key }); if (r.error) return toast('Saved, but the key was not: ' + r.error.message, true); }
  CPV.list = null; aiLoadProviders(); toast('Voice of AI saved. Now the agents.'); cpAgents(data);
}
/* the values ExcellCore can give a Vocalis agent (an agent gets only the ones it defines) */
const VOC_VARS = { Operator_Name: '{{name}}', name: '{{name}}', service_name: '{{service_name}}', exam_date: '{{exam_date_dmy}}', exam_name: '{{exam}}', center_name: '{{center_name}}',
  center_code: '{{center_code}}', center_address: '{{center_address}}', city: '{{city}}', state: '{{state}}', shift: '{{shift}}', exam_time: '{{exam_time}}', Reporting_Time: '{{reporting_time}}',
  reporting_time: '{{reporting_time}}', designation: '{{designation}}', project: '{{project_name}}', exam_date_text: '{{exam_date_text}}' };
/* [26.12] agent variables. Vocalis lists an agent's variables as { name: sample value } (older: [{ name, required }]); a sample is not a default.
   Each variable is filled from a value of the row called, or a fixed text. Only the agent's own variables are sent. */
const VAR_SRC = [['{{name}}', 'Name of the person called (the name in "Name-Number")'], ['{{exam}}', 'Exam name'], ['{{exam_date_dmy}}', 'Exam date (5/12/2026)'], ['{{exam_date_text}}', 'Exam date (5 December 2026)'],
  ['{{exam_date}}', 'Exam date (2026-12-05)'], ['{{reporting_time}}', 'Reporting time'], ['{{exam_time}}', 'Exam time (shift)'], ['{{shift}}', 'Shift number'], ['{{center_name}}', 'Center name'],
  ['{{center_address}}', 'Center address'], ['{{center_code}}', 'Center code'], ['{{city}}', 'City'], ['{{state}}', 'State'], ['{{designation}}', 'Designation'], ['{{service_name}}', 'Service'],
  ['{{project_name}}', 'Project name'], ['{{number}}', 'Mobile number called (the number in "Name-Number")']];
const declVars = x => !x ? null : Array.isArray(x.variables) ? Object.fromEntries(x.variables.map(v => [v.name, ''])) : (x.variables && typeof x.variables === 'object' ? x.variables : {});
/* a likely value for a variable name */
function varGuess(n) {
  const k = Object.keys(VOC_VARS).find(x => x.toLowerCase() === String(n).toLowerCase()); if (k) return VOC_VARS[k];
  const s = String(n).toLowerCase();
  return /report/.test(s) ? '{{reporting_time}}' : /address/.test(s) ? '{{center_address}}' : /cent(er|re).*(code|id)/.test(s) ? '{{center_code}}' : /cent(er|re)|venue|school/.test(s) ? '{{center_name}}'
    : /exam.*name|test.*name/.test(s) ? '{{exam}}' : /project/.test(s) ? '{{project_name}}' : /name/.test(s) ? '{{name}}'
    : /(^|[^a-z])date|^date|date$/.test(s) || /^dt|_dt/.test(s) ? '{{exam_date_dmy}}' : /shift/.test(s) ? '{{shift}}' : /time/.test(s) ? '{{exam_time}}' : /city/.test(s) ? '{{city}}' : /state/.test(s) ? '{{state}}'
    : /exam|test/.test(s) ? '{{exam}}' : /desig|role|post/.test(s) ? '{{designation}}' : /service/.test(s) ? '{{service_name}}' : /project/.test(s) ? '{{project_name}}'
    : /phone|mobile|number/.test(s) ? '{{number}}' : /name/.test(s) ? '{{name}}' : '';
}
function cpVocalisAIForm() {
  if (!CPV.list) { CPV.list = []; sb.from('call_providers').select('*').then(({ data }) => { CPV.list = data || []; cpVocalisAIForm(); }); return; }
  const old = (CPV.list || []).find(x => x.name === VOCALIS_AI), oc = (old && old.config) || {};
  const live = !(oc.send && /staging/.test(oc.send.url || ''));
  openModal(old ? 'Update Vocalis AI settings' : 'Add Vocalis AI (real AI calls)', `<p class="lead">Calls go to real phones and use your Vocalis balance. In Vocalis: publish your agents and make an <b>API key</b> (Settings → API Keys, scopes calls:read and calls:write).
    The agents (one per type of call), their caller numbers and the sheets / columns they call from are set in the next step.</p>
    <table class="qa"><tr><td>API key</td><td><input id="va_key" type="password" autocomplete="off" placeholder="${old ? 'leave empty to keep the saved key' : 'vk_live_...'}"></td></tr>
    <tr><td>Server</td><td><input id="va_base" type="hidden" value="https://vocalis-api.avyxon.ai/v1">Live (vocalis-api.avyxon.ai)${live ? '' : ' <b style="color:var(--err)">(was staging: saving moves it to live)</b>'}</td></tr>
    <tr><td>Calls per minute</td><td><input id="va_rate" type="number" min="1" max="30" value="${esc(String(((oc.send || {}).rate_per_min) || 28))}" style="width:80px"> <small class="muted">Vocalis takes 30 new calls a minute for the whole account; more wait their turn</small></td></tr></table>`,
    `<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn or" onclick="cpVocalisAISave()">${old ? 'Save' : 'Add'} and set up agents</button>`);
}
async function cpVocalisAISave() {
  const key = val('va_key').replace(/^bearer\s+/i, ''), base = val('va_base'), rate = Math.max(1, Math.min(30, +val('va_rate') || 28));
  const old = (CPV.list || []).find(x => x.name === VOCALIS_AI), oc = (old && old.config) || {}, ob = ((oc.send || {}).body) || {};
  if (!key && !old) return toast('Enter the Vocalis API key.', true);
  if (key && !/^vk_/.test(key)) return toast('A Vocalis API key starts with vk_live_ (or vk_test_).', true);
  const auth = { Authorization: 'Bearer {{secret}}' };
  /* agent_id, from_number_id and variables are put in by the server from the agent chosen for the call */
  const body = { agent_id: ob.agent_id || '', to: '{{number_e164}}', variables: VOC_VARS, reference: '{{call_ref}}', metadata: { call_ref: '{{call_ref}}', project_id: '{{project_id}}', center_code: '{{center_code}}', sheet: '{{sheet}}' } };
  /* an earlier setup with a single agent becomes the first agent (Duty confirmation, every sheet), so calls keep working */
  let agents = Array.isArray(oc.agents) ? oc.agents : [];
  if (!agents.length && ob.agent_id) agents = [{ key: aiNewKey(), name: 'Duty confirmation', agent_id: ob.agent_id, from_number_id: ob.from_number_id || '', variables: ob.variables || VOC_VARS, active: true,
    map: Object.fromEntries((old.sheets || AI_SHEETS).map(sh => [sh, ['*']])) }];
  const first = agents.find(a => a.active !== false && a.agent_id); if (first) { body.agent_id = first.agent_id; if (first.variables) body.variables = first.variables; }
  const rec = { name: VOCALIS_AI, kind: 'ai', active: true, sheets: aiAgentSheets(agents), config: { ...oc, agents,
    lookup: { agents: base + '/agents?limit=200', numbers: base + '/numbers', headers: auth },
    send: { url: base + '/calls', method: 'POST', mode: 'single', batch_size: 50, rate_per_min: rate,
      headers: { ...auth, 'Content-Type': 'application/json; charset=utf-8', 'Idempotency-Key': '{{call_ref}}' }, body, call_id_path: 'id', ok_path: 'id' },
    format: { url: base + '/status', method: 'GET', headers: auth },
    poll: { url: base + '/calls/{{call_id}}', method: 'GET', headers: auth, min_age_sec: 30, max_per_run: 20 },
    recording: { url: base + '/calls/{{call_id}}/recording?track=mixed', headers: auth },
    webhook: { items_path: '', refetch: true, ref_path: 'reference || data.reference || call.reference || data.call.reference || metadata.call_ref || data.metadata.call_ref',
      call_id_path: 'call_id || data.call_id || call.id || data.call.id || data.id', status_path: 'extracted_data.**.call_outcome || extracted_data.**.operator_response || disposition || status', state_path: 'status',
      recording_path: 'recording_available', recording_to_sheet: false, answer_path: 'extracted_data', confirmation_path: '', copy_to_calling_status: true, calling_choices: BOLNA_CALLS,
      status_map: { going: 'Going', 'going to different center': 'Going to Different Center', 'not going': 'Denied to work', 'wrong number': 'Wrong Number',
        'family member': 'Not Connected', 'not contactable': "Doesn't Know Where to Go", 'call back': 'Not Connected', 'not sure': "Doesn't Know Where to Go",
        completed: 'Call completed', answered: 'Call completed', no_answer: 'Not Connected', voicemail: 'Not Connected', failed: 'Switch off', queued: 'Queued' },
      done_statuses: ['completed', 'no_answer', 'voicemail', 'failed'] } } };
  const q = old ? sb.from('call_providers').update(rec).eq('id', old.id).select('*').single() : sb.from('call_providers').insert(rec).select('*').single();
  const { data, error } = await q; if (error) return toast('Not saved: ' + error.message, true);
  if (key) { const r = await sb.rpc('set_call_provider_secret', { pid: data.id, new_secret: key }); if (r.error) return toast('Saved, but the key was not: ' + r.error.message, true); }
  CPV.list = null; aiLoadProviders(); toast('Vocalis AI saved. Now the agents.');
  cpAgents(data);
}
/* ---- [26.12] Agents & mapping (Super Admin): type of call -> agent ID, caller number, sheets / number columns ---- */
const aiNewKey = () => 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const aiAgentSheets = agents => AI_SHEETS.filter(sh => (agents || []).some(a => a.active !== false && aiCovers(a, sh)));
/* the number columns of a calling sheet (as the sheet shows them for the current project) */
function aiSheetNumberCols(sheet) {
  const p = getP(S.pid) || (db.projects || [])[0]; if (!p || typeof opCols !== 'function') return [];
  const t0 = S.otab, p0 = S.pid; S.otab = sheet; S.pid = p.code;
  try { return aiNumberCols(opCols(p, cmapOf(p))).map(([k]) => k[0]); } catch (e) { return []; } finally { S.otab = t0; S.pid = p0; }
}
let CAG = null;
async function cpAgents(prov) {
  if (typeof prov === 'string') { const { data } = await sb.from('call_providers').select('*').eq('id', prov).single(); prov = data; }
  if (typeof peCat === 'function') { try { await peCat(); } catch (e) { } }   // [41] Process Excellence columns
  if (!prov) return toast('Save the provider first.', true);
  CAG = { open: {}, dbcols: {}, last: {}, prov, agents: CAG_PENDING || agSplit(JSON.parse(JSON.stringify(((prov.config || {}).agents) || []))), list: null, nums: null, cols: Object.fromEntries(AI_SHEETS.map(sh => [sh, aiSheetAllCols(sh)])) };
  CAG_PENDING = null;
  if (!CAG.agents.length) CAG.agents.push({ key: aiNewKey(), name: 'Duty confirmation', agent_id: '', from_number_id: '', active: true, sheet: 'Operator Calling', map: { 'Operator Calling': ['*'] } });
  const info = await sb.rpc('call_provider_info', { pid: prov.id }), wh = info.data && info.data.webhook_token ? cpWhUrl(prov.id, info.data.webhook_token) : '';
  openModal('Agents - ' + prov.name, `<p class="lead" style="margin-top:0">One agent per <b>type of call</b>. Give each its Vocalis agent, the number it calls from, and the sheets and number columns it calls.
    One agent can serve many sheets and columns, and a column can have several agents: then the caller chooses one of them when calling (agents ticked for that very column are listed first).</p>
    <div class="row" style="gap:6px;margin-bottom:6px"><button class="btn ghost sm" type="button" onclick="cpAgLoad('agents')">Load my agents from Vocalis</button><button class="btn ghost sm" type="button" onclick="cpAgLoad('numbers')">Load my caller numbers</button><button class="btn ghost sm" type="button" onclick="cpAgAddAll()" title="One type of call for every Vocalis agent not added yet, with the settings of an agent you choose">Add all my Vocalis agents</button><span class="muted" id="ag_msg" style="font-size:12.5px"></span></div>
    <div id="ag_box"></div>
    <div class="row" style="gap:6px;margin-top:6px"><button class="btn ghost sm" type="button" onclick="cpAgRead();const na={key:aiNewKey(),name:'',agent_id:'',from_number_id:'',active:true,sheet:'',map:{}};CAG.agents.push(na);CAG.open[na.key]=true;cpAgDraw()">+ Add agent (type of call)</button>
      <input id="ag_tnum" placeholder="10 digit mobile for a test call" ${typeof mobAttrs === 'string' ? mobAttrs : ''} style="width:200px"></div>
    ${wh ? `<details style="margin-top:8px"><summary>Webhook for results (${(prov.config || {}).agent_vars === 'all' ? 'paste in each agent in ' + esc(prov.name.replace(/ calling$/i, '')) + ' as its webhook URL (push all execution data)' : 'add once in Vocalis → Settings → Webhooks: call.completed, data.extracted'}); without it results still come in, checked every minute</summary><input readonly value="${esc(wh)}" style="width:100%" onclick="this.select()"></details>` : ''}`,
    `<button class="btn ghost" onclick="closeModal()">Close</button><button class="btn or" onclick="cpAgSave()">Save agents</button>`, true);
  cpAgDraw(); cpAgLoad('agents', true); cpAgLoad('numbers', true);
}
async function cpAgLoad(what, quiet) {
  const m = $('#ag_msg'); if (m && !quiet) m.textContent = 'Loading ' + what + '...';
  try {
    const r = await aiInvoke({ action: 'lookup', provider_id: CAG.prov.id, what });
    if (!r.ok) throw new Error('Vocalis answered HTTP ' + r.status + (r.status === 401 || r.status === 403 ? ' (check the API key and its scopes)' : ''));
    cpAgRead(); if (what === 'agents') CAG.list = r.items || []; else CAG.nums = (r.items || []).filter(x => x.usable !== false);
    cpAgDraw(); if (m) m.textContent = `${(CAG.list || []).length} agent(s), ${(CAG.nums || []).length} caller number(s) found.`;
  } catch (e) { if (m) m.textContent = (quiet ? '' : what + ' not loaded: ') + (quiet ? 'Press Load to read your agents and numbers from Vocalis (' + e.message + ').' : e.message); }
}
/* provider differences: Vocalis numbers are chosen by id, Voice of AI (Bolna) by the number itself; agent name / status field names */
const cpNumVal = x => String(x[((CAG.prov.config || {}).lookup || {}).number_value || 'id'] ?? x.id ?? '');
const cpNumLbl = x => (x.e164 || x.phoneNumber || x.phone_number || x.number || x.id) + (x.friendlyName ? ' (' + x.friendlyName + ')' : '');
const cpProvLbl = () => String(CAG.prov.name || '').replace(/ calling$/i, '');
function cpAgDraw() {
  const box = $('#ag_box'); if (!box) return;
  const L = CAG.list, N = CAG.nums, PL = cpProvLbl();
  box.innerHTML = CAG.agents.map((a, i) => {
    const known = L && L.find(x => x.id === a.agent_id);
    const pick = L ? `<select class="ag_pick" data-i="${i}" onchange="cpAgPick(this)"><option value="">${L.length ? 'Choose an agent...' : 'No agents in ' + esc(PL)}</option>${L.map(x => { const st = x.status || x.agent_status || (x.isActive === false ? 'inactive' : ''); return `<option value="${esc(x.id)}" ${x.id === a.agent_id ? 'selected' : ''}>${esc(x.name || x.agent_name || x.id)}${st && !['published', 'processed', 'active'].includes(st) ? ' (' + esc(st) + ')' : ''}</option>`; }).join('')}</select> ` : '';
    const nums = (N || []).map(x => ({ v: cpNumVal(x), l: cpNumLbl(x) })); if (a.from_number_id && !nums.some(x => x.v === a.from_number_id)) nums.push({ v: a.from_number_id, l: a.from_label || a.from_number_id });
    /* [40] one sheet per type of call: its number column, the variables it is told and the columns its answers fill all come from that sheet */
    const sh = agSheet(a), cols = sh ? (CAG.cols[sh] || []) : [], numSel = sh ? (((a.map || {})[sh] || [])[0] || '*') : '*';
    const sv = a.service || 'All', okSh = x => sv === 'All' || !aiSheetSvcs(x).length || aiSheetSvcs(x).includes(sv), step = (n, t) => `<tr class="agstep"><td colspan="2">${n} · ${t}</td></tr>`;
    const sheetRow = step(1, 'Sheet and service') + `<tr><td>Service</td><td><select class="ag_svc" onchange="cpAgRead();cpAgDraw()">${[['All', 'All services'], ['Biometric', 'Biometric'], ['Frisking', 'Frisking'], ['CSO', 'CSO']].map(([v, l]) => `<option value="${v}" ${v === sv ? 'selected' : ''}>${l}</option>`).join('')}</select> <small class="muted">a type of call for one service is offered only on that service's rows</small></td></tr>
      <tr><td><b>Sheet</b><div class="muted" style="font-size:12px;font-weight:400">the sheet this call is made from: input and output use its columns</div></td><td><select class="ag_sheet" onchange="cpAgRead();cpAgDraw()"><option value="">Choose the sheet...</option>${AI_SHEETS.filter(x => okSh(x) || x === sh).map(x => `<option ${x === sh ? 'selected' : ''}>${esc(x)}${okSh(x) ? '' : ' (not for ' + esc(sv) + ')'}</option>`).join('')}</select>${a._split ? ` <small style="color:var(--warn)">${esc(a._split)}</small>` : ''}</td></tr>`;
    const same = sh ? CAG.agents.filter(x => x !== a && agSheet(x) === sh && (!a.service || !x.service || a.service === 'All' || x.service === 'All' || a.service === x.service)
      && (numSel === '*' || ((x.map || {})[sh] || [])[0] === '*' || ((x.map || {})[sh] || [])[0] === numSel)).map(x => x.name || 'unnamed') : [];   /* [44] e.g. a Hindi and an English bot on one column */
    const numRow = sh ? step(2, 'Input: the number called and what the agent is told') + `<tr><td>Number to call${same.length ? `<div class="muted" style="font-size:12px;font-weight:400">also on this column: ${esc(same.join(', '))} – the caller chooses at call time</div>` : ''}</td><td><select class="ag_num"><option value="*" ${numSel === '*' ? 'selected' : ''}>Any number column (the one the call is started from)</option>${[...new Set([...cols, ...(numSel !== '*' ? [numSel] : [])])].map(c => `<option value="${esc(c)}" ${c === numSel ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></td></tr>` : '';
    return `<div class="card ag" data-i="${i}" style="padding:10px 12px;margin:8px 0">
      <div class="row" style="gap:8px;align-items:center"><input class="ag_name" placeholder="Type of call, e.g. Duty confirmation" value="${esc(a.name || '')}" style="flex:1;min-width:200px">
        <select class="ag_on"><option value="1" ${a.active !== false ? 'selected' : ''}>On</option><option value="0" ${a.active === false ? 'selected' : ''}>Off</option></select>
        <button class="btn ghost sm" type="button" onclick="cpAgTest(${i})" title="Test call with this agent (saved settings)">Test call</button>
        <button class="btn ghost sm" type="button" onclick="cpAgCopy(${i})" title="New type of call with the same sheets, columns, variables and outputs">Copy</button>
        <button class="btn ghost sm" type="button" onclick="cpAgRead();CAG.agents.splice(${i},1);cpAgDraw()">Remove</button></div>
      <details class="agd" ${cpAgIsOpen(a) ? 'open' : ''} ontoggle="CAG.open[CAG.agents[${i}].key]=this.open"><summary class="muted" style="font-size:12.5px;cursor:pointer;margin-top:4px">${esc(cpAgSum(a, known))}</summary>
      <table class="qa" style="margin-top:6px">${sheetRow}${sh ? '' : '<tr><td></td><td class="muted">Choose the sheet first: the input and output come from its columns.</td></tr>'}<tr ${sh ? '' : 'hidden'}><td>${esc(PL)} agent</td><td>${pick}<input class="ag_id" placeholder="Agent ID (UUID)" value="${esc(a.agent_id || '')}" style="width:300px">${known && Array.isArray(known.variables) && known.variables.length ? `<div class="muted" style="font-size:12px">Uses: ${known.variables.map(v => esc(v.name) + (v.required ? '*' : '')).join(', ')}</div>` : ''}</td></tr>
        <tr ${sh ? '' : 'hidden'}><td>Calls from</td><td><select class="ag_from"><option value="">Default number of the account</option>${nums.map(x => `<option value="${esc(x.v)}" ${x.v === a.from_number_id ? 'selected' : ''}>${esc(x.l)}</option>`).join('')}</select>${N ? '' : ' <small class="muted">Load my caller numbers to choose another</small>'}</td></tr>
        ${numRow}${sh ? `<tr><td>Variables (input)<div class="muted" style="font-size:12px;font-weight:400">what the agent is told for each of its variables: a column of ${esc(sh)}, another value or a fixed text</div></td><td>${cpAgVars(a, known)}</td></tr>
        ${step(3, 'Output: the result and the columns it is saved in')}<tr><td>Output<div class="muted" style="font-size:12px;font-weight:400">which answer is the AI result, and which answer means which calling status</div></td><td>${cpAgOut(a, known)}</td></tr>
        <tr><td>Output → columns<div class="muted" style="font-size:12px;font-weight:400">the AI result and every field Vocalis sends back, and the column of ${esc(sh)} it fills</div></td><td style="white-space:normal">${cpAgOutCols(a, i, known)}</td></tr>` : ''}</table></details></div>`;
  }).join('') || '<div class="empty">No agents yet.</div>';
}
function cpAgVars(a, known) {
  if ((CAG.prov.config || {}).agent_vars === 'all') return `<span class="muted" style="font-size:12.5px">Every value is sent with the call; the agent's prompt uses those it needs: ${Object.keys(VOC_VARS).map(k => '{{' + esc(k) + '}}').join(', ')}.</span>`;
  const decl = declVars(known), cur = a.variables && typeof a.variables === 'object' ? a.variables : {};
  if (!decl && !Object.keys(cur).length) return '<span class="muted">Load my agents from Vocalis to see this agent\'s variables.</span>';
  if (decl && !Object.keys(decl).length) return '<span style="color:var(--err)">This agent has no variables declared in Vocalis, so it gets no name, date or center. Declare them in the agent in Vocalis, then Load my agents again.</span>';
  const names = decl ? Object.keys(decl) : Object.keys(cur), sh = agSheet(a), cols = sh ? (CAG.cols[sh] || []) : [], CO = aiColOpts(cols);
  /* [40] a column of the agent's sheet first (a value from another sheet's column is chosen again), then the other values */
  const isCol = t => /^\{\{\s*col_[a-z0-9_]+\s*\}\}$/.test(String(t));   /* incl. a Name-Number column's name / number part */
  return names.map(n => { let t = n in cur ? cur[n] : (colGuess(n, cols) || varGuess(n)); if (isCol(t) && !CO.some(x => x[0] === t)) t = colGuess(n, cols) || varGuess(n);
    const fixed = t !== '' && !VAR_SRC.some(x => x[0] === t) && !CO.some(x => x[0] === t) && !AI_PROJ_VARS.some(x => x[0] === t), smp = decl && decl[n] !== '' && decl[n] != null ? String(decl[n]) : '';
    return `<div class="row ag_var" data-n="${esc(n)}" style="gap:8px;margin:3px 0;align-items:center;flex-wrap:wrap"><b style="min-width:150px">${esc(n)}</b>
      <select class="ag_vv" onchange="this.nextElementSibling.style.display=this.value==='__text'?'':'none'"><option value="">(send empty)</option><optgroup label="Columns of ${esc(sh)}">${CO.map(x => `<option value="${esc(x[0])}" ${x[0] === t ? 'selected' : ''}>${esc(x[1])}</option>`).join('')}</optgroup><optgroup label="Project details">${AI_PROJ_VARS.map(x => `<option value="${esc(x[0])}" ${x[0] === t ? 'selected' : ''}>${esc(x[1])}</option>`).join('')}</optgroup><optgroup label="Other values">${VAR_SRC.filter(x => !AI_PROJ_VARS.some(y => y[0] === x[0])).map(x => `<option value="${esc(x[0])}" ${x[0] === t ? 'selected' : ''}>${esc(x[1])}</option>`).join('')}</optgroup><option value="__text" ${fixed ? 'selected' : ''}>Fixed text...</option></select>
      <input class="ag_vt" value="${fixed ? esc(t) : ''}" placeholder="text" style="width:170px;${fixed ? '' : 'display:none'}">
      <label class="chk" style="display:inline-flex;width:auto;font-size:12.5px" title="Shown when calling, filled with this value: it can be changed for that call"><input type="checkbox" class="ag_ask" ${(a.ask || []).includes(n) ? 'checked' : ''}> Ask at call time</label>${smp ? `<small class="muted">e.g. ${esc(smp.slice(0, 40))}</small>` : ''}</div>`; }).join('')
    + (decl ? '' : '<div class="muted" style="font-size:12px">Saved earlier; Load my agents from Vocalis to refresh the list.</div>');
}
/* [26.12] Output: which of the agent's answers fills AI Calling Status, and which answer means which calling status.
   Everything the agent gathers still goes to the AI Calling column. Automatic: the first answer that is (or maps to) a calling status. */
const OUT_DEF = { going: 'Going', 'not going': 'Denied to work', 'wrong number': 'Wrong Number', 'going to different center': 'Going to Different Center', 'not sure': "Doesn't Know Where to Go" };
function cpAgOut(a, known) {
  const r = a.result || {}, from = r.status_from || 'auto', vm = r.value_map && Object.keys(r.value_map).length ? r.value_map : OUT_DEF;
  const out = known && known.outcome && typeof known.outcome === 'object' ? known.outcome : null;
  const lastEx = ((CAG.last || {})[a.key] || {}).extracted_data;
  const keys = [...new Set([...(out ? Object.keys(out) : []), ...(lastEx && typeof lastEx === 'object' ? Object.keys(lastEx) : []), ...(from.startsWith('outcome:') ? [from.slice(8)] : [])])];
  const opt = (v, l) => `<option value="${esc(v)}" ${v === from ? 'selected' : ''}>${esc(l)}</option>`;
  /* the last call's other fields (Voice of AI: extractions such as "Duty Confirmation" under their own names) */
  const L0 = (CAG.last || {})[a.key], fl = (o, pre = '', d = 0) => !o || typeof o !== 'object' || d > 3 ? [] : Object.entries(o).flatMap(([k, v]) => v && typeof v === 'object' && !Array.isArray(v) && !('subjective' in v || 'objective' in v || 'value' in v) ? fl(v, pre + k + '.', d + 1) : [[pre + k, v]]);
  const SK = /^(extracted_data|_at|id|agentId|agent_id|engine|createdAt|updatedAt|endedAt|metadata|transcript|aiSummary|summary|recordingUrl|duration|creditsUsed|toNumber|fromNumber|status|sentiment|cost_breakdown|latency_data|telephony_data)(\.|$)/;
  const others = L0 ? fl(L0).filter(([k, v]) => !SK.test(k) && (typeof v !== 'object' || v === null || 'value' in v || 'objective' in v || 'subjective' in v)) : [];
  if (from.startsWith('field:') && !others.some(([k]) => k === from.slice(6))) others.push([from.slice(6), '']);
  const shown = v => { const t = v && typeof v === 'object' ? (v.objective ?? v.subjective ?? v.value) : v; return t == null || t === '' ? '' : ' (e.g. ' + String(t).slice(0, 30) + ')'; };
  return `<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><span>AI result from</span><select class="ag_from_out">${opt('auto', 'Automatic (an answer that is a calling status)')}${keys.map(k => opt('outcome:' + k, 'Answer: ' + k + (out && out[k] != null && out[k] !== '' ? ' (e.g. ' + String(out[k]).slice(0, 30) + ')' : ''))).join('')}${others.map(([k, v]) => opt('field:' + k, 'Answer: ' + k.replace(/\./g, ' › ') + shown(v))).join('')}${opt('disposition', 'Wrap-up label (e.g. user_qualified)')}${opt('status', 'Call status (completed, no_answer ...)')}</select></div>`
    + (out ? `<div class="muted" style="font-size:12px;margin:2px 0 4px">${Object.keys(out).length ? 'The agent answers: ' + Object.entries(out).map(([k, v]) => esc(k) + (v !== '' && v != null ? ' (e.g. ' + esc(String(v).slice(0, 30)) + ')' : '')).join(', ') : 'The agent has no answers (outcome) declared in Vocalis: Automatic uses the wrap-up label.'}</div>` : '<div class="muted" style="font-size:12px;margin:2px 0 4px">Load my agents from Vocalis to see its answers.</div>')
    + `<div style="font-size:12.5px;margin-top:4px"><b>When the answer is</b> → <b>calling status</b> (other answers are written as they are)</div>`
    + Object.entries(vm).map(([k, v]) => cpAgOutRow(k, v)).join('')
    + `<button class="btn ghost sm" type="button" style="margin-top:4px" onclick="this.insertAdjacentHTML('beforebegin',cpAgOutRow('',''))">+ Add answer</button>`;
}
function cpAgOutRow(k, v) {
  return `<div class="row ag_out" style="gap:6px;margin:3px 0;align-items:center"><input class="ag_ok" value="${esc(k)}" placeholder="answer, e.g. Not going" style="width:200px"> →
    <select class="ag_ov">${BOLNA_CALLS.map(c => `<option ${c === v ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <button class="btn ghost sm" type="button" title="Remove" onclick="this.closest('.ag_out').remove()">×</button></div>`;
}
/* [26.12] Output -> columns: the fields of a finished call (Vocalis GET /v1/calls/{id}) and the agent's own answers (extracted_data.<key>) */
const OUT_STD = [['status', 'Call status (completed, no_answer ...)'], ['outcome', 'Result bucket (answered ...)'], ['disposition', 'Wrap-up label'], ['summary', 'Summary'],
  ['duration_sec', 'Duration (seconds)'], ['started_at', 'Call started at'], ['from_number', 'Called from'], ['to_number', 'Number called'], ['transcript', 'Transcript (full text)'], ['recording_link', 'Recording (▶ Play link in ExcellCore)']];
const AI_STATUS_COL = { 'Operator Calling': 'ai_calling_status', 'Mock Calling': 'ai_calling_status', 'TV Data Download Calling': 'ai_calling_status', 'Exam day Calling': 'ai_eta_status' };
const REC_COL = { 'Operator Calling': 'recording_url', 'Mock Calling': 'recording_url', 'TV Data Download Calling': 'recording_url', 'Exam day Calling': 'ai_eta_url' };
/* the columns of a sheet that a call result can be written to: [header, database column] */
function aiSheetDbCols(sheet) {
  const def = (typeof SHEET_TABLES !== 'undefined' && SHEET_TABLES[sheet]) || null, p = getP(S.pid) || (db.projects || [])[0]; if (!def || !p || typeof opCols !== 'function') return [];
  const pk = new Set(def.pk || []), t0 = S.otab, p0 = S.pid; S.otab = sheet; S.pid = p.code;
  try { return opCols(p, cmapOf(p)).filter(k => k[1] && (def.cols[k[1]] && !pk.has(def.cols[k[1]]) || /^cx_[a-z0-9_]+$/.test(k[1]))).map(k => [k[0], def.cols[k[1]] || 'extra.' + k[1]]); }   /* quick columns: kept in extra */
  catch (e) { return []; } finally { S.otab = t0; S.pid = p0; }
}
function cpAgOutCols(a, i, known) {
  const sheets = agSheet(a) ? [agSheet(a)] : [];   /* [40] the agent's one sheet; first row "AI result": the column the result goes to */
  if (!sheets.length) return '<span class="muted">Tick the sheets this agent calls (below) first.</span>';
  const last = (CAG.last || {})[a.key], ex = last && last.extracted_data && typeof last.extracted_data === 'object' ? last.extracted_data : {};
  /* the agent's answers: nested ones (Voice of AI / Bolna: category → name → {subjective | objective}) by their path */
  const flat = (o, pre = '', d = 0) => !o || typeof o !== 'object' || d > 3 ? [] : Object.entries(o).flatMap(([k, v]) => v && typeof v === 'object' && !('subjective' in v || 'objective' in v || 'value' in v) && !Array.isArray(v) ? flat(v, pre + k + '.', d + 1) : [pre + k]);
  const outKeys = [...new Set([...Object.keys((known && known.outcome) || {}), ...flat(ex), ...Object.values(a.out_cols || {}).flatMap(m => Object.keys(m || {})).filter(f => f.startsWith('extracted_data.')).map(f => f.slice(15))])];
  const std = (CAG.prov.config || {}).out_fields || OUT_STD;
  /* every other field the provider sent on the last call (e.g. a disposition or extraction under its own name), so it can be mapped too */
  const SKIP = /^(extracted_data|_at|id|agentId|agent_id|engine|createdAt|updatedAt|endedAt|metadata|cost_breakdown|latency_data|telephony_data\.provider)(\.|$)/;
  const extra = last ? flat(last).filter(k => !SKIP.test(k) && !std.some(([f]) => f === k) && !(k === 'recordingUrl' && std.some(([f]) => f === 'recording_link'))) : [];
  const fields = [['__status', 'AI result (the calling status, after the answer list under Output)'], ['__agent', 'Type of call that made the call (e.g. Hindi bot / English bot)'], ...outKeys.map(k => ['extracted_data.' + k, 'Answer: ' + k.replace(/\./g, ' › ')]), ...std, ...extra.map(k => [k, 'Also sent: ' + k.replace(/\./g, ' › ')])];
  const sample = f => { const v = last ? f.split('.').reduce((o, k) => o == null ? o : o[k], last) : (f.startsWith('extracted_data.') && known && known.outcome ? known.outcome[f.slice(15)] : undefined);
    if (v == null || v === '') return ''; const t = f === 'transcript' && v.turns ? v.turns.map(x => x.text).join(' / ') : typeof v === 'object' ? String(v.objective ?? v.subjective ?? v.value ?? JSON.stringify(v)) : String(v); return t.slice(0, 45) + (t.length > 45 ? '…' : ''); };
  const C = Object.fromEntries(sheets.map(sh => [sh, CAG.dbcols[sh] = CAG.dbcols[sh] || (AI_DBS[sh] ? aiDbCols(sh).filter(x => x[2]).map(x => [x[0], x[1]]) : aiSheetDbCols(sh))]));
  return `<div class="row" style="gap:8px;align-items:center;margin-bottom:4px"><button class="btn ghost sm" type="button" onclick="cpAgLast(${i})">Show the last call's output</button><span class="muted" style="font-size:12px">${last ? 'Values from the call of ' + esc(new Date(last._at).toLocaleString('en-IN')) : 'Values shown: samples from Vocalis'}</span></div>
    <div style="overflow:auto"><table class="qa" style="min-width:${300 + 230 * sheets.length}px"><tr><th style="text-align:left">Field (value)</th>${sheets.map(sh => `<th style="text-align:left">${esc(sh)}</th>`).join('')}</tr>`
    + fields.map(([f, l]) => `<tr><td><b>${esc(l)}</b>${sample(f) ? `<div class="muted" style="font-size:12px">${esc(sample(f))}</div>` : ''}</td>${sheets.map(sh => { const set = (a.out_cols || {})[sh], cur = f === '__status' ? (set && '__status' in set ? set.__status : AI_STATUS_COL[sh] || '') : (set || {})[f] || (!set && f === 'recording_link' ? REC_COL[sh] || '' : '');
      return `<td><select class="ag_ocsel" data-f="${esc(f)}" data-s="${esc(sh)}"><option value="">Not used</option>${C[sh].map(([h, c]) => `<option value="${esc(c)}" ${c === cur ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></td>`; }).join('')}</tr>`).join('')
    + `</table></div><div class="muted" style="font-size:12px">AI Calling Status, Biometric Calling Status and AI Calling are filled as set under Output; a column chosen here is filled as well.</div>`;
}
async function cpAgLast(i) {
  cpAgRead(); const a = CAG.agents[i];
  const { data, error } = await sb.from('call_jobs').select('result,created_at,completed_at').eq('provider_id', CAG.prov.id).in('call_type', [a.name, a.name + ' (test)']).not('result', 'is', null).order('created_at', { ascending: false }).limit(1);
  if (error) return toast('Not read: ' + error.message, true);
  const r = data && data[0]; if (!r || !r.result || !r.result.raw) return toast('No finished call of ' + a.name + ' yet. Make one call, then try again.', true);
  CAG.last = CAG.last || {}; CAG.last[a.key] = { ...r.result.raw, _at: r.completed_at || r.created_at }; cpAgDraw();
}
/* [40] one sheet per type of call */
const agSheet = a => (a && a.sheet !== undefined ? a.sheet : (AI_SHEETS.find(s => ((a && a.map || {})[s] || []).length) || ''));
const colSlug = l => 'col_' + (String(l).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'x');
/* the column of the sheet with (nearly) the variable's name, e.g. Operator_Name -> "Biometric Operator Name" */
function colGuess(n, cols) {
  const z = x => String(x).toLowerCase().replace(/[^a-z0-9]/g, ''), k = z(n); if (!k || !cols.length) return '';
  const c = cols.find(l => z(l) === k) || cols.find(l => z(l).endsWith(k) || z(l).startsWith(k)) || (k.length > 4 ? cols.find(l => z(l).includes(k)) : null);
  return c ? '{{' + colSlug(c) + '}}' : '';
}
/* an agent saved earlier for several sheets becomes one per sheet (same Vocalis agent and settings) */
function agSplit(list) {
  const out = []; (list || []).forEach(a => { const shs = AI_SHEETS.filter(s => ((a.map || {})[s] || []).length);
    if (a.sheet !== undefined || shs.length <= 1) { out.push(a); return; }
    const o = JSON.parse(JSON.stringify(a));   // the saved agent as it was, for every copy
    shs.forEach((sh, j) => { const b = j ? { ...JSON.parse(JSON.stringify(o)), key: aiNewKey(), name: o.name + ' - ' + sh } : a;
      b.sheet = sh; b.map = { [sh]: (o.map[sh] || ['*']).slice(0, 1) }; b.out_cols = o.out_cols && o.out_cols[sh] ? { [sh]: o.out_cols[sh] } : {};
      if (j || shs.length > 1) b._split = j ? 'New: split from "' + a.name + '" (one sheet per type of call). Save agents to keep it.' : 'Was on ' + shs.length + ' sheets: split into one type of call per sheet. Save agents to keep it.';
      out.push(b); }); });
  return out;
}
/* the values of the agent's sheet columns its variables use ({{col_...}}), from the row's values by column header */
function aiColVars(agent, vals) {
  const need = new Set(Object.values((agent && agent.variables) || {}).flatMap(t => [...String(t).matchAll(/\{\{\s*(col_[a-z0-9_]+)\s*\}\}/g)].map(m => m[1])));
  if (!need.size || !vals) return {}; const out = {};
  Object.entries(vals).forEach(([l, v]) => { const k = colSlug(l), t = String(v ?? ''); if (need.has(k)) out[k] = t.slice(0, 300);
    if (need.has(k + '__name') || need.has(k + '__number')) { const f = phonesIn(t)[0];   /* [43] "Name-Number": its name part / its number */
      if (need.has(k + '__name')) out[k + '__name'] = (f ? f.name : t).slice(0, 300); if (need.has(k + '__number')) out[k + '__number'] = f ? f.num : ''; } });
  return out;
}
/* a sheet's columns for a variable; a column that holds "Name-Number" also offers its name part and its number part */
const AI_NN = /name.*(\bno\b|number|contact|mobile)|(\bno\b|number|contact|mobile).*name|csup|city head|\bach\b|observer|spoc|consignee|coordinator/i;
const aiColOpts = cols => cols.flatMap(l => AI_NN.test(l) ? [['{{' + colSlug(l) + '}}', l], ['{{' + colSlug(l) + '__name}}', l + ' → name only'], ['{{' + colSlug(l) + '__number}}', l + ' → number only']] : [['{{' + colSlug(l) + '}}', l]]);
/* a calling sheet row's values by column header (cached per project / service / sheet while the data does not change) */
const AIRV = {};
function aiRowVals(p, sv, sheet, rk) {
  const ck = p.code + '|' + sv + '|' + sheet + '|' + DATA_REV; let ix = AIRV[ck];
  if (!ix) { const keep = { pid: S.pid, svc: S.svc, otab: S.otab, gf: GF }; ix = new Map();
    try { S.pid = p.code; S.svc = sv; S.otab = sheet; GF = {}; const cm = cmapOf(p), cols = opCols(p, cm);
      opScan(p, cols, cm, 0, 1e9).page.forEach(r => { const v = {}; cols.forEach(k => { try { v[k[0]] = String(opVal(k, r) ?? '').trim(); } catch (e) { } }); ix.set(r.k, v); }); }
    catch (e) { } finally { S.pid = keep.pid; S.svc = keep.svc; S.otab = keep.otab; GF = keep.gf; }
    Object.keys(AIRV).forEach(k => delete AIRV[k]); AIRV[ck] = ix; }
  return ix.get(rk) || {};
}
const aiNeedsCols = agent => Object.values((agent && agent.variables) || {}).some(x => /\{\{\s*col_/.test(String(x)));
const aiAddCols = (t, agent, vals) => { if (!t || !aiNeedsCols(agent)) return t; const c = aiColVars(agent, typeof vals === 'function' ? vals() : vals); if (Object.keys(c).length) t.vars = { ...(t.vars || {}), ...c }; return t; };
/* [39] many types of call: copy an agent, add every Vocalis agent at once (settings copied from one), cards fold up */
const cpAgIsOpen = a => a.key in CAG.open ? CAG.open[a.key] : (CAG.agents.length <= 2 || !a.agent_id);
function cpAgSum(a, known) {
  const sh = agSheet(a), n = sh ? ((a.map || {})[sh] || [])[0] : ''; return (a.service && a.service !== 'All' ? a.service + ' · ' : '') + (sh ? sh + (n && n !== '*' ? ' → ' + n : '') : 'No sheet yet') + ' · ' + (known ? known.name || a.agent_id : a.agent_id || 'no Vocalis agent yet') + ' (click to open / close)';
}
function cpAgClone(t, over) {
  const c = JSON.parse(JSON.stringify(t)); Object.assign(c, { key: aiNewKey() }, over || {});
  const kx = (CAG.list || []).find(x => x.id === c.agent_id), out = kx && kx.outcome && typeof kx.outcome === 'object' ? Object.keys(kx.outcome) : null;
  if (c.result && String(c.result.status_from || '').startsWith('outcome:') && (!out || !out.includes(c.result.status_from.slice(8)))) c.result = { ...c.result, status_from: 'auto' };   // that answer may not exist in the new agent
  return c;
}
function cpAgCopy(i) { cpAgRead(); const c = cpAgClone(CAG.agents[i], { name: (CAG.agents[i].name || 'Agent') + ' (copy)', agent_id: '' }); CAG.agents.splice(i + 1, 0, c); CAG.open[c.key] = true; cpAgDraw(); }
function cpAgAddAll() {
  cpAgRead(); const L = CAG.list; if (!L) return toast('Press "Load my agents from Vocalis" first.', true);
  const have = new Set(CAG.agents.map(a => a.agent_id)), add = L.filter(x => x.id && !have.has(x.id)); if (!add.length) return toast('Every Vocalis agent is already added.');
  const T = CAG.agents.filter(a => a.agent_id);
  openModal('Add ' + add.length + ' Vocalis agent(s)', `<p>New types of call: ${add.map(x => '<b>' + esc(x.name || x.id) + '</b>').join(', ')}.</p>
    <p>Copy the sheets, columns, variables and outputs of: <select id="ag_tpl"><option value="">nothing (set each one yourself)</option>${T.map((a, i) => `<option value="${esc(a.key)}" ${i === 0 ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></p>
    <p class="muted">Check each one afterwards (open its card): variables and answers can differ between agents. Then Save agents.</p>`,
    `<button class="btn ghost" onclick="CAG_PENDING=CAG.agents;cpAgents(CAG.prov)">Back</button><button class="btn or" onclick="cpAgAddAllDo()">Add</button>`);
  CAG._add = add;
}
function cpAgAddAllDo() {
  const k = val('ag_tpl'), t = CAG.agents.find(a => a.key === k), add = CAG._add || [], keep = CAG;
  add.forEach(x => keep.agents.push(t ? cpAgClone(t, { name: x.name || x.id, agent_id: x.id, from_number_id: t.from_number_id || '' }) : { key: aiNewKey(), name: x.name || x.id, agent_id: x.id, from_number_id: '', active: true, map: {} }));
  CAG_PENDING = keep.agents; cpAgents(keep.prov);   // reopen with the added agents (not saved yet)
}
let CAG_PENDING = null;
function cpAgPick(el) { const c = el.closest('.ag'); c.querySelector('.ag_id').value = el.value; const n = c.querySelector('.ag_name'), x = (CAG.list || []).find(y => y.id === el.value); if (x && !n.value) n.value = x.name || ''; cpAgRead(); cpAgDraw(); }
function cpAgRead() {
  document.querySelectorAll('#ag_box .ag').forEach(c => {
    const a = CAG.agents[+c.dataset.i]; if (!a) return;
    a.name = c.querySelector('.ag_name').value.trim(); a.agent_id = c.querySelector('.ag_id').value.trim(); a.active = c.querySelector('.ag_on').value === '1';
    a.from_number_id = c.querySelector('.ag_from').value; const n = (CAG.nums || []).find(x => cpNumVal(x) === a.from_number_id); if (n) a.from_label = cpNumLbl(n) || ''; if (!a.from_number_id) a.from_label = '';
    const shs = c.querySelector('.ag_sheet'), sh = shs ? shs.value : agSheet(a), nm = c.querySelector('.ag_num');
    const numc = nm && sh === agSheet(a) ? nm.value || '*' : '*';   // a new sheet: start with any number column
    a.sheet = sh; a.map = sh ? { [sh]: [numc] } : {};
    const sv = c.querySelector('.ag_svc'); if (sv) a.service = sv.value || 'All';
    const oc = c.querySelectorAll('.ag_ocsel'); if (oc.length) { const m = {}; oc.forEach(x => { if (x.value || x.dataset.f === '__status') (m[x.dataset.s] = m[x.dataset.s] || {})[x.dataset.f] = x.value; }); a.out_cols = m; }
    const fo = c.querySelector('.ag_from_out'); if (fo) { const vm = {}; c.querySelectorAll('.ag_out').forEach(r => { const k = r.querySelector('.ag_ok').value.trim().toLowerCase(); if (k) vm[k] = r.querySelector('.ag_ov').value; });
      a.result = { status_from: fo.value, value_map: vm }; }
    /* variables: the rows shown; an agent that declares none in Vocalis gets none */
    const vr = c.querySelectorAll('.ag_var'), kx = (CAG.list || []).find(x => x.id === a.agent_id);
    if (vr.length) { const vars = {}, ask = []; vr.forEach(r => { const sel = r.querySelector('.ag_vv').value; vars[r.dataset.n] = sel === '__text' ? r.querySelector('.ag_vt').value : sel; const k = r.querySelector('.ag_ask'); if (k && k.checked) ask.push(r.dataset.n); }); a.variables = vars; a.ask = ask; }
    else if (kx && !Object.keys(declVars(kx)).length) a.variables = {};
  });
}
async function cpAgSave() {
  cpAgRead(); const A = CAG.agents, warn = [], lc = n => String(n).toLowerCase();
  for (const a of A) {
    if (!a.name) return toast('Give every agent a type of call (name).', true);
    if (!agSheet(a)) return toast(a.name + ': choose its sheet.', true);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(a.agent_id)) return toast(a.name + ': the Agent ID is a UUID like 2c9e1f0a-2222-4d33-9444-555566667777 (Load my agents to choose it).', true);
    if (A.filter(x => lc(x.name) === lc(a.name)).length > 1) return toast('Two agents are called "' + a.name + '". Use different names.', true);
    if (a.active && !Object.keys(a.map || {}).length) warn.push(a.name + ': no sheet or column chosen, so it is never offered');
    /* the agent's own variables (as set on this screen): only those are sent */
    const x = (CAG.list || []).find(y => y.id === a.agent_id), decl = declVars(x);
    if (x && (CAG.prov.config || {}).agent_vars === 'all') a.agent_name = x.name || x.agent_name || '';
    else if (x) {
      a.agent_name = x.name || '';
      if (decl && !Object.keys(decl).length) warn.push(a.name + ': the agent has no variables declared in Vocalis, so it gets no name, date or center');
      const empty = Object.entries(a.variables || {}).filter(([, t]) => t === '').map(([n]) => n);
      if (empty.length) warn.push(a.name + ': ' + empty.join(', ') + ' sent empty; if the agent needs it, Vocalis refuses the call (missing_variables)');
    } else if (!a.variables) a.variables = VOC_VARS;
    if ((CAG.prov.config || {}).agent_vars === 'all') a.variables = null;   /* Voice of AI: the request already carries every value (and the call reference) */
    for (const [sh, m] of Object.entries(a.out_cols || {})) { const seen = {}; for (const [f, c] of Object.entries(m || {})) { if (seen[c]) return toast(`${a.name} / ${sh}: two outputs (${seen[c]}, ${f.replace('extracted_data.', '')}) go to the same column. Choose one.`, true); seen[c] = f.replace('extracted_data.', ''); } }
    if (!a.key) a.key = aiNewKey();
    delete a._split; a.sheet = agSheet(a); if (a.out_cols) a.out_cols = a.out_cols[a.sheet] ? { [a.sheet]: a.out_cols[a.sheet] } : {};   // [40] one sheet per type of call
  }
  const config = { ...(CAG.prov.config || {}), agents: A }, first = A.find(a => a.active !== false && a.agent_id);
  /* the default request carries the first agent too: used only if the server has no agents (not redeployed yet) */
  if (first && config.send && config.send.body && typeof config.send.body === 'object') config.send = { ...config.send, body: { ...config.send.body, agent_id: first.agent_id, variables: first.variables || config.send.body.variables } };
  const { data, error } = await sb.from('call_providers').update({ config, sheets: aiAgentSheets(A) }).eq('id', CAG.prov.id).select('*').single();
  if (error) return toast('Not saved: ' + error.message, true);
  CAG.prov = data; CPV.list = null; aiLoadProviders(); if (S.view === 'calling') render();
  if (warn.length) { const m = $('#ag_msg'); if (m) m.innerHTML = '<span style="color:var(--err)">' + warn.map(esc).join('<br>') + '</span>'; toast('Agents saved, with notes above.', true); }
  else { closeModal(); toast(A.length + ' agent(s) saved.'); }
}
async function cpAgTest(i) {
  cpAgRead(); const a = CAG.agents[i], n = val('ag_tnum'); if (!mobileOk(n)) return toast('Type a 10 digit mobile for the test call first.', true);
  const saved = (((CAG.prov.config || {}).agents) || []).find(x => x.key === a.key);
  if (!saved || saved.agent_id !== a.agent_id || saved.from_number_id !== a.from_number_id || saved.active === false) return toast('Save the agents first; the test uses the saved settings.', true);
  try { const r = await aiInvoke({ action: 'test', provider_id: CAG.prov.id, agent_key: a.key, number: normMobile(n) }); toast(r.sent ? a.name + ': test call placed to ' + n + '.' : r.waiting ? a.name + ': the test call is waiting its turn (calls per minute).' : 'Not sent: ' + ((r.errors || [])[0] || (r.skipped || []).map(x => x.reason).join(', ')), !(r.sent || r.waiting)); }
  catch (e) { toast('Not sent: ' + e.message, true); }
}
/* a play link (Recording URL of a Vocalis call: <ExcellCore>#rec=<call>) opened, or clicked inside ExcellCore */
async function aiRecHash() {
  const m = String(location.hash || '').match(/^#rec=([0-9a-f-]{36})$/i); if (!m || typeof sb === 'undefined') return false;
  const { data } = await sb.auth.getSession(); if (!data || !data.session || !window.ME_ID) return false;   /* not signed in yet: tried again below */
  history.replaceState(null, '', location.pathname + location.search); aiPlayRec(m[1]); return true;
}
window.addEventListener('hashchange', aiRecHash);
/* opened from a link: play once signed in (checked every 2 s for 3 minutes) */
if (/^#rec=/i.test(location.hash)) { let n = 0; const t = setInterval(async () => { if (++n > 90 || !/^#rec=/i.test(location.hash) || await aiRecHash()) clearInterval(t); }, 2000); }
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

/* ---- [37] AI Calling module: one place to call several projects at once (PM, Admin, Super Admin) ----
   1. sheet + service + type of call (an agent set up in Calling providers), 2. projects (PM: his own), 3. exam date and
   "skip rows already Going / already called", 4. preview per project, 5. send (same server path as AI calling on a sheet). */
const AIM = { sheet: 'Operator Calling', svc: 'Biometric', opt: 0, proj: new Set(), date: '', skip: true, all: false, shift: 1, list: null, busy: false, loaded: false,
  f: {}, scope: '*', fcol: '', data: {}, page: 0 };   // [38] f: scope ('*' = all chosen projects, or a project code) -> { column -> [values] }; data: project -> scanned rows
const aimProjects = () => db.projects.filter(p => p.status !== 'Archived' && (p.services || []).includes(AI_DBS[AIM.sheet] && AI_DBS[AIM.sheet].bio ? 'Biometric' : (AI_DBS[AIM.sheet] && AI_DBS[AIM.sheet].svcFixed) || AIM.svc) && (ROLE !== 'Project Manager' || (typeof opMine === 'function' && opMine(p))));
const AIM_VEN = '*vendors';   // Vendor DB: no project
const aimReset = () => { AIM.list = null; AIM.data = {}; };
/* one project's rows of the chosen sheet with every column's shown value (also used for the filter value lists) */
async function aimScan(code) {
  const ck = code + '|' + AIM.svc + '|' + AIM.sheet + '|' + DATA_REV; if (AIM.data[code] && AIM.data[code].ck === ck) return AIM.data[code];
  if (AI_DBS[AIM.sheet]) {   // [39] a sheet read from its table
    const p = code === AIM_VEN ? null : getP(code); if (code !== AIM_VEN && !p) return null;
    const sv = AI_DBS[AIM.sheet].bio ? 'Biometric' : AI_DBS[AIM.sheet].svcFixed || AIM.svc, X = await aiDbRows(AIM.sheet, p, sv);
    return (AIM.data[code] = { ck, p: p || { code: '', exam: 'Vendor DB', name: 'Vendor DB' }, cols: null, db: true, sv, labels: X.labels, R: X.R, colMap: X.colMap });
  }
  const p = getP(code); if (!p) return null;
  if (typeof SBX !== 'undefined' && SBX.projReady && !SBX.projReady(code)) await SBX.loadProject(code);
  const keep = { pid: S.pid, svc: S.svc, otab: S.otab, gf: GF }; let out = null;
  try {
    S.pid = code; S.svc = AIM.svc; S.otab = AIM.sheet; GF = {};
    const cm = cmapOf(p), cols = opCols(p, cm), rows = opScan(p, cols, cm, 0, 1e9).page, st = ((db.opc || {})[code + '|' + AIM.svc + '|' + AIM.sheet]) || {}, D = projDates(p);
    const labels = cols.map(k => k[0]);
    const R = rows.map(r => { const v = {}; cols.forEach(k => { try { v[k[0]] = String(opVal(k, r) ?? '').trim(); } catch (e) { v[k[0]] = ''; } });
      return { r, v, d: st[r.k] || {}, date: r.d !== undefined ? D[r.d] : '' }; });
    out = AIM.data[code] = { ck, p, cols, labels, R };
  } finally { S.pid = keep.pid; S.svc = keep.svc; S.otab = keep.otab; GF = keep.gf; }
  return out;
}
async function aimLoadScope() {
  const codes = AIM.scope === '*' ? [...AIM.proj] : [AIM.scope]; AIM.busy = 'scan'; render();
  try { for (const c of codes) await aimScan(c); } catch (e) { toast('Could not read the sheet: ' + (e.message || e), true); }
  AIM.busy = false; render();
}
/* the filters for one project: all-projects filters, a column filtered for this project replaces the all-projects one */
const aimFilt = code => ({ ...(AIM.f['*'] || {}), ...(AIM.f[code] || {}) });
const aimFiltCount = sc => Object.keys(AIM.f[sc] || {}).length;
/* [39] the chosen projects' rows in one table, every column, a filter on each column header (several filters together) */
const AIM_PROJ = 'Project';
const aimVal = (code, row, c) => c === AIM_PROJ ? code : (row.v[c] ?? '');
const aimPass = (code, row, F) => (F || Object.entries(aimFilt(code))).every(([c, vals]) => vals.includes(aimVal(code, row, c)));
const aimReady = () => AIM.proj.size && [...AIM.proj].every(c => AIM.data[c] && AIM.data[c].ck === c + '|' + AIM.svc + '|' + AIM.sheet + '|' + DATA_REV);
function aimRowsShown() { const out = []; for (const c of AIM.proj) { const D = AIM.data[c]; if (!D) continue; const F = Object.entries(aimFilt(c)); D.R.forEach(r => { if (AIMdate(r) && aimPass(c, r, F)) out.push([c, r]); }); } return out; }
function aimFilterBox() {
  if (!AIM.proj.size) return '<div class="card"><h3>Which numbers to call</h3><p class="muted">Choose projects first.</p></div>';
  if (!aimReady()) { if (!AIM.busy) setTimeout(() => { if (S.view === 'aicall' && !AIM.busy && !aimReady()) aimLoadAll(); }, 0);
    return '<div class="card"><h3>Which numbers to call</h3><p class="muted">Reading the sheets of the chosen projects...</p></div>'; }
  const labels = [AIM_PROJ, ...new Set([...AIM.proj].flatMap(c => AIM.data[c].labels))], rows = aimRowsShown(), per = 100, pages = Math.max(1, Math.ceil(rows.length / per));
  AIM.page = Math.min(AIM.page || 0, pages - 1); AIM._labels = labels;
  const scopes = [['*', 'All chosen projects'], ...[...AIM.proj].map(c => [c, projTitle(getP(c) || { code: c })])], F = AIM.f[AIM.scope] || {};
  const act = Object.entries(AIM.f).flatMap(([sc, o]) => Object.entries(o).map(([c, v]) => `<span class="pill" style="margin:2px">${esc(sc === '*' ? 'All' : sc)} · ${esc(c)}: ${esc(v.map(x => x || '(blank)').slice(0, 3).join(', '))}${v.length > 3 ? ' +' + (v.length - 3) : ''} <a href="#" title="Remove this filter" onclick="aimFDel('${esc(sc)}',${labels.indexOf(c)});return false">×</a></span>`)).join('');
  const th = labels.map((l, k) => `<th class="${F[l] ? 'fon' : ''}"><span>${esc(l)}</span> <button type="button" class="fbtn" title="Filter ${esc(l)}" onclick="aimFOpen(${k})">▾</button></th>`).join('');
  const body = rows.slice(AIM.page * per, AIM.page * per + per).map(([c, r]) => `<tr>${labels.map(l => { const v = l === AIM_PROJ ? c : (r.v[l] ?? ''); return `<td title="${esc(v)}">${esc(String(v).slice(0, 60))}</td>`; }).join('')}</tr>`).join('');
  return `<div class="card"><h3>Which numbers to call</h3>
    <div class="row" style="gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:6px"><label>Filters apply to<br><select onchange="AIM.scope=this.value;render()">${scopes.map(([c, t]) => `<option value="${esc(c)}" ${c === AIM.scope ? 'selected' : ''}>${esc(t)}${aimFiltCount(c) ? ' (' + aimFiltCount(c) + ' filters)' : ''}</option>`).join('')}</select></label>
      <span class="muted" style="font-size:12.5px">Click ▾ on a column to filter it; several filters work together. A filter set for one project replaces the all-projects filter on that column for that project.</span>
      ${act ? `<button class="btn ghost sm" onclick="AIM.f={};AIM.list=null;render()">Clear all filters</button>` : ''}</div>
    ${act ? `<div style="margin-bottom:6px">${act}</div>` : ''}
    <div class="row" style="gap:8px;align-items:center;margin-bottom:4px"><b>${cardNo(rows.length)}</b> row(s) shown${AIM.date ? ' on ' + esc(AIM.date) : ''}.
      ${pages > 1 ? `<button class="btn ghost sm" ${AIM.page ? '' : 'disabled'} onclick="AIM.page--;render()">‹</button> page ${AIM.page + 1} of ${pages} <button class="btn ghost sm" ${AIM.page < pages - 1 ? '' : 'disabled'} onclick="AIM.page++;render()">›</button>` : ''}
      <button class="btn ghost sm" onclick="AIM.data={};render()" title="Read the sheets again">Refresh data</button></div>
    <div class="tw aimg" style="max-height:calc(100vh - 260px)"><table data-nosort><thead><tr>${th}</tr></thead><tbody>${body || `<tr><td colspan="${labels.length}" class="empty">No row matches the filters.</td></tr>`}</tbody></table></div></div>`;
}
async function aimLoadAll() { AIM.busy = 'scan'; try { for (const c of AIM.proj) await aimScan(c); } catch (e) { toast('Could not read the sheet: ' + (e.message || e), true); } AIM.busy = false; render(); }
function aimFDel(sc, k) { const o = AIM.f[sc] || {}; delete o[AIM._labels[k]]; if (!Object.keys(o).length) delete AIM.f[sc]; AIM.list = null; render(); }
/* the value list of one column: the rows that pass the OTHER filters (of the projects the filter is for) */
function aimFOpen(k) {
  const col = AIM._labels[k], codes = AIM.scope === '*' ? [...AIM.proj] : [AIM.scope], cnt = new Map();
  codes.forEach(c => { const D = AIM.data[c]; if (!D) return; const F = Object.entries(aimFilt(c)).filter(([x]) => x !== col);
    D.R.forEach(r => { if (!AIMdate(r) || !aimPass(c, r, F)) return; const v = aimVal(c, r, col); cnt.set(v, (cnt.get(v) || 0) + 1); }); });
  const vals = [...cnt.keys()].sort((a, b) => a === '' ? -1 : b === '' ? 1 : String(a).localeCompare(String(b), 'en', { numeric: true })), sel = (AIM.f[AIM.scope] || {})[col] || null;
  AIM._fv = { col, vals };
  openModal('Filter: ' + col + (AIM.scope === '*' ? '' : ' (' + AIM.scope + ')'), `<input id="aimfq" placeholder="Search values" oninput="aimFSearch(this.value)" style="width:100%;margin-bottom:6px">
    <div class="row" style="gap:6px;margin-bottom:6px"><button class="btn ghost sm" type="button" onclick="aimFAll(true)">Tick all shown</button><button class="btn ghost sm" type="button" onclick="aimFAll(false)">Untick all shown</button></div>
    <div class="aimv" id="aimfl" style="max-height:52vh">${vals.slice(0, 2000).map((v, i) => `<label data-t="${esc(String(v).toLowerCase())}"><input type="checkbox" data-i="${i}" ${!sel || sel.includes(v) ? 'checked' : ''}> ${v === '' ? '<i>(blank)</i>' : esc(v)} <span class="muted">${cnt.get(v)}</span></label>`).join('') || '<p class="muted">No values.</p>'}</div>
    ${vals.length > 2000 ? '<p class="muted">First 2000 values shown: search to find others.</p>' : ''}`,
    `<button class="btn ghost" onclick="aimFSet(null)">No filter on this column</button><button class="btn or" onclick="aimFApply()">Apply</button>`);
  setTimeout(() => { const q = document.getElementById('aimfq'); if (q) q.focus(); }, 50);
}
function aimFSearch(q) { q = q.trim().toLowerCase(); document.querySelectorAll('#aimfl label').forEach(l => { l.style.display = !q || l.dataset.t.includes(q) ? '' : 'none'; }); }
function aimFAll(on) { document.querySelectorAll('#aimfl label').forEach(l => { if (l.style.display !== 'none') l.querySelector('input').checked = on; }); }
function aimFApply() { const V = AIM._fv.vals, vals = [...document.querySelectorAll('#aimfl input')].filter(i => i.checked).map(i => V[+i.dataset.i]); if (!vals.length) return toast('Tick at least one value (or choose "No filter on this column").', true); aimFSet(vals.length === V.length ? null : vals); }
function aimFSet(vals) {
  const col = AIM._fv.col, o = (AIM.f[AIM.scope] = AIM.f[AIM.scope] || {}); if (vals === null) delete o[col]; else o[col] = vals;
  if (!Object.keys(o).length) delete AIM.f[AIM.scope]; AIM.list = null; AIM.page = 0; closeModal(); render();
}
const AIMdate = x => !AIM.date || !x.date || x.date === AIM.date;
function vAiCall() {
  if (!canAiStart()) return '<h2>AI Calling</h2><div class="card"><div class="empty">AI calls are started by the PM, Admin or Super Admin.</div></div>';
  if (!AIM.loaded) { AIM.loaded = true; aiLoadProviders().then(() => { if (S.view === 'aicall') render(); }); }
  const sheets = AI_SHEETS.filter(s => provFor(s, 'ai').length), opts = aiOpts(AIM.sheet), P = aimProjects();
  if (!sheets.includes(AIM.sheet) && sheets.length) AIM.sheet = sheets[0];
  const noProj = !!(AI_DBS[AIM.sheet] && AI_DBS[AIM.sheet].noProject), SV = aiSheetSvcs(AIM.sheet);
  if (SV.length && !SV.includes(AIM.svc)) { AIM.svc = SV[0]; AIM.proj.clear(); AIM.f = {}; aimReset(); }   // [41] the services the sheet has
  if (noProj) { if (!(AIM.proj.size === 1 && AIM.proj.has(AIM_VEN))) { AIM.proj = new Set([AIM_VEN]); AIM.f = {}; } }
  else if (AIM.proj.has(AIM_VEN)) { AIM.proj.clear(); AIM.f = {}; }
  if (AIM.scope !== '*' && !AIM.proj.has(AIM.scope)) AIM.scope = '*';
  const dates = [...new Set(P.filter(p => AIM.proj.has(p.code)).flatMap(p => projDates(p)))].sort();
  const prev = AIM.list ? `<div class="card"><h3>Preview</h3><div class="tw"><table data-nosort><thead><tr><th>Project</th><th>Rows</th><th>Match the filters</th><th>Skipped (already Going / called)</th><th>No number</th><th>Duplicate numbers removed</th><th>Calls</th></tr></thead><tbody>${
      AIM.list.map(x => `<tr><td>${esc(projTitle(x.p))}</td><td class="num">${x.rows}</td><td class="num">${x.match}</td><td class="num">${x.skipped}</td><td class="num">${x.none}</td><td class="num">${x.dup}</td><td class="num"><b>${x.items.length}</b></td></tr>`).join('')}</tbody></table></div>
      <p><b>${cardNo(AIM.list.reduce((s, x) => s + x.items.length, 0))}</b> different number(s) to call. Each number is sent once, even when it is in several rows or projects (the result is written to its first row).</p>
      <button class="btn or" onclick="aimSend()" ${AIM.busy || !AIM.list.some(x => x.items.length) || !opts.length ? 'disabled' : ''}>${AIM.busy === 'send' ? 'Sending...' : 'Send calls'}</button></div>` : '';
  return `<h2>AI Calling</h2><p class="lead">Call several projects at once with one type of AI call. Results come back into each sheet's AI columns (red / amber / green); the AM copies them to the calling status.</p>
  ${sheets.length ? '' : '<div class="card"><p>No AI calling provider is set up yet. A Super Admin adds one in Others &gt; Calling providers.</p></div>'}
  <div class="card"><div class="row" style="gap:12px;flex-wrap:wrap;align-items:flex-end">
    <label>Sheet<br><select onchange="AIM.sheet=this.value;AIM.opt=0;AIM.f={};aimReset();render()">${sheets.map(s => `<option ${s === AIM.sheet ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
    ${SV.length ? `<label>Service<br><select onchange="AIM.svc=this.value;AIM.proj.clear();AIM.f={};aimReset();render()">${SV.map(s => `<option ${s === AIM.svc ? 'selected' : ''}>${s}</option>`).join('')}</select></label>` : ''}
    <label>Type of call<br><select onchange="AIM.opt=+this.value;AIM.list=null;AIM.ask={};render()">${opts.map((o, i) => `<option value="${i}" ${i === AIM.opt ? 'selected' : ''}>${esc(aiOptLabel(o, opts))}</option>`).join('') || '<option>No agent for this sheet</option>'}</select></label>
    <label>Exam date<br><select onchange="AIM.date=this.value;AIM.list=null;render()"><option value="">All dates</option>${dates.map(d => `<option value="${d}" ${d === AIM.date ? 'selected' : ''}>${esc(fmtDate(new Date(d + 'T00:00:00')))}</option>`).join('')}</select></label>
    ${AIM.sheet === 'Exam day Calling' ? `<label>ETA for<br><select onchange="AIM.shift=+this.value;AIM.list=null"><option value="1" ${AIM.shift === 1 ? 'selected' : ''}>Shift 1</option><option value="2" ${AIM.shift === 2 ? 'selected' : ''}>Shift 2</option></select></label>` : ''}
    <label class="row" style="gap:6px;align-items:center"><input type="checkbox" ${AIM.skip ? 'checked' : ''} onchange="AIM.skip=this.checked;AIM.list=null;render()"> Skip rows already Going or already called by AI</label>
    <label class="row" style="gap:6px;align-items:center"><input type="checkbox" ${AIM.all ? 'checked' : ''} onchange="AIM.all=this.checked;AIM.list=null;render()"> Call every number in a cell (else the first)</label></div>
    ${noProj ? '<p class="muted" style="margin-top:12px">Vendor DB is not per project: all vendors are listed below.</p><div hidden>' : ''}<h3 style="margin-top:14px">Projects (${AIM.proj.size} of ${P.length} chosen)</h3>
    <div class="row" style="gap:8px;margin-bottom:6px"><button class="btn ghost sm" onclick="aimPickAll(true)">Choose all</button><button class="btn ghost sm" onclick="aimPickAll(false)">Clear</button></div>
    <div class="aimp">${P.map(p => `<label><input type="checkbox" ${AIM.proj.has(p.code) ? 'checked' : ''} onchange="this.checked?AIM.proj.add('${esc(p.code)}'):(AIM.proj.delete('${esc(p.code)}'),delete AIM.f['${esc(p.code)}']);AIM.list=null;render()"> <b>${esc(p.exam || p.name)}</b> <span class="muted">${esc(p.code)}</span></label>`).join('') || '<p class="muted">No live project with this service.</p>'}</div>${noProj ? '</div>' : ''}</div>
  ${aimAskBox(opts[AIM.opt])}${aimFilterBox()}
  <div class="card" style="margin-top:0"><button class="btn ghost" onclick="aimPreview()" ${AIM.proj.size && opts.length && !AIM.busy ? '' : 'disabled'}>${AIM.busy === 'prev' ? 'Counting...' : 'Preview calls'}</button></div>${prev}`;
}
function aimPickAll(on) { if (on) aimProjects().forEach(p => AIM.proj.add(p.code)); else { AIM.proj.clear(); AIM.f = {}; } AIM.list = null; render(); }
/* the number column the chosen type of call is mapped to (or the sheet's usual number column) */
function aimNumCol(cols, o, D) {
  const map = o && o.agent ? ((o.agent.map || {})[AIM.sheet] || []) : [], want = map.find(l => l !== '*');
  if (D && D.db) { const L = D.labels, has = x => D.R.some(r => phonesIn(String(r.v[x] || '')).length);   /* any number column: the first column that holds mobile numbers */
    const l = (want && L.includes(want) && want) || L.find(x => /mobile|phone|contact|number|\bno\b/i.test(x) && !/code|count|docket|pin/i.test(x) && has(x)) || L.find(has); return l ? [[l, null]] : null; }
  const nc = aiNumberCols(cols), anyCol = want && cols.find(k => k[0] === want);   /* [39] the agent's column, number column or not */
  return (want && nc.find(([k]) => k[0] === want)) || (anyCol ? [anyCol] : null) || nc.find(([k]) => k[1] === 'num') || nc.find(([k]) => k[1] === 'mpn') || nc[0] || null;
}
async function aimPreview() {
  const o = aiOpts(AIM.sheet)[AIM.opt]; if (!o) return;
  AIM.busy = 'prev'; render(); const out = [], seen = new Set();   // one call per mobile number across all chosen projects
  try {
    for (const code of AIM.proj) {
      const D = await aimScan(code); if (!D) continue; const p = D.p, nk = aimNumCol(D.cols, o, D);
      const x = { p, sv: AIM.svc, rows: 0, match: 0, items: [], none: 0, skipped: 0, dup: 0, col: nk ? nk[0][0] : '' };
      const F = Object.entries(aimFilt(code));
      D.R.forEach(row => { if (!AIMdate(row)) return; x.rows++;
        if (!aimPass(code, row, F)) return; x.match++;
        const d = row.d; if (AIM.skip && (/^going$/i.test(String(d.bcs || '')) || String(d.aics || d.ae1 || '').trim())) { x.skipped++; return; }
        if (!nk) { x.none++; return; }
        const k = nk[0], raw = !D.db && PHK.includes(k[1]) ? String(row.r[k[1]] || d[k[1]] || '') : String(row.v[k[0]] || ''), f = phonesIn(raw);
        if (!f.length) { x.none++; return; }
        (AIM.all ? f : f.slice(0, 1)).forEach(n => { const key = normMobile(n.num) || n.num; if (seen.has(key)) { x.dup++; return; } seen.add(key); x.items.push({ r: row.r, row, num: n.num, name: n.name || row.r.name || '' }); }); });
      x.db = !!D.db; x.dsv = D.sv; x.pp = D.db ? (code === AIM_VEN ? null : p) : p;
      out.push(x);
    }
  } catch (e) { toast('Could not count the calls: ' + (e.message || e), true); }
  AIM.busy = false; AIM.list = out; render();
}
async function aimSend() {
  const o = aiOpts(AIM.sheet)[AIM.opt], L = (AIM.list || []).filter(x => x.items.length), n = L.reduce((s, x) => s + x.items.length, 0); if (!o || !n) return;
  if (!confirm(`Send ${n} AI call(s) as "${aiOptLabel(o, aiOpts(AIM.sheet))}" in ${L.length} project(s)? Each number is called once. The provider starts calling straight away.`)) return;
  AIM.busy = 'send'; render(); const tot = { sent: 0, failed: 0, waiting: 0, skipped: [], errors: [] };
  try {
    for (const x of L) for (let i = 0; i < x.items.length; i += 500) {
      const targets = x.items.slice(i, i + 500).map(t => aiAddCols(x.db ? aiDbTarget(AIM.sheet, x.pp, x.dsv, t.row, t.num, t.name) : aiTarget(x.p, x.sv, AIM.sheet, t.r.k, t.num, t.name, AIM.shift), o.agent, t.row.v)).filter(Boolean);
      const r = await aiInvoke({ action: 'call', provider_id: o.prov.id, agent_key: o.agent ? o.agent.key : undefined, column: x.col, sheet: AIM.sheet, bulk: true, targets, ask: aimAsk(o.agent) });
      tot.sent += r.sent || 0; tot.waiting += r.waiting || 0; tot.failed += r.failed || 0; tot.skipped.push(...(r.skipped || [])); tot.errors.push(...(r.errors || []));
    }
    aiReport(tot, 'AI Calling'); AIM.list = null;
  } catch (e) { toast('Calls stopped: ' + e.message + (tot.sent ? ` (${tot.sent} were already sent)` : ''), true); }
  AIM.busy = false; render();
}

/* ---- [39] AI calls on more sheets: OP List (CSO List = OP List of CSO), Guard List, Center List, Vendor DB, Device master ----
   Read straight from their tables (the database shows each person only what they may see). The call server knows the same
   sheets (table + row key) and writes a result only into the columns chosen for the agent. */
const AI_DBS = {
  'OP List': { table: 'op_list', pk: ['project_code', 'service', 'group_key'], proj: 'project_id', svc: true, grp: 'op' },
  'Guard List': { table: 'guard_list', pk: ['project_code', 'service', 'group_key'], proj: 'project_id', svc: true, grp: 'guard' },
  'Center List': { table: 'centers', pk: ['project_code', 'service', 'center_code'], proj: 'project_code', svc: true },
  'Vendor DB': { table: 'vc_master', pk: ['code'], noProject: true },
  'Device master': { table: 'harry_center', notes: 'device_master_notes', pk: ['project_id', 'exam_date', 'shift', 'center_code'], proj: 'project_id', bio: true },
  'CSO List': { table: 'op_list', pk: ['project_code', 'service', 'group_key'], proj: 'project_id', svc: true, grp: 'cso', svcFixed: 'CSO' },
  'Vendors': { table: 'vendors', pk: ['code'], noProject: true },
  'PM / RM / AM DB': { table: 'employees', pk: ['id'], noProject: true },
  ...Object.fromEntries(AI_PE.map(n => ['PE: ' + n, { pe: n, pk: ['project_code', 'service', 'row_key'], svc: true }])),
};
const AI_SYS = /^(id|extra|d|rolls|project_id|created_at|created_by_[a-z]+|updated_at|updated_by_[a-z]+)$/;
const AI_LBL = { center_code: 'Center Code', client_code: 'Client Code', state: 'State', city: 'City', name: 'Center Name', address: 'Center Address', vc_code: 'VC Code', zm: 'ZM',
  vendor_contact: 'Vendor Contact', city_head: 'City Head', city_head_address: 'City Head Address', contact: 'Center Contact', verification_stamp: 'Verification Stamp', stand: 'Stand',
  queue_manager: 'Queue Manager', code: 'VC Code', holder_name: 'Holder Name', gst_no: 'GST No', vendor_name: 'Vendor Name', vm: 'VM', service: 'Service', status: 'Status', email: 'Email',
  group_key: 'Group', vendor_code: 'Vendor Code', project_code: 'Project Code', exam_date: 'Exam Date', shift: 'Shift', reason: 'Reason', amrm_remark: 'AM / RM Remark', pm_remark: 'PM Remark', remarks: 'Remarks' };
const aiHum = c => AI_LBL[c] || String(c).replace(/^extra\./, '').replace(/^d\./, 'Device: ').replace(/_/g, ' ').replace(/\b\w/g, m => m.toUpperCase());
/* the columns of a sheet: [label, database column, can a result be written there] (labels as the sheet shows them where known) */
function aiDbCols(sheet) {
  const D = AI_DBS[sheet]; if (!D) return [];
  if (D.grp) {
    const def = (typeof SHEET_TABLES !== 'undefined' && SHEET_TABLES[sheet]) || { cols: {} }, out = [['State', 'state', false], ['City', 'city', false], ['Vendor Code', 'vendor_code', false]], seen = new Set(out.map(x => x[1]));
    const kinds = [D.grp];
    const p0 = S.pid, s0 = S.svc, g0 = S.gs, c0 = typeof curP !== 'undefined' ? curP : null, pp = getP(S.pid) || (db.projects || []).find(p => p.status !== 'Archived' && (p.services || []).length);   // the labels need an exam open: any live one
    try { if (pp) { S.pid = pp.code; S.gs = sheet; if (typeof curP !== 'undefined') curP = { ...pp, days: projDays(pp) }; }
      kinds.forEach(k => { S.svc = k === 'cso' ? 'CSO' : k === 'guard' ? 'Frisking' : 'Biometric'; try { (typeof grpCols0 === 'function' ? grpCols0(k) : []).forEach(c => { const col = c[1] && def.cols[c[1]]; if (col && !seen.has(col)) { seen.add(col); out.push([c[0], col, true]); } }); } catch (e) { } });
    } finally { S.pid = p0; S.svc = s0; S.gs = g0; if (typeof curP !== 'undefined') curP = c0; }
    Object.values(def.cols).forEach(col => { if (!seen.has(col)) { seen.add(col); out.push([aiHum(col), col, true]); } });
    return out;
  }
  if (sheet === 'Center List') return ['center_code', 'client_code', 'state', 'city', 'name', 'address', 'contact', 'vc_code', 'zm', 'vendor_contact', 'city_head', 'city_head_address', 'verification_stamp', 'stand', 'queue_manager']
    .map(c => [aiHum(c), c, ['contact', 'vendor_contact', 'city_head', 'city_head_address', 'verification_stamp', 'stand', 'queue_manager'].includes(c)]);   // never VC Code / ZM (allocation)
  if (sheet === 'Vendor DB') return ['code', 'vendor_name', 'holder_name', 'service', 'status', 'zm', 'vm', 'email', 'gst_no'].map(c => [aiHum(c), c, false]);   // vendor master: results only into quick columns
  if (sheet === 'Vendors') return ['code', 'name', 'zone', 'zm', 'vc', 'contact'].map(c => [c === 'code' ? 'Vendor Code' : c === 'name' ? 'Vendor Name' : c === 'contact' ? 'Contact' : c === 'vc' ? 'VC' : aiHum(c), c, false]);
  if (sheet === 'PM / RM / AM DB') return [['Name', 'name', false], ['Role', 'role', false], ['Contact', 'contact', false], ['Email', 'email', false], ['Status', 'status', false], ['Vendor Code', 'vendor_code', false], ['Emp ID', 'id', false]];
  if (D.pe) return aiPeCols(D.pe);
  if (sheet === 'Device master') return [['Center Code', 'center_code', false], ['Center Name', '_cname', false], ['City', '_city', false], ['State', '_state', false], ['Exam Date', 'exam_date', false], ['Shift', 'shift', false],
    ['Reason', 'reason', true], ['AM / RM Remark', 'amrm_remark', true], ['PM Remark', 'pm_remark', true], ['Remarks', 'remarks', true]];
  return [];
}
/* every column a sheet can have, for choosing the number column of an agent: all exams, not only the one open at the top */
function aiSheetAllCols(sheet) {
  if (AI_DBS[sheet]) return aiDbCols(sheet).map(x => x[0]);
  const ps = (db.projects || []).filter(p => p.status !== 'Archived').slice(0, 25), t0 = S.otab, p0 = S.pid, s0 = S.svc, num = new Set(), all = new Set();
  try { ps.forEach(p => { S.otab = sheet; S.pid = p.code; S.svc = (p.services || [])[0] || 'Biometric';
    try { const cols = opCols(p, cmapOf(p)); aiNumberCols(cols).forEach(([k]) => num.add(k[0])); cols.forEach(k => { if (k[0]) all.add(k[0]); }); } catch (e) { } }); }
  finally { S.otab = t0; S.pid = p0; S.svc = s0; }
  return [...num, ...[...all].filter(l => !num.has(l))];   // number columns first, then every other column
}
/* the rows of one project (Vendor DB: all vendors) as the AI Calling page uses them */
async function aiDbRows(sheet, p, svc) {
  const D = AI_DBS[sheet]; if (D.svcFixed) svc = D.svcFixed;
  if (D.pe) return aiPeRows(D.pe, p, svc);
  const cols = aiDbCols(sheet);
  const page = async (t, f) => { const out = []; for (let i = 0; ; i += 1000) { let q = sb.from(t).select('*'); q = f(q); const { data, error } = await q.range(i, i + 999); if (error) throw new Error(error.message); out.push(...(data || [])); if (!data || data.length < 1000) break; } return out; };
  const flt = q => { if (D.proj) q = q.eq(D.proj, p.code); if (D.svc) q = q.eq('service', svc); return q; };
  let rows = await page(D.table, flt);
  if (D.notes) { const N = await page(D.notes, q => q.eq('project_id', p.code)), key = r => [r.project_id, String(r.exam_date).slice(0, 10), r.shift, r.center_code].join('|'), nm = new Map(N.map(n => [key(n), n]));
    const C = new Map(centersOf(p, 'Biometric').map(c => [String(c.code), c]));
    rows = rows.map(r => { const n = nm.get(key(r)) || {}, c = C.get(String(r.center_code)) || {}; return { ...r, exam_date: String(r.exam_date).slice(0, 10), reason: n.reason, amrm_remark: n.amrm_remark, pm_remark: n.pm_remark, remarks: n.remarks, _cname: c.name, _city: c.city, _state: c.state }; }); }
  const extraKeys = new Set(); rows.forEach(r => { if (r.extra && typeof r.extra === 'object') Object.keys(r.extra).forEach(k => { const v = r.extra[k]; if (v !== null && typeof v !== 'object') extraKeys.add(k); }); if (r.d && typeof r.d === 'object') Object.keys(r.d).forEach(k => extraKeys.add('d.' + k)); });
  const ex = [...extraKeys].sort().map(k => k.startsWith('d.') ? [aiHum(k), k, false] : [aiHum('extra.' + k), 'extra.' + k, /^cx_[a-z0-9_]+$/.test(k)]);
  const C = [...cols, ...ex.filter(x => !cols.some(c => c[0] === x[0]))], labels = C.map(x => x[0]);
  const get = (r, c) => c.startsWith('extra.') ? (r.extra || {})[c.slice(6)] : c.startsWith('d.') ? (r.d || {})[c.slice(2)] : r[c];
  const R = rows.map(r => { const v = {}; C.forEach(([l, c]) => { const x = get(r, c); v[l] = x === null || x === undefined ? '' : String(x).trim(); });
    const pk = Object.fromEntries(D.pk.map(k => [k, k === 'exam_date' ? String(r[k]).slice(0, 10) : r[k]]));
    return { r: { k: D.pk.map(k => pk[k]).join('|'), pk, name: '' }, v, d: {}, date: r.exam_date ? String(r.exam_date).slice(0, 10) : '' }; });
  return { labels, R, colMap: Object.fromEntries(C.map(([l, c]) => [l, c])) };
}
/* the call target of such a row (the server checks the row key against the sheet) */
function aiDbTarget(sheet, p, svc, row, number, name) {
  const pk = row.r.pk, cc = pk.center_code || '', c = p && cc ? (centersOf(p, sheet === 'Device master' ? 'Biometric' : svc).find(x => String(x.code) === String(cc)) || {}) : {};
  return { project_id: p ? p.code : '', center_code: cc, number, name: name || '', shift: 1, guard: false, pk,
    vars: { ...aiProjVars(p, svc), center_name: c.name || row.v['Center Name'] || '', city: c.city || row.v['City'] || '', state: c.state || row.v['State'] || '', project_name: p ? projTitle(p) : '', exam: p ? (p.exam || p.name || '') : '',
      service: svc || '', center_address: c.addr || '', exam_date: pk.exam_date || '', vendor_code: row.v['Vendor Code'] || row.v['VC Code'] || '' } };
}

/* ---- [41] Process Excellence sheets: rows and columns as the PE screen builds them (typed columns can take a call result) ---- */
function aiPeWith(p, svc, sheet, fn) {
  const k = { pc: PE.pc, svc: PE.svc, sheet: PE.sheet }; PE.pc = p.code; PE.svc = svc; PE.sheet = sheet;
  try { return typeof peWith === 'function' ? peWith(svc, fn) : fn(); } finally { PE.pc = k.pc; PE.svc = k.svc; PE.sheet = k.sheet; }
}
const aiPeKinds = (sheet, svc) => ((((typeof PE !== 'undefined' && PE.cat) || {})[sheet] || {})[svc] || {}).kinds || {};
function aiPeCols(sheet, p, svc) {
  if (typeof peSheet !== 'function') return [];
  p = p || getP(S.pid) || (db.projects || []).find(x => x.status !== 'Archived' && (x.services || []).length); if (!p) return [];
  svc = svc || ((p.services || []).includes(S.svc) ? S.svc : (p.services || [])[0]) || 'Biometric';
  try { return aiPeWith(p, svc, sheet, () => { const def = peSheet(p, svc, sheet), K = aiPeKinds(sheet, svc);
    return def.cols.map(c => { const typed = !(c.t === 'fix' || c.t === 'calc'), e = typed ? (K.input || {})[c.k] : null; return [c.h, e ? e.col : 'pe:' + c.k, !!e]; }); }); }
  catch (e) { return []; }
}
async function aiPeRows(sheet, p, svc) {
  if (typeof peLoad !== 'function' || !p) return { labels: [], R: [], colMap: {} };
  await peCat(); await peLoad(p.code, svc);
  for (let i = 0; i < 60 && !PE.loaded[p.code + '|' + svc]; i++) await new Promise(r => setTimeout(r, 250));   // loading already started elsewhere
  return aiPeWith(p, svc, sheet, () => {
    const def = peSheet(p, svc, sheet), cols = def.cols, C = aiPeCols(sheet, p, svc), labels = cols.map(c => c.h);
    const R = def.rows.filter(r => r.key !== '_set').map(r => { const v = {}; cols.forEach(c => { let x = ''; try { x = peCell(def, r, c); } catch (e) { } v[c.h] = x === null || x === undefined ? '' : String(x).trim(); });
      return { r: { k: r.key, pk: { project_code: p.code, service: svc, row_key: r.key }, name: '' }, v, d: {}, date: '' }; });
    return { labels, R, colMap: Object.fromEntries(C.map(([l, c]) => [l, c])) };
  });
}
/* ---- [41] project details a type of call can be told (and the service) ---- */
const AI_PROJ_VARS = [['{{project_name}}', 'Project name'], ['{{exam}}', 'Exam name'], ['{{project_code}}', 'Project code'], ['{{project_service_code}}', 'Project code of the service (…/BIOMETRIC/…)'],
  ['{{client}}', 'Client'], ['{{exam_dates}}', 'All exam dates'], ['{{first_exam_date}}', 'First exam date'], ['{{last_exam_date}}', 'Last exam date'], ['{{shift_count}}', 'Number of shifts'],
  ['{{pm_name}}', 'Project Manager'], ['{{pm_mobile}}', 'Project Manager mobile'], ['{{service_name}}', 'Service (Biometric / Frisking / CSO)']];
function aiProjVars(p, sv) {
  if (!p || !p.code) return {}; const ds = typeof projDates === 'function' ? projDates(p) : [], dmy = d => d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().map(x => String(+x)).join('/') : d || '';
  const pms = (p.pm || []).map(id => (db.employees || []).find(e => String(e.id) === String(id))).filter(Boolean);
  return { project_code: p.code, project_service_code: (typeof pcodeOf === 'function' && pcodeOf(p, sv)) || p.code, client: p.client || '', project_name: projTitle(p), exam: p.exam || p.name || '',
    exam_dates: ds.map(dmy).join(', '), first_exam_date: dmy(ds[0]), last_exam_date: dmy(ds[ds.length - 1]), shift_count: String(p.shifts || p.shift_count || ''),
    pm_name: pms.map(e => e.name).join(', '), pm_mobile: (pms.map(e => String(e.contact || '').replace(/\D/g, '').slice(-10)).find(x => x.length === 10)) || '', service_name: sv || '' };
}

/* ---- [42] "Ask at call time": the agent's marked variables, shown filled when calling; what is typed replaces the set-up value for that call ---- */
let BULK_ASK = {};
function aiAskSrc(agent, n) {
  const t = String(((agent && agent.variables) || {})[n] ?? ''), sh = agSheet(agent), cols = sh ? (aiSheetAllCols(sh) || []) : [];
  const co = aiColOpts(cols).find(x => x[0] === t), col = co && co[1], pv = AI_PROJ_VARS.find(x => x[0] === t), ov = VAR_SRC.find(x => x[0] === t);
  return { t, fixed: t !== '' && !/\{\{/.test(t), label: col || (pv && pv[1]) || (ov && ov[1]) || (t ? t.replace(/[{}]/g, '') : 'empty'), proj: !!pv };
}
const aiFillT = (t, v) => String(t).replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, k) => v && v[k] !== undefined && v[k] !== null ? String(v[k]) : '');
/* vars: the values to fill with (one call: that row; many rows: only project details are filled, a column stays each row's own) */
function aiAskHtml(agent, vars, many, store) {
  const A = (agent && agent.ask) || []; if (!A.length) return '';
  return `<div class="aiaskbox">${A.map(n => { const s = aiAskSrc(agent, n), keep = store && store[n] !== undefined;
    const v = keep ? store[n] : s.fixed ? s.t : (!many || s.proj) && vars ? aiFillT(s.t, vars) : '';
    const ph = s.fixed ? '' : many && !s.proj ? 'empty = each row\'s own ' + s.label : 'empty = ' + s.label;
    return `<label class="aiaskr"><b>${esc(n)}</b><input class="aiask" data-n="${esc(n)}" value="${esc(v)}" placeholder="${esc(ph)}" ${store ? `oninput="AIM.ask[this.dataset.n]=this.value"` : ''}><small class="muted">set up: ${esc(s.fixed ? 'fixed text' : s.label)}</small></label>`; }).join('')}</div>`;
}
function aiAskRead() { const o = {}; document.querySelectorAll('#mb .aiask').forEach(i => {   /* the open window's form only */ if (i.value.trim()) o[i.dataset.n] = i.value.trim(); }); return o; }
function aimAskBox(o) {
  const a = o && o.agent; if (!a || !(a.ask || []).length) return ''; AIM.ask = AIM.ask || {};
  const one = AIM.proj.size === 1 && !AIM.proj.has(AIM_VEN) ? getP([...AIM.proj][0]) : null;
  return `<div class="card"><h3>Values for this call</h3><p class="muted" style="margin-top:0;font-size:12.5px">Filled from the set-up of <b>${esc(a.name)}</b>; change any of them for this send. Empty = the set-up value (a column: each row's own).</p>
    ${aiAskHtml(a, one ? aiProjVars(one, AIM.svc) : null, true, AIM.ask)}</div>`;
}
const aimAsk = a => { const o = {}; Object.entries(AIM.ask || {}).forEach(([k, v]) => { if (String(v).trim() && (a && a.ask || []).includes(k)) o[k] = String(v).trim(); });
  (a && a.ask || []).forEach(k => { if (!(k in (AIM.ask || {}))) { const s = aiAskSrc(a, k); if (s.fixed) o[k] = s.t; } }); return o; };
