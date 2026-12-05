-- ExcellCore database, parts 029 to 034: PARAM Device master, fast PARAM sync, Login as, ZM / VC logins.
-- Merged from the separate numbered files (one section per old file, marked ===== [NNN] =====), in the order they must run.
-- A database that already ran these parts does not need them again; for a new database run the four sql_*.sql files in order.

-- ==================== [029] 029_harry.sql ====================
-- [029] Harry (Trustview) in ExcellCore: replaces the Device Master Google Sheet and its Apps Scripts.
-- What it adds:
--   harry_shifts          the Param tab: one row per exam shift (ES) or training shift (TS) of a project, with its Harry shift id and its
--                         own token (tokens differ per project, day and shift). Entered by Super Admin, Admin or that project's PM only;
--                         nobody else can read the tokens.
--   harry_settings        automatic refresh per project: on / off and every how many minutes.
--   harry_center          what Harry says per project / exam date / shift / center (centre stats, operator logins, sync pending, CSR,
--                         enrollments, non-Aadhaar, modality, data download ...). Written only by the harry-sync server function.
--   harry_summary         the same per shift for the whole project (modality summary, failure reasons).
--   harry_devices         devices seen per center (data download, enrollments, training) - for TV Data Download counts and MDM.
--   device_master_notes   the typed columns of Device master: Reason enrollment not started, AM & RM remark, PM remark, Remarks.
--   mdm_status            MDM status per device (first 8 characters of the device id), uploaded in Device master → MDM.
-- Run once in the Supabase SQL editor (after 028). Safe to run again. PART 2 at the end (automatic refresh) is optional.

create extension if not exists pgcrypto;

-- ---------- who may do what ----------
-- set up Harry / run a sync: Super Admin, Admin, or a PM of that project
create or replace function public.ec_can_harry(pid text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.ec_role()) in ('Super Admin','Admin')
      or ((select public.ec_role()) = 'Project Manager' and pid in (select public.ec_pm_projects())), false) $$;
-- see a center's Device master row (Biometric): as the calling sheets
create or replace function public.ec_sees_bio_center(pid text, cc text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.ec_role()) in ('Super Admin','Admin','Vendor Manager','Special')
      or ((select public.ec_role()) = 'Project Manager' and pid in (select public.ec_pm_projects()))
      or ((select public.ec_role()) in ('RM','AM') and exists (select 1 from public.ec_my_centers() m
            where m.project_code = pid and m.center_code = cc and m.service in ('Biometric','CSO'))), false) $$;
-- see the project-level Harry figures
create or replace function public.ec_sees_project(pid text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.ec_role()) in ('Super Admin','Admin','Vendor Manager','Special')
      or pid in (select public.ec_my_projects()), false) $$;
grant execute on function public.ec_can_harry(text), public.ec_sees_bio_center(text, text), public.ec_sees_project(text) to authenticated;
revoke execute on function public.ec_can_harry(text), public.ec_sees_bio_center(text, text), public.ec_sees_project(text) from anon;

-- ---------- tables ----------
create table if not exists public.harry_shifts (
  id uuid primary key default gen_random_uuid(),
  project_id text not null references public.projects(code) on delete cascade on update cascade,
  kind text not null default 'ES' check (kind in ('ES','TS')),      -- ES exam shift, TS training shift
  exam_date date not null,
  shift text not null default '',                                     -- S1, S2 ... (ES); empty for TS
  shift_id text not null,                                             -- Harry shift id, e.g. 67040
  token text not null default '',
  is_current boolean not null default false,
  last_sync_at timestamptz, last_status text, last_error text, last_counts jsonb,
  updated_at timestamptz not null default now(), updated_by_name text,
  unique (project_id, kind, shift_id));
create index if not exists harry_shifts_pd on public.harry_shifts (project_id, exam_date);

create table if not exists public.harry_settings (
  project_id text primary key references public.projects(code) on delete cascade on update cascade,
  auto boolean not null default false,
  every_min int not null default 15 check (every_min between 5 and 720),
  last_auto_at timestamptz,
  updated_at timestamptz not null default now(), updated_by_name text);

create table if not exists public.harry_center (
  project_id text not null references public.projects(code) on delete cascade on update cascade,
  exam_date date not null,
  shift text not null,                 -- S1, S2 ... or TS (training)
  center_code text not null,
  d jsonb not null default '{}'::jsonb,
  rolls text[],                        -- roll numbers enrolled (for "in one shift, not the other"); not readable from the portal
  updated_at timestamptz not null default now(),
  primary key (project_id, exam_date, shift, center_code));

create table if not exists public.harry_summary (
  project_id text not null references public.projects(code) on delete cascade on update cascade,
  exam_date date not null, shift text not null,
  d jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (project_id, exam_date, shift));

create table if not exists public.harry_devices (
  project_id text not null references public.projects(code) on delete cascade on update cascade,
  src text not null check (src in ('dd','enroll','train','train_tx')),
  center_code text not null,
  device_id text not null,
  bio_device text, battery numeric, dl_secs int, exam_date date, shift text,
  updated_at timestamptz not null default now(),
  primary key (project_id, src, center_code, device_id));
create index if not exists harry_devices_dev on public.harry_devices (upper(left(device_id, 8)));

create table if not exists public.device_master_notes (
  project_id text not null references public.projects(code) on delete cascade on update cascade,
  exam_date date not null, shift text not null, center_code text not null,
  reason text, amrm_remark text, pm_remark text, remarks text,
  updated_at timestamptz not null default now(), updated_by_name text,
  primary key (project_id, exam_date, shift, center_code));

