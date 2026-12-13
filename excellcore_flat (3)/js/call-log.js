/* [31] CALL LOG - every call (AI and click to call) with its project, service, sheet, center and call type: search, filters, export */
/* =====================================================================
   Reads call_jobs on the server, page by page (100 rows), so it stays fast however many calls there are.
   Who sees what is decided by the database (supabase/sql_021-028_speed_calling.sql (part 028)): Super Admin / Admin all calls, a Project Manager the calls
   of their projects, an RM / AM the calls of their own centers, everyone the calls they placed.
   ===================================================================== */
const CL = { f: null, page: 0, rows: null, total: null, err: '', busy: false, sum: null, open: null };
const CL_PAGE = 100;
const CL_STATUS = [['queued', 'Queued'], ['sent', 'Sent / ringing'], ['completed', 'Completed'], ['failed', 'Failed']];
const CL_TYPES = ['Duty confirmation', 'SeQRView onboarding info', 'Exam day ETA', 'Principal confirmation', 'ACH exam readiness', 'Exam day call', 'Mock call', 'TV data download call', 'Click to call', 'Test call', 'AI call'];
const clDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const clIso = (d) => { const x = new Date(d), z = n => String(n).padStart(2, '0'); return `${x.getFullYear()}-${z(x.getMonth() + 1)}-${z(x.getDate())}`; };
function clDefaults() { return { from: clIso(Date.now() - 6 * 864e5), to: clIso(Date.now()), project: S.pid || '', service: '', sheet: '', type: '', kind: '', status: '', provider: '', by: '', center: '', q: '', result: '' }; }

/* the filters as a database query (the same for the list, the counts and the export) */
function clQuery(cols, opt) {
  const f = CL.f; let q = sb.from('call_jobs').select(cols, opt);
  if (f.from) q = q.gte('created_at', clDay(f.from).toISOString());
  if (f.to) q = q.lt('created_at', new Date(clDay(f.to).getTime() + 864e5).toISOString());
  if (f.project) q = q.eq('project_id', f.project);
  if (f.service) q = q.eq('service', f.service);
  if (f.sheet) q = q.eq('sheet', f.sheet);
  if (f.type) q = q.eq('call_type', f.type);
  if (f.kind) q = f.kind === 'click' ? q.eq('kind', 'click') : q.neq('kind', 'click');
  if (f.status) q = q.eq('status', f.status);
  if (f.provider) q = q.eq('provider_name', f.provider);
  if (f.by) q = q.ilike('created_by_name', '%' + f.by + '%');
  if (f.center) q = q.ilike('center_code', '%' + f.center + '%');
  if (f.result) q = q.ilike('result->>status', '%' + f.result + '%');
  const s = String(f.q || '').trim().replace(/[,()%*]/g, ' ').trim();
  if (s) { const d = s.replace(/\D/g, ''); q = q.or([`name.ilike.*${s}*`, `center_code.ilike.*${s}*`, `created_by_name.ilike.*${s}*`, `error.ilike.*${s}*`, ...(d.length >= 4 ? [`number.ilike.*${d.slice(-10)}*`] : [])].join(',')); }
  return q;
}
const CL_COLS = 'id,created_at,call_type,project_id,service,sheet,center_code,number,name,provider_name,kind,created_by_name,status,result,error,completed_at';

async function clLoad() {
  if (CL.busy) return; CL.busy = true; CL.err = '';
  try {
    const { data, error, count } = await clQuery(CL_COLS, { count: 'exact' }).order('created_at', { ascending: false }).range(CL.page * CL_PAGE, CL.page * CL_PAGE + CL_PAGE - 1);
    if (error) throw error;
    CL.rows = data || []; CL.total = count ?? CL.rows.length;
    // counts per status for the same filters (small "head" queries: no rows are downloaded)
    const st = await Promise.all(CL_STATUS.map(([s]) => clQuery('id', { count: 'exact', head: true }).eq('status', s)));
    CL.sum = Object.fromEntries(CL_STATUS.map(([s], i) => [s, st[i].count ?? 0]));
  } catch (e) { CL.err = /call_type/.test(e.message || '') ? 'Run supabase/sql_021-028_speed_calling.sql (part 028) first (' + e.message + ').' : (e.message || String(e)); CL.rows = []; CL.total = 0; }
  finally { CL.busy = false; if (S.view === 'calllog') render(); }
}

