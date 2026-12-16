// ExcellCore server function "password-logins": email + password sign-in for when Google sign-in fails.
// Super Admin / Admin only. Deploy with "Verify JWT" ON. One file: paste it as index.ts in the Supabase editor.
// POST {action:'generate', emails:[...]} -> makes a new random password for each email (user name = the email) and returns
//   [{email, password, status}] once; the CRM puts them in the export. Passwords are not kept anywhere readable.
//   A person who already signs in with Google keeps the same account, role and permissions (the password is added to it).
//   A person from the People DB who never signed in gets an account now (role as given by the CRM for new users).
// Needs sql_047 (pw_user_id, profiles.pw_set_at). Supabase > Authentication > Email provider must be ON, with "Confirm email" ON.
import { createClient } from 'npm:@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL')!, ANON = Deno.env.get('SUPABASE_ANON_KEY')!, SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });

/* 12 characters: letters and digits without look-alikes (0/O, 1/l/I), at least one of each kind, plus one symbol */
function makePassword(): string {
  const up = 'ABCDEFGHJKLMNPQRSTUVWXYZ', lo = 'abcdefghijkmnpqrstuvwxyz', dg = '23456789', sy = '@#$%&*';
  const all = up + lo + dg, r = new Uint32Array(16); crypto.getRandomValues(r);
  const pick = (set: string, i: number) => set[r[i] % set.length];
  const chars = [pick(up, 0), pick(lo, 1), pick(dg, 2), pick(sy, 3), ...Array.from({ length: 8 }, (_, i) => pick(all, 4 + i))];
  for (let i = chars.length - 1; i > 0; i--) { const j = r[12 + (i % 4)] % (i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const auth = req.headers.get('Authorization');
    if (!auth) return json({ error: 'Sign in first.' }, 401);
    const uc = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: { user } } = await uc.auth.getUser(); if (!user) return json({ error: 'Sign in first.' }, 401);
    const { data: me } = await admin.from('profiles').select('role,active,name').eq('id', user.id).maybeSingle();
    if (!me || me.active === false || !['Super Admin', 'Admin'].includes(me.role)) return json({ error: 'Only Super Admin / Admin can make password logins.' }, 403);
    const b = await req.json().catch(() => ({}));
    if (b.action !== 'generate') return json({ error: 'Unknown action.' }, 400);
    const emails = [...new Set((Array.isArray(b.emails) ? b.emails : []).map((e: unknown) => String(e || '').trim().toLowerCase()).filter((e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))].slice(0, 500) as string[];
    if (!emails.length) return json({ error: 'No email chosen.' }, 400);
    const out: { email: string; password: string; status: string }[] = [];
    for (const email of emails) {
      const password = makePassword();
      try {
        const { data: id, error: e1 } = await admin.rpc('pw_user_id', { p_email: email }); if (e1) throw e1;
        if (id) {
          const { error } = await admin.auth.admin.updateUserById(id as string, { password, email_confirm: true }); if (error) throw error;
          await admin.from('profiles').update({ pw_set_at: new Date().toISOString() }).eq('id', id as string);
          out.push({ email, password, status: 'Password set' });
        } else {
          const { data: emp } = await admin.from('employees').select('name').ilike('email', email).limit(1).maybeSingle();
          const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: (emp && emp.name) || email } });
          if (error) throw error;
          if (data.user) await admin.from('profiles').update({ pw_set_at: new Date().toISOString() }).eq('id', data.user.id);
          out.push({ email, password, status: 'Login created' });
        }
      } catch (e) { out.push({ email, password: '', status: 'Not done: ' + String((e as Error).message || e).slice(0, 200) }); }
    }
    return json({ rows: out, by: me.name || '' });
  } catch (e) { return json({ error: String((e as Error).message || e) }, 500); }
});
