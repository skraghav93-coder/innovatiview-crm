-- ExcellCore database, parts 011 to 020: People linking, access rules, logins, special logins, AI calling, city head, VCs, hardening.
-- Merged from the separate numbered files (one section per old file, marked ===== [NNN] =====), in the order they must run.
-- A database that already ran these parts does not need them again; for a new database run the four sql_*.sql files in order.

-- ==================== [011] 011_link_people.sql ====================
-- ExcellCore 011: people listed as Project Manager, RM or AM get that access when they sign in.
--   * The login email is matched to employees.email (the PM / RM / AM lists uploaded in Master data).
--   * Role is set from the employee's role: Project Manager -> Project Manager, Regional Manager -> RM, Area Manager / Sr AM -> AM.
--   * Works when the person signs in after being added, and also when they are added after their first sign-in.
--   * Super Admin, Admin and Vendor Manager logins are never changed by this.
-- Safe to run more than once.
create or replace function public.role_of_employee(r text) returns text language sql immutable as $$
  select case
    when lower(coalesce(r, '')) like '%project manager%' then 'Project Manager'
    when lower(coalesce(r, '')) like '%regional manager%' or lower(trim(coalesce(r, ''))) = 'rm' then 'RM'
    when lower(coalesce(r, '')) like '%area manager%' or lower(coalesce(r, '')) like '%sr am%' or lower(trim(coalesce(r, ''))) = 'am' then 'AM'
  end $$;

create or replace function public.link_profiles(only_email text default null) returns void language sql security definer set search_path = public as $$
  update profiles pr set role = x.r, employee_id = x.id
  from (select distinct on (lower(e.email)) lower(e.email) as em, e.id::text as id, public.role_of_employee(e.role) as r
        from employees e
        where e.email is not null and trim(e.email) <> '' and coalesce(e.status, 'Active') = 'Active' and public.role_of_employee(e.role) is not null
        order by lower(e.email), case public.role_of_employee(e.role) when 'Project Manager' then 1 when 'RM' then 2 else 3 end, e.id::text) x
  where lower(pr.email) = x.em and pr.role in ('AM', 'RM', 'Project Manager')
    and (only_email is null or lower(pr.email) = lower(only_email))
    and (pr.role is distinct from x.r or pr.employee_id is distinct from x.id) $$;

create or replace function public.link_on_profile() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.link_profiles(new.email); return null; end $$;
drop trigger if exists link_on_profile on profiles;
create trigger link_on_profile after insert on profiles for each row execute function public.link_on_profile();

create or replace function public.link_on_employee() returns trigger language plpgsql security definer set search_path = public as $$
begin if new.email is not null then perform public.link_profiles(new.email); end if; return null; end $$;
drop trigger if exists link_on_employee on employees;
create trigger link_on_employee after insert or update of email, role, status on employees for each row execute function public.link_on_employee();

select public.link_profiles();   -- people who have already signed in

-- ==================== [012] 012_inactive_people.sql ====================
-- ExcellCore 012: project statuses Postponed and Cancelled, and inactive people.
--   * An employee marked Inactive is removed from every Active and Upcoming project: as Project Manager (project details)
--     and as RM / AM (center assignments). Completed, Cancelled and Postponed projects keep them exactly as they were.
--   * It is enforced in the database, so it also holds for uploads, stale screens and direct edits:
--     an inactive person cannot be saved into an Active / Upcoming project, or assigned to one of its centers.
--   * A project that moves back to Active / Upcoming is cleaned the same way.
-- Run after 010. Safe to run more than once.

-- 1. two more project statuses
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.projects'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%Upcoming%' loop
    execute format('alter table projects drop constraint %I', c);
  end loop;
  alter table projects add constraint projects_status_check check (status in ('Upcoming','Active','Completed','Postponed','Cancelled'));
end $$;

