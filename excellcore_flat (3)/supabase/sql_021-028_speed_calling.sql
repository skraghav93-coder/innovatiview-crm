-- ExcellCore database, parts 021 to 028: Safety + users, RM/AM per service, fast access rules, number lookup, SeQRView sync, delete employee, call log.
-- Merged from the separate numbered files (one section per old file, marked ===== [NNN] =====), in the order they must run.
-- A database that already ran these parts does not need them again; for a new database run the four sql_*.sql files in order.

-- ==================== [021] 021_safety_speed_users.sql ====================
-- [021] Data safety, speed, storage and user features
-- Run after 020 in the SQL Editor. Safe to run again. Parts that need a Supabase feature (Storage, Realtime, pg_cron) are skipped
-- quietly when it is not there; see README "December 1 round" for the two scheduled jobs (backup, alerts) that need your project URL.

------------------------------------------------------------------------------------------------
-- 1. Sr AM spelt in any way ("Sr AM", "Sr. AM", "SR AM", "Senior Area Manager") signs in with the AM scope
------------------------------------------------------------------------------------------------
create or replace function public.role_of_employee(r text) returns text language sql immutable as $$
  select case
    when lower(coalesce(r, '')) like '%project manager%' then 'Project Manager'
    when coalesce(r, '') ~* '^\s*(sr\.?|senior)\s*(am|area\s*manager)\s*$' then 'AM'
    when lower(coalesce(r, '')) like '%regional manager%' or lower(trim(coalesce(r, ''))) = 'rm' then 'RM'
    when lower(coalesce(r, '')) like '%area manager%' or lower(trim(coalesce(r, ''))) = 'am' then 'AM'
  end $$;

------------------------------------------------------------------------------------------------
-- 2. Cell history: who changed one cell, when, from what to what (for anyone who can see the row)
------------------------------------------------------------------------------------------------
create or replace function public.cell_history(p_table text, p_project text, p_center text, p_row_key text, p_col text)
returns table(at timestamptz, actor_name text, actor_email text, action text, old_value text, new_value text)
language plpgsql stable security definer set search_path = public as $$
declare lbl text; pcs text[];
begin
  if app_role() is null then raise exception 'Sign in first'; end if;
  if p_table not in ('operator_calling','mock_calling','tv_data_download_calling','exam_day_calling','guard_list','op_list','centers','center_assignments') then
    raise exception 'No history for %', p_table; end if;
  if p_center is not null and p_center <> '' then
    if not can_scope_sheet(p_project, p_center) then raise exception 'Not allowed'; end if;
    if position(' ' || p_center || ' ' in ' ' || coalesce(p_row_key, '') || ' ') = 0 then raise exception 'Not allowed'; end if;   -- the row must be of that center (PX1 is not PX10)
  elsif not (app_role() in ('Super Admin','Admin','Vendor Manager','Special') or can_scope_project(p_project)) then
    raise exception 'Not allowed';
  end if;
  lbl := field_label(p_table, p_col);
  select array_agg(v) into pcs from (select p_project as v union select value from projects j, jsonb_each_text(coalesce(j.details->'pcodes', '{}'::jsonb)) where j.code = p_project) x;
  return query
    select c.at, c.actor_name, c.actor_email, c.action, c.old_value, c.new_value
      from change_log c
     where c.table_name = p_table and c.row_key = p_row_key and (p_col is null or c.field = lbl) and c.project_code = any (pcs)
     order by c.at desc limit 100;
end $$;
revoke all on function public.cell_history(text, text, text, text, text) from public, anon;
grant execute on function public.cell_history(text, text, text, text, text) to authenticated;

------------------------------------------------------------------------------------------------
-- 3. Live updates: open screens are told about changes (Supabase Realtime, filtered by the same access rules)
------------------------------------------------------------------------------------------------
do $$ declare t text; begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['operator_calling','mock_calling','tv_data_download_calling','exam_day_calling','guard_list','op_list','centers','center_assignments','projects'] loop
      begin execute format('alter publication supabase_realtime add table public.%I', t); exception when duplicate_object then null; end;
    end loop;
  end if;
end $$;

------------------------------------------------------------------------------------------------
-- 4. Archived projects: finished projects that are no longer loaded at sign-in (opened on demand, read only)
------------------------------------------------------------------------------------------------
alter table public.projects drop constraint if exists projects_status_check;
alter table public.projects add constraint projects_status_check check (status = any (array['Upcoming','Active','Completed','Postponed','Cancelled','Archived']));

------------------------------------------------------------------------------------------------
-- 5. Per-user saved views and settings
------------------------------------------------------------------------------------------------
create table if not exists public.user_prefs (
  user_id uuid not null default auth.uid(),
  key     text not null,
  value   jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.user_prefs enable row level security;
grant select, insert, update, delete on public.user_prefs to authenticated;
drop policy if exists own_user_prefs on public.user_prefs;
create policy own_user_prefs on public.user_prefs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

------------------------------------------------------------------------------------------------
-- 6. Login history and "sign out everywhere"
------------------------------------------------------------------------------------------------
create table if not exists public.login_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid, email text, name text, role text, device text, ip text
);
alter table public.login_events enable row level security;
grant select on public.login_events to authenticated;
drop policy if exists sel_login_events on public.login_events;
create policy sel_login_events on public.login_events for select to authenticated using (app_role() = 'Super Admin');

alter table public.profiles add column if not exists signout_after timestamptz;   -- sessions started before this are ended by the app

create or replace function public.log_login(p_device text) returns void language plpgsql security definer set search_path = public as $$
declare pr record; ip text;
begin
  if auth.uid() is null then return; end if;
  select * into pr from profiles where id = auth.uid();
  begin ip := split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for', ''), ',', 1); exception when others then ip := null; end;
  insert into login_events(user_id, email, name, role, device, ip) values (auth.uid(), pr.email, pr.name, pr.role, left(coalesce(p_device, ''), 300), nullif(ip, ''));
end $$;
revoke all on function public.log_login(text) from public, anon;
grant execute on function public.log_login(text) to authenticated;

