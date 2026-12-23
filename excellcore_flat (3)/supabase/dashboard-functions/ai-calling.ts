// ExcellCore server function "ai-calling" - ONE FILE, for pasting in the Supabase website (Edge Functions → Deploy a new function → Via Editor).
// Same code as supabase/functions/ai-calling/index.ts and its _shared files.
import { createClient } from 'npm:@supabase/supabase-js@2';
// ===== from _shared/ai-calling-core.ts =====
// ExcellCore AI calling: the logic shared by the two server functions (ai-calling and ai-calling-webhook).
// Kept free of Supabase and Deno so it can be tested on its own: the database and the network are passed in (ctx.db, ctx.fetch).
//
// Provider settings (call_providers.config), all set by a Super Admin in the portal:
//   send:    { url, method, headers, mode: 'single' | 'batch', batch_size, body, item, call_id_path, ok_path }
//            body / item / headers / url are templates: any "{{name}}" is filled per call (see VARIABLES).
//            single: one request per number, body filled with that call's values.
//            batch:  one request per batch_size numbers; body holds "{{calls}}", which becomes the list of filled "item" templates.
//            call_id_path: where the provider's call id is in the reply ("data.call_id"; batch: "data.calls[].id", in the order sent).
//   format:  { url, method, headers, body }   "Fetch format": what the provider says it needs (shown to the Super Admin).
//   webhook: { items_path, ref_path, call_id_path, number_path, status_path, recording_path, answer_path, confirmation_path, status_map, done_statuses }
//            where each result is in the provider's webhook message; status_map turns the provider's words into ours.

export const VARIABLES = ['number', 'number_e164', 'name', 'center_code', 'center_name', 'city', 'state', 'project_id', 'project_name', 'exam',
  'service', 'sheet', 'exam_date', 'shift', 'op_no', 'call_ref', 'callback_url', 'agent_number', 'agent_name', 'secret', 'calls'];

// Where the results of a call are written, per sheet (the fixed AI columns)
// calling: the sheet's own calling status column, also filled when the provider's webhook settings say so (copy_to_calling_status)
// numberCol: the row's operator number; a result for a call to that number is only written while the row still has that number
export const SHEETS: Record<string, { table: string; pk: string[]; status: string; recording: string; answer?: string | string[]; confirmation?: string; calling?: string; numberCol?: string;
  upsert?: boolean; noCenter?: boolean; noProject?: boolean; writable?: string[]; blocked?: string[]; noExtra?: boolean; noPid?: boolean }> = {
  'Operator Calling': { table: 'operator_calling', pk: ['project_code', 'service', 'center_code', 'exam_date', 'op_no'], status: 'ai_calling_status', recording: 'recording_url', answer: 'ai_calling', calling: 'biometric_calling_status', numberCol: 'biometric_operator_number' },
  'Exam day Calling': { table: 'exam_day_calling', pk: ['project_code', 'service', 'center_code', 'exam_date'], status: 'ai_eta_status', recording: 'ai_eta_url', answer: ['ai_eta_ae1', 'ai_eta_ae2'], confirmation: 'ai_principal_confirmation' },
  'Mock Calling': { table: 'mock_calling', pk: ['project_code', 'service', 'center_code'], status: 'ai_calling_status', recording: 'recording_url' },
  'TV Data Download Calling': { table: 'tv_data_download_calling', pk: ['project_code', 'service', 'center_code'], status: 'ai_calling_status', recording: 'recording_url' },
  /* [39] more sheets: an agent's result goes only to the columns chosen for it (Agents → Output → columns); no fixed status column.
     OP List (also the CSO List: service CSO) / Guard List: one row per state + city group; Center List: the center list of a service;
     Vendor DB: the vendor master (no project); Device master: the AM / RM / PM notes of a center, exam date and shift. */
  'OP List': { table: 'op_list', pk: ['project_code', 'service', 'group_key'], status: '', recording: '', upsert: true, noCenter: true, blocked: ['state', 'city', 'vendor_code'] },
  'Guard List': { table: 'guard_list', pk: ['project_code', 'service', 'group_key'], status: '', recording: '', upsert: true, noCenter: true, blocked: ['state', 'city', 'vendor_code'] },
  // center details, VC code and ZM (allocation) are never overwritten by a call result: contact columns and quick columns only
  'Center List': { table: 'centers', pk: ['project_code', 'service', 'center_code'], status: '', recording: '', upsert: false,
    writable: ['contact', 'vendor_contact', 'city_head', 'city_head_address', 'verification_stamp', 'stand', 'queue_manager'] },
  // the vendor master (status = Active / Inactive, names, GST): quick columns only
  'Vendor DB': { table: 'vc_master', pk: ['code'], status: '', recording: '', upsert: false, noCenter: true, noProject: true, writable: [] },
  'Device master': { table: 'device_master_notes', pk: ['project_id', 'exam_date', 'shift', 'center_code'], status: '', recording: '', upsert: true,
    writable: ['reason', 'amrm_remark', 'pm_remark', 'remarks'], noExtra: true },
  // [41] every other sheet of the portal
  'CSO List': { table: 'op_list', pk: ['project_code', 'service', 'group_key'], status: '', recording: '', upsert: true, noCenter: true, blocked: ['state', 'city', 'vendor_code'] },
  'Vendors': { table: 'vendors', pk: ['code'], status: '', recording: '', upsert: false, noCenter: true, noProject: true, writable: [] },
  'PM / RM / AM DB': { table: 'employees', pk: ['id'], status: '', recording: '', upsert: false, noCenter: true, noProject: true, writable: [] },
  ...Object.fromEntries(([['ACH Audit', 'pe_ach_audit'], ['RM & AM Audit', 'pe_rm_am_audit'], ['Selfie Audit', 'pe_selfie_audit'], ['Reporting Time', 'pe_reporting_time'],
    ['Project Stats', 'pe_project_stats_rm'], ['Project Stats (VM)', 'pe_project_stats_vm'], ['Project Stats (AM)', 'pe_project_stats_am'], ['Rating by PM', 'pe_rating_by_pm'],
    ['Final Dashboard', 'pe_final_dashboard_rm'], ['Vendor Score', 'pe_vendor_score'], ['VM Score', 'pe_vm_score'], ['AM Score', 'pe_am_score'], ['PM Score', 'pe_pm_score'],
    ['Escalations', 'pe_escalations']] as [string, string][]).map(([n, t]) => ['PE: ' + n, { table: t, pk: ['project_code', 'service', 'row_key'], status: '', recording: '', upsert: true, noCenter: true, noPid: true,
      blocked: ['project_code_shown', 'service_shown'] }])),
};
export const sheetByTable = (t: string) => Object.values(SHEETS).find((d) => d.table === t);
/* a column a result may be written to: a plain column (or a quick column extra.cx_*), never a key or system column */
export const colOk = (sheetDef: any, col: any) => { const c = String(col || '');
  if (!c || OUT_BLOCKED.has(c) || !/^([a-z][a-z0-9_]*|extra\.cx_[a-z0-9_]+)$/.test(c)) return false;
  if (c.startsWith('extra.')) return !sheetDef?.noExtra;   // a quick column
  if (/^(snapshot_|updated_|created_)/.test(c)) return false;   // who / when columns
  return !(sheetDef?.pk || []).includes(c) && !(sheetDef?.blocked || []).includes(c) && (!sheetDef?.writable || sheetDef.writable.includes(c)); };