create table if not exists public.mdm_status (
  device_key text primary key,         -- first 8 characters of the device id, upper case
  status text, device_id text,
  updated_at timestamptz not null default now(), updated_by_name text);

-- ---------- row rules ----------
alter table public.harry_shifts enable row level security;
alter table public.harry_settings enable row level security;
alter table public.harry_center enable row level security;
alter table public.harry_summary enable row level security;
alter table public.harry_devices enable row level security;
alter table public.device_master_notes enable row level security;
alter table public.mdm_status enable row level security;

drop policy if exists all_harry_shifts on public.harry_shifts;
create policy all_harry_shifts on public.harry_shifts for all to authenticated using (public.ec_can_harry(project_id)) with check (public.ec_can_harry(project_id));
drop policy if exists sel_harry_settings on public.harry_settings;
create policy sel_harry_settings on public.harry_settings for select to authenticated using (public.ec_sees_project(project_id));
drop policy if exists wr_harry_settings on public.harry_settings;
create policy wr_harry_settings on public.harry_settings for all to authenticated using (public.ec_can_harry(project_id)) with check (public.ec_can_harry(project_id));
drop policy if exists sel_harry_center on public.harry_center;
create policy sel_harry_center on public.harry_center for select to authenticated using (public.ec_sees_bio_center(project_id, center_code));
drop policy if exists sel_harry_summary on public.harry_summary;
create policy sel_harry_summary on public.harry_summary for select to authenticated using (public.ec_sees_project(project_id));
drop policy if exists sel_harry_devices on public.harry_devices;
create policy sel_harry_devices on public.harry_devices for select to authenticated using (public.ec_sees_bio_center(project_id, center_code));
drop policy if exists sel_dm_notes on public.device_master_notes;
create policy sel_dm_notes on public.device_master_notes for select to authenticated using (public.ec_sees_bio_center(project_id, center_code));
drop policy if exists ins_dm_notes on public.device_master_notes;
create policy ins_dm_notes on public.device_master_notes for insert to authenticated with check ((select public.ec_role()) <> 'Vendor Manager' and public.ec_sees_bio_center(project_id, center_code));
drop policy if exists upd_dm_notes on public.device_master_notes;
create policy upd_dm_notes on public.device_master_notes for update to authenticated using ((select public.ec_role()) <> 'Vendor Manager' and public.ec_sees_bio_center(project_id, center_code)) with check ((select public.ec_role()) <> 'Vendor Manager' and public.ec_sees_bio_center(project_id, center_code));
drop policy if exists sel_mdm_status on public.mdm_status;
create policy sel_mdm_status on public.mdm_status for select to authenticated using ((select public.ec_role()) is not null);
drop policy if exists wr_mdm_status on public.mdm_status;
create policy wr_mdm_status on public.mdm_status for all to authenticated using ((select public.ec_role()) in ('Super Admin','Admin','Project Manager')) with check ((select public.ec_role()) in ('Super Admin','Admin','Project Manager'));

-- the portal reads harry_center without the roll numbers (they are big and only the server compares them)
revoke all on public.harry_center from anon, authenticated;
grant select (project_id, exam_date, shift, center_code, d, updated_at) on public.harry_center to authenticated;
revoke all on public.harry_summary, public.harry_devices from anon;
grant select on public.harry_summary, public.harry_devices to authenticated;
grant select, insert, update, delete on public.harry_shifts, public.harry_settings, public.mdm_status to authenticated;
grant select, insert, update on public.device_master_notes to authenticated;

-- PM remark: only Super Admin / Admin / Project Manager change it; who changed a note and when
create or replace function public.dm_notes_stamp() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and coalesce(app_role(), '') not in ('Super Admin','Admin','Project Manager') then
    new.pm_remark := case when tg_op = 'UPDATE' then old.pm_remark else null end;
  end if;
  new.updated_at := now();
  new.updated_by_name := coalesce((select coalesce(nullif(name, ''), email) from profiles where id = auth.uid()), new.updated_by_name);
  return new;
end $$;
drop trigger if exists dm_notes_stamp on public.device_master_notes;
create trigger dm_notes_stamp before insert or update on public.device_master_notes for each row execute function public.dm_notes_stamp();