const clProj = (code) => { const p = (db.projects || []).find(x => x.code === code); return p ? (p.exam || p.name || code) : (code || ''); };
const clWhen = (t) => t ? new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const clDur = (r) => { const s = r.result && r.result.raw; const d = s && (s.duration_seconds ?? s.conversation_duration ?? s.duration ?? (s.telephony_data && s.telephony_data.duration)); return d ? Math.round(+d) + ' s' : ''; };
const clRes = (r) => r.result ? [r.result.status, r.result.answer, r.result.confirmation].filter(Boolean).join(' | ') : '';
const clRec = (r) => { const x = r.result && r.result.recording; if (!x) return ''; return /^https?:\/\//.test(x) ? `<a href="${esc(x)}" target="_blank" rel="noopener">Recording</a>` : `<button class="btn ghost sm" onclick="event.stopPropagation();aiPlayRec('${esc(r.id)}')">Play</button>`; };

function vCallLog() {
  if (!CL.f) { CL.f = clDefaults(); CL.page = 0; CL.rows = null; }
  if (CL.rows === null && !CL.busy) clLoad();
  const f = CL.f, opt = (list, cur, all) => `<option value="">${all}</option>` + list.map(x => { const [v, l] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`; }).join('');
  const provs = [...new Set([...(CPV.list || []).map(x => x.name), ...(CL.rows || []).map(r => r.provider_name)].filter(Boolean))].sort();
  const types = [...new Set([...CL_TYPES, ...(CL.rows || []).map(r => r.call_type)].filter(Boolean))];
  const inp = (k, ph, w = 150, type = 'text') => `<input type="${type}" value="${esc(f[k] || '')}" placeholder="${esc(ph)}" style="width:${w}px" onchange="CL.f.${k}=this.value;clGo()" ${type === 'text' ? `onkeydown="if(event.key==='Enter'){CL.f.${k}=this.value;clGo()}"` : ''}>`;
  const sel = (k, list, all, w = 160) => `<select style="width:${w}px" onchange="CL.f.${k}=this.value;clGo()">${opt(list, f[k], all)}</select>`;
  const filters = `<div class="card"><div class="row" style="flex-wrap:wrap;gap:8px;align-items:center">
    <label class="muted">From</label>${inp('from', '', 140, 'date')}<label class="muted">To</label>${inp('to', '', 140, 'date')}
    ${sel('project', (db.projects || []).map(p => [p.code, p.exam || p.name || p.code]), 'All projects', 220)}
    ${sel('service', ['Biometric', 'Frisking', 'CSO'], 'All services', 130)}
    ${sel('sheet', ['Operator Calling', 'Mock Calling', 'TV Data Download Calling', 'Exam day Calling', 'Test call'], 'All sheets', 170)}
    ${sel('type', types, 'All call types', 190)}
    ${sel('kind', [['ai', 'AI calls'], ['click', 'Click to call']], 'AI + click to call', 150)}
    ${sel('status', CL_STATUS, 'All statuses', 140)}
    ${sel('provider', provs, 'All providers', 170)}
    ${inp('result', 'Result (e.g. Going)', 150)}${inp('center', 'Center code', 110)}${inp('by', 'Placed by', 130)}
    ${inp('q', 'Search number / name / center / error', 260)}
    <button class="btn ghost" onclick="CL.f=clDefaults();clGo()">Clear filters</button>
    <button class="btn ghost" onclick="clGo()">Refresh</button>
    <button class="btn or" onclick="clExport()">Export to Excel</button></div></div>`;
  const sum = CL.sum ? `<div class="row" style="gap:8px;margin:6px 0 10px"><span class="pill">Total: <b>${(CL.total || 0).toLocaleString('en-IN')}</b></span>${CL_STATUS.map(([s, l]) => `<span class="pill" style="cursor:pointer" onclick="CL.f.status='${s}';clGo()">${esc(l)}: <b>${(CL.sum[s] || 0).toLocaleString('en-IN')}</b></span>`).join('')}</div>` : '';
  let body;
  if (CL.err) body = `<div class="empty">Could not load calls: ${esc(CL.err)}</div>`;
  else if (CL.rows === null || (CL.busy && !CL.rows.length)) body = '<div class="empty">Loading calls...</div>';
  else if (!CL.rows.length) body = '<div class="empty">No calls match these filters.</div>';
  else {
    const pages = Math.max(1, Math.ceil((CL.total || 0) / CL_PAGE));
    body = `<div class="tw"><table><thead><tr>${['When', 'Call type', 'Project', 'Service', 'Sheet', 'Center', 'Number', 'Name', 'Provider', 'Placed by', 'Status', 'Result', 'Duration', 'Recording', 'Error'].map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${CL.rows.map(r => `<tr style="cursor:pointer" onclick="clShow('${esc(r.id)}')">
      <td>${esc(clWhen(r.created_at))}</td><td>${esc(r.call_type || '')}</td><td>${esc(clProj(r.project_id))}</td><td>${esc(r.service || '')}</td><td>${esc(r.sheet || '')}</td><td>${esc(r.center_code || '')}</td>
      <td>${esc(r.number || '')}</td><td>${esc(r.name || '')}</td><td>${esc(r.provider_name || '')}</td><td>${esc(r.created_by_name || '')}</td>
      <td><span class="tag ${r.status === 'failed' ? 'red' : r.status === 'completed' ? 'green' : ''}">${esc(r.status)}</span></td><td>${esc(clRes(r))}</td><td>${esc(clDur(r))}</td><td>${clRec(r)}</td><td>${esc(r.error || '')}</td></tr>`).join('')}</tbody></table></div>
      <div class="row" style="justify-content:space-between;margin-top:8px"><span class="muted">Rows ${(CL.page * CL_PAGE + 1).toLocaleString('en-IN')}–${Math.min((CL.page + 1) * CL_PAGE, CL.total).toLocaleString('en-IN')} of ${(CL.total || 0).toLocaleString('en-IN')}. Click a row for its details.</span>
      <span><button class="btn ghost" ${CL.page ? '' : 'disabled'} onclick="CL.page--;CL.rows=null;render()">Previous</button> Page ${CL.page + 1} of ${pages} <button class="btn ghost" ${CL.page + 1 < pages ? '' : 'disabled'} onclick="CL.page++;CL.rows=null;render()">Next</button></span></div>`;
  }
  return `<h2>Call log</h2><p class="muted">Every AI call and click to call, with the project, service, sheet, center and call type it belongs to. Kept for tracking; you see the calls of your own projects / centers.</p>${filters}${sum}<div class="card">${body}</div>`;
}
function clGo() { CL.page = 0; CL.rows = null; render(); }

async function clShow(id) {
  const { data: r, error } = await sb.from('call_jobs').select('*').eq('id', id).maybeSingle();
  if (error || !r) return toast('Could not open the call: ' + (error ? error.message : 'not found'), true);
  const row = (k, v) => v === undefined || v === null || v === '' ? '' : `<tr><td>${esc(k)}</td><td>${typeof v === 'object' ? `<pre style="white-space:pre-wrap;max-height:260px;overflow:auto;margin:0">${esc(JSON.stringify(v, null, 2))}</pre>` : esc(String(v))}</td></tr>`;
  const pk = r.row_pk || {};
  openModal('Call details', `<table class="qa">${row('When', clWhen(r.created_at))}${row('Call type', r.call_type)}${row('Project', clProj(r.project_id) + (r.project_id ? ' (' + r.project_id + ')' : ''))}${row('Service', r.service)}${row('Sheet', r.sheet)}
    ${row('Center', r.center_code)}${row('Exam date', pk.exam_date)}${row('OP no.', pk.op_no)}${row('Number', r.number)}${row('Name', r.name)}${row('Provider', r.provider_name + (r.kind === 'click' ? ' (click to call)' : ' (AI)'))}
    ${row('Placed by', [r.created_by_name, r.created_by_email].filter(Boolean).join(' - '))}${row('Status', r.status)}${row('Result', clRes(r))}${row('Duration', clDur(r))}${row('Error', r.error)}
    ${row('Sent at', clWhen(r.sent_at))}${row('Finished at', clWhen(r.completed_at))}${row('Provider call ID', r.provider_call_id)}${row('Our call reference', r.id)}
    ${ROLE === 'Super Admin' ? row('Provider result (raw)', r.result && r.result.raw) + row('Sent to provider', r.request) + row('Provider reply', r.response) : ''}</table>
    ${clRec(r) ? '<p>' + clRec(r) + '</p>' : ''}`, `<button class="btn" onclick="closeModal()">Close</button>`, true);
}

/* Export: every call that matches the filters (up to 50,000), read 1,000 at a time */
async function clExport() {
  const all = [], MAX = 50000; toast('Preparing the export...');
  try {
    for (let i = 0; i < MAX; i += 1000) {
      const { data, error } = await clQuery(CL_COLS + ',row_pk,provider_call_id,created_by_email,sent_at', {}).order('created_at', { ascending: false }).range(i, i + 999);
      if (error) throw error; all.push(...(data || [])); if (!data || data.length < 1000) break;
    }
  } catch (e) { return toast('Export failed: ' + (e.message || e), true); }
  if (!all.length) return toast('No calls match these filters.', true);
  const aoa = [['When', 'Call type', 'Project code', 'Project', 'Service', 'Sheet', 'Center code', 'Exam date', 'OP no.', 'Number', 'Name', 'Provider', 'AI / Click to call', 'Placed by', 'Placed by email', 'Status', 'Result', 'Answer', 'Confirmation', 'Duration (s)', 'Recording', 'Error', 'Sent at', 'Finished at', 'Provider call ID', 'Our call reference']];
  all.forEach(r => { const pk = r.row_pk || {}, res = r.result || {}, rec = res.recording || '';
    aoa.push([clWhen(r.created_at), r.call_type || '', r.project_id || '', clProj(r.project_id), r.service || '', r.sheet || '', r.center_code || '', pk.exam_date || '', pk.op_no ?? '', r.number || '', r.name || '',
      r.provider_name || '', r.kind === 'click' ? 'Click to call' : 'AI', r.created_by_name || '', r.created_by_email || '', r.status || '', res.status || '', res.answer || '', res.confirmation || '',
      clDur(r).replace(' s', ''), /^https?:/.test(rec) ? rec : (rec ? 'in portal (Play)' : ''), r.error || '', clWhen(r.sent_at), clWhen(r.completed_at), r.provider_call_id || '', r.id]); });
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Calls');
  XLSX.writeFile(wb, `Call_log_${CL.f.from || 'all'}_to_${CL.f.to || 'today'}.xlsx`);
  toast(`${all.length.toLocaleString('en-IN')} calls exported` + (all.length >= MAX ? ' (the first 50,000; narrow the filters for the rest)' : '') + '.');
}
