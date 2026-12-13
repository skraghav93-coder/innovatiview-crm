// ExcellCore server function "vendor-mail": vendor deployment mails from each person's own Gmail (Google Workspace, Gmail API).
// Actions (POST, signed in): status, connect (returns the Google sign-in address), disconnect, send. GET ?code=&state= is Google coming back
// after "Connect Gmail". Deploy with "Verify JWT" OFF (Google's return has no ExcellCore sign-in); every POST checks the sign-in itself.
// Secrets: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleMail } from '../_shared/vendor-mail-core.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!, ANON = Deno.env.get('SUPABASE_ANON_KEY')!, SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
const must = <T>(r: { data: T; error: any }) => { if (r.error) throw new Error(r.error.message); return r.data; };

const db = {
  saveState: async (state: string, uid: string) => {
    await admin.from('mail_oauth_states').delete().lt('created_at', new Date(Date.now() - 20 * 60e3).toISOString());
    must(await admin.from('mail_oauth_states').insert({ state, user_id: uid }));
  },
  takeState: async (state: string) => {
    if (!state) return null;
    const r = must(await admin.from('mail_oauth_states').delete().eq('state', state).gt('created_at', new Date(Date.now() - 15 * 60e3).toISOString()).select('user_id')) as any[];
    return r && r[0] ? r[0] : null;
  },
  saveAccount: async (uid: string, email: string, token: string) => must(await admin.from('mail_accounts').upsert({ user_id: uid, email, refresh_token: token, connected_at: new Date().toISOString() })),
  getAccount: async (uid: string) => must(await admin.from('mail_accounts').select('email,refresh_token').eq('user_id', uid).maybeSingle()) as any,
  deleteAccount: async (uid: string) => must(await admin.from('mail_accounts').delete().eq('user_id', uid)),
  logMail: async (row: any) => must(await admin.from('vendor_mails').insert(row)),
};

async function whoIs(auth: string | null) {
  if (!auth) return null;
  const uc = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: { user } } = await uc.auth.getUser(); if (!user) return null;
  const p = must(await admin.from('profiles').select('role,active,name,email').eq('id', user.id).maybeSingle()) as any;
  if (!p || p.active === false) return null;
  return { id: user.id, role: p.role, name: p.name || '', email: p.email || user.email || '' };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const env = { GOOGLE_CLIENT_ID: Deno.env.get('GOOGLE_CLIENT_ID') ?? '', GOOGLE_CLIENT_SECRET: Deno.env.get('GOOGLE_CLIENT_SECRET') ?? '', redirect: `${URL_}/functions/v1/vendor-mail` };
  try {
    if (req.method === 'GET') {
      const q = new URL(req.url).searchParams;
      const out = await handleMail('callback', { code: q.get('code'), state: q.get('state'), error: q.get('error') }, { db, fetch, env, uuid: () => crypto.randomUUID() });
      return new Response(out.html || '', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    const body = await req.json().catch(() => ({}));
    const user = await whoIs(req.headers.get('Authorization'));
    const out = await handleMail(String(body.action || ''), body, { user, db, fetch, env, uuid: () => crypto.randomUUID() });
    return json(out.body, out.status);
  } catch (e) { return json({ error: String((e as Error).message || e) }, 500); }
});
