// ExcellCore server function "harry-sync": reads Harry (Trustview) reports and saves them in the database - replaces the Device Master
// Google Sheet and its Apps Scripts (Stats_Center, Opr_Summary, Sync_Pending, Harry_CSR, Non_Aadhaar_Enrollments, Working Device,
// Transaction_Modality_Summary, failure reasons, Shift_Enrollment, Harry_DD, Harry_Training, Harry_Aadhaar_Training, MDM).
//
// Shifts and tokens come from harry_shifts (Device master → Harry setup); a token is per project, day and shift and never leaves the
// server. One exam shift (ES) run fetches: centre, operator_details, pending_sync_status, csr, biometric_enrollments, transactions,
// datadownload. One training shift (TS) run fetches: biometric_enrollments, transactions. Results go to harry_center (per center),
// harry_summary (per shift), harry_devices (devices seen) and, for TV Data Download Calling, the four device-count columns.
//
// Body:
//   { action: 'sync', project_id, shift_row_id? , all? }  Super Admin / Admin / the project's PM. No shift_row_id: the current shift(s)
//                                                          and every exam shift of today. all: every shift of the project (as time allows).
//   { action: 'test', project_id, shift_row_id }          checks the token and shift id (fetches the centre report, saves nothing).
//   { action: 'auto' }                                     the schedule (x-sync-token header): every project with Automatic refresh ON
//                                                          whose "every N minutes" has passed.
// Secrets: SYNC_TOKEN (same as seqrview-sync; only needed for the schedule). Optional HARRY_BASE_URL.
// Deploy with "Verify JWT" OFF (the schedule has no user login; the function checks the caller itself).
import { createClient } from 'npm:@supabase/supabase-js@2';
const API = Deno.env.get('HARRY_BASE_URL') ?? 'https://trustview.in/api/exa/exceldownload';
const URL_ = Deno.env.get('SUPABASE_URL')!, ANON = Deno.env.get('SUPABASE_ANON_KEY')!, SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sync-token', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const RUN_MS = 120_000, LIST_CAP = 300;

/* ---------- who is calling ---------- */
type Caller = { schedule: boolean; name: string; projects: Set<string> | 'all' };
async function caller(req: Request): Promise<Caller | null> {
  const tok = Deno.env.get('SYNC_TOKEN') ?? '', given = req.headers.get('x-sync-token') ?? '';
  if (tok && given && tok.length === given.length && tok === given) return { schedule: true, name: 'Schedule', projects: 'all' };
  const auth = req.headers.get('Authorization') ?? ''; if (!/^Bearer\s+eyJ/.test(auth)) return null;
  const uc = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await uc.auth.getUser(); if (!u?.user) return null;
  const { data: role } = await uc.rpc('app_role'); const r = String(role ?? '');
  const name = u.user.email ?? 'user';
  if (r === 'Super Admin' || r === 'Admin') return { schedule: false, name, projects: 'all' };
  if (r === 'Project Manager') { const { data } = await uc.rpc('ec_pm_projects'); return { schedule: false, name, projects: new Set(((data ?? []) as unknown[]).map((x: any) => typeof x === 'string' ? x : Object.values(x)[0] as string)) }; }
  return null;
}
const mayUse = (c: Caller, pid: string) => c.projects === 'all' || c.projects.has(pid);