export const MAX_BULK = 2000;
const BULK_ROLES = ['Super Admin', 'Admin', 'Project Manager'];
const AI_ROLES = ['Super Admin', 'Admin', 'Project Manager'];   // [37] AI calls only by these; RM / AM keep click to call (their own phone)
const SINGLE_ROLES = ['Super Admin', 'Admin', 'Project Manager', 'RM', 'AM'];

// ---- small helpers ----
export function normMobile(v: unknown): string {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2); else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}
export const mobileOk = (v: unknown) => /^[6-9]\d{9}$/.test(normMobile(v));

// "a.b[0].c" -> one value; "a.b[].c" -> a list (one value per element)
export function getPath(obj: any, path?: string): any {
  if (!path) return undefined;
  // "a.b || c.d": the first place that has a value
  if (String(path).includes('||')) { for (const p of String(path).split('||').map((x) => x.trim()).filter(Boolean)) { const v = getPath(obj, p); if (v !== undefined && v !== null && v !== '') return v; } return undefined; }
  const parts = String(path).replace(/\[(\d*)\]/g, '.[$1]').split('.').filter(Boolean);
  const walk = (o: any, i: number): any => {
    if (i >= parts.length || o === undefined || o === null) return o;
    const p = parts[i];
    if (p === '[]') return Array.isArray(o) ? o.map((x) => walk(x, i + 1)) : undefined;
    const m = /^\[(\d+)\]$/.exec(p);
    return walk(m ? (Array.isArray(o) ? o[+m[1]] : undefined) : o[p], i + 1);
  };
  return walk(obj, 0);
}

// Fill "{{name}}" in a template (object, array or string). A string that is exactly "{{name}}" takes the value as it is
// (so "{{calls}}" becomes a list); anywhere else the value is put in as text. Unknown names become ''.
// "{{name|url}}" puts the value in URL-encoded, for providers that take form fields (From=...&StatusCallback=...)
// fields of the request whose values must all be text (Voice of AI "metadata": a number such as the shift is refused)
export function textMaps(body: any, paths?: string[]) {
  if (!Array.isArray(paths) || !body || typeof body !== 'object') return body;
  for (const p of paths) { const o = getPath(body, p); if (o && typeof o === 'object' && !Array.isArray(o)) for (const k of Object.keys(o)) o[k] = o[k] === undefined || o[k] === null ? '' : typeof o[k] === 'object' ? JSON.stringify(o[k]) : String(o[k]); }
  return body;
}
export function fill(tpl: any, vars: Record<string, any>): any {
  if (typeof tpl === 'string') {
    const whole = /^\{\{\s*([\w.]+)\s*\}\}$/.exec(tpl);
    if (whole) { const v = vars[whole[1]]; return v === undefined || v === null ? '' : v; }
    return tpl.replace(/\{\{\s*([\w.]+)\s*(\|\s*url\s*)?\}\}/g, (_, k, enc) => { const v = vars[k]; const t = v === undefined || v === null ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v)); return enc ? encodeURIComponent(t) : t; });
  }
  if (Array.isArray(tpl)) return tpl.map((x) => fill(x, vars));
  if (tpl && typeof tpl === 'object') return Object.fromEntries(Object.entries(tpl).map(([k, v]) => [fill(k, vars), fill(v, vars)]));
  return tpl;
}
const parseMaybe = (t: string) => { try { return JSON.parse(t); } catch { return t; } };
const clip = (v: any, n = 4000) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s && s.length > n ? s.slice(0, n) + '...' : v; };
const truthy = (v: any) => v !== undefined && v !== null && v !== false && v !== '' && v !== 0 && String(v).toLowerCase() !== 'false';

async function httpCall(fetchFn: typeof fetch, req: { url: string; method?: string; headers?: Record<string, string>; body?: any }) {
  const method = (req.method || 'POST').toUpperCase();
  const headers: Record<string, string> = { ...(req.headers || {}) };
  let body: string | undefined;
  if (method !== 'GET' && req.body !== undefined && req.body !== '') {
    body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (!Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
  }
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetchFn(req.url, { method, headers, body, signal: ctl.signal });
    const text = await r.text();
    return { ok: r.ok, status: r.status, data: parseMaybe(text) };
  } finally { clearTimeout(timer); }
}
const hideSecret = (x: any, secret?: string) => { if (!secret) return x; const s = JSON.stringify(x); return JSON.parse(s.split(secret).join('***')); };

// ---- agents (Vocalis AI): one provider (one key) with several agents, each a type of call with its own agent id, caller number,
// variables and the sheets / number columns it calls from. config.agents = [{ key, name, agent_id, from_number_id, from_label,
// variables, map: { 'Operator Calling': ['*'] | ['Biometric Operator Number', ...] }, active }]
export const agentsOf = (cfg: any) => (Array.isArray(cfg?.agents) ? cfg.agents : []).filter((a: any) => a && a.key && a.agent_id && a.active !== false);
export const agentFor = (cfg: any, key: any) => agentsOf(cfg).find((a: any) => a.key === String(key ?? ''));
export const agentCovers = (a: any, sheet: string, column?: string) => {
  const cols = (a?.map || {})[sheet]; if (!Array.isArray(cols) || !cols.length) return false;
  return cols.includes('*') || !column || cols.includes(column);
};
// the send settings for one agent: its agent id, caller number (none = the account's default) and variables put into the request body
// [agents] the result settings of the agent a call was made with: which output fills the AI status, and answer -> sheet value
// a.result = { status_from: 'auto' | 'outcome:<key>' | 'disposition' | 'status', value_map: { 'not going': 'Denied to work', ... } }
export function agentWebhook(w: any, cfg: any, job: any) {
  const a = agentFor(cfg, job?.targets?.agent), r = a?.result;
  if (!r) return a?.out_cols ? { ...w, out_cols: a.out_cols[job.sheet] || null } : w;
  const vm = Object.fromEntries(Object.entries(r.value_map || {}).filter(([k, v]) => k && v).map(([k, v]) => [String(k).trim().toLowerCase(), v]));
  const from = String(r.status_from || 'auto');
  const status_path = from.startsWith('outcome:') ? 'extracted_data.' + from.slice(8) + ' || disposition || status' : from.startsWith('field:') ? from.slice(6) + ' || status'
    : from === 'disposition' ? 'disposition || status' : from === 'status' ? 'status' : w.status_path;
  return { ...w, status_path, status_map: { ...(w.status_map || {}), ...vm }, auto_outcome: from === 'auto', out_cols: (a.out_cols || {})[job.sheet] || null };
}
// a recording is there: a flag (true) or where it is (a path such as /recordings/x.mp3, read with the key)
const recOk = (v: any) => { const s = String(v ?? '').trim(); return s !== '' && !/^(false|0|no|null|undefined)$/i.test(s); };
const portalUrl = (u: any) => { const s = String(u || '').trim(); if (s.length > 300) return null;
  try { const x = new URL(s); return x.protocol === 'https:' || x.hostname === 'localhost' || x.hostname === '127.0.0.1' ? x.origin + x.pathname : null; } catch { return null; } };
