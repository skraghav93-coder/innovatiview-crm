// ExcellCore server function "seqrview-sync" - ONE FILE, for pasting in the Supabase website (Edge Functions → Deploy a new function → Via Editor). Name it exactly: seqrview-sync
// ExcellCore server function "seqrview-sync": checks every operator number of the Operator Calling sheets in SeQRView
// and SAVES the result into the database (operator_calling: seqrview_name, seqrview_onboard, seqrview_status, seqrview_onboarded_on,
// onboarded, age, seqrview_checked_at). The reports then count from the database, not from what happened to be on someone's screen.
//
// One run checks the rows not checked for the longest time (never-checked rows first), for up to ~100 seconds, then stops;
// "remaining" says how many rows still wait. The portal's "Save SeQRView to DB" button runs it again until remaining is 0,
// and a schedule (026_seqrview_sync.sql) runs it every 15 minutes so the database stays up to date by itself.
//
// Who may run it: a signed-in Super Admin / Admin / Project Manager (portal button), or the schedule with the SYNC_TOKEN secret.
// Secrets: MIS_USERNAME, MIS_PASSWORD (same as seqrview-lookup), SYNC_TOKEN (any long random text, also put in 026_seqrview_sync.sql).
// Deploy with "Verify JWT" OFF (the schedule has no user login; the function checks the caller itself).
import { createClient } from 'npm:@supabase/supabase-js@2';
const BASE = Deno.env.get('SEQRVIEW_BASE_URL') ?? 'https://dashboard.seqrview.com';
const URL_ = Deno.env.get('SUPABASE_URL')!, ANON = Deno.env.get('SUPABASE_ANON_KEY')!, SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sync-token', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const RUN_MS = 100_000, BATCH = 300, RECHECK_HOURS = 6;
const PK = ['project_code', 'service', 'center_code', 'exam_date', 'op_no'];

async function allowed(req: Request): Promise<boolean> {
  const tok = Deno.env.get('SYNC_TOKEN') ?? '', given = req.headers.get('x-sync-token') ?? '';
  if (tok && given && tok.length === given.length && tok === given) return true;   // the schedule
  const auth = req.headers.get('Authorization') ?? ''; if (!/^Bearer\s+eyJ/.test(auth)) return false;
  const uc = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await uc.auth.getUser(); if (!u?.user) return false;
  const { data: role } = await uc.rpc('app_role');
  return ['Super Admin', 'Admin', 'Project Manager'].includes(String(role ?? ''));
}

