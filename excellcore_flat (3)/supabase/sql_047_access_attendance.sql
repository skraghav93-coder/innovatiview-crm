-- 047  Access & attendance (15 Dec 2026)
--  1. Password login (when Google sign-in fails): Super Admin / Admin switch it on in "Access & attendance"; each person's
--     user name is their email, the password is made by the server function "password-logins" (shown once, in the export).
--     When the switch is off, the database refuses password sessions too (not just the login page).
--  2. View access: everyone signed in with an @innovatiview.in / .com ID can see every project and every sheet.
--     Editing stays as before (role and assigned centers / projects).
--  3. Office only: non-Innovatiview logins work only from the office internet address(es) listed in settings, when switched on.
--     Checked by the database on every request (ec_role / app_role return nothing outside the office).
--  4. Activity: the app records each minute with mouse / keyboard / touch activity (one row per person, day and project,
--     with minute counters, not one row per minute). Attendance report for Super Admin / Admin.
--  5. Auto sign-out after N minutes without activity (default 10, no warning), set in the same page.
-- Needs the base scripts (profiles, ec_uid, ec_role, app_role). Safe to run more than once.
-- NOTE: a later script that re-creates a read rule of a project table must keep "or public.ec_internal()"; re-run this file after it.

-- ---------------------------------------------------------------- settings
create table if not exists public.portal_settings (
  id int primary key default 1 check (id = 1),
  password_login boolean not null default false,
  office_rule boolean not null default false,
  office_ips text[] not null default '{}',
  idle_minutes int not null default 10 check (idle_minutes between 1 and 240),
  updated_at timestamptz not null default now(), updated_by_name text
);
insert into public.portal_settings(id) values (1) on conflict do nothing;
alter table public.portal_settings enable row level security;
drop policy if exists ps_read on public.portal_settings;
create policy ps_read on public.portal_settings for select to authenticated using (true);
drop policy if exists ps_write on public.portal_settings;
create policy ps_write on public.portal_settings for update to authenticated
  using ((select role from public.profiles where id = auth.uid() and active) in ('Super Admin', 'Admin'))
  with check ((select role from public.profiles where id = auth.uid() and active) in ('Super Admin', 'Admin'));
grant select, update on public.portal_settings to authenticated;

alter table public.profiles add column if not exists pw_set_at timestamptz;   -- when a password login was made for this person

-- what the login page needs before sign-in
create or replace function public.login_options() returns json language sql stable security definer set search_path = public as $$
  select json_build_object('password_login', coalesce((select password_login from portal_settings where id = 1), false)) $$;
grant execute on function public.login_options() to anon, authenticated;

-- ---------------------------------------------------------------- who / where
create or replace function public.ec_req_ip() returns text language plpgsql stable security definer set search_path = public as $$
declare h json; begin
  begin h := current_setting('request.headers', true)::json; exception when others then return null; end;
  return nullif(trim(coalesce(h->>'cf-connecting-ip', h->>'x-real-ip', split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1))), '');
end $$;
grant execute on function public.ec_req_ip() to authenticated;


-- may this request go on? (office rule + password switch). Innovatiview IDs and Super Admin / Admin: office rule not applied.
create or replace function public.ec_gate_ok() returns boolean language plpgsql stable security definer set search_path = public as $$
declare s record; ip text; r text; pw boolean;
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role' then return true; end if;
  select * into s from portal_settings where id = 1;
  if not found then return true; end if;
  pw := coalesce(auth.jwt() -> 'amr', '[]'::jsonb) @> '[{"method":"password"}]'::jsonb;
  if pw and not s.password_login then return false; end if;   -- password login switched off
  if not s.office_rule then return true; end if;
  if lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 2)) in ('innovatiview.in', 'innovatiview.com') then return true; end if;
  select role into r from profiles where id = auth.uid();
  if r in ('Super Admin', 'Admin') then return true; end if;
  ip := public.ec_req_ip(); if ip is null then return false; end if;
  return exists (select 1 from unnest(s.office_ips) x where trim(x) <> '' and (case when position('/' in x) > 0 then ip::inet <<= trim(x)::cidr else ip::inet = trim(x)::inet end));
exception when others then return false;
end $$;
grant execute on function public.ec_gate_ok() to authenticated;

-- @innovatiview ID (the real signed-in email; special logins excluded)
create or replace function public.ec_internal() returns boolean language sql stable security definer set search_path = public as $$
  select lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 2)) in ('innovatiview.in', 'innovatiview.com')
     and coalesce((select role from profiles where id = auth.uid()), '') <> 'Special'
     and public.ec_gate_ok() $$;   -- the password switch applies here too
grant execute on function public.ec_internal() to authenticated;

-- every row rule asks the role through these two: outside the gate there is no role, so nothing can be read or changed
create or replace function public.app_role() returns text language sql stable security definer set search_path = public as $$
  select role from profiles where id = public.ec_uid() and active and public.ec_gate_ok() $$;
create or replace function public.ec_role() returns text language sql stable security definer set search_path = public as $$
  select role from profiles where id = public.ec_uid() and active and public.ec_gate_ok() $$;