// [agents] output -> columns: never the row's key columns or bookkeeping columns
const OUT_BLOCKED = new Set(['project_code', 'project_id', 'service', 'center_code', 'exam_date', 'op_no', 'id', 'extra', 'created_at', 'updated_at', 'updated_by']);
function outText(field: string, v: any): string {
  if (v === undefined || v === null) return '';
  if (field === 'transcript' && v && Array.isArray(v.turns)) return v.turns.map((t: any) => (t.role || '') + ': ' + (t.text || '')).join('\n').slice(0, 8000);
  return typeof v === 'object' ? str(v) : String(v);
}
export function agentSend(send: any, a: any) {
  if (!a) return send;
  const f = { agent_id: 'agent_id', from: 'from_number_id', variables: 'variables', ...(send.agent_fields || {}) };
  const body = typeof send.body === 'string' ? parseMaybe(send.body) : JSON.parse(JSON.stringify(send.body ?? {}));
  if (!body || typeof body !== 'object') return send;
  body[f.agent_id] = a.agent_id;
  if (a.from_number_id) body[f.from] = a.from_number_id; else delete body[f.from];
  if (a.variables && typeof a.variables === 'object') body[f.variables] = a.variables;
  return { ...send, body };
}

/* [42] variables marked "Ask at call time": the value typed when calling replaces the set-up value, for that send only.
   Plain text (no {{...}}), 300 characters at most; a variable not marked so is never changed. */
export function askClean(a: any, ask: any) {
  const out: Record<string, string> = {}; if (!a || !ask || typeof ask !== 'object' || !Array.isArray(a.ask)) return out;
  for (const k of a.ask) { const x = ask[k]; if (typeof x === 'string' && x.trim() !== '') out[k] = x.replace(/\{\{|\}\}/g, '').trim().slice(0, 300); }
  return out;
}
export function askApply(a: any, ask: Record<string, string>) {
  if (!a || !ask || !Object.keys(ask).length) return a;
  return { ...a, variables: { ...(a.variables || {}), ...ask } };
}

