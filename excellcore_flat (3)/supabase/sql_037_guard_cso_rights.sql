-- ExcellCore database, part 037 (run after sql_036_oplist_vocalis.sql). Safe to run again.
-- The OP List changes of 036, also for Guard List and CSO List (CSO List rows are kept in op_list with service CSO):
--   Guard List, PM / RM only (the Vendor Manager - ZM / VM / VC - sees but cannot change): List Status, Candidate Login, Staff Login, Remarks,
--     AM Mapping, Experience/Fresher, Group Created, Mock Time / Remarks, Distribution Status, Other Remarks - Distribution, Training Time / Remarks,
--     CSR Consignee Name, CSR Consignee Contact No., ADDRESS / WITH PIN CODE, PIN CODE, Ready for Dispatch, Docate Number, CSR Status,
--     Handover Audit Date, Max Guard List.
--   CSO List, PM / RM only: CSO List Status, Candidate Login, Staff Login, Remarks, RM Mapping, AM Mapping, Experience/Fresher, Group Created,
--     Training Time / Remarks, CSR Status, Handover Audit Date, Max CSO List Received.
-- Also fixed: values kept in the row's "extra" (columns without a database column of their own, e.g. CSO List Status, Max CSO List Received,
-- the RM rating "Unique CSO profiles / Center", and the Vendor Manager's typed pending counts) were saved only for a Vendor Manager;
-- they are now saved per column for whoever may change that column.

create or replace function public.vendor_vm_blocked_cols(t text) returns text[] language sql immutable as $$
  select case t
    when 'op_list' then array['operator_list_status', 'candidate_login', 'staff_login', 'remarks', 'rm_mapping', 'am_mapping', 'experience_fresher',
      'group_created', 'mock_time_remarks', 'device_distribution', 'device_distribution_remarks', 'training_time_remarks', 'csr_consignee_name',
      'csr_consignee_contact_no', 'address_with_pin_code', 'pin_code', 'ready_for_dispatch', 'docket_number', 'csr_status', 'handover_audit_date',
      'max_op_list_received']::text[]
    when 'guard_list' then array['list_status', 'candidate_login', 'staff_login', 'remarks', 'am_mapping', 'experience_fresher', 'group_created',
      'mock_time_remarks', 'distribution_status', 'other_remarks_distribution', 'training_time_remarks', 'csr_consignee_name', 'csr_consignee_contact_no',
      'address_with_pin_code', 'pin_code', 'ready_for_dispatch', 'docate_number', 'csr_status', 'handover_audit_date', 'max_guard_list']::text[]
    else '{}'::text[] end $$;
create or replace function public.vendor_pmrm_cols(t text) returns text[] language sql immutable as $$
  select case t
    when 'op_list' then array['operator_list_status', 'candidate_login', 'staff_login', 'remarks', 'experience_fresher', 'group_created', 'mock_date',
      'mock_time_remarks', 'device_distribution', 'device_distribution_remarks', 'training_date', 'training_time_remarks', 'csr_consignee_name',
      'csr_consignee_contact_no', 'address_with_pin_code', 'pin_code', 'ready_for_dispatch', 'docket_number',
      'rm_mapping', 'am_mapping', 'csr_status', 'handover_audit_date', 'max_op_list_received']::text[]
    when 'guard_list' then array['list_status', 'candidate_login', 'staff_login', 'experience_fresher', 'mock_date', 'mock_time_remarks', 'remarks', 'csr_consignee_name',
      'csr_consignee_contact_no', 'address_with_pin_code', 'pin_code', 'ready_for_dispatch', 'docate_number', 'training_date', 'training_time_remarks',
      'distribution_status', 'other_remarks_distribution', 'group_created',
      'am_mapping', 'csr_status', 'handover_audit_date', 'max_guard_list']::text[]
    else '{}'::text[] end $$;
-- values kept in "extra": who may change which
create or replace function public.vendor_extra_pmrm(t text) returns text[] language sql immutable as $$
  select case t when 'op_list' then array['cso_list_status', 'max_cso_list_received'] else '{}' end::text[] $$;   -- PM / RM only (CSO List)
create or replace function public.vendor_extra_rm(t text) returns text[] language sql immutable as $$
  select case t when 'op_list' then array['unique_cso_profiles_center'] else '{}' end::text[] $$;                   -- RM rating (CSO List)

create or replace function public.col_guard() returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  role text := app_role(); vend boolean := tg_table_name in ('guard_list', 'op_list'); allowed text[]; c text; k text;
  typed text[] := public.sheet_typed_cols(tg_table_name);
  j jsonb := to_jsonb(new); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  pms jsonb; owns boolean := false; e_new jsonb; e_old jsonb; e_out jsonb;
begin
  if public.ec_uid() is null or role in ('Super Admin', 'Admin') then return new; end if;   -- admins, and the database owner running a script
  if vend and role = 'RM' then owns := public.rm_owns_group(new.project_id, new.service, j->>'group_key'); end if;
  if role = 'Special' then allowed := public.special_edit_cols(tg_table_name);
  elsif not vend then return new;                                                       -- operations sheets: PM / RM / AM as before (admin_only_cols still applies)
  elsif role = 'Vendor Manager' then allowed := array(select x from unnest(typed) x where x <> all (public.vendor_restricted_cols() || public.vendor_vm_blocked_cols(tg_table_name)));
  elsif role = 'Project Manager' then allowed := public.vendor_pmrm_cols(tg_table_name) || array['over_all_rating', 'pm_selected'];
  elsif role = 'RM' then allowed := case when owns then public.vendor_pmrm_cols(tg_table_name) || public.vendor_rm_cols() else '{}'::text[] end;
  else allowed := '{}';
  end if;
  if allowed is not null then
    foreach c in array typed loop
      if not (c = any (allowed)) then j := jsonb_set(j, array[c], coalesce(o -> c, 'null'::jsonb)); end if;
    end loop;
    -- extra, value by value: Vendor Manager every value except the PM / RM ones; PM the PM / RM ones; RM (his rows) the PM / RM ones and his rating
    e_new := coalesce(to_jsonb(new) -> 'extra', '{}'::jsonb); e_old := coalesce(o -> 'extra', '{}'::jsonb); e_out := e_old;
    for k in select distinct x from (select jsonb_object_keys(e_new) x union select jsonb_object_keys(e_old)) s loop
      if (role = 'Vendor Manager' and not (k = any (public.vendor_extra_pmrm(tg_table_name) || public.vendor_extra_rm(tg_table_name))))
         or (role = 'Project Manager' and k = any (public.vendor_extra_pmrm(tg_table_name)))
         or (role = 'RM' and owns and k = any (public.vendor_extra_pmrm(tg_table_name) || public.vendor_extra_rm(tg_table_name))) then
        if e_new ? k then e_out := jsonb_set(e_out, array[k], e_new -> k); else e_out := e_out - k; end if;
      end if;
    end loop;
    j := jsonb_set(j, '{extra}', e_out);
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
end $function$;