-- ---------------------------------------------------------------- view access for Innovatiview IDs
-- the read rule of every project data table gets "or ec_internal()"; write rules are not touched
do $$ declare r record; n int := 0;
begin
  for r in select tablename, policyname, qual from pg_policies
           where schemaname = 'public' and cmd = 'SELECT' and qual is not null and qual not like '%ec_internal()%'
             and (tablename in ('projects', 'centers', 'center_assignments', 'operator_calling', 'mock_calling', 'tv_data_download_calling',
                                'exam_day_calling', 'calling_log', 'guard_list', 'op_list', 'harry_center', 'harry_devices', 'harry_summary',
                                'harry_settings', 'device_master_notes', 'sheet_entries', 'pe_ach')
                  or (tablename like 'pe\_%' and policyname = 'pe_read'))
  loop
    execute format('alter policy %I on public.%I using ((%s) or public.ec_internal())', r.policyname, r.tablename, r.qual);
    n := n + 1;
  end loop;
  raise notice 'view access for Innovatiview IDs added to % read rules', n;
end $$;

-- ---------------------------------------------------------------- activity and attendance
create table if not exists public.activity_daily (
  user_id uuid not null, day date not null, project_code text not null default '',
  minutes int not null default 0, first_at timestamptz not null default now(), last_at timestamptz not null default now(),
  primary key (user_id, day, project_code)
);
create table if not exists public.activity_last (user_id uuid primary key, minute timestamptz not null);
alter table public.activity_daily enable row level security;
alter table public.activity_last enable row level security;
revoke all on public.activity_daily, public.activity_last from anon, authenticated;

-- one call a minute while the person is active; several tabs count once
create or replace function public.log_activity(p_project text) returns void language plpgsql security definer set search_path = public as $$
declare m timestamptz := date_trunc('minute', now()); d date := (now() at time zone 'Asia/Kolkata')::date; done int;
begin
  if auth.uid() is null or public.app_role() is null then return; end if;
  insert into activity_last as l (user_id, minute) values (auth.uid(), m)
    on conflict (user_id) do update set minute = excluded.minute where l.minute < excluded.minute;
  get diagnostics done = row_count; if done = 0 then return; end if;   -- this minute already counted (another tab)
  insert into activity_daily as a (user_id, day, project_code, minutes, first_at, last_at) values (auth.uid(), d, coalesce(p_project, ''), 1, now(), now())
    on conflict (user_id, day, project_code) do update set minutes = a.minutes + 1, last_at = now();
end $$;
revoke all on function public.log_activity(text) from public, anon;
grant execute on function public.log_activity(text) to authenticated;

-- the report: one line per person, day and project (Super Admin / Admin)
create or replace function public.attendance_report(p_from date, p_to date)
returns table(user_id uuid, name text, email text, role text, employee_id text, day date, project_code text, minutes int, first_at timestamptz, last_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() not in ('Super Admin', 'Admin') then raise exception 'Only Super Admin / Admin can see attendance.'; end if;
  if p_to - p_from > 92 then raise exception 'Choose at most 3 months at a time.'; end if;
  return query
    select a.user_id, p.name, p.email, p.role, p.employee_id::text, a.day, a.project_code, a.minutes, a.first_at, a.last_at
      from activity_daily a left join profiles p on p.id = a.user_id
     where a.day between p_from and p_to
     order by a.day, p.name, a.project_code;
end $$;
revoke all on function public.attendance_report(date, date) from public, anon;
grant execute on function public.attendance_report(date, date) to authenticated;

-- people for the password-login list (Super Admin / Admin): profiles and People DB emails
create or replace function public.pw_people() returns table(email text, name text, role text, has_login boolean, pw_set_at timestamptz, active boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.app_role() not in ('Super Admin', 'Admin') then raise exception 'Only Super Admin / Admin.'; end if;
  return query
    with pr as (select lower(p.email) em, p.name, p.role, p.pw_set_at, p.active from profiles p where coalesce(p.email, '') <> ''),
         em as (select distinct on (lower(trim(e.email))) lower(trim(e.email)) em, e.name, coalesce(e.role::text, '') rl
                  from employees e where coalesce(trim(e.email), '') <> '' and coalesce(e.status, 'Active') <> 'Inactive')
    select coalesce(pr.em, em.em), coalesce(pr.name, em.name), coalesce(pr.role, em.rl), pr.em is not null, pr.pw_set_at, coalesce(pr.active, true)
      from pr full join em on em.em = pr.em
     order by 2;
end $$;
revoke all on function public.pw_people() from public, anon;
grant execute on function public.pw_people() to authenticated;

-- for the server function only: the auth user of an email
create or replace function public.pw_user_id(p_email text) returns uuid language sql stable security definer set search_path = public, auth as $$
  select id from auth.users where lower(email) = lower(trim(p_email)) limit 1 $$;
revoke all on function public.pw_user_id(text) from public, anon, authenticated;
grant execute on function public.pw_user_id(text) to service_role;