// ---- ai-calling: send calls ----
export async function handleDispatch(body: any, ctx: any) {
  const { user, db } = ctx;
  if (!user || !user.role) return { status: 401, body: { error: 'Sign in first.' } };
  const action = body?.action || 'call';
  if (user.role === 'Schedule' && !['drain', 'poll'].includes(action)) return { status: 403, body: { error: 'The schedule only sends waiting calls and asks for results.' } };

  if (action === 'lookup') {
    // [agents] Super Admin: the provider's own lists with the saved key - agents (with their variables) and caller numbers
    if (user.role !== 'Super Admin') return { status: 403, body: { error: 'Only a Super Admin can do this.' } };
    const prov = body.provider_id ? await db.getProvider(body.provider_id) : null; if (!prov) return { status: 404, body: { error: 'Save the provider (with its key) first.' } };
    const what = String(body.what || ''), url = ((prov.config || {}).lookup || {})[what];
    if (!['agents', 'numbers'].includes(what) || !url) return { status: 400, body: { error: 'This provider has no ' + what + ' list.' } };
    const sec = (await db.getSecret(prov.id)) || {}, vars = { secret: sec.secret || '' }, headers = fill((prov.config.lookup.headers || { Authorization: 'Bearer {{secret}}' }), vars);
    let items: any[] = [], cursor = '', status = 200;
    for (let page = 0; page < 10; page++) {
      const r = await httpCall(ctx.fetch, { url: url + (cursor ? (url.includes('?') ? '&' : '?') + 'cursor=' + encodeURIComponent(cursor) : ''), method: 'GET', headers });
      status = r.status; if (!r.ok) return { status: 200, body: { status: r.status, ok: false, error: hideSecret(r.data, sec.secret) } };
      const d = r.data; items.push(...(Array.isArray(d) ? d : Array.isArray(d?.items) ? d.items : Array.isArray(d?.data) ? d.data : []));
      cursor = (!Array.isArray(d) && d?.next_cursor) ? String(d.next_cursor) : ''; if (!cursor) break;
    }
    return { status: 200, body: { status, ok: true, items: hideSecret(items, sec.secret) } };
  }
  if (action === 'format' || action === 'test') {
    if (user.role !== 'Super Admin') return { status: 403, body: { error: 'Only a Super Admin can do this.' } };
    const prov = body.provider_id ? await db.getProvider(body.provider_id) : null;
    const cfg = body.config || prov?.config || {};   // the form's unsaved settings can be tried before saving
    const sec = (prov ? await db.getSecret(prov.id) : null) || {};
    if (action === 'format') {
      const f = cfg.format || {};
      if (!f.url) return { status: 400, body: { error: 'Set the format address first.' } };
      const vars = { secret: sec.secret || '' };
      const r = await httpCall(ctx.fetch, { url: fill(f.url, vars), method: f.method || 'GET', headers: fill(f.headers || {}, vars), body: fill(f.body, vars) });
      return { status: 200, body: { status: r.status, ok: r.ok, format: hideSecret(r.data, sec.secret) } };
    }
    // test: one call to a number typed by the Super Admin, not tied to any sheet row
    if (!mobileOk(body.number)) return { status: 400, body: { error: 'Enter a valid 10 digit mobile number.' } };
    body = { ...body, action: 'call', sheet: '', targets: [{ number: body.number, name: body.name || 'Test call', vars: body.vars || {} }], test: true, cfg, agent_key: body.agent_key,
             prov: prov || { id: null, name: 'Unsaved provider', kind: body.kind || 'ai', active: true, sheets: [], config: cfg } };
  } else if (action === 'drain') {
    // [Vocalis AI] providers with a calls-per-minute limit (config.send.rate_per_min): send the calls waiting their turn
    if (!SINGLE_ROLES.includes(user.role) && user.role !== 'Schedule') return { status: 403, body: { error: 'Not allowed.' } };
    let sent = 0, left = 0; const errors: string[] = [];
    for (const pid of (await db.queuedProviders()) as string[]) {
      const prov = await db.getProvider(pid), send = prov?.config?.send || {}, rate = +send.rate_per_min || 0; if (!prov || !rate || !prov.active) continue;
      const room = Math.max(0, rate - await db.sentSince(pid, new Date(Date.now() - 60e3).toISOString()));
      const jobs = room ? ((await db.queuedJobs(pid, room)) || []) : [];
      const sec = (await db.getSecret(pid)) || {};
      const ready = jobs.map((j: any) => ({ ...j, _vars: { ...((j.request || {}).pending_vars || {}), secret: sec.secret || '' } })).filter((j: any) => j._vars.number);
      // each waiting call goes out with the agent it was placed with (a removed or switched off agent: the call is not sent)
      const groups = new Map<string, any[]>(); for (const j of ready) { const k = String((j.request || {}).agent_key || '') + '\u0001' + JSON.stringify((j.request || {}).ask || {}); groups.set(k, [...(groups.get(k) || []), j]); }
      for (const [gk, list] of groups) {
        const k = gk.split('\u0001')[0], a0 = k ? agentFor(prov.config, k) : null, a = a0 ? askApply(a0, askClean(a0, (list[0].request || {}).ask)) : null;   // with the values typed when calling
        if (k && !a0) { for (const j of list) await db.updateJob(j.id, { status: 'failed', error: 'The agent of this call was removed or switched off before it was sent' }); continue; }
        const r = await sendJobs(ctx, prov, agentSend(send, a), sec, list);
        sent += r.sent; errors.push(...r.errors);
      } left += Math.max(0, ((await db.queuedJobs(pid, 2000)) || []).length);
    }
    return { status: 200, body: { ok: true, sent, waiting: left, errors: errors.slice(0, 5) } };
  } else if (action === 'poll') {
    // providers without a webhook (config.poll, e.g. Vocalis): ask them about our unfinished calls of the last 24 hours
    if (!SINGLE_ROLES.includes(user.role) && user.role !== 'Schedule') return { status: 403, body: { error: 'Not allowed.' } };
    const open = (await db.openJobs()) || []; let checked = 0, finished = 0; const provs: Record<string, any> = {}, secs: Record<string, any> = {}, perProv: Record<string, number> = {};
    for (const job of open) {
      if (!job.provider_id || !job.provider_call_id) continue;
      const prov = provs[job.provider_id] ??= await db.getProvider(job.provider_id); const poll = prov?.config?.poll; if (!poll?.url) continue;
      // a provider may ask for fewer reads (Vocalis: 120 reads a minute for the whole workspace, no call asked about more often than every 30 s)
      if (poll.min_age_sec && Date.now() - new Date(job.sent_at || job.created_at).getTime() < poll.min_age_sec * 1000) continue;
      if (poll.max_per_run && (perProv[job.provider_id] = (perProv[job.provider_id] || 0) + 1) > poll.max_per_run) continue;
      const sec = secs[job.provider_id] ??= ((await db.getSecret(job.provider_id)) || {});
      const vars = { call_id: job.provider_call_id, call_ref: job.id, secret: sec.secret || '' };
      const r = await httpCall(ctx.fetch, { url: fill(poll.url, vars), method: poll.method || 'GET', headers: fill(poll.headers || {}, vars) });
      checked++; if (!r.ok || !r.data || typeof r.data !== 'object') continue;
      await applyResult(db, agentWebhook(prov.config.webhook || {}, prov.config, job), r.data, job, job.provider_call_id);
      const after = await db.getJob(job.id); if (after?.status === 'completed') finished++;
    }
    return { status: 200, body: { ok: true, open: open.length, checked, finished } };
  } else if (action === 'recording') {
    // a recording the provider only gives with its key (config.recording, e.g. Vocalis): fetched here and passed on as audio
    const job = body.job_id ? await db.getJob(body.job_id) : null; if (!job) return { status: 404, body: { error: 'Call not found.' } };
    if (!['Super Admin', 'Admin', 'Project Manager'].includes(user.role) && job.created_by_id !== user.id) return { status: 403, body: { error: 'Only your own calls.' } };
    const prov = await db.getProvider(job.provider_id), rc = prov?.config?.recording, rid = job.result?.recording;
    if (!rc?.url || !rid) return { status: 404, body: { error: 'No recording for this call.' } };
    if (/^https?:\/\//.test(String(rid))) return { status: 200, body: { url: rid } };
    const sec = (await db.getSecret(prov.id)) || {}, vars = { call_id: job.provider_call_id, recording_id: rid, secret: sec.secret || '' };
    const res = await ctx.fetch(fill(rc.url, vars), { method: 'GET', headers: fill(rc.headers || {}, vars) });
    if (!res.ok) return { status: 502, body: { error: 'The provider did not give the recording (HTTP ' + res.status + ').' } };
    return { status: 200, raw: new Uint8Array(await res.arrayBuffer()), type: res.headers.get('content-type') || 'audio/mpeg' };
  } else if (action !== 'call') return { status: 400, body: { error: 'Unknown action.' } };
  const bulk = !!body.bulk;
  if (!(bulk ? BULK_ROLES : SINGLE_ROLES).includes(user.role)) return { status: 403, body: { error: bulk ? 'Your role cannot send bulk calls.' : 'Your role cannot place calls.' } };
  const prov = body.prov || await db.getProvider(body.provider_id);
  if (!prov) return { status: 404, body: { error: 'Provider not found.' } };
  if (!body.test && !prov.active) return { status: 400, body: { error: prov.name + ' is switched off.' } };
  if (prov.kind !== 'click' && !AI_ROLES.includes(user.role)) return { status: 403, body: { error: 'AI calls are started by the PM, Admin or Super Admin.' } };
  const sheetDef = SHEETS[body.sheet];
  if (!body.test) {
    if (!sheetDef) return { status: 400, body: { error: 'Calls can be placed from Operator Calling, Exam day, Mock and TV Data Download Calling.' } };
    if (!(prov.sheets || []).includes(body.sheet)) return { status: 400, body: { error: prov.name + ' is not set up for ' + body.sheet + '.' } };
  }
  const cfg = body.cfg || prov.config || {};
  // [agents] a provider with agents: the call goes out with the agent chosen for this sheet / number column (checked here, not trusted from the portal)
  let agent: any = null;
  if (agentsOf(cfg).length) {
    // the agent chosen by the caller, only if it is aligned to this sheet / number column; none chosen: the column's first aligned agent
    const col = String(body.column || ''), m = (a: any) => (a.map || {})[body.sheet] || [];
    const chosen = agentFor(cfg, body.agent_key);
    agent = body.test ? chosen
      : chosen && agentCovers(chosen, body.sheet, col || undefined) ? chosen
      : body.agent_key ? null
      : (col && agentsOf(cfg).find((a: any) => m(a).includes(col))) || agentsOf(cfg).find((a: any) => m(a).includes('*')) || null;
    if (!agent) return { status: 400, body: { error: body.test ? 'Choose the agent for the test call.' : (body.agent_key ? 'That agent is not aligned to ' : 'No agent of ' + prov.name + ' is aligned to ') + body.sheet + (col ? ' / ' + col : '') + '.' } };
  }
  const askIn = askClean(agent, body.ask);
  const send = agentSend(cfg.send || {}, askApply(agent, askIn));
  // a request that names an agent field but has no agent in it would be refused by the provider (HTTP 422): stop here with the reason
  if (send.body && typeof send.body === 'object' && 'agent_id' in send.body && !String(send.body.agent_id || '').trim())
    return { status: 400, body: { error: prov.name + ' has no agent yet: Calling providers → ' + prov.name + ' → Agents, choose the Vocalis agent and save.' } };
  if (!send.url) return { status: 400, body: { error: prov.name + ' has no send address yet (Calling providers).' } };
  const targets: any[] = Array.isArray(body.targets) ? body.targets : [];
  if (!targets.length) return { status: 400, body: { error: 'No numbers to call.' } };
  if (targets.length > (bulk ? MAX_BULK : 5)) return { status: 400, body: { error: bulk ? `At most ${MAX_BULK} calls at a time. Narrow the filter.` : 'Too many numbers for a single call.' } };
  if (prov.kind === 'click' && !mobileOk(user.agent_number)) return { status: 400, body: { error: 'Click to call rings your mobile first, but no mobile number was found for your login. Add yourself in the PM / RM / AM DB with your login email and your mobile (Contact), then try again.' } };

  // which rows may this person call? (the database decides, with the person's own login)
  const skipped: any[] = [];
  let allowed = new Set<string>();
  const wide = !!(sheetDef && (sheetDef.noCenter || sheetDef.noProject));   // rows without a center: by project (or none)
  const allowKey = (t: any) => sheetDef?.noProject ? '*' : wide ? t.project_id + '|*' : t.project_id + '|' + t.center_code;
  if (!body.test) {
    if (wide) {
      if (['Super Admin', 'Admin'].includes(user.role)) targets.forEach((t) => allowed.add(allowKey(t)));
      else if (user.role === 'Project Manager' && !sheetDef?.noProject) { const mine = new Set(await db.pmProjects()); targets.forEach((t) => { if (mine.has(t.project_id)) allowed.add(allowKey(t)); }); }
      else if (user.role === 'Project Manager' && sheetDef?.noProject) allowed.add('*');
    } else {
      const pairs = [...new Map(targets.map((t) => [t.project_id + '|' + t.center_code, { p: t.project_id, c: t.center_code }])).values()];
      allowed = new Set((await db.allowedPairs(pairs)).map((x: any) => x.p + '|' + x.c));
    }
  }
  const sec = (prov.id ? await db.getSecret(prov.id) : null) || {};
  const batchId = ctx.uuid(), seen = new Set<string>(), jobs: any[] = [];
  // the kind of call, for the Call log: as the portal names it, or from how it was placed
  const DEFAULT_TYPE: Record<string, string> = { 'Operator Calling': 'Duty confirmation', 'Exam day Calling': 'Exam day call', 'Mock Calling': 'Mock call', 'TV Data Download Calling': 'TV data download call' };
  const callType = String(body.call_type || '').trim().slice(0, 80) || (agent ? String(agent.name || 'AI call').slice(0, 80) + (body.test ? ' (test)' : '') : '') || (body.test ? 'Test call' : prov.kind === 'click' ? 'Click to call' : DEFAULT_TYPE[body.sheet] || 'AI call');
  for (const t of targets) {
    const n = normMobile(t.number);
    if (!mobileOk(n)) { skipped.push({ number: t.number, reason: 'not a valid mobile number' }); continue; }
    if (!body.test) {
      if (!allowed.has(allowKey(t))) { skipped.push({ number: n, reason: wide ? 'not your project' : 'not your center' }); continue; }
      if (!t.pk || sheetDef.pk.some((k) => t.pk[k] === undefined || t.pk[k] === null || t.pk[k] === '')) { skipped.push({ number: n, reason: 'row not identified' }); continue; }
    }
    // [41] a type of call made for one service (Biometric / Frisking / CSO) calls only that service's rows
    const tsv = String(t.pk?.service || t.vars?.service || '');
    if (!body.test && agent && agent.service && agent.service !== 'All' && tsv && tsv !== agent.service) { skipped.push({ number: n, reason: agent.name + ' is for ' + agent.service }); continue; }
    const dupKey = n + '|' + JSON.stringify(t.pk || {});
    if (seen.has(dupKey)) { skipped.push({ number: n, reason: 'same number twice' }); continue; }
    seen.add(dupKey);
    const id = ctx.uuid(), shift = Math.min(2, Math.max(1, +t.shift || 1));
    // click to call (Exotel, Servetel): nothing is written into the sheet. AI Calling Status and Recording URL are for the AI provider (Bolna) only,
    // and after a click to call the caller sets Biometric Calling Status by hand. The call, its result and recording stay in the database (call_jobs, Latest calls).
    /* [39] the agent's own result column (Agents → Output → columns → "AI result"): chosen there, else the sheet's AI status column */
    const oc = agent && agent.out_cols && typeof agent.out_cols === 'object' ? (agent.out_cols[body.sheet] || null) : null;
    const stCol = oc && '__status' in oc ? (colOk(sheetDef, oc.__status) ? String(oc.__status) : null) : (sheetDef?.status || null);
    const targetsCols = sheetDef && prov.kind === 'click' ? {} : sheetDef ? {
      status: stCol, recording: sheetDef.recording || null, confirmation: sheetDef.confirmation || null,
      answer: Array.isArray(sheetDef.answer) ? sheetDef.answer[shift - 1] : (sheetDef.answer || null), calling: null,   /* [37] the AI outcome stays in AI Calling Status; the AM copies it to Biometric Calling Status */
      guard: t.guard && sheetDef.numberCol ? sheetDef.numberCol : null,   // the call went to the row's own operator number
      agent: agent ? agent.key : null,   // [agents] whose output settings read the result
      portal: portalUrl(body.portal),     // ExcellCore's address: the play link written to Recording URL when the recording needs the key
    } : {};
    const vars = {
      ...Object.fromEntries(Object.entries(t.vars || {}).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 500) : v])),   // [40] incl. the sheet's columns ({{col_...}})
      number: n, number_e164: '+91' + n, name: t.name || '', center_code: t.center_code || '', project_id: t.project_id || '',
      service: t.pk?.service || t.vars?.service || '', sheet: body.sheet || '', exam_date: t.pk?.exam_date || t.vars?.exam_date || '', op_no: t.pk?.op_no ?? '',
      shift, call_ref: id, callback_url: ctx.webhookBase(prov.id, sec.webhook_token) + '&ref=' + id,
      agent_number: normMobile(user.agent_number), agent_name: user.name || '', secret: sec.secret || '',
    };
    jobs.push({
      id, batch_id: batchId, provider_id: body.test ? (prov.id || null) : prov.id, provider_name: prov.name, kind: prov.kind,
      created_by_id: user.id, created_by_email: user.email, created_by_name: user.name,
      project_id: t.project_id || null, service: vars.service || null, sheet: body.sheet || (body.test ? 'Test call' : null), center_code: t.center_code || null,
      table_name: sheetDef ? sheetDef.table : null, row_pk: t.pk || null, targets: targetsCols, number: n, name: t.name || null, status: 'queued', _vars: vars,
      call_type: callType,   // shown and filtered in the Call log
    });
  }
  if (!jobs.length) return { status: 200, body: { batch_id: batchId, total: targets.length, sent: 0, failed: 0, skipped, errors: [] } };
  await db.insertJobs(jobs.map(({ _vars, ...j }) => j));

  // [Vocalis AI] a provider with a calls-per-minute limit: what fits now is sent, the rest waits its turn (sent by the 'drain' action:
  // the portal asks every 30 s while calls are waiting, and the optional schedule every minute). The values are kept with the call, without the key.
  const rate = +send.rate_per_min || 0;
  let now = jobs, later: any[] = [];
  if (rate) {
    const room = Math.max(0, rate - (prov.id ? await db.sentSince(prov.id, new Date(Date.now() - 60e3).toISOString()) : 0));
    now = jobs.slice(0, room); later = jobs.slice(room);
    for (const j of later) { const { secret: _s, ...pv } = j._vars; await db.updateJob(j.id, { request: { pending_vars: pv, agent_key: agent ? agent.key : null, ...(Object.keys(askIn).length ? { ask: askIn } : {}) } }); }
  }
  const r = await sendJobs(ctx, prov, send, sec, now);
  return { status: 200, body: { batch_id: batchId, total: targets.length, sent: r.sent, failed: r.failed, skipped, errors: r.errors, waiting: later.length } };
}

