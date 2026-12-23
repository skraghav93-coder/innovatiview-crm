// ExcellCore AI calling: the database side for the two server functions (Supabase, service role).
// Only the server functions use the service role key; it never reaches the browser.
import { createClient } from 'npm:@supabase/supabase-js@2';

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