/* ---------- CSV ---------- */
function parseCsv(text: string): string[][] {
  const out: string[][] = []; let row: string[] = [], f = '', q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; continue; }
    if (ch === '"') q = true; else if (ch === ',') { row.push(f); f = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(f); f = ''; if (row.length > 1 || row[0] !== '') out.push(row); row = []; }
    else f += ch;
  }
  if (f !== '' || row.length) { row.push(f); if (row.length > 1 || row[0] !== '') out.push(row); }
  return out;
}
const norm = (t: unknown) => String(t ?? '').toLowerCase().trim().replace(/\s+/g, ' ');
type Tbl = { rows: string[][]; col: (aliases: string[]) => number; headers: string[] };
function table(csv: string[][]): Tbl {
  const headers = (csv[0] ?? []).map(norm), rows = csv.slice(1);
  return { rows, headers, col: (al) => { for (const a of al) { const i = headers.indexOf(norm(a)); if (i >= 0) return i; } return -1; } };
}
async function report(shiftId: string, token: string, type: string): Promise<Tbl> {
  const r = await fetch(`${API}?shift=${encodeURIComponent(shiftId)}&type=${encodeURIComponent(type)}&format=csv`, { headers: { token } });
  if (r.status === 401 || r.status === 403) throw new Error(`Harry refused the token (${r.status})`);
  if (!r.ok) throw new Error(`Harry ${type}: HTTP ${r.status}`);
  const txt = await r.text();
  if (/^\s*[{<]/.test(txt) && !/,/.test(txt.split('\n')[0] ?? '')) throw new Error(`Harry ${type}: not a CSV (${txt.slice(0, 120).replace(/\s+/g, ' ')})`);
  return table(parseCsv(txt));
}

/* ---------- helpers ---------- */
const H = {
  centre: ['centre code', 'center code', 'centre', 'center', 'centre_code', 'center_code'],
  device: ['device', 'devices', 'device id', 'deviceid', 'device_id'],
  devId: ['device id', 'deviceid', 'device_id', 'device', 'device no', 'device number', 'device serial', 'imei', 'imei no', 'imei number', 'serial no', 'serial number', 'serial'],
  bio: ['biodevice', 'bio device', 'bio_device', 'bio-device', 'biometric device', 'bio device id', 'biodeviceid', 'bio_device_id', 'bio-device id', 'biodevice id'],
  roll: ['roll number', 'roll no', 'rollno', 'roll_no', 'roll no.', 'roll num', 'roll num.'],
};
const num = (v: unknown) => { const m = String(v ?? '').replace(/,/g, '').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : 0; };
const cell = (r: string[], i: number) => i >= 0 ? String(r[i] ?? '').trim() : '';
const YES = ['yes', 'y', 'true', '1'], NO = ['no', 'n', 'false', '0'];
const cap = (a: string[]) => a.length > LIST_CAP ? a.slice(0, LIST_CAP) : a;
const secsOfDay = (v: string) => { const m = String(v).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/); return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+(m[3] ?? 0)) : null; };
function need(t: Tbl, what: string, idx: number) { if (idx < 0) throw new Error(`Harry ${what}: column not found (headers: ${t.headers.slice(0, 20).join(', ')})`); return idx; }

type Acc = Map<string, Record<string, unknown>>;
const at = (m: Acc, c: string) => { let o = m.get(c); if (!o) { o = {}; m.set(c, o); } return o; };

/* each report → the keys it owns (so a center missing from a fetched report gets them reset to 0 / empty) */
const KEYS: Record<string, Record<string, unknown>> = {
  centre: { devices: 0, total: 0, present: 0, csr_count: 0, fr: 0, aadhaar: 0, non_aadhaar: 0 },
  operator_details: { op_inv: 0, op_phone: 0, op_dev: 0, op_dev_enr: 0 },
  pending_sync_status: { unsynced: 0, synced: 0, sync_devices: 0, sync_as_on: null },
  csr: { csr_n: 0, csr_v: 0, csr_first: null, csr_last: null },
  biometric_enrollments: { en_dev: 0, en_bio: 0, photo_yes: 0, photo_no: 0, scan_yes: 0, scan_no: 0, na_n: 0, na_rolls: [] },
  transactions: { tx_face: 0, tx_iris: 0, tx_fp: 0, tx_uniq: 0, tx_fail: 0 },
  datadownload: { dd_dev: 0, dd_battery: null, dd_secs: null },
};