/* sends calls (already in call_jobs) to the provider and records each answer */
async function sendJobs(ctx: any, prov: any, send: any, sec: any, jobs: any[]) {
  const { db } = ctx;
  let sent = 0, failed = 0, limited = false; const errors: string[] = [];
  const done = async (j: any, ok: boolean, request: any, response: any, callId: any, err?: string, status?: number) => {
    if (!ok && status === 429 && +send.rate_per_min) { limited = true; return; }   // over the provider's limit: stays waiting, sent on the next turn
    if (ok) sent++; else { failed++; if (err && errors.length < 5) errors.push(err); }
    await db.updateJob(j.id, { status: ok ? 'sent' : 'failed', request: clip(hideSecret(request, sec.secret)), response: clip(response),
      provider_call_id: callId === undefined || callId === null || callId === '' ? null : String(callId), error: ok ? null : (err || null), sent_at: new Date().toISOString() });
  };
  const okOf = (r: any) => r.ok && (!send.ok_path || truthy(getPath(r.data, send.ok_path)));
  const errOf = (r: any) => `HTTP ${r.status}: ${String(typeof r.data === 'string' ? r.data : JSON.stringify(r.data)).slice(0, 200)}`;

  if ((send.mode || 'single') === 'batch') {
    const size = Math.max(1, Math.min(500, +send.batch_size || 50));
    for (let i = 0; i < jobs.length; i += size) {
      const part = jobs.slice(i, i + size), common = { ...part[0]._vars, calls: part.map((j) => fill(send.item ?? {}, j._vars)) };
      const req = { url: fill(send.url, common), method: send.method || 'POST', headers: fill(send.headers || {}, common), body: fill(send.body ?? '{{calls}}', common) };
      try {
        const r = await httpCall(ctx.fetch, req), ok = okOf(r), ids = getPath(r.data, send.call_id_path);
        for (let k = 0; k < part.length; k++) await done(part[k], ok, req, r.data, Array.isArray(ids) ? ids[k] : (part.length === 1 ? ids : undefined), ok ? '' : errOf(r), r.status);
      } catch (e) { for (const j of part) await done(j, false, req, null, null, String((e as Error).message || e)); }
    }
  } else {
    const queue = [...jobs];
    await Promise.all(Array.from({ length: Math.min(+send.rate_per_min ? 2 : 5, queue.length) }, async () => {   // at most 5 requests at a time (2 for rate-limited providers)
      while (queue.length && !limited) {
        const j = queue.shift();
        const req = { url: fill(send.url, j._vars), method: send.method || 'POST', headers: fill(send.headers || {}, j._vars), body: textMaps(fill(send.body ?? {}, j._vars), send.text_maps ?? (send.body && typeof send.body === 'object' && send.body.metadata ? ['metadata'] : undefined)) };   // "metadata": text values
        try { const r = await httpCall(ctx.fetch, req), ok = okOf(r); await done(j, ok, req, r.data, getPath(r.data, send.call_id_path), ok ? '' : errOf(r), r.status); }
        catch (e) { await done(j, false, req, null, null, String((e as Error).message || e)); }
      }
    }));
  }
  return { sent, failed, errors };
}