-- 2. projects: never keep an inactive person in an Active / Upcoming project (named to run before the other project triggers)
create or replace function public.projects_00_no_inactive() returns trigger language plpgsql security definer set search_path = public as $$
declare bad text[];
begin
  if new.status in ('Active', 'Upcoming') then
    select coalesce(array_agg(id::text), '{}') into bad from employees where status = 'Inactive';
    if cardinality(bad) > 0 then
      new.pm_ids := array(select x from unnest(new.pm_ids) x where x <> all (bad));
      new.details := jsonb_set(jsonb_set(coalesce(new.details, '{}'::jsonb), '{pm}',
          coalesce((select jsonb_agg(v) from jsonb_array_elements(case when jsonb_typeof(new.details->'pm') = 'array' then new.details->'pm' else '[]'::jsonb end) v where (v #>> '{}') <> all (bad)), '[]'::jsonb)),
        '{pmBy}',
          coalesce((select jsonb_object_agg(e.key, coalesce((select jsonb_agg(v) from jsonb_array_elements(case when jsonb_typeof(e.value) = 'array' then e.value else '[]'::jsonb end) v where (v #>> '{}') <> all (bad)), '[]'::jsonb))
                    from jsonb_each(case when jsonb_typeof(new.details->'pmBy') = 'object' then new.details->'pmBy' else '{}'::jsonb end) e), '{}'::jsonb));
    end if;
  end if;
  return new;
end $$;
drop trigger if exists projects_00_no_inactive on projects;
create trigger projects_00_no_inactive before insert or update on projects for each row execute function public.projects_00_no_inactive();

-- 3. center assignments: no inactive RM / AM on an Active / Upcoming project
create or replace function public.assignments_no_inactive() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from projects p where p.code = new.project_code and p.status in ('Active', 'Upcoming')) then
    if new.rm_id is not null and exists (select 1 from employees e where e.id::text = new.rm_id::text and e.status = 'Inactive') then new.rm_id := null; end if;
    if new.am_id is not null and exists (select 1 from employees e where e.id::text = new.am_id::text and e.status = 'Inactive') then new.am_id := null; end if;
  end if;
  return new;
end $$;
drop trigger if exists assignments_no_inactive on center_assignments;
create trigger assignments_no_inactive before insert or update on center_assignments for each row execute function public.assignments_no_inactive();

-- 4. the moment someone is marked Inactive, clean their live projects and centers (the two triggers above do the removal)
create or replace function public.retire_employee() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'Inactive' and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    update projects p set details = p.details
      where p.status in ('Active', 'Upcoming') and (new.id::text = any (p.pm_ids) or p.details::text like '%"' || new.id::text || '"%');
    update center_assignments a set rm_id = a.rm_id, am_id = a.am_id
      where (a.rm_id::text = new.id::text or a.am_id::text = new.id::text) and exists (select 1 from projects p where p.code = a.project_code and p.status in ('Active', 'Upcoming'));
  end if;
  return null;
end $$;
drop trigger if exists retire_employee on employees;
create trigger retire_employee after insert or update of status on employees for each row execute function public.retire_employee();

-- 5. clean what is already there today
update projects set details = details where status in ('Active', 'Upcoming');
update center_assignments a set rm_id = a.rm_id, am_id = a.am_id where exists (select 1 from projects p where p.code = a.project_code and p.status in ('Active', 'Upcoming'));

notify pgrst, 'reload schema';

-- ==================== [013] 013_access_rules.sql ====================
-- ExcellCore 013: who may sign in, and who may change CSUP.
--   * Sign-in: an @innovatiview.in / @innovatiview.com email, OR an email that is in the people list (employees.email, Active).
--     The role comes from the people list (Project Manager / Regional Manager / Area Manager, see 011) or is set by a Super Admin.
--   * CSUP Name / Number: only Super Admin and Admin can change it. For anyone else the saved value stays.
-- Safe to run more than once.
create or replace function public.only_innovatiview() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if lower(split_part(new.email, '@', 2)) in ('innovatiview.in', 'innovatiview.com') then return new; end if;
  if exists (select 1 from employees e where lower(trim(e.email)) = lower(trim(new.email)) and coalesce(e.status, 'Active') <> 'Inactive') then return new; end if;
  raise exception 'This email is not allowed. Use an Innovatiview account or ask an Admin to add your email to the people list.';
end $$;
drop trigger if exists only_innovatiview on auth.users;
create trigger only_innovatiview before insert on auth.users for each row execute function public.only_innovatiview();

alter table center_assignments add column if not exists csup text;
create or replace function public.csup_admin_only() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(app_role(), '') in ('Super Admin', 'Admin') then return new; end if;   -- admins, and the database owner running a script
  if tg_op = 'INSERT' then new.csup := null; elsif new.csup is distinct from old.csup then new.csup := old.csup; end if;
  return new;
end $$;
drop trigger if exists csup_admin_only on center_assignments;
create trigger csup_admin_only before insert or update on center_assignments for each row execute function public.csup_admin_only();

-- ==================== [014] 014_login_and_unique.sql ====================
-- ExcellCore 014: external logins need a live assignment, and an email / mobile number belongs to one person only.
--   * login_allowed(): people who sign in with a non-Innovatiview address (the people-list whitelist) may log in only while they are
--     assigned to at least one Active or Upcoming project (as Project Manager) or center (as RM / AM). Innovatiview addresses,
--     Super Admin, Admin and Vendor Manager are always allowed. The app calls this right after sign-in.
--   * employees: one email and one mobile number per person, across all roles (PM, RM, AM, Sr AM).
-- If the unique rule cannot be applied because duplicates already exist, this file stops and tells you where; fix them and run it again.
-- Safe to run more than once.
create or replace function public.login_allowed() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when lower(split_part(coalesce(p.email, ''), '@', 2)) in ('innovatiview.in', 'innovatiview.com') then true
      when p.role in ('Super Admin', 'Admin', 'Vendor Manager') then true
      else public.my_employee_id() is not null and (
        exists (select 1 from projects j where j.status in ('Active', 'Upcoming') and public.my_employee_id() = any (j.pm_ids))
        or exists (select 1 from center_assignments a join projects j on j.code = a.project_code
                   where j.status in ('Active', 'Upcoming') and public.my_employee_id() in (a.rm_id::text, a.am_id::text)))
    end
    from profiles p where p.id = auth.uid() and p.active), false) $$;

do $$ declare d int; begin
  select count(*) into d from (select lower(trim(email)) from employees where email is not null and trim(email) <> '' group by 1 having count(*) > 1) x;
  if d > 0 then raise exception '% email address(es) are used by more than one employee. See them with: select lower(trim(email)) as email, string_agg(id || '' '' || name || '' ('' || role || '')'', '' | '') from employees where coalesce(trim(email), '''') <> '''' group by 1 having count(*) > 1;  Fix them, then run this file again.', d; end if;
  select count(*) into d from (select right(regexp_replace(contact, '\D', '', 'g'), 10) from employees where length(regexp_replace(coalesce(contact, ''), '\D', '', 'g')) >= 10 group by 1 having count(*) > 1) x;
  if d > 0 then raise exception '% mobile number(s) are used by more than one employee. See them with: select right(regexp_replace(contact, ''\D'', '''', ''g''), 10) as mobile, string_agg(id || '' '' || name || '' ('' || role || '')'', '' | '') from employees where length(regexp_replace(coalesce(contact, ''''), ''\D'', '''', ''g'')) >= 10 group by 1 having count(*) > 1;  Fix them, then run this file again.', d; end if;
end $$;
create unique index if not exists employees_email_uq on employees (lower(trim(email))) where email is not null and trim(email) <> '';
create unique index if not exists employees_mobile_uq on employees ((right(regexp_replace(contact, '\D', '', 'g'), 10))) where length(regexp_replace(coalesce(contact, ''), '\D', '', 'g')) >= 10;

-- ==================== [015] 015_special_logins_recycle_bin.sql ====================
-- ExcellCore 015: special logins, column rights on the Guard List / OP List, Vendor DB email, and the Recycle bin.
-- Run after 001-014 in Supabase > SQL Editor. Safe to run more than once.
--
--   1. Vendor DB (vc_master): an email column. The Guard List / OP List show it as Vendor Email (looked up by VC Code).
--   2. Guard List / OP List: new columns (Candidate Login, Staff Login, the chosen PM, ratings ...), and Vendor Email as a looked-up column.
--   3. Special logins (Sr Project Manager, Vendor Team Head, Operation Manager, Process Excellence, SCM Team ...):
--      role 'Special', every project, and only the sheets / columns given in special_logins.perms (view or edit).
--   4. Who may change which column, enforced here as well as on screen (col_guard):
--        Guard List / OP List  PM and RM: status, logins, remarks, experience, group, mock, device distribution, training, CSR / dispatch columns
--                              RM only: the five vendor ratings;  PM only: Over all Rating and the PM of the row (an allotted PM of the service)
--                              SCM Team (a special login): Device Damages / Losses / delays;  Vendor Manager: everything else, as before
--        Special logins        only the columns given as Edit; anything else they send is ignored
--   5. Recycle bin: every deleted row (projects, centers, people, vendors, master data, calling sheets, special logins) is kept whole
--      in deleted_rows; restore_deleted() puts rows back (Super Admin). Older deletions are copied in from audit_log where it kept them.
--
-- Mobile numbers (10 digits, starting 6-9) and the CRM Project ID (Service Project Code up to the DDMMYY date) are checked by the app.

-- ---------------------------------------------------------------------------------------------
-- 1. Vendor DB email
-- ---------------------------------------------------------------------------------------------
alter table vc_master add column if not exists email text;

-- ---------------------------------------------------------------------------------------------
-- 2. Guard List / OP List: new columns (dropdowns, dates, ratings, the chosen PM) and the Vendor Email looked up from the Vendor DB
-- ---------------------------------------------------------------------------------------------
alter table public.op_list add column if not exists "candidate_login" text, add column if not exists "staff_login" text, add column if not exists "pm_selected" text, add column if not exists "vendor_email_lookup" text;
alter table public.guard_list add column if not exists "candidate_login" text, add column if not exists "staff_login" text, add column if not exists "pm_selected" text, add column if not exists "vendor_email_lookup" text, add column if not exists "mock_time_remarks" text, add column if not exists "training_date" text, add column if not exists "training_time_remarks" text, add column if not exists "manpower_details_received_on_time" text, add column if not exists "replacement_provided" text, add column if not exists "mock_rating" text, add column if not exists "manpower_training_done" text, add column if not exists "unique_op_profiles_center" text, add column if not exists "device_damages_losses_delays" text, add column if not exists "over_all_rating" text;
insert into field_labels(scope, key, label) values
  ('op_list', 'candidate_login', 'Candidate Login'),
  ('op_list', 'staff_login', 'Staff Login'),
  ('op_list', 'pm_selected', 'PM Name (selected PM)'),
  ('op_list', 'vendor_email_lookup', 'Vendor Email'),
  ('guard_list', 'candidate_login', 'Candidate Login'),
  ('guard_list', 'staff_login', 'Staff Login'),
  ('guard_list', 'pm_selected', 'PM Name (selected PM)'),
  ('guard_list', 'vendor_email_lookup', 'Vendor Email'),
  ('guard_list', 'mock_time_remarks', 'Mock Time / Remarks'),
  ('guard_list', 'training_date', 'Training date'),
  ('guard_list', 'training_time_remarks', 'Training Time / Remarks'),
  ('guard_list', 'manpower_details_received_on_time', 'Manpower details received on time'),
  ('guard_list', 'replacement_provided', 'Replacement provided'),
  ('guard_list', 'mock_rating', 'Mock Rating'),
  ('guard_list', 'manpower_training_done', 'Manpower training done'),
  ('guard_list', 'unique_op_profiles_center', 'Unique OP profiles / Center'),
  ('guard_list', 'device_damages_losses_delays', 'Device Damages / Losses / delays'),
  ('guard_list', 'over_all_rating', 'Over all Rating'),
  ('vc_master', 'email', 'Email ID'),
  ('projects', 'dayWise', 'Different shift timings on different days'), ('projects', 'durD', 'Exam Duration (day wise)'),
  ('projects', 'bwinD', 'Biometric Window (day wise)'), ('projects', 'fwinD', 'Frisking Window (day wise)')
on conflict (scope, key) do update set label = excluded.label;
comment on column public.op_list."candidate_login" is 'Candidate Login';
comment on column public.op_list."staff_login" is 'Staff Login';
comment on column public.op_list."pm_selected" is 'PM Name (selected PM)';
comment on column public.op_list."vendor_email_lookup" is 'Vendor Email';
comment on column public.guard_list."candidate_login" is 'Candidate Login';
comment on column public.guard_list."staff_login" is 'Staff Login';
comment on column public.guard_list."pm_selected" is 'PM Name (selected PM)';
comment on column public.guard_list."vendor_email_lookup" is 'Vendor Email';
comment on column public.guard_list."mock_time_remarks" is 'Mock Time / Remarks';
comment on column public.guard_list."training_date" is 'Training date';
comment on column public.guard_list."training_time_remarks" is 'Training Time / Remarks';
comment on column public.guard_list."manpower_details_received_on_time" is 'Manpower details received on time';
comment on column public.guard_list."replacement_provided" is 'Replacement provided';
comment on column public.guard_list."mock_rating" is 'Mock Rating';
comment on column public.guard_list."manpower_training_done" is 'Manpower training done';
comment on column public.guard_list."unique_op_profiles_center" is 'Unique OP profiles / Center';
comment on column public.guard_list."device_damages_losses_delays" is 'Device Damages / Losses / delays';
comment on column public.guard_list."over_all_rating" is 'Over all Rating';

-- the change log skips calculated columns (Vendor Email is now looked up, so it is one of them)
create or replace function public.flat_row(t text, j jsonb) returns jsonb language plpgsql immutable as $$
declare
  calc jsonb := '{"operator_calling": ["project_code_calc", "op", "client_code", "center_code_calc", "center_name", "city_calc", "state_calc", "rm_name", "am_id", "am_name", "vendor_name", "zm_name", "ach_name_no", "total_shift", "exam_date_calc", "key"], "mock_calling": ["project_code_calc", "client_code", "center_code_calc", "center_name", "city_calc", "state_calc", "rm_name", "am_id", "am_name", "vendor_name", "vm_name", "ach_name_no", "csup_name_number", "dr_name_no", "total_opr", "vc_name", "supervisor_name_no", "exam_date_calc", "exam_dates"], "tv_data_download_calling": ["project_code_calc", "client_code", "center_code_calc", "center_name", "city_calc", "state_calc", "rm_name", "am_id", "am_name", "vendor_name", "vm_name", "ach_name_no", "csup_name_number", "total_operator", "supervisor_name_no", "exam_date_calc", "exam_dates", "pending_data_download_devices", "dd_less_than_op", "devices_transaction_pending", "pending_transation_less_then_op", "uniless_than_op_unique_device"], "exam_day_calling": ["project_code_calc", "client_code", "center_code_calc", "center_name", "city_calc", "state_calc", "rm_name", "am_id", "am_name", "vendor_name", "vm_name", "ach_name_no", "csup_name_number", "dr_name_no", "jco_rm", "jco_name_no", "vc_name", "fri_rm", "fri_name_no", "fri_vendor", "bio_rm", "bio_name_no", "supervisor_name_number", "opr_name_no_1", "exam_date_calc", "shift", "total_shift", "total_operator", "bio_op_difference_pending_partial_completed", "tab", "fps", "iris", "otg", "hologram", "id_card", "supervisor_no"], "guard_list": ["project_code_calc", "state_calc", "city_calc", "vendor_name", "vendor_number", "vm_name", "city_head_name", "city_head_number", "total_center", "total_manpower", "h_g_pending", "all_g_pending", "total_head_guards_recieved", "total_guards_recieved", "pending_head_guards", "pending_guards", "pending_guards_calc", "h_guard_confirmed", "going", "reject", "not_connect", "calling_pending", "seqrview_onboard", "pm_name", "rm_name", "am_id", "am_name", "am_number", "am_email", "mock_done", "pending_mock", "pending_mock_calc", "seqrview_onboard_calc", "seqrview_onboard_day1", "seqrview_onboard_day2", "vendor_email_lookup"], "op_list": ["project_code_calc", "state_calc", "city_calc", "vendor_name", "vendor_number", "vc_name", "vm_name", "city_head_name", "city_head_number", "days_total_center", "max_all_days", "sup_pending_as_per_vm", "op_pending_as_per_vm", "seqrview_onboard", "total_supervisor_received", "total_op_received", "pending_supervisor", "pending_op", "supervisor_confirmed", "going", "reject", "not_connect", "calling_mnp_pending", "pending", "device", "devices_data_download", "pending_download", "devices_transaction_done", "pending_transaction", "less_than_op", "total_calling_done", "total_calling_pending", "pm_name", "rm_name", "am_id", "am_name", "am_number", "am_email", "mock_done", "pending_mock", "pending_mock_calc", "seqrview_onboard_calc", "seqrview_onboard_day1", "seqrview_onboard_day2", "vendor_email_lookup"]}'::jsonb;
   r jsonb := '{}'; k text; v jsonb;
  skip text[] := array['created_at','created_by_id','created_by_email','created_by_name','updated_at','updated_by_id','updated_by_email','updated_by_name','updated_by','id','extra','details','data'];
  dup  text[] := array['code','client','state','city','name','addr','vc','zm','ch','cd','cand'];
begin
  if j is null then return r; end if;
  if t = 'projects' then
    for k, v in select key, value from jsonb_each(coalesce(j->'details','{}'::jsonb)) loop
      if k not in ('code','created','pm','bioDev','date') then r := r || jsonb_build_object(k, v); end if;
    end loop;
    return r;
  end if;
  if t = any(array['operator_calling', 'mock_calling', 'tv_data_download_calling', 'exam_day_calling', 'guard_list', 'op_list']) then      -- one column per cell; the keys are not cells
    for k, v in select key, value from jsonb_each(j) loop
      if k = any(skip) or k = 'extra_calc' or k = any(array['project_code','project_id','service','center_code','exam_date','op_no','group_key','state','city','vendor_code']) or (calc -> t) ? k then continue; end if;
      r := r || jsonb_build_object(k, v);
    end loop;
    for k, v in select key, value from jsonb_each(coalesce(j->'extra','{}'::jsonb)) loop r := r || jsonb_build_object(k, v); end loop;
    return r;
  end if;
  if t = 'sheet_entries' then
    for k, v in select key, value from jsonb_each(coalesce(j->'data','{}'::jsonb)) loop r := r || jsonb_build_object(k, v); end loop;
    return r;
  end if;
  for k, v in select key, value from jsonb_each(j) loop
    if t = 'projects' or k = any(skip) then continue; end if;
    r := r || jsonb_build_object(k, v);
  end loop;
  if t = 'centers' then
    for k, v in select key, value from jsonb_each(coalesce(j->'extra','{}'::jsonb)) loop
      if not (k = any(dup)) then r := r || jsonb_build_object(k, v); end if;
    end loop;
  end if;
  return r;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 3. Special logins
-- ---------------------------------------------------------------------------------------------
create table if not exists special_logins(
  email text primary key check (email = lower(trim(email))),
  name text not null,
  title text not null,                            -- Sr Project Manager, Vendor Team Head, Operation Manager, Process Excellence Manager / Member, SCM Team ...
  active boolean not null default true,
  perms jsonb not null default '[]',              -- [{"sheets": ["*"] | [sheet names], "cols": ["*"] | [column labels], "mode": "view" | "edit"}]
  created_at timestamptz default now(), created_by_id uuid, created_by_email text, created_by_name text,
  updated_at timestamptz, updated_by_id uuid, updated_by_email text, updated_by_name text);
alter table special_logins enable row level security;
grant select, insert, update, delete on special_logins to authenticated;
drop policy if exists sel_special_logins on special_logins; drop policy if exists ins_special_logins on special_logins;
drop policy if exists upd_special_logins on special_logins; drop policy if exists del_special_logins on special_logins;
create policy sel_special_logins on special_logins for select to authenticated using (email = lower(auth.jwt()->>'email') or app_role() in ('Super Admin','Admin'));
create policy ins_special_logins on special_logins for insert to authenticated with check (app_role() in ('Super Admin','Admin'));
create policy upd_special_logins on special_logins for update to authenticated using (app_role() in ('Super Admin','Admin')) with check (app_role() in ('Super Admin','Admin'));
create policy del_special_logins on special_logins for delete to authenticated using (app_role() in ('Super Admin','Admin'));
drop trigger if exists stamp_who on special_logins;
create trigger stamp_who before insert or update on special_logins for each row execute function public.stamp_who();
drop trigger if exists log_changes on special_logins;
create trigger log_changes after insert or update or delete on special_logins for each row execute function public.log_changes();
insert into field_labels(scope, key, label) values ('special_logins','name','Name'),('special_logins','title','Title'),('special_logins','active','Active'),('special_logins','perms','Access'),('special_logins','email','Email')
on conflict (scope, key) do nothing;

-- the new role
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.profiles'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%Vendor Manager%' loop
    execute format('alter table profiles drop constraint %I', c);
  end loop;
  alter table profiles add constraint profiles_role_check check (role in ('Super Admin','Admin','Project Manager','RM','AM','Vendor Manager','Special'));
end $$;

create or replace function public.my_special_perms() returns jsonb language sql stable security definer set search_path = public as $$
  select perms from special_logins where email = lower(auth.jwt()->>'email') and active $$;

-- Sign-in: an email in special_logins (Active) may sign in, whatever its domain
create or replace function public.only_innovatiview() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if lower(split_part(new.email, '@', 2)) in ('innovatiview.in', 'innovatiview.com') then return new; end if;
  if exists (select 1 from employees e where lower(trim(e.email)) = lower(trim(new.email)) and coalesce(e.status, 'Active') <> 'Inactive') then return new; end if;
  if exists (select 1 from special_logins s where s.email = lower(trim(new.email)) and s.active) then return new; end if;
  raise exception 'This email is not allowed. Use an Innovatiview account or ask an Admin to add your email to the people list.';
end $$;

create or replace function public.login_allowed() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.role = 'Special' then exists (select 1 from special_logins s where s.email = lower(p.email) and s.active)
      when lower(split_part(coalesce(p.email, ''), '@', 2)) in ('innovatiview.in', 'innovatiview.com') then true
      when p.role in ('Super Admin', 'Admin', 'Vendor Manager') then true
      else public.my_employee_id() is not null and (
        exists (select 1 from projects j where j.status in ('Active', 'Upcoming') and public.my_employee_id() = any (j.pm_ids))
        or exists (select 1 from center_assignments a join projects j on j.code = a.project_code
                   where j.status in ('Active', 'Upcoming') and public.my_employee_id() in (a.rm_id::text, a.am_id::text)))
    end
    from profiles p where p.id = auth.uid() and p.active), false) $$;

-- A login whose email has an active special login gets the Special role (Super Admin / Admin logins are never changed);
-- when the special login is removed or made inactive, the login goes back to the people list role (011) or AM.
create or replace function public.link_special(only_email text) returns void language plpgsql security definer set search_path = public as $$
begin
  update profiles pr set role = 'Special'
   where lower(pr.email) = lower(only_email) and pr.role not in ('Super Admin', 'Admin', 'Special')
     and exists (select 1 from special_logins s where s.email = lower(only_email) and s.active);
  update profiles pr set role = 'AM'
   where lower(pr.email) = lower(only_email) and pr.role = 'Special'
     and not exists (select 1 from special_logins s where s.email = lower(only_email) and s.active);
  perform public.link_profiles(only_email);
end $$;
create or replace function public.special_on_change() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then perform public.link_special(old.email); end if;
  if tg_op in ('INSERT', 'UPDATE') then perform public.link_special(new.email); end if;
  return null;
end $$;
drop trigger if exists special_on_change on special_logins;
create trigger special_on_change after insert or update or delete on special_logins for each row execute function public.special_on_change();
create or replace function public.special_on_profile() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.link_special(new.email); return null; end $$;
drop trigger if exists special_on_profile on profiles;   -- runs after link_on_profile (011), so a special login wins over the people list
create trigger special_on_profile after insert on profiles for each row execute function public.special_on_profile();

-- Special logins see every project (the sheets and columns they see are decided by perms)
create or replace function public.can_scope_project(pc text) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Vendor Manager','Special') then true
    when app_role() = 'Project Manager' then exists (select 1 from projects p where p.code = pc and my_employee_id() = any (p.pm_ids::text[]))
    when app_role() in ('RM','AM') then exists (select 1 from center_assignments a where a.project_code = pc and my_employee_id() in (a.rm_id::text, a.am_id::text))
    else false end $$;
create or replace function public.can_scope_center(pc text, cc text) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Vendor Manager','Special') then true
    when app_role() = 'Project Manager' then can_scope_project(pc)
    when app_role() in ('RM','AM') then exists (select 1 from center_assignments a where a.project_code = pc and a.center_code = cc and my_employee_id() in (a.rm_id::text, a.am_id::text))
    else false end $$;
create or replace function public.can_scope_sheet(pc text, rk text) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Vendor Manager','Special') then true
    when app_role() = 'Project Manager' then can_scope_project(pc)
    when app_role() in ('RM','AM') then can_scope_project(pc) and (
         not exists (select 1 from centers c where c.project_code = pc and c.center_code = split_part(rk, '|', 1))
         or can_scope_center(pc, split_part(rk, '|', 1)))
    else false end $$;

-- ---------------------------------------------------------------------------------------------
-- 4. Who may change which column of a sheet (col_guard). Changes to other columns are ignored (the old value stays).
-- ---------------------------------------------------------------------------------------------

-- typed-in columns of each sheet table (the calculated ones are written by the app's compile step and are never blocked)
create or replace function public.sheet_typed_cols(t text) returns text[] language sql immutable as $$
  select case t
    when 'operator_calling' then array['aadhar_card_no', 'aadhar_card_no_valid_not_valid', 'aadhar_photo', 'address', 'age', 'ai_calling', 'ai_calling_status', 'biometric_calling_status', 'biometric_designation', 'biometric_has_smartphone_app', 'biometric_operator_name', 'biometric_operator_number', 'date_of_birth', 'distance', 'experience', 'father_name', 'final_status', 'gender', 'manpower_rate', 'mode_of_transport', 'new_on_boarded', 'new_onboard', 'onboarded', 'reaching_time_on_exam', 'recording_url', 'remarks', 'selfie_received', 'seqrview_address', 'seqrview_dob', 'seqrview_name', 'seqrview_onboard', 'seqrview_onboarded_on', 'seqrview_status', 'seqview_number', 'training_video_watched', 'video_watched_count', 'video_watched_status']::text[]
    when 'mock_calling' then array['biometric_counter_location_identify', 'center_issues', 'cso_rm', 'cso_vendor', 'distance', 'faq_count', 'final_mock', 'fri_material_status', 'fri_rm', 'fri_vendor', 'location_photo_received', 'material_status', 'mock_attendance', 'mock_calling_confirmation', 'mock_confirmation_remarks', 'mock_confirmed_from_csup_observer', 'mock_date_by_client', 'mock_person_name', 'mock_person_number', 'mock_report', 'mock_time_by_client', 'ops_view_mock_report', 'ops_view_selfie_upload', 're_mock_status', 'reaching_time_on_mock', 'received_mr1', 'received_mr10', 'received_mr11', 'received_mr12', 'received_mr2', 'received_mr3', 'received_mr4', 'received_mr5', 'received_mr6', 'received_mr7', 'received_mr8', 'received_mr9', 'remarks', 'remarks_for_center_issues', 'remarks_if_any', 'remock_status', 'sent_ms1', 'sent_ms10', 'sent_ms11', 'sent_ms12', 'sent_ms2', 'sent_ms3', 'sent_ms4', 'sent_ms5', 'sent_ms6', 'sent_ms7', 'sent_ms8', 'sent_ms9', 'wifi_availability_status']::text[]
    when 'tv_data_download_calling' then array['authority_letter_received', 'bio_operator_count', 'ddd_remarks_time_shared_by_op', 'device', 'device_distribution_status_validation_by_sup', 'device_person_name_no', 'devices_data_download', 'devices_transaction_done', 'hollogram_received', 'id_received', 'jacket_received', 'startek_device', 'training_photos_received', 'training_video_received', 'unique_aadhar_transaction', 'unique_bio_device']::text[]
    when 'exam_day_calling' then array['actual_time_manual_time_1st', 'actual_time_manual_time_last', 'ai_eta_ae1', 'ai_eta_ae2', 'ai_eta_status', 'ai_eta_url', 'ai_principal_confirmation', 'bio_op_reached_by_cso', 'cctv_cam_count', 'center_issues_highlighted_during_exam', 'crowd_baggage', 'cso_reached', 'csr_remarks', 'csr_remarks_s1', 'csr_remarks_s2', 'csr_remarks_s3', 'csr_remarks_s4', 'csr_remarks_s5', 'csr_remarks_s6', 'csr_remarks_s7', 'csr_remarks_s8', 'csr_s1', 'csr_s2', 'csr_s3', 'csr_s4', 'csr_s5', 'csr_s6', 'csr_s7', 'csr_s8', 'eta', 'exam_code', 'exit_selfie', 'f_reached_fri', 'lan_connector', 'm_reached_fri', 'manpower_reached', 'op_profile', 'opsview_status_task_done', 'opsview_status_total_task', 'password', 'startek', 'time_stamp_1', 'time_stamp_2', 'username']::text[]
    when 'guard_list' then array['ach_email', 'address_with_pin_code', 'age_less_than_18', 'am_mapping', 'candidate_login', 'city_head_no_saved', 'csr_consignee_contact_no', 'csr_consignee_name', 'csr_status', 'deduction_remarks_others', 'deduction_shared', 'device_damages_losses_delays', 'distribution_status', 'docate_number', 'experience_fresher', 'final_deduction_remarks', 'final_deduction_remarks_others', 'frisking_done_sticker_delivery', 'frisking_done_sticker_delivery_status_rm', 'gp_remarks', 'group_created', 'guards_google_sheet', 'guards_pending_as_per_google_sheet', 'h_guards_google_sheet', 'h_guards_pending_as_per_google_sheet', 'handover_audit_date', 'head_guard_count', 'intraactive_video', 'list_status', 'mail_status', 'manpower_details_received_on_time', 'manpower_training_done', 'max_guard_list', 'mock_date', 'mock_issues_with_vendor', 'mock_rating', 'mock_time_remarks', 'other_remarks_distribution', 'over_all_rating', 'pin_code', 'pm_remarks', 'pm_selected', 'ready_for_dispatch', 'remarks', 'replacement_provided', 'staff_login', 'super_viser_no_saved', 'total_guard_as_per_vm', 'total_h_guard_as_per_vm', 'training_date', 'training_time_remarks', 'training_video_date', 'training_video_recieved', 'uniform_remarks', 'uniform_status', 'unique_op_profiles_center', 'vendor_email', 'vendor_rating']::text[]
    when 'op_list' then array['ach_email', 'address_with_pin_code', 'age_18', 'am_mapping', 'candidate_login', 'center_with_0_login', 'csr_consignee_contact_no', 'csr_consignee_name', 'csr_status', 'device_damages_losses_delays', 'device_distribution', 'device_distribution_remarks', 'docket_number', 'experience_fresher', 'group_created', 'handover_audit_date', 'manpower_details_received_on_time', 'manpower_training_done', 'max_op_list_received', 'mock_date', 'mock_rating', 'mock_time_remarks', 'op_google_sheet', 'op_pending_as_per_google_sheet', 'operator_list_status', 'over_all_rating', 'pin_code', 'pm_selected', 'ready_for_dispatch', 'remarks', 'replacement_provided', 'rm_mapping', 'staff_login', 'supervisor_google_sheet', 'supervisor_pending_as_per_google_sheet', 'total_op_as_per_vm', 'total_supervisor_as_per_vm', 'training_date', 'training_time_remarks', 'unique_op_profiles_center', 'vendor_email']::text[]
    else '{}'::text[] end $$;
create or replace function public.sheet_name_of(t text) returns text language sql immutable as $$
  select case t when 'operator_calling' then 'Operator Calling' when 'mock_calling' then 'Mock Calling' when 'tv_data_download_calling' then 'TV Data Download Calling' when 'exam_day_calling' then 'Exam day Calling' when 'guard_list' then 'Guard List' when 'op_list' then 'OP List' end $$;
-- Guard List / OP List: the columns PM and RM fill, the RM ratings, and the columns a Vendor Manager no longer changes
create or replace function public.vendor_pmrm_cols(t text) returns text[] language sql immutable as $$
  select case t when 'op_list' then array['operator_list_status', 'candidate_login', 'staff_login', 'remarks', 'experience_fresher', 'group_created', 'mock_date', 'mock_time_remarks', 'device_distribution', 'device_distribution_remarks', 'training_date', 'training_time_remarks', 'csr_consignee_name', 'csr_consignee_contact_no', 'address_with_pin_code', 'pin_code', 'ready_for_dispatch', 'docket_number']::text[] when 'guard_list' then array['list_status', 'candidate_login', 'staff_login', 'experience_fresher', 'mock_date', 'mock_time_remarks', 'remarks', 'csr_consignee_name', 'csr_consignee_contact_no', 'address_with_pin_code', 'pin_code', 'ready_for_dispatch', 'docate_number', 'training_date', 'training_time_remarks', 'distribution_status', 'other_remarks_distribution', 'group_created']::text[] else '{}'::text[] end $$;
create or replace function public.vendor_rm_cols() returns text[] language sql immutable as $$ select array['manpower_details_received_on_time', 'replacement_provided', 'mock_rating', 'manpower_training_done', 'unique_op_profiles_center']::text[] $$;
create or replace function public.vendor_restricted_cols() returns text[] language sql immutable as $$ select array['manpower_details_received_on_time', 'replacement_provided', 'mock_rating', 'manpower_training_done', 'unique_op_profiles_center', 'over_all_rating', 'device_damages_losses_delays', 'pm_selected']::text[] $$;

-- The typed-in columns a special login may change on a table: null = all of them, '{}' = none. Column labels are matched through field_labels.
create or replace function public.special_edit_cols(t text) returns text[] language plpgsql stable security definer set search_path = public as $$
declare p jsonb := public.my_special_perms(); r jsonb; sh text := public.sheet_name_of(t); labels text[] := '{}';
begin
  if p is null or jsonb_typeof(p) <> 'array' then return '{}'; end if;
  for r in select value from jsonb_array_elements(p) loop
    if coalesce(r->>'mode', '') <> 'edit' then continue; end if;
    if not (coalesce(r->'sheets', '[]') ? '*' or coalesce(r->'sheets', '[]') ? sh) then continue; end if;
    if coalesce(r->'cols', '[]') ? '*' then return null; end if;
    labels := labels || array(select jsonb_array_elements_text(r->'cols'));
  end loop;
  return array(select fl.key from field_labels fl where fl.scope = t and fl.label = any (labels));
end $$;

-- An RM changes only the Guard List / OP List rows (state | city | vendor) that hold one of his centers
create or replace function public.rm_owns_group(pid text, svc text, gk text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from centers c join center_assignments a on a.project_code = c.project_code and a.center_code = c.center_code
                 where c.project_code = pid and c.service = svc and coalesce(c.state, '') = split_part(gk, '|', 1) and coalesce(c.city, '') = split_part(gk, '|', 2)
                   and coalesce(c.vc_code, '') = split_part(gk, '|', 3) and a.rm_id::text = public.my_employee_id()) $$;

create or replace function public.col_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare
  role text := app_role(); vend boolean := tg_table_name in ('guard_list', 'op_list'); allowed text[]; c text;
  typed text[] := public.sheet_typed_cols(tg_table_name);
  j jsonb := to_jsonb(new); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  pms jsonb;
begin
  if auth.uid() is null or role in ('Super Admin', 'Admin') then return new; end if;   -- admins, and the database owner running a script
  if role = 'Special' then allowed := public.special_edit_cols(tg_table_name);
  elsif not vend then return new;                                                       -- operations sheets: PM / RM / AM as before (admin_only_cols still applies)
  elsif role = 'Vendor Manager' then allowed := array(select x from unnest(typed) x where x <> all (public.vendor_restricted_cols()));
  elsif role = 'Project Manager' then allowed := public.vendor_pmrm_cols(tg_table_name) || array['over_all_rating', 'pm_selected'];
  elsif role = 'RM' then allowed := case when public.rm_owns_group(new.project_id, new.service, j->>'group_key') then public.vendor_pmrm_cols(tg_table_name) || public.vendor_rm_cols() else '{}'::text[] end;
  else allowed := '{}';
  end if;
  if allowed is not null then
    foreach c in array typed loop
      if not (c = any (allowed)) then j := jsonb_set(j, array[c], coalesce(o -> c, 'null'::jsonb)); end if;
    end loop;
    j := jsonb_set(j, '{extra}', coalesce(o -> 'extra', '{}'::jsonb));                 -- values without a column of their own: Admin / Vendor Manager / full-edit special logins only
    if role = 'Vendor Manager' then j := jsonb_set(j, '{extra}', coalesce(to_jsonb(new) -> 'extra', '{}'::jsonb)); end if;
  end if;
  -- the PM of a row: only a PM allotted to the service, and only one of the service's PMs
  if vend and (j ->> 'pm_selected') is distinct from (o ->> 'pm_selected') then
    select coalesce(p.details -> 'pmBy' -> new.service, '[]'::jsonb) into pms from projects p where p.code = new.project_id;
    if (j ->> 'pm_selected') is not null and not (coalesce(pms, '[]'::jsonb) ? (j ->> 'pm_selected'))
       or not (coalesce(pms, '[]'::jsonb) ? coalesce(public.my_employee_id(), '')) then
      j := jsonb_set(j, '{pm_selected}', coalesce(o -> 'pm_selected', 'null'::jsonb));
    end if;
  end if;
  return jsonb_populate_record(new, j);
end $$;

-- Access for the six sheet tables: PM and RM may now write the Guard List / OP List (col_guard decides the columns); special logins write
-- where they have Edit, and never delete.
create or replace function public._pol15(t text, sel text, wr text, del text) returns void language plpgsql as $$
begin
  execute format('drop policy if exists %I on public.%I', 'sel_' || t, t); execute format('drop policy if exists %I on public.%I', 'ins_' || t, t);
  execute format('drop policy if exists %I on public.%I', 'upd_' || t, t); execute format('drop policy if exists %I on public.%I', 'del_' || t, t);
  execute format('create policy %I on public.%I for select to authenticated using (%s)', 'sel_' || t, t, sel);
  execute format('create policy %I on public.%I for insert to authenticated with check (%s)', 'ins_' || t, t, wr);
  execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', 'upd_' || t, t, wr, wr);
  execute format('create policy %I on public.%I for delete to authenticated using (%s)', 'del_' || t, t, del);
end $$;
do $$ declare t text; begin
  foreach t in array array['operator_calling', 'mock_calling', 'tv_data_download_calling', 'exam_day_calling'] loop
    perform public._pol15(t, 'can_scope_sheet(project_id, center_code)',
      $q$ app_role() <> 'Vendor Manager' and can_scope_sheet(project_id, center_code) $q$,
      $q$ app_role() in ('Super Admin','Admin','Project Manager','RM','AM') and can_scope_sheet(project_id, center_code) $q$);
  end loop;
  foreach t in array array['guard_list', 'op_list'] loop
    perform public._pol15(t, 'can_scope_sheet(project_id, group_key)',
      $q$ app_role() in ('Super Admin','Admin','Vendor Manager','Project Manager','RM','Special') and can_scope_sheet(project_id, group_key) $q$,
      $q$ app_role() in ('Super Admin','Admin','Vendor Manager') $q$);
  end loop;
  foreach t in array array['operator_calling', 'mock_calling', 'tv_data_download_calling', 'exam_day_calling', 'guard_list', 'op_list'] loop
    execute format('drop trigger if exists col_guard on public.%I', t);
    execute format('create trigger col_guard before insert or update on public.%I for each row execute function public.col_guard()', t);
  end loop;
end $$;
drop function public._pol15(text, text, text, text);

-- ---------------------------------------------------------------------------------------------
-- 5. Recycle bin
-- ---------------------------------------------------------------------------------------------
create table if not exists deleted_rows(
  id bigint generated always as identity primary key,
  deleted_at timestamptz not null default now(),
  batch bigint not null default txid_current(),        -- one delete action (a project with its centers and sheet rows) shares a batch
  deleted_by_id uuid, deleted_by_email text, deleted_by_name text,
  table_name text not null, project_ref text, row_key text,
  data jsonb not null,                                 -- the whole row as it was
  audit_id bigint unique,                              -- set for rows copied from audit_log
  restored_at timestamptz, restored_by text);
create index if not exists deleted_rows_at_idx on deleted_rows(deleted_at desc);
create index if not exists deleted_rows_batch_idx on deleted_rows(batch);
alter table deleted_rows enable row level security;
grant select on deleted_rows to authenticated;
drop policy if exists sel_deleted_rows on deleted_rows;
create policy sel_deleted_rows on deleted_rows for select to authenticated using (app_role() = 'Super Admin');

create or replace function public.deleted_key(t text, o jsonb) returns text language sql immutable as $$
  select case
    when t = 'projects' then o->>'code' || coalesce(' ' || nullif(o->>'name', ''), '')
    when t = 'centers' then (o->>'center_code') || ' (' || coalesce(o->>'service', '') || ')'
    when t = 'center_assignments' then o->>'center_code'
    when t in ('operator_calling', 'mock_calling', 'tv_data_download_calling', 'exam_day_calling', 'guard_list', 'op_list') then
      coalesce(o->>'service', '') || ' ' || coalesce(o->>'center_code', o->>'group_key', '') || coalesce(' ' || (o->>'exam_date'), '') || coalesce(' OP ' || (o->>'op_no'), '')
    when t = 'employees' then (o->>'id') || ' ' || coalesce(o->>'name', '')
    when t = 'vendors' then (o->>'code') || ' ' || coalesce(o->>'name', '')
    when t = 'special_logins' then o->>'email'
    when t = 'zm_state' then (o->>'state') || ' / ' || coalesce(o->>'zm_name', '')
    when t = 'vc_state' then (o->>'state') || ' / ' || coalesce(o->>'vc_code', '')
    when t = 'project_vendors' then (o->>'project_code') || ' / ' || coalesce(o->>'vendor_code', '')
    else coalesce(o->>'code', o->>'id', o->>'email') end $$;
create or replace function public.deleted_project(t text, o jsonb) returns text language sql immutable as $$
  select coalesce(o->>'project_id', case when t = 'projects' then o->>'code' end, o->>'project_code') $$;

create or replace function public.keep_deleted() returns trigger language plpgsql security definer set search_path = public as $$
declare w record; o jsonb := to_jsonb(old);
begin
  select * into w from public.who();
  insert into deleted_rows(deleted_by_id, deleted_by_email, deleted_by_name, table_name, project_ref, row_key, data)
  values (w.uid, w.email, w.name, tg_table_name, public.deleted_project(tg_table_name, o), public.deleted_key(tg_table_name, o), o);
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['projects', 'employees', 'vendors', 'project_vendors', 'vc_master', 'zm_state', 'vc_state', 'centers', 'center_assignments', 'calling_log',
                           'operator_calling', 'mock_calling', 'tv_data_download_calling', 'exam_day_calling', 'guard_list', 'op_list', 'special_logins'] loop
    execute format('drop trigger if exists keep_deleted on public.%I', t);
    execute format('create trigger keep_deleted after delete on public.%I for each row execute function public.keep_deleted()', t);
  end loop;
end $$;

-- Deletions from before this file: audit_log kept the whole row for these tables. One delete action = one timestamp.
insert into deleted_rows(deleted_at, batch, deleted_by_id, deleted_by_email, deleted_by_name, table_name, project_ref, row_key, data, audit_id)
select a.at, -floor(extract(epoch from a.at) * 1000000)::bigint, a.actor, a.actor_email, a.actor_name, a.table_name,
       public.deleted_project(a.table_name, a.old_data), public.deleted_key(a.table_name, a.old_data), a.old_data, a.id
from audit_log a
where a.action = 'DELETE' and a.old_data is not null
  and a.table_name in ('projects', 'employees', 'vendors', 'project_vendors', 'vc_master', 'zm_state', 'vc_state', 'centers', 'center_assignments', 'calling_log')
on conflict (audit_id) do nothing;

-- Restore (Super Admin): rows go back in a safe order (projects first, sheet rows last). A row whose key is taken again,
-- or whose project is gone, is skipped and stays in the bin.
create or replace function public.restore_deleted(ids bigint[]) returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; cols text; ident boolean; n int := 0; s int := 0; rc int; me text;
begin
  if app_role() is distinct from 'Super Admin' then raise exception 'Only a Super Admin can restore deleted data.'; end if;
  select coalesce(email, name) into me from public.who();
  for r in select * from deleted_rows d where d.id = any (ids) and d.restored_at is null
           order by case d.table_name when 'projects' then 0 when 'employees' then 1 when 'vendors' then 1 when 'vc_master' then 1 when 'special_logins' then 1
                                      when 'zm_state' then 2 when 'vc_state' then 2 when 'centers' then 3 when 'project_vendors' then 3 when 'center_assignments' then 4 else 5 end, d.id loop
    select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position), bool_or(c.is_identity = 'YES') into cols, ident
      from information_schema.columns c
     where c.table_schema = 'public' and c.table_name = r.table_name and c.is_generated = 'NEVER' and r.data ? c.column_name;
    if cols is null then s := s + 1; continue; end if;
    begin
      execute format('insert into public.%I (%s) %s select %s from jsonb_populate_record(null::public.%I, $1) on conflict do nothing',
                     r.table_name, cols, case when ident then 'overriding system value' else '' end, cols, r.table_name) using r.data;
      get diagnostics rc = row_count;
      if rc > 0 then n := n + 1; update deleted_rows set restored_at = now(), restored_by = me where id = r.id; else s := s + 1; end if;
    exception when others then s := s + 1;
    end;
  end loop;
  return jsonb_build_object('restored', n, 'skipped', s);
end $$;
revoke all on function public.restore_deleted(bigint[]) from public;
grant execute on function public.restore_deleted(bigint[]) to authenticated;

notify pgrst, 'reload schema';

-- ==================== [016] 016_recover_operator_calling.sql ====================
-- ExcellCore 016: put back Operator Calling values lost to the sign-in bug (fixed in the app on 28 Nov 2026, v=20261128f).
--
-- The bug: at every sign-in the app moved each typed Operator Calling row to a wrong key and deleted the real row; a few seconds
-- later the calculated-columns save re-created the row without its typed values (name, number, Aadhaar, status ...).
-- Every deleted row was kept whole in deleted_rows (Recycle bin, 015), so the values can be put back from there.
--
-- What this does, for Operator Calling only:
--   * a row that exists now: each EMPTY typed column is filled with the latest value it had when it was deleted.
--     A value typed in since then is never overwritten.
--   * a row that does not exist now: it is put back as it was when last deleted.
--   * the Recycle bin entries used are marked as restored.
-- Only deletions recorded since 015 was run can be recovered; older ones were not kept.
--
-- STEP 1 (look only, changes nothing): run this SELECT first and check the values it would bring back.
select d.data->>'project_id' as project, d.data->>'center_code' as center, d.data->>'exam_date' as exam_date, (d.data->>'op_no')::int as op_no,
       d.data->>'biometric_operator_name' as name_in_bin, d.data->>'biometric_operator_number' as number_in_bin,
       o.biometric_operator_name as name_now, o.biometric_operator_number as number_now,
       d.deleted_at at time zone 'Asia/Kolkata' as deleted_ist, d.deleted_by_name
from (select distinct on (data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no') *
        from deleted_rows where table_name = 'operator_calling' and restored_at is null
       order by data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no', deleted_at desc) d
left join operator_calling o on o.project_id = d.data->>'project_id' and o.service = d.data->>'service' and o.center_code = d.data->>'center_code'
                             and o.exam_date = (d.data->>'exam_date')::date and o.op_no = (d.data->>'op_no')::int
order by 1, 2, 3, 4;

-- STEP 2 (puts the values back): select from here to the end and run it.
do $$
declare c text; n int; filled int := 0; added int := 0; ids bigint[];
begin
  -- 2a. fill empty columns of rows that exist now, from the latest deleted copy that has a value for that column
  foreach c in array public.sheet_typed_cols('operator_calling') loop
    execute format($q$
      with latest as (
        select distinct on (data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no')
               data->>'project_id' pid, data->>'service' svc, data->>'center_code' cc, (data->>'exam_date')::date ed, (data->>'op_no')::int op, data->>%L v
          from deleted_rows
         where table_name = 'operator_calling' and restored_at is null and nullif(data->>%L, '') is not null
         order by data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no', deleted_at desc)
      update operator_calling o set %I = l.v from latest l
       where o.project_id = l.pid and o.service = l.svc and o.center_code = l.cc and o.exam_date = l.ed and o.op_no = l.op
         and nullif(o.%I, '') is null $q$, c, c, c, c);
    get diagnostics n = row_count; filled := filled + n;
  end loop;
  -- values kept in extra (columns without their own database column): add the ones missing now
  update operator_calling o set extra = coalesce(l.x, '{}'::jsonb) || coalesce(o.extra, '{}'::jsonb)
    from (select distinct on (data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no')
                 data->>'project_id' pid, data->>'service' svc, data->>'center_code' cc, (data->>'exam_date')::date ed, (data->>'op_no')::int op, data->'extra' x
            from deleted_rows where table_name = 'operator_calling' and restored_at is null and coalesce(data->'extra', '{}'::jsonb) <> '{}'::jsonb
           order by data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no', deleted_at desc) l
   where o.project_id = l.pid and o.service = l.svc and o.center_code = l.cc and o.exam_date = l.ed and o.op_no = l.op;

  -- 2b. rows that do not exist now: put back the latest deleted copy (restore_deleted needs a Super Admin, so insert directly)
  with latest as (
    select distinct on (data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no') *
      from deleted_rows where table_name = 'operator_calling' and restored_at is null
     order by data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no', deleted_at desc)
  insert into operator_calling (project_code, project_id, service, center_code, exam_date, op_no, extra)
  select l.data->>'project_code', l.data->>'project_id', l.data->>'service', l.data->>'center_code', (l.data->>'exam_date')::date, (l.data->>'op_no')::int, coalesce(l.data->'extra', '{}'::jsonb)
    from latest l join projects p on p.code = l.data->>'project_id'
   where not exists (select 1 from operator_calling o where o.project_id = l.data->>'project_id' and o.service = l.data->>'service'
                       and o.center_code = l.data->>'center_code' and o.exam_date = (l.data->>'exam_date')::date and o.op_no = (l.data->>'op_no')::int)
  on conflict do nothing;
  get diagnostics added = row_count;
  if added > 0 then   -- the rows just added are empty: fill them the same way as 2a
    foreach c in array public.sheet_typed_cols('operator_calling') loop
      execute format($q$
        with latest as (
          select distinct on (data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no')
                 data->>'project_id' pid, data->>'service' svc, data->>'center_code' cc, (data->>'exam_date')::date ed, (data->>'op_no')::int op, data->>%L v
            from deleted_rows where table_name = 'operator_calling' and restored_at is null and nullif(data->>%L, '') is not null
           order by data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no', deleted_at desc)
        update operator_calling o set %I = l.v from latest l
         where o.project_id = l.pid and o.service = l.svc and o.center_code = l.cc and o.exam_date = l.ed and o.op_no = l.op
           and nullif(o.%I, '') is null $q$, c, c, c, c);
    end loop;
  end if;

  -- 2c. mark the Recycle bin entries of rows that now exist as restored
  select array_agg(d.id) into ids from deleted_rows d
   where d.table_name = 'operator_calling' and d.restored_at is null
     and exists (select 1 from operator_calling o where o.project_id = d.data->>'project_id' and o.service = d.data->>'service'
                   and o.center_code = d.data->>'center_code' and o.exam_date = (d.data->>'exam_date')::date and o.op_no = (d.data->>'op_no')::int);
  update deleted_rows set restored_at = now(), restored_by = 'script 016' where id = any (coalesce(ids, '{}'));
  raise notice 'Operator Calling: % values filled back, % rows put back, % Recycle bin entries marked restored', filled, added, coalesce(array_length(ids, 1), 0);
end $$;

-- ==================== [017] 017_ai_calling.sql ====================
-- ExcellCore 017: AI calling and click-to-call through configurable providers. Run after 001-016. Safe to run more than once.
--
--   call_providers          the providers a Super Admin set up (address, request format, result fields). Everyone signed in can see
--                           the names (to show the call buttons); nothing secret is in this table.
--   call_provider_secrets   the provider's key and the webhook token. Never readable from the portal: only the server functions
--                           (service role) read it; a Super Admin sets it through set_call_provider_secret().
--   call_jobs               one row per call: who asked, which sheet row, which number, what was sent, what came back.
--   can_call_targets()      used by the ai-calling function: which of the asked center rows the signed-in person may call.
--   Mock Calling and TV Data Download Calling get AI Calling Status and Recording URL columns (like Operator Calling).
--   The AI columns are filled by the provider's webhook (or the Admin bulk upload); in the sheets nobody types them.

-- ---------------------------------------------------------------------------------------------
-- 1. Providers
-- ---------------------------------------------------------------------------------------------
create table if not exists call_providers(
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  kind text not null default 'ai' check (kind in ('ai', 'click')),          -- ai: the bot calls the number; click: rings the user, then the number
  active boolean not null default true,
  sheets text[] not null default '{Operator Calling,Exam day Calling,Mock Calling,TV Data Download Calling}',
  config jsonb not null default '{}',                                       -- send / format / webhook settings (see js/ai-calling.js)
  created_at timestamptz default now(), created_by_id uuid, created_by_email text, created_by_name text,
  updated_at timestamptz, updated_by_id uuid, updated_by_email text, updated_by_name text);
alter table call_providers enable row level security;
grant select, insert, update, delete on call_providers to authenticated;
drop policy if exists sel_call_providers on call_providers; drop policy if exists ins_call_providers on call_providers;
drop policy if exists upd_call_providers on call_providers; drop policy if exists del_call_providers on call_providers;
create policy sel_call_providers on call_providers for select to authenticated using (app_role() is not null);
create policy ins_call_providers on call_providers for insert to authenticated with check (app_role() = 'Super Admin');
create policy upd_call_providers on call_providers for update to authenticated using (app_role() = 'Super Admin') with check (app_role() = 'Super Admin');
create policy del_call_providers on call_providers for delete to authenticated using (app_role() = 'Super Admin');
drop trigger if exists stamp_who on call_providers;
create trigger stamp_who before insert or update on call_providers for each row execute function public.stamp_who();
drop trigger if exists log_changes on call_providers;
create trigger log_changes after insert or update or delete on call_providers for each row execute function public.log_changes();

create table if not exists call_provider_secrets(
  provider_id uuid primary key references call_providers(id) on delete cascade,
  secret text,                                                              -- API key / token, used as {{secret}} in the request
  webhook_token text not null default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  updated_at timestamptz default now());
alter table call_provider_secrets enable row level security;              -- no policies: not readable or writable from the portal
revoke all on call_provider_secrets from authenticated, anon;

-- Super Admin: set (or clear) the key; returns whether a key is stored. The key itself is never sent back.
create or replace function public.set_call_provider_secret(pid uuid, new_secret text) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if app_role() is distinct from 'Super Admin' then raise exception 'Only a Super Admin can set a provider key.'; end if;
  insert into call_provider_secrets(provider_id, secret) values (pid, nullif(new_secret, ''))
  on conflict (provider_id) do update set secret = excluded.secret, updated_at = now();
  return new_secret is not null and new_secret <> '';
end $$;
-- Super Admin: the webhook token (to build the address given to the provider), and whether a key is stored
create or replace function public.call_provider_info(pid uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare s record;
begin
  if app_role() is distinct from 'Super Admin' then raise exception 'Only a Super Admin can see provider settings.'; end if;
  insert into call_provider_secrets(provider_id) values (pid) on conflict (provider_id) do nothing;
  select * into s from call_provider_secrets where provider_id = pid;
  return jsonb_build_object('webhook_token', s.webhook_token, 'has_secret', s.secret is not null);
end $$;
create or replace function public.new_call_webhook_token(pid uuid) returns text language plpgsql security definer set search_path = public as $$
declare t text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if app_role() is distinct from 'Super Admin' then raise exception 'Only a Super Admin can change the webhook address.'; end if;
  insert into call_provider_secrets(provider_id, webhook_token) values (pid, t) on conflict (provider_id) do update set webhook_token = t, updated_at = now();
  return t;
end $$;
revoke all on function public.set_call_provider_secret(uuid, text), public.call_provider_info(uuid), public.new_call_webhook_token(uuid) from public;
grant execute on function public.set_call_provider_secret(uuid, text), public.call_provider_info(uuid), public.new_call_webhook_token(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Calls
-- ---------------------------------------------------------------------------------------------
create table if not exists call_jobs(
  id uuid primary key default gen_random_uuid(),                            -- our call reference ({{call_ref}})
  batch_id uuid not null,
  provider_id uuid references call_providers(id) on delete set null,
  provider_name text, kind text,
  created_at timestamptz not null default now(),
  created_by_id uuid, created_by_email text, created_by_name text,
  project_id text, service text, sheet text, center_code text,
  table_name text, row_pk jsonb,                                            -- the sheet row the result goes to
  targets jsonb,                                                            -- which AI column gets which result
  number text, name text,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'completed')),
  provider_call_id text,
  request jsonb, response jsonb, result jsonb, error text,
  sent_at timestamptz, completed_at timestamptz);
create index if not exists call_jobs_batch_idx on call_jobs(batch_id);
create index if not exists call_jobs_provider_call_idx on call_jobs(provider_id, provider_call_id);
create index if not exists call_jobs_project_idx on call_jobs(project_id, created_at desc);
alter table call_jobs enable row level security;
grant select on call_jobs to authenticated;
drop policy if exists sel_call_jobs on call_jobs;
create policy sel_call_jobs on call_jobs for select to authenticated
  using (app_role() in ('Super Admin', 'Admin') or created_by_id = auth.uid() or can_scope_project(project_id));
-- written only by the server functions (service role)

-- Which of these (project, center) pairs may the signed-in person call? Used by the ai-calling function with the caller's own login.
create or replace function public.can_call_targets(pairs jsonb) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select distinct jsonb_build_object('p', e->>'p', 'c', e->>'c') x
      from jsonb_array_elements(coalesce(pairs, '[]'::jsonb)) e
     where app_role() in ('Super Admin', 'Admin', 'Project Manager', 'RM', 'AM')
       and can_scope_sheet(e->>'p', e->>'c')) z $$;
grant execute on function public.can_call_targets(jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. AI columns for Mock Calling and TV Data Download Calling (filled by the webhook / Admin bulk upload only)
-- ---------------------------------------------------------------------------------------------
alter table public.mock_calling add column if not exists ai_calling_status text, add column if not exists recording_url text;
alter table public.tv_data_download_calling add column if not exists ai_calling_status text, add column if not exists recording_url text;
insert into field_labels(scope, key, label) values
  ('mock_calling', 'ai_calling_status', 'AI Calling Status'), ('mock_calling', 'recording_url', 'Recording URL'),
  ('tv_data_download_calling', 'ai_calling_status', 'AI Calling Status'), ('tv_data_download_calling', 'recording_url', 'Recording URL'),
  ('call_providers', 'name', 'Name'), ('call_providers', 'kind', 'Kind'), ('call_providers', 'active', 'Active'), ('call_providers', 'sheets', 'Sheets'), ('call_providers', 'config', 'Settings')
on conflict (scope, key) do update set label = excluded.label;
drop trigger if exists admin_only_cols on public.mock_calling;
create trigger admin_only_cols before insert or update on public.mock_calling for each row execute function public.admin_only_cols('ops_view_selfie_upload', 'ops_view_mock_report', 'ai_calling_status', 'recording_url');
drop trigger if exists admin_only_cols on public.tv_data_download_calling;
create trigger admin_only_cols before insert or update on public.tv_data_download_calling for each row execute function public.admin_only_cols('training_video_received', 'ai_calling_status', 'recording_url');

-- typed-in columns of each sheet table (015's list, now with the Mock / TV AI columns), used by col_guard
create or replace function public.sheet_typed_cols(t text) returns text[] language sql immutable as $$
  select case t
    when 'operator_calling' then array['aadhar_card_no', 'aadhar_card_no_valid_not_valid', 'aadhar_photo', 'address', 'age', 'ai_calling', 'ai_calling_status', 'biometric_calling_status', 'biometric_designation', 'biometric_has_smartphone_app', 'biometric_operator_name', 'biometric_operator_number', 'date_of_birth', 'distance', 'experience', 'father_name', 'final_status', 'gender', 'manpower_rate', 'mode_of_transport', 'new_on_boarded', 'new_onboard', 'onboarded', 'reaching_time_on_exam', 'recording_url', 'remarks', 'selfie_received', 'seqrview_address', 'seqrview_dob', 'seqrview_name', 'seqrview_onboard', 'seqrview_onboarded_on', 'seqrview_status', 'seqview_number', 'training_video_watched', 'video_watched_count', 'video_watched_status']::text[]
    when 'mock_calling' then array['ai_calling_status', 'biometric_counter_location_identify', 'center_issues', 'cso_rm', 'cso_vendor', 'distance', 'faq_count', 'final_mock', 'fri_material_status', 'fri_rm', 'fri_vendor', 'location_photo_received', 'material_status', 'mock_attendance', 'mock_calling_confirmation', 'mock_confirmation_remarks', 'mock_confirmed_from_csup_observer', 'mock_date_by_client', 'mock_person_name', 'mock_person_number', 'mock_report', 'mock_time_by_client', 'ops_view_mock_report', 'ops_view_selfie_upload', 're_mock_status', 'reaching_time_on_mock', 'received_mr1', 'received_mr10', 'received_mr11', 'received_mr12', 'received_mr2', 'received_mr3', 'received_mr4', 'received_mr5', 'received_mr6', 'received_mr7', 'received_mr8', 'received_mr9', 'recording_url', 'remarks', 'remarks_for_center_issues', 'remarks_if_any', 'remock_status', 'sent_ms1', 'sent_ms10', 'sent_ms11', 'sent_ms12', 'sent_ms2', 'sent_ms3', 'sent_ms4', 'sent_ms5', 'sent_ms6', 'sent_ms7', 'sent_ms8', 'sent_ms9', 'wifi_availability_status']::text[]
    when 'tv_data_download_calling' then array['ai_calling_status', 'authority_letter_received', 'bio_operator_count', 'ddd_remarks_time_shared_by_op', 'device', 'device_distribution_status_validation_by_sup', 'device_person_name_no', 'devices_data_download', 'devices_transaction_done', 'hollogram_received', 'id_received', 'jacket_received', 'recording_url', 'startek_device', 'training_photos_received', 'training_video_received', 'unique_aadhar_transaction', 'unique_bio_device']::text[]
    when 'exam_day_calling' then array['actual_time_manual_time_1st', 'actual_time_manual_time_last', 'ai_eta_ae1', 'ai_eta_ae2', 'ai_eta_status', 'ai_eta_url', 'ai_principal_confirmation', 'bio_op_reached_by_cso', 'cctv_cam_count', 'center_issues_highlighted_during_exam', 'crowd_baggage', 'cso_reached', 'csr_remarks', 'csr_remarks_s1', 'csr_remarks_s2', 'csr_remarks_s3', 'csr_remarks_s4', 'csr_remarks_s5', 'csr_remarks_s6', 'csr_remarks_s7', 'csr_remarks_s8', 'csr_s1', 'csr_s2', 'csr_s3', 'csr_s4', 'csr_s5', 'csr_s6', 'csr_s7', 'csr_s8', 'eta', 'exam_code', 'exit_selfie', 'f_reached_fri', 'lan_connector', 'm_reached_fri', 'manpower_reached', 'op_profile', 'opsview_status_task_done', 'opsview_status_total_task', 'password', 'startek', 'time_stamp_1', 'time_stamp_2', 'username']::text[]
    when 'guard_list' then array['ach_email', 'address_with_pin_code', 'age_less_than_18', 'am_mapping', 'candidate_login', 'city_head_no_saved', 'csr_consignee_contact_no', 'csr_consignee_name', 'csr_status', 'deduction_remarks_others', 'deduction_shared', 'device_damages_losses_delays', 'distribution_status', 'docate_number', 'experience_fresher', 'final_deduction_remarks', 'final_deduction_remarks_others', 'frisking_done_sticker_delivery', 'frisking_done_sticker_delivery_status_rm', 'gp_remarks', 'group_created', 'guards_google_sheet', 'guards_pending_as_per_google_sheet', 'h_guards_google_sheet', 'h_guards_pending_as_per_google_sheet', 'handover_audit_date', 'head_guard_count', 'intraactive_video', 'list_status', 'mail_status', 'manpower_details_received_on_time', 'manpower_training_done', 'max_guard_list', 'mock_date', 'mock_issues_with_vendor', 'mock_rating', 'mock_time_remarks', 'other_remarks_distribution', 'over_all_rating', 'pin_code', 'pm_remarks', 'pm_selected', 'ready_for_dispatch', 'remarks', 'replacement_provided', 'staff_login', 'super_viser_no_saved', 'total_guard_as_per_vm', 'total_h_guard_as_per_vm', 'training_date', 'training_time_remarks', 'training_video_date', 'training_video_recieved', 'uniform_remarks', 'uniform_status', 'unique_op_profiles_center', 'vendor_email', 'vendor_rating']::text[]
    when 'op_list' then array['ach_email', 'address_with_pin_code', 'age_18', 'am_mapping', 'candidate_login', 'center_with_0_login', 'csr_consignee_contact_no', 'csr_consignee_name', 'csr_status', 'device_damages_losses_delays', 'device_distribution', 'device_distribution_remarks', 'docket_number', 'experience_fresher', 'group_created', 'handover_audit_date', 'manpower_details_received_on_time', 'manpower_training_done', 'max_op_list_received', 'mock_date', 'mock_rating', 'mock_time_remarks', 'op_google_sheet', 'op_pending_as_per_google_sheet', 'operator_list_status', 'over_all_rating', 'pin_code', 'pm_selected', 'ready_for_dispatch', 'remarks', 'replacement_provided', 'rm_mapping', 'staff_login', 'supervisor_google_sheet', 'supervisor_pending_as_per_google_sheet', 'total_op_as_per_vm', 'total_supervisor_as_per_vm', 'training_date', 'training_time_remarks', 'unique_op_profiles_center', 'vendor_email']::text[]
    else '{}'::text[] end $$;

notify pgrst, 'reload schema';

-- ==================== [018] 018_city_head.sql ====================
-- [018] City Head "Name-Mobile" on the center list
-- Super Admin, Admin and Vendor Manager already save centers directly.
-- An RM may change only the City Head of the centers where he is the RM; he does it through
-- set_city_head(), which checks that and touches nothing but city_head (and extra.ch).
-- Run after 017. Safe to run again.

create or replace function public.set_city_head(p_project text, p_service text, p_center text, p_value text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v text := nullif(btrim(coalesce(p_value, '')), '');
  num text;
  nm text;
  n int;
begin
  if app_role() is null then raise exception 'Not signed in'; end if;
  if not (app_role() in ('Super Admin', 'Admin', 'Vendor Manager')
          or (app_role() = 'RM' and exists (select 1 from center_assignments a
                where a.project_code = p_project and a.center_code = p_center and a.rm_id::text = my_employee_id()))) then
    raise exception 'Only Super Admin, Admin, Vendor Manager or the center''s RM can change the City Head';
  end if;
  if v is not null then
    num := substring(v from '([+0-9][0-9 -]{3,})$');   -- the number at the end, as in Sandeep-9654448223
    if num is not null then
      nm := btrim(regexp_replace(left(v, length(v) - length(num)), '[\s\-:,]+$', ''));
      num := regexp_replace(num, '\D', '', 'g');
      if length(num) = 12 and left(num, 2) = '91' then num := right(num, 10); end if;
      if length(num) = 11 and left(num, 1) = '0' then num := right(num, 10); end if;
      if num !~ '^[6-9][0-9]{9}$' then raise exception 'City Head mobile must be a 10 digit mobile number starting with 6, 7, 8 or 9'; end if;
      v := case when nm = '' then num else nm || '-' || num end;   -- kept as Name-Mobile
    end if;
  end if;
  update centers set city_head = v,
         extra = case when v is null then coalesce(extra, '{}'::jsonb) - 'ch' else jsonb_set(coalesce(extra, '{}'::jsonb), '{ch}', to_jsonb(v)) end
   where project_code = p_project and service = p_service and center_code = p_center;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Center % not found', p_center; end if;
  return v;
end $$;

revoke all on function public.set_city_head(text, text, text, text) from public, anon;
grant execute on function public.set_city_head(text, text, text, text) to authenticated;

-- ==================== [019] 019_vendor_coordinators.sql ====================
-- [019] Vendor Coordinator (VC) by location
-- The VC Name on the center list, Mock Calling, Exam day Calling and OP List is the Vendor Coordinator of the center's location,
-- no longer the vendor name from the Vendor DB. Admins keep the list in ZM/VC DB: State, City (empty = the whole state), name, mobile.
-- A center can still be given another coordinator by hand on the center list (kept in centers.extra.vco).
-- Run after 018. Safe to run again.

create table if not exists public.vc_coordinators (
  state            text not null,
  city             text not null default '',          -- '' = every city of the state without its own row
  coordinator_name text not null,
  mobile           text,
  status           text not null default 'Active',
  created_at timestamptz, created_by_id uuid, created_by_email text, created_by_name text,
  updated_at timestamptz, updated_by_id uuid, updated_by_email text, updated_by_name text,
  primary key (state, city)
);

alter table public.vc_coordinators enable row level security;
grant select, insert, update, delete on public.vc_coordinators to authenticated;
drop policy if exists sel_vc_coordinators on public.vc_coordinators;
drop policy if exists ins_vc_coordinators on public.vc_coordinators;
drop policy if exists upd_vc_coordinators on public.vc_coordinators;
drop policy if exists del_vc_coordinators on public.vc_coordinators;
create policy sel_vc_coordinators on public.vc_coordinators for select to authenticated using (app_role() is not null);
create policy ins_vc_coordinators on public.vc_coordinators for insert to authenticated with check (app_role() in ('Super Admin', 'Admin'));
create policy upd_vc_coordinators on public.vc_coordinators for update to authenticated using (app_role() in ('Super Admin', 'Admin')) with check (app_role() in ('Super Admin', 'Admin'));
create policy del_vc_coordinators on public.vc_coordinators for delete to authenticated using (app_role() in ('Super Admin', 'Admin'));

drop trigger if exists stamp_who on public.vc_coordinators;
create trigger stamp_who before insert or update on public.vc_coordinators for each row execute function public.stamp_who();

-- ==================== [020] 020_hardening.sql ====================
-- [020] Hardening before the code is public
-- Functions that are only used inside the database (by triggers) cannot be called from outside any more.
-- Nothing in the app changes. Safe to run again.
revoke execute on function public.link_profiles(text) from public, anon, authenticated;