/* ---------- one exam shift ---------- */
async function syncExam(sh: any, pid: string) {
  const out: Acc = new Map(), rolls = new Map<string, Set<string>>(), ok: string[] = [], errs: string[] = [], counts: Record<string, number> = {};
  const devs: any[] = []; let summary: Record<string, unknown> | null = null;
  const run = async (type: string, fn: (t: Tbl) => void) => {
    try { const t = await report(sh.shift_id, sh.token, type); fn(t); ok.push(type); counts[type] = t.rows.length; }
    catch (e) { errs.push((e as Error).message); }
  };
  await Promise.all([
    run('centre', (t) => {   // Stats_Center
      const c = need(t, 'centre', t.col(H.centre)), dv = t.col(['devices', 'device']), to = t.col(['total']), pr = t.col(['present']),
        cs = t.col(['csr count', 'csr_count']), fr = t.col(['fr count', 'fr_count', 'fr match', 'fr_match']), aa = t.col(['aadhaar', 'adhaar', 'aadhar']), na = t.col(['nonaadhaar', 'non aadhaar', 'non-aadhaar', 'non_aadhaar']);
      for (const r of t.rows) { const k = cell(r, c); if (!k) continue; const o = at(out, k);
        o.devices = num(cell(r, dv)); o.total = num(cell(r, to)); o.present = num(cell(r, pr)); o.csr_count = num(cell(r, cs)); o.fr = num(cell(r, fr)); o.aadhaar = num(cell(r, aa)); o.non_aadhaar = num(cell(r, na)); }
    }),
    run('operator_details', (t) => {   // Opr_Summary: unique INV ID / phone / device, devices with enrollments
      const c = need(t, 'operator_details', t.col(['center', 'centre', 'centre code', 'center code'])), inv = t.col(['inv id', 'invid', 'inv_id', 'investigator id']),
        ph = t.col(['phone', 'phone number', 'mobile', 'mobile number']), dv = t.col(['device', 'devices']), en = t.col(['enrollment count', 'enrollment_count', 'enrolment count', 'enrolment_count']);
      const g = new Map<string, { inv: Set<string>; ph: Set<string>; dv: Set<string>; de: Set<string> }>();
      for (const r of t.rows) { const k = cell(r, c); if (!k) continue; let x = g.get(k); if (!x) { x = { inv: new Set(), ph: new Set(), dv: new Set(), de: new Set() }; g.set(k, x); }
        const i = cell(r, inv), p = cell(r, ph), d = cell(r, dv); if (i) x.inv.add(i); if (p) x.ph.add(p); if (d) { x.dv.add(d); if (num(cell(r, en)) > 0) x.de.add(d); } }
      g.forEach((x, k) => Object.assign(at(out, k), { op_inv: x.inv.size, op_phone: x.ph.size, op_dev: x.dv.size, op_dev_enr: x.de.size }));
    }),
    run('pending_sync_status', (t) => {   // Sync_Pending
      const c = need(t, 'pending_sync_status', t.col(['center', 'centre', 'center code', 'centre code'])), un = t.col(['unsynced', 'un-synced', 'un synced']), sy = t.col(['synced']),
        dv = t.col(['device']), as = t.col(['status as on', 'status_as_on']);
      for (const r of t.rows) { const k = cell(r, c); if (!k) continue; const o = at(out, k);
        o.unsynced = num(o.unsynced) + num(cell(r, un)); o.synced = num(o.synced) + num(cell(r, sy)); if (cell(r, dv)) o.sync_devices = num(o.sync_devices) + 1;
        const a = cell(r, as); if (a && (!o.sync_as_on || a > String(o.sync_as_on))) o.sync_as_on = a; }
    }),
    run('csr', (t) => {   // Harry_CSR + the "first / last CSR update" times
      const c = need(t, 'csr', t.col(['centre code', 'center code'])), ve = t.col(['verified']), up = t.col(['updated at', 'updated_at', 'updatedat']);
      for (const r of t.rows) { const k = cell(r, c); if (!k) continue; const o = at(out, k);
        o.csr_n = num(o.csr_n) + 1; if (YES.includes(cell(r, ve).toLowerCase())) o.csr_v = num(o.csr_v) + 1;
        const u = cell(r, up); if (u) { if (!o.csr_first || u < String(o.csr_first)) o.csr_first = u; if (!o.csr_last || u > String(o.csr_last)) o.csr_last = u; } }
    }),
    run('biometric_enrollments', (t) => {   // Non_Aadhaar_Enrollments + Working Device + Shift_Enrollment + MDM (enrollments)
      const c = need(t, 'biometric_enrollments', t.col(H.centre)), dv = t.col(H.device), bi = t.col(H.bio), pm = t.col(['photo matched', 'photo_matched', 'photomatched', 'photo match']),
        sc = t.col(['scanned', 'scan', 'is scanned']), am = t.col(['auth mode', 'authmode', 'auth_mode', 'authentication mode']), ro = t.col(H.roll);
      const g = new Map<string, { dv: Set<string>; bi: Set<string>; py: number; pn: number; sy: number; sn: number; a: Set<string>; n: Set<string> }>();
      for (const r of t.rows) { const k = cell(r, c); if (!k) continue; let x = g.get(k); if (!x) { x = { dv: new Set(), bi: new Set(), py: 0, pn: 0, sy: 0, sn: 0, a: new Set(), n: new Set() }; g.set(k, x); }
        const d = cell(r, dv), b = cell(r, bi), p = cell(r, pm).toLowerCase(), s = cell(r, sc).toLowerCase(), roll = cell(r, ro);
        if (d) x.dv.add(d); if (b) x.bi.add(b);
        if (YES.includes(p)) x.py++; else if (NO.includes(p)) x.pn++;
        if (YES.includes(s)) x.sy++; else if (NO.includes(s)) x.sn++;
        if (roll) { if (!rolls.has(k)) rolls.set(k, new Set()); rolls.get(k)!.add(roll);
          if (am >= 0) { if (['aadhar', 'aadhaar'].includes(cell(r, am).toLowerCase())) x.a.add(roll); else x.n.add(roll); } } }
      g.forEach((x, k) => { const na = [...x.n].filter((r) => !x.a.has(r));
        Object.assign(at(out, k), { en_dev: x.dv.size, en_bio: x.bi.size, photo_yes: x.py, photo_no: x.pn, scan_yes: x.sy, scan_no: x.sn, na_n: na.length, na_rolls: cap(na) });
        x.dv.forEach((d) => devs.push({ src: 'enroll', center_code: k, device_id: d })); });
    }),
    run('transactions', (t) => {   // Transaction_Modality_Summary (Face > Iris > Fingerprint, each roll once) + failure reasons
      const c = t.col(H.centre), ro = need(t, 'transactions', t.col(['roll no', 'rollno', 'roll_no', 'roll number'])), rs = need(t, 'transactions', t.col(['response'])),
        mo = t.col(['modality']), re = t.col(['reason']);
      const MOD = (v: string) => { const m = v.toUpperCase().replace(/_KYC$/, ''); return m === 'FINGER PRINT' ? 'FINGERPRINT' : m; };
      const succ = new Map<string, Set<string>>(), rollC = new Map<string, string>(), fails = new Map<string, Map<string, Set<string>>>(); let okRows = 0;
      for (const r of t.rows) { const roll = cell(r, ro); if (!roll) continue; const k = cell(r, c), m = MOD(cell(r, mo)); if (k) rollC.set(roll, k);
        if (cell(r, rs).toUpperCase() === 'SUCCESS') { okRows++; if (!succ.has(roll)) succ.set(roll, new Set()); succ.get(roll)!.add(m); }
        else { const why = cell(r, re) || '(no reason)'; if (!fails.has(roll)) fails.set(roll, new Map()); const f = fails.get(roll)!; if (!f.has(why)) f.set(why, new Set()); f.get(why)!.add(m); } }
      const s = { uniq: succ.size, success_rows: okRows, face: 0, iris: 0, fp: 0, reasons: {} as Record<string, { total: number; face: number; iris: number; fp: number }>, failed_rolls: 0 };
      const per = new Map<string, { f: number; i: number; p: number; u: number; x: number }>(), pc = (k: string) => { let o = per.get(k); if (!o) { o = { f: 0, i: 0, p: 0, u: 0, x: 0 }; per.set(k, o); } return o; };
      succ.forEach((ms, roll) => { const o = pc(rollC.get(roll) ?? ''); o.u++;
        if (ms.has('FACE')) { s.face++; o.f++; } else if (ms.has('IRIS')) { s.iris++; o.i++; } else if (ms.has('FINGERPRINT')) { s.fp++; o.p++; } });
      fails.forEach((f, roll) => { if (succ.has(roll)) return; s.failed_rolls++; pc(rollC.get(roll) ?? '').x++;
        f.forEach((ms, why) => { const q = (s.reasons[why] = s.reasons[why] ?? { total: 0, face: 0, iris: 0, fp: 0 }); q.total++; if (ms.has('FACE')) q.face++; if (ms.has('IRIS')) q.iris++; if (ms.has('FINGERPRINT')) q.fp++; }); });
      per.forEach((o, k) => { if (k) Object.assign(at(out, k), { tx_face: o.f, tx_iris: o.i, tx_fp: o.p, tx_uniq: o.u, tx_fail: o.x }); });
      summary = s;
    }),
    run('datadownload', (t) => {   // Harry_DD + MDM (data download): unique devices, average battery and download time
      const c = need(t, 'datadownload', t.col(H.centre)), dv = t.col(H.devId), ba = t.col(['battery', 'battery %', 'battery percent', 'battery level']), tm = t.col(['download time', 'download_time', 'downloadtime']);
      const g = new Map<string, { d: Map<string, { b: number | null; s: number | null }>; bs: number; bn: number; ts: number; tn: number }>();
      t.rows.forEach((r, i) => { const k = cell(r, c); if (!k) return; let x = g.get(k); if (!x) { x = { d: new Map(), bs: 0, bn: 0, ts: 0, tn: 0 }; g.set(k, x); }
        const id = cell(r, dv) || ('row' + i), bv = cell(r, ba), b = bv === '' ? null : num(bv), sec = secsOfDay(cell(r, tm));
        x.d.set(id, { b, s: sec }); if (b !== null) { x.bs += b; x.bn++; } if (sec !== null) { x.ts += sec; x.tn++; } });
      g.forEach((x, k) => { Object.assign(at(out, k), { dd_dev: x.d.size, dd_battery: x.bn ? Math.round(x.bs / x.bn * 10) / 10 : null, dd_secs: x.tn ? Math.round(x.ts / x.tn) : null });
        x.d.forEach((v, id) => { if (!id.startsWith('row')) devs.push({ src: 'dd', center_code: k, device_id: id, battery: v.b, dl_secs: v.s }); }); });
    }),
  ]);
  if (!ok.length) return { ok, errs, counts, centers: 0 };

  // every center of this shift gets the keys of each fetched report (missing from the report = 0 / empty now)
  const { data: old } = await admin.from('harry_center').select('center_code').eq('project_id', pid).eq('exam_date', sh.exam_date).eq('shift', sh.shift);
  const all = new Set<string>([...out.keys(), ...((old ?? []) as any[]).map((r) => r.center_code)]);
  const rows: any[] = [];
  all.forEach((k) => { const d: Record<string, unknown> = {}; ok.forEach((t) => Object.assign(d, KEYS[t])); Object.assign(d, out.get(k) ?? {}); d.synced_at = new Date().toISOString();
    const r: any = { c: k, d }; if (ok.includes('biometric_enrollments')) r.rolls = [...(rolls.get(k) ?? [])]; rows.push(r); });
  for (let i = 0; i < rows.length; i += 400) { const { error } = await admin.rpc('harry_merge', { pid, dt: sh.exam_date, sh: sh.shift, rows: rows.slice(i, i + 400) }); if (error) throw new Error('Saving: ' + error.message); }
  if (summary) await admin.from('harry_summary').upsert({ project_id: pid, exam_date: sh.exam_date, shift: sh.shift, d: summary, updated_at: new Date().toISOString() });
  await saveDevices(pid, devs.map((d) => ({ ...d, exam_date: sh.exam_date, shift: sh.shift })), [...(ok.includes('datadownload') ? ['dd'] : []), ...(ok.includes('biometric_enrollments') ? ['enroll'] : [])], sh.exam_date, sh.shift);
  if (ok.includes('biometric_enrollments')) await shiftMismatch(pid, sh);
  return { ok, errs, counts, centers: rows.length };
}