create or replace function public.my_signout_after() returns timestamptz language sql stable security definer set search_path = public as $$
  select signout_after from profiles where id = auth.uid() $$;
revoke all on function public.my_signout_after() from public, anon;
grant execute on function public.my_signout_after() to authenticated;

create or replace function public.force_signout(p_email text) returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; uid uuid;
begin
  if app_role() <> 'Super Admin' then raise exception 'Only a Super Admin can sign people out'; end if;
  update profiles set signout_after = now() where lower(email) = lower(p_email) returning id into uid;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'No login with email %', p_email; end if;
  begin execute 'delete from auth.refresh_tokens where user_id = $1::text' using uid; exception when others then null; end;   -- ends saved sessions on Supabase
  begin execute 'delete from auth.sessions where user_id = $1' using uid; exception when others then null; end;
  return n;
end $$;
revoke all on function public.force_signout(text) from public, anon;
grant execute on function public.force_signout(text) to authenticated;

------------------------------------------------------------------------------------------------
-- 7. Clean-up of old records (after the daily backup has kept a copy)
------------------------------------------------------------------------------------------------
create or replace function public.cleanup_old_data() returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb := '{}'::jsonb; n int;
begin
  delete from deleted_rows where deleted_at < now() - interval '90 days';  get diagnostics n = row_count; r := r || jsonb_build_object('recycle_bin', n);
  delete from call_jobs    where created_at < now() - interval '180 days'; get diagnostics n = row_count; r := r || jsonb_build_object('call_jobs', n);
  delete from change_log   where at < now() - interval '365 days';         get diagnostics n = row_count; r := r || jsonb_build_object('change_log', n);
  delete from audit_log    where at < now() - interval '365 days';         get diagnostics n = row_count; r := r || jsonb_build_object('audit_log', n);
  delete from login_events where at < now() - interval '180 days';         get diagnostics n = row_count; r := r || jsonb_build_object('login_events', n);
  return r;
end $$;
revoke all on function public.cleanup_old_data() from public, anon, authenticated;

do $$ begin
  begin create extension if not exists pg_cron; exception when others then null; end;
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    begin perform cron.unschedule('excellcore-cleanup'); exception when others then null; end;
    perform cron.schedule('excellcore-cleanup', '30 21 * * *', 'select public.cleanup_old_data()');   -- 03:00 IST
  end if;
end $$;

------------------------------------------------------------------------------------------------
-- 8. Storage: backups (Super Admin only) and attachments (photos, dockets, recordings) by project
--    Files of a project are kept under  <project code with / as ~>/<sheet>/<row>/<file name>
------------------------------------------------------------------------------------------------
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets(id, name, public) values ('backups', 'backups', false) on conflict (id) do nothing;
    insert into storage.buckets(id, name, public) values ('files', 'files', false) on conflict (id) do nothing;
    execute 'drop policy if exists ec_backups_read on storage.objects';
    execute $p$create policy ec_backups_read on storage.objects for select to authenticated using (bucket_id = 'backups' and public.app_role() = 'Super Admin')$p$;
    execute 'drop policy if exists ec_files_read on storage.objects';
    execute $p$create policy ec_files_read on storage.objects for select to authenticated using (bucket_id = 'files' and (public.app_role() in ('Super Admin','Admin','Vendor Manager','Special') or public.can_scope_project(replace(split_part(name, '/', 1), '~', '/'))))$p$;
    execute 'drop policy if exists ec_files_write on storage.objects';
    execute $p$create policy ec_files_write on storage.objects for insert to authenticated with check (bucket_id = 'files' and public.app_role() not in ('Vendor Manager') and (public.app_role() in ('Super Admin','Admin','Special') or public.can_scope_project(replace(split_part(name, '/', 1), '~', '/'))))$p$;
    execute 'drop policy if exists ec_files_delete on storage.objects';
    execute $p$create policy ec_files_delete on storage.objects for delete to authenticated using (bucket_id = 'files' and (public.app_role() in ('Super Admin','Admin') or owner = auth.uid()))$p$;
  end if;
end $$;

