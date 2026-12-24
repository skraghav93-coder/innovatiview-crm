// ExcellCore server function "daily-alerts" - ONE FILE, for pasting in the Supabase website (Edge Functions → Deploy a new function → Via Editor).
// Same code as supabase/functions/daily-alerts/index.ts and its _shared files.
import { createClient } from 'npm:@supabase/supabase-js@2';

// ===== daily-alerts/index.ts =====
// ExcellCore daily alert e-mail (Supabase Edge Function). Deploy:  supabase functions deploy daily-alerts --no-verify-jwt
// Secrets: BACKUP_TOKEN (the same schedule token as the backup), RESEND_API_KEY and ALERT_FROM (e.g. "ExcellCore <alerts@yourdomain>")
// Each RM / AM / PM gets one e-mail with what is still open in their centers for the next 3 days. Nothing is sent when nothing is open.
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const TOKEN = Deno.env.get('BACKUP_TOKEN') ?? '', KEY = Deno.env.get('RESEND_API_KEY') ?? '', FROM = Deno.env.get('ALERT_FROM') ?? '';
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const reply = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });

export function digests(items: any[]) {
  const by = new Map<string, { name: string; rows: any[] }>();
  for (const i of items) { if (!i.email) continue; const k = String(i.email).toLowerCase(); if (!by.has(k)) by.set(k, { name: i.name, rows: [] }); by.get(k)!.rows.push(i); }
  return [...by.entries()].map(([email, v]) => ({
    email, subject: `ExcellCore: ${v.rows.length} open item(s) for the next 3 days`,
    html: `<p>Hello ${esc(v.name)},</p><p>These are still open in your centers:</p><table border="1" cellpadding="5" style="border-collapse:collapse;font-family:Arial;font-size:13px"><tr><th>Exam date</th><th>Project</th><th>Center</th><th>What</th></tr>${
      v.rows.sort((a, b) => String(a.exam_date).localeCompare(String(b.exam_date))).map((r) => `<tr><td>${esc(r.exam_date)}</td><td>${esc(r.project_code)}</td><td>${esc(r.center_code)}</td><td>${esc(r.kind)}: ${esc(r.detail)}</td></tr>`).join('')}</table><p>Open ExcellCore, "My day", for details.</p>`,
  }));
}

/* [47] project status from the exam dates (the screens do the same): Active from 7 days before the first exam date, Completed after the
   last one, Upcoming before; Postponed / Cancelled / Archived stay as set. Runs with the daily schedule, before the mails. */
async function autoStatus() {
  const { data, error } = await admin.from('projects').select('code,status,start_date,end_date,details'); if (error) return { error: error.message };
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10), iso = (d: Date) => d.toISOString().slice(0, 10), changed: string[] = [];
  for (const p of data ?? []) {
    if (['Postponed', 'Cancelled', 'Archived'].includes(p.status)) continue;
    let ds = [...new Set(((p.details || {}).dates || []).filter((d: any) => /^\d{4}-\d{2}-\d{2}$/.test(String(d))))].sort() as string[];
    if (!ds.length && p.start_date) ds = [String(p.start_date).slice(0, 10), String(p.end_date || p.start_date).slice(0, 10)].sort();
    if (!ds.length) continue;
    const f = new Date(ds[0] + 'T00:00:00Z'); f.setUTCDate(f.getUTCDate() - 7);
    const st = today > ds[ds.length - 1] ? 'Completed' : today >= iso(f) ? 'Active' : 'Upcoming';
    if (st !== p.status) { const { error: e2 } = await admin.from('projects').update({ status: st, details: { ...(p.details || {}), status: st } }).eq('code', p.code); if (!e2) changed.push(p.code + ' → ' + st); }
  }
  return { changed };
}

Deno.serve(async (req) => {
  const t = req.headers.get('x-backup-token') ?? '';
  if (!TOKEN || t !== TOKEN) return reply({ error: 'Not allowed' }, 401);
  const status = await autoStatus();
  if (!KEY || !FROM) return reply({ status, error: 'Set RESEND_API_KEY and ALERT_FROM first' }, 400);
  const { data, error } = await admin.rpc('alert_items', { p_days: 3 }); if (error) return reply({ error: error.message }, 500);
  let sent = 0; const failed: string[] = [];
  for (const d of digests(data ?? [])) {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: FROM, to: [d.email], subject: d.subject, html: d.html }) });
    if (r.ok) sent++; else failed.push(d.email + ': ' + r.status);
  }
  return reply({ status, sent, failed });
});