/* devices: a source re-fetched for a shift replaces what that shift said before (other shifts keep theirs) */
async function saveDevices(pid: string, devs: any[], srcs: string[], date: string, shift: string) {
  for (const s of srcs) await admin.from('harry_devices').delete().eq('project_id', pid).eq('src', s).eq('exam_date', date).eq('shift', shift);
  devs = devs.filter((d) => srcs.includes(d.src));
  const now = new Date().toISOString(), uniq = new Map<string, any>();
  devs.forEach((d) => uniq.set(d.src + '|' + d.center_code + '|' + d.device_id, { project_id: pid, updated_at: now, bio_device: null, battery: null, dl_secs: null, ...d }));
  const list = [...uniq.values()];
  for (let i = 0; i < list.length; i += 1000) { const { error } = await admin.from('harry_devices').upsert(list.slice(i, i + 1000), { onConflict: 'project_id,src,center_code,device_id' }); if (error) throw new Error('Saving devices: ' + error.message); }
}

/* Shift_Enrollment: roll numbers enrolled in this shift but not in the next / previous exam shift of the same day */
async function shiftMismatch(pid: string, sh: any) {
  const { data: sibs } = await admin.from('harry_shifts').select('shift').eq('project_id', pid).eq('kind', 'ES').eq('exam_date', sh.exam_date);
  const order = [...new Set(((sibs ?? []) as any[]).map((s) => s.shift))].sort((a, b) => (+String(a).replace(/\D/g, '') || 0) - (+String(b).replace(/\D/g, '') || 0));
  const i = order.indexOf(sh.shift); if (i < 0) return;
  const load = async (s: string) => { const m = new Map<string, Set<string>>(); for (let f = 0; ; f += 1000) {
    const { data } = await admin.from('harry_center').select('center_code,rolls').eq('project_id', pid).eq('exam_date', sh.exam_date).eq('shift', s).not('rolls', 'is', null).range(f, f + 999);
    ((data ?? []) as any[]).forEach((r) => m.set(r.center_code, new Set(r.rolls ?? []))); if (!data || data.length < 1000) break; } return m; };
  const me = await load(sh.shift), prev = i > 0 ? await load(order[i - 1]) : null, next = i < order.length - 1 ? await load(order[i + 1]) : null;
  const diff = (a: Set<string> | undefined, b: Set<string> | undefined) => a && b ? [...a].filter((x) => !b.has(x)) : null;
  const mine: any[] = [], others = new Map<string, any[]>();
  const put = (s: string, c: string, d: Record<string, unknown>) => { if (s === sh.shift) mine.push({ c, d }); else { if (!others.has(s)) others.set(s, []); others.get(s)!.push({ c, d }); } };
  const pair = (a: string, A: Map<string, Set<string>>, b: string, B: Map<string, Set<string>>) => {   // a before b
    new Set([...A.keys(), ...B.keys()]).forEach((c) => {
      const an = diff(A.get(c) ?? new Set(), B.get(c) ?? new Set()), bn = diff(B.get(c) ?? new Set(), A.get(c) ?? new Set());
      if (A.has(c)) put(a, c, { x_next: an!.length, x_next_rolls: cap(an!), x_next_shift: b });
      if (B.has(c)) put(b, c, { x_prev: bn!.length, x_prev_rolls: cap(bn!), x_prev_shift: a });
    }); };
  if (prev) pair(order[i - 1], prev, sh.shift, me);
  if (next) pair(sh.shift, me, order[i + 1], next);
  const save = async (s: string, rows: any[]) => { for (let j = 0; j < rows.length; j += 400) await admin.rpc('harry_merge', { pid, dt: sh.exam_date, sh: s, rows: rows.slice(j, j + 400) }); };
  await save(sh.shift, mine); for (const [s, rows] of others) await save(s, rows);
}