// ---- ai-calling-webhook: results from the provider ----
export async function handleWebhook(params: { p?: string | null; t?: string | null; ref?: string | null }, payload: any, ctx: any) {
  const { db } = ctx;
  if (!params.p || !params.t) return { status: 401, body: { error: 'missing provider or token' } };
  const prov = await db.getProvider(params.p);
  const sec = prov ? await db.getSecret(prov.id) : null;
  if (!prov || !sec || !sec.webhook_token || !safeEqual(String(params.t), String(sec.webhook_token))) return { status: 401, body: { error: 'not allowed' } };
  const w = (prov.config || {}).webhook || {};
  let items = w.items_path ? getPath(payload, w.items_path) : payload;
  if (!Array.isArray(items)) items = [items];
  const map = w.status_map || {}, doneSt: string[] = (w.done_statuses || []).map((x: string) => String(x).toLowerCase());
  let matched = 0; const unmatched: any[] = [];
  for (const it of items) {
    const any = (spec: string) => { for (const p of String(spec).split('||').map((x) => x.trim()).filter(Boolean)) { const v = getPath(it, p); if (v !== undefined && v !== null && String(v) !== '') return v; } return undefined; };
    const ref = (items.length === 1 && params.ref) || any(w.ref_path || 'call_ref') || getPath(it, 'metadata.call_ref');
    const callId = any(w.call_id_path || 'call_id');
    let job = await db.findJob(prov.id, ref ? String(ref) : null, callId !== undefined && callId !== null ? String(callId) : null);
    // number_path: providers whose webhook carries no call id of ours (Servetel): the latest unfinished call to that number (last 3 hours)
    if (!job && w.number_path && db.findJobByNumber) {
      const nv = String(w.number_path).split('||').map((x: string) => getPath(it, x.trim())).find((v: any) => v !== undefined && v !== null && String(v).trim() !== '');
      const n = normMobile(nv); if (mobileOk(n)) job = await db.findJobByNumber(prov.id, n);
    }
    if (!job) { unmatched.push(ref || callId || null); continue; }
    matched++;
    // refetch (Vocalis AI): the message only says which call changed; the result itself is read from the provider with our key,
    // so the sheet never takes values from the message (whose shape is not documented, and which anyone could post)
    const poll = (prov.config || {}).poll, cid = job.provider_call_id || callId;
    if (w.refetch && poll?.url && cid) {
      const vars = { call_id: String(cid), call_ref: job.id, secret: sec.secret || '' };
      const r = await httpCall(ctx.fetch || fetch, { url: fill(poll.url, vars), method: poll.method || 'GET', headers: fill(poll.headers || {}, vars) });
      if (r.ok && r.data && typeof r.data === 'object') {
        // answers that only the message carries (Voice of AI: data.collectedData - the agent's extractions; data.call.classification) are added
        // to what was read back; nothing the provider gave us itself is replaced
        if (w.merge && typeof w.merge === 'object') {
          const target = w.unwrap ? getPath(r.data, w.unwrap) : r.data;
          if (target && typeof target === 'object') for (const [k, pth] of Object.entries(w.merge)) { const v = getPath(it, String(pth)); if (v !== undefined && v !== null && v !== '' && target[k] === undefined) target[k] = v; }
        }
        await applyResult(db, agentWebhook(w, prov.config, job), r.data, job, cid);
      }
      continue;
    }
    await applyResult(db, agentWebhook(w, prov.config, job), it, job, callId);
  }
  return { status: 200, body: { ok: true, matched, unmatched: unmatched.length } };
}

