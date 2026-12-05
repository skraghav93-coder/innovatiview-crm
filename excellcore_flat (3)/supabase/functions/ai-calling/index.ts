// ExcellCore: place AI calls / click-to-call through the provider a Super Admin set up (Calling providers in the portal).
// The provider's key stays on the server (call_provider_secrets). Deploy: supabase functions deploy ai-calling
// Actions: call (one number or a filtered list from a sheet), format (Super Admin: fetch the provider's format), test (Super Admin: one test call),
//          poll (ask providers without a webhook about unfinished calls), recording (play a recording the provider only gives with its key),
//          drain (send calls waiting their turn at a provider with a calls-per-minute limit, e.g. Vocalis AI: 30 a minute).
// The schedule (x-sync-token header = the SYNC_TOKEN secret) may only drain and poll.
import { handleDispatch } from '../_shared/ai-calling-core.ts';
import { CORS, makeDb, reply, userClient, webhookBase, whoIs } from '../_shared/ai-calling-db.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const uc = userClient(req.headers.get('Authorization'));
    const tok = Deno.env.get('SYNC_TOKEN') ?? '', given = req.headers.get('x-sync-token') ?? '';
    const user = tok && given && tok.length === given.length && tok === given ? { id: null, email: 'schedule', name: 'Schedule', role: 'Schedule', agent_number: '' } : await whoIs(uc);
    const out = await handleDispatch(await req.json(), { user, db: makeDb(uc), fetch, uuid: () => crypto.randomUUID(), webhookBase });
    if ((out as any).raw) return new Response((out as any).raw, { status: 200, headers: { ...CORS, 'Content-Type': 'application/octet-stream', 'X-Audio-Type': (out as any).type || 'audio/mpeg' } });   // a recording
    return reply(out.body, out.status);
  } catch (e) { return reply({ error: String((e as Error).message || e) }, 500); }
});