/* ---------- one training shift (Harry_Training, Harry_Aadhaar_Training) ---------- */
async function syncTraining(sh: any, pid: string) {
  const ok: string[] = [], errs: string[] = [], counts: Record<string, number> = {}, devs: any[] = [], out: Acc = new Map();
  const run = async (type: string, fn: (t: Tbl) => void) => { try { const t = await report(sh.shift_id, sh.token, type); fn(t); ok.push(type); counts[type] = t.rows.length; } catch (e) { errs.push((e as Error).message); } };
  await Promise.all([
    run('biometric_enrollments', (t) => { const c = need(t, 'biometric_enrollments', t.col(H.centre)), dv = t.col(H.device), bi = t.col(H.bio);
      const g = new Map<string, Map<string, string>>(), gb = new Map<string, Set<string>>();
      for (const r of t.rows) { const k = cell(r, c), d = cell(r, dv), b = cell(r, bi); if (!k) continue; if (!g.has(k)) { g.set(k, new Map()); gb.set(k, new Set()); } if (d && !g.get(k)!.has(d)) g.get(k)!.set(d, b); if (b) gb.get(k)!.add(b); }
      g.forEach((m, k) => { Object.assign(at(out, k), { tr_dev: m.size, tr_bio: gb.get(k)!.size }); m.forEach((b, d) => devs.push({ src: 'train', center_code: k, device_id: d, bio_device: b || null })); }); }),
    run('transactions', (t) => { const c = need(t, 'transactions', t.col(H.centre)), dv = t.col(['device id', 'deviceid', 'device_id', 'device-id', 'device']);
      const g = new Map<string, Set<string>>();
      for (const r of t.rows) { const k = cell(r, c), d = cell(r, dv); if (!k || !d) continue; if (!g.has(k)) g.set(k, new Set()); g.get(k)!.add(d); }
      g.forEach((s, k) => { Object.assign(at(out, k), { tr_tx_dev: s.size }); s.forEach((d) => devs.push({ src: 'train_tx', center_code: k, device_id: d })); }); }),
  ]);
  if (!ok.length) return { ok, errs, counts, centers: 0 };
  const rows: any[] = []; out.forEach((d, c) => rows.push({ c, d: { ...(ok.includes('biometric_enrollments') ? { tr_dev: 0, tr_bio: 0 } : {}), ...(ok.includes('transactions') ? { tr_tx_dev: 0 } : {}), ...d, synced_at: new Date().toISOString() } }));
  for (let i = 0; i < rows.length; i += 400) { const { error } = await admin.rpc('harry_merge', { pid, dt: sh.exam_date, sh: 'TS', rows: rows.slice(i, i + 400) }); if (error) throw new Error('Saving: ' + error.message); }
  await saveDevices(pid, devs.map((d) => ({ ...d, exam_date: sh.exam_date, shift: 'TS' })), [...(ok.includes('biometric_enrollments') ? ['train'] : []), ...(ok.includes('transactions') ? ['train_tx'] : [])], sh.exam_date, 'TS');
  return { ok, errs, counts, centers: rows.length };
}

