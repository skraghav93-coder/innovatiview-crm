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
