// ExcellCore server function "seqrview-lookup" - ONE FILE, for pasting in the Supabase website (Edge Functions → Deploy a new function → Via Editor).
// Secret: SEQRVIEW_API_KEY (the seQRview Operator Lookup API key). Keep "Verify JWT" ON.
// ExcellCore: live SeQRView lookup by mobile number, through seQRview's Operator Lookup API (batch, up to 100 numbers per call).
// The API key stays here as a function secret, never in the browser.
// Secrets to set: SEQRVIEW_API_KEY   (optional: SEQRVIEW_BASE_URL)
// The API returns ONLY fully onboarded, active operators; every other valid number (not onboarded yet, unknown, or linked to
// more than one account) comes back as not found. So: found = Onboarded, not found = Not onboarded.
import { createClient } from 'npm:@supabase/supabase-js@2';
const BASE = Deno.env.get('SEQRVIEW_BASE_URL') ?? 'https://dashboard.seqrview.com';
/* Only a signed-in ExcellCore user with an active role may look people up. The public (publishable) key alone is not enough:
   it is in the browser code for everyone to see, so without this check anyone could read operators' names and ages by mobile number. */
async function callerRole(req: Request): Promise<string | null> {
  const auth = req.headers.get('Authorization') ?? '';
  if (!/^Bearer\s+eyJ/.test(auth)) return null;   // a user session token, not the publishable key
  const uc = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await uc.auth.getUser(); if (!u?.user) return null;
  const { data: role, error } = await uc.rpc('app_role'); return error ? null : (role as string | null);
}
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const last10 = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-10);
/* One call to the Operator Lookup API for up to 100 numbers. Returns number -> record (found) or null (not found / invalid).
   Only the fields ExcellCore uses are kept: the Aadhaar last 4 digits and the photo are never read or stored. */
export async function sqLookupBatch(mobiles: string[]): Promise<Record<string, any>> {
  const key = Deno.env.get('SEQRVIEW_API_KEY'); if (!key) throw new Error('SEQRVIEW_API_KEY secret is not set');
  const r = await fetch(`${BASE}/api/operators/export/v1/operators/lookup/`, {
    method: 'POST',
    headers: { 'X-Api-Key': key, 'X-Client-Name': 'ExcellCore', 'X-Device-Id': 'supabase-edge', 'Content-Type': 'application/json' },
    body: JSON.stringify({ mobiles }) });
  if (r.status === 429) throw new Error('SeQRView limit reached (60 calls a minute); try again in a minute');
  if (r.status === 401 || r.status === 403) throw new Error('SeQRView refused the API key (check the SEQRVIEW_API_KEY secret)');
  if (!r.ok) throw new Error(`SeQRView lookup failed (${r.status})`);
  const j = await r.json(), out: Record<string, any> = {};
  mobiles.forEach((m) => { out[m] = null; });
  for (const o of (j.found ?? [])) {
    const m = last10(o.mobile); if (!(m in out)) continue;
    out[m] = { name: String(o.name ?? ''), app_status: 'Onboarded', stage: 'PROFILE_COMPLETED', age: o.age === null || o.age === undefined ? '' : String(o.age),
      dob: String(o.dob ?? '').slice(0, 10), onboarded_on: String(o.onboarded_on ?? '').slice(0, 10) };
  }
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (!(await callerRole(req))) return reply({ error: 'Sign in first.' }, 401);
    const { mobiles } = await req.json();
    const list = [...new Set((mobiles ?? []).map(last10).filter((m: string) => m.length === 10))].slice(0, 100) as string[];   // the API takes 100 at a time
    const results = list.length ? await sqLookupBatch(list) : {};
    return reply({ results });
  } catch (e) { return reply({ error: String((e as Error).message) }, 400); }
});
