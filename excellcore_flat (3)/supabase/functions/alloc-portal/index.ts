// ExcellCore server function "alloc-portal": vendor allocation through the allocation tool (vendor-allocation-portal).
// The CRM sends a project's center list; the tool allocates with its own vendors, blacklist, rules and default settings;
// the result (Center Code -> Vendor Code) is kept in alloc_runs. Super Admin / Admin only. Deploy with "Verify JWT" ON.
// Secrets: ALLOC_PORTAL_USER, ALLOC_PORTAL_PASSWORD (a tool user with "Run Allocation"); optional ALLOC_PORTAL_URL.
// One file: paste it as the function's index.ts in the Supabase editor (no other files needed).
// Actions (POST): send {project, mode BIO|FRISKING|BOTH, lists {Biometric:[...], Frisking:[...]}}, refresh {id}, applied {id, applied}.
import { createClient } from 'npm:@supabase/supabase-js@2';

// ---- allocation tool calls ----
// POST /api/allocation/run, GET /api/runs/{run_id}.

type Center = { code: string; client?: string; state?: string; city: string; name?: string; addr?: string; max: number };
type Deps = {
  fetch: typeof fetch;
  env: { url: string; user: string; password: string };
  sleep?: (ms: number) => Promise<void>;
};

const SVC_OF: Record<string, string> = { BIO: 'Biometric', BIOMETRIC: 'Biometric', FRI: 'Frisking', FRISKING: 'Frisking' };

async function call(d: Deps, path: string, init: RequestInit, token?: string, tries = 1): Promise<any> {
  const url = d.env.url.replace(/\/+$/, '') + path;
  let last = '';
  for (let i = 0; i < tries; i++) {
    try {
      const h = new Headers(init.headers || {});
      if (token) h.set('Authorization', 'Bearer ' + token);
      const r = await d.fetch(url, { ...init, headers: h });
      const txt = await r.text(); let j: any = null; try { j = txt ? JSON.parse(txt) : null; } catch (_) { j = null; }
      if (r.ok) return j;
      const det = j && (typeof j.detail === 'string' ? j.detail : j.detail ? JSON.stringify(j.detail) : j.error || j.message);
      last = `Allocation tool ${path}: ${r.status} ${det || txt.slice(0, 300) || r.statusText}`;
      if (r.status < 500 && r.status !== 429) break;            // a real answer (wrong login, bad file): no retry
    } catch (e) { last = `Allocation tool not reachable (${(e as Error).message || e})`; }
    if (i < tries - 1) await (d.sleep || ((ms: number) => new Promise(res => setTimeout(res, ms))))(8000);   // the tool may be waking up
  }
  throw new Error(last);
}