// One result (a webhook message, or the provider's answer when we ask about a call) written into call_jobs and, if the job says so, the sheet row
async function applyResult(db: any, w: any, it: any, job: any, callId: any) {
  // a provider that wraps its answer ({success, data: {...call}}, Voice of AI): the call itself is the result
  if (w.unwrap) { const u = getPath(it, w.unwrap); if (u && typeof u === 'object' && !Array.isArray(u)) it = u; }
  const map = w.status_map || {}, doneSt: string[] = (w.done_statuses || []).map((x: string) => String(x).toLowerCase());
    // status_path may list places to look, first one with a value wins: "extracted_data.call_outcome || status"
  // "a.**.name": the first field called "name" anywhere under a (whatever category / nesting the provider uses)
  const deep = (o: any, key: string, d = 0): any => { if (!o || typeof o !== 'object' || d > 6) return undefined;
    for (const [k, v] of Object.entries(o)) { if (k.toLowerCase() === key.toLowerCase()) return v; }
    for (const v of Object.values(o)) { const f = deep(v, key, d + 1); if (f !== undefined) return f; } return undefined; };
  const pathVal = (p: string) => { const i = p.indexOf('.**.'); return i < 0 ? getPath(it, p) : deep(getPath(it, p.slice(0, i)), p.slice(i + 4)); };
  const firstOf = (spec: string) => { for (const p of String(spec).split('||').map((x) => x.trim()).filter(Boolean)) { let v = pathVal(p); if (v && typeof v === 'object') v = v.objective ?? v.subjective ?? v.value ?? v.answer; if (v !== undefined && v !== null && String(v).trim() !== '') return v; } return undefined; };
  let raw = firstOf(w.status_path || 'status'); if (raw && typeof raw === 'object') raw = raw.objective ?? raw.subjective;
  const rawKey = String(raw ?? '').trim();
  let status = raw === undefined || raw === null ? '' : String(map[rawKey] ?? map[rawKey.toLowerCase()] ?? rawKey);
  // automatic (any agent, any provider): when the status found is not one of the sheet's calling choices, the first answer the agent
  // gathered that is one (directly, or through the value map) is used - e.g. operator_response "Going" over the wrap-up "user_qualified"
  const choices: string[] = Array.isArray(w.calling_choices) ? w.calling_choices : [];
  if (w.auto_outcome !== false && choices.length && !choices.includes(status)) {
    const lc = choices.map((c) => c.toLowerCase()), vals: string[] = [];
    const walk = (o: any, d = 0) => { if (d > 6 || o == null) return; if (typeof o === 'string') { vals.push(o); return; } if (typeof o === 'object') Object.values(o).forEach((v) => walk(v, d + 1)); };
    walk(it?.extracted_data); const rest = { ...(it || {}) }; for (const k of ['extracted_data', 'transcript', 'aiSummary', 'summary', 'metadata', 'context_details', 'user_data']) delete rest[k]; walk(rest);
    for (const v of vals) { const k = v.trim(), m = map[k] ?? map[k.toLowerCase()]; const hit = m && choices.includes(m) ? m : lc.includes(k.toLowerCase()) ? choices[lc.indexOf(k.toLowerCase())] : null; if (hit) { status = hit; break; } }
  }
  const state = firstOf(w.state_path || w.status_path?.split('||').pop()?.trim() || 'status');   // the call's own state (completed, no-answer ...) decides when it is finished
  const res = { status, recording: str(getPath(it, w.recording_path)), answer: str(getPath(it, w.answer_path)), confirmation: str(getPath(it, w.confirmation_path)) };
  const finished = !doneSt.length || doneSt.includes(String(raw ?? '').toLowerCase()) || doneSt.includes(String(state ?? '').toLowerCase());
  await db.updateJob(job.id, { status: finished ? 'completed' : job.status === 'failed' ? 'failed' : 'sent', result: { ...res, raw: shrinkRaw(it) },
    provider_call_id: job.provider_call_id || (callId !== undefined && callId !== null ? String(callId) : null), completed_at: finished ? new Date().toISOString() : null });
  // write into the sheet row (created if it does not exist yet)
  if (job.table_name && job.row_pk) {
    const t = job.targets || {}, cols: Record<string, string> = {};
    if (t.status && res.status) cols[t.status] = res.status;
    if (t.recording && res.recording && w.recording_to_sheet !== false) cols[t.recording] = res.recording;
    // a recording that needs the key (Vocalis): a link that plays it inside ExcellCore, for signed-in people only
    // (an agent whose Output → columns are set: only where "Recording" is mapped, below)
    else if (t.recording && w.recording_to_sheet === false && t.portal && recOk(res.recording) && !(w.out_cols && typeof w.out_cols === 'object')) cols[t.recording] = t.portal + '#rec=' + job.id;   // Vocalis AI: the recording needs the key, so it is played from Latest calls / Call log, not linked in the sheet
    if (t.answer && res.answer) cols[t.answer] = res.answer;
    if (t.confirmation && res.confirmation) cols[t.confirmation] = res.confirmation;
    // the sheet's own calling status (Biometric Calling Status), only with a final result that is one of its choices
    // [agents] the agent's own output fields written to the columns chosen for this sheet (Agents screen → Output → columns)
    if (w.out_cols && typeof w.out_cols === 'object') for (const [field, col] of Object.entries(w.out_cols)) {
      if (field === '__status' || !colOk(sheetByTable(job.table_name), col)) continue;   // extra.cx_*: a quick column; "__status" = the AI result, set above
      const v = field === 'recording_link' ? (t.portal && recOk(getPath(it, 'recording_available') ?? res.recording) ? t.portal + '#rec=' + job.id : '')
        : field === '__agent' ? String(job.call_type || '')   // [44] which type of call (e.g. Hindi bot / English bot) made this call
        : outText(field, getPath(it, field));
      if (v !== '') cols[String(col)] = v;
    }
    if (w.copy_to_calling_status && t.calling && finished && res.status && (!Array.isArray(w.calling_choices) || w.calling_choices.includes(res.status))) cols[t.calling] = res.status;
    if (Object.keys(cols).length) {
      let ok: any = true, werr = '';
      try { ok = await db.writeRow(job.table_name, job.row_pk, job.project_id, cols, t.guard ? { col: t.guard, value: job.number } : undefined, sheetByTable(job.table_name)); }
      catch (e) { werr = String((e as any)?.message || e).slice(0, 200); }
      if (ok === false) await db.updateJob(job.id, { error: 'Not written to the sheet: the operator number of the row was changed or removed after this call' });
      else if (werr) await db.updateJob(job.id, { error: 'Not written to the sheet: ' + werr });
    }
  }
  }
// an object (e.g. Bolna's extracted_data) becomes "key: value; key: value" so it reads well in the sheet
// Bolna gives each answer as {objective | subjective, confidence}: only the answer itself is kept
// The provider's message is kept with the result, without the bulky parts (transcript, timings, costs), so it always stays a readable
// record. (Before, a long Bolna message was cut into plain text and the whole result became unreadable.)
function shrinkRaw(it: any): any {
  if (!it || typeof it !== 'object') return it;
  const fits = (x: any) => JSON.stringify(x).length <= 8000;
  if (fits(it)) return it;
  const o: any = { ...it };
  for (const k of ['transcript', 'latency_data', 'cost_breakdown', 'usage_breakdown', 'agent_extraction', 'context_details', 'batch_run_details']) delete o[k];
  if (typeof it.transcript === 'string') o.transcript_start = it.transcript.slice(0, 1500);
  if (fits(o)) return o;
  return { id: it.id, status: it.status, extracted_data: it.extracted_data, telephony_data: it.telephony_data, summary: typeof it.summary === 'string' ? it.summary.slice(0, 1500) : undefined, note: 'message shortened' };
}
const str = (v: any): string => v === undefined || v === null ? '' : Array.isArray(v) ? v.map(str).filter(Boolean).join(', ')
  : typeof v === 'object' ? (('objective' in v || 'subjective' in v) ? str(v.objective ?? v.subjective)
    : Object.entries(v).filter(([k]) => k !== 'confidence').map(([k, x]) => { const t = str(x); return t ? `${k.replace(/_/g, ' ')}: ${t}` : ''; }).filter(Boolean).join('; ')) : String(v);
