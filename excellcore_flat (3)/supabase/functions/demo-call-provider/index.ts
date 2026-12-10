// ExcellCore demo calling provider (no real calls; for testing). Deploy:  supabase functions deploy demo-call-provider --no-verify-jwt
// Add it in the portal: Calling providers -> "+ Add demo provider".
import { handleDemo, beepWav } from '../_shared/demo-provider-core.ts';
const PROJECT = Deno.env.get('SUPABASE_URL')!;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const r = await handleDemo({ method: req.method, url: req.url, json: () => req.json() }, {
    projectUrl: PROJECT,
    post: async (url, body) => { await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {}); },
    later: (p) => { const rt = (globalThis as any).EdgeRuntime; if (rt && rt.waitUntil) rt.waitUntil(p); },
    sleep: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    id: () => crypto.randomUUID().slice(0, 8),
  });
  if ((r as any).wav) return new Response(beepWav(), { headers: { ...CORS, 'Content-Type': 'audio/wav' } });
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { ...CORS, 'Content-Type': 'application/json' } });
});