let token = '', tokenAt = 0;
async function login(force = false): Promise<string> {
  if (!force && token && Date.now() - tokenAt < 240000) return token;
  const username = Deno.env.get('MIS_USERNAME'), password = Deno.env.get('MIS_PASSWORD');
  if (!username || !password) throw new Error('MIS_USERNAME / MIS_PASSWORD secrets are not set');
  const r = await fetch(`${BASE}/api/auth/token/`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
  if (!r.ok) throw new Error(`SeQRView login failed (${r.status})`);
  token = (await r.json()).access; tokenAt = Date.now(); return token;
}
const last10 = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-10);
async function find(mobile: string, retry = true): Promise<any | null> {
  const t = await login();
  const r = await fetch(`${BASE}/api/operators/management/?q=${encodeURIComponent(mobile)}&page=1&page_size=10`, { headers: { Authorization: `Bearer ${t}` } });
  if (r.status === 401 && retry) { await login(true); return find(mobile, false); }
  if (!r.ok) throw new Error(`SeQRView search failed (${r.status})`);
  const j = await r.json(); return (j.results ?? []).find((o: any) => last10(o.mobile) === mobile) ?? null;
}
// same words as the portal shows
const STAGE: Record<string, string> = { PROFILE_COMPLETED: 'Onboarded', KYC_COMPLETED: 'KYC Done', KYC_STARTED: 'KYC Started', FR_STARTED: 'FR Started', FR_COMPLETED: 'FR Done', INITIATED: 'Initiated', MOBILE_VERIFIED: 'Mobile Verified' };
const stage = (c: unknown) => { const s = String(c ?? ''); return STAGE[s] ?? s.toLowerCase().replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase()); };
const appStatus = (v: unknown) => { const k = String(v ?? '').trim().toUpperCase().replace(/[^A-Z]+/g, '_').replace(/^_+|_+$/g, ''); return ({ ONBOARDED: 'Onboarded', NOT_ONBOARDED: 'Not Onboarded' } as any)[k] ?? String(v ?? ''); };

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (!(await allowed(req))) return reply({ error: 'Not allowed.' }, 401);
    const body = await req.json().catch(() => ({}));
    const project: string | null = body.project_id || null, start = Date.now();
    const old = new Date(Date.now() - RECHECK_HOURS * 3600e3).toISOString();
    const COLS = PK.join(',') + ',project_id,biometric_operator_number,seqview_number,seqrview_name,seqrview_onboard,seqrview_status,seqrview_onboarded_on,onboarded,age';
    const base = (cols = COLS, opt: any = undefined) => { let q = admin.from('operator_calling').select(cols, opt)
      .or('biometric_operator_number.not.is.null,seqview_number.not.is.null').or(`seqrview_checked_at.is.null,seqrview_checked_at.lt.${old}`);
      if (project) q = q.eq('project_id', project); return q; };
    const cache = new Map<string, any>();   // one SeQRView search per number per run (the same operator is on every exam date)
    const ask = (m: string) => { if (!cache.has(m)) cache.set(m, find(m)); return cache.get(m); };   // the promise is kept, so two workers never search the same number twice
    let checked = 0, updated = 0, onboarded = 0;
    while (Date.now() - start < RUN_MS) {
      const { data: rows, error } = await base().order('seqrview_checked_at', { ascending: true, nullsFirst: true }).limit(BATCH);
      if (error) throw new Error(error.message);
      if (!rows?.length) break;
      const out: any[] = []; const queue = [...rows];
      await Promise.all(Array.from({ length: 5 }, async () => {   // at most 5 SeQRView searches at a time
        while (queue.length && Date.now() - start < RUN_MS + 15000) {
          const r: any = queue.shift(); const a = last10(r.biometric_operator_number), b = last10(r.seqview_number);
          let q = a.length === 10 ? await ask(a) : null;   // operator number first, then the SeQRView Number of the same row
          if (!q && b.length === 10 && b !== a) q = await ask(b);
          const want: any = q ? { seqrview_name: String(q.name ?? '') || null, seqrview_onboard: stage(q.onboarding_stage) || null, seqrview_status: stage(q.onboarding_stage) || 'Found',
              seqrview_onboarded_on: String(q.onboarded_on ?? '').slice(0, 10) || null, onboarded: appStatus(q.app_status) || null, age: String(q.age ?? '') || r.age || null }
            : { seqrview_name: null, seqrview_onboard: null, seqrview_status: 'Not in SeQRView', seqrview_onboarded_on: null, onboarded: null, age: r.age ?? null };
          if (q && (q.onboarding_stage === 'PROFILE_COMPLETED' || appStatus(q.app_status) === 'Onboarded')) onboarded++;
          const pk: any = {}; PK.forEach((k) => pk[k] = r[k]);
          const changed = Object.keys(want).some((k) => String(r[k] ?? '') !== String(want[k] ?? ''));
          out.push({ ...pk, project_id: r.project_id, ...(changed ? want : {}), seqrview_checked_at: new Date().toISOString() }); if (changed) updated++;
          checked++;
        }
      }));
      // rows with the same columns are saved together (an upsert only touches the columns it is given)
      const groups = new Map<string, any[]>(); out.forEach((x) => { const k = Object.keys(x).sort().join(','); if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(x); });
      for (const g of groups.values()) for (let i = 0; i < g.length; i += 200) {
        const { error: e } = await admin.from('operator_calling').upsert(g.slice(i, i + 200), { onConflict: PK.join(',') }); if (e) throw new Error(e.message);
      }
      if (out.length < rows.length) break;   // time is up
    }
    const { count } = await base('op_no', { count: 'exact', head: true });
    return reply({ ok: true, checked, updated, onboarded_in_this_run: onboarded, remaining: count ?? null, seconds: Math.round((Date.now() - start) / 1000) });
  } catch (e) { return reply({ error: String((e as Error).message || e) }, 500); }
});
