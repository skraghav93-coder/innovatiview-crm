-- ExcellCore TEST DATA cleanup: removes everything test_data_seed.sql created, and nothing else.
-- Run in Supabase > SQL Editor (as the owner). Only rows whose codes start with TEST are touched.
-- The change log, audit log and Recycle bin copy are paused for these tables while it runs, so removing test rows
-- does not fill the Recycle bin; they are switched back on at the end. All in one transaction.

begin;

do $$ declare t text; g text; begin
  foreach t in array array['projects','employees','vc_master','centers','center_assignments','operator_calling','mock_calling','tv_data_download_calling','exam_day_calling','op_list','guard_list','project_vendors'] loop
    foreach g in array array['log_changes','keep_deleted','audit_' || t] loop
      if exists (select 1 from pg_trigger where tgrelid = ('public.' || t)::regclass and tgname = g) then execute format('alter table public.%I disable trigger %I', t, g); end if;
    end loop;
  end loop;
end $$;

-- sheet rows and centers go with their project (on delete cascade); assignments have no link, so they are removed by code
delete from center_assignments where project_code like 'TEST/MOCK-EXAM-%';
delete from projects where code like 'TEST/MOCK-EXAM-%';
-- test people only if no other project still uses them
delete from employees e where e.id like 'TEST-%'
   and not exists (select 1 from projects p where e.id = any (p.pm_ids))
   and not exists (select 1 from center_assignments a where e.id in (a.rm_id::text, a.am_id::text));
delete from vc_master where code like 'TEST-VC%';
-- anything of the test data that was edited and deleted in the portal while testing
delete from deleted_rows where project_ref like 'TEST/MOCK-EXAM-%' or row_key like 'TEST-%' or (table_name = 'vc_master' and data->>'code' like 'TEST-VC%');

do $$ declare t text; g text; begin
  foreach t in array array['projects','employees','vc_master','centers','center_assignments','operator_calling','mock_calling','tv_data_download_calling','exam_day_calling','op_list','guard_list','project_vendors'] loop
    foreach g in array array['log_changes','keep_deleted','audit_' || t] loop
      if exists (select 1 from pg_trigger where tgrelid = ('public.' || t)::regclass and tgname = g) then execute format('alter table public.%I enable trigger %I', t, g); end if;
    end loop;
  end loop;
end $$;

commit;

select (select count(*) from projects where code like 'TEST/MOCK-EXAM-%') as test_projects_left,
       (select count(*) from employees where id like 'TEST-%') as test_people_left,
       (select count(*) from vc_master where code like 'TEST-VC%') as test_vendors_left;