-- ---------- functions used by the portal ----------
-- the shift list without tokens, for everyone who sees the project (date / shift pickers)
create or replace function public.harry_shift_list(pid text) returns table(id uuid, kind text, exam_date date, shift text, is_current boolean,
  last_sync_at timestamptz, last_status text, last_error text, last_counts jsonb, has_token boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.kind, s.exam_date, s.shift, s.is_current, s.last_sync_at, s.last_status, s.last_error, s.last_counts, s.token <> ''
    from harry_shifts s where s.project_id = pid and public.ec_sees_project(pid)
   order by s.kind desc, s.exam_date, s.shift $$;
grant execute on function public.harry_shift_list(text) to authenticated;

-- per center, the devices Harry saw (TV Data Download and Training & DD views)
create or replace function public.harry_device_counts(pid text) returns table(center_code text, dd int, dd_battery numeric, dd_secs int,
  train int, train_bio int, train_tx int, enroll int)
language sql stable security definer set search_path = public as $$
  select d.center_code,
         count(*) filter (where src = 'dd')::int,
         round(avg(battery) filter (where src = 'dd'), 1),
         round(avg(dl_secs) filter (where src = 'dd'))::int,
         count(*) filter (where src = 'train')::int,
         count(distinct nullif(bio_device, '')) filter (where src = 'train')::int,
         count(*) filter (where src = 'train_tx')::int,
         count(*) filter (where src = 'enroll')::int
    from harry_devices d where d.project_id = pid and public.ec_sees_bio_center(pid, d.center_code)
   group by d.center_code $$;
grant execute on function public.harry_device_counts(text) to authenticated;

-- MDM: every device Harry saw (data download and enrollments) with its uploaded MDM status
create or replace function public.harry_mdm(pid text) returns table(center_code text, device_key text, srcs text, status text)
language sql stable security definer set search_path = public as $$
  select d.center_code, upper(left(d.device_id, 8)) k, string_agg(distinct d.src, ','), max(m.status)
    from harry_devices d left join mdm_status m on m.device_key = upper(left(d.device_id, 8))
   where d.project_id = pid and d.src in ('dd','enroll') and public.ec_sees_bio_center(pid, d.center_code)
   group by d.center_code, k $$;
grant execute on function public.harry_mdm(text) to authenticated;

-- ---------- functions used only by the harry-sync server function ----------
-- merge one shift's figures: keys of reports that were fetched replace the old ones, others are kept
create or replace function public.harry_merge(pid text, dt date, sh text, rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into harry_center as h (project_id, exam_date, shift, center_code, d, rolls, updated_at)
  select pid, dt, sh, r->>'c', coalesce(r->'d', '{}'::jsonb),
         case when r ? 'rolls' then array(select jsonb_array_elements_text(r->'rolls')) end, now()
    from jsonb_array_elements(rows) r
  on conflict (project_id, exam_date, shift, center_code) do update
    set d = h.d || excluded.d, rolls = coalesce(excluded.rolls, h.rolls), updated_at = now();
  get diagnostics n = row_count; return n;
end $$;

-- Harry's device counts written into the TV Data Download Calling sheet (# Devices Data Download, # Devices Transaction Done,
-- # Unique Bio Device, # Unique Aadhar Transaction). A count Harry has nothing for keeps what was there.
create or replace function public.harry_apply_tv(pid text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into tv_data_download_calling as t (project_code, project_id, service, center_code,
         devices_data_download, devices_transaction_done, unique_bio_device, unique_aadhar_transaction)
  select coalesce(public.svc_pcode(pid, 'Biometric'), pid), pid, 'Biometric', s.center_code,
         nullif(s.dd, 0)::text, nullif(s.tr, 0)::text, nullif(s.ub, 0)::text, nullif(s.ua, 0)::text
    from (select center_code,
                 count(*) filter (where src = 'dd') dd, count(*) filter (where src = 'train') tr,
                 count(distinct nullif(bio_device, '')) filter (where src = 'train') ub, count(*) filter (where src = 'train_tx') ua
            from harry_devices where project_id = pid group by center_code) s
  on conflict (project_code, service, center_code) do update set
    devices_data_download = coalesce(excluded.devices_data_download, t.devices_data_download),
    devices_transaction_done = coalesce(excluded.devices_transaction_done, t.devices_transaction_done),
    unique_bio_device = coalesce(excluded.unique_bio_device, t.unique_bio_device),
    unique_aadhar_transaction = coalesce(excluded.unique_aadhar_transaction, t.unique_aadhar_transaction),
    updated_at = now()
  where (t.devices_data_download, t.devices_transaction_done, t.unique_bio_device, t.unique_aadhar_transaction)
        is distinct from (coalesce(excluded.devices_data_download, t.devices_data_download), coalesce(excluded.devices_transaction_done, t.devices_transaction_done),
                          coalesce(excluded.unique_bio_device, t.unique_bio_device), coalesce(excluded.unique_aadhar_transaction, t.unique_aadhar_transaction));
  get diagnostics n = row_count; return n;
end $$;

revoke execute on function public.harry_merge(text, date, text, jsonb), public.harry_apply_tv(text) from public, anon, authenticated;

-- PART 2 (optional, needs the pg_cron and pg_net extensions switched on in Database → Extensions):
-- every 5 minutes asks harry-sync which projects are due (Automatic refresh ON and their "every N minutes" passed) and syncs them.
-- The interval itself is set per project in Device master → Harry setup; this schedule only wakes the function up.
-- Before running PART 2, replace YOUR-PROJECT-REF and YOUR-SYNC-TOKEN (the same text you saved as the SYNC_TOKEN secret).
/*
select cron.unschedule('excellcore-harry-sync') where exists (select 1 from cron.job where jobname = 'excellcore-harry-sync');
select cron.schedule('excellcore-harry-sync', '0,5,10,15,20,25,30,35,40,45,50,55 * * * *', $job$
  select net.http_post(
    url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/harry-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-token', 'YOUR-SYNC-TOKEN'),
    body := '{"action":"auto"}'::jsonb, timeout_milliseconds := 150000);
$job$);
*/

-- ==================== [030] 030_param_fast.sql ====================
-- [030] PARAM sync, fast version: the harry-sync function now streams each PARAM report straight into the database (COPY) and the
-- counting is done here in SQL, so even a report of several lakh rows fits in the function's limits ("WORKER_RESOURCE_LIMIT").
-- Run after 029. Safe to run again.

-- a number inside a text cell ("1,200" -> 1200, "60%" -> 60); empty / no number -> null
create or replace function public.harry_num(x text) returns numeric language sql immutable parallel safe as $$
  select nullif(substring(replace(coalesce(x, ''), ',', '') from '-?\d+(?:\.\d+)?'), '')::numeric $$;
-- seconds since midnight of the first hh:mm[:ss] in a text cell (download time)
create or replace function public.harry_secs(x text) returns int language sql immutable parallel safe as $$
  select case when m is null then null else m[1]::int * 3600 + m[2]::int * 60 + coalesce(m[3], '0')::int end
    from (select regexp_match(coalesce(x, ''), '(\d{1,2}):(\d{2})(?::(\d{2}))?') m) s $$;

-- Shift_Enrollment: for every two consecutive exam shifts of a day, the roll numbers enrolled in one and not the other
create or replace function public.harry_shift_mismatch(pid text, dt date) returns void language plpgsql security definer set search_path = public as $$
declare sh text[]; i int;
begin
  select array_agg(shift order by nullif(regexp_replace(shift, '\D', '', 'g'), '')::int nulls last, shift) into sh
    from (select distinct shift from harry_shifts where project_id = pid and kind = 'ES' and exam_date = dt) s;
  if sh is null or array_length(sh, 1) < 2 then return; end if;
  for i in 1 .. array_length(sh, 1) - 1 loop
    continue when not exists (select 1 from harry_center where project_id = pid and exam_date = dt and shift = sh[i] and rolls is not null)
              or not exists (select 1 from harry_center where project_id = pid and exam_date = dt and shift = sh[i + 1] and rolls is not null);
    -- shift i: enrolled here, not in shift i+1
    update harry_center h set d = h.d || jsonb_build_object('x_next', cardinality(z.df), 'x_next_rolls', to_jsonb(z.df[1:300]), 'x_next_shift', sh[i + 1])
      from (select a.center_code, array(select unnest(a.rolls) except select unnest(coalesce(b.rolls, '{}'))) df
              from harry_center a left join harry_center b on b.project_id = a.project_id and b.exam_date = a.exam_date and b.shift = sh[i + 1] and b.center_code = a.center_code
             where a.project_id = pid and a.exam_date = dt and a.shift = sh[i] and a.rolls is not null) z
     where h.project_id = pid and h.exam_date = dt and h.shift = sh[i] and h.center_code = z.center_code;
    -- shift i+1: enrolled here, not in shift i
    update harry_center h set d = h.d || jsonb_build_object('x_prev', cardinality(z.df), 'x_prev_rolls', to_jsonb(z.df[1:300]), 'x_prev_shift', sh[i])
      from (select b.center_code, array(select unnest(b.rolls) except select unnest(coalesce(a.rolls, '{}'))) df
              from harry_center b left join harry_center a on a.project_id = b.project_id and a.exam_date = b.exam_date and a.shift = sh[i] and a.center_code = b.center_code
             where b.project_id = pid and b.exam_date = dt and b.shift = sh[i + 1] and b.rolls is not null) z
     where h.project_id = pid and h.exam_date = dt and h.shift = sh[i + 1] and h.center_code = z.center_code;
  end loop;
end $$;
revoke execute on function public.harry_shift_mismatch(text, date) from public, anon, authenticated;

-- ==================== [031] 031_login_as.sql ====================
-- [031] Login as (Super Admin): Settings → Login as another user. The portal sends the chosen person's id in the x-view-as header;
-- the database then answers EXACTLY as for that person (their role, projects, centers, columns, edits) - but only when the real
-- signed-in user is an active Super Admin; for anyone else the header is ignored.
-- Changes made this way are saved under the person's name with "(via <Super Admin>)" in the change history, and every
-- "login as" is recorded in Login history.
-- Run after 030 (and run it again after re-running any older file that redefines app_role / my_employee_id / who). Safe to run again.

-- the person being viewed as (null when not in "login as")
create or replace function public.ec_view_as() returns uuid language plpgsql stable security definer set search_path = public as $$
declare h text;
begin
  begin h := current_setting('request.headers', true)::json ->> 'x-view-as'; exception when others then return null; end;
  if h is null or h !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or h::uuid = auth.uid() then return null; end if;
  if not exists (select 1 from profiles where id = auth.uid() and active and role = 'Super Admin') then return null; end if;
  return h::uuid;
end $$;
-- who the database treats as signed in: the viewed person, else the real user
create or replace function public.ec_uid() returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(public.ec_view_as(), auth.uid()) $$;
create or replace function public.ec_email() returns text language sql stable security definer set search_path = public as $$
  select case when public.ec_view_as() is not null then (select lower(email) from profiles where id = public.ec_view_as())
              else lower(auth.jwt() ->> 'email') end $$;
grant execute on function public.ec_view_as(), public.ec_uid(), public.ec_email() to authenticated;

-- every rule and check that asked "who is signed in" now asks ec_uid() / ec_email() (login_allowed and log_login keep the real user)
do $$ declare f record; src text; n int := 0;
begin
  for f in select p.oid, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'public' and p.proname not in ('ec_view_as', 'ec_uid', 'ec_email', 'who', 'log_login', 'login_allowed', 'log_view_as')
              and p.prosrc ~ 'auth\.(uid|jwt)\(\)' loop
    src := pg_get_functiondef(f.oid);
    src := regexp_replace(src, 'auth\.jwt\(\)\s*->>\s*''email''(::text)?', 'public.ec_email()', 'g');
    src := regexp_replace(src, 'auth\.uid\(\)', 'public.ec_uid()', 'g');
    if src ~ 'auth\.(uid|jwt)\(\)' then raise notice 'left as is (other use of auth.jwt): %', f.proname; continue; end if;
    execute src; n := n + 1;
  end loop;
  raise notice '% functions now follow Login as', n;
end $$;
do $$ declare p record; q text; c text; n int := 0;
begin
  for p in select * from pg_policies where schemaname = 'public' and (qual ~ 'auth\.(uid|jwt)\(\)' or with_check ~ 'auth\.(uid|jwt)\(\)') loop
    q := regexp_replace(regexp_replace(p.qual, 'auth\.jwt\(\)\s*->>\s*''email''(::text)?', 'public.ec_email()', 'g'), 'auth\.uid\(\)', 'public.ec_uid()', 'g');
    c := regexp_replace(regexp_replace(p.with_check, 'auth\.jwt\(\)\s*->>\s*''email''(::text)?', 'public.ec_email()', 'g'), 'auth\.uid\(\)', 'public.ec_uid()', 'g');
    execute format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename)
         || case when q is not null then format(' using (%s)', q) else '' end
         || case when c is not null then format(' with check (%s)', c) else '' end;
    n := n + 1;
  end loop;
  raise notice '% row rules now follow Login as', n;
end $$;

-- the name written into "changed by": the person, with the Super Admin who made the change
create or replace function public.who() returns table(uid uuid, email text, name text) language sql stable security definer set search_path = public as $$
  select public.ec_uid(), public.ec_email(),
         case when public.ec_view_as() is not null
              then coalesce((select p.name from profiles p where p.id = public.ec_view_as()), public.ec_email())
                   || ' (via ' || coalesce((select p.name from profiles p where p.id = auth.uid()), nullif(auth.jwt() ->> 'email', ''), 'Super Admin') || ')'
              else coalesce((select p.name from profiles p where p.id = auth.uid()), nullif(auth.jwt() -> 'user_metadata' ->> 'full_name', ''), nullif(auth.jwt() ->> 'email', '')) end $$;

-- Login history: "Login as" is recorded against the person, saying which Super Admin did it
create or replace function public.log_view_as(target uuid, p_device text default '') returns void language plpgsql security definer set search_path = public as $$
declare me record; t record;
begin
  select * into me from profiles where id = auth.uid() and active and role = 'Super Admin';
  if me.id is null then raise exception 'Only a Super Admin can log in as another user'; end if;
  select * into t from profiles where id = target; if t.id is null then raise exception 'No such user'; end if;
  insert into login_events(user_id, email, name, role, device) values (t.id, t.email, t.name, t.role, left('Login as by ' || coalesce(me.name, me.email) || ' · ' || coalesce(p_device, ''), 300));
end $$;
revoke execute on function public.log_view_as(uuid, text) from public, anon;
grant execute on function public.log_view_as(uuid, text) to authenticated;

-- ==================== [032] 032_zm_vc_logins.sql ====================
-- [032] ZM and VC logins. ZM (Zonal Manager) = the Vendor Manager login; VC (Vendor Coordinator) has the same screens and rights.
--   * Add them in PM/RM/AM DB (tabs Zonal Managers / Vendor Coordinators) with their email. When they sign in, their login becomes
--     Vendor Manager automatically (like PM / RM / AM today).
--   * A ZM sees and works only on centers in their states   (ZM/VC DB → ZM–State, matched on the ZM's name).
--     A VC sees and works only on centers in their cities  (ZM/VC DB → VC Coordinators: state + city, matched on name or mobile).
--     OP List / Guard List rows follow the row's state / city.
--   * Any other Vendor Manager login (vendor team, no ZM / VC designation) keeps seeing everything, as before.
-- Run after 031. Safe to run again.

-- 1. designations that give a login: ZM / Zonal Manager / VM / Vendor Manager / VC / Vendor Coordinator → Vendor Manager
create or replace function public.role_of_employee(r text) returns text language sql immutable as $$
  select case
    when lower(coalesce(r, '')) like '%project manager%' then 'Project Manager'
    when coalesce(r, '') ~* '^\s*(sr\.?|senior)\s*(am|area\s*manager)\s*$' then 'AM'
    when lower(coalesce(r, '')) like '%regional manager%' or lower(trim(coalesce(r, ''))) = 'rm' then 'RM'
    when lower(coalesce(r, '')) like '%area manager%' or lower(trim(coalesce(r, ''))) = 'am' then 'AM'
    when coalesce(r, '') ~* '^\s*(zm|zonal\s*(manager|head)|vm|vendor\s*manager|vc|vendor\s*co-?ordinator)\s*$' then 'Vendor Manager'
  end $$;

create or replace function public.link_profiles(only_email text default null) returns void language sql security definer set search_path = public as $$
  update profiles pr set role = x.r, employee_id = x.id
  from (select distinct on (lower(e.email)) lower(e.email) as em, e.id::text as id, public.role_of_employee(e.role) as r
        from employees e
        where e.email is not null and trim(e.email) <> '' and coalesce(e.status, 'Active') = 'Active' and public.role_of_employee(e.role) is not null
        order by lower(e.email), case public.role_of_employee(e.role) when 'Project Manager' then 1 when 'RM' then 2 when 'Vendor Manager' then 3 else 4 end, e.id::text) x
  where lower(pr.email) = x.em
    and (pr.role in ('AM', 'RM', 'Project Manager') or (pr.role = 'Vendor Manager' and x.r = 'Vendor Manager'))   -- never touches Super Admin / Admin / Special
    and (only_email is null or lower(pr.email) = lower(only_email))
    and (pr.role is distinct from x.r or pr.employee_id is distinct from x.id) $$;
revoke execute on function public.link_profiles(text) from public, anon, authenticated;

-- 2. the signed-in person's zone
-- 'all' (not a Vendor Manager, or a Vendor Manager without ZM / VC designation), 'zm' or 'vc'
create or replace function public.ec_zone_kind() returns text language sql stable security definer set search_path = public as $$
  select case when public.app_role() <> 'Vendor Manager' then 'all'
              when e.role ~* '^\s*(zm|zonal\s*(manager|head))\s*$' then 'zm'
              when e.role ~* '^\s*(vc|vendor\s*co-?ordinator)\s*$' then 'vc'
              else 'all' end
    from (select (select role from employees where id::text = public.my_employee_id()) role) e $$;
create or replace function public.ec_norm(x text) returns text language sql immutable as $$ select lower(regexp_replace(trim(coalesce(x, '')), '\s+', ' ', 'g')) $$;
-- states (zm) or state + city (vc) of the signed-in person
create or replace function public.ec_zone_areas() returns table(state text, city text) language plpgsql stable security definer set search_path = public as $$
declare k text := public.ec_zone_kind(); e record;
begin
  if k = 'all' then return; end if;
  select * into e from employees where id::text = public.my_employee_id();
  if e.id is null then return; end if;
  if k = 'zm' then
    return query select distinct public.ec_norm(z.state), null::text from zm_state z
      where public.ec_norm(z.zm_name) = public.ec_norm(e.name) and coalesce(z.status, '') !~* 'inactive';
  else
    return query select distinct public.ec_norm(v.state), public.ec_norm(v.city) from vc_coordinators v
      where coalesce(v.status, '') !~* 'inactive'
        and (public.ec_norm(v.coordinator_name) = public.ec_norm(e.name)
             or (length(regexp_replace(coalesce(v.mobile, ''), '\D', '', 'g')) >= 10
                 and right(regexp_replace(coalesce(v.mobile, ''), '\D', '', 'g'), 10) = right(regexp_replace(coalesce(e.contact, ''), '\D', '', 'g'), 10)));
  end if;
end $$;
-- is a state / city inside the zone (OP List and Guard List rows)
create or replace function public.ec_zone_sc(st text, ct text) returns boolean language sql stable security definer set search_path = public as $$
  select public.ec_zone_kind() = 'all'
      or exists (select 1 from public.ec_zone_areas() a where a.state = public.ec_norm(st) and (a.city is null or a.city = public.ec_norm(ct))) $$;
-- the centers (project code + center code) inside the zone
create or replace function public.ec_zone_centers() returns table(project_code text, center_code text) language sql stable security definer set search_path = public as $$
  select distinct c.project_code, c.center_code from centers c
    join public.ec_zone_areas() a on a.state = public.ec_norm(c.state) and (a.city is null or a.city = public.ec_norm(c.city)) $$;
create or replace function public.ec_zone_projects() returns setof text language sql stable security definer set search_path = public as $$
  select distinct project_code from public.ec_zone_centers() $$;
create or replace function public.ec_zone_center(pc text, cc text) returns boolean language sql stable security definer set search_path = public as $$
  select public.ec_zone_kind() = 'all' or exists (select 1 from public.ec_zone_centers() z where z.project_code = pc and z.center_code = cc) $$;
create or replace function public.ec_zone_project(pc text) returns boolean language sql stable security definer set search_path = public as $$
  select public.ec_zone_kind() = 'all' or pc in (select public.ec_zone_projects()) $$;
grant execute on function public.ec_zone_kind(), public.ec_zone_areas(), public.ec_zone_sc(text, text), public.ec_zone_centers(), public.ec_zone_projects(),
  public.ec_zone_center(text, text), public.ec_zone_project(text), public.ec_norm(text) to authenticated;

-- 3. the shared scope checks: a Vendor Manager is limited to the zone (unchanged for 'all')
create or replace function public.can_scope_project(pc text) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Special') then true
    when app_role() = 'Vendor Manager' then public.ec_zone_project(pc)
    when app_role() = 'Project Manager' then exists (select 1 from projects p where p.code = pc and my_employee_id() = any (p.pm_ids::text[]))
    when app_role() in ('RM','AM') then exists (select 1 from center_assignments a where a.project_code = pc and my_employee_id() in (a.rm_id::text, a.am_id::text))
    else false end $$;
create or replace function public.can_scope_center(pc text, cc text) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Special') then true
    when app_role() = 'Vendor Manager' then public.ec_zone_center(pc, cc)
    when app_role() = 'Project Manager' then can_scope_project(pc)
    when app_role() in ('RM','AM') then exists (select 1 from center_assignments a where a.project_code = pc and a.center_code = cc and my_employee_id() in (a.rm_id::text, a.am_id::text))
    else false end $$;
create or replace function public.can_scope_sheet(pc text, rk text) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Special') then true
    when app_role() = 'Vendor Manager' then public.ec_zone_kind() = 'all' or public.ec_zone_center(pc, split_part(rk, '|', 1))
    when app_role() = 'Project Manager' then can_scope_project(pc)
    when app_role() in ('RM','AM') then can_scope_project(pc) and (
         not exists (select 1 from centers c where c.project_code = pc and c.center_code = split_part(rk, '|', 1))
         or can_scope_center(pc, split_part(rk, '|', 1)))
    else false end $$;
create or replace function public.ec_scope_center_svc(pc text, svc text, cc text) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Special') then true
    when app_role() = 'Vendor Manager' then public.ec_zone_center(pc, cc)
    when app_role() = 'Project Manager' then can_scope_project(pc)
    when app_role() in ('RM','AM') then exists (select 1 from center_assignments a where a.project_code = pc and a.service = svc and a.center_code = cc
                                                  and my_employee_id() in (a.rm_id::text, a.am_id::text))
    else false end $$;
create or replace function public.ec_scope_sheet_svc(pc text, svc text, rk text) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Special') then true
    when app_role() = 'Vendor Manager' then public.ec_zone_kind() = 'all' or public.ec_zone_center(pc, split_part(rk, '|', 1))
    when app_role() = 'Project Manager' then can_scope_project(pc)
    when app_role() in ('RM','AM') then can_scope_project(pc) and (
         not exists (select 1 from centers c where c.project_code = pc and c.center_code = split_part(rk, '|', 1))
         or ec_scope_center_svc(pc, svc, split_part(rk, '|', 1))
         or (svc = 'CSO' and ec_scope_center_svc(pc, 'CSO', split_part(rk, '|', 1))))
    else false end $$;
create or replace function public.ec_sees_bio_center(pid text, cc text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.ec_role()) in ('Super Admin','Admin','Special')
      or ((select public.ec_role()) = 'Vendor Manager' and public.ec_zone_center(pid, cc))
      or ((select public.ec_role()) = 'Project Manager' and pid in (select public.ec_pm_projects()))
      or ((select public.ec_role()) in ('RM','AM') and exists (select 1 from public.ec_my_centers() m
            where m.project_code = pid and m.center_code = cc and m.service in ('Biometric','CSO'))), false) $$;
create or replace function public.ec_sees_project(pid text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select public.ec_role()) in ('Super Admin','Admin','Special')
      or ((select public.ec_role()) = 'Vendor Manager' and public.ec_zone_project(pid))
      or pid in (select public.ec_my_projects()), false) $$;

-- 4. row rules that let a Vendor Manager see / change everything: limited to the zone.
--    rule := (rule without Vendor Manager) OR (Vendor Manager AND zone AND rule)   - the same for everybody else.
do $$ declare p record; z text; q text; c text; n int := 0;
begin
  for p in select * from pg_policies where schemaname = 'public'
             and tablename in ('projects','centers','center_assignments','calling_log','operator_calling','mock_calling','tv_data_download_calling','exam_day_calling','guard_list','op_list')
             and (coalesce(qual, '') || coalesce(with_check, '')) ~ '''Vendor Manager''::text'
             and (coalesce(qual, '') || coalesce(with_check, '')) !~ 'ec_zone' loop
    z := case p.tablename
           when 'projects' then '(SELECT public.ec_zone_kind()) = ''all'' OR code IN (SELECT public.ec_zone_projects())'
           when 'guard_list' then 'public.ec_zone_sc(state, city)'
           when 'op_list' then 'public.ec_zone_sc(state, city)'
           when 'centers' then '(SELECT public.ec_zone_kind()) = ''all'' OR (project_code, center_code) IN (SELECT * FROM public.ec_zone_centers())'
           when 'center_assignments' then '(SELECT public.ec_zone_kind()) = ''all'' OR (project_code, center_code) IN (SELECT * FROM public.ec_zone_centers())'
           when 'calling_log' then '(SELECT public.ec_zone_kind()) = ''all'' OR (project_code, center_code) IN (SELECT * FROM public.ec_zone_centers())'
           else '(SELECT public.ec_zone_kind()) = ''all'' OR (project_id, center_code) IN (SELECT * FROM public.ec_zone_centers())' end;
    q := case when p.qual is null then null else format('(%s) OR (((SELECT public.ec_role()) = ''Vendor Manager'') AND (%s) AND (%s))',
           replace(replace(p.qual, '''Vendor Manager''::text, ', ''), ', ''Vendor Manager''::text', ''), z, p.qual) end;
    c := case when p.with_check is null then null else format('(%s) OR (((SELECT public.ec_role()) = ''Vendor Manager'') AND (%s) AND (%s))',
           replace(replace(p.with_check, '''Vendor Manager''::text, ', ''), ', ''Vendor Manager''::text', ''), z, p.with_check) end;
    execute format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename)
         || case when q is not null then format(' using (%s)', q) else '' end
         || case when c is not null then format(' with check (%s)', c) else '' end;
    n := n + 1;
  end loop;
  raise notice '% row rules now limit ZM / VC to their zone', n;
end $$;

-- ==================== [033] 033_zm_vc_contacts.sql ====================
-- [033] ZM / VC mobile and email in ZM/VC DB, and logins straight from there.
--   ZM List gets ZM Mobile + ZM Email; Vendor Coordinator list gets VC Email.
--   Whoever signs in with a ZM Email becomes a ZM login (Vendor Manager) for the states of those rows; with a VC Email, a VC login for
--   those cities. No entry in PM/RM/AM DB is needed (that route from 032 still works too).
-- Run after 032. Safe to run again.

alter table public.zm_state add column if not exists zm_mobile text;
alter table public.zm_state add column if not exists zm_email text;
alter table public.vc_coordinators add column if not exists vc_email text;
create index if not exists zm_state_email on public.zm_state (lower(trim(zm_email)));
create index if not exists vc_coordinators_email on public.vc_coordinators (lower(trim(vc_email)));

-- the zone: by email in ZM/VC DB first, then by designation in PM/RM/AM DB (032)
create or replace function public.ec_zone_kind() returns text language sql stable security definer set search_path = public as $$
  select case when public.app_role() <> 'Vendor Manager' then 'all'
              when exists (select 1 from zm_state z where lower(trim(z.zm_email)) = public.ec_email() and coalesce(z.status, '') !~* 'inactive') then 'zm'
              when exists (select 1 from vc_coordinators v where lower(trim(v.vc_email)) = public.ec_email() and coalesce(v.status, '') !~* 'inactive') then 'vc'
              when e.role ~* '^\s*(zm|zonal\s*(manager|head))\s*$' then 'zm'
              when e.role ~* '^\s*(vc|vendor\s*co-?ordinator)\s*$' then 'vc'
              else 'all' end
    from (select (select role from employees where id::text = public.my_employee_id()) role) e $$;
create or replace function public.ec_zone_areas() returns table(state text, city text) language plpgsql stable security definer set search_path = public as $$
declare k text := public.ec_zone_kind(); e record; em text := public.ec_email();
begin
  if k = 'all' then return; end if;
  select * into e from employees where id::text = public.my_employee_id();
  if k = 'zm' then
    return query select distinct public.ec_norm(z.state), null::text from zm_state z
      where coalesce(z.status, '') !~* 'inactive'
        and (lower(trim(z.zm_email)) = em or (e.id is not null and public.ec_norm(z.zm_name) = public.ec_norm(e.name)));
  else
    return query select distinct public.ec_norm(v.state), public.ec_norm(v.city) from vc_coordinators v
      where coalesce(v.status, '') !~* 'inactive'
        and (lower(trim(v.vc_email)) = em
             or (e.id is not null and (public.ec_norm(v.coordinator_name) = public.ec_norm(e.name)
                 or (length(regexp_replace(coalesce(v.mobile, ''), '\D', '', 'g')) >= 10
                     and right(regexp_replace(coalesce(v.mobile, ''), '\D', '', 'g'), 10) = right(regexp_replace(coalesce(e.contact, ''), '\D', '', 'g'), 10)))));
  end if;
end $$;

-- a login whose email is a ZM / VC email becomes Vendor Manager (only from AM, the starting role; never Super Admin / Admin / PM / RM / Special)
create or replace function public.link_zone(only_email text default null) returns void language sql security definer set search_path = public as $$
  update profiles pr set role = 'Vendor Manager'
   where pr.role = 'AM' and (only_email is null or lower(pr.email) = lower(only_email))
     and (exists (select 1 from zm_state z where lower(trim(z.zm_email)) = lower(pr.email) and coalesce(z.status, '') !~* 'inactive')
       or exists (select 1 from vc_coordinators v where lower(trim(v.vc_email)) = lower(pr.email) and coalesce(v.status, '') !~* 'inactive')) $$;
revoke execute on function public.link_zone(text) from public, anon, authenticated;
create or replace function public.link_on_profile() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.link_profiles(new.email); perform public.link_zone(new.email); return null; end $$;
create or replace function public.link_on_zone() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.link_zone(null); return null; end $$;
drop trigger if exists link_on_zm on public.zm_state;
create trigger link_on_zm after insert or update of zm_email, status on public.zm_state for each statement execute function public.link_on_zone();
drop trigger if exists link_on_vco on public.vc_coordinators;
create trigger link_on_vco after insert or update of vc_email, status on public.vc_coordinators for each statement execute function public.link_on_zone();
select public.link_zone(null);   -- people who have already signed in

-- the signed-in person's email: from the login token, else from their profile (more robust)
create or replace function public.ec_email() returns text language sql stable security definer set search_path = public as $$
  select case when public.ec_view_as() is not null then (select lower(email) from profiles where id = public.ec_view_as())
              else coalesce(nullif(lower(auth.jwt() ->> 'email'), ''), (select lower(email) from profiles where id = auth.uid())) end $$;

-- sign-in: besides Innovatiview accounts, PM/RM/AM DB and special logins, a ZM Email / VC Email from ZM/VC DB may sign in
create or replace function public.only_innovatiview() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if lower(split_part(new.email, '@', 2)) in ('innovatiview.in', 'innovatiview.com') then return new; end if;
  if exists (select 1 from employees e where lower(trim(e.email)) = lower(trim(new.email)) and coalesce(e.status, 'Active') <> 'Inactive') then return new; end if;
  if exists (select 1 from special_logins s where s.email = lower(trim(new.email)) and s.active) then return new; end if;
  if exists (select 1 from zm_state z where lower(trim(z.zm_email)) = lower(trim(new.email)) and coalesce(z.status, '') !~* 'inactive') then return new; end if;
  if exists (select 1 from vc_coordinators v where lower(trim(v.vc_email)) = lower(trim(new.email)) and coalesce(v.status, '') !~* 'inactive') then return new; end if;
  raise exception 'This email is not allowed. Use an Innovatiview account or ask an Admin to add your email to the people list or ZM/VC DB.';
end $$;

-- ==================== [034] 034_vc_whole_state.sql ====================
-- [034] Fix: a VC row with City empty means the whole state (as in ZM/VC DB → VC Coordinators). 033 treated it as a city named "",
-- so such a VC saw no centers and no projects. Run after 033. Safe to run again.
create or replace function public.ec_zone_areas() returns table(state text, city text) language plpgsql stable security definer set search_path = public as $$
declare k text := public.ec_zone_kind(); e record; em text := public.ec_email();
begin
  if k = 'all' then return; end if;
  select * into e from employees where id::text = public.my_employee_id();
  if k = 'zm' then
    return query select distinct public.ec_norm(z.state), null::text from zm_state z
      where coalesce(z.status, '') !~* 'inactive'
        and (lower(trim(z.zm_email)) = em or (e.id is not null and public.ec_norm(z.zm_name) = public.ec_norm(e.name)));
  else
    return query select distinct public.ec_norm(v.state), nullif(public.ec_norm(v.city), '') from vc_coordinators v   -- empty City = whole state
      where coalesce(v.status, '') !~* 'inactive'
        and (lower(trim(v.vc_email)) = em
             or (e.id is not null and (public.ec_norm(v.coordinator_name) = public.ec_norm(e.name)
                 or (length(regexp_replace(coalesce(v.mobile, ''), '\D', '', 'g')) >= 10
                     and right(regexp_replace(coalesce(v.mobile, ''), '\D', '', 'g'), 10) = right(regexp_replace(coalesce(e.contact, ''), '\D', '', 'g'), 10)))));
  end if;
end $$;

