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
