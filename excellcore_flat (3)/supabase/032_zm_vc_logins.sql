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
