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