async function login(d: Deps): Promise<string> {
  if (!d.env.user || !d.env.password) throw new Error('Set the Supabase secrets ALLOC_PORTAL_USER and ALLOC_PORTAL_PASSWORD (a user of the allocation tool with "Run Allocation").');
  const j = await call(d, '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: d.env.user, password: d.env.password }) }, undefined, 6);
  if (!j || !j.access_token) throw new Error('Allocation tool sign-in gave no token.');
  return j.access_token;
}


/* the tool's allocated centers -> [{svc, code, vc, remarks}] */
function readRows(res: any, mode: string) {
  const one = mode === 'BIO' ? 'Biometric' : mode === 'FRISKING' ? 'Frisking' : '';
  const pick = (r: any, ks: string[]) => { for (const k of ks) if (r[k] !== undefined && r[k] !== null && String(r[k]).trim() !== '' && String(r[k]).toLowerCase() !== 'nan') return String(r[k]).trim(); return ''; };
  return (Array.isArray(res && res.allocated_centers) ? res.allocated_centers : []).map((r: any) => {
    const s = pick(r, ['service', 'Service', 'SERVICE', 'svc']).toUpperCase();
    return { svc: SVC_OF[s] || one || s, code: pick(r, ['center_code', 'Center Code', 'centre_code', 'code']), vc: pick(r, ['Allocated Vendor', 'allocated_vendor', 'vendor_code', 'Vendor Code', 'VC Code']).toUpperCase(),
      remarks: pick(r, ['Remarks', 'remarks', 'Remark']) };
  }).filter((r: any) => r.code);
}
function summarize(res: any, rows: any[]) {
  const by: Record<string, { total: number; allocated: number }> = {};
  rows.forEach(r => { const b = (by[r.svc] = by[r.svc] || { total: 0, allocated: 0 }); b.total++; if (r.vc) b.allocated++; });
  return { by, exceptions: Array.isArray(res && res.exceptions) ? res.exceptions.length : 0, run_name: (res && res.run_name) || '' };
}

/* the same settings the tool's own Run screen sends (its defaults), overridden by the defaults saved in the tool (Admin > Settings) */
const TOOL_DEFAULTS: Record<string, unknown> = {
  min_vendor_load: 25, target_load: 50, max_load: 60, merge_duplicates: 'sum', service_order: 'BIO_FIRST', seed: 12345, city_max_vendors: {},
  cross_service_mode: 'strict', allow_same_vendor_both_services: false, strict_cross_service_scope: 'global', distribution_style: 'interleaved',
  include_uploaded_blacklist: false, include_additional_exclusion: true, apply_base_city_priority: true, enable_manual_rules: false,
  enable_prior_reference: false, bypass_advanced_for_forced_cities: true, equal_split_for_manual_forced: true, logic_version: 'balanced',
  leftover_weighting: 'score', leftover_spread_mode: 'all', leftover_top_n: null,
};
function runSettings(saved: any, included: string[]) {
  const s: Record<string, unknown> = { ...TOOL_DEFAULTS };
  if (saved && typeof saved === 'object') Object.keys(TOOL_DEFAULTS).forEach(k => { if (saved[k] !== undefined && saved[k] !== null && saved[k] !== '') s[k] = saved[k]; });
  ['min_vendor_load', 'target_load', 'max_load', 'seed'].forEach(k => { const n = parseInt(String(s[k]), 10); s[k] = isFinite(n) ? n : TOOL_DEFAULTS[k]; });
  if (s.allow_same_vendor_both_services === true || String(s.cross_service_mode).toLowerCase() === 'allow') { s.cross_service_mode = 'allow'; s.allow_same_vendor_both_services = true; }
  s.included_services = included;
  return s;
}

/* send the lists, run with the tool's default settings, read the result */
async function sendRun(d: Deps, mode: string, lists: Record<string, Center[]>, runName: string) {
  const tok = await login(d);
  const saved = await call(d, '/api/settings/default', { method: 'GET' }, tok, 2).catch(() => ({}));

  const bio = (lists.Biometric || []).filter(c => +c.max > 0), fri = (lists.Frisking || []).filter(c => +c.max > 0);
  const included = [...(mode !== 'FRISKING' && bio.length ? ['BIO'] : []), ...(mode !== 'BIO' && fri.length ? ['FRISKING'] : [])];
  if (!included.length) throw new Error('No center with Max All Day above 0 to send.');
  const toolMode = included.length === 2 ? 'BOTH' : included[0] === 'BIO' ? 'BIO_ONLY' : 'FRISKING_ONLY';
  /* 1. each center list as a snapshot in the tool (the tool's manual grid: these six columns) */
  const snap: Record<string, any> = {};
  for (const [svc, L] of [['BIO', bio], ['FRISKING', fri]] as [string, Center[]][]) {
    if (!included.includes(svc)) continue;
    const r = await call(d, '/api/centers/manual', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ service: svc, modified_manually: true,
      rows: L.map(c => ({ center_code: String(c.code), client_code: c.client || '', state: c.state || '', city: c.city || '', center_name: c.name || '', max_all_day: Math.round(+c.max) })) }) }, tok);
    if (!r || !r.snapshot_id) throw new Error(`Allocation tool did not accept the ${svc === 'BIO' ? 'Bio' : 'Frisking'} center list: ${((r && r.errors) || []).slice(0, 5).join('; ') || (r && r.status) || 'no snapshot'}`);
    snap[svc] = r;
  }
  /* 2. session: center lists + the tool's Vendor DB and blacklist */
  const up = await call(d, '/api/allocation/validate-sources', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    bio_snapshot_id: snap.BIO ? snap.BIO.snapshot_id : null, fri_snapshot_id: snap.FRISKING ? snap.FRISKING.snapshot_id : null, included_services: included,
    merge_duplicates: 'sum', use_persistent_bio_vendors: true, use_persistent_fri_vendors: true, include_uploaded_blacklist: false, include_additional_exclusion: true,
    reference_rows: null, reference_meta: null }) }, tok);
  if (!up || !up.session_id) throw new Error('Allocation tool did not create a session for the center lists.');
  /* 3. run */
  const res = await call(d, '/api/allocation/run', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_id: up.session_id, mode: toolMode, included_services: included, run_name: runName, reference_run_id: null, reference_rows: null, reference_meta: null,
      use_last_saved_status: false, use_historical_fallback: false, settings: runSettings(saved, included), manual_rules: {} }) }, tok);
  const rows = readRows(res, mode);
  return { run_id: res && res.run_id ? String(res.run_id) : null, version: res && (res.current_version || res.version) || null, rows, summary: summarize(res, rows),
    validation: { bio: up.bio_validation ? { status: up.bio_validation.status, errors: (up.bio_validation.errors || []).slice(0, 10) } : null,
      fri: up.fri_validation ? { status: up.fri_validation.status, errors: (up.fri_validation.errors || []).slice(0, 10) } : null },
    skipped: { Biometric: (lists.Biometric || []).length - bio.length, Frisking: (lists.Frisking || []).length - fri.length } };
}

