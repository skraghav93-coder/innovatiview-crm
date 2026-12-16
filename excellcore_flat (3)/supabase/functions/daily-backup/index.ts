// ExcellCore daily backup (Supabase Edge Function). Deploy:  supabase functions deploy daily-backup --no-verify-jwt
// Secret:  supabase secrets set BACKUP_TOKEN=<a long random text>   (the scheduled job sends it; see README)
// Called by: the daily schedule (header x-backup-token), or a Super Admin from the Backups screen (list / run / restore).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { runBackup, listBackups, restoreProject, type Store } from '../_shared/backup-core.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!, SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const TOKEN = Deno.env.get('BACKUP_TOKEN') ?? '';
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-backup-token', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const safeEqual = (a: string, b: string) => { if (!a || !b || a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; };

const store: Store = {
  async readAll(t) { const out: any[] = []; for (let from = 0; ; from += 1000) { const { data, error } = await admin.from(t).select('*').range(from, from + 999); if (error) throw error; out.push(...(data ?? [])); if (!data || data.length < 1000) return out; } },
  async upsert(t, rows, onConflict) { const { error } = await admin.from(t).upsert(rows, { onConflict }); if (error) throw error; },
  async put(path, body) { const { error } = await admin.storage.from('backups').upload(path, new Blob([body], { type: 'application/json' }), { upsert: true }); if (error) throw error; },
  async get(path) { const { data, error } = await admin.storage.from('backups').download(path); if (error) return null; return await data.text(); },
  async list(prefix) { const { data, error } = await admin.storage.from('backups').list(prefix, { limit: 1000 }); if (error) throw error; return (data ?? []).map((f: any) => ({ name: f.name, size: f.metadata?.size })); },
  async remove(paths) { const { error } = await admin.storage.from('backups').remove(paths); if (error) throw error; },
};

async function isSuperAdmin(req: Request) {
  const auth = req.headers.get('Authorization') ?? ''; if (!/^Bearer\s+eyJ/.test(auth)) return false;
  const uc = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await uc.auth.getUser(); if (!u?.user) return false;
  const { data: role } = await uc.rpc('app_role'); return role === 'Super Admin';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const scheduled = safeEqual(req.headers.get('x-backup-token') ?? '', TOKEN);
    if (!scheduled && !(await isSuperAdmin(req))) return reply({ error: 'Not allowed' }, 401);
    const body = await req.json().catch(() => ({}));
    const action = scheduled ? 'run' : (body.action ?? 'list');
    if (action === 'run') return reply(await runBackup(store));
    if (action === 'list') return reply({ backups: await listBackups(store) });
    if (action === 'restore') return reply(await restoreProject(store, String(body.date ?? ''), String(body.table ?? ''), String(body.project ?? '')));
    return reply({ error: 'Unknown action' }, 400);
  } catch (e) { return reply({ error: String((e as Error).message || e) }, 500); }
});
