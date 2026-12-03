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