/* the run's latest version (changes made in the tool after the CRM sent it) */
async function fetchRun(d: Deps, runId: string, mode: string) {
  const tok = await login(d);
  const res = await call(d, '/api/runs/' + encodeURIComponent(runId), { method: 'GET' }, tok, 2);
  const rows = readRows(res, mode);
  return { version: res && (res.version || res.current_version) || null, rows, summary: summarize(res, rows) };
}

// ---- server function ----

const URL_ = Deno.env.get('SUPABASE_URL')!, ANON = Deno.env.get('SUPABASE_ANON_KEY')!, SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const must = <T>(r: { data: T; error: any }) => { if (r.error) throw new Error(r.error.message); return r.data; };

const deps: Deps = {
  fetch,
  env: { url: Deno.env.get('ALLOC_PORTAL_URL') || 'https://vendor-allocation-portal.onrender.com', user: Deno.env.get('ALLOC_PORTAL_USER') || '', password: Deno.env.get('ALLOC_PORTAL_PASSWORD') || '' },
};

async function whoIs(auth: string | null) {
  if (!auth) return null;
  const uc = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: { user } } = await uc.auth.getUser(); if (!user) return null;
  const p = must(await admin.from('profiles').select('role,active,name,email').eq('id', user.id).maybeSingle()) as any;
  if (!p || p.active === false) return null;
  return { id: user.id, role: String(p.role || ''), name: p.name || p.email || user.email || '' };
}
const clean = (a: any[]): Center[] => (Array.isArray(a) ? a : []).map(c => ({ code: String(c.code ?? '').trim(), client: String(c.client ?? ''), state: String(c.state ?? ''),
  city: String(c.city ?? '').trim(), name: String(c.name ?? ''), addr: String(c.addr ?? ''), max: Math.max(0, Math.round(+c.max || 0)) })).filter(c => c.code);

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const u = await whoIs(req.headers.get('Authorization'));
    if (!u) return json({ error: 'Sign in first.' }, 401);
    if (!['Super Admin', 'Admin'].includes(u.role)) return json({ error: 'Only Super Admin / Admin can run vendor allocation.' }, 403);
    const b = await req.json().catch(() => ({}));
    const act = String(b.action || '');

    if (act === 'send') {
      const pc = String(b.project || ''), mode = ['BIO', 'FRISKING', 'BOTH'].includes(b.mode) ? b.mode : 'BOTH';
      const proj = must(await admin.from('projects').select('code').eq('code', pc).maybeSingle());
      if (!proj) return json({ error: 'Project not found.' }, 400);
      const lists: Record<string, Center[]> = { Biometric: mode === 'FRISKING' ? [] : clean(b.lists?.Biometric), Frisking: mode === 'BIO' ? [] : clean(b.lists?.Frisking) };
      if (!lists.Biometric.length && !lists.Frisking.length) return json({ error: 'No centers to send.' }, 400);
      const runName = String(b.run_name || `CRM ${pc} ${mode}`).slice(0, 120);
      const row = must(await admin.from('alloc_runs').insert({ project_code: pc, mode, run_name: runName, status: 'sent', sent_by: u.id, sent_by_name: u.name,
        centers_sent: { Biometric: lists.Biometric.length, Frisking: lists.Frisking.length } }).select('id').single()) as any;
      try {
        const r = await sendRun(deps, mode, lists, runName);
        const out = must(await admin.from('alloc_runs').update({ status: 'done', run_id: r.run_id, version: r.version, rows: r.rows, summary: { ...r.summary, validation: r.validation, skipped: r.skipped },
          fetched_at: new Date().toISOString() }).eq('id', row.id).select('*').single());
        return json({ run: out });
      } catch (e) {
        const msg = String((e as Error).message || e);
        await admin.from('alloc_runs').update({ status: 'failed', error: msg.slice(0, 1000) }).eq('id', row.id);
        return json({ error: msg, id: row.id }, 502);
      }
    }

    if (act === 'refresh') {
      const run = must(await admin.from('alloc_runs').select('*').eq('id', +b.id).maybeSingle()) as any;
      if (!run || !run.run_id) return json({ error: 'This run has no allocation tool run id.' }, 400);
      const r = await fetchRun(deps, run.run_id, run.mode);
      const out = must(await admin.from('alloc_runs').update({ version: r.version, rows: r.rows, summary: { ...(run.summary || {}), ...r.summary }, fetched_at: new Date().toISOString(), status: 'done', error: null })
        .eq('id', run.id).select('*').single());
      return json({ run: out });
    }

    if (act === 'applied') {
      const out = must(await admin.from('alloc_runs').update({ applied_by_name: u.name, applied_at: new Date().toISOString(), applied: b.applied || {} }).eq('id', +b.id).select('*').single());
      return json({ run: out });
    }
    return json({ error: 'Unknown action.' }, 400);
  } catch (e) { return json({ error: String((e as Error).message || e) }, 500); }
});
