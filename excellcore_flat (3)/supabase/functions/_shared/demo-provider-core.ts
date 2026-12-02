// ExcellCore DEMO calling provider: behaves like an AI voice-bot provider, for testing the AI calling set-up end to end,
// WITHOUT placing real phone calls and without any account or cost.
//   POST  {to, name, call_ref, callback_url, ...}  -> {success:true, call_id}; 5-15 s later the result is posted to callback_url
//   GET   ?format=1                                -> the fields it accepts (for "Fetch format")
//   GET   ?recording=<call_id>                     -> a short beep (WAV), so the recording link in the sheet opens
// The result depends on the LAST DIGIT of the number, so tests are repeatable:
//   0-4 going (with an ETA answer)  5 no_answer  6 busy  7 denied  8 wrong_number  9 any of these at random
// Results are only ever posted to this project's own ai-calling-webhook address.

export const OUTCOMES = ['going', 'going', 'going', 'going', 'going', 'no_answer', 'busy', 'denied', 'wrong_number'];
export const FORMAT = {
  provider: 'ExcellCore demo caller (no real calls)',
  variables: [{ name: 'to', note: 'mobile in +91 form' }, { name: 'name' }, { name: 'call_ref' }, { name: 'callback_url' }, { name: 'center_name' }, { name: 'exam_date' }, { name: 'sheet' }],
  reply: { success: true, call_id: 'demo-...' },
  webhook: { call_id: 'demo-...', call_ref: '...', status: 'going | no_answer | busy | denied | wrong_number', recording_url: 'https://...', answer: 'text', confirmation: 'Yes | No' },
};

export function outcomeFor(number: string, rnd = Math.random) {
  const d = +String(number).replace(/\D/g, '').slice(-1);
  const status = d === 9 ? OUTCOMES[Math.floor(rnd() * OUTCOMES.length)] : OUTCOMES[d] ?? 'going';
  const eta = 10 + Math.floor(rnd() * 50);
  const answer = status === 'going' ? `Yes, I will come. Reaching the center in about ${eta} minutes.` : status === 'denied' ? 'Not able to come for this exam.' : '';
  return { status, answer, confirmation: status === 'going' ? 'Yes' : status === 'denied' ? 'No' : '' };
}

export function allowedCallback(url: string, projectUrl: string) {
  try { const u = new URL(url), p = new URL(projectUrl); return u.protocol === 'https:' && u.host === p.host && u.pathname === '/functions/v1/ai-calling-webhook'; }
  catch { return false; }
}

// a 1 second 880 Hz beep, 8 kHz mono 8-bit WAV
export function beepWav(): Uint8Array {
  const rate = 8000, n = rate, buf = new Uint8Array(44 + n), dv = new DataView(buf.buffer);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) buf[o + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate, true); dv.setUint16(32, 1, true); dv.setUint16(34, 8, true); w(36, 'data'); dv.setUint32(40, n, true);
  for (let i = 0; i < n; i++) buf[44 + i] = 128 + Math.round(60 * Math.sin(2 * Math.PI * 880 * i / rate) * (i < n * 0.8 ? 1 : 0));
  return buf;
}

export async function handleDemo(req: { method: string; url: string; json: () => Promise<any> }, env: { projectUrl: string; post: (url: string, body: any) => Promise<void>; later: (p: Promise<any>) => void; sleep: (ms: number) => Promise<void>; id: () => string; rnd?: () => number }) {
  const u = new URL(req.url);
  if (req.method === 'GET') {
    if (u.searchParams.get('recording')) return { status: 200, wav: true };
    return { status: 200, body: FORMAT };
  }
  if (req.method !== 'POST') return { status: 405, body: { success: false, error: 'POST a call' } };
  const b = await req.json().catch(() => ({}));
  const calls: any[] = Array.isArray(b?.calls) ? b.calls : [b];   // one call, or {calls:[...]} for batch mode
  if (calls.length > 500) return { status: 400, body: { success: false, error: 'At most 500 calls per request' } };
  const out: any[] = [];
  for (const c of calls) {
    const to = String(c?.to ?? c?.number ?? ''), digits = to.replace(/\D/g, '');
    if (digits.length < 10) { out.push({ success: false, error: 'to: a mobile number is needed' }); continue; }
    if (!allowedCallback(String(c?.callback_url ?? ''), env.projectUrl)) { out.push({ success: false, error: 'callback_url must be this project\'s ai-calling-webhook address' }); continue; }
    const id = 'demo-' + env.id(), res = outcomeFor(digits, env.rnd);
    const delay = 5000 + Math.floor((env.rnd || Math.random)() * 10000);
    env.later((async () => {
      await env.sleep(delay);
      await env.post(String(c.callback_url), { call_id: id, call_ref: c.call_ref ?? null, status: res.status, answer: res.answer, confirmation: res.confirmation,
        recording_url: res.status === 'going' || res.status === 'denied' ? `${env.projectUrl}/functions/v1/demo-call-provider?recording=${id}` : '', duration_sec: res.status === 'going' ? 42 : 0 });
    })());
    out.push({ success: true, call_id: id, to: '+91' + digits.slice(-10), expected: res.status, result_in_seconds: Math.round(delay / 1000) });
  }
  return { status: 200, body: Array.isArray(b?.calls) ? { success: out.some((x) => x.success), calls: out } : out[0] };
}
