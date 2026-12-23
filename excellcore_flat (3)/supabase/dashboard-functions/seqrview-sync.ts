// ExcellCore server function "seqrview-sync" - ONE FILE, for pasting in the Supabase website (Edge Functions → Deploy a new function → Via Editor). Name it exactly: seqrview-sync
// ExcellCore server function "seqrview-sync": checks every operator number of the Operator Calling sheets in SeQRView
// (seQRview Operator Lookup API, 100 numbers per call) and SAVES the result into the database (operator_calling: seqrview_name,
// seqrview_onboard, seqrview_status, seqrview_onboarded_on, seqrview_dob, onboarded, age, seqrview_checked_at): Onboarded / Not onboarded. The reports then count from the database, not from what happened to be on someone's screen.
//
// One run checks the rows not checked for the longest time (never-checked rows first), for up to ~100 seconds, then stops;
// "remaining" says how many rows still wait. The portal's "Save SeQRView to DB" button runs it again until remaining is 0,
// and a schedule (supabase/sql_021-028_speed_calling.sql (part 026)) runs it every 15 minutes so the database stays up to date by itself.
//
// Who may run it: a signed-in Super Admin / Admin / Project Manager (portal button), or the schedule with the SYNC_TOKEN secret.
// Secrets: SEQRVIEW_API_KEY (same as seqrview-lookup), SYNC_TOKEN (any long random text, also put in supabase/sql_021-028_speed_calling.sql (part 026)).
// Deploy with "Verify JWT" OFF (the schedule has no user login; the function checks the caller itself).
import { createClient } from 'npm:@supabase/supabase-js@2';
const BASE = Deno.env.get('SEQRVIEW_BASE_URL') ?? 'https://dashboard.seqrview.com';
const URL_ = Deno.env.get('SUPABASE_URL')!, ANON = Deno.env.get('SUPABASE_ANON_KEY')!, SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sync-token', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const RUN_MS = 100_000, BATCH = 1000, RECHECK_HOURS = 6;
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

const last10 = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-10);
/* seQRview Operator Lookup API: up to 100 numbers per call, 60 calls a minute. It returns ONLY fully onboarded, active operators;
   any other valid number (not onboarded yet, unknown, or on more than one account) is "not found". Aadhaar last 4 and photo are never used. */
async function lookup(mobiles: string[]): Promise<Record<string, any>> {
  const key = Deno.env.get('SEQRVIEW_API_KEY'); if (!key) throw new Error('SEQRVIEW_API_KEY secret is not set');
  const out: Record<string, any> = {};
  for (let i = 0; i < mobiles.length; i += 100) {
    const part = mobiles.slice(i, i + 100);
    const r = await fetch(`${BASE}/api/operators/export/v1/operators/lookup/`, { method: 'POST',
      headers: { 'X-Api-Key': key, 'X-Client-Name': 'ExcellCore', 'X-Device-Id': 'supabase-edge-sync', 'Content-Type': 'application/json' }, body: JSON.stringify({ mobiles: part }) });
    if (r.status === 429) throw new Error('LIMIT');
    if (r.status === 401 || r.status === 403) throw new Error('SeQRView refused the API key (check the SEQRVIEW_API_KEY secret)');
    if (!r.ok) throw new Error(`SeQRView lookup failed (${r.status})`);
    const j = await r.json(); part.forEach((m) => { out[m] = null; });
    for (const o of (j.found ?? [])) { const m = last10(o.mobile); if (m in out) out[m] = o; }
  }
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (!(await allowed(req))) return reply({ error: 'Not allowed.' }, 401);
    const body = await req.json().catch(() => ({}));
    const project: string | null = body.project_id || null, start = Date.now();
    const old = new Date(Date.now() - RECHECK_HOURS * 3600e3).toISOString();
    const COLS = PK.join(',') + ',project_id,biometric_operator_number,seqview_number,seqrview_name,seqrview_onboard,seqrview_status,seqrview_onboarded_on,seqrview_dob,onboarded,age';
    const base = (cols = COLS, opt: any = undefined) => { let q = admin.from('operator_calling').select(cols, opt)
      .or('biometric_operator_number.not.is.null,seqview_number.not.is.null').or(`seqrview_checked_at.is.null,seqrview_checked_at.lt.${old}`);
      if (project) q = q.eq('project_id', project); return q; };
    const known: Record<string, any> = {};   // number -> record / null, for this run (the same operator is on every exam date)
    const lookupInto = async (list: string[]) => { const need = [...new Set(list.filter((m) => m.length === 10 && !(m in known)))]; if (need.length) Object.assign(known, await lookup(need)); };
    let checked = 0, updated = 0, onboarded = 0, limited = false;
    while (Date.now() - start < RUN_MS) {
      const { data: rows, error } = await base().order('seqrview_checked_at', { ascending: true, nullsFirst: true }).limit(BATCH);
      if (error) throw new Error(error.message);
      if (!rows?.length) break;
      const nums = (r: any) => [last10(r.biometric_operator_number), last10(r.seqview_number)];
      try {
        // operator numbers first; the SeQRView Number of a row is asked only when its operator number was not found
        await lookupInto(rows.map((r: any) => nums(r)[0]));
        await lookupInto(rows.filter((r: any) => { const [a] = nums(r); return !(a.length === 10 && known[a]); }).map((r: any) => nums(r)[1]));
      } catch (e) { if (String((e as Error).message) === 'LIMIT') { limited = true; break; } throw e; }
      const out: any[] = [];
      for (const r of rows as any[]) {
        const [a, b] = nums(r), q = (a.length === 10 && known[a]) || (b.length === 10 && known[b]) || null;
        const want: any = q ? { seqrview_name: String(q.name ?? '') || null, seqrview_onboard: 'Onboarded', seqrview_status: 'Onboarded', onboarded: 'Onboarded',
            seqrview_onboarded_on: String(q.onboarded_on ?? '').slice(0, 10) || null, seqrview_dob: String(q.dob ?? '').slice(0, 10) || null,
            age: q.age === null || q.age === undefined || q.age === '' ? (r.age ?? null) : String(q.age) }
          : { seqrview_name: null, seqrview_onboard: 'Not onboarded', seqrview_status: 'Not onboarded', onboarded: 'Not Onboarded', seqrview_onboarded_on: null, seqrview_dob: null, age: r.age ?? null };
        if (q) onboarded++;
        const pk: any = {}; PK.forEach((k) => pk[k] = r[k]);
        const changed = Object.keys(want).some((k) => String(r[k] ?? '') !== String(want[k] ?? ''));
        out.push({ ...pk, project_id: r.project_id, ...(changed ? want : {}), seqrview_checked_at: new Date().toISOString() }); if (changed) updated++;
        checked++;
      }
      // rows with the same columns are saved together (an upsert only touches the columns it is given)
      const groups = new Map<string, any[]>(); out.forEach((x) => { const k = Object.keys(x).sort().join(','); if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(x); });
      for (const g of groups.values()) for (let i = 0; i < g.length; i += 200) {
        const { error: e } = await admin.from('operator_calling').upsert(g.slice(i, i + 200), { onConflict: PK.join(',') }); if (e) throw new Error(e.message);
      }
    }
    const { count } = await base('op_no', { count: 'exact', head: true });
    return reply({ ok: true, checked, updated, onboarded_in_this_run: onboarded, remaining: count ?? null, ...(limited ? { note: 'SeQRView limit of 60 calls a minute reached; the rest is checked in the next run' } : {}), seconds: Math.round((Date.now() - start) / 1000) });
  } catch (e) { return reply({ error: String((e as Error).message || e) }, 500); }
});