------------------------------------------------------------------------------------------------
-- 9. Alerts: what each RM / AM / PM still has open for the next days (used by the app's bell and the daily e-mail)
------------------------------------------------------------------------------------------------
create or replace function public.alert_items(p_days int default 3)
returns table(employee_id text, email text, name text, kind text, project_code text, center_code text, exam_date date, detail text)
language sql stable security definer set search_path = public as $$
  with soon as (
    select j.code, d::date as exam_date
      from projects j, jsonb_array_elements_text(coalesce(j.details->'dates', '[]'::jsonb)) d
     where j.status in ('Active', 'Upcoming') and d ~ '^\d{4}-\d{2}-\d{2}$' and d::date between current_date and current_date + p_days
  ),
  who as (
    select a.project_code, a.center_code, x.emp
      from center_assignments a cross join lateral (values (a.rm_id), (a.am_id)) x(emp) where x.emp is not null and x.emp <> ''
    union
    select j.code, null, unnest(j.pm_ids) from projects j
  ),
  -- operators on an exam within the next days who are not confirmed as Going
  unconf as (
    select o.project_id as pc, o.center_code, o.exam_date::date as exam_date, count(*) as n
      from operator_calling o join soon s on s.code = o.project_id and s.exam_date = o.exam_date::date
     where coalesce(o.biometric_calling_status, '') <> 'Going'
     group by 1, 2, 3
  ),
  novendor as (
    select c.project_code as pc, c.center_code, min(s.exam_date) as exam_date
      from centers c join soon s on s.code = c.project_code
     where coalesce(c.vc_code, '') = '' and c.service in ('Biometric', 'Frisking')
     group by 1, 2
  ),
  items as (
    select pc, center_code, exam_date, 'Operators not confirmed' as kind, n || ' operator(s) not confirmed as Going' as detail from unconf
    union all
    select pc, center_code, exam_date, 'Center without vendor', 'no vendor chosen' from novendor
  )
  select distinct w.emp, e.email, e.name, i.kind, i.pc, i.center_code, i.exam_date, i.detail
    from items i join who w on w.project_code = i.pc and (w.center_code is null or w.center_code = i.center_code)
    join employees e on e.id::text = w.emp
   where coalesce(e.status, 'Active') = 'Active'
$$;
revoke all on function public.alert_items(int) from public, anon, authenticated;

create or replace function public.my_alerts(p_days int default 3)
returns table(kind text, project_code text, center_code text, exam_date date, detail text)
language sql stable security definer set search_path = public as $$
  select distinct a.kind, a.project_code, a.center_code, a.exam_date, a.detail from public.alert_items(p_days) a
   where a.employee_id = public.my_employee_id()
      or (public.app_role() in ('Super Admin', 'Admin'))
   order by a.exam_date, a.project_code, a.center_code
   limit 500 $$;
revoke all on function public.my_alerts(int) from public, anon;
grant execute on function public.my_alerts(int) to authenticated;

-- the daily e-mail function (service role) reads the alert list
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.alert_items(int) to service_role';
    execute 'grant execute on function public.cleanup_old_data() to service_role';
  end if;
end $$;

-- ==================== [022] 022_rm_am_per_service.sql ====================
-- [022] RM and AM are chosen per service: the Biometric, Frisking and CSO RM / AM of a center can be different people
-- (the Project Manager stays per project). Run after 021. Safe to run again.
-- Existing assignments are copied to every service of their project, so nothing is lost; change them per service afterwards.

alter table public.center_assignments add column if not exists service text;

begin;   -- steps 1-3 together: all or nothing
-- 1. every existing row gets the first service of its project
alter table public.center_assignments disable trigger user;   -- a copy is not a change by anyone: no history, no checks
update public.center_assignments a
   set service = coalesce((select case when 'Biometric' = any (p.services) then 'Biometric' else p.services[1] end from public.projects p where p.code = a.project_code), 'Biometric')
 where a.service is null;
alter table public.center_assignments alter column service set not null;
-- 2. the key becomes project + service + center
do $$ begin
  if exists (select 1 from pg_constraint where conrelid = 'public.center_assignments'::regclass and contype = 'p'
             and pg_get_constraintdef(oid) <> 'PRIMARY KEY (project_code, service, center_code)') then
    execute 'alter table public.center_assignments drop constraint ' || (select conname from pg_constraint where conrelid = 'public.center_assignments'::regclass and contype = 'p');
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.center_assignments'::regclass and contype = 'p') then
    alter table public.center_assignments add primary key (project_code, service, center_code);
  end if;
end $$;
-- 3. a copy for each other service of the project (only the first time: a center that already has a row for a service keeps it)
insert into public.center_assignments (project_code, service, center_code, rm_id, am_id, rm_name, am_code, ach, csup, dr, extra,
                                       created_at, created_by_id, created_by_email, created_by_name, updated_at, updated_by_id, updated_by_email, updated_by_name)
select a.project_code, s.svc, a.center_code, a.rm_id, a.am_id, a.rm_name, a.am_code, a.ach, a.csup, a.dr, a.extra,
       a.created_at, a.created_by_id, a.created_by_email, a.created_by_name, a.updated_at, a.updated_by_id, a.updated_by_email, a.updated_by_name
  from public.center_assignments a join public.projects p on p.code = a.project_code
  cross join lateral unnest(p.services) s(svc)
 where s.svc <> a.service
   and not exists (select 1 from public.center_assignments b where b.project_code = a.project_code and b.center_code = a.center_code and b.service = s.svc)
   and not exists (select 1 from public.center_assignments b where b.project_code = a.project_code and b.center_code = a.center_code and b.service <> a.service)   -- not yet split
on conflict do nothing;
alter table public.center_assignments enable trigger user;
commit;
create index if not exists center_assignments_people_idx on public.center_assignments (project_code, rm_id, am_id);

-- Is the signed-in RM / AM the RM or AM of this center for this service?
-- (named ec_... so they never clash with a function of the same purpose that a database may already have)
create or replace function public.ec_scope_center_svc(pc text, svc text, cc text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Vendor Manager','Special') then true
    when app_role() = 'Project Manager' then can_scope_project(pc)
    when app_role() in ('RM','AM') then exists (select 1 from center_assignments a where a.project_code = pc and a.service = svc and a.center_code = cc
                                                  and my_employee_id() in (a.rm_id::text, a.am_id::text))
    else false end $$;

-- calling sheets: an RM / AM works only on the service he is RM / AM of (a key that is not a center, e.g. a group, follows the project)
create or replace function public.ec_scope_sheet_svc(pc text, svc text, rk text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Vendor Manager','Special') then true
    when app_role() = 'Project Manager' then can_scope_project(pc)
    when app_role() in ('RM','AM') then can_scope_project(pc) and (
         not exists (select 1 from centers c where c.project_code = pc and c.center_code = split_part(rk, '|', 1))
         or ec_scope_center_svc(pc, svc, split_part(rk, '|', 1))
         -- CSO centers are the Bio Center List's
         or (svc = 'CSO' and ec_scope_center_svc(pc, 'CSO', split_part(rk, '|', 1))))
    else false end $$;

do $$ declare t text; begin
  foreach t in array array['operator_calling','mock_calling','tv_data_download_calling','exam_day_calling'] loop
    execute format('drop policy if exists sel_%1$s on public.%1$I', t);
    execute format('drop policy if exists ins_%1$s on public.%1$I', t);
    execute format('drop policy if exists upd_%1$s on public.%1$I', t);
    execute format('drop policy if exists del_%1$s on public.%1$I', t);
    execute format('create policy sel_%1$s on public.%1$I for select to authenticated using (ec_scope_sheet_svc(project_id, service, center_code))', t);
    execute format($p$create policy ins_%1$s on public.%1$I for insert to authenticated with check (app_role() <> 'Vendor Manager' and ec_scope_sheet_svc(project_id, service, center_code))$p$, t);
    execute format($p$create policy upd_%1$s on public.%1$I for update to authenticated using (app_role() <> 'Vendor Manager' and ec_scope_sheet_svc(project_id, service, center_code)) with check (app_role() <> 'Vendor Manager' and ec_scope_sheet_svc(project_id, service, center_code))$p$, t);
    execute format($p$create policy del_%1$s on public.%1$I for delete to authenticated using (app_role() in ('Super Admin','Admin','Project Manager','RM','AM') and ec_scope_sheet_svc(project_id, service, center_code))$p$, t);
  end loop;
end $$;

-- assignments: per service
drop policy if exists sel_center_assignments on public.center_assignments;
drop policy if exists ins_center_assignments on public.center_assignments;
drop policy if exists upd_center_assignments on public.center_assignments;
drop policy if exists del_center_assignments on public.center_assignments;
create policy sel_center_assignments on public.center_assignments for select to authenticated using (ec_scope_center_svc(project_code, service, center_code));
create policy ins_center_assignments on public.center_assignments for insert to authenticated with check (app_role() in ('Super Admin','Admin','Project Manager','RM','AM') and ec_scope_center_svc(project_code, service, center_code));
create policy upd_center_assignments on public.center_assignments for update to authenticated using (app_role() in ('Super Admin','Admin','Project Manager','RM','AM') and ec_scope_center_svc(project_code, service, center_code)) with check (app_role() in ('Super Admin','Admin','Project Manager','RM','AM') and ec_scope_center_svc(project_code, service, center_code));
create policy del_center_assignments on public.center_assignments for delete to authenticated using (app_role() in ('Super Admin','Admin','Project Manager','RM','AM') and ec_scope_center_svc(project_code, service, center_code));

-- center lists: the RM / AM of a service sees that service's list; the CSO RM / AM also sees the Bio list (CSO centers come from it)
drop policy if exists sel_centers on public.centers;
create policy sel_centers on public.centers for select to authenticated using (
  ec_scope_center_svc(project_code, service, center_code) or (service = 'Biometric' and ec_scope_center_svc(project_code, 'CSO', center_code)));

-- the Guard List (Frisking) and OP List (Biometric): the RM of that service owns the group
create or replace function public.rm_owns_group(pid text, svc text, gk text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from centers c join center_assignments a on a.project_code = c.project_code and a.center_code = c.center_code and a.service = c.service
                 where c.project_code = pid and c.service = svc and coalesce(c.state, '') = split_part(gk, '|', 1) and coalesce(c.city, '') = split_part(gk, '|', 2)
                   and coalesce(c.vc_code, '') = split_part(gk, '|', 3) and a.rm_id::text = public.my_employee_id()) $$;

-- AI calling: the targets of one service
create or replace function public.can_call_targets(pairs jsonb) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select distinct jsonb_build_object('p', e->>'p', 'c', e->>'c') x
      from jsonb_array_elements(coalesce(pairs, '[]'::jsonb)) e
     where app_role() in ('Super Admin', 'Admin', 'Project Manager', 'RM', 'AM')
       and (case when coalesce(e->>'s', '') <> '' then ec_scope_sheet_svc(e->>'p', e->>'s', e->>'c') else can_scope_sheet(e->>'p', e->>'c') end)) z $$;

-- alerts: each service's RM / AM gets the items of that service
create or replace function public.alert_items(p_days int default 3)
returns table(employee_id text, email text, name text, kind text, project_code text, center_code text, exam_date date, detail text)
language sql stable security definer set search_path = public as $$
  with soon as (
    select j.code, d::date as exam_date
      from projects j, jsonb_array_elements_text(coalesce(j.details->'dates', '[]'::jsonb)) d
     where j.status in ('Active', 'Upcoming') and d ~ '^\d{4}-\d{2}-\d{2}$' and d::date between current_date and current_date + p_days
  ),
  who as (
    select a.project_code, a.service, a.center_code, x.emp
      from center_assignments a cross join lateral (values (a.rm_id), (a.am_id)) x(emp) where x.emp is not null and x.emp <> ''
    union
    select j.code, null, null, unnest(j.pm_ids) from projects j
  ),
  unconf as (
    select o.project_id as pc, o.service, o.center_code, o.exam_date::date as exam_date, count(*) as n
      from operator_calling o join soon s on s.code = o.project_id and s.exam_date = o.exam_date::date
     where coalesce(o.biometric_calling_status, '') <> 'Going'
     group by 1, 2, 3, 4
  ),
  novendor as (
    select c.project_code as pc, c.service, c.center_code, min(s.exam_date) as exam_date
      from centers c join soon s on s.code = c.project_code
     where coalesce(c.vc_code, '') = '' and c.service in ('Biometric', 'Frisking')
     group by 1, 2, 3
  ),
  items as (
    select pc, service, center_code, exam_date, 'Operators not confirmed (' || service || ')' as kind, n || ' operator(s) not confirmed as Going' as detail from unconf
    union all
    select pc, service, center_code, exam_date, 'Center without vendor (' || service || ')', 'no vendor chosen' from novendor
  )
  select distinct w.emp, e.email, e.name, i.kind, i.pc, i.center_code, i.exam_date, i.detail
    from items i join who w on w.project_code = i.pc and (w.center_code is null or (w.center_code = i.center_code and w.service = i.service))
    join employees e on e.id::text = w.emp
   where coalesce(e.status, 'Active') = 'Active'
$$;
revoke all on function public.alert_items(int) from public, anon, authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function public.alert_items(int) to service_role'; end if; end $$;

-- ==================== [023] 023_fast_access_rules.sql ====================
-- [023] Fast access rules for RM / AM / Project Manager logins
-- The rules of 022 asked "may this person see this row?" once per row, with several look-ups each time: a project of 8,000 operator
-- rows took about 30 seconds for an RM and the sheets did not load ("Could not load"). Here the list of centers / projects a person may
-- see is worked out ONCE per request and every row is just matched against it. Same rules, same result. Run after 022. Safe to run again.

-- who am I (evaluated once per request when used as (select ...))
create or replace function public.ec_role() returns text language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and active $$;

-- the (project, service, center) of every center the signed-in RM / AM is RM or AM of
create or replace function public.ec_my_centers() returns table(project_code text, service text, center_code text)
language sql stable security definer set search_path = public as $$
  select a.project_code, a.service, a.center_code from center_assignments a, (select public.my_employee_id() as me) m
   where m.me is not null and (a.rm_id::text = m.me or a.am_id::text = m.me) $$;

-- projects the signed-in person works on: PM of the project, or RM / AM of at least one of its centers
create or replace function public.ec_my_projects() returns setof text language sql stable security definer set search_path = public as $$
  select p.code from projects p, (select public.my_employee_id() as me) m where m.me is not null and m.me = any (p.pm_ids::text[])
  union
  select distinct project_code from public.ec_my_centers() $$;
create or replace function public.ec_pm_projects() returns setof text language sql stable security definer set search_path = public as $$
  select p.code from projects p, (select public.my_employee_id() as me) m where m.me is not null and m.me = any (p.pm_ids::text[]) $$;

-- every center of a project (to tell a center row from a group / other key, as before)
create or replace function public.ec_project_centers() returns table(project_code text, center_code text)
language sql stable security definer set search_path = public as $$
  select distinct c.project_code, c.center_code from centers c where c.project_code in (select public.ec_my_projects()) $$;

grant execute on function public.ec_role(), public.ec_my_centers(), public.ec_my_projects(), public.ec_pm_projects(), public.ec_project_centers() to authenticated;
revoke execute on function public.ec_role(), public.ec_my_centers(), public.ec_my_projects(), public.ec_pm_projects(), public.ec_project_centers() from anon;

-- the four center-level calling sheets
do $$ declare t text; rule text; begin
  rule := $r$(
      (select public.ec_role()) in ('Super Admin','Admin','Vendor Manager','Special')
   or ((select public.ec_role()) = 'Project Manager' and project_id in (select public.ec_pm_projects()))
   or ((select public.ec_role()) in ('RM','AM') and (
          (project_id, service, center_code) in (select * from public.ec_my_centers())
       or (project_id in (select public.ec_my_projects()) and (project_id, center_code) not in (select * from public.ec_project_centers())))))$r$;
  foreach t in array array['operator_calling','mock_calling','tv_data_download_calling','exam_day_calling'] loop
    execute format('drop policy if exists sel_%1$s on public.%1$I', t);
    execute format('drop policy if exists ins_%1$s on public.%1$I', t);
    execute format('drop policy if exists upd_%1$s on public.%1$I', t);
    execute format('drop policy if exists del_%1$s on public.%1$I', t);
    execute format('create policy sel_%1$s on public.%1$I for select to authenticated using %2$s', t, rule);
    execute format($p$create policy ins_%1$s on public.%1$I for insert to authenticated with check ((select public.ec_role()) <> 'Vendor Manager' and %2$s)$p$, t, rule);
    execute format($p$create policy upd_%1$s on public.%1$I for update to authenticated using ((select public.ec_role()) <> 'Vendor Manager' and %2$s) with check ((select public.ec_role()) <> 'Vendor Manager' and %2$s)$p$, t, rule);
    execute format($p$create policy del_%1$s on public.%1$I for delete to authenticated using ((select public.ec_role()) in ('Super Admin','Admin','Project Manager','RM','AM') and %2$s)$p$, t, rule);
  end loop;
end $$;

-- Guard List / OP List: rows are groups (state | city | vendor), so the project decides, as before
do $$ declare t text; rule text; begin
  rule := $r$(
      (select public.ec_role()) in ('Super Admin','Admin','Vendor Manager','Special')
   or ((select public.ec_role()) in ('Project Manager','RM','AM') and project_id in (select public.ec_my_projects())))$r$;
  foreach t in array array['guard_list','op_list'] loop
    execute format('drop policy if exists sel_%1$s on public.%1$I', t);
    execute format('create policy sel_%1$s on public.%1$I for select to authenticated using %2$s', t, rule);
    execute format('drop policy if exists ins_%1$s on public.%1$I', t);
    execute format($p$create policy ins_%1$s on public.%1$I for insert to authenticated with check ((select public.ec_role()) in ('Super Admin','Admin','Vendor Manager','Project Manager','RM','Special') and %2$s)$p$, t, rule);
    execute format('drop policy if exists upd_%1$s on public.%1$I', t);
    execute format($p$create policy upd_%1$s on public.%1$I for update to authenticated using ((select public.ec_role()) in ('Super Admin','Admin','Vendor Manager','Project Manager','RM','Special') and %2$s) with check ((select public.ec_role()) in ('Super Admin','Admin','Vendor Manager','Project Manager','RM','Special') and %2$s)$p$, t, rule);
  end loop;
end $$;

-- center lists: an RM / AM sees the centers of the services he works on (and the CSO RM / AM the Bio list)
drop policy if exists sel_centers on public.centers;
create policy sel_centers on public.centers for select to authenticated using (
      (select public.ec_role()) in ('Super Admin','Admin','Vendor Manager','Special')
   or ((select public.ec_role()) = 'Project Manager' and project_code in (select public.ec_pm_projects()))
   or ((select public.ec_role()) in ('RM','AM') and (
          (project_code, service, center_code) in (select * from public.ec_my_centers())
       or (service = 'Biometric' and (project_code, 'CSO'::text, center_code) in (select * from public.ec_my_centers())))));

-- assignments
drop policy if exists sel_center_assignments on public.center_assignments;
create policy sel_center_assignments on public.center_assignments for select to authenticated using (
      (select public.ec_role()) in ('Super Admin','Admin','Vendor Manager','Special')
   or ((select public.ec_role()) = 'Project Manager' and project_code in (select public.ec_pm_projects()))
   or ((select public.ec_role()) in ('RM','AM') and (project_code, service, center_code) in (select * from public.ec_my_centers())));

-- calling log (per center, any service)
drop policy if exists sel_calling_log on public.calling_log;
create policy sel_calling_log on public.calling_log for select to authenticated using (
      (select public.ec_role()) in ('Super Admin','Admin','Vendor Manager','Special')
   or ((select public.ec_role()) = 'Project Manager' and project_code in (select public.ec_pm_projects()))
   or ((select public.ec_role()) in ('RM','AM') and (project_code, center_code) in (select m.project_code, m.center_code from public.ec_my_centers() m)));

-- the project list itself: same idea (it is read at every sign-in)
do $$ declare q text; begin
  select coalesce(qual, '') into q from pg_policies where tablename = 'projects' and policyname = 'sel_projects';
  if q ~ 'can_scope_project' then
    drop policy sel_projects on public.projects;
    create policy sel_projects on public.projects for select to authenticated using (
          (select public.ec_role()) in ('Super Admin','Admin','Vendor Manager','Special')
       or code in (select public.ec_my_projects()));
  end if;
end $$;

create index if not exists center_assignments_rm_idx on public.center_assignments (rm_id);
create index if not exists center_assignments_am_idx on public.center_assignments (am_id);
analyze public.center_assignments;

-- A project's sheet is read in pages, by project, in key order: these indexes give the rows already in that order (no sorting of the
-- whole project for every page).
create index if not exists operator_calling_proj_key_idx on public.operator_calling (project_id, project_code, service, center_code, exam_date, op_no);
create index if not exists mock_calling_proj_key_idx on public.mock_calling (project_id, project_code, service, center_code);
create index if not exists tv_data_download_calling_proj_key_idx on public.tv_data_download_calling (project_id, project_code, service, center_code);
create index if not exists exam_day_calling_proj_key_idx on public.exam_day_calling (project_id, project_code, service, center_code, exam_date);
create index if not exists guard_list_proj_key_idx on public.guard_list (project_id, project_code, service, group_key);
create index if not exists op_list_proj_key_idx on public.op_list (project_id, project_code, service, group_key);
analyze public.operator_calling; analyze public.mock_calling; analyze public.exam_day_calling;

-- ==================== [024] 024_number_change_resets_results.sql ====================
-- [024] When the operator number of an Operator Calling row is changed or removed, the calling results of that row belonged to
-- the old number, so they are cleared: Biometric Calling Status, AI Calling Status, AI Calling, Recording URL and the SeQRView values.
-- Done in the database too, so it holds whoever changes the number and however (screen, upload, another tool).
-- A value given in the same change (e.g. a new number and its status uploaded together) is kept. Run after 023. Safe to run again.

create or replace function public.ec_number_reset() returns trigger language plpgsql as $$
begin
  if regexp_replace(coalesce(new.biometric_operator_number, ''), '\D', '', 'g') is distinct from regexp_replace(coalesce(old.biometric_operator_number, ''), '\D', '', 'g') then
    if new.biometric_calling_status is not distinct from old.biometric_calling_status then new.biometric_calling_status := null; end if;
    if new.ai_calling_status        is not distinct from old.ai_calling_status        then new.ai_calling_status := null; end if;
    if new.ai_calling               is not distinct from old.ai_calling               then new.ai_calling := null; end if;
    if new.recording_url            is not distinct from old.recording_url            then new.recording_url := null; end if;
    if new.seqrview_status          is not distinct from old.seqrview_status          then new.seqrview_status := null; end if;
    if new.seqrview_name            is not distinct from old.seqrview_name            then new.seqrview_name := null; end if;
    if new.seqrview_onboard         is not distinct from old.seqrview_onboard         then new.seqrview_onboard := null; end if;
    if new.seqrview_onboarded_on    is not distinct from old.seqrview_onboarded_on    then new.seqrview_onboarded_on := null; end if;
    if new.onboarded                is not distinct from old.onboarded                then new.onboarded := null; end if;
  end if;
  return new;
end $$;

-- "zz_" so it runs after the other checks on the table (they run in name order)
drop trigger if exists zz_number_reset on public.operator_calling;
create trigger zz_number_reset before update on public.operator_calling for each row execute function public.ec_number_reset();

-- ==================== [025] 025_number_lookup.sql ====================
-- [025] Operator number works like a LOOK-UP of earlier calls
-- When an Operator Calling row gets a number (typed, uploaded, or changed), the calling results are taken from earlier calls to that
-- same number for the same project, service and center: other rows of the sheet (manual Biometric Calling Status) and AI / click to
-- call results (call_jobs). With several, the most positive wins (Going over Not Connected ...); with the same, the latest.
-- Nothing found: the results are empty (as 024). A value given in the same change (e.g. uploaded with the number) is kept.
-- Replaces the trigger of 024. Run after 024. Safe to run again.

create index if not exists call_jobs_lookup_idx on public.call_jobs (project_id, center_code, number);
create index if not exists operator_calling_center_idx on public.operator_calling (project_id, service, center_code);

-- most positive first (Biometric Calling Status words); anything else after these
create or replace function public.ec_status_rank(s text) returns int language sql immutable as $$
  select coalesce(array_position(array['Going','Going to Different Center','No. Not available but confirmed','Doesn''t Know Where to Go',
    'Language Barrier','Denied to work','Wrong Number','Switch off','Not Connected'], s), 50) $$;

-- the best earlier result for a number at a center; ex_date / ex_op: the row itself, left out
create or replace function public.ec_number_lookup(p_project text, p_service text, p_center text, p_number text, ex_date date default null, ex_op int default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with n as (select right(regexp_replace(coalesce(p_number, ''), '\D', '', 'g'), 10) as d),
  c as (
    -- other rows of Operator Calling with the same number (their Biometric Calling Status, typed or filled by a call)
    select o.biometric_calling_status as bcs, o.ai_calling_status as aics, o.ai_calling as aic, o.recording_url as rec,
           coalesce(o.updated_at, o.created_at) as at, 'Operator Calling ' || o.exam_date || ' OP ' || o.op_no as src
      from operator_calling o, n
     where o.project_id = p_project and o.service = p_service and o.center_code = p_center and length(n.d) = 10
       and right(regexp_replace(coalesce(o.biometric_operator_number, ''), '\D', '', 'g'), 10) = n.d
       and (ex_date is null or ex_op is null or not (o.exam_date = ex_date and o.op_no = ex_op))
       and coalesce(o.biometric_calling_status, o.ai_calling_status, '') <> ''
    union all
    -- finished calls to that number (AI call, click to call)
    select case when public.ec_status_rank(j.result->>'status') < 50 then j.result->>'status' end, j.result->>'status', nullif(j.result->>'answer', ''), nullif(j.result->>'recording', ''),
           coalesce(j.completed_at, j.created_at), coalesce(j.provider_name, 'call') || ' ' || to_char(j.created_at, 'DD Mon HH24:MI')
      from call_jobs j, n
     where j.project_id = p_project and j.center_code = p_center and coalesce(j.service, p_service) = p_service and j.number = n.d
       and j.status = 'completed' and coalesce(j.result->>'status', '') <> ''
  )
  select to_jsonb(x) from (
    select bcs, aics, aic, rec, src, at from c
     order by public.ec_status_rank(coalesce(bcs, aics)), at desc nulls last limit 1) x $$;

-- for the portal: the same look-up, for a center the signed-in person may see
create or replace function public.number_lookup(p_project text, p_service text, p_center text, p_number text, ex_date date default null, ex_op int default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not ((select public.ec_role()) in ('Super Admin','Admin','Vendor Manager','Special')
          or ((select public.ec_role()) = 'Project Manager' and p_project in (select public.ec_pm_projects()))
          or ((select public.ec_role()) in ('RM','AM') and (p_project, p_service, p_center) in (select * from public.ec_my_centers()))) then
    return null;
  end if;
  return public.ec_number_lookup(p_project, p_service, p_center, p_number, ex_date, ex_op);
end $$;
revoke all on function public.number_lookup(text, text, text, text, date, int) from public, anon;
grant execute on function public.number_lookup(text, text, text, text, date, int) to authenticated;
revoke all on function public.ec_number_lookup(text, text, text, text, date, int) from public, anon, authenticated;

create or replace function public.ec_number_reset() returns trigger language plpgsql security definer set search_path = public as $$
declare b jsonb; changed boolean;
begin
  if tg_op = 'INSERT' then
    -- the portal saves with "insert, or update when it exists": only a row that is really new is looked up here (an existing one is
    -- handled by the update below, so a status someone cleared on purpose is not filled again)
    changed := coalesce(new.biometric_operator_number, '') <> ''
               and not exists (select 1 from operator_calling o where o.project_code = new.project_code and o.service = new.service
                                 and o.center_code = new.center_code and o.exam_date = new.exam_date and o.op_no = new.op_no);
  else
    changed := regexp_replace(coalesce(new.biometric_operator_number, ''), '\D', '', 'g') is distinct from regexp_replace(coalesce(old.biometric_operator_number, ''), '\D', '', 'g');
  end if;
  if not changed then return new; end if;
  b := case when coalesce(new.biometric_operator_number, '') <> ''
            then public.ec_number_lookup(new.project_id, new.service, new.center_code, new.biometric_operator_number, new.exam_date, new.op_no) end;
  if tg_op = 'INSERT' then
    -- a new row: only what was not given with it
    new.biometric_calling_status := coalesce(new.biometric_calling_status, b->>'bcs');
    new.ai_calling_status := coalesce(new.ai_calling_status, b->>'aics');
    new.ai_calling := coalesce(new.ai_calling, b->>'aic');
    new.recording_url := coalesce(new.recording_url, b->>'rec');
    return new;
  end if;
  if new.biometric_calling_status is not distinct from old.biometric_calling_status then new.biometric_calling_status := b->>'bcs'; end if;
  if new.ai_calling_status        is not distinct from old.ai_calling_status        then new.ai_calling_status := b->>'aics'; end if;
  if new.ai_calling               is not distinct from old.ai_calling               then new.ai_calling := b->>'aic'; end if;
  if new.recording_url            is not distinct from old.recording_url            then new.recording_url := b->>'rec'; end if;
  -- SeQRView values belonged to the old number: the portal looks the new one up
  if new.seqrview_status          is not distinct from old.seqrview_status          then new.seqrview_status := null; end if;
  if new.seqrview_name            is not distinct from old.seqrview_name            then new.seqrview_name := null; end if;
  if new.seqrview_onboard         is not distinct from old.seqrview_onboard         then new.seqrview_onboard := null; end if;
  if new.seqrview_onboarded_on    is not distinct from old.seqrview_onboarded_on    then new.seqrview_onboarded_on := null; end if;
  if new.onboarded                is not distinct from old.onboarded                then new.onboarded := null; end if;
  return new;
end $$;

drop trigger if exists zz_number_reset on public.operator_calling;
create trigger zz_number_reset before insert or update on public.operator_calling for each row execute function public.ec_number_reset();

-- ==================== [026] 026_seqrview_sync.sql ====================
-- 026: SeQRView results saved in the database for EVERY operator row (not only the rows someone had on screen).
-- Run once in Supabase → SQL Editor. Safe to run again.

-- PART 1 (always): when each row was last checked in SeQRView, so the seqrview-sync function knows what to check next
alter table public.operator_calling add column if not exists seqrview_checked_at timestamptz;
create index if not exists operator_calling_sq_checked_idx on public.operator_calling (seqrview_checked_at nulls first);
-- a changed operator number or SeQRView number must be checked again
create or replace function public.sq_recheck() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and (new.biometric_operator_number is distinct from old.biometric_operator_number or new.seqview_number is distinct from old.seqview_number)
    then new.seqrview_checked_at := null; end if;
  return new;
end $$;
drop trigger if exists sq_recheck on public.operator_calling;
create trigger sq_recheck before update on public.operator_calling for each row execute function public.sq_recheck();

-- PART 2 (optional, needs the pg_cron and pg_net extensions switched on in Database → Extensions):
-- runs the seqrview-sync function every 15 minutes, so the database stays up to date by itself.
-- Before running PART 2, replace YOUR-PROJECT-REF and YOUR-SYNC-TOKEN (the same text you saved as the SYNC_TOKEN secret of the function).
/*
select cron.unschedule('excellcore-seqrview-sync') where exists (select 1 from cron.job where jobname = 'excellcore-seqrview-sync');
select cron.schedule('excellcore-seqrview-sync', '0,15,30,45 * * * *', $job$
  select net.http_post(
    url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/seqrview-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-token', 'YOUR-SYNC-TOKEN'),
    body := '{}'::jsonb, timeout_milliseconds := 150000);
$job$);
*/

-- ==================== [027] 027_delete_employee.sql ====================
-- 027: Super Admin and Admin can delete a person from the PM / RM / AM DB (and Employees) in the portal.
-- One step on the server, so it never half-happens: the centers that had the person as RM / AM lose that link,
-- a login linked to the entry is unlinked, the person is taken off project PM lists, then the entry is deleted.
-- Run once in Supabase → SQL Editor. Safe to run again.
-- (The parameter emp_id is always taken as the parameter, even where a table also has a column called emp_id.)
create or replace function public.delete_employee(emp_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
#variable_conflict use_variable
declare n_rm int; n_am int; n_login int; n_pm int; who record;
begin
  if coalesce(public.app_role(), '') not in ('Super Admin', 'Admin') then raise exception 'Only Super Admin and Admin can delete people.'; end if;
  select id, name into who from employees where id::text = emp_id; if not found then raise exception 'Not found: %', emp_id; end if;
  update center_assignments set rm_id = null, extra = coalesce(extra, '{}'::jsonb) - 'rm' - 'rmN' where rm_id::text = emp_id; get diagnostics n_rm = row_count;
  update center_assignments set am_id = null, am_code = null, extra = coalesce(extra, '{}'::jsonb) - 'am' - 'amId' where am_id::text = emp_id; get diagnostics n_am = row_count;
  update profiles set employee_id = null where employee_id = emp_id; get diagnostics n_login = row_count;
  update projects set pm_ids = array_remove(pm_ids, emp_id) where emp_id = any (pm_ids); get diagnostics n_pm = row_count;
  delete from employees where id::text = emp_id;
  return jsonb_build_object('id', who.id, 'name', who.name, 'rm_centers', n_rm, 'am_centers', n_am, 'logins_unlinked', n_login, 'projects', n_pm);
end $$;
revoke execute on function public.delete_employee(text) from public, anon;
grant execute on function public.delete_employee(text) to authenticated;

-- how many centers / projects / logins use a person (shown in the portal before deleting)
create or replace function public.employee_usage(emp_id text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'rm_centers', (select count(*) from center_assignments where rm_id::text = employee_usage.emp_id),
    'am_centers', (select count(*) from center_assignments where am_id::text = employee_usage.emp_id),
    'logins', (select count(*) from profiles where employee_id = employee_usage.emp_id),
    'projects', (select count(*) from projects where employee_usage.emp_id = any (pm_ids)))
  where coalesce(public.app_role(), '') in ('Super Admin', 'Admin') $$;
revoke execute on function public.employee_usage(text) from public, anon;
grant execute on function public.employee_usage(text) to authenticated;

-- ==================== [028] 028_call_log.sql ====================
-- 028: Call log. Every call (AI and click to call) is kept with its project, service, sheet, center and call type, so it can be searched,
-- filtered and exported in the "Call log" screen, now and later.
-- Run once in Supabase → SQL Editor. Safe to run again.

-- 1. The call type (Duty confirmation, SeQRView onboarding info, Exam day ETA, Principal confirmation, ACH readiness ...)
alter table public.call_jobs add column if not exists call_type text;
-- calls placed before this had no type: named from how they were placed
update public.call_jobs set call_type = case when kind = 'click' then 'Click to call' when sheet = 'Test call' then 'Test call'
  when sheet = 'Operator Calling' then 'Duty confirmation' when sheet = 'Exam day Calling' then 'Exam day call' else coalesce(sheet, 'AI call') end
 where call_type is null;

-- 2. Fast search on the usual filters
create index if not exists call_jobs_created_idx on public.call_jobs (created_at desc);
create index if not exists call_jobs_type_idx on public.call_jobs (call_type, created_at desc);
create index if not exists call_jobs_status_idx on public.call_jobs (status, created_at desc);
create index if not exists call_jobs_number_idx on public.call_jobs (number);
create index if not exists call_jobs_by_idx on public.call_jobs (created_by_id, created_at desc);
create index if not exists call_jobs_scope_idx on public.call_jobs (project_id, service, center_code);

-- 3. Who sees which calls: Super Admin / Admin all; Project Manager the calls of their projects;
--    RM / AM the calls of their own centers (per service); everyone their own calls. (Set-based, like 023, so it stays fast.)
drop policy if exists sel_call_jobs on public.call_jobs;
create policy sel_call_jobs on public.call_jobs for select to authenticated using (
     (select public.ec_role()) in ('Super Admin', 'Admin')
  or created_by_id = (select auth.uid())
  or ((select public.ec_role()) = 'Project Manager' and project_id in (select public.ec_pm_projects()))
  or ((select public.ec_role()) in ('RM', 'AM') and (project_id, service, center_code) in (select * from public.ec_my_centers())));

-- 4. Calls are kept for tracking: the clean-up no longer deletes them. After 180 days only the bulky provider messages are
--    trimmed (what was sent / the full reply); who, when, which project / sheet / center / number, type, status and result stay.
create or replace function public.cleanup_old_data() returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb := '{}'::jsonb; n int;
begin
  delete from deleted_rows where deleted_at < now() - interval '90 days';  get diagnostics n = row_count; r := r || jsonb_build_object('recycle_bin', n);
  update call_jobs set request = null, response = null, result = case when result ? 'raw' then result - 'raw' else result end
   where created_at < now() - interval '180 days' and (request is not null or response is not null or result ? 'raw');
  get diagnostics n = row_count; r := r || jsonb_build_object('call_jobs_trimmed', n);
  delete from change_log   where at < now() - interval '365 days';         get diagnostics n = row_count; r := r || jsonb_build_object('change_log', n);
  delete from audit_log    where at < now() - interval '365 days';         get diagnostics n = row_count; r := r || jsonb_build_object('audit_log', n);
  delete from login_events where at < now() - interval '180 days';         get diagnostics n = row_count; r := r || jsonb_build_object('login_events', n);
  return r;
end $$;
revoke all on function public.cleanup_old_data() from public, anon, authenticated;