async function syncOne(sh: any) {
  const pid = sh.project_id;
  if (!sh.token) { await mark(sh, 'failed', 'No token for this shift', null); return { shift: label(sh), status: 'failed', error: 'No token for this shift' }; }
  try {
    const r = sh.kind === 'TS' ? await syncTraining(sh, pid) : await syncExam(sh, pid);
    const status = !r.ok.length ? 'failed' : r.errs.length ? 'partial' : 'ok';
    await mark(sh, status, r.errs.join(' | ') || null, { ...r.counts, centers: r.centers });
    return { shift: label(sh), status, centers: r.centers, counts: r.counts, error: r.errs.join(' | ') || undefined };
  } catch (e) { const m = (e as Error).message; await mark(sh, 'failed', m, null); return { shift: label(sh), status: 'failed', error: m }; }
}
const label = (sh: any) => `${sh.kind} ${sh.exam_date}${sh.shift ? ' ' + sh.shift : ''} (${sh.shift_id})`;
async function mark(sh: any, status: string, err: string | null, counts: unknown) {
  await admin.from('harry_shifts').update({ last_sync_at: new Date().toISOString(), last_status: status, last_error: err, ...(counts ? { last_counts: counts } : {}) }).eq('id', sh.id);
}
const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

/* which shifts a normal sync covers: the current one(s) and today's exam shifts */
async function dueShifts(pid: string, all = false) {
  const { data, error } = await admin.from('harry_shifts').select('*').eq('project_id', pid).order('exam_date').order('shift');
  if (error) throw new Error(error.message);
  const list = (data ?? []) as any[]; if (all) return list;
  const t = todayIST();
  return list.filter((s) => s.is_current || (s.kind === 'ES' && s.exam_date === t));
}

