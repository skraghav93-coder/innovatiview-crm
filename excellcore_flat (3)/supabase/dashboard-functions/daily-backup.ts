// ExcellCore server function "daily-backup" - ONE FILE, for pasting in the Supabase website (Edge Functions → Deploy a new function → Via Editor).
// Same code as supabase/functions/daily-backup/index.ts and its _shared files.
import { createClient } from 'npm:@supabase/supabase-js@2';
// ===== from _shared/backup-core.ts =====
// ExcellCore backups: every table to Storage once a day (bucket "backups", folder YYYY-MM-DD), 30 days kept.
// The logic is here without Supabase imports so it can be tested on its own; daily-backup/index.ts connects it.

export const TABLES = ['projects', 'employees', 'vendors', 'project_vendors', 'vc_master', 'zm_state', 'vc_state', 'vc_coordinators',
  'centers', 'center_assignments', 'calling_log', 'operator_calling', 'mock_calling', 'tv_data_download_calling', 'exam_day_calling',
  'guard_list', 'op_list', 'app_blobs', 'special_logins', 'call_providers', 'profiles', 'deleted_rows'];
// Tables whose rows of one project can be put back from a backup (nothing else is touched)
export const RESTORABLE: Record<string, string> = {
  centers: 'project_code', center_assignments: 'project_code', calling_log: 'project_code', operator_calling: 'project_id',
  mock_calling: 'project_id', tv_data_download_calling: 'project_id', exam_day_calling: 'project_id', guard_list: 'project_id', op_list: 'project_id',
};
export const PK: Record<string, string[]> = {
  centers: ['project_code', 'service', 'center_code'], center_assignments: ['project_code', 'service', 'center_code'], calling_log: ['project_code', 'center_code'],
  operator_calling: ['project_code', 'service', 'center_code', 'exam_date', 'op_no'], mock_calling: ['project_code', 'service', 'center_code'],
  tv_data_download_calling: ['project_code', 'service', 'center_code'], exam_day_calling: ['project_code', 'service', 'center_code', 'exam_date'],
  guard_list: ['project_code', 'service', 'group_key'], op_list: ['project_code', 'service', 'group_key'],
};
export const KEEP_DAYS = 30;

export interface Store {
  readAll(table: string): Promise<any[]>;                    // every row of a table (service role)
  upsert(table: string, rows: any[], onConflict: string): Promise<void>;
  put(path: string, body: string): Promise<void>;
  get(path: string): Promise<string | null>;
  list(prefix: string): Promise<{ name: string; size?: number }[]>;
  remove(paths: string[]): Promise<void>;
}

export const day = (d = new Date()) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);   // the date in India

export async function runBackup(st: Store, now = new Date()) {
  const folder = day(now), done: Record<string, number> = {}, failed: Record<string, string> = {};
  for (const t of TABLES) {
    try { const rows = await st.readAll(t); await st.put(`${folder}/${t}.json`, JSON.stringify(rows)); done[t] = rows.length; }
    catch (e) { failed[t] = String((e as Error).message || e); }
  }
  await st.put(`${folder}/_summary.json`, JSON.stringify({ at: now.toISOString(), done, failed }));
  const removed = await prune(st, now);
  return { folder, done, failed, removed };
}

export async function prune(st: Store, now = new Date()) {
  const cut = day(new Date(now.getTime() - KEEP_DAYS * 864e5));
  const old = (await st.list('')).map((f) => f.name).filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n) && n < cut);
  for (const d of old) { const files = await st.list(d); if (files.length) await st.remove(files.map((f) => `${d}/${f.name}`)); }
  return old;
}

export async function listBackups(st: Store) {
  const days = (await st.list('')).map((f) => f.name).filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort().reverse();
  const out = [];
  for (const d of days) {
    let summary: any = null; try { summary = JSON.parse((await st.get(`${d}/_summary.json`)) || 'null'); } catch (_) { /* no summary */ }
    out.push({ date: d, summary });
  }
  return out;
}

/* Put back one project's rows of one table from a backup day. Rows that exist now are overwritten with the backup; rows added since stay. */
export async function restoreProject(st: Store, date: string, table: string, project: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Pick a backup date');
  const col = RESTORABLE[table]; if (!col) throw new Error('This table cannot be restored by project: ' + table);
  const raw = await st.get(`${date}/${table}.json`); if (!raw) throw new Error(`No backup of ${table} on ${date}`);
  const rows = (JSON.parse(raw) as any[]).filter((r) => String(r[col]) === project || String(r.project_id ?? '') === project);
  const clean = rows.map((r) => { const o: any = {}; Object.keys(r).forEach((k) => { if (k !== 'id' && !/_calc$/.test(k)) o[k] = r[k]; }); return o; });
  for (let i = 0; i < clean.length; i += 500) await st.upsert(table, clean.slice(i, i + 500), PK[table].join(','));
  return { table, project, date, rows: clean.length };
}

// ===== daily-backup/index.ts =====
// ExcellCore daily backup (Supabase Edge Function). Deploy:  supabase functions deploy daily-backup --no-verify-jwt
// Secret:  supabase secrets set BACKUP_TOKEN=<a long random text>   (the scheduled job sends it; see README)
// Called by: the daily schedule (header x-backup-token), or a Super Admin from the Backups screen (list / run / restore).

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
