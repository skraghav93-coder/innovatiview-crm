// ExcellCore: place AI calls / click-to-call through the provider a Super Admin set up (Calling providers in the portal).
// The provider's key stays on the server (call_provider_secrets). Deploy: supabase functions deploy ai-calling
// Actions: call (one number or a filtered list from a sheet), format (Super Admin: fetch the provider's format), test (Super Admin: one test call).
import { handleDispatch } from '../_shared/ai-calling-core.ts';
import { CORS, makeDb, reply, userClient, webhookBase, whoIs } from '../_shared/ai-calling-db.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const uc = userClient(req.headers.get('Authorization'));
    const user = await whoIs(uc);
    const out = await handleDispatch(await req.json(), { user, db: makeDb(uc), fetch, uuid: () => crypto.randomUUID(), webhookBase });
    return reply(out.body, out.status);
  } catch (e) { return reply({ error: String((e as Error).message || e) }, 500); }
});
