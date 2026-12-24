// ExcellCore server function "harry-sync": reads PARAM (Trustview) reports into the database - replaces the Device Master Google Sheet
// and its Apps Scripts (Stats_Center, Opr_Summary, Sync_Pending, Harry_CSR, Non_Aadhaar_Enrollments, Working Device,
// Transaction_Modality_Summary, failure reasons, Shift_Enrollment, Harry_DD, Harry_Training, Harry_Aadhaar_Training, MDM).
//
// How (so a report of several lakh rows fits in the function's memory and CPU limits): each report is STREAMED from PARAM straight
// into a temporary table with Postgres COPY - the function never holds or parses the file - and the counting is done in SQL.
// One report at a time.
//
// Shifts and tokens come from harry_shifts (Device master → PARAM setup); a token is per project, day and shift and never leaves the
// server. Exam shift (ES): centre, operator_details, pending_sync_status, csr, biometric_enrollments, transactions, datadownload.
// Training shift (TS): biometric_enrollments, transactions. Results: harry_center, harry_summary, harry_devices, and the four device
// counts of TV Data Download Calling.
//
// Body:
//   { action: 'sync', project_id, shift_row_id? , all?, from? }  Super Admin / Admin / the project's PM. No shift_row_id: the current
//        shift(s) and every exam shift of today; all: every shift. Stops after ~100 s and answers next: <from> to continue.
//   { action: 'test', project_id, shift_row_id }   checks token and shift id (reads only the header of the centre report).
//   { action: 'auto' }   the schedule (x-sync-token header): projects with Automatic refresh ON whose "every N minutes" passed.
// Needs supabase/sql_029-034_param_loginas_zmvc.sql (part 029) and supabase/sql_029-034_param_loginas_zmvc.sql (part 030). Secrets: SYNC_TOKEN (only for the schedule). SUPABASE_DB_URL is provided by Supabase.
// Deploy with "Verify JWT" OFF (the schedule has no user login; the function checks the caller itself).
import { createClient } from 'npm:@supabase/supabase-js@2';
import postgres from 'npm:postgres@3.4.5';
const API = Deno.env.get('HARRY_BASE_URL') ?? 'https://trustview.in/api/exa/exceldownload';
const URL_ = Deno.env.get('SUPABASE_URL')!, ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const DB_URL = Deno.env.get('HARRY_DB_URL') ?? Deno.env.get('SUPABASE_DB_URL')!;
const sql = postgres(DB_URL, { prepare: false, max: 2, idle_timeout: 20, connect_timeout: 20, onnotice: () => {}, ssl: /@(localhost|127\.0\.0\.1)[:/]/.test(DB_URL ?? '') ? false : 'prefer' });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-sync-token', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const RUN_MS = 100_000;

/* ---------- who is calling ---------- */
type Caller = { schedule: boolean; projects: Set<string> | 'all' };
async function caller(req: Request): Promise<Caller | null> {
  const tok = Deno.env.get('SYNC_TOKEN') ?? '', given = req.headers.get('x-sync-token') ?? '';
  if (tok && given && tok.length === given.length && tok === given) return { schedule: true, projects: 'all' };
  const auth = req.headers.get('Authorization') ?? ''; if (!/^Bearer\s+eyJ/.test(auth)) return null;
  const uc = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await uc.auth.getUser(); if (!u?.user) return null;
  const { data: role } = await uc.rpc('app_role'); const r = String(role ?? '');
  if (r === 'Super Admin' || r === 'Admin') return { schedule: false, projects: 'all' };
  if (r === 'Project Manager') { const { data } = await uc.rpc('ec_pm_projects'); return { schedule: false, projects: new Set(((data ?? []) as unknown[]).map((x: any) => typeof x === 'string' ? x : Object.values(x)[0] as string)) }; }
  return null;
}
const mayUse = (c: Caller, pid: string) => c.projects === 'all' || c.projects.has(pid);