function safeEqual(a: string, b: string) { if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
// ===== from _shared/ai-calling-db.ts =====
// ExcellCore AI calling: the database side for the two server functions (Supabase, service role).
// Only the server functions use the service role key; it never reaches the browser.

export const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!, SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
export const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
export const userClient = (authHeader: string | null) =>
  createClient(URL_, ANON, { global: { headers: { Authorization: authHeader ?? '' } }, auth: { persistSession: false } });

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
export const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
export const webhookBase = (pid: string | null, token: string) => `${URL_}/functions/v1/ai-calling-webhook?p=${pid ?? ''}&t=${token ?? ''}`;

const must = <T>(r: { data: T; error: any }) => { if (r.error) throw new Error(r.error.message); return r.data; };

export function makeDb(uc?: any) {
  return {
    getProvider: async (id: string) => id ? must(await admin.from('call_providers').select('id,name,kind,active,sheets,config').eq('id', id).maybeSingle()) : null,
    getSecret: async (id: string) => {
      if (!id) return {};
      await admin.from('call_provider_secrets').upsert({ provider_id: id }, { onConflict: 'provider_id', ignoreDuplicates: true });
      return must(await admin.from('call_provider_secrets').select('secret,webhook_token').eq('provider_id', id).maybeSingle()) ?? {};
    },
    allowedPairs: async (pairs: any[]) => must(await uc.rpc('can_call_targets', { pairs })) ?? [],
    pmProjects: async () => ((must(await uc.rpc('ec_pm_projects')) ?? []) as any[]).map((x: any) => typeof x === 'string' ? x : x.ec_pm_projects ?? Object.values(x)[0]),
    insertJobs: async (rows: any[]) => { for (let i = 0; i < rows.length; i += 500) must(await admin.from('call_jobs').insert(rows.slice(i, i + 500))); },
    updateJob: async (id: string, patch: any) => { must(await admin.from('call_jobs').update(patch).eq('id', id)); },
    findJob: async (pid: string, ref: string | null, callId: string | null) => {
      if (ref && /^[0-9a-f-]{36}$/i.test(ref)) { const j = must(await admin.from('call_jobs').select('*').eq('id', ref).eq('provider_id', pid).maybeSingle()); if (j) return j; }
      if (callId) return must(await admin.from('call_jobs').select('*').eq('provider_id', pid).eq('provider_call_id', callId).order('created_at', { ascending: false }).limit(1).maybeSingle());
      return null;
    },
    getJob: async (id: string) => must(await admin.from('call_jobs').select('*').eq('id', id).maybeSingle()),
    // unfinished calls of the last 24 hours that have the provider's call id (only providers with config.poll are asked about them)
    openJobs: async () => must(await admin.from('call_jobs').select('*').eq('status', 'sent').not('provider_call_id', 'is', null)
      .gte('created_at', new Date(Date.now() - 24 * 3600e3).toISOString()).order('created_at', { ascending: false }).limit(40)),
    // [Vocalis AI] calls waiting their turn (providers with a calls-per-minute limit) and how many were sent in the last minute
    queuedJobs: async (pid: string, n: number) => must(await admin.from('call_jobs').select('*').eq('provider_id', pid).eq('status', 'queued')
      .gte('created_at', new Date(Date.now() - 24 * 3600e3).toISOString()).order('created_at', { ascending: true }).limit(n)),
    sentSince: async (pid: string, iso: string) => { const r = await admin.from('call_jobs').select('id', { count: 'exact', head: true }).eq('provider_id', pid).gte('sent_at', iso); if (r.error) throw new Error(r.error.message); return r.count ?? 0; },
    queuedProviders: async () => [...new Set(((must(await admin.from('call_jobs').select('provider_id').eq('status', 'queued')
      .gte('created_at', new Date(Date.now() - 24 * 3600e3).toISOString()).limit(1000)) as any[]) ?? []).map((x) => x.provider_id).filter(Boolean))],
    findJobByNumber: async (pid: string, n: string) => must(await admin.from('call_jobs').select('*').eq('provider_id', pid).eq('number', n)
      .in('status', ['queued', 'sent']).gte('created_at', new Date(Date.now() - 3 * 3600e3).toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle()),
    writeRow: async (table: string, pk: Record<string, any>, projectId: string, cols: Record<string, string>, guard?: { col: string; value: string }, def?: any) => {
      if (guard) {   // only while the row still has the number that was called (last 10 digits)
        const cur = must(await admin.from(table).select(guard.col).match(pk).maybeSingle()) as any;
        const d = (v: any) => String(v ?? '').replace(/\D/g, '').slice(-10);
        if (!cur || d(cur[guard.col]) !== d(guard.value)) return false;
      }
      // quick columns (extra.cx_*): merged into the row's extra
      const ex = Object.keys(cols).filter((k) => k.startsWith('extra.')); let row: Record<string, any> = { ...cols };
      if (ex.length) {
        const cur = must(await admin.from(table).select('extra').match(pk).maybeSingle()) as any;
        const extra = { ...((cur && cur.extra) || {}) }; ex.forEach((k) => { extra[k.slice(6)] = cols[k]; delete row[k]; }); row.extra = extra;
      }
      const upd = must(await admin.from(table).update(row).match(pk).select(Object.keys(pk)[0]));
      if (!upd || !(upd as any[]).length) {
        if (def && def.upsert === false) throw new Error('the row is no longer in ' + table);   // Center List / Vendor DB: only existing rows are updated
        must(await admin.from(table).upsert({ ...pk, ...(projectId && !('project_id' in pk) && !(def && def.noPid) ? { project_id: projectId } : {}), ...row }, { onConflict: Object.keys(pk).join(',') }));
      }
      return true;
    },
  };
}

// The signed-in person: role from profiles, mobile from the PM / RM / AM DB (for click to call)
export async function whoIs(uc: any) {
  const { data: { user } } = await uc.auth.getUser();
  if (!user) return null;
  const p = must(await admin.from('profiles').select('role,active,name,email,employee_id').eq('id', user.id).maybeSingle()) as any;
  if (!p || p.active === false) return null;
  let agent = '';
  if (p.employee_id) { const e = must(await admin.from('employees').select('contact').eq('id', p.employee_id).maybeSingle()) as any; agent = e?.contact ?? ''; }
  // logins not linked to the PM / RM / AM DB (Super Admin, Admin ...): their mobile is taken from the DB entry with the same email
  if (!/\d{10}/.test(String(agent).replace(/\D/g, ''))) {
    const em = String(p.email ?? user.email ?? '').trim().toLowerCase();
    if (em) { const e = (must(await admin.from('employees').select('contact,status').ilike('email', em).limit(5)) as any[] ?? [])
      .find((x) => String(x.contact ?? '').replace(/\D/g, '').length >= 10 && (x.status ?? 'Active') !== 'Inactive'); if (e) agent = e.contact; }
  }
  return { id: user.id, email: p.email ?? user.email, name: p.name ?? user.email, role: p.role, agent_number: agent };
}
// ===== ai-calling/index.ts =====
// ExcellCore: place AI calls / click-to-call through the provider a Super Admin set up (Calling providers in the portal).
// The provider's key stays on the server (call_provider_secrets). Deploy: supabase functions deploy ai-calling
// Actions: call (one number or a filtered list from a sheet), format (Super Admin: fetch the provider's format), test (Super Admin: one test call),
//          poll (ask providers without a webhook about unfinished calls), recording (play a recording the provider only gives with its key),
//          drain (send calls waiting their turn at a provider with a calls-per-minute limit, e.g. Vocalis AI: 30 a minute).
// The schedule (x-sync-token header = the SYNC_TOKEN secret) may only drain and poll.

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const uc = userClient(req.headers.get('Authorization'));
    const tok = Deno.env.get('SYNC_TOKEN') ?? '', given = req.headers.get('x-sync-token') ?? '';
    const user = tok && given && tok.length === given.length && tok === given ? { id: null, email: 'schedule', name: 'Schedule', role: 'Schedule', agent_number: '' } : await whoIs(uc);
    const out = await handleDispatch(await req.json(), { user, db: makeDb(uc), fetch, uuid: () => crypto.randomUUID(), webhookBase });
    if ((out as any).raw) return new Response((out as any).raw, { status: 200, headers: { ...CORS, 'Content-Type': 'application/octet-stream', 'X-Audio-Type': (out as any).type || 'audio/mpeg' } });   // a recording
    return reply(out.body, out.status);
  } catch (e) { return reply({ error: String((e as Error).message || e) }, 500); }
});
