// ExcellCore: results from an AI calling provider. The provider calls this address when a call ends:
//   https://<project>.supabase.co/functions/v1/ai-calling-webhook?p=<provider id>&t=<token>   (shown in Calling providers)
// The token is checked; the result is matched to our call (call_ref or the provider's call id) and written into the AI columns.
// Deploy WITHOUT the Supabase login check (the provider has no portal login):  supabase functions deploy ai-calling-webhook --no-verify-jwt
import { handleWebhook } from '../_shared/ai-calling-core.ts';
import { CORS, makeDb, reply } from '../_shared/ai-calling-db.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const u = new URL(req.url), text = await req.text();
    let payload: unknown; try { payload = JSON.parse(text); } catch { payload = Object.fromEntries(new URLSearchParams(text)); }   // JSON, or a plain form post
    const out = await handleWebhook({ p: u.searchParams.get('p'), t: u.searchParams.get('t'), ref: u.searchParams.get('ref') }, payload, { db: makeDb() });
    return reply(out.body, out.status);
  } catch (e) { return reply({ error: String((e as Error).message || e) }, 500); }
});