async function syncProject(pid: string, shifts: any[], start: number) {
  const results: any[] = []; let left = 0;
  for (const sh of shifts) { if (Date.now() - start > RUN_MS) { left++; continue; } results.push(await syncOne(sh)); }
  if (results.length) { const { error } = await admin.rpc('harry_apply_tv', { pid }); if (error) results.push({ shift: 'TV Data Download', status: 'failed', error: error.message }); }
  return { results, remaining: left };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const who = await caller(req); if (!who) return reply({ error: 'Not allowed. Only Super Admin, Admin or the project\'s PM can sync Harry.' }, 401);
    const body = await req.json().catch(() => ({})), action = String(body.action ?? 'sync'), start = Date.now();

    if (action === 'auto') {
      if (!who.schedule) return reply({ error: 'The automatic run is for the schedule only.' }, 403);
      const { data: st } = await admin.from('harry_settings').select('*').eq('auto', true);
      const done: any[] = [];
      for (const s of (st ?? []) as any[]) {
        if (s.last_auto_at && Date.now() - new Date(s.last_auto_at).getTime() < (s.every_min * 60e3 - 30e3)) continue;
        if (Date.now() - start > RUN_MS) break;
        await admin.from('harry_settings').update({ last_auto_at: new Date().toISOString() }).eq('project_id', s.project_id);
        const sh = await dueShifts(s.project_id); if (!sh.length) continue;
        done.push({ project_id: s.project_id, ...(await syncProject(s.project_id, sh, start)) });
      }
      return reply({ projects: done });
    }

    const pid = String(body.project_id ?? ''); if (!pid) return reply({ error: 'project_id is missing' }, 400);
    if (!mayUse(who, pid)) return reply({ error: 'Only Super Admin, Admin or this project\'s PM can sync Harry.' }, 403);

    if (action === 'test') {
      const { data: sh } = await admin.from('harry_shifts').select('*').eq('id', body.shift_row_id).eq('project_id', pid).maybeSingle();
      if (!sh) return reply({ error: 'Shift not found' }, 404);
      if (!sh.token) return reply({ ok: false, error: 'No token saved for this shift' });
      try { const t = await report(sh.shift_id, sh.token, sh.kind === 'TS' ? 'biometric_enrollments' : 'centre'); return reply({ ok: true, rows: t.rows.length, headers: t.headers }); }
      catch (e) { return reply({ ok: false, error: (e as Error).message }); }
    }

    let shifts: any[];
    if (body.shift_row_id) { const { data } = await admin.from('harry_shifts').select('*').eq('id', body.shift_row_id).eq('project_id', pid); shifts = (data ?? []) as any[]; }
    else shifts = await dueShifts(pid, !!body.all);
    if (!shifts.length) return reply({ results: [], remaining: 0, note: 'No shift to sync: mark a current shift or add today\'s exam shifts in Harry setup.' });
    return reply(await syncProject(pid, shifts, start));
  } catch (e) { return reply({ error: (e as Error).message }, 500); }
});
