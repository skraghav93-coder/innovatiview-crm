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