/* ---------- a PARAM report streamed into temp table t (c1 .. cN) ---------- */
function splitCsvLine(s: string): string[] {   // the header line only
  const out: string[] = []; let f = '', q = false;
  for (let i = 0; i < s.length; i++) { const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { out.push(f); f = ''; } else f += ch; }
  out.push(f); return out;
}
const norm = (t: unknown) => String(t ?? '').replace(/^﻿/, '').toLowerCase().trim().replace(/\s+/g, ' ');
async function open(shiftId: string, token: string, type: string) {
  const r = await fetch(`${API}?shift=${encodeURIComponent(shiftId)}&type=${encodeURIComponent(type)}&format=csv`, { headers: { token } });
  if (r.status === 401 || r.status === 403) { await r.body?.cancel(); throw new Error(`PARAM refused the token (${r.status})`); }
  if (!r.ok || !r.body) { await r.body?.cancel(); throw new Error(`PARAM ${type}: HTTP ${r.status}`); }
  const rd = r.body.getReader(); let buf = new Uint8Array(0), nl = -1;
  while (nl < 0) { const { value, done } = await rd.read(); if (done) break; const b = new Uint8Array(buf.length + value.length); b.set(buf); b.set(value, buf.length); buf = b; nl = buf.indexOf(10); if (buf.length > 1e6 && nl < 0) break; }
  const head = new TextDecoder().decode(nl < 0 ? buf : buf.subarray(0, nl)).replace(/\r$/, '');
  if (/^\s*[{<]/.test(head) && !head.includes(',')) { await rd.cancel(); throw new Error(`PARAM ${type}: not a CSV (${head.slice(0, 120)})`); }
  const headers = splitCsvLine(head).map(norm);
  return { headers, rest: nl < 0 ? new Uint8Array(0) : buf.subarray(nl + 1), rd };
}
type Cols = { col: (aliases: string[]) => string; has: (aliases: string[]) => boolean; headers: string[] };
/* streams the report into t and runs work(tx, cols) in the same transaction; returns the number of rows */
async function withReport<T>(sh: any, type: string, work: (tx: any, c: Cols) => Promise<T>): Promise<{ rows: number; out: T }> {
  const { headers, rest, rd } = await open(sh.shift_id, sh.token, type);
  const idx = (al: string[]) => { for (const a of al) { const i = headers.indexOf(norm(a)); if (i >= 0) return i; } return -1; };
  const c: Cols = { headers, has: (al) => idx(al) >= 0, col: (al) => { const i = idx(al); return i >= 0 ? `c${i + 1}` : 'null::text'; } };
  const n = Math.max(1, headers.length);
  return await sql.begin(async (tx: any) => {
    await tx.unsafe(`create temp table t (${Array.from({ length: n }, (_, i) => `c${i + 1} text`).join(', ')}) on commit drop`);
    const w = await tx`copy t from stdin (format csv)`.writable();
    const put = (b: Uint8Array) => new Promise<void>((res, rej) => { if (!b.length) return res(); w.write(b, (e: unknown) => e ? rej(e) : res()); });
    try {
      await put(rest);
      for (;;) { const { value, done } = await rd.read(); if (done) break; await put(value); }
    } catch (e) { try { await rd.cancel(); } catch (_) { /* */ } throw e; }
    await new Promise<void>((res, rej) => { w.on('error', rej); w.end(() => res()); });
    const rows = (await tx.unsafe('select count(*)::int n from t'))[0].n as number;
    /* one writer per project at a time: two syncs of the same project (schedule + "Sync now") wait for each other instead of deadlocking */
    await tx`select pg_advisory_xact_lock(hashtext(${'harry:' + sh.project_id}))`;
    return { rows, out: await work(tx, c) };
  });
}

/* ---------- SQL per report ---------- */
const N = (x: string) => `coalesce(public.harry_num(${x}), 0)`;
const T = (x: string) => `nullif(trim(${x}), '')`;
const YES = `('yes','y','true','1')`, NO = `('no','n','false','0')`;
const A = {
  centre: ['centre code', 'center code', 'centre', 'center', 'centre_code', 'center_code'],
  device: ['device', 'devices', 'device id', 'deviceid', 'device_id'],
  devId: ['device id', 'deviceid', 'device_id', 'device', 'device no', 'device number', 'device serial', 'imei', 'imei no', 'imei number', 'serial no', 'serial number', 'serial'],
  bio: ['biodevice', 'bio device', 'bio_device', 'bio-device', 'biometric device', 'bio device id', 'biodeviceid', 'bio_device_id', 'bio-device id', 'biodevice id'],
  roll: ['roll number', 'roll no', 'rollno', 'roll_no', 'roll no.', 'roll num', 'roll num.'],
};
function needCol(c: Cols, what: string, al: string[]) { if (!c.has(al)) throw new Error(`PARAM ${what}: column not found (headers: ${c.headers.slice(0, 20).join(', ')})`); return c.col(al); }
/* merge per-center figures (q gives c, d) into harry_center; centers of this shift missing from the report get the report's keys reset */
async function merge(tx: any, sh: any, q: string, defaults: Record<string, unknown>, rollsQ?: string) {
  const p = [sh.project_id, sh.exam_date, sh.shift || 'TS', defaults];
  const r = await tx.unsafe(`with q as (${q})
    insert into harry_center as h (project_id, exam_date, shift, center_code, d, updated_at)
    select $1, $2::date, $3, q.c, $4::jsonb || q.d || jsonb_build_object('synced_at', now()), now() from q where q.c is not null
    on conflict (project_id, exam_date, shift, center_code) do update set d = h.d || excluded.d, updated_at = now()
    returning center_code`, p);
  await tx.unsafe(`update harry_center h set d = h.d || $4::jsonb, updated_at = now() where h.project_id = $1 and h.exam_date = $2::date and h.shift = $3
    and not (h.center_code = any ($5::text[]))`, [...p, r.map((x: any) => x.center_code)]);
  if (rollsQ) await tx.unsafe(`with q as (${rollsQ}) update harry_center h set rolls = coalesce(q.r, '{}') from (select h2.center_code, q.r from harry_center h2 left join q on q.c = h2.center_code
      where h2.project_id = $1 and h2.exam_date = $2::date and h2.shift = $3) q where h.project_id = $1 and h.exam_date = $2::date and h.shift = $3 and h.center_code = q.center_code`, p.slice(0, 3));
  return r.length;
}
async function devices(tx: any, sh: any, src: string, q: string) {   // q gives c, dev, bio, battery, secs
  const sf = sh.shift || 'TS';
  await tx.unsafe(`delete from harry_devices where project_id = $1 and src = $2 and exam_date = $3::date and shift = $4`, [sh.project_id, src, sh.exam_date, sf]);
  await tx.unsafe(`insert into harry_devices as x (project_id, src, center_code, device_id, bio_device, battery, dl_secs, exam_date, shift, updated_at)
    select $1, $2, c, dev, bio, battery, secs, $3::date, $4, now() from (${q}) q where c is not null and dev is not null
    on conflict (project_id, src, center_code, device_id) do update set bio_device = excluded.bio_device, battery = excluded.battery, dl_secs = excluded.dl_secs,
      exam_date = excluded.exam_date, shift = excluded.shift, updated_at = now()`, [sh.project_id, src, sh.exam_date, sf]);
}

const EXAM: Record<string, (tx: any, c: Cols, sh: any) => Promise<unknown>> = {
  centre: (tx, c, sh) => { const k = needCol(c, 'centre', A.centre), m = (al: string[]) => `max(${N(c.col(al))})`;   // Stats_Center
    return merge(tx, sh, `select ${T(k)} c, jsonb_build_object('devices', ${m(['devices', 'device'])}, 'total', ${m(['total'])}, 'present', ${m(['present'])},
      'csr_count', ${m(['csr count', 'csr_count'])}, 'fr', ${m(['fr count', 'fr_count', 'fr match', 'fr_match'])}, 'aadhaar', ${m(['aadhaar', 'adhaar', 'aadhar'])},
      'non_aadhaar', ${m(['nonaadhaar', 'non aadhaar', 'non-aadhaar', 'non_aadhaar'])}) d from t group by 1`, { devices: 0, total: 0, present: 0, csr_count: 0, fr: 0, aadhaar: 0, non_aadhaar: 0 }); },
  operator_details: (tx, c, sh) => { const k = needCol(c, 'operator_details', ['center', 'centre', 'centre code', 'center code']), dv = T(c.col(['device', 'devices']));   // Opr_Summary
    return merge(tx, sh, `select ${T(k)} c, jsonb_build_object('op_inv', count(distinct ${T(c.col(['inv id', 'invid', 'inv_id', 'investigator id']))}),
      'op_phone', count(distinct ${T(c.col(['phone', 'phone number', 'mobile', 'mobile number']))}), 'op_dev', count(distinct ${dv}),
      'op_dev_enr', count(distinct ${dv}) filter (where ${N(c.col(['enrollment count', 'enrollment_count', 'enrolment count', 'enrolment_count']))} > 0)) d from t group by 1`,
      { op_inv: 0, op_phone: 0, op_dev: 0, op_dev_enr: 0 }); },
  pending_sync_status: (tx, c, sh) => { const k = needCol(c, 'pending_sync_status', ['center', 'centre', 'center code', 'centre code']);   // Sync_Pending
    return merge(tx, sh, `select ${T(k)} c, jsonb_build_object('unsynced', sum(${N(c.col(['unsynced', 'un-synced', 'un synced']))}), 'synced', sum(${N(c.col(['synced']))}),
      'sync_devices', count(${T(c.col(['device']))}), 'sync_as_on', max(${T(c.col(['status as on', 'status_as_on']))})) d from t group by 1`,
      { unsynced: 0, synced: 0, sync_devices: 0, sync_as_on: null }); },
  csr: (tx, c, sh) => { const k = needCol(c, 'csr', ['centre code', 'center code']), u = T(c.col(['updated at', 'updated_at', 'updatedat']));   // Harry_CSR
    return merge(tx, sh, `select ${T(k)} c, jsonb_build_object('csr_n', count(*), 'csr_v', count(*) filter (where lower(trim(${c.col(['verified'])})) in ${YES}),
      'csr_first', min(${u}), 'csr_last', max(${u})) d from t group by 1`, { csr_n: 0, csr_v: 0, csr_first: null, csr_last: null }); },
  biometric_enrollments: async (tx, c, sh) => {   // Non_Aadhaar_Enrollments + Working Device + Shift_Enrollment + MDM (enrollments)
    const k = needCol(c, 'biometric_enrollments', A.centre), dv = T(c.col(A.device)), ro = T(c.col(A.roll)), am = `lower(trim(${c.col(['auth mode', 'authmode', 'auth_mode', 'authentication mode'])}))`;
    const pm = `lower(trim(${c.col(['photo matched', 'photo_matched', 'photomatched', 'photo match'])}))`, sc = `lower(trim(${c.col(['scanned', 'scan', 'is scanned'])}))`;
    const hasAuth = c.has(['auth mode', 'authmode', 'auth_mode', 'authentication mode']);
    const na = hasAuth ? `(select ${T(k)} c, ${ro} r from t where ${ro} is not null group by 1, 2 having bool_and(coalesce(${am}, '') not in ('aadhar','aadhaar')))` : `(select null::text c, null::text r where false)`;
    const n = await merge(tx, sh, `select b.c, jsonb_build_object('en_dev', b.dv, 'en_bio', b.bi, 'photo_yes', b.py, 'photo_no', b.pn, 'scan_yes', b.sy, 'scan_no', b.sn,
        'na_n', coalesce(x.n, 0), 'na_rolls', coalesce(to_jsonb(x.r[1:300]), '[]'::jsonb)) d
      from (select ${T(k)} c, count(distinct ${dv}) dv, count(distinct ${T(c.col(A.bio))}) bi, count(*) filter (where ${pm} in ${YES}) py, count(*) filter (where ${pm} in ${NO}) pn,
              count(*) filter (where ${sc} in ${YES}) sy, count(*) filter (where ${sc} in ${NO}) sn from t group by 1) b
      left join (select c, count(*) n, array_agg(r order by r) r from ${na} z group by c) x on x.c = b.c`,
      { en_dev: 0, en_bio: 0, photo_yes: 0, photo_no: 0, scan_yes: 0, scan_no: 0, na_n: 0, na_rolls: [] },
      `select ${T(k)} c, array_agg(distinct ${ro}) filter (where ${ro} is not null) r from t group by 1`);
    await devices(tx, sh, 'enroll', `select distinct ${T(k)} c, ${dv} dev, null::text bio, null::numeric battery, null::int secs from t`);
    return n; },
  transactions: async (tx, c, sh) => {   // Transaction_Modality_Summary (Face > Iris > Fingerprint, each roll once) + failure reasons
    const k = T(c.col(A.centre)), ro = needCol(c, 'transactions', ['roll no', 'rollno', 'roll_no', 'roll number']), rs = needCol(c, 'transactions', ['response']);
    const pre = `with x as (select ${k} c, trim(${ro}) ro, upper(trim(${rs})) = 'SUCCESS' ok,
        regexp_replace(replace(upper(trim(coalesce(${c.col(['modality'])}, ''))), 'FINGER PRINT', 'FINGERPRINT'), '_KYC$', '') mo,
        coalesce(${T(c.col(['reason']))}, '(no reason)') re from t where trim(coalesce(${ro}, '')) <> ''),
      rc as (select ro, max(c) c from x group by ro),
      s as (select ro, case when bool_or(mo = 'FACE') then 'f' when bool_or(mo = 'IRIS') then 'i' when bool_or(mo = 'FINGERPRINT') then 'p' end m from x where ok group by ro),
      fl as (select ro, re, bool_or(mo = 'FACE') f, bool_or(mo = 'IRIS') i, bool_or(mo = 'FINGERPRINT') p from x where not ok and ro not in (select ro from s) group by ro, re)`;
    const n = await merge(tx, sh, `${pre}, per as (
        select rc.c, count(s.ro) filter (where s.m = 'f') f, count(s.ro) filter (where s.m = 'i') i, count(s.ro) filter (where s.m = 'p') p, count(s.ro) u,
               count(distinct fl.ro) x from rc left join s on s.ro = rc.ro left join fl on fl.ro = rc.ro group by rc.c)
      select c, jsonb_build_object('tx_face', f, 'tx_iris', i, 'tx_fp', p, 'tx_uniq', u, 'tx_fail', x) d from per`, { tx_face: 0, tx_iris: 0, tx_fp: 0, tx_uniq: 0, tx_fail: 0 });
    await tx.unsafe(`${pre} insert into harry_summary as h (project_id, exam_date, shift, d, updated_at)
      select $1, $2::date, $3, jsonb_build_object('uniq', (select count(*) from s), 'success_rows', (select count(*) from x where ok),
        'face', (select count(*) from s where m = 'f'), 'iris', (select count(*) from s where m = 'i'), 'fp', (select count(*) from s where m = 'p'),
        'failed_rolls', (select count(distinct ro) from fl),
        'reasons', coalesce((select jsonb_object_agg(re, jsonb_build_object('total', t, 'face', f, 'iris', i, 'fp', p))
           from (select re, count(*) t, count(*) filter (where f) f, count(*) filter (where i) i, count(*) filter (where p) p from fl group by re) r), '{}'::jsonb)), now()
      on conflict (project_id, exam_date, shift) do update set d = excluded.d, updated_at = now()`, [sh.project_id, sh.exam_date, sh.shift]);
    return n; },
  datadownload: async (tx, c, sh) => {   // Harry_DD + MDM (data download): unique devices, average battery and download time
    const k = needCol(c, 'datadownload', A.centre), dv = c.has(A.devId) ? T(c.col(A.devId)) : `'row' || ctid::text`, ba = c.col(['battery', 'battery %', 'battery percent', 'battery level']), tm = c.col(['download time', 'download_time', 'downloadtime']);
    const n = await merge(tx, sh, `select ${T(k)} c, jsonb_build_object('dd_dev', count(distinct ${dv}), 'dd_battery', round(avg(public.harry_num(${ba})), 1),
      'dd_secs', round(avg(public.harry_secs(${tm})))) d from t group by 1`, { dd_dev: 0, dd_battery: null, dd_secs: null });
    if (c.has(A.devId)) await devices(tx, sh, 'dd', `select ${T(k)} c, ${dv} dev, null::text bio, round(avg(public.harry_num(${ba})), 1) battery, round(avg(public.harry_secs(${tm})))::int secs from t group by 1, 2`);
    return n; },
};
const TRAIN: Record<string, (tx: any, c: Cols, sh: any) => Promise<unknown>> = {
  biometric_enrollments: async (tx, c, sh) => { const k = needCol(c, 'biometric_enrollments', A.centre), dv = T(c.col(A.device)), bi = T(c.col(A.bio));   // Harry_Training
    const n = await merge(tx, sh, `select ${T(k)} c, jsonb_build_object('tr_dev', count(distinct ${dv}), 'tr_bio', count(distinct ${bi})) d from t group by 1`, { tr_dev: 0, tr_bio: 0 });
    await devices(tx, sh, 'train', `select ${T(k)} c, ${dv} dev, max(${bi}) bio, null::numeric battery, null::int secs from t group by 1, 2`);
    return n; },
  transactions: async (tx, c, sh) => { const k = needCol(c, 'transactions', A.centre), dv = T(c.col(['device id', 'deviceid', 'device_id', 'device-id', 'device']));   // Harry_Aadhaar_Training
    const n = await merge(tx, sh, `select ${T(k)} c, jsonb_build_object('tr_tx_dev', count(distinct ${dv})) d from t group by 1`, { tr_tx_dev: 0 });
    await devices(tx, sh, 'train_tx', `select distinct ${T(k)} c, ${dv} dev, null::text bio, null::numeric battery, null::int secs from t`);
    return n; },
};

/* ---------- one shift ---------- */
const label = (sh: any) => `${sh.kind} ${sh.exam_date}${sh.shift ? ' ' + sh.shift : ''} (${sh.shift_id})`;
async function syncOne(sh: any) {
  if (!sh.token) { await mark(sh, 'failed', 'No token for this shift', null); return { shift: label(sh), status: 'failed', error: 'No token for this shift' }; }
  { const y = Number(String(sh.exam_date || '').split('-')[0]);   // [46] e.g. 20226-12-24: every PARAM query would fail
    if (!/^\d{4}-\d{2}-\d{2}/.test(String(sh.exam_date || '')) || y < 2020 || y > 2099) { const m = 'Wrong exam date ' + sh.exam_date + ': correct it in Device master → PARAM shifts'; await mark(sh, 'failed', m, null); return { shift: label(sh), status: 'failed', error: m }; } }
  const R = sh.kind === 'TS' ? TRAIN : EXAM, ok: string[] = [], errs: string[] = [], counts: Record<string, number> = {}; let centers = 0;
  for (const type of Object.keys(R)) {   // one report at a time: memory stays small
    for (let attempt = 1; attempt <= 2; attempt++) {   // a deadlock (another writer at the same moment) is retried once
      try { const r = await withReport(sh, type, (tx, c) => R[type](tx, c, sh)); counts[type] = r.rows; centers = Math.max(centers, Number(r.out) || 0); ok.push(type); break; }
      catch (e) { const m = String((e as Error).message ?? e);
        if (attempt === 1 && /deadlock detected|could not serialize|40P01/i.test(m)) { await new Promise(r => setTimeout(r, 1500 + Math.random() * 1500)); continue; }
        errs.push(type + ': ' + m.slice(0, 300)); break; }
    }
    if (errs.some(e => /refused the token/.test(e))) break;
  }
  try {
    if (sh.kind === 'ES' && ok.includes('biometric_enrollments')) await sql.begin(async (tx: any) => {
      await tx`select pg_advisory_xact_lock(hashtext(${'harry:' + sh.project_id}))`;
      await tx`select public.harry_shift_mismatch(${sh.project_id}, ${sh.exam_date}::date)`; });
  } catch (e) { errs.push('Shift comparison: ' + (e as Error).message); }
  const status = !ok.length ? 'failed' : errs.length ? 'partial' : 'ok';
  await mark(sh, status, errs.join(' | ') || null, ok.length ? { ...counts, centers } : null);
  return { shift: label(sh), status, centers, counts, error: errs.join(' | ') || undefined };
}
async function mark(sh: any, status: string, err: string | null, counts: unknown) {
  await sql`update harry_shifts set last_sync_at = now(), last_status = ${status}, last_error = ${err},
    last_counts = coalesce(${counts ? sql.json(counts as any) : null}::jsonb, last_counts) where id = ${sh.id}`;
}
const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
async function shiftsOf(pid: string, all = false) {
  const list = await sql`select id, project_id, kind, to_char(exam_date, 'YYYY-MM-DD') exam_date, shift, shift_id, token, is_current from harry_shifts
    where project_id = ${pid} order by exam_date, kind desc, shift`;
  if (all) return [...list];
  const t = todayIST(); return list.filter((s: any) => s.is_current || (s.kind === 'ES' && s.exam_date === t));
}
async function syncList(pid: string, shifts: any[], start: number, from = 0) {
  const results: any[] = []; let i = from;
  for (; i < shifts.length; i++) { if (Date.now() - start > RUN_MS && results.length) break; results.push(await syncOne(shifts[i])); }
  if (results.length) { try { await sql`select public.harry_apply_tv(${pid})`; } catch (e) { results.push({ shift: 'TV Data Download', status: 'failed', error: (e as Error).message }); } }
  return { results, remaining: shifts.length - i, next: i < shifts.length ? i : null };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (!DB_URL) return reply({ error: 'SUPABASE_DB_URL is not available to the function.' }, 500);
    const who = await caller(req); if (!who) return reply({ error: 'Not allowed. Only Super Admin, Admin or the project\'s PM can sync PARAM.' }, 401);
    const body = await req.json().catch(() => ({})), action = String(body.action ?? 'sync'), start = Date.now();

    if (action === 'auto') {
      if (!who.schedule) return reply({ error: 'The automatic run is for the schedule only.' }, 403);
      const due = await sql`select project_id from harry_settings where auto and (last_auto_at is null or last_auto_at < now() - make_interval(secs => every_min * 60 - 30))`;
      const done: any[] = [];
      for (const s of due) {
        if (Date.now() - start > RUN_MS) break;
        await sql`update harry_settings set last_auto_at = now() where project_id = ${s.project_id}`;
        const sh = await shiftsOf(s.project_id); if (!sh.length) continue;
        done.push({ project_id: s.project_id, ...(await syncList(s.project_id, sh, start)) });
      }
      return reply({ projects: done });
    }

    const pid = String(body.project_id ?? ''); if (!pid) return reply({ error: 'project_id is missing' }, 400);
    if (!mayUse(who, pid)) return reply({ error: 'Only Super Admin, Admin or this project\'s PM can sync PARAM.' }, 403);

    if (action === 'test') {
      const [sh] = await sql`select shift_id, token, kind from harry_shifts where id = ${body.shift_row_id} and project_id = ${pid}`;
      if (!sh) return reply({ error: 'Shift not found' }, 404);
      if (!sh.token) return reply({ ok: false, error: 'No token saved for this shift' });
      try { const o = await open(sh.shift_id, sh.token, sh.kind === 'TS' ? 'biometric_enrollments' : 'centre'); await o.rd.cancel(); return reply({ ok: true, headers: o.headers }); }
      catch (e) { return reply({ ok: false, error: (e as Error).message }); }
    }

    const all = await shiftsOf(pid, true);
    const shifts = body.shift_row_id ? all.filter((s: any) => s.id === body.shift_row_id) : body.all ? all : await shiftsOf(pid);
    if (!shifts.length) return reply({ results: [], remaining: 0, next: null, note: 'No shift to sync: tick a current shift or add today\'s exam shifts in PARAM setup.' });
    return reply(await syncList(pid, shifts, start, +body.from || 0));
  } catch (e) { return reply({ error: (e as Error).message }, 500); }
});
