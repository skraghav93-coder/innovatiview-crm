-- ExcellCore database, parts 001 to 010: Base: tables, audit, roles, indexes, sheet tables.
-- Merged from the separate numbered files (one section per old file, marked ===== [NNN] =====), in the order they must run.
-- A database that already ran these parts does not need them again; for a new database run the four sql_*.sql files in order.

-- ==================== [001] 001_schema.sql ====================
-- ExcellCore: run once in Supabase > SQL Editor.
-- Then create users in Authentication > Users and add one row each in profiles (role: Admin, MIS, Operations, Vendor).

create table profiles(id uuid primary key references auth.users on delete cascade, name text not null,
  role text not null check (role in ('Admin','MIS','Operations','Vendor')), active boolean not null default true);

create function app_role() returns text language sql stable security definer set search_path = public as
$$ select role from profiles where id = auth.uid() and active $$;

create table projects(code text primary key, name text, client text, exam text, start_date date, end_date date,
  services text[] not null default '{}', status text not null default 'Upcoming' check (status in ('Upcoming','Active','Completed')),
  details jsonb not null default '{}', pm_ids text[] not null default '{}', created_at timestamptz default now());

create table employees(id text primary key, name text not null, role text, contact text, email text, status text default 'Active',
  doj date, aadhar_last4 text, vendor_code text, photo_link text);   -- Emp ID for AM / Sr AM = first 3 letters of name + last 4 Aadhaar digits
create table vendors(code text primary key, name text not null, zone text, zm text, vc text, contact text);
create table project_vendors(project_code text references projects on delete cascade, vendor_code text references vendors on delete cascade,
  primary key (project_code, vendor_code));

create table vc_master(code text primary key, holder_name text, gst_no text, vendor_name text, zm text, vm text, service text, status text default 'Active');
create table zm_state(state text, zm_name text, status text default 'Active', primary key (state, zm_name));
create table vc_state(state text, vc_code text references vc_master, status text default 'Active', primary key (state, vc_code));

create table centers(id bigint generated always as identity primary key,
  project_code text not null references projects on delete cascade, service text not null default 'Biometric',
  center_code text not null, client_code text, state text, city text, name text, address text,
  shift_candidates int[] not null default '{}', vc_code text references vc_master,
  zm text check (zm in ('Chetan','Deven','Girish','Monu')), vendor_contact text, city_head text, city_head_address text,
  verification_stamp text, stand text, queue_manager text, updated_at timestamptz default now(),
  unique (project_code, service, center_code));
create index on centers(project_code, service);
create index on centers(center_code);

create table center_assignments(project_code text, center_code text, rm_id text references employees, am_id text references employees, rm_name text, am_code text, ach text, csup text, dr text,
  primary key (project_code, center_code));

create table calling_log(id bigint generated always as identity primary key, project_code text not null, center_code text not null,
  status text not null, note text, called_by uuid default auth.uid() references auth.users, called_at timestamptz default now());
create index on calling_log(project_code, center_code, called_at desc);

create table audit_log(id bigint generated always as identity primary key, actor uuid default auth.uid(), action text,
  table_name text, row_key text, old_data jsonb, new_data jsonb, at timestamptz default now());

create function audit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log(action, table_name, row_key, old_data, new_data)
  values (tg_op, tg_table_name,
    coalesce(to_jsonb(new)->>'code', to_jsonb(new)->>'center_code', to_jsonb(old)->>'code', to_jsonb(old)->>'center_code'),
    to_jsonb(old), to_jsonb(new));
  return coalesce(new, old);
end $$;

do $$ declare t text; begin
  foreach t in array array['projects','employees','vendors','centers','center_assignments'] loop
    execute format('create trigger audit_%1$s after insert or update or delete on %1$I for each row execute function audit()', t);
  end loop;
  -- everyone signed in with a role can read operational data, except Vendor (see below)
  foreach t in array array['projects','employees','vendors','project_vendors','centers','center_assignments','calling_log','audit_log','profiles','vc_master','zm_state','vc_state'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
  foreach t in array array['projects','employees','vendors','project_vendors','centers','center_assignments','calling_log','vc_master','zm_state','vc_state'] loop
    execute format('create policy read_%1$s on %1$I for select to authenticated using (app_role() in (''Admin'',''MIS'',''Operations''))', t);
  end loop;
  -- Admin and MIS manage master data
  foreach t in array array['projects','employees','centers','vc_master','zm_state','vc_state'] loop
    execute format('create policy write_%1$s on %1$I for all to authenticated using (app_role() in (''Admin'',''MIS'')) with check (app_role() in (''Admin'',''MIS''))', t);
  end loop;
  foreach t in array array['vendors','project_vendors'] loop
    execute format('create policy write_%1$s on %1$I for all to authenticated using (app_role() in (''Admin'',''MIS'',''Vendor'')) with check (app_role() in (''Admin'',''MIS'',''Vendor''))', t);
  end loop;
end $$;

-- Vendor role: can see projects and vendor lists only (no center or phone data)
create policy vendor_read_projects on projects for select to authenticated using (app_role() = 'Vendor');
create policy vendor_read_vendors on vendors for select to authenticated using (app_role() = 'Vendor');
create policy vendor_read_pv on project_vendors for select to authenticated using (app_role() = 'Vendor');

create policy vendor_read_vcm on vc_master for select to authenticated using (app_role() = 'Vendor');

-- Operations: RM/AM assignment and calling log
create policy ops_assign on center_assignments for all to authenticated using (app_role() in ('Admin','Operations')) with check (app_role() in ('Admin','Operations'));
create policy ops_call_insert on calling_log for insert to authenticated with check (app_role() in ('Admin','Operations') and called_by = auth.uid());

-- Profiles and audit
create policy own_profile on profiles for select to authenticated using (id = auth.uid() or app_role() = 'Admin');
create policy admin_profiles on profiles for all to authenticated using (app_role() = 'Admin') with check (app_role() = 'Admin');
create policy admin_audit on audit_log for select to authenticated using (app_role() = 'Admin');

-- Sheet entries: Operator Calling, Mock Calling and Exam day Calling. Only filled-in rows are stored; rows are generated from Max Day in the Guard OP sheet.
create table sheet_entries(project_code text not null, service text not null, sheet text not null, row_key text not null,
  data jsonb not null default '{}', updated_by uuid default auth.uid(), updated_at timestamptz default now(),
  primary key (project_code, service, sheet, row_key));
alter table sheet_entries enable row level security;
create policy read_se on sheet_entries for select to authenticated using (app_role() in ('Admin','MIS','Operations'));
create policy write_se on sheet_entries for all to authenticated using (app_role() in ('Admin','MIS','Operations')) with check (app_role() in ('Admin','MIS','Operations'));
create trigger audit_sheet_entries after insert or update or delete on sheet_entries for each row execute function audit();

-- Only Innovatiview Google accounts can ever sign up (enable the Google provider in Authentication > Providers).
create function public.only_innovatiview() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if lower(split_part(new.email, '@', 2)) not in ('innovatiview.in', 'innovatiview.com') then
    raise exception 'Only Innovatiview accounts are allowed';
  end if;
  return new;
end $$;
create trigger only_innovatiview before insert on auth.users for each row execute function public.only_innovatiview();

-- New users start with the least-privileged role; an Admin upgrades them in the profiles table.
create function public.new_profile() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, name, role) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email), 'Operations') on conflict do nothing;
  return new;
end $$;
create trigger new_profile after insert on auth.users for each row execute function public.new_profile();
-- First Admin: after your first sign-in, run: update profiles set role = 'Admin' where id = (select id from auth.users where email = 'you@innovatiview.in');

-- ==================== [002] 002_app_support.sql ====================
-- ExcellCore 002: things the app code relies on. Safe to run more than once.
-- If you already ran your own excellcore_patch.sql this does nothing new (everything is "if not exists").
-- Run order: 001_schema.sql -> (your excellcore_patch.sql, if you have it) -> 002_app_support.sql -> 003_audit_and_columns.sql

-- The app keeps the full original record of these rows in an "extra" JSON column.
do $$ declare t text; begin
  foreach t in array array['employees','vendors','vc_master','centers','center_assignments'] loop
    execute format('alter table %I add column if not exists extra jsonb not null default ''{}''', t);
  end loop;
end $$;

-- Center columns the app writes
alter table centers add column if not exists contact text;

-- Layout / team settings stored as JSON blobs (key = 'layout' or 'teams')
create table if not exists app_blobs(key text primary key, data jsonb not null default '{}');
alter table app_blobs enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'app_blobs' and policyname = 'read_app_blobs') then
    create policy read_app_blobs on app_blobs for select to authenticated
      using (app_role() is not null);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'app_blobs' and policyname = 'write_app_blobs') then
    create policy write_app_blobs on app_blobs for all to authenticated
      using (app_role() is not null) with check (app_role() is not null);
  end if;
end $$;

-- ==================== [003] 003_audit_and_columns.sql ====================
-- ExcellCore patch 2: run ONCE in Supabase > SQL Editor, AFTER excellcore_supabase.sql and excellcore_patch.sql.
-- Safe to run again. It does not change how the app saves data; everything below is filled in by database triggers.
--   1. Who created / last modified every row (name + email) on projects and the other main tables
--   2. Every project detail in its own column (no comma-separated or JSON-only values), plus a project_managers table
--   3. Audit log shows the person's email and name
--   4. Field-level change log:  "<name> (<email>) modified <field> on <date time>"  followed by a line "<previous> -> <current>"

-- ---------------------------------------------------------------------------------------------
-- 0. Who is making this change?  (name comes from profiles, email from the sign-in token)
-- ---------------------------------------------------------------------------------------------
create or replace function public.who() returns table(uid uuid, email text, name text)
language sql stable security definer set search_path = public as $$
  select auth.uid(),
         nullif(auth.jwt()->>'email',''),
         coalesce((select p.name from public.profiles p where p.id = auth.uid()),
                  nullif(auth.jwt()->'user_metadata'->>'full_name',''),
                  nullif(auth.jwt()->>'email',''))
$$;

-- ---------------------------------------------------------------------------------------------
-- 1. Created by / last modified by
-- ---------------------------------------------------------------------------------------------
do $$ declare t text; begin
  foreach t in array array['projects','employees','vendors','vc_master','zm_state','vc_state','centers','center_assignments','sheet_entries'] loop
    execute format('alter table %I
        add column if not exists created_at timestamptz default now(),
        add column if not exists created_by_id uuid,
        add column if not exists created_by_email text,
        add column if not exists created_by_name text,
        add column if not exists updated_at timestamptz,
        add column if not exists updated_by_id uuid,
        add column if not exists updated_by_email text,
        add column if not exists updated_by_name text', t);
  end loop;
end $$;

create or replace function public.stamp_who() returns trigger language plpgsql security definer set search_path = public as $$
declare w record; v jsonb;
begin
  select * into w from public.who();
  if tg_op = 'INSERT' then
    v := jsonb_build_object('created_at', now(), 'created_by_id', w.uid, 'created_by_email', w.email, 'created_by_name', w.name,
                            'updated_at', now(), 'updated_by_id', w.uid, 'updated_by_email', w.email, 'updated_by_name', w.name);
  else   -- the creator never changes
    v := jsonb_build_object('created_at', to_jsonb(old)->'created_at', 'created_by_id', to_jsonb(old)->'created_by_id',
                            'created_by_email', to_jsonb(old)->'created_by_email', 'created_by_name', to_jsonb(old)->'created_by_name',
                            'updated_at', now(), 'updated_by_id', w.uid, 'updated_by_email', w.email, 'updated_by_name', w.name);
  end if;
  new := jsonb_populate_record(new, v);
  return new;
end $$;

do $$ declare t text; begin
  foreach t in array array['projects','employees','vendors','vc_master','zm_state','vc_state','centers','center_assignments','sheet_entries'] loop
    execute format('drop trigger if exists stamp_who on %I', t);
    execute format('create trigger stamp_who before insert or update on %I for each row execute function public.stamp_who()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 2. Project details as real columns
-- ---------------------------------------------------------------------------------------------
alter table projects
  add column if not exists official_project_code text,
  add column if not exists exam_spread text,
  add column if not exists candidate_count int,
  add column if not exists shift_count int,
  add column if not exists jammer_installed text,
  add column if not exists id_card_requirement text,
  add column if not exists svc_biometric boolean,
  add column if not exists svc_frisking boolean,
  add column if not exists svc_cso boolean,
  add column if not exists other_service_1 text,
  add column if not exists other_service_2 text,
  add column if not exists other_service_3 text,
  add column if not exists mod_fps_fr boolean,
  add column if not exists mod_iris_fr boolean,
  add column if not exists mod_face_auth boolean,
  add column if not exists mod_biometric_verification boolean,
  add column if not exists mod_ancillary_services boolean,
  add column if not exists mod_palm_fr boolean,
  add column if not exists bio_device_fps boolean,
  add column if not exists bio_device_iris boolean,
  add column if not exists bio_device_palm boolean,
  add column if not exists biometric_location text,
  add column if not exists aadhaar_type text,
  add column if not exists biometric_allotment_ratio numeric,
  add column if not exists fr_hhmd boolean,
  add column if not exists fr_dfmd boolean,
  add column if not exists fr_baggage boolean,
  add column if not exists fr_female_enclosure boolean,
  add column if not exists frisking_allotment_ratio numeric,
  add column if not exists baggage_allotment_ratio numeric;

-- one From and one To column for every shift (1 to 8): exam duration, biometric window, frisking window
do $$ declare i int; k text; begin
  for i in 1..8 loop
    foreach k in array array['exam','bio_window','frisking_window'] loop
      execute format('alter table projects add column if not exists %I time, add column if not exists %I time', k||'_s'||i||'_from', k||'_s'||i||'_to');
    end loop;
  end loop;
end $$;

create or replace function public.safe_num(t text) returns numeric language plpgsql immutable as $$
begin return nullif(trim(t),'')::numeric; exception when others then return null; end $$;
create or replace function public.safe_time(t text) returns time language plpgsql immutable as $$
begin return nullif(trim(t),'')::time; exception when others then return null; end $$;

create or replace function public.projects_cols() returns trigger language plpgsql set search_path = public as $$
declare
  d  jsonb := coalesce(new.details, '{}'::jsonb);
  sv jsonb := case when jsonb_typeof(d->'services')   = 'array' then d->'services'   else '[]'::jsonb end;
  md jsonb := case when jsonb_typeof(d->'modality')   = 'array' then d->'modality'   else '[]'::jsonb end;
  fs jsonb := case when jsonb_typeof(d->'frServices') = 'array' then d->'frServices' else '[]'::jsonb end;
  oth text[]; v jsonb; i int;
begin
  select coalesce(array_agg(x), '{}') into oth from jsonb_array_elements_text(sv) x where x not in ('Biometric','Frisking','CSO');
  v := jsonb_build_object(
    'official_project_code', nullif(d->>'pcode',''), 'exam_spread', nullif(d->>'spread',''),
    'candidate_count', safe_num(d->>'candidates')::int, 'shift_count', safe_num(d->>'shifts')::int,
    'jammer_installed', nullif(d->>'jammer',''), 'id_card_requirement', nullif(d->>'idcard',''),
    'svc_biometric', sv ? 'Biometric', 'svc_frisking', sv ? 'Frisking', 'svc_cso', sv ? 'CSO',
    'other_service_1', oth[1], 'other_service_2', oth[2], 'other_service_3', oth[3],
    'mod_fps_fr', md ? 'FPS + FR', 'mod_iris_fr', md ? 'Iris + FR', 'mod_face_auth', md ? 'Face Auth',
    'mod_biometric_verification', md ? 'Biometric Verification', 'mod_ancillary_services', md ? 'Ancillary Services', 'mod_palm_fr', md ? 'Palm + FR',
    'bio_device_fps', md ? 'FPS + FR', 'bio_device_iris', md ? 'Iris + FR', 'bio_device_palm', md ? 'Palm + FR',
    'biometric_location', nullif(d->>'attLoc',''), 'aadhaar_type', nullif(d->>'aadhaar',''),
    'biometric_allotment_ratio', safe_num(d->>'opRatio'),
    'fr_hhmd', fs ? 'HHMD', 'fr_dfmd', fs ? 'DFMD', 'fr_baggage', fs ? 'Baggage', 'fr_female_enclosure', fs ? 'Female Enclosure',
    'frisking_allotment_ratio', safe_num(d->>'frRatio'), 'baggage_allotment_ratio', safe_num(d->>'bagRatio'));
  for i in 1..8 loop
    v := v || jsonb_build_object(
      'exam_s'||i||'_from',            safe_time(d #>> array['dur',  (i-1)::text, '0']), 'exam_s'||i||'_to',            safe_time(d #>> array['dur',  (i-1)::text, '1']),
      'bio_window_s'||i||'_from',      safe_time(d #>> array['bwin', (i-1)::text, '0']), 'bio_window_s'||i||'_to',      safe_time(d #>> array['bwin', (i-1)::text, '1']),
      'frisking_window_s'||i||'_from', safe_time(d #>> array['fwin', (i-1)::text, '0']), 'frisking_window_s'||i||'_to', safe_time(d #>> array['fwin', (i-1)::text, '1']));
  end loop;
  new := jsonb_populate_record(new, v);
  return new;
end $$;

drop trigger if exists projects_cols on projects;
create trigger projects_cols before insert or update on projects for each row execute function public.projects_cols();

-- Project managers: one row per person per service (no lists inside a single cell)
create table if not exists project_managers(project_code text not null references projects on delete cascade, service text not null,
  pm_id text not null, pm_name text, primary key (project_code, service, pm_id));
alter table project_managers enable row level security;
drop policy if exists read_project_managers on project_managers;
create policy read_project_managers on project_managers for select to authenticated using (app_role() is not null);

create or replace function public.projects_pm_sync() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from project_managers where project_code = new.code;
  insert into project_managers(project_code, service, pm_id, pm_name)
  select new.code, s.key, p.value, (select e.name from employees e where e.id::text = p.value)
  from jsonb_each(case when jsonb_typeof(new.details->'pmBy') = 'object' then new.details->'pmBy' else '{}'::jsonb end) s,
       lateral jsonb_array_elements_text(case when jsonb_typeof(s.value) = 'array' then s.value else '[]'::jsonb end) p(value)
  on conflict do nothing;
  return null;
end $$;
drop trigger if exists projects_pm_sync on projects;
create trigger projects_pm_sync after insert or update on projects for each row execute function public.projects_pm_sync();

-- ---------------------------------------------------------------------------------------------
-- 3. Audit log: add the person's email and name
-- ---------------------------------------------------------------------------------------------
alter table audit_log add column if not exists actor_email text, add column if not exists actor_name text;

create or replace function public.audit() returns trigger language plpgsql security definer set search_path = public as $$
declare w record;
begin
  select * into w from public.who();
  insert into audit_log(actor, actor_email, actor_name, action, table_name, row_key, old_data, new_data)
  values (w.uid, w.email, w.name, tg_op, tg_table_name,
    coalesce(to_jsonb(new)->>'code', to_jsonb(new)->>'center_code', to_jsonb(new)->>'id',
             to_jsonb(old)->>'code', to_jsonb(old)->>'center_code', to_jsonb(old)->>'id'),
    to_jsonb(old), to_jsonb(new));
  return coalesce(new, old);
end $$;

-- fill in the email for rows that were logged before this patch
update audit_log a set actor_email = u.email, actor_name = coalesce(p.name, u.email)
from auth.users u left join profiles p on p.id = u.id
where a.actor = u.id and a.actor_email is null;

-- ---------------------------------------------------------------------------------------------
-- 4. Field-level change log
-- ---------------------------------------------------------------------------------------------
create table if not exists change_log(id bigint generated always as identity primary key, "at" timestamptz not null default now(),
  actor_id uuid, actor_email text, actor_name text, table_name text not null, project_code text, row_key text,
  action text not null, field text, old_value text, new_value text);
create index if not exists change_log_at_idx      on change_log("at" desc);
create index if not exists change_log_project_idx on change_log(project_code, "at" desc);
create index if not exists change_log_row_idx     on change_log(table_name, row_key);
alter table change_log enable row level security;
drop policy if exists admin_change_log on change_log;
create policy admin_change_log on change_log for select to authenticated using (app_role() = 'Super Admin');

-- friendly field names
create table if not exists field_labels(scope text not null, key text not null, label text not null, primary key (scope, key));
alter table field_labels enable row level security;
drop policy if exists read_field_labels on field_labels;
create policy read_field_labels on field_labels for select to authenticated using (true);
insert into field_labels(scope, key, label) values
 ('projects','name','Project Name'),('projects','client','Client Name'),('projects','exam','Exam Name'),('projects','pcode','Project Code'),('projects','spread','Exam Spread'),
 ('projects','candidates','Candidate Count'),('projects','shifts','Shift Count'),('projects','dur','Exam Duration'),('projects','jammer','Jammer Installed'),('projects','idcard','ID Card Requirement'),
 ('projects','modality','Modality'),('projects','bwin','Biometric Window'),('projects','attLoc','Biometric Location'),('projects','aadhaar','Aadhaar / Non Aadhaar'),
 ('projects','opRatio','Biometric Allotment Ratio'),('projects','fwin','Frisking Window'),('projects','frServices','Frisking Service'),('projects','frRatio','Frisking Allotment Ratio'),
 ('projects','bagRatio','Baggage Allotment Ratio'),('projects','pmBy','Project Manager'),('projects','services','Services'),('projects','start','Start Date'),('projects','end','End Date'),('projects','status','Status'),
 ('employees','name','Name'),('employees','role','Role'),('employees','contact','Mobile'),('employees','email','Email'),('employees','status','Status'),('employees','doj','DOJ'),
 ('employees','aadhar_last4','Aadhaar (last 4)'),('employees','vendor_code','Vendor Code'),('employees','photo_link','Photo Drive Link'),
 ('vc_master','holder_name','Account Holder Name'),('vc_master','gst_no','GST No.'),('vc_master','vendor_name','Vendor Name'),('vc_master','zm','ZM'),('vc_master','vm','VM'),('vc_master','service','Service'),('vc_master','status','Status'),
 ('zm_state','status','Status'),('vc_state','status','Status'),
 ('centers','client_code','Client Code'),('centers','state','State'),('centers','city','City'),('centers','name','Center Name'),('centers','address','Center Address'),
 ('centers','shift_candidates','Candidate Count (date and shift wise)'),('centers','vc_code','VC Code'),('centers','zm','ZM Name'),('centers','city_head','City Head'),
 ('centers','contact','Vendor Name-Contact Number'),('centers','stamp','Verification Stamp'),('centers','stand','Stand'),('centers','qm','Queue Manager'),('centers','rem','Remarks'),
 ('centers','neg','Negative Balance'),('centers','gt','Guard Type'),('centers','hhmd','HHMD'),('centers','encl','Enclosure'),('centers','idc','Id Cards'),('centers','jk','Jackets Inno'),('centers','cha','City Head Address'),
 ('center_assignments','rm_id','RM'),('center_assignments','am_id','AM'),('center_assignments','rm_name','RM Name'),('center_assignments','am_code','AM ID'),
 ('center_assignments','ach','ACH Name & No'),('center_assignments','csup','CSUP Name / Number'),('center_assignments','dr','DR Name & No'),
 ('sheet_entries','name','Biometric Operator Name'),('sheet_entries','num','Biometric Operator Number'),('sheet_entries','des','Biometric Designation'),('sheet_entries','exp','Experience'),
 ('sheet_entries','bcs','Biometric Calling Status'),('sheet_entries','app','Has Smartphone/App'),('sheet_entries','mot','Mode of Transport'),('sheet_entries','rt','Reaching Time on Exam'),
 ('sheet_entries','rem','Remarks'),('sheet_entries','aad','Aadhar card No.'),('sheet_entries','aadv','Aadhar Valid / Not Valid'),('sheet_entries','selfie','Selfie Received'),
 ('sheet_entries','aadp','Aadhar Photo'),('sheet_entries','gen','Gender'),('sheet_entries','age','Age'),('sheet_entries','fn','Father Name'),('sheet_entries','dob','Date Of Birth'),
 ('sheet_entries','addr','Address'),('sheet_entries','rate','Manpower Rate'),('sheet_entries','sqa','Seqrview Address'),('sheet_entries','sqn','SeqView Number'),('sheet_entries','sqo','SeqrView Onboard'),
 ('sheet_entries','sqd','SeqrView DOB'),('sheet_entries','sqname','SeqrView Name'),('sheet_entries','newob','New Onboard'),('sheet_entries','tvw','Training Video Watched'),
 ('sheet_entries','tvc','Video Watched Count'),('sheet_entries','tvs','Video Watched Status'),('sheet_entries','fin','Final Status'),('sheet_entries','onb','Onboarded'),
 ('sheet_entries','nonb','New On Boarded'),('sheet_entries','aic','AI Calling'),('sheet_entries','aics','AI Calling Status'),('sheet_entries','rec','Recording URL'),('sheet_entries','dist','Distance'),
 ('sheet_entries','mat','Material Status'),('sheet_entries','rms','RE Mock Status'),('sheet_entries','mdc','Mock Date By Client'),('sheet_entries','mtc','Mock Time By Client'),
 ('sheet_entries','mpname','Mock Person Name'),('sheet_entries','mpn','Mock Person Number'),('sheet_entries','mcc','Mock Calling Confirmation'),('sheet_entries','rtm','Reaching Time on Mock'),
 ('sheet_entries','fm','Final Mock'),('sheet_entries','ma','Mock Attendance'),('sheet_entries','mrp','Mock Report'),('sheet_entries','wifi','WIFI Availability Status'),
 ('sheet_entries','dev','# Device'),('sheet_entries','dd','# Devices Data Download'),('sheet_entries','trd','# Devices Transaction Done'),('sheet_entries','ub','# Unique Bio Device'),
 ('sheet_entries','ua','# Unique Aadhar Transaction'),('sheet_entries','tvr','Training Video Received'),('sheet_entries','boc','# Bio Operator Count'),('sheet_entries','tph','Training Photos Received'),
 ('sheet_entries','mpr','Manpower Reached'),('sheet_entries','eta','ETA'),('sheet_entries','exs','Exit Selfie'),('sheet_entries','exc','Exam Code'),('sheet_entries','usr','Username'),
 ('sheet_entries','at1','Actual Time (First)'),('sheet_entries','at2','Actual Time (Last)'),('sheet_entries','cih','Center Issues Highlighted During exam'),
 ('profiles','role','Login Role'),('profiles','active','Login Active'),('profiles','name','Name')
on conflict (scope, key) do nothing;

create or replace function public.field_label(t text, k text) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select label from field_labels where scope = t and key = k),
                  case when k ~ '^mf[0-9]$' then 'Male:Female Day ' || (substr(k,3)::int + 1)
                       when k ~ '^csrr?[0-9]+$' then 'CSR ' || k
                       else initcap(replace(k,'_',' ')) end)
$$;

-- value to readable text (arrays, per-shift times and objects included)
create or replace function public.fmt_val(v jsonb) returns text language plpgsql immutable as $$
declare r text;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) = 'string' then return v #>> '{}'; end if;
  if jsonb_typeof(v) = 'array' then
    if jsonb_array_length(v) = 0 then return null; end if;
    if jsonb_typeof(v->0) = 'array' then
      select string_agg('S'||ord||' '||coalesce(nullif(e->>0,''),'-')||' to '||coalesce(nullif(e->>1,''),'-'), '; ' order by ord) into r from jsonb_array_elements(v) with ordinality t(e, ord);
    else
      select string_agg(x, ', ') into r from jsonb_array_elements_text(v) x;
    end if;
    return r;
  end if;
  if jsonb_typeof(v) = 'object' then
    select string_agg(key||': '||coalesce(public.fmt_val(value),'-'), '; ') into r from jsonb_each(v) where public.fmt_val(value) is not null;
    return r;
  end if;
  return v #>> '{}';
end $$;

-- the fields worth logging for each table
create or replace function public.flat_row(t text, j jsonb) returns jsonb language plpgsql immutable as $$
declare r jsonb := '{}'; k text; v jsonb;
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

create or replace function public.log_changes() returns trigger language plpgsql security definer set search_path = public as $$
declare w record; o jsonb; n jsonb; r record; pc text; rk text; lbl text;
  ins text := 'insert into change_log(actor_id, actor_email, actor_name, table_name, project_code, row_key, action, field, old_value, new_value) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)';
begin
  select * into w from public.who();
  n := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  o := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  pc := coalesce(n->>'project_code', o->>'project_code', case when tg_table_name = 'projects' then coalesce(n->>'code', o->>'code') end);
  rk := case tg_table_name
          when 'sheet_entries'   then coalesce(n->>'sheet', o->>'sheet') || ' ' || coalesce(n->>'row_key', o->>'row_key')
          when 'zm_state'        then coalesce(n->>'state', o->>'state') || ' / ' || coalesce(n->>'zm_name', o->>'zm_name')
          when 'vc_state'        then coalesce(n->>'state', o->>'state') || ' / ' || coalesce(n->>'vc_code', o->>'vc_code')
          when 'project_vendors' then coalesce(n->>'project_code', o->>'project_code') || ' / ' || coalesce(n->>'vendor_code', o->>'vendor_code')
          when 'centers'         then coalesce(n->>'center_code', o->>'center_code') || ' (' || coalesce(n->>'service', o->>'service') || ')'
          when 'center_assignments' then coalesce(n->>'center_code', o->>'center_code')
          when 'employees'       then coalesce(n->>'id', o->>'id') || ' ' || coalesce(n->>'name', o->>'name')
          when 'profiles'        then coalesce(n->>'name', o->>'name')
          else coalesce(n->>'code', o->>'code', n->>'id', o->>'id') end;

  if tg_op = 'INSERT' then
    if tg_table_name = 'centers' then
      execute ins using w.uid, w.email, w.name, tg_table_name, pc, rk, 'created', null::text, null::text, null::text;
    else
      for r in select key as f, value as v from jsonb_each(public.flat_row(tg_table_name, n)) where coalesce(public.fmt_val(value),'') <> '' loop
        execute ins using w.uid, w.email, w.name, tg_table_name, pc, rk, 'added', public.field_label(tg_table_name, r.f), null::text, public.fmt_val(r.v);
      end loop;
    end if;
  elsif tg_op = 'DELETE' then
    execute ins using w.uid, w.email, w.name, tg_table_name, pc, rk, 'deleted', null::text, null::text, null::text;
  else
    for r in select coalesce(a.key, b.key) as f, a.value as ov, b.value as nv
             from jsonb_each(public.flat_row(tg_table_name, o)) a full join jsonb_each(public.flat_row(tg_table_name, n)) b on a.key = b.key
             where coalesce(public.fmt_val(a.value),'') <> coalesce(public.fmt_val(b.value),'') loop
      execute ins using w.uid, w.email, w.name, tg_table_name, pc, rk, 'modified', public.field_label(tg_table_name, r.f), public.fmt_val(r.ov), public.fmt_val(r.nv);
    end loop;
  end if;
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['projects','employees','vendors','vc_master','zm_state','vc_state','centers','center_assignments','sheet_entries','project_vendors','profiles'] loop
    execute format('drop trigger if exists log_changes on %I', t);
    execute format('create trigger log_changes after insert or update or delete on %I for each row execute function public.log_changes()', t);
  end loop;
end $$;

-- readable views (Admin only, because they follow the change_log permissions)
create or replace view activity_log with (security_invoker = true) as
select c.id, c."at" as at_utc, (c."at" at time zone 'Asia/Kolkata') as at_ist,
       coalesce(c.actor_name, c.actor_email, 'system') as by_name, coalesce(c.actor_email, 'system') as by_email,
       c.table_name, c.project_code, c.row_key, c.action, c.field, c.old_value, c.new_value,
       coalesce(c.actor_name, c.actor_email, 'system')
         || case when c.actor_email is not null and c.actor_name is distinct from c.actor_email then ' (' || c.actor_email || ')' else '' end
         || ' ' || c.action || ' ' || coalesce(c.field, c.table_name) || ' [' || c.table_name || ' ' || coalesce(c.row_key,'') || ']'
         || ' on ' || to_char(c."at" at time zone 'Asia/Kolkata', 'DD-Mon-YYYY HH24:MI') || ' IST' as message,
       case when c.action in ('modified','added') then coalesce(c.old_value,'(blank)') || ' -> ' || coalesce(c.new_value,'(blank)') end as change
from change_log c;

-- two lines per change: the sentence, then the previous -> current value on the next row
create or replace view activity_feed with (security_invoker = true) as
select id, 1 as line, at_utc, message as text from activity_log
union all
select id, 2, at_utc, '        ' || change from activity_log where change is not null;

grant select on activity_log, activity_feed to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Fill the new columns for projects that already exist (does not count as an edit)
-- ---------------------------------------------------------------------------------------------
alter table projects disable trigger stamp_who;
alter table projects disable trigger log_changes;
alter table projects disable trigger audit_projects;
update projects set details = details;
-- who created / last changed each existing project, taken from the audit log
update projects p set created_by_id = a.actor, created_by_email = a.actor_email, created_by_name = a.actor_name
from (select distinct on (row_key) row_key, actor, actor_email, actor_name from audit_log where table_name = 'projects' order by row_key, at asc) a
where a.row_key = p.code and p.created_by_email is null;
update projects p set updated_by_id = a.actor, updated_by_email = a.actor_email, updated_by_name = a.actor_name, updated_at = coalesce(p.updated_at, a.at)
from (select distinct on (row_key) row_key, actor, actor_email, actor_name, at from audit_log where table_name = 'projects' order by row_key, at desc) a
where a.row_key = p.code and p.updated_by_email is null;
alter table projects enable trigger stamp_who;
alter table projects enable trigger log_changes;
alter table projects enable trigger audit_projects;

-- ==================== [004] 004_roles.sql ====================
-- ExcellCore 004: the six roles, and what each can see and change.
--   Super Admin      Complete CRM
--   Admin            MIS-team tasks: create / edit projects, upload Bio / Frisking / CSO center lists, master data
--   Project Manager  Assigned projects only
--   RM               Assigned projects and assigned centers only
--   AM               AM / Sr AM: assigned projects and assigned centers only
--   Vendor Manager   Vendor and manpower allocation
--
-- Run AFTER 001, 002 and 003. Safe to run again.
-- Existing users are converted ONCE:  Admin -> Super Admin,  MIS -> Admin,  Operations -> Project Manager,  Vendor -> Vendor Manager.
-- Deploy the new website right after running this (the old website does not know the new role names).

-- 1. Roles ------------------------------------------------------------------
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'profiles_role_check' and conrelid = 'public.profiles'::regclass
             and pg_get_constraintdef(oid) like '%MIS%') then
    alter table profiles drop constraint profiles_role_check;
    update profiles set role = case role when 'Admin' then 'Super Admin' when 'MIS' then 'Admin'
                                          when 'Operations' then 'Project Manager' when 'Vendor' then 'Vendor Manager' end;
    alter table profiles add constraint profiles_role_check
      check (role in ('Super Admin','Admin','Project Manager','RM','AM','Vendor Manager'));
  elsif not exists (select 1 from pg_constraint where conname = 'profiles_role_check' and conrelid = 'public.profiles'::regclass) then
    alter table profiles add constraint profiles_role_check
      check (role in ('Super Admin','Admin','Project Manager','RM','AM','Vendor Manager'));
  end if;
end $$;

-- Link a login to an employee row. Used to find "my" projects and centers.
-- If left empty, the login email is matched to employees.email automatically.
alter table profiles add column if not exists employee_id text;   -- plain text on purpose: matches employees.id without needing it to be unique
alter table profiles add column if not exists email text;
update profiles p set email = u.email from auth.users u where u.id = p.id and p.email is null;

-- New sign-ins start as AM: they see only centers assigned to them (none until an assignment exists).
create or replace function public.new_profile() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, name, role, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email), 'AM', new.email) on conflict do nothing;
  return new;
end $$;

-- 2. Helpers ----------------------------------------------------------------
create or replace function public.my_employee_id() returns text language sql stable security definer set search_path = public as $$
  select coalesce((select employee_id::text from profiles where id = auth.uid()),
                  (select e.id::text from employees e where lower(e.email) = lower(auth.jwt()->>'email') order by e.id limit 1)) $$;

-- Project Manager: projects where they are a PM.  RM / AM: projects where they hold at least one center.
create or replace function public.can_scope_project(pc text) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Vendor Manager') then true
    when app_role() = 'Project Manager' then exists (select 1 from projects p where p.code = pc and my_employee_id() = any (p.pm_ids::text[]))
    when app_role() in ('RM','AM') then exists (select 1 from center_assignments a where a.project_code = pc and my_employee_id() in (a.rm_id::text, a.am_id::text))
    else false end $$;

-- RM / AM: only the centers assigned to them.  Project Manager: every center of their projects.
create or replace function public.can_scope_center(pc text, cc text) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Vendor Manager') then true
    when app_role() = 'Project Manager' then can_scope_project(pc)
    when app_role() in ('RM','AM') then exists (select 1 from center_assignments a where a.project_code = pc and a.center_code = cc and my_employee_id() in (a.rm_id::text, a.am_id::text))
    else false end $$;

-- Sheet rows are keyed "<center code>|day|n" for center level sheets.
create or replace function public.can_scope_sheet(pc text, rk text) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Vendor Manager') then true
    when app_role() = 'Project Manager' then can_scope_project(pc)
    when app_role() in ('RM','AM') then can_scope_project(pc) and (
         not exists (select 1 from centers c where c.project_code = pc and c.center_code = split_part(rk, '|', 1))
         or can_scope_center(pc, split_part(rk, '|', 1)))
    else false end $$;

-- 3. Policies: drop every old one on these tables, then create the new set ---
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' and tablename in
    ('projects','employees','vendors','project_vendors','vc_master','zm_state','vc_state','centers','center_assignments',
     'calling_log','sheet_entries','app_blobs','profiles','audit_log','change_log','project_managers','field_labels')
  loop execute format('drop policy %I on public.%I', r.policyname, r.tablename); end loop;
end $$;

create or replace function public._pol(t text, sel text, wr text) returns void language plpgsql as $$
begin
  execute format('create policy %I on public.%I for select to authenticated using (%s)', 'sel_' || t, t, sel);
  if wr is not null then
    execute format('create policy %I on public.%I for insert to authenticated with check (%s)', 'ins_' || t, t, wr);
    execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', 'upd_' || t, t, wr, wr);
    execute format('create policy %I on public.%I for delete to authenticated using (%s)', 'del_' || t, t, wr);
  end if;
end $$;

-- Projects: everyone sees only what their role allows; Super Admin and Admin create and edit.
select _pol('projects', 'can_scope_project(code)', $q$ app_role() in ('Super Admin','Admin') $q$);

-- Center data follows the same scope
select _pol('centers', 'can_scope_center(project_code, center_code)', $q$ app_role() in ('Super Admin','Admin','Vendor Manager') $q$);
select _pol('center_assignments', 'can_scope_center(project_code, center_code)',
  $q$ app_role() in ('Super Admin','Admin','Project Manager','RM','AM') and can_scope_center(project_code, center_code) $q$);
select _pol('sheet_entries', 'can_scope_sheet(project_code, row_key)', $q$ can_scope_sheet(project_code, row_key) $q$);

-- Calling log is append only
select _pol('calling_log', 'can_scope_center(project_code, center_code)', null);
create policy ins_calling_log on calling_log for insert to authenticated
  with check (app_role() in ('Super Admin','Admin','Project Manager','RM','AM') and can_scope_center(project_code, center_code) and called_by = auth.uid());

-- Reference data: every signed-in role can read; who can change it differs
select _pol('employees',  'app_role() is not null', $q$ app_role() in ('Super Admin','Admin') $q$);
select _pol('vendors',    'app_role() is not null', $q$ app_role() in ('Super Admin','Admin','Vendor Manager') $q$);
select _pol('project_vendors', 'app_role() is not null', $q$ app_role() in ('Super Admin','Admin','Vendor Manager') $q$);
select _pol('vc_master',  'app_role() is not null', $q$ app_role() in ('Super Admin','Admin') $q$);
select _pol('zm_state',   'app_role() is not null', $q$ app_role() in ('Super Admin','Admin') $q$);
select _pol('vc_state',   'app_role() is not null', $q$ app_role() in ('Super Admin','Admin') $q$);
select _pol('app_blobs',  'app_role() is not null', 'app_role() is not null');
select _pol('project_managers', 'app_role() is not null', null);

-- Users and logs: Super Admin only
select _pol('profiles',   $q$ id = auth.uid() or app_role() = 'Super Admin' $q$, $q$ app_role() = 'Super Admin' $q$);
select _pol('audit_log',  $q$ app_role() = 'Super Admin' $q$, null);
select _pol('change_log', $q$ app_role() = 'Super Admin' $q$, null);
select _pol('field_labels', 'true', null);

drop function public._pol(text, text, text);

-- First Super Admin (if you have none yet):
--   update profiles set role = 'Super Admin' where id = (select id from auth.users where email = 'you@innovatiview.in');
-- Make someone a Project Manager / RM / AM and link them to their employee row:
--   update profiles set role = 'RM', employee_id = 'E-003' where email = 'name@innovatiview.in';

-- ==================== [005] 005_cleanup_service_fields.sql ====================
-- ExcellCore 005: remove fields that do not belong to a project's services.
-- Example: a Biometric-only project that still carries Frisking window / ratio values.
-- The website now does this automatically on every save and bulk upload; this fixes projects saved earlier.
-- Safe to run more than once.

-- 0. Fix for databases where employees.id is a uuid: compare as text (the original version failed with "uuid = text").
--    This also stops project saves from failing when a project has Project Managers.
create or replace function public.projects_pm_sync() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from project_managers where project_code = new.code;
  insert into project_managers(project_code, service, pm_id, pm_name)
  select new.code, s.key, p.value, (select e.name from employees e where e.id::text = p.value)
  from jsonb_each(case when jsonb_typeof(new.details->'pmBy') = 'object' then new.details->'pmBy' else '{}'::jsonb end) s,
       lateral jsonb_array_elements_text(case when jsonb_typeof(s.value) = 'array' then s.value else '[]'::jsonb end) p(value)
  on conflict do nothing;
  return null;
end $$;

alter table projects disable trigger stamp_who;
alter table projects disable trigger log_changes;
alter table projects disable trigger audit_projects;

update projects set details = details - 'fwin' - 'frServices' - 'frRatio' - 'bagRatio'
  where not ('Frisking' = any (services)) and details ?| array['fwin','frServices','frRatio','bagRatio'];

update projects set details = details - 'modality' - 'bioDev' - 'bwin' - 'attLoc' - 'aadhaar' - 'opRatio'
  where not ('Biometric' = any (services)) and details ?| array['modality','bioDev','bwin','attLoc','aadhaar','opRatio'];

update projects set details = details - 'csoNote'
  where not ('CSO' = any (services)) and details ? 'csoNote';

update projects set details = details - 'bagRatio'
  where details ? 'bagRatio' and not coalesce(details->'frServices', '[]'::jsonb) ? 'Baggage';

alter table projects enable trigger stamp_who;
alter table projects enable trigger log_changes;
alter table projects enable trigger audit_projects;

-- What is left: projects whose services list and filled-in fields now agree
select code, services, details ?| array['fwin','frServices','frRatio'] as has_frisking_fields,
       details ?| array['modality','bwin','opRatio'] as has_biometric_fields from projects order by code;

-- ==================== [006] 006_indexes.sql ====================
-- ExcellCore 006: speeds up the RM / AM / Project Manager scope checks. Safe to run more than once.
create index if not exists ca_project_center_idx on center_assignments(project_code, center_code);
create index if not exists ca_rm_idx on center_assignments(rm_id);
create index if not exists ca_am_idx on center_assignments(am_id);
create index if not exists centers_project_center_idx on centers(project_code, center_code);
create index if not exists sheet_entries_project_idx on sheet_entries(project_code);

-- ==================== [007] 007_pm_service_scope.sql ====================
-- ExcellCore 007: a Project Manager works only on the services they are PM for.
-- Safe to run more than once. Run after 004.
-- If a project has no per-service PM rows yet, the PM keeps project-level access (re-save the project to fill them).
create or replace function public.can_scope_center(pc text, cc text) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Vendor Manager') then true
    when app_role() = 'Project Manager' then can_scope_project(pc) and (
         not exists (select 1 from project_managers m where m.project_code = pc)
         or exists (select 1 from centers c join project_managers m on m.project_code = c.project_code and m.service = c.service
                    where c.project_code = pc and c.center_code = cc and m.pm_id = my_employee_id())
         or not exists (select 1 from centers c where c.project_code = pc and c.center_code = cc))
    when app_role() in ('RM','AM') then exists (select 1 from center_assignments a where a.project_code = pc and a.center_code = cc and my_employee_id() in (a.rm_id::text, a.am_id::text))
    else false end $$;

create or replace function public.can_scope_sheet(pc text, rk text) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when app_role() in ('Super Admin','Admin','Vendor Manager') then true
    when app_role() in ('Project Manager','RM','AM') then can_scope_project(pc) and (
         not exists (select 1 from centers c where c.project_code = pc and c.center_code = split_part(rk, '|', 1))
         or can_scope_center(pc, split_part(rk, '|', 1)))
    else false end $$;

notify pgrst, 'reload schema';

-- ==================== [008] 008_allow_both_domains.sql ====================
-- ExcellCore 008: allow Google sign-in from both @innovatiview.in and @innovatiview.com
create or replace function public.only_innovatiview() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if lower(split_part(new.email, '@', 2)) not in ('innovatiview.in', 'innovatiview.com') then
    raise exception 'Only Innovatiview accounts are allowed';
  end if;
  return new;
end $$;
drop trigger if exists only_innovatiview on auth.users;
create trigger only_innovatiview before insert on auth.users for each row execute function public.only_innovatiview();

-- ==================== [010] 010_sheet_tables.sql ====================
-- ExcellCore 010: every calling sheet gets its own table.
--   * One table per sheet; all services (Biometric, Frisking, CSO) share it.
--   * The primary key starts with project_code (the service's official Project Code), then service, then the row identity.
--   * project_id keeps the link to the project; project_code is kept in step with the project automatically.
--   * Every cell change is written to change_log (who, when, old and new value) by the existing log_changes trigger.
-- Run after 001-008. Safe to run more than once. The old sheet_entries table is left untouched as a backup.

-- Project Codes as real columns, one per service
alter table projects add column if not exists project_code_biometric text, add column if not exists project_code_frisking text, add column if not exists project_code_cso text;
create or replace function public.projects_pcodes_cols() returns trigger language plpgsql set search_path = public as $$
declare pc jsonb := coalesce(new.details->'pcodes', '{}'::jsonb);
begin
  new.project_code_biometric := nullif(pc->>'Biometric', '');
  new.project_code_frisking  := nullif(pc->>'Frisking', '');
  new.project_code_cso       := nullif(pc->>'CSO', '');
  new.official_project_code  := coalesce(new.project_code_biometric, new.project_code_frisking, new.project_code_cso, new.official_project_code);
  return new;
end $$;
drop trigger if exists projects_pcodes_cols on projects;
create trigger projects_pcodes_cols before insert or update on projects for each row execute function public.projects_pcodes_cols();
-- fill the new columns for existing projects (without touching who last edited them)
alter table projects disable trigger stamp_who;
alter table projects disable trigger log_changes;
update projects set details = details;
alter table projects enable trigger stamp_who;
alter table projects enable trigger log_changes;

-- The Project Code of a service. Projects without one yet fall back to the internal id so nothing is lost.
create or replace function public.svc_pcode(pid text, svc text) returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(p.details->'pcodes'->>svc, ''), nullif(p.details->>'pcode', ''), p.code) from projects p where p.code = pid $$;
create or replace function public.sheet_pcode() returns trigger language plpgsql as $$
begin new.project_code := coalesce(public.svc_pcode(new.project_id, new.service), new.project_code); return new; end $$;

-- Keep the sheet rows in step when a Project Code is edited
create or replace function public.projects_pcode_propagate() returns trigger language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if coalesce(old.details->'pcodes', '{}'::jsonb) is distinct from coalesce(new.details->'pcodes', '{}'::jsonb) or old.details->>'pcode' is distinct from new.details->>'pcode' then
    foreach t in array array['operator_calling', 'mock_calling', 'tv_data_download_calling', 'exam_day_calling', 'guard_list', 'op_list'] loop
      execute format('update public.%I set project_code = public.svc_pcode(project_id, service) where project_id = $1', t) using new.code;
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists projects_pcode_propagate on projects;
create trigger projects_pcode_propagate after update on projects for each row execute function public.projects_pcode_propagate();

-- Tables
-- Operator Calling
create table if not exists public.operator_calling (
  project_code text not null,                               -- the service's official Project Code
  project_id text not null references public.projects(code) on delete cascade on update cascade,
  service text not null,
  center_code text not null,
  exam_date date not null,
  op_no int not null,
  "distance" text,
  "ai_calling_status" text,
  "recording_url" text,
  "seqrview_status" text,
  "seqrview_onboarded_on" text,
  "biometric_designation" text,
  "experience" text,
  "biometric_operator_name" text,
  "biometric_operator_number" text,
  "biometric_calling_status" text,
  "biometric_has_smartphone_app" text,
  "mode_of_transport" text,
  "reaching_time_on_exam" text,
  "remarks" text,
  "aadhar_card_no" text,
  "aadhar_card_no_valid_not_valid" text,
  "selfie_received" text,
  "aadhar_photo" text,
  "gender" text,
  "age" text,
  "father_name" text,
  "date_of_birth" text,
  "address" text,
  "manpower_rate" text,
  "seqrview_address" text,
  "seqview_number" text,
  "seqrview_onboard" text,
  "seqrview_dob" text,
  "seqrview_name" text,
  "new_onboard" text,
  "training_video_watched" text,
  "video_watched_count" text,
  "video_watched_status" text,
  "final_status" text,
  "onboarded" text,
  "new_on_boarded" text,
  "ai_calling" text,
  "project_code_calc" text,
  "op" text,
  "client_code" text,
  "center_code_calc" text,
  "center_name" text,
  "city_calc" text,
  "state_calc" text,
  "rm_name" text,
  "am_id" text,
  "am_name" text,
  "vendor_name" text,
  "zm_name" text,
  "ach_name_no" text,
  "total_shift" text,
  "exam_date_calc" text,
  "key" text,
  extra jsonb not null default '{}',                      -- typed-in values that have no column of their own
  extra_calc jsonb not null default '{}',                 -- calculated values that depend on the dates
  created_at timestamptz not null default now(), created_by_id uuid, created_by_email text, created_by_name text,
  updated_at timestamptz not null default now(), updated_by_id uuid, updated_by_email text, updated_by_name text,
  primary key (project_code, service, center_code, exam_date, op_no)
);
create index if not exists operator_calling_project_idx on public.operator_calling(project_id, service);
alter table public.operator_calling add column if not exists extra_calc jsonb not null default '{}';
alter table public.operator_calling add column if not exists "distance" text;
alter table public.operator_calling add column if not exists "ai_calling_status" text;
alter table public.operator_calling add column if not exists "recording_url" text;
alter table public.operator_calling add column if not exists "seqrview_status" text;
alter table public.operator_calling add column if not exists "seqrview_onboarded_on" text;
alter table public.operator_calling add column if not exists "biometric_designation" text;
alter table public.operator_calling add column if not exists "experience" text;
alter table public.operator_calling add column if not exists "biometric_operator_name" text;
alter table public.operator_calling add column if not exists "biometric_operator_number" text;
alter table public.operator_calling add column if not exists "biometric_calling_status" text;
alter table public.operator_calling add column if not exists "biometric_has_smartphone_app" text;
alter table public.operator_calling add column if not exists "mode_of_transport" text;
alter table public.operator_calling add column if not exists "reaching_time_on_exam" text;
alter table public.operator_calling add column if not exists "remarks" text;
alter table public.operator_calling add column if not exists "aadhar_card_no" text;
alter table public.operator_calling add column if not exists "aadhar_card_no_valid_not_valid" text;
alter table public.operator_calling add column if not exists "selfie_received" text;
alter table public.operator_calling add column if not exists "aadhar_photo" text;
alter table public.operator_calling add column if not exists "gender" text;
alter table public.operator_calling add column if not exists "age" text;
alter table public.operator_calling add column if not exists "father_name" text;
alter table public.operator_calling add column if not exists "date_of_birth" text;
alter table public.operator_calling add column if not exists "address" text;
alter table public.operator_calling add column if not exists "manpower_rate" text;
alter table public.operator_calling add column if not exists "seqrview_address" text;
alter table public.operator_calling add column if not exists "seqview_number" text;
alter table public.operator_calling add column if not exists "seqrview_onboard" text;
alter table public.operator_calling add column if not exists "seqrview_dob" text;
alter table public.operator_calling add column if not exists "seqrview_name" text;
alter table public.operator_calling add column if not exists "new_onboard" text;
alter table public.operator_calling add column if not exists "training_video_watched" text;
alter table public.operator_calling add column if not exists "video_watched_count" text;
alter table public.operator_calling add column if not exists "video_watched_status" text;
alter table public.operator_calling add column if not exists "final_status" text;
alter table public.operator_calling add column if not exists "onboarded" text;
alter table public.operator_calling add column if not exists "new_on_boarded" text;
alter table public.operator_calling add column if not exists "ai_calling" text;
alter table public.operator_calling add column if not exists "project_code_calc" text;
alter table public.operator_calling add column if not exists "op" text;
alter table public.operator_calling add column if not exists "client_code" text;
alter table public.operator_calling add column if not exists "center_code_calc" text;
alter table public.operator_calling add column if not exists "center_name" text;
alter table public.operator_calling add column if not exists "city_calc" text;
alter table public.operator_calling add column if not exists "state_calc" text;
alter table public.operator_calling add column if not exists "rm_name" text;
alter table public.operator_calling add column if not exists "am_id" text;
alter table public.operator_calling add column if not exists "am_name" text;
alter table public.operator_calling add column if not exists "vendor_name" text;
alter table public.operator_calling add column if not exists "zm_name" text;
alter table public.operator_calling add column if not exists "ach_name_no" text;
alter table public.operator_calling add column if not exists "total_shift" text;
alter table public.operator_calling add column if not exists "exam_date_calc" text;
alter table public.operator_calling add column if not exists "key" text;

-- Mock Calling
create table if not exists public.mock_calling (
  project_code text not null,                               -- the service's official Project Code
  project_id text not null references public.projects(code) on delete cascade on update cascade,
  service text not null,
  center_code text not null,
  "material_status" text,
  "re_mock_status" text,
  "mock_date_by_client" text,
  "mock_time_by_client" text,
  "mock_person_name" text,
  "mock_person_number" text,
  "mock_calling_confirmation" text,
  "reaching_time_on_mock" text,
  "remarks" text,
  "fri_vendor" text,
  "ops_view_selfie_upload" text,
  "ops_view_mock_report" text,
  "final_mock" text,
  "mock_attendance" text,
  "mock_report" text,
  "biometric_counter_location_identify" text,
  "location_photo_received" text,
  "wifi_availability_status" text,
  "center_issues" text,
  "remarks_for_center_issues" text,
  "mock_confirmed_from_csup_observer" text,
  "mock_confirmation_remarks" text,
  "remarks_if_any" text,
  "sent_ms1" text,
  "received_mr1" text,
  "sent_ms2" text,
  "received_mr2" text,
  "sent_ms3" text,
  "received_mr3" text,
  "sent_ms4" text,
  "received_mr4" text,
  "sent_ms5" text,
  "received_mr5" text,
  "sent_ms6" text,
  "received_mr6" text,
  "sent_ms7" text,
  "received_mr7" text,
  "sent_ms8" text,
  "received_mr8" text,
  "sent_ms9" text,
  "received_mr9" text,
  "sent_ms10" text,
  "received_mr10" text,
  "sent_ms11" text,
  "received_mr11" text,
  "sent_ms12" text,
  "received_mr12" text,
  "fri_rm" text,
  "fri_material_status" text,
  "cso_vendor" text,
  "cso_rm" text,
  "distance" text,
  "faq_count" text,
  "remock_status" text,
  "project_code_calc" text,
  "client_code" text,
  "center_code_calc" text,
  "center_name" text,
  "city_calc" text,
  "state_calc" text,
  "rm_name" text,
  "am_id" text,
  "am_name" text,
  "vendor_name" text,
  "vm_name" text,
  "ach_name_no" text,
  "csup_name_number" text,
  "dr_name_no" text,
  "total_opr" text,
  "vc_name" text,
  "supervisor_name_no" text,
  "exam_date_calc" text,
  "exam_dates" text,
  extra jsonb not null default '{}',                      -- typed-in values that have no column of their own
  extra_calc jsonb not null default '{}',                 -- calculated values that depend on the dates
  created_at timestamptz not null default now(), created_by_id uuid, created_by_email text, created_by_name text,
  updated_at timestamptz not null default now(), updated_by_id uuid, updated_by_email text, updated_by_name text,
  primary key (project_code, service, center_code)
);
create index if not exists mock_calling_project_idx on public.mock_calling(project_id, service);
alter table public.mock_calling add column if not exists extra_calc jsonb not null default '{}';
alter table public.mock_calling add column if not exists "material_status" text;
alter table public.mock_calling add column if not exists "re_mock_status" text;
alter table public.mock_calling add column if not exists "mock_date_by_client" text;
alter table public.mock_calling add column if not exists "mock_time_by_client" text;
alter table public.mock_calling add column if not exists "mock_person_name" text;
alter table public.mock_calling add column if not exists "mock_person_number" text;
alter table public.mock_calling add column if not exists "mock_calling_confirmation" text;
alter table public.mock_calling add column if not exists "reaching_time_on_mock" text;
alter table public.mock_calling add column if not exists "remarks" text;
alter table public.mock_calling add column if not exists "fri_vendor" text;
alter table public.mock_calling add column if not exists "ops_view_selfie_upload" text;
alter table public.mock_calling add column if not exists "ops_view_mock_report" text;
alter table public.mock_calling add column if not exists "final_mock" text;
alter table public.mock_calling add column if not exists "mock_attendance" text;
alter table public.mock_calling add column if not exists "mock_report" text;
alter table public.mock_calling add column if not exists "biometric_counter_location_identify" text;
alter table public.mock_calling add column if not exists "location_photo_received" text;
alter table public.mock_calling add column if not exists "wifi_availability_status" text;
alter table public.mock_calling add column if not exists "center_issues" text;
alter table public.mock_calling add column if not exists "remarks_for_center_issues" text;
alter table public.mock_calling add column if not exists "mock_confirmed_from_csup_observer" text;
alter table public.mock_calling add column if not exists "mock_confirmation_remarks" text;
alter table public.mock_calling add column if not exists "remarks_if_any" text;
alter table public.mock_calling add column if not exists "sent_ms1" text;
alter table public.mock_calling add column if not exists "received_mr1" text;
alter table public.mock_calling add column if not exists "sent_ms2" text;
alter table public.mock_calling add column if not exists "received_mr2" text;
alter table public.mock_calling add column if not exists "sent_ms3" text;
alter table public.mock_calling add column if not exists "received_mr3" text;
alter table public.mock_calling add column if not exists "sent_ms4" text;
alter table public.mock_calling add column if not exists "received_mr4" text;
alter table public.mock_calling add column if not exists "sent_ms5" text;
alter table public.mock_calling add column if not exists "received_mr5" text;
alter table public.mock_calling add column if not exists "sent_ms6" text;
alter table public.mock_calling add column if not exists "received_mr6" text;
alter table public.mock_calling add column if not exists "sent_ms7" text;
alter table public.mock_calling add column if not exists "received_mr7" text;
alter table public.mock_calling add column if not exists "sent_ms8" text;
alter table public.mock_calling add column if not exists "received_mr8" text;
alter table public.mock_calling add column if not exists "sent_ms9" text;
alter table public.mock_calling add column if not exists "received_mr9" text;
alter table public.mock_calling add column if not exists "sent_ms10" text;
alter table public.mock_calling add column if not exists "received_mr10" text;
alter table public.mock_calling add column if not exists "sent_ms11" text;
alter table public.mock_calling add column if not exists "received_mr11" text;
alter table public.mock_calling add column if not exists "sent_ms12" text;
alter table public.mock_calling add column if not exists "received_mr12" text;
alter table public.mock_calling add column if not exists "fri_rm" text;
alter table public.mock_calling add column if not exists "fri_material_status" text;
alter table public.mock_calling add column if not exists "cso_vendor" text;
alter table public.mock_calling add column if not exists "cso_rm" text;
alter table public.mock_calling add column if not exists "distance" text;
alter table public.mock_calling add column if not exists "faq_count" text;
alter table public.mock_calling add column if not exists "remock_status" text;
alter table public.mock_calling add column if not exists "project_code_calc" text;
alter table public.mock_calling add column if not exists "client_code" text;
alter table public.mock_calling add column if not exists "center_code_calc" text;
alter table public.mock_calling add column if not exists "center_name" text;
alter table public.mock_calling add column if not exists "city_calc" text;
alter table public.mock_calling add column if not exists "state_calc" text;
alter table public.mock_calling add column if not exists "rm_name" text;
alter table public.mock_calling add column if not exists "am_id" text;
alter table public.mock_calling add column if not exists "am_name" text;
alter table public.mock_calling add column if not exists "vendor_name" text;
alter table public.mock_calling add column if not exists "vm_name" text;
alter table public.mock_calling add column if not exists "ach_name_no" text;
alter table public.mock_calling add column if not exists "csup_name_number" text;
alter table public.mock_calling add column if not exists "dr_name_no" text;
alter table public.mock_calling add column if not exists "total_opr" text;
alter table public.mock_calling add column if not exists "vc_name" text;
alter table public.mock_calling add column if not exists "supervisor_name_no" text;
alter table public.mock_calling add column if not exists "exam_date_calc" text;
alter table public.mock_calling add column if not exists "exam_dates" text;

-- TV Data Download Calling
create table if not exists public.tv_data_download_calling (
  project_code text not null,                               -- the service's official Project Code
  project_id text not null references public.projects(code) on delete cascade on update cascade,
  service text not null,
  center_code text not null,
  "device_distribution_status_validation_by_sup" text,
  "ddd_remarks_time_shared_by_op" text,
  "device_person_name_no" text,
  "id_received" text,
  "jacket_received" text,
  "hollogram_received" text,
  "startek_device" text,
  "authority_letter_received" text,
  "device" text,
  "devices_data_download" text,
  "devices_transaction_done" text,
  "unique_bio_device" text,
  "unique_aadhar_transaction" text,
  "training_video_received" text,
  "bio_operator_count" text,
  "training_photos_received" text,
  "project_code_calc" text,
  "client_code" text,
  "center_code_calc" text,
  "center_name" text,
  "city_calc" text,
  "state_calc" text,
  "rm_name" text,
  "am_id" text,
  "am_name" text,
  "vendor_name" text,
  "vm_name" text,
  "ach_name_no" text,
  "csup_name_number" text,
  "total_operator" text,
  "supervisor_name_no" text,
  "exam_date_calc" text,
  "exam_dates" text,
  "pending_data_download_devices" text,
  "dd_less_than_op" text,
  "devices_transaction_pending" text,
  "pending_transation_less_then_op" text,
  "uniless_than_op_unique_device" text,
  extra jsonb not null default '{}',                      -- typed-in values that have no column of their own
  extra_calc jsonb not null default '{}',                 -- calculated values that depend on the dates
  created_at timestamptz not null default now(), created_by_id uuid, created_by_email text, created_by_name text,
  updated_at timestamptz not null default now(), updated_by_id uuid, updated_by_email text, updated_by_name text,
  primary key (project_code, service, center_code)
);
create index if not exists tv_data_download_calling_project_idx on public.tv_data_download_calling(project_id, service);
alter table public.tv_data_download_calling add column if not exists extra_calc jsonb not null default '{}';
alter table public.tv_data_download_calling add column if not exists "device_distribution_status_validation_by_sup" text;
alter table public.tv_data_download_calling add column if not exists "ddd_remarks_time_shared_by_op" text;
alter table public.tv_data_download_calling add column if not exists "device_person_name_no" text;
alter table public.tv_data_download_calling add column if not exists "id_received" text;
alter table public.tv_data_download_calling add column if not exists "jacket_received" text;
alter table public.tv_data_download_calling add column if not exists "hollogram_received" text;
alter table public.tv_data_download_calling add column if not exists "startek_device" text;
alter table public.tv_data_download_calling add column if not exists "authority_letter_received" text;
alter table public.tv_data_download_calling add column if not exists "device" text;
alter table public.tv_data_download_calling add column if not exists "devices_data_download" text;
alter table public.tv_data_download_calling add column if not exists "devices_transaction_done" text;
alter table public.tv_data_download_calling add column if not exists "unique_bio_device" text;
alter table public.tv_data_download_calling add column if not exists "unique_aadhar_transaction" text;
alter table public.tv_data_download_calling add column if not exists "training_video_received" text;
alter table public.tv_data_download_calling add column if not exists "bio_operator_count" text;
alter table public.tv_data_download_calling add column if not exists "training_photos_received" text;
alter table public.tv_data_download_calling add column if not exists "project_code_calc" text;
alter table public.tv_data_download_calling add column if not exists "client_code" text;
alter table public.tv_data_download_calling add column if not exists "center_code_calc" text;
alter table public.tv_data_download_calling add column if not exists "center_name" text;
alter table public.tv_data_download_calling add column if not exists "city_calc" text;
alter table public.tv_data_download_calling add column if not exists "state_calc" text;
alter table public.tv_data_download_calling add column if not exists "rm_name" text;
alter table public.tv_data_download_calling add column if not exists "am_id" text;
alter table public.tv_data_download_calling add column if not exists "am_name" text;
alter table public.tv_data_download_calling add column if not exists "vendor_name" text;
alter table public.tv_data_download_calling add column if not exists "vm_name" text;
alter table public.tv_data_download_calling add column if not exists "ach_name_no" text;
alter table public.tv_data_download_calling add column if not exists "csup_name_number" text;
alter table public.tv_data_download_calling add column if not exists "total_operator" text;
alter table public.tv_data_download_calling add column if not exists "supervisor_name_no" text;
alter table public.tv_data_download_calling add column if not exists "exam_date_calc" text;
alter table public.tv_data_download_calling add column if not exists "exam_dates" text;
alter table public.tv_data_download_calling add column if not exists "pending_data_download_devices" text;
alter table public.tv_data_download_calling add column if not exists "dd_less_than_op" text;
alter table public.tv_data_download_calling add column if not exists "devices_transaction_pending" text;
alter table public.tv_data_download_calling add column if not exists "pending_transation_less_then_op" text;
alter table public.tv_data_download_calling add column if not exists "uniless_than_op_unique_device" text;

-- Exam day Calling
create table if not exists public.exam_day_calling (
  project_code text not null,                               -- the service's official Project Code
  project_id text not null references public.projects(code) on delete cascade on update cascade,
  service text not null,
  center_code text not null,
  exam_date date not null,
  "ai_eta_ae1" text,
  "eta" text,
  "manpower_reached" text,
  "ai_eta_ae2" text,
  "ai_principal_confirmation" text,
  "m_reached_fri" text,
  "f_reached_fri" text,
  "crowd_baggage" text,
  "cso_reached" text,
  "bio_op_reached_by_cso" text,
  "startek" text,
  "lan_connector" text,
  "cctv_cam_count" text,
  "csr_s1" text,
  "csr_remarks_s1" text,
  "csr_s2" text,
  "csr_remarks_s2" text,
  "csr_s3" text,
  "csr_remarks_s3" text,
  "csr_s4" text,
  "csr_remarks_s4" text,
  "csr_s5" text,
  "csr_remarks_s5" text,
  "csr_s6" text,
  "csr_remarks_s6" text,
  "csr_s7" text,
  "csr_remarks_s7" text,
  "csr_s8" text,
  "csr_remarks_s8" text,
  "csr_remarks" text,
  "center_issues_highlighted_during_exam" text,
  "actual_time_manual_time_1st" text,
  "actual_time_manual_time_last" text,
  "exit_selfie" text,
  "exam_code" text,
  "username" text,
  "password" text,
  "ai_eta_url" text,
  "time_stamp_1" text,
  "time_stamp_2" text,
  "ai_eta_status" text,
  "op_profile" text,
  "opsview_status_total_task" text,
  "opsview_status_task_done" text,
  "project_code_calc" text,
  "client_code" text,
  "center_code_calc" text,
  "center_name" text,
  "city_calc" text,
  "state_calc" text,
  "rm_name" text,
  "am_id" text,
  "am_name" text,
  "vendor_name" text,
  "vm_name" text,
  "ach_name_no" text,
  "csup_name_number" text,
  "dr_name_no" text,
  "jco_rm" text,
  "jco_name_no" text,
  "vc_name" text,
  "fri_rm" text,
  "fri_name_no" text,
  "fri_vendor" text,
  "bio_rm" text,
  "bio_name_no" text,
  "supervisor_name_number" text,
  "opr_name_no_1" text,
  "exam_date_calc" text,
  "shift" text,
  "total_shift" text,
  "total_operator" text,
  "bio_op_difference_pending_partial_completed" text,
  "tab" text,
  "fps" text,
  "iris" text,
  "otg" text,
  "hologram" text,
  "id_card" text,
  "supervisor_no" text,
  extra jsonb not null default '{}',                      -- typed-in values that have no column of their own
  extra_calc jsonb not null default '{}',                 -- calculated values that depend on the dates
  created_at timestamptz not null default now(), created_by_id uuid, created_by_email text, created_by_name text,
  updated_at timestamptz not null default now(), updated_by_id uuid, updated_by_email text, updated_by_name text,
  primary key (project_code, service, center_code, exam_date)
);
create index if not exists exam_day_calling_project_idx on public.exam_day_calling(project_id, service);
alter table public.exam_day_calling add column if not exists extra_calc jsonb not null default '{}';
alter table public.exam_day_calling add column if not exists "ai_eta_ae1" text;
alter table public.exam_day_calling add column if not exists "eta" text;
alter table public.exam_day_calling add column if not exists "manpower_reached" text;
alter table public.exam_day_calling add column if not exists "ai_eta_ae2" text;
alter table public.exam_day_calling add column if not exists "ai_principal_confirmation" text;
alter table public.exam_day_calling add column if not exists "m_reached_fri" text;
alter table public.exam_day_calling add column if not exists "f_reached_fri" text;
alter table public.exam_day_calling add column if not exists "crowd_baggage" text;
alter table public.exam_day_calling add column if not exists "cso_reached" text;
alter table public.exam_day_calling add column if not exists "bio_op_reached_by_cso" text;
alter table public.exam_day_calling add column if not exists "startek" text;
alter table public.exam_day_calling add column if not exists "lan_connector" text;
alter table public.exam_day_calling add column if not exists "cctv_cam_count" text;
alter table public.exam_day_calling add column if not exists "csr_s1" text;
alter table public.exam_day_calling add column if not exists "csr_remarks_s1" text;
alter table public.exam_day_calling add column if not exists "csr_s2" text;
alter table public.exam_day_calling add column if not exists "csr_remarks_s2" text;
alter table public.exam_day_calling add column if not exists "csr_s3" text;
alter table public.exam_day_calling add column if not exists "csr_remarks_s3" text;
alter table public.exam_day_calling add column if not exists "csr_s4" text;
alter table public.exam_day_calling add column if not exists "csr_remarks_s4" text;
alter table public.exam_day_calling add column if not exists "csr_s5" text;
alter table public.exam_day_calling add column if not exists "csr_remarks_s5" text;
alter table public.exam_day_calling add column if not exists "csr_s6" text;
alter table public.exam_day_calling add column if not exists "csr_remarks_s6" text;
alter table public.exam_day_calling add column if not exists "csr_s7" text;
alter table public.exam_day_calling add column if not exists "csr_remarks_s7" text;
alter table public.exam_day_calling add column if not exists "csr_s8" text;
alter table public.exam_day_calling add column if not exists "csr_remarks_s8" text;
alter table public.exam_day_calling add column if not exists "csr_remarks" text;
alter table public.exam_day_calling add column if not exists "center_issues_highlighted_during_exam" text;
alter table public.exam_day_calling add column if not exists "actual_time_manual_time_1st" text;
alter table public.exam_day_calling add column if not exists "actual_time_manual_time_last" text;
alter table public.exam_day_calling add column if not exists "exit_selfie" text;
alter table public.exam_day_calling add column if not exists "exam_code" text;
alter table public.exam_day_calling add column if not exists "username" text;
alter table public.exam_day_calling add column if not exists "password" text;
alter table public.exam_day_calling add column if not exists "ai_eta_url" text;
alter table public.exam_day_calling add column if not exists "time_stamp_1" text;
alter table public.exam_day_calling add column if not exists "time_stamp_2" text;
alter table public.exam_day_calling add column if not exists "ai_eta_status" text;
alter table public.exam_day_calling add column if not exists "op_profile" text;
alter table public.exam_day_calling add column if not exists "opsview_status_total_task" text;
alter table public.exam_day_calling add column if not exists "opsview_status_task_done" text;
alter table public.exam_day_calling add column if not exists "project_code_calc" text;
alter table public.exam_day_calling add column if not exists "client_code" text;
alter table public.exam_day_calling add column if not exists "center_code_calc" text;
alter table public.exam_day_calling add column if not exists "center_name" text;
alter table public.exam_day_calling add column if not exists "city_calc" text;
alter table public.exam_day_calling add column if not exists "state_calc" text;
alter table public.exam_day_calling add column if not exists "rm_name" text;
alter table public.exam_day_calling add column if not exists "am_id" text;
alter table public.exam_day_calling add column if not exists "am_name" text;
alter table public.exam_day_calling add column if not exists "vendor_name" text;
alter table public.exam_day_calling add column if not exists "vm_name" text;
alter table public.exam_day_calling add column if not exists "ach_name_no" text;
alter table public.exam_day_calling add column if not exists "csup_name_number" text;
alter table public.exam_day_calling add column if not exists "dr_name_no" text;
alter table public.exam_day_calling add column if not exists "jco_rm" text;
alter table public.exam_day_calling add column if not exists "jco_name_no" text;
alter table public.exam_day_calling add column if not exists "vc_name" text;
alter table public.exam_day_calling add column if not exists "fri_rm" text;
alter table public.exam_day_calling add column if not exists "fri_name_no" text;
alter table public.exam_day_calling add column if not exists "fri_vendor" text;
alter table public.exam_day_calling add column if not exists "bio_rm" text;
alter table public.exam_day_calling add column if not exists "bio_name_no" text;
alter table public.exam_day_calling add column if not exists "supervisor_name_number" text;
alter table public.exam_day_calling add column if not exists "opr_name_no_1" text;
alter table public.exam_day_calling add column if not exists "exam_date_calc" text;
alter table public.exam_day_calling add column if not exists "shift" text;
alter table public.exam_day_calling add column if not exists "total_shift" text;
alter table public.exam_day_calling add column if not exists "total_operator" text;
alter table public.exam_day_calling add column if not exists "bio_op_difference_pending_partial_completed" text;
alter table public.exam_day_calling add column if not exists "tab" text;
alter table public.exam_day_calling add column if not exists "fps" text;
alter table public.exam_day_calling add column if not exists "iris" text;
alter table public.exam_day_calling add column if not exists "otg" text;
alter table public.exam_day_calling add column if not exists "hologram" text;
alter table public.exam_day_calling add column if not exists "id_card" text;
alter table public.exam_day_calling add column if not exists "supervisor_no" text;

-- Guard List
create table if not exists public.guard_list (
  project_code text not null,                               -- the service's official Project Code
  project_id text not null references public.projects(code) on delete cascade on update cascade,
  service text not null,
  group_key text not null,                                  -- state|city|vendor code
  state text generated always as (split_part(group_key, '|', 1)) stored,
  city text generated always as (split_part(group_key, '|', 2)) stored,
  vendor_code text generated always as (split_part(group_key, '|', 3)) stored,
  "total_h_guard_as_per_vm" text,
  "total_guard_as_per_vm" text,
  "h_guards_google_sheet" text,
  "guards_google_sheet" text,
  "h_guards_pending_as_per_google_sheet" text,
  "guards_pending_as_per_google_sheet" text,
  "list_status" text,
  "vendor_rating" text,
  "uniform_status" text,
  "mail_status" text,
  "am_mapping" text,
  "experience_fresher" text,
  "mock_issues_with_vendor" text,
  "mock_date" text,
  "remarks" text,
  "gp_remarks" text,
  "csr_consignee_name" text,
  "csr_consignee_contact_no" text,
  "address_with_pin_code" text,
  "pin_code" text,
  "ready_for_dispatch" text,
  "docate_number" text,
  "csr_status" text,
  "handover_audit_date" text,
  "uniform_remarks" text,
  "training_video_recieved" text,
  "training_video_date" text,
  "head_guard_count" text,
  "frisking_done_sticker_delivery" text,
  "frisking_done_sticker_delivery_status_rm" text,
  "distribution_status" text,
  "other_remarks_distribution" text,
  "group_created" text,
  "deduction_shared" text,
  "deduction_remarks_others" text,
  "final_deduction_remarks" text,
  "final_deduction_remarks_others" text,
  "max_guard_list" text,
  "pm_remarks" text,
  "age_less_than_18" text,
  "vendor_email" text,
  "ach_email" text,
  "super_viser_no_saved" text,
  "city_head_no_saved" text,
  "intraactive_video" text,
  "project_code_calc" text,
  "state_calc" text,
  "city_calc" text,
  "vendor_name" text,
  "vendor_number" text,
  "vm_name" text,
  "city_head_name" text,
  "city_head_number" text,
  "total_center" text,
  "total_manpower" text,
  "h_g_pending" text,
  "all_g_pending" text,
  "total_head_guards_recieved" text,
  "total_guards_recieved" text,
  "pending_head_guards" text,
  "pending_guards" text,
  "pending_guards_calc" text,
  "h_guard_confirmed" text,
  "going" text,
  "reject" text,
  "not_connect" text,
  "calling_pending" text,
  "seqrview_onboard" text,
  "pm_name" text,
  "rm_name" text,
  "am_id" text,
  "am_name" text,
  "am_number" text,
  "am_email" text,
  "mock_done" text,
  "pending_mock" text,
  "pending_mock_calc" text,
  "seqrview_onboard_calc" text,
  "seqrview_onboard_day1" text,
  "seqrview_onboard_day2" text,
  extra jsonb not null default '{}',                      -- typed-in values that have no column of their own
  extra_calc jsonb not null default '{}',                 -- calculated values that depend on the dates
  created_at timestamptz not null default now(), created_by_id uuid, created_by_email text, created_by_name text,
  updated_at timestamptz not null default now(), updated_by_id uuid, updated_by_email text, updated_by_name text,
  primary key (project_code, service, group_key)
);
create index if not exists guard_list_project_idx on public.guard_list(project_id, service);
alter table public.guard_list add column if not exists extra_calc jsonb not null default '{}';
alter table public.guard_list add column if not exists "total_h_guard_as_per_vm" text;
alter table public.guard_list add column if not exists "total_guard_as_per_vm" text;
alter table public.guard_list add column if not exists "h_guards_google_sheet" text;
alter table public.guard_list add column if not exists "guards_google_sheet" text;
alter table public.guard_list add column if not exists "h_guards_pending_as_per_google_sheet" text;
alter table public.guard_list add column if not exists "guards_pending_as_per_google_sheet" text;
alter table public.guard_list add column if not exists "list_status" text;
alter table public.guard_list add column if not exists "vendor_rating" text;
alter table public.guard_list add column if not exists "uniform_status" text;
alter table public.guard_list add column if not exists "mail_status" text;
alter table public.guard_list add column if not exists "am_mapping" text;
alter table public.guard_list add column if not exists "experience_fresher" text;
alter table public.guard_list add column if not exists "mock_issues_with_vendor" text;
alter table public.guard_list add column if not exists "mock_date" text;
alter table public.guard_list add column if not exists "remarks" text;
alter table public.guard_list add column if not exists "gp_remarks" text;
alter table public.guard_list add column if not exists "csr_consignee_name" text;
alter table public.guard_list add column if not exists "csr_consignee_contact_no" text;
alter table public.guard_list add column if not exists "address_with_pin_code" text;
alter table public.guard_list add column if not exists "pin_code" text;
alter table public.guard_list add column if not exists "ready_for_dispatch" text;
alter table public.guard_list add column if not exists "docate_number" text;
alter table public.guard_list add column if not exists "csr_status" text;
alter table public.guard_list add column if not exists "handover_audit_date" text;
alter table public.guard_list add column if not exists "uniform_remarks" text;
alter table public.guard_list add column if not exists "training_video_recieved" text;
alter table public.guard_list add column if not exists "training_video_date" text;
alter table public.guard_list add column if not exists "head_guard_count" text;
alter table public.guard_list add column if not exists "frisking_done_sticker_delivery" text;
alter table public.guard_list add column if not exists "frisking_done_sticker_delivery_status_rm" text;
alter table public.guard_list add column if not exists "distribution_status" text;
alter table public.guard_list add column if not exists "other_remarks_distribution" text;
alter table public.guard_list add column if not exists "group_created" text;
alter table public.guard_list add column if not exists "deduction_shared" text;
alter table public.guard_list add column if not exists "deduction_remarks_others" text;
alter table public.guard_list add column if not exists "final_deduction_remarks" text;
alter table public.guard_list add column if not exists "final_deduction_remarks_others" text;
alter table public.guard_list add column if not exists "max_guard_list" text;
alter table public.guard_list add column if not exists "pm_remarks" text;
alter table public.guard_list add column if not exists "age_less_than_18" text;
alter table public.guard_list add column if not exists "vendor_email" text;
alter table public.guard_list add column if not exists "ach_email" text;
alter table public.guard_list add column if not exists "super_viser_no_saved" text;
alter table public.guard_list add column if not exists "city_head_no_saved" text;
alter table public.guard_list add column if not exists "intraactive_video" text;
alter table public.guard_list add column if not exists "project_code_calc" text;
alter table public.guard_list add column if not exists "state_calc" text;
alter table public.guard_list add column if not exists "city_calc" text;
alter table public.guard_list add column if not exists "vendor_name" text;
alter table public.guard_list add column if not exists "vendor_number" text;
alter table public.guard_list add column if not exists "vm_name" text;
alter table public.guard_list add column if not exists "city_head_name" text;
alter table public.guard_list add column if not exists "city_head_number" text;
alter table public.guard_list add column if not exists "total_center" text;
alter table public.guard_list add column if not exists "total_manpower" text;
alter table public.guard_list add column if not exists "h_g_pending" text;
alter table public.guard_list add column if not exists "all_g_pending" text;
alter table public.guard_list add column if not exists "total_head_guards_recieved" text;
alter table public.guard_list add column if not exists "total_guards_recieved" text;
alter table public.guard_list add column if not exists "pending_head_guards" text;
alter table public.guard_list add column if not exists "pending_guards" text;
alter table public.guard_list add column if not exists "pending_guards_calc" text;
alter table public.guard_list add column if not exists "h_guard_confirmed" text;
alter table public.guard_list add column if not exists "going" text;
alter table public.guard_list add column if not exists "reject" text;
alter table public.guard_list add column if not exists "not_connect" text;
alter table public.guard_list add column if not exists "calling_pending" text;
alter table public.guard_list add column if not exists "seqrview_onboard" text;
alter table public.guard_list add column if not exists "pm_name" text;
alter table public.guard_list add column if not exists "rm_name" text;
alter table public.guard_list add column if not exists "am_id" text;
alter table public.guard_list add column if not exists "am_name" text;
alter table public.guard_list add column if not exists "am_number" text;
alter table public.guard_list add column if not exists "am_email" text;
alter table public.guard_list add column if not exists "mock_done" text;
alter table public.guard_list add column if not exists "pending_mock" text;
alter table public.guard_list add column if not exists "pending_mock_calc" text;
alter table public.guard_list add column if not exists "seqrview_onboard_calc" text;
alter table public.guard_list add column if not exists "seqrview_onboard_day1" text;
alter table public.guard_list add column if not exists "seqrview_onboard_day2" text;

-- OP List
create table if not exists public.op_list (
  project_code text not null,                               -- the service's official Project Code
  project_id text not null references public.projects(code) on delete cascade on update cascade,
  service text not null,
  group_key text not null,                                  -- state|city|vendor code
  state text generated always as (split_part(group_key, '|', 1)) stored,
  city text generated always as (split_part(group_key, '|', 2)) stored,
  vendor_code text generated always as (split_part(group_key, '|', 3)) stored,
  "total_supervisor_as_per_vm" text,
  "total_op_as_per_vm" text,
  "supervisor_google_sheet" text,
  "op_google_sheet" text,
  "supervisor_pending_as_per_google_sheet" text,
  "op_pending_as_per_google_sheet" text,
  "center_with_0_login" text,
  "operator_list_status" text,
  "remarks" text,
  "rm_mapping" text,
  "am_mapping" text,
  "experience_fresher" text,
  "group_created" text,
  "mock_date" text,
  "mock_time_remarks" text,
  "device_distribution" text,
  "device_distribution_remarks" text,
  "training_date" text,
  "training_time_remarks" text,
  "csr_consignee_name" text,
  "csr_consignee_contact_no" text,
  "address_with_pin_code" text,
  "pin_code" text,
  "ready_for_dispatch" text,
  "docket_number" text,
  "csr_status" text,
  "handover_audit_date" text,
  "max_op_list_received" text,
  "manpower_details_received_on_time" text,
  "replacement_provided" text,
  "mock_rating" text,
  "manpower_training_done" text,
  "unique_op_profiles_center" text,
  "device_damages_losses_delays" text,
  "over_all_rating" text,
  "vendor_email" text,
  "ach_email" text,
  "age_18" text,
  "project_code_calc" text,
  "state_calc" text,
  "city_calc" text,
  "vendor_name" text,
  "vendor_number" text,
  "vc_name" text,
  "vm_name" text,
  "city_head_name" text,
  "city_head_number" text,
  "days_total_center" text,
  "max_all_days" text,
  "sup_pending_as_per_vm" text,
  "op_pending_as_per_vm" text,
  "seqrview_onboard" text,
  "total_supervisor_received" text,
  "total_op_received" text,
  "pending_supervisor" text,
  "pending_op" text,
  "supervisor_confirmed" text,
  "going" text,
  "reject" text,
  "not_connect" text,
  "calling_mnp_pending" text,
  "pending" text,
  "device" text,
  "devices_data_download" text,
  "pending_download" text,
  "devices_transaction_done" text,
  "pending_transaction" text,
  "less_than_op" text,
  "total_calling_done" text,
  "total_calling_pending" text,
  "pm_name" text,
  "rm_name" text,
  "am_id" text,
  "am_name" text,
  "am_number" text,
  "am_email" text,
  "mock_done" text,
  "pending_mock" text,
  "pending_mock_calc" text,
  "seqrview_onboard_calc" text,
  "seqrview_onboard_day1" text,
  "seqrview_onboard_day2" text,
  extra jsonb not null default '{}',                      -- typed-in values that have no column of their own
  extra_calc jsonb not null default '{}',                 -- calculated values that depend on the dates
  created_at timestamptz not null default now(), created_by_id uuid, created_by_email text, created_by_name text,
  updated_at timestamptz not null default now(), updated_by_id uuid, updated_by_email text, updated_by_name text,
  primary key (project_code, service, group_key)
);
create index if not exists op_list_project_idx on public.op_list(project_id, service);
alter table public.op_list add column if not exists extra_calc jsonb not null default '{}';
alter table public.op_list add column if not exists "total_supervisor_as_per_vm" text;
alter table public.op_list add column if not exists "total_op_as_per_vm" text;
alter table public.op_list add column if not exists "supervisor_google_sheet" text;
alter table public.op_list add column if not exists "op_google_sheet" text;
alter table public.op_list add column if not exists "supervisor_pending_as_per_google_sheet" text;
alter table public.op_list add column if not exists "op_pending_as_per_google_sheet" text;
alter table public.op_list add column if not exists "center_with_0_login" text;
alter table public.op_list add column if not exists "operator_list_status" text;
alter table public.op_list add column if not exists "remarks" text;
alter table public.op_list add column if not exists "rm_mapping" text;
alter table public.op_list add column if not exists "am_mapping" text;
alter table public.op_list add column if not exists "experience_fresher" text;
alter table public.op_list add column if not exists "group_created" text;
alter table public.op_list add column if not exists "mock_date" text;
alter table public.op_list add column if not exists "mock_time_remarks" text;
alter table public.op_list add column if not exists "device_distribution" text;
alter table public.op_list add column if not exists "device_distribution_remarks" text;
alter table public.op_list add column if not exists "training_date" text;
alter table public.op_list add column if not exists "training_time_remarks" text;
alter table public.op_list add column if not exists "csr_consignee_name" text;
alter table public.op_list add column if not exists "csr_consignee_contact_no" text;
alter table public.op_list add column if not exists "address_with_pin_code" text;
alter table public.op_list add column if not exists "pin_code" text;
alter table public.op_list add column if not exists "ready_for_dispatch" text;
alter table public.op_list add column if not exists "docket_number" text;
alter table public.op_list add column if not exists "csr_status" text;
alter table public.op_list add column if not exists "handover_audit_date" text;
alter table public.op_list add column if not exists "max_op_list_received" text;
alter table public.op_list add column if not exists "manpower_details_received_on_time" text;
alter table public.op_list add column if not exists "replacement_provided" text;
alter table public.op_list add column if not exists "mock_rating" text;
alter table public.op_list add column if not exists "manpower_training_done" text;
alter table public.op_list add column if not exists "unique_op_profiles_center" text;
alter table public.op_list add column if not exists "device_damages_losses_delays" text;
alter table public.op_list add column if not exists "over_all_rating" text;
alter table public.op_list add column if not exists "vendor_email" text;
alter table public.op_list add column if not exists "ach_email" text;
alter table public.op_list add column if not exists "age_18" text;
alter table public.op_list add column if not exists "project_code_calc" text;
alter table public.op_list add column if not exists "state_calc" text;
alter table public.op_list add column if not exists "city_calc" text;
alter table public.op_list add column if not exists "vendor_name" text;
alter table public.op_list add column if not exists "vendor_number" text;
alter table public.op_list add column if not exists "vc_name" text;
alter table public.op_list add column if not exists "vm_name" text;
alter table public.op_list add column if not exists "city_head_name" text;
alter table public.op_list add column if not exists "city_head_number" text;
alter table public.op_list add column if not exists "days_total_center" text;
alter table public.op_list add column if not exists "max_all_days" text;
alter table public.op_list add column if not exists "sup_pending_as_per_vm" text;
alter table public.op_list add column if not exists "op_pending_as_per_vm" text;
alter table public.op_list add column if not exists "seqrview_onboard" text;
alter table public.op_list add column if not exists "total_supervisor_received" text;
alter table public.op_list add column if not exists "total_op_received" text;
alter table public.op_list add column if not exists "pending_supervisor" text;
alter table public.op_list add column if not exists "pending_op" text;
alter table public.op_list add column if not exists "supervisor_confirmed" text;
alter table public.op_list add column if not exists "going" text;
alter table public.op_list add column if not exists "reject" text;
alter table public.op_list add column if not exists "not_connect" text;
alter table public.op_list add column if not exists "calling_mnp_pending" text;
alter table public.op_list add column if not exists "pending" text;
alter table public.op_list add column if not exists "device" text;
alter table public.op_list add column if not exists "devices_data_download" text;
alter table public.op_list add column if not exists "pending_download" text;
alter table public.op_list add column if not exists "devices_transaction_done" text;
alter table public.op_list add column if not exists "pending_transaction" text;
alter table public.op_list add column if not exists "less_than_op" text;
alter table public.op_list add column if not exists "total_calling_done" text;
alter table public.op_list add column if not exists "total_calling_pending" text;
alter table public.op_list add column if not exists "pm_name" text;
alter table public.op_list add column if not exists "rm_name" text;
alter table public.op_list add column if not exists "am_id" text;
alter table public.op_list add column if not exists "am_name" text;
alter table public.op_list add column if not exists "am_number" text;
alter table public.op_list add column if not exists "am_email" text;
alter table public.op_list add column if not exists "mock_done" text;
alter table public.op_list add column if not exists "pending_mock" text;
alter table public.op_list add column if not exists "pending_mock_calc" text;
alter table public.op_list add column if not exists "seqrview_onboard_calc" text;
alter table public.op_list add column if not exists "seqrview_onboard_day1" text;
alter table public.op_list add column if not exists "seqrview_onboard_day2" text;

-- Column labels, shown in the change log and as comments in the database
insert into field_labels(scope, key, label) values
  ('operator_calling', 'distance', 'Distance'),
  ('operator_calling', 'ai_calling_status', 'AI Calling Status'),
  ('operator_calling', 'recording_url', 'Recording URL'),
  ('operator_calling', 'seqrview_status', 'SeQRView Status'),
  ('operator_calling', 'seqrview_onboarded_on', 'SeQRView Onboarded On'),
  ('operator_calling', 'biometric_designation', 'Biometric Designation'),
  ('operator_calling', 'experience', 'Experience'),
  ('operator_calling', 'biometric_operator_name', 'Biometric Operator Name'),
  ('operator_calling', 'biometric_operator_number', 'Biometric Operator Number'),
  ('operator_calling', 'biometric_calling_status', 'Biometric Calling Status'),
  ('operator_calling', 'biometric_has_smartphone_app', 'Biometric has Smartphone/App'),
  ('operator_calling', 'mode_of_transport', 'Mode of Transport'),
  ('operator_calling', 'reaching_time_on_exam', 'Reaching Time on Exam'),
  ('operator_calling', 'remarks', 'Remarks'),
  ('operator_calling', 'aadhar_card_no', 'Aadhar card No.'),
  ('operator_calling', 'aadhar_card_no_valid_not_valid', 'Aadhar card No. Valid / Not Valid'),
  ('operator_calling', 'selfie_received', 'Selfie Received'),
  ('operator_calling', 'aadhar_photo', 'Aadhar Photo'),
  ('operator_calling', 'gender', 'Gender'),
  ('operator_calling', 'age', 'Age'),
  ('operator_calling', 'father_name', 'Father Name'),
  ('operator_calling', 'date_of_birth', 'Date Of Birth'),
  ('operator_calling', 'address', 'Address'),
  ('operator_calling', 'manpower_rate', 'Manpower Rate'),
  ('operator_calling', 'seqrview_address', 'Seqrview Address'),
  ('operator_calling', 'seqview_number', 'SeqView Number'),
  ('operator_calling', 'seqrview_onboard', 'SeqrView Onboard'),
  ('operator_calling', 'seqrview_dob', 'SeqrView DOB'),
  ('operator_calling', 'seqrview_name', 'SeqrView Name'),
  ('operator_calling', 'new_onboard', 'New Onboard'),
  ('operator_calling', 'training_video_watched', 'Training Video Watched'),
  ('operator_calling', 'video_watched_count', 'Video Watched Count'),
  ('operator_calling', 'video_watched_status', 'Video Watched Status'),
  ('operator_calling', 'final_status', 'Final Status'),
  ('operator_calling', 'onboarded', 'Onboarded'),
  ('operator_calling', 'new_on_boarded', 'New On Boarded'),
  ('operator_calling', 'ai_calling', 'AI Calling'),
  ('operator_calling', 'project_code_calc', 'Project Code'),
  ('operator_calling', 'op', 'OP #'),
  ('operator_calling', 'client_code', 'Client Code'),
  ('operator_calling', 'center_code_calc', 'Center Code'),
  ('operator_calling', 'center_name', 'Center Name'),
  ('operator_calling', 'city_calc', 'City'),
  ('operator_calling', 'state_calc', 'State'),
  ('operator_calling', 'rm_name', 'RM Name'),
  ('operator_calling', 'am_id', 'AM ID'),
  ('operator_calling', 'am_name', 'AM Name'),
  ('operator_calling', 'vendor_name', 'Vendor Name'),
  ('operator_calling', 'zm_name', 'ZM Name'),
  ('operator_calling', 'ach_name_no', 'ACH Name & No'),
  ('operator_calling', 'total_shift', 'Total Shift'),
  ('operator_calling', 'exam_date_calc', 'Exam Date'),
  ('operator_calling', 'key', 'Key'),
  ('mock_calling', 'material_status', 'Material Status'),
  ('mock_calling', 're_mock_status', 'RE Mock Status'),
  ('mock_calling', 'mock_date_by_client', 'Mock Date By Client'),
  ('mock_calling', 'mock_time_by_client', 'Mock Time By Client'),
  ('mock_calling', 'mock_person_name', 'Mock Person Name'),
  ('mock_calling', 'mock_person_number', 'Mock Person Number'),
  ('mock_calling', 'mock_calling_confirmation', 'Mock Calling Confirmation'),
  ('mock_calling', 'reaching_time_on_mock', 'Reaching Time on Mock'),
  ('mock_calling', 'remarks', 'Remarks'),
  ('mock_calling', 'fri_vendor', 'Fri Vendor'),
  ('mock_calling', 'ops_view_selfie_upload', 'OPS View Selfie Upload'),
  ('mock_calling', 'ops_view_mock_report', 'OPS View Mock Report'),
  ('mock_calling', 'final_mock', 'Final Mock'),
  ('mock_calling', 'mock_attendance', 'Mock Attendance'),
  ('mock_calling', 'mock_report', 'Mock Report'),
  ('mock_calling', 'biometric_counter_location_identify', 'Biometric Counter Location Identify'),
  ('mock_calling', 'location_photo_received', 'Location Photo Received'),
  ('mock_calling', 'wifi_availability_status', 'WIFI Availability Status'),
  ('mock_calling', 'center_issues', 'Center Issues'),
  ('mock_calling', 'remarks_for_center_issues', 'Remarks for Center issues'),
  ('mock_calling', 'mock_confirmed_from_csup_observer', 'Mock Confirmed from CSUP / Observer'),
  ('mock_calling', 'mock_confirmation_remarks', 'Mock Confirmation Remarks'),
  ('mock_calling', 'remarks_if_any', 'Remarks (if any)'),
  ('mock_calling', 'sent_ms1', 'Sent'),
  ('mock_calling', 'received_mr1', 'Received'),
  ('mock_calling', 'sent_ms2', 'Sent'),
  ('mock_calling', 'received_mr2', 'Received'),
  ('mock_calling', 'sent_ms3', 'Sent'),
  ('mock_calling', 'received_mr3', 'Received'),
  ('mock_calling', 'sent_ms4', 'Sent'),
  ('mock_calling', 'received_mr4', 'Received'),
  ('mock_calling', 'sent_ms5', 'Sent'),
  ('mock_calling', 'received_mr5', 'Received'),
  ('mock_calling', 'sent_ms6', 'Sent'),
  ('mock_calling', 'received_mr6', 'Received'),
  ('mock_calling', 'sent_ms7', 'Sent'),
  ('mock_calling', 'received_mr7', 'Received'),
  ('mock_calling', 'sent_ms8', 'Sent'),
  ('mock_calling', 'received_mr8', 'Received'),
  ('mock_calling', 'sent_ms9', 'Sent'),
  ('mock_calling', 'received_mr9', 'Received'),
  ('mock_calling', 'sent_ms10', 'Sent'),
  ('mock_calling', 'received_mr10', 'Received'),
  ('mock_calling', 'sent_ms11', 'Sent'),
  ('mock_calling', 'received_mr11', 'Received'),
  ('mock_calling', 'sent_ms12', 'Sent'),
  ('mock_calling', 'received_mr12', 'Received'),
  ('mock_calling', 'fri_rm', 'FRI RM'),
  ('mock_calling', 'fri_material_status', 'Fri Material Status'),
  ('mock_calling', 'cso_vendor', 'CSO Vendor'),
  ('mock_calling', 'cso_rm', 'CSO RM'),
  ('mock_calling', 'distance', 'Distance'),
  ('mock_calling', 'faq_count', 'FAQ Count'),
  ('mock_calling', 'remock_status', 'REMOCK Status'),
  ('mock_calling', 'project_code_calc', 'Project Code'),
  ('mock_calling', 'client_code', 'Client Code'),
  ('mock_calling', 'center_code_calc', 'Center Code'),
  ('mock_calling', 'center_name', 'Center Name'),
  ('mock_calling', 'city_calc', 'City'),
  ('mock_calling', 'state_calc', 'State'),
  ('mock_calling', 'rm_name', 'RM Name'),
  ('mock_calling', 'am_id', 'AM ID'),
  ('mock_calling', 'am_name', 'AM Name'),
  ('mock_calling', 'vendor_name', 'Vendor Name'),
  ('mock_calling', 'vm_name', 'VM Name'),
  ('mock_calling', 'ach_name_no', 'ACH Name & No'),
  ('mock_calling', 'csup_name_number', 'CSUP Name / Number'),
  ('mock_calling', 'dr_name_no', 'DR Name & No'),
  ('mock_calling', 'total_opr', 'Total Opr'),
  ('mock_calling', 'vc_name', 'VC NAME'),
  ('mock_calling', 'supervisor_name_no', 'Supervisor Name / No'),
  ('mock_calling', 'exam_date_calc', 'Exam Date'),
  ('mock_calling', 'exam_dates', 'Exam Dates'),
  ('tv_data_download_calling', 'device_distribution_status_validation_by_sup', 'Device Distribution status Validation by Supervisor'),
  ('tv_data_download_calling', 'ddd_remarks_time_shared_by_op', 'DDD Remarks (Time Shared by OP)'),
  ('tv_data_download_calling', 'device_person_name_no', 'Device Person Name & No'),
  ('tv_data_download_calling', 'id_received', 'ID Received'),
  ('tv_data_download_calling', 'jacket_received', 'Jacket Received'),
  ('tv_data_download_calling', 'hollogram_received', 'Hollogram Received'),
  ('tv_data_download_calling', 'startek_device', 'STARTEK Device'),
  ('tv_data_download_calling', 'authority_letter_received', 'Authority Letter Received'),
  ('tv_data_download_calling', 'device', '# Device'),
  ('tv_data_download_calling', 'devices_data_download', '# Devices Data Download'),
  ('tv_data_download_calling', 'devices_transaction_done', '# Devices Transaction Done'),
  ('tv_data_download_calling', 'unique_bio_device', '# Unique Bio Device'),
  ('tv_data_download_calling', 'unique_aadhar_transaction', '# Unique Aadhar Transaction'),
  ('tv_data_download_calling', 'training_video_received', 'Training Video Received'),
  ('tv_data_download_calling', 'bio_operator_count', '# Bio Operator Count'),
  ('tv_data_download_calling', 'training_photos_received', 'Training Photos Received'),
  ('tv_data_download_calling', 'project_code_calc', 'Project Code'),
  ('tv_data_download_calling', 'client_code', 'Client Code'),
  ('tv_data_download_calling', 'center_code_calc', 'Center Code'),
  ('tv_data_download_calling', 'center_name', 'Center Name'),
  ('tv_data_download_calling', 'city_calc', 'City'),
  ('tv_data_download_calling', 'state_calc', 'State'),
  ('tv_data_download_calling', 'rm_name', 'RM Name'),
  ('tv_data_download_calling', 'am_id', 'AM ID'),
  ('tv_data_download_calling', 'am_name', 'AM Name'),
  ('tv_data_download_calling', 'vendor_name', 'Vendor Name'),
  ('tv_data_download_calling', 'vm_name', 'VM Name'),
  ('tv_data_download_calling', 'ach_name_no', 'ACH Name & No'),
  ('tv_data_download_calling', 'csup_name_number', 'CSUP Name / Number'),
  ('tv_data_download_calling', 'total_operator', 'Total Operator'),
  ('tv_data_download_calling', 'supervisor_name_no', 'Supervisor Name & No'),
  ('tv_data_download_calling', 'exam_date_calc', 'Exam Date'),
  ('tv_data_download_calling', 'exam_dates', 'Exam Dates'),
  ('tv_data_download_calling', 'pending_data_download_devices', '# Pending Data Download Devices'),
  ('tv_data_download_calling', 'dd_less_than_op', 'DD Less Than OP'),
  ('tv_data_download_calling', 'devices_transaction_pending', '# Devices Transaction Pending'),
  ('tv_data_download_calling', 'pending_transation_less_then_op', 'Pending Transation - Less then OP'),
  ('tv_data_download_calling', 'uniless_than_op_unique_device', 'UniLess than OP Unique Device'),
  ('exam_day_calling', 'ai_eta_ae1', 'AI ETA'),
  ('exam_day_calling', 'eta', 'ETA'),
  ('exam_day_calling', 'manpower_reached', 'Manpower Reached'),
  ('exam_day_calling', 'ai_eta_ae2', 'AI ETA'),
  ('exam_day_calling', 'ai_principal_confirmation', 'AI Principal Confirmation'),
  ('exam_day_calling', 'm_reached_fri', 'M Reached FRI'),
  ('exam_day_calling', 'f_reached_fri', 'F Reached FRI'),
  ('exam_day_calling', 'crowd_baggage', 'Crowd/Baggage'),
  ('exam_day_calling', 'cso_reached', 'CSO Reached'),
  ('exam_day_calling', 'bio_op_reached_by_cso', 'Bio OP Reached By CSO'),
  ('exam_day_calling', 'startek', 'Startek'),
  ('exam_day_calling', 'lan_connector', 'Lan Connector'),
  ('exam_day_calling', 'cctv_cam_count', 'CCTV Cam Count'),
  ('exam_day_calling', 'csr_s1', 'CSR S1'),
  ('exam_day_calling', 'csr_remarks_s1', 'CSR Remarks S1'),
  ('exam_day_calling', 'csr_s2', 'CSR S2'),
  ('exam_day_calling', 'csr_remarks_s2', 'CSR Remarks S2'),
  ('exam_day_calling', 'csr_s3', 'CSR S3'),
  ('exam_day_calling', 'csr_remarks_s3', 'CSR Remarks S3'),
  ('exam_day_calling', 'csr_s4', 'CSR S4'),
  ('exam_day_calling', 'csr_remarks_s4', 'CSR Remarks S4'),
  ('exam_day_calling', 'csr_s5', 'CSR S5'),
  ('exam_day_calling', 'csr_remarks_s5', 'CSR Remarks S5'),
  ('exam_day_calling', 'csr_s6', 'CSR S6'),
  ('exam_day_calling', 'csr_remarks_s6', 'CSR Remarks S6'),
  ('exam_day_calling', 'csr_s7', 'CSR S7'),
  ('exam_day_calling', 'csr_remarks_s7', 'CSR Remarks S7'),
  ('exam_day_calling', 'csr_s8', 'CSR S8'),
  ('exam_day_calling', 'csr_remarks_s8', 'CSR Remarks S8'),
  ('exam_day_calling', 'csr_remarks', 'CSR Remarks'),
  ('exam_day_calling', 'center_issues_highlighted_during_exam', 'Center Issues Highlighted During exam'),
  ('exam_day_calling', 'actual_time_manual_time_1st', 'Actual Time (Manual Time 1st)'),
  ('exam_day_calling', 'actual_time_manual_time_last', 'Actual Time (Manual Time Last)'),
  ('exam_day_calling', 'exit_selfie', 'Exit Selfie'),
  ('exam_day_calling', 'exam_code', 'Exam Code'),
  ('exam_day_calling', 'username', 'Username'),
  ('exam_day_calling', 'password', 'Password'),
  ('exam_day_calling', 'ai_eta_url', 'AI ETA URL'),
  ('exam_day_calling', 'time_stamp_1', 'Time Stamp 1'),
  ('exam_day_calling', 'time_stamp_2', 'Time Stamp 2'),
  ('exam_day_calling', 'ai_eta_status', 'AI ETA Status'),
  ('exam_day_calling', 'op_profile', 'OP Profile'),
  ('exam_day_calling', 'opsview_status_total_task', 'Opsview Status Total Task'),
  ('exam_day_calling', 'opsview_status_task_done', 'Opsview Status Task Done'),
  ('exam_day_calling', 'project_code_calc', 'Project Code'),
  ('exam_day_calling', 'client_code', 'Client Code'),
  ('exam_day_calling', 'center_code_calc', 'Center Code'),
  ('exam_day_calling', 'center_name', 'Center Name'),
  ('exam_day_calling', 'city_calc', 'City'),
  ('exam_day_calling', 'state_calc', 'State'),
  ('exam_day_calling', 'rm_name', 'RM Name'),
  ('exam_day_calling', 'am_id', 'AM ID'),
  ('exam_day_calling', 'am_name', 'AM Name'),
  ('exam_day_calling', 'vendor_name', 'Vendor Name'),
  ('exam_day_calling', 'vm_name', 'VM Name'),
  ('exam_day_calling', 'ach_name_no', 'ACH Name & No'),
  ('exam_day_calling', 'csup_name_number', 'CSUP Name / Number'),
  ('exam_day_calling', 'dr_name_no', 'DR Name & No'),
  ('exam_day_calling', 'jco_rm', 'JCO RM'),
  ('exam_day_calling', 'jco_name_no', 'JCO Name & No'),
  ('exam_day_calling', 'vc_name', 'VC Name'),
  ('exam_day_calling', 'fri_rm', 'FRI RM'),
  ('exam_day_calling', 'fri_name_no', 'FRI Name & NO'),
  ('exam_day_calling', 'fri_vendor', 'Fri Vendor'),
  ('exam_day_calling', 'bio_rm', 'Bio RM'),
  ('exam_day_calling', 'bio_name_no', 'Bio Name & No'),
  ('exam_day_calling', 'supervisor_name_number', 'Supervisor Name & Number'),
  ('exam_day_calling', 'opr_name_no_1', 'Opr Name & No 1'),
  ('exam_day_calling', 'exam_date_calc', 'Exam Date'),
  ('exam_day_calling', 'shift', 'Shift'),
  ('exam_day_calling', 'total_shift', 'Total Shift'),
  ('exam_day_calling', 'total_operator', 'Total Operator'),
  ('exam_day_calling', 'bio_op_difference_pending_partial_completed', 'Bio OP Difference (Pending/Partial/Completed)'),
  ('exam_day_calling', 'tab', 'TAB'),
  ('exam_day_calling', 'fps', 'FPS'),
  ('exam_day_calling', 'iris', 'IRIS'),
  ('exam_day_calling', 'otg', 'OTG'),
  ('exam_day_calling', 'hologram', 'Hologram'),
  ('exam_day_calling', 'id_card', 'ID CARD'),
  ('exam_day_calling', 'supervisor_no', 'Supervisor no.'),
  ('guard_list', 'total_h_guard_as_per_vm', 'Total H Guard as per VM'),
  ('guard_list', 'total_guard_as_per_vm', 'Total Guard as per VM'),
  ('guard_list', 'h_guards_google_sheet', 'H Guards - Google Sheet'),
  ('guard_list', 'guards_google_sheet', 'Guards Google Sheet'),
  ('guard_list', 'h_guards_pending_as_per_google_sheet', 'H Guards pending - as per Google Sheet'),
  ('guard_list', 'guards_pending_as_per_google_sheet', 'Guards Pending As per Google Sheet'),
  ('guard_list', 'list_status', 'List Status'),
  ('guard_list', 'vendor_rating', 'Vendor rating'),
  ('guard_list', 'uniform_status', 'Uniform Status'),
  ('guard_list', 'mail_status', 'Mail Status'),
  ('guard_list', 'am_mapping', 'AM Mapping'),
  ('guard_list', 'experience_fresher', 'Experience/Fresher'),
  ('guard_list', 'mock_issues_with_vendor', 'Mock Issues With Vendor'),
  ('guard_list', 'mock_date', 'Mock Date'),
  ('guard_list', 'remarks', 'Remarks'),
  ('guard_list', 'gp_remarks', 'GP Remarks'),
  ('guard_list', 'csr_consignee_name', 'CSR Consignee Name'),
  ('guard_list', 'csr_consignee_contact_no', 'CSR Consignee Contact No.'),
  ('guard_list', 'address_with_pin_code', 'ADDRESS / WITH PIN CODE'),
  ('guard_list', 'pin_code', 'PIN CODE'),
  ('guard_list', 'ready_for_dispatch', 'Ready for Dispatch'),
  ('guard_list', 'docate_number', 'Docate Number'),
  ('guard_list', 'csr_status', 'CSR Status'),
  ('guard_list', 'handover_audit_date', 'Handover Audit Date'),
  ('guard_list', 'uniform_remarks', 'Uniform Remarks'),
  ('guard_list', 'training_video_recieved', 'Training Video Recieved'),
  ('guard_list', 'training_video_date', 'Training Video Date'),
  ('guard_list', 'head_guard_count', 'Head Guard Count'),
  ('guard_list', 'frisking_done_sticker_delivery', 'Frisking Done Sticker Delivery'),
  ('guard_list', 'frisking_done_sticker_delivery_status_rm', 'Frisking Done Sticker Delivery Status RM'),
  ('guard_list', 'distribution_status', 'Distribution Status'),
  ('guard_list', 'other_remarks_distribution', 'Other Remarks - Distribution'),
  ('guard_list', 'group_created', 'Group Created'),
  ('guard_list', 'deduction_shared', 'Deduction Shared'),
  ('guard_list', 'deduction_remarks_others', 'Deduction Remarks Others'),
  ('guard_list', 'final_deduction_remarks', 'Final Deduction Remarks'),
  ('guard_list', 'final_deduction_remarks_others', 'Final Deduction Remarks Others'),
  ('guard_list', 'max_guard_list', 'Max Guard List'),
  ('guard_list', 'pm_remarks', 'PM Remarks'),
  ('guard_list', 'age_less_than_18', 'Age Less Than 18'),
  ('guard_list', 'vendor_email', 'Vendor Email'),
  ('guard_list', 'ach_email', 'ACH Email'),
  ('guard_list', 'super_viser_no_saved', 'Super viser No Saved'),
  ('guard_list', 'city_head_no_saved', 'City Head No Saved'),
  ('guard_list', 'intraactive_video', 'Intraactive Video'),
  ('guard_list', 'project_code_calc', 'Project Code'),
  ('guard_list', 'state_calc', 'State'),
  ('guard_list', 'city_calc', 'City'),
  ('guard_list', 'vendor_name', 'Vendor Name'),
  ('guard_list', 'vendor_number', 'Vendor Number'),
  ('guard_list', 'vm_name', 'VM Name'),
  ('guard_list', 'city_head_name', 'City Head Name'),
  ('guard_list', 'city_head_number', 'City head Number'),
  ('guard_list', 'total_center', 'Total Center'),
  ('guard_list', 'total_manpower', 'Total Manpower'),
  ('guard_list', 'h_g_pending', 'H G Pending'),
  ('guard_list', 'all_g_pending', 'All G Pending'),
  ('guard_list', 'total_head_guards_recieved', 'Total Head Guards Recieved'),
  ('guard_list', 'total_guards_recieved', 'Total Guards Recieved'),
  ('guard_list', 'pending_head_guards', 'Pending Head Guards'),
  ('guard_list', 'pending_guards', 'Pending Guards'),
  ('guard_list', 'pending_guards_calc', 'Pending Guards (%)'),
  ('guard_list', 'h_guard_confirmed', 'H Guard Confirmed'),
  ('guard_list', 'going', 'Going'),
  ('guard_list', 'reject', 'Reject'),
  ('guard_list', 'not_connect', 'Not Connect'),
  ('guard_list', 'calling_pending', 'Calling Pending'),
  ('guard_list', 'seqrview_onboard', 'SeqrView Onboard'),
  ('guard_list', 'pm_name', 'PM Name'),
  ('guard_list', 'rm_name', 'RM Name'),
  ('guard_list', 'am_id', 'AM ID'),
  ('guard_list', 'am_name', 'AM Name'),
  ('guard_list', 'am_number', 'AM Number'),
  ('guard_list', 'am_email', 'AM Email'),
  ('guard_list', 'mock_done', 'Mock Done'),
  ('guard_list', 'pending_mock', 'Pending Mock'),
  ('guard_list', 'pending_mock_calc', 'Pending Mock %'),
  ('guard_list', 'seqrview_onboard_calc', 'SeqrView Onboard %'),
  ('guard_list', 'seqrview_onboard_day1', 'SeqrView Onboard Day1'),
  ('guard_list', 'seqrview_onboard_day2', 'SeqrView Onboard Day2'),
  ('op_list', 'total_supervisor_as_per_vm', 'Total Supervisor as per VM'),
  ('op_list', 'total_op_as_per_vm', 'Total OP as per VM'),
  ('op_list', 'supervisor_google_sheet', 'Supervisor Google Sheet'),
  ('op_list', 'op_google_sheet', 'OP Google Sheet'),
  ('op_list', 'supervisor_pending_as_per_google_sheet', 'Supervisor pending - as per Google Sheet'),
  ('op_list', 'op_pending_as_per_google_sheet', 'OP Pending As per Google Sheet'),
  ('op_list', 'center_with_0_login', 'Center with 0 Login'),
  ('op_list', 'operator_list_status', 'Operator List Status'),
  ('op_list', 'remarks', 'Remarks'),
  ('op_list', 'rm_mapping', 'RM Mapping'),
  ('op_list', 'am_mapping', 'AM Mapping'),
  ('op_list', 'experience_fresher', 'Experience/Fresher'),
  ('op_list', 'group_created', 'Group Created'),
  ('op_list', 'mock_date', 'Mock Date'),
  ('op_list', 'mock_time_remarks', 'Mock Time / Remarks'),
  ('op_list', 'device_distribution', 'Device Distribution'),
  ('op_list', 'device_distribution_remarks', 'Device distribution Remarks'),
  ('op_list', 'training_date', 'Training date'),
  ('op_list', 'training_time_remarks', 'Training Time / Remarks'),
  ('op_list', 'csr_consignee_name', 'CSR Consignee Name'),
  ('op_list', 'csr_consignee_contact_no', 'CSR Consignee Contact No.'),
  ('op_list', 'address_with_pin_code', 'ADDRESS / WITH PIN CODE'),
  ('op_list', 'pin_code', 'PIN CODE'),
  ('op_list', 'ready_for_dispatch', 'Ready for Dispatch'),
  ('op_list', 'docket_number', 'DOCKET NUMBER'),
  ('op_list', 'csr_status', 'CSR Status'),
  ('op_list', 'handover_audit_date', 'Handover Audit Date'),
  ('op_list', 'max_op_list_received', 'Max Op List Received'),
  ('op_list', 'manpower_details_received_on_time', 'Manpower details received on time'),
  ('op_list', 'replacement_provided', 'Replacement provided'),
  ('op_list', 'mock_rating', 'Mock Rating'),
  ('op_list', 'manpower_training_done', 'Manpower training done'),
  ('op_list', 'unique_op_profiles_center', 'Unique OP profiles / Center'),
  ('op_list', 'device_damages_losses_delays', 'Device Damages / Losses / delays'),
  ('op_list', 'over_all_rating', 'Over all Rating'),
  ('op_list', 'vendor_email', 'Vendor Email'),
  ('op_list', 'ach_email', 'ACH Email'),
  ('op_list', 'age_18', 'Age < 18'),
  ('op_list', 'project_code_calc', 'Project Code'),
  ('op_list', 'state_calc', 'State'),
  ('op_list', 'city_calc', 'City'),
  ('op_list', 'vendor_name', 'Vendor Name'),
  ('op_list', 'vendor_number', 'Vendor Number'),
  ('op_list', 'vc_name', 'VC Name'),
  ('op_list', 'vm_name', 'VM Name'),
  ('op_list', 'city_head_name', 'City head Name'),
  ('op_list', 'city_head_number', 'City head Number'),
  ('op_list', 'days_total_center', 'Days Total Center'),
  ('op_list', 'max_all_days', 'Max All Days'),
  ('op_list', 'sup_pending_as_per_vm', 'SUP Pending As per VM'),
  ('op_list', 'op_pending_as_per_vm', 'OP Pending As per VM'),
  ('op_list', 'seqrview_onboard', 'SeqrView Onboard'),
  ('op_list', 'total_supervisor_received', 'Total Supervisor Received'),
  ('op_list', 'total_op_received', 'Total OP Received'),
  ('op_list', 'pending_supervisor', 'Pending Supervisor'),
  ('op_list', 'pending_op', 'Pending OP'),
  ('op_list', 'supervisor_confirmed', 'Supervisor Confirmed'),
  ('op_list', 'going', 'Going'),
  ('op_list', 'reject', 'Reject'),
  ('op_list', 'not_connect', 'Not Connect'),
  ('op_list', 'calling_mnp_pending', 'Calling/ Mnp Pending'),
  ('op_list', 'pending', 'Pending %'),
  ('op_list', 'device', '# Device'),
  ('op_list', 'devices_data_download', '# Devices Data Download'),
  ('op_list', 'pending_download', '# Pending Download'),
  ('op_list', 'devices_transaction_done', '# Devices Transaction Done'),
  ('op_list', 'pending_transaction', '# Pending Transaction'),
  ('op_list', 'less_than_op', 'Less Than OP'),
  ('op_list', 'total_calling_done', 'Total Calling Done'),
  ('op_list', 'total_calling_pending', 'Total Calling Pending'),
  ('op_list', 'pm_name', 'PM Name'),
  ('op_list', 'rm_name', 'RM Name'),
  ('op_list', 'am_id', 'AM ID'),
  ('op_list', 'am_name', 'AM Name'),
  ('op_list', 'am_number', 'AM Number'),
  ('op_list', 'am_email', 'AM Email'),
  ('op_list', 'mock_done', 'Mock Done'),
  ('op_list', 'pending_mock', 'Pending Mock'),
  ('op_list', 'pending_mock_calc', 'Pending Mock %'),
  ('op_list', 'seqrview_onboard_calc', 'SeqrView Onboard %'),
  ('op_list', 'seqrview_onboard_day1', 'SeqrView Onboard Day1'),
  ('op_list', 'seqrview_onboard_day2', 'SeqrView Onboard Day2')
on conflict (scope, key) do update set label = excluded.label;
comment on column public.operator_calling."distance" is 'Distance';
comment on column public.operator_calling."ai_calling_status" is 'AI Calling Status';
comment on column public.operator_calling."recording_url" is 'Recording URL';
comment on column public.operator_calling."seqrview_status" is 'SeQRView Status';
comment on column public.operator_calling."seqrview_onboarded_on" is 'SeQRView Onboarded On';
comment on column public.operator_calling."biometric_designation" is 'Biometric Designation';
comment on column public.operator_calling."experience" is 'Experience';
comment on column public.operator_calling."biometric_operator_name" is 'Biometric Operator Name';
comment on column public.operator_calling."biometric_operator_number" is 'Biometric Operator Number';
comment on column public.operator_calling."biometric_calling_status" is 'Biometric Calling Status';
comment on column public.operator_calling."biometric_has_smartphone_app" is 'Biometric has Smartphone/App';
comment on column public.operator_calling."mode_of_transport" is 'Mode of Transport';
comment on column public.operator_calling."reaching_time_on_exam" is 'Reaching Time on Exam';
comment on column public.operator_calling."remarks" is 'Remarks';
comment on column public.operator_calling."aadhar_card_no" is 'Aadhar card No.';
comment on column public.operator_calling."aadhar_card_no_valid_not_valid" is 'Aadhar card No. Valid / Not Valid';
comment on column public.operator_calling."selfie_received" is 'Selfie Received';
comment on column public.operator_calling."aadhar_photo" is 'Aadhar Photo';
comment on column public.operator_calling."gender" is 'Gender';
comment on column public.operator_calling."age" is 'Age';
comment on column public.operator_calling."father_name" is 'Father Name';
comment on column public.operator_calling."date_of_birth" is 'Date Of Birth';
comment on column public.operator_calling."address" is 'Address';
comment on column public.operator_calling."manpower_rate" is 'Manpower Rate';
comment on column public.operator_calling."seqrview_address" is 'Seqrview Address';
comment on column public.operator_calling."seqview_number" is 'SeqView Number';
comment on column public.operator_calling."seqrview_onboard" is 'SeqrView Onboard';
comment on column public.operator_calling."seqrview_dob" is 'SeqrView DOB';
comment on column public.operator_calling."seqrview_name" is 'SeqrView Name';
comment on column public.operator_calling."new_onboard" is 'New Onboard';
comment on column public.operator_calling."training_video_watched" is 'Training Video Watched';
comment on column public.operator_calling."video_watched_count" is 'Video Watched Count';
comment on column public.operator_calling."video_watched_status" is 'Video Watched Status';
comment on column public.operator_calling."final_status" is 'Final Status';
comment on column public.operator_calling."onboarded" is 'Onboarded';
comment on column public.operator_calling."new_on_boarded" is 'New On Boarded';
comment on column public.operator_calling."ai_calling" is 'AI Calling';
comment on column public.operator_calling."project_code_calc" is 'Project Code';
comment on column public.operator_calling."op" is 'OP #';
comment on column public.operator_calling."client_code" is 'Client Code';
comment on column public.operator_calling."center_code_calc" is 'Center Code';
comment on column public.operator_calling."center_name" is 'Center Name';
comment on column public.operator_calling."city_calc" is 'City';
comment on column public.operator_calling."state_calc" is 'State';
comment on column public.operator_calling."rm_name" is 'RM Name';
comment on column public.operator_calling."am_id" is 'AM ID';
comment on column public.operator_calling."am_name" is 'AM Name';
comment on column public.operator_calling."vendor_name" is 'Vendor Name';
comment on column public.operator_calling."zm_name" is 'ZM Name';
comment on column public.operator_calling."ach_name_no" is 'ACH Name & No';
comment on column public.operator_calling."total_shift" is 'Total Shift';
comment on column public.operator_calling."exam_date_calc" is 'Exam Date';
comment on column public.operator_calling."key" is 'Key';
comment on column public.mock_calling."material_status" is 'Material Status';
comment on column public.mock_calling."re_mock_status" is 'RE Mock Status';
comment on column public.mock_calling."mock_date_by_client" is 'Mock Date By Client';
comment on column public.mock_calling."mock_time_by_client" is 'Mock Time By Client';
comment on column public.mock_calling."mock_person_name" is 'Mock Person Name';
comment on column public.mock_calling."mock_person_number" is 'Mock Person Number';
comment on column public.mock_calling."mock_calling_confirmation" is 'Mock Calling Confirmation';
comment on column public.mock_calling."reaching_time_on_mock" is 'Reaching Time on Mock';
comment on column public.mock_calling."remarks" is 'Remarks';
comment on column public.mock_calling."fri_vendor" is 'Fri Vendor';
comment on column public.mock_calling."ops_view_selfie_upload" is 'OPS View Selfie Upload';
comment on column public.mock_calling."ops_view_mock_report" is 'OPS View Mock Report';
comment on column public.mock_calling."final_mock" is 'Final Mock';
comment on column public.mock_calling."mock_attendance" is 'Mock Attendance';
comment on column public.mock_calling."mock_report" is 'Mock Report';
comment on column public.mock_calling."biometric_counter_location_identify" is 'Biometric Counter Location Identify';
comment on column public.mock_calling."location_photo_received" is 'Location Photo Received';
comment on column public.mock_calling."wifi_availability_status" is 'WIFI Availability Status';
comment on column public.mock_calling."center_issues" is 'Center Issues';
comment on column public.mock_calling."remarks_for_center_issues" is 'Remarks for Center issues';
comment on column public.mock_calling."mock_confirmed_from_csup_observer" is 'Mock Confirmed from CSUP / Observer';
comment on column public.mock_calling."mock_confirmation_remarks" is 'Mock Confirmation Remarks';
comment on column public.mock_calling."remarks_if_any" is 'Remarks (if any)';
comment on column public.mock_calling."sent_ms1" is 'Sent';
comment on column public.mock_calling."received_mr1" is 'Received';
comment on column public.mock_calling."sent_ms2" is 'Sent';
comment on column public.mock_calling."received_mr2" is 'Received';
comment on column public.mock_calling."sent_ms3" is 'Sent';
comment on column public.mock_calling."received_mr3" is 'Received';
comment on column public.mock_calling."sent_ms4" is 'Sent';
comment on column public.mock_calling."received_mr4" is 'Received';
comment on column public.mock_calling."sent_ms5" is 'Sent';
comment on column public.mock_calling."received_mr5" is 'Received';
comment on column public.mock_calling."sent_ms6" is 'Sent';
comment on column public.mock_calling."received_mr6" is 'Received';
comment on column public.mock_calling."sent_ms7" is 'Sent';
comment on column public.mock_calling."received_mr7" is 'Received';
comment on column public.mock_calling."sent_ms8" is 'Sent';
comment on column public.mock_calling."received_mr8" is 'Received';
comment on column public.mock_calling."sent_ms9" is 'Sent';
comment on column public.mock_calling."received_mr9" is 'Received';
comment on column public.mock_calling."sent_ms10" is 'Sent';
comment on column public.mock_calling."received_mr10" is 'Received';
comment on column public.mock_calling."sent_ms11" is 'Sent';
comment on column public.mock_calling."received_mr11" is 'Received';
comment on column public.mock_calling."sent_ms12" is 'Sent';
comment on column public.mock_calling."received_mr12" is 'Received';
comment on column public.mock_calling."fri_rm" is 'FRI RM';
comment on column public.mock_calling."fri_material_status" is 'Fri Material Status';
comment on column public.mock_calling."cso_vendor" is 'CSO Vendor';
comment on column public.mock_calling."cso_rm" is 'CSO RM';
comment on column public.mock_calling."distance" is 'Distance';
comment on column public.mock_calling."faq_count" is 'FAQ Count';
comment on column public.mock_calling."remock_status" is 'REMOCK Status';
comment on column public.mock_calling."project_code_calc" is 'Project Code';
comment on column public.mock_calling."client_code" is 'Client Code';
comment on column public.mock_calling."center_code_calc" is 'Center Code';
comment on column public.mock_calling."center_name" is 'Center Name';
comment on column public.mock_calling."city_calc" is 'City';
comment on column public.mock_calling."state_calc" is 'State';
comment on column public.mock_calling."rm_name" is 'RM Name';
comment on column public.mock_calling."am_id" is 'AM ID';
comment on column public.mock_calling."am_name" is 'AM Name';
comment on column public.mock_calling."vendor_name" is 'Vendor Name';
comment on column public.mock_calling."vm_name" is 'VM Name';
comment on column public.mock_calling."ach_name_no" is 'ACH Name & No';
comment on column public.mock_calling."csup_name_number" is 'CSUP Name / Number';
comment on column public.mock_calling."dr_name_no" is 'DR Name & No';
comment on column public.mock_calling."total_opr" is 'Total Opr';
comment on column public.mock_calling."vc_name" is 'VC NAME';
comment on column public.mock_calling."supervisor_name_no" is 'Supervisor Name / No';
comment on column public.mock_calling."exam_date_calc" is 'Exam Date';
comment on column public.mock_calling."exam_dates" is 'Exam Dates';
comment on column public.tv_data_download_calling."device_distribution_status_validation_by_sup" is 'Device Distribution status Validation by Supervisor';
comment on column public.tv_data_download_calling."ddd_remarks_time_shared_by_op" is 'DDD Remarks (Time Shared by OP)';
comment on column public.tv_data_download_calling."device_person_name_no" is 'Device Person Name & No';
comment on column public.tv_data_download_calling."id_received" is 'ID Received';
comment on column public.tv_data_download_calling."jacket_received" is 'Jacket Received';
comment on column public.tv_data_download_calling."hollogram_received" is 'Hollogram Received';
comment on column public.tv_data_download_calling."startek_device" is 'STARTEK Device';
comment on column public.tv_data_download_calling."authority_letter_received" is 'Authority Letter Received';
comment on column public.tv_data_download_calling."device" is '# Device';
comment on column public.tv_data_download_calling."devices_data_download" is '# Devices Data Download';
comment on column public.tv_data_download_calling."devices_transaction_done" is '# Devices Transaction Done';
comment on column public.tv_data_download_calling."unique_bio_device" is '# Unique Bio Device';
comment on column public.tv_data_download_calling."unique_aadhar_transaction" is '# Unique Aadhar Transaction';
comment on column public.tv_data_download_calling."training_video_received" is 'Training Video Received';
comment on column public.tv_data_download_calling."bio_operator_count" is '# Bio Operator Count';
comment on column public.tv_data_download_calling."training_photos_received" is 'Training Photos Received';
comment on column public.tv_data_download_calling."project_code_calc" is 'Project Code';
comment on column public.tv_data_download_calling."client_code" is 'Client Code';
comment on column public.tv_data_download_calling."center_code_calc" is 'Center Code';
comment on column public.tv_data_download_calling."center_name" is 'Center Name';
comment on column public.tv_data_download_calling."city_calc" is 'City';
comment on column public.tv_data_download_calling."state_calc" is 'State';
comment on column public.tv_data_download_calling."rm_name" is 'RM Name';
comment on column public.tv_data_download_calling."am_id" is 'AM ID';
comment on column public.tv_data_download_calling."am_name" is 'AM Name';
comment on column public.tv_data_download_calling."vendor_name" is 'Vendor Name';
comment on column public.tv_data_download_calling."vm_name" is 'VM Name';
comment on column public.tv_data_download_calling."ach_name_no" is 'ACH Name & No';
comment on column public.tv_data_download_calling."csup_name_number" is 'CSUP Name / Number';
comment on column public.tv_data_download_calling."total_operator" is 'Total Operator';
comment on column public.tv_data_download_calling."supervisor_name_no" is 'Supervisor Name & No';
comment on column public.tv_data_download_calling."exam_date_calc" is 'Exam Date';
comment on column public.tv_data_download_calling."exam_dates" is 'Exam Dates';
comment on column public.tv_data_download_calling."pending_data_download_devices" is '# Pending Data Download Devices';
comment on column public.tv_data_download_calling."dd_less_than_op" is 'DD Less Than OP';
comment on column public.tv_data_download_calling."devices_transaction_pending" is '# Devices Transaction Pending';
comment on column public.tv_data_download_calling."pending_transation_less_then_op" is 'Pending Transation - Less then OP';
comment on column public.tv_data_download_calling."uniless_than_op_unique_device" is 'UniLess than OP Unique Device';
comment on column public.exam_day_calling."ai_eta_ae1" is 'AI ETA';
comment on column public.exam_day_calling."eta" is 'ETA';
comment on column public.exam_day_calling."manpower_reached" is 'Manpower Reached';
comment on column public.exam_day_calling."ai_eta_ae2" is 'AI ETA';
comment on column public.exam_day_calling."ai_principal_confirmation" is 'AI Principal Confirmation';
comment on column public.exam_day_calling."m_reached_fri" is 'M Reached FRI';
comment on column public.exam_day_calling."f_reached_fri" is 'F Reached FRI';
comment on column public.exam_day_calling."crowd_baggage" is 'Crowd/Baggage';
comment on column public.exam_day_calling."cso_reached" is 'CSO Reached';
comment on column public.exam_day_calling."bio_op_reached_by_cso" is 'Bio OP Reached By CSO';
comment on column public.exam_day_calling."startek" is 'Startek';
comment on column public.exam_day_calling."lan_connector" is 'Lan Connector';
comment on column public.exam_day_calling."cctv_cam_count" is 'CCTV Cam Count';
comment on column public.exam_day_calling."csr_s1" is 'CSR S1';
comment on column public.exam_day_calling."csr_remarks_s1" is 'CSR Remarks S1';
comment on column public.exam_day_calling."csr_s2" is 'CSR S2';
comment on column public.exam_day_calling."csr_remarks_s2" is 'CSR Remarks S2';
comment on column public.exam_day_calling."csr_s3" is 'CSR S3';
comment on column public.exam_day_calling."csr_remarks_s3" is 'CSR Remarks S3';
comment on column public.exam_day_calling."csr_s4" is 'CSR S4';
comment on column public.exam_day_calling."csr_remarks_s4" is 'CSR Remarks S4';
comment on column public.exam_day_calling."csr_s5" is 'CSR S5';
comment on column public.exam_day_calling."csr_remarks_s5" is 'CSR Remarks S5';
comment on column public.exam_day_calling."csr_s6" is 'CSR S6';
comment on column public.exam_day_calling."csr_remarks_s6" is 'CSR Remarks S6';
comment on column public.exam_day_calling."csr_s7" is 'CSR S7';
comment on column public.exam_day_calling."csr_remarks_s7" is 'CSR Remarks S7';
comment on column public.exam_day_calling."csr_s8" is 'CSR S8';
comment on column public.exam_day_calling."csr_remarks_s8" is 'CSR Remarks S8';
comment on column public.exam_day_calling."csr_remarks" is 'CSR Remarks';
comment on column public.exam_day_calling."center_issues_highlighted_during_exam" is 'Center Issues Highlighted During exam';
comment on column public.exam_day_calling."actual_time_manual_time_1st" is 'Actual Time (Manual Time 1st)';
comment on column public.exam_day_calling."actual_time_manual_time_last" is 'Actual Time (Manual Time Last)';
comment on column public.exam_day_calling."exit_selfie" is 'Exit Selfie';
comment on column public.exam_day_calling."exam_code" is 'Exam Code';
comment on column public.exam_day_calling."username" is 'Username';
comment on column public.exam_day_calling."password" is 'Password';
comment on column public.exam_day_calling."ai_eta_url" is 'AI ETA URL';
comment on column public.exam_day_calling."time_stamp_1" is 'Time Stamp 1';
comment on column public.exam_day_calling."time_stamp_2" is 'Time Stamp 2';
comment on column public.exam_day_calling."ai_eta_status" is 'AI ETA Status';
comment on column public.exam_day_calling."op_profile" is 'OP Profile';
comment on column public.exam_day_calling."opsview_status_total_task" is 'Opsview Status Total Task';
comment on column public.exam_day_calling."opsview_status_task_done" is 'Opsview Status Task Done';
comment on column public.exam_day_calling."project_code_calc" is 'Project Code';
comment on column public.exam_day_calling."client_code" is 'Client Code';
comment on column public.exam_day_calling."center_code_calc" is 'Center Code';
comment on column public.exam_day_calling."center_name" is 'Center Name';
comment on column public.exam_day_calling."city_calc" is 'City';
comment on column public.exam_day_calling."state_calc" is 'State';
comment on column public.exam_day_calling."rm_name" is 'RM Name';
comment on column public.exam_day_calling."am_id" is 'AM ID';
comment on column public.exam_day_calling."am_name" is 'AM Name';
comment on column public.exam_day_calling."vendor_name" is 'Vendor Name';
comment on column public.exam_day_calling."vm_name" is 'VM Name';
comment on column public.exam_day_calling."ach_name_no" is 'ACH Name & No';
comment on column public.exam_day_calling."csup_name_number" is 'CSUP Name / Number';
comment on column public.exam_day_calling."dr_name_no" is 'DR Name & No';
comment on column public.exam_day_calling."jco_rm" is 'JCO RM';
comment on column public.exam_day_calling."jco_name_no" is 'JCO Name & No';
comment on column public.exam_day_calling."vc_name" is 'VC Name';
comment on column public.exam_day_calling."fri_rm" is 'FRI RM';
comment on column public.exam_day_calling."fri_name_no" is 'FRI Name & NO';
comment on column public.exam_day_calling."fri_vendor" is 'Fri Vendor';
comment on column public.exam_day_calling."bio_rm" is 'Bio RM';
comment on column public.exam_day_calling."bio_name_no" is 'Bio Name & No';
comment on column public.exam_day_calling."supervisor_name_number" is 'Supervisor Name & Number';
comment on column public.exam_day_calling."opr_name_no_1" is 'Opr Name & No 1';
comment on column public.exam_day_calling."exam_date_calc" is 'Exam Date';
comment on column public.exam_day_calling."shift" is 'Shift';
comment on column public.exam_day_calling."total_shift" is 'Total Shift';
comment on column public.exam_day_calling."total_operator" is 'Total Operator';
comment on column public.exam_day_calling."bio_op_difference_pending_partial_completed" is 'Bio OP Difference (Pending/Partial/Completed)';
comment on column public.exam_day_calling."tab" is 'TAB';
comment on column public.exam_day_calling."fps" is 'FPS';
comment on column public.exam_day_calling."iris" is 'IRIS';
comment on column public.exam_day_calling."otg" is 'OTG';
comment on column public.exam_day_calling."hologram" is 'Hologram';
comment on column public.exam_day_calling."id_card" is 'ID CARD';
comment on column public.exam_day_calling."supervisor_no" is 'Supervisor no.';
comment on column public.guard_list."total_h_guard_as_per_vm" is 'Total H Guard as per VM';
comment on column public.guard_list."total_guard_as_per_vm" is 'Total Guard as per VM';
comment on column public.guard_list."h_guards_google_sheet" is 'H Guards - Google Sheet';
comment on column public.guard_list."guards_google_sheet" is 'Guards Google Sheet';
comment on column public.guard_list."h_guards_pending_as_per_google_sheet" is 'H Guards pending - as per Google Sheet';
comment on column public.guard_list."guards_pending_as_per_google_sheet" is 'Guards Pending As per Google Sheet';
comment on column public.guard_list."list_status" is 'List Status';
comment on column public.guard_list."vendor_rating" is 'Vendor rating';
comment on column public.guard_list."uniform_status" is 'Uniform Status';
comment on column public.guard_list."mail_status" is 'Mail Status';
comment on column public.guard_list."am_mapping" is 'AM Mapping';
comment on column public.guard_list."experience_fresher" is 'Experience/Fresher';
comment on column public.guard_list."mock_issues_with_vendor" is 'Mock Issues With Vendor';
comment on column public.guard_list."mock_date" is 'Mock Date';
comment on column public.guard_list."remarks" is 'Remarks';
comment on column public.guard_list."gp_remarks" is 'GP Remarks';
comment on column public.guard_list."csr_consignee_name" is 'CSR Consignee Name';
comment on column public.guard_list."csr_consignee_contact_no" is 'CSR Consignee Contact No.';
comment on column public.guard_list."address_with_pin_code" is 'ADDRESS / WITH PIN CODE';
comment on column public.guard_list."pin_code" is 'PIN CODE';
comment on column public.guard_list."ready_for_dispatch" is 'Ready for Dispatch';
comment on column public.guard_list."docate_number" is 'Docate Number';
comment on column public.guard_list."csr_status" is 'CSR Status';
comment on column public.guard_list."handover_audit_date" is 'Handover Audit Date';
comment on column public.guard_list."uniform_remarks" is 'Uniform Remarks';
comment on column public.guard_list."training_video_recieved" is 'Training Video Recieved';
comment on column public.guard_list."training_video_date" is 'Training Video Date';
comment on column public.guard_list."head_guard_count" is 'Head Guard Count';
comment on column public.guard_list."frisking_done_sticker_delivery" is 'Frisking Done Sticker Delivery';
comment on column public.guard_list."frisking_done_sticker_delivery_status_rm" is 'Frisking Done Sticker Delivery Status RM';
comment on column public.guard_list."distribution_status" is 'Distribution Status';
comment on column public.guard_list."other_remarks_distribution" is 'Other Remarks - Distribution';
comment on column public.guard_list."group_created" is 'Group Created';
comment on column public.guard_list."deduction_shared" is 'Deduction Shared';
comment on column public.guard_list."deduction_remarks_others" is 'Deduction Remarks Others';
comment on column public.guard_list."final_deduction_remarks" is 'Final Deduction Remarks';
comment on column public.guard_list."final_deduction_remarks_others" is 'Final Deduction Remarks Others';
comment on column public.guard_list."max_guard_list" is 'Max Guard List';
comment on column public.guard_list."pm_remarks" is 'PM Remarks';
comment on column public.guard_list."age_less_than_18" is 'Age Less Than 18';
comment on column public.guard_list."vendor_email" is 'Vendor Email';
comment on column public.guard_list."ach_email" is 'ACH Email';
comment on column public.guard_list."super_viser_no_saved" is 'Super viser No Saved';
comment on column public.guard_list."city_head_no_saved" is 'City Head No Saved';
comment on column public.guard_list."intraactive_video" is 'Intraactive Video';
comment on column public.guard_list."project_code_calc" is 'Project Code';
comment on column public.guard_list."state_calc" is 'State';
comment on column public.guard_list."city_calc" is 'City';
comment on column public.guard_list."vendor_name" is 'Vendor Name';
comment on column public.guard_list."vendor_number" is 'Vendor Number';
comment on column public.guard_list."vm_name" is 'VM Name';
comment on column public.guard_list."city_head_name" is 'City Head Name';
comment on column public.guard_list."city_head_number" is 'City head Number';
comment on column public.guard_list."total_center" is 'Total Center';
comment on column public.guard_list."total_manpower" is 'Total Manpower';
comment on column public.guard_list."h_g_pending" is 'H G Pending';
comment on column public.guard_list."all_g_pending" is 'All G Pending';
comment on column public.guard_list."total_head_guards_recieved" is 'Total Head Guards Recieved';
comment on column public.guard_list."total_guards_recieved" is 'Total Guards Recieved';
comment on column public.guard_list."pending_head_guards" is 'Pending Head Guards';
comment on column public.guard_list."pending_guards" is 'Pending Guards';
comment on column public.guard_list."pending_guards_calc" is 'Pending Guards (%)';
comment on column public.guard_list."h_guard_confirmed" is 'H Guard Confirmed';
comment on column public.guard_list."going" is 'Going';
comment on column public.guard_list."reject" is 'Reject';
comment on column public.guard_list."not_connect" is 'Not Connect';
comment on column public.guard_list."calling_pending" is 'Calling Pending';
comment on column public.guard_list."seqrview_onboard" is 'SeqrView Onboard';
comment on column public.guard_list."pm_name" is 'PM Name';
comment on column public.guard_list."rm_name" is 'RM Name';
comment on column public.guard_list."am_id" is 'AM ID';
comment on column public.guard_list."am_name" is 'AM Name';
comment on column public.guard_list."am_number" is 'AM Number';
comment on column public.guard_list."am_email" is 'AM Email';
comment on column public.guard_list."mock_done" is 'Mock Done';
comment on column public.guard_list."pending_mock" is 'Pending Mock';
comment on column public.guard_list."pending_mock_calc" is 'Pending Mock %';
comment on column public.guard_list."seqrview_onboard_calc" is 'SeqrView Onboard %';
comment on column public.guard_list."seqrview_onboard_day1" is 'SeqrView Onboard Day1';
comment on column public.guard_list."seqrview_onboard_day2" is 'SeqrView Onboard Day2';
comment on column public.op_list."total_supervisor_as_per_vm" is 'Total Supervisor as per VM';
comment on column public.op_list."total_op_as_per_vm" is 'Total OP as per VM';
comment on column public.op_list."supervisor_google_sheet" is 'Supervisor Google Sheet';
comment on column public.op_list."op_google_sheet" is 'OP Google Sheet';
comment on column public.op_list."supervisor_pending_as_per_google_sheet" is 'Supervisor pending - as per Google Sheet';
comment on column public.op_list."op_pending_as_per_google_sheet" is 'OP Pending As per Google Sheet';
comment on column public.op_list."center_with_0_login" is 'Center with 0 Login';
comment on column public.op_list."operator_list_status" is 'Operator List Status';
comment on column public.op_list."remarks" is 'Remarks';
comment on column public.op_list."rm_mapping" is 'RM Mapping';
comment on column public.op_list."am_mapping" is 'AM Mapping';
comment on column public.op_list."experience_fresher" is 'Experience/Fresher';
comment on column public.op_list."group_created" is 'Group Created';
comment on column public.op_list."mock_date" is 'Mock Date';
comment on column public.op_list."mock_time_remarks" is 'Mock Time / Remarks';
comment on column public.op_list."device_distribution" is 'Device Distribution';
comment on column public.op_list."device_distribution_remarks" is 'Device distribution Remarks';
comment on column public.op_list."training_date" is 'Training date';
comment on column public.op_list."training_time_remarks" is 'Training Time / Remarks';
comment on column public.op_list."csr_consignee_name" is 'CSR Consignee Name';
comment on column public.op_list."csr_consignee_contact_no" is 'CSR Consignee Contact No.';
comment on column public.op_list."address_with_pin_code" is 'ADDRESS / WITH PIN CODE';
comment on column public.op_list."pin_code" is 'PIN CODE';
comment on column public.op_list."ready_for_dispatch" is 'Ready for Dispatch';
comment on column public.op_list."docket_number" is 'DOCKET NUMBER';
comment on column public.op_list."csr_status" is 'CSR Status';
comment on column public.op_list."handover_audit_date" is 'Handover Audit Date';
comment on column public.op_list."max_op_list_received" is 'Max Op List Received';
comment on column public.op_list."manpower_details_received_on_time" is 'Manpower details received on time';
comment on column public.op_list."replacement_provided" is 'Replacement provided';
comment on column public.op_list."mock_rating" is 'Mock Rating';
comment on column public.op_list."manpower_training_done" is 'Manpower training done';
comment on column public.op_list."unique_op_profiles_center" is 'Unique OP profiles / Center';
comment on column public.op_list."device_damages_losses_delays" is 'Device Damages / Losses / delays';
comment on column public.op_list."over_all_rating" is 'Over all Rating';
comment on column public.op_list."vendor_email" is 'Vendor Email';
comment on column public.op_list."ach_email" is 'ACH Email';
comment on column public.op_list."age_18" is 'Age < 18';
comment on column public.op_list."project_code_calc" is 'Project Code';
comment on column public.op_list."state_calc" is 'State';
comment on column public.op_list."city_calc" is 'City';
comment on column public.op_list."vendor_name" is 'Vendor Name';
comment on column public.op_list."vendor_number" is 'Vendor Number';
comment on column public.op_list."vc_name" is 'VC Name';
comment on column public.op_list."vm_name" is 'VM Name';
comment on column public.op_list."city_head_name" is 'City head Name';
comment on column public.op_list."city_head_number" is 'City head Number';
comment on column public.op_list."days_total_center" is 'Days Total Center';
comment on column public.op_list."max_all_days" is 'Max All Days';
comment on column public.op_list."sup_pending_as_per_vm" is 'SUP Pending As per VM';
comment on column public.op_list."op_pending_as_per_vm" is 'OP Pending As per VM';
comment on column public.op_list."seqrview_onboard" is 'SeqrView Onboard';
comment on column public.op_list."total_supervisor_received" is 'Total Supervisor Received';
comment on column public.op_list."total_op_received" is 'Total OP Received';
comment on column public.op_list."pending_supervisor" is 'Pending Supervisor';
comment on column public.op_list."pending_op" is 'Pending OP';
comment on column public.op_list."supervisor_confirmed" is 'Supervisor Confirmed';
comment on column public.op_list."going" is 'Going';
comment on column public.op_list."reject" is 'Reject';
comment on column public.op_list."not_connect" is 'Not Connect';
comment on column public.op_list."calling_mnp_pending" is 'Calling/ Mnp Pending';
comment on column public.op_list."pending" is 'Pending %';
comment on column public.op_list."device" is '# Device';
comment on column public.op_list."devices_data_download" is '# Devices Data Download';
comment on column public.op_list."pending_download" is '# Pending Download';
comment on column public.op_list."devices_transaction_done" is '# Devices Transaction Done';
comment on column public.op_list."pending_transaction" is '# Pending Transaction';
comment on column public.op_list."less_than_op" is 'Less Than OP';
comment on column public.op_list."total_calling_done" is 'Total Calling Done';
comment on column public.op_list."total_calling_pending" is 'Total Calling Pending';
comment on column public.op_list."pm_name" is 'PM Name';
comment on column public.op_list."rm_name" is 'RM Name';
comment on column public.op_list."am_id" is 'AM ID';
comment on column public.op_list."am_name" is 'AM Name';
comment on column public.op_list."am_number" is 'AM Number';
comment on column public.op_list."am_email" is 'AM Email';
comment on column public.op_list."mock_done" is 'Mock Done';
comment on column public.op_list."pending_mock" is 'Pending Mock';
comment on column public.op_list."pending_mock_calc" is 'Pending Mock %';
comment on column public.op_list."seqrview_onboard_calc" is 'SeqrView Onboard %';
comment on column public.op_list."seqrview_onboard_day1" is 'SeqrView Onboard Day1';
comment on column public.op_list."seqrview_onboard_day2" is 'SeqrView Onboard Day2';

-- Existing data: copy from the old shared table (the log trigger is attached afterwards, so this is not logged cell by cell)
insert into public.operator_calling(project_code, project_id, service, center_code, exam_date, op_no, "distance", "ai_calling_status", "recording_url", "seqrview_status", "seqrview_onboarded_on", "biometric_designation", "experience", "biometric_operator_name", "biometric_operator_number", "biometric_calling_status", "biometric_has_smartphone_app", "mode_of_transport", "reaching_time_on_exam", "remarks", "aadhar_card_no", "aadhar_card_no_valid_not_valid", "selfie_received", "aadhar_photo", "gender", "age", "father_name", "date_of_birth", "address", "manpower_rate", "seqrview_address", "seqview_number", "seqrview_onboard", "seqrview_dob", "seqrview_name", "new_onboard", "training_video_watched", "video_watched_count", "video_watched_status", "final_status", "onboarded", "new_on_boarded", "ai_calling", extra, created_at, updated_at)
select public.svc_pcode(se.project_code, se.service), se.project_code, se.service, split_part(se.row_key,'|',1),
       coalesce(nullif(p.details->'dates'->>split_part(se.row_key,'|',2)::int, '')::date, nullif(p.details->>'start','')::date + split_part(se.row_key,'|',2)::int, date '1900-01-01' + split_part(se.row_key,'|',2)::int), split_part(se.row_key,'|',3)::int, se.data->>'dist', se.data->>'aics', se.data->>'rec', se.data->>'sqst', se.data->>'sqon', se.data->>'des', se.data->>'exp', se.data->>'name', se.data->>'num', se.data->>'bcs', se.data->>'app', se.data->>'mot', se.data->>'rt', se.data->>'rem', se.data->>'aad', se.data->>'aadv', se.data->>'selfie', se.data->>'aadp', se.data->>'gen', se.data->>'age', se.data->>'fn', se.data->>'dob', se.data->>'addr', se.data->>'rate', se.data->>'sqa', se.data->>'sqn', se.data->>'sqo', se.data->>'sqd', se.data->>'sqname', se.data->>'newob', se.data->>'tvw', se.data->>'tvc', se.data->>'tvs', se.data->>'fin', se.data->>'onb', se.data->>'nonb', se.data->>'aic', se.data - array['dist', 'aics', 'rec', 'sqst', 'sqon', 'des', 'exp', 'name', 'num', 'bcs', 'app', 'mot', 'rt', 'rem', 'aad', 'aadv', 'selfie', 'aadp', 'gen', 'age', 'fn', 'dob', 'addr', 'rate', 'sqa', 'sqn', 'sqo', 'sqd', 'sqname', 'newob', 'tvw', 'tvc', 'tvs', 'fin', 'onb', 'nonb', 'aic'], coalesce(se.updated_at, now()), coalesce(se.updated_at, now())
from public.sheet_entries se join public.projects p on p.code = se.project_code
where se.sheet = 'Operator Calling' and se.row_key ~ '^[^|]+[|][0-9]+[|][0-9]+$' on conflict do nothing;
insert into public.mock_calling(project_code, project_id, service, center_code, "material_status", "re_mock_status", "mock_date_by_client", "mock_time_by_client", "mock_person_name", "mock_person_number", "mock_calling_confirmation", "reaching_time_on_mock", "remarks", "fri_vendor", "ops_view_selfie_upload", "ops_view_mock_report", "final_mock", "mock_attendance", "mock_report", "biometric_counter_location_identify", "location_photo_received", "wifi_availability_status", "center_issues", "remarks_for_center_issues", "mock_confirmed_from_csup_observer", "mock_confirmation_remarks", "remarks_if_any", "sent_ms1", "received_mr1", "sent_ms2", "received_mr2", "sent_ms3", "received_mr3", "sent_ms4", "received_mr4", "sent_ms5", "received_mr5", "sent_ms6", "received_mr6", "sent_ms7", "received_mr7", "sent_ms8", "received_mr8", "sent_ms9", "received_mr9", "sent_ms10", "received_mr10", "sent_ms11", "received_mr11", "sent_ms12", "received_mr12", "fri_rm", "fri_material_status", "cso_vendor", "cso_rm", "distance", "faq_count", "remock_status", extra, created_at, updated_at)
select public.svc_pcode(se.project_code, se.service), se.project_code, se.service, se.row_key, se.data->>'mat', se.data->>'rms', se.data->>'mdc', se.data->>'mtc', se.data->>'mpname', se.data->>'mpn', se.data->>'mcc', se.data->>'rtm', se.data->>'rem', se.data->>'fv', se.data->>'ovs', se.data->>'ovm', se.data->>'fm', se.data->>'ma', se.data->>'mrp', se.data->>'bcl', se.data->>'lpr', se.data->>'wifi', se.data->>'ci', se.data->>'cir', se.data->>'mcs', se.data->>'mcr', se.data->>'rem2', se.data->>'ms1', se.data->>'mr1', se.data->>'ms2', se.data->>'mr2', se.data->>'ms3', se.data->>'mr3', se.data->>'ms4', se.data->>'mr4', se.data->>'ms5', se.data->>'mr5', se.data->>'ms6', se.data->>'mr6', se.data->>'ms7', se.data->>'mr7', se.data->>'ms8', se.data->>'mr8', se.data->>'ms9', se.data->>'mr9', se.data->>'ms10', se.data->>'mr10', se.data->>'ms11', se.data->>'mr11', se.data->>'ms12', se.data->>'mr12', se.data->>'frm', se.data->>'fms', se.data->>'csv', se.data->>'csrm', se.data->>'dist', se.data->>'faq', se.data->>'rmk', se.data - array['mat', 'rms', 'mdc', 'mtc', 'mpname', 'mpn', 'mcc', 'rtm', 'rem', 'fv', 'ovs', 'ovm', 'fm', 'ma', 'mrp', 'bcl', 'lpr', 'wifi', 'ci', 'cir', 'mcs', 'mcr', 'rem2', 'ms1', 'mr1', 'ms2', 'mr2', 'ms3', 'mr3', 'ms4', 'mr4', 'ms5', 'mr5', 'ms6', 'mr6', 'ms7', 'mr7', 'ms8', 'mr8', 'ms9', 'mr9', 'ms10', 'mr10', 'ms11', 'mr11', 'ms12', 'mr12', 'frm', 'fms', 'csv', 'csrm', 'dist', 'faq', 'rmk'], coalesce(se.updated_at, now()), coalesce(se.updated_at, now())
from public.sheet_entries se join public.projects p on p.code = se.project_code
where se.sheet = 'Mock Calling' on conflict do nothing;
insert into public.tv_data_download_calling(project_code, project_id, service, center_code, "device_distribution_status_validation_by_sup", "ddd_remarks_time_shared_by_op", "device_person_name_no", "id_received", "jacket_received", "hollogram_received", "startek_device", "authority_letter_received", "device", "devices_data_download", "devices_transaction_done", "unique_bio_device", "unique_aadhar_transaction", "training_video_received", "bio_operator_count", "training_photos_received", extra, created_at, updated_at)
select public.svc_pcode(se.project_code, se.service), se.project_code, se.service, se.row_key, se.data->>'dvs', se.data->>'ddr', se.data->>'dpn', se.data->>'idr', se.data->>'jkr', se.data->>'hlr', se.data->>'stk', se.data->>'alr', se.data->>'dev', se.data->>'dd', se.data->>'trd', se.data->>'ub', se.data->>'ua', se.data->>'tvr', se.data->>'boc', se.data->>'tph', se.data - array['dvs', 'ddr', 'dpn', 'idr', 'jkr', 'hlr', 'stk', 'alr', 'dev', 'dd', 'trd', 'ub', 'ua', 'tvr', 'boc', 'tph'], coalesce(se.updated_at, now()), coalesce(se.updated_at, now())
from public.sheet_entries se join public.projects p on p.code = se.project_code
where se.sheet = 'TV Data Download Calling' on conflict do nothing;
-- older rows were saved per shift (center|day|S1, S2 ...): one row per center and exam date now, shifts combined (S1 wins on a clash)
insert into public.exam_day_calling(project_code, project_id, service, center_code, exam_date, "ai_eta_ae1", "eta", "manpower_reached", "ai_eta_ae2", "ai_principal_confirmation", "m_reached_fri", "f_reached_fri", "crowd_baggage", "cso_reached", "bio_op_reached_by_cso", "startek", "lan_connector", "cctv_cam_count", "csr_s1", "csr_remarks_s1", "csr_s2", "csr_remarks_s2", "csr_s3", "csr_remarks_s3", "csr_s4", "csr_remarks_s4", "csr_s5", "csr_remarks_s5", "csr_s6", "csr_remarks_s6", "csr_s7", "csr_remarks_s7", "csr_s8", "csr_remarks_s8", "csr_remarks", "center_issues_highlighted_during_exam", "actual_time_manual_time_1st", "actual_time_manual_time_last", "exit_selfie", "exam_code", "username", "password", "ai_eta_url", "time_stamp_1", "time_stamp_2", "ai_eta_status", "op_profile", "opsview_status_total_task", "opsview_status_task_done", extra, created_at, updated_at)
select public.svc_pcode(m.project_code, m.service), m.project_code, m.service, m.c,
       coalesce(nullif(p.details->'dates'->>m.d, '')::date, nullif(p.details->>'start','')::date + m.d, date '1900-01-01' + m.d), m.data->>'ae1', m.data->>'eta', m.data->>'mpr', m.data->>'ae2', m.data->>'apc', m.data->>'mrf', m.data->>'frf', m.data->>'cb', m.data->>'csor', m.data->>'bor', m.data->>'stk', m.data->>'lan', m.data->>'cctv', m.data->>'csr1', m.data->>'csrr1', m.data->>'csr2', m.data->>'csrr2', m.data->>'csr3', m.data->>'csrr3', m.data->>'csr4', m.data->>'csrr4', m.data->>'csr5', m.data->>'csrr5', m.data->>'csr6', m.data->>'csrr6', m.data->>'csr7', m.data->>'csrr7', m.data->>'csr8', m.data->>'csrr8', m.data->>'csrr', m.data->>'cih', m.data->>'at1', m.data->>'at2', m.data->>'exs', m.data->>'exc', m.data->>'usr', m.data->>'pwd', m.data->>'aeu', m.data->>'ts1', m.data->>'ts2', m.data->>'aes', m.data->>'opp', m.data->>'ost', m.data->>'osd', m.data - array['ae1', 'eta', 'mpr', 'ae2', 'apc', 'mrf', 'frf', 'cb', 'csor', 'bor', 'stk', 'lan', 'cctv', 'csr1', 'csrr1', 'csr2', 'csrr2', 'csr3', 'csrr3', 'csr4', 'csrr4', 'csr5', 'csrr5', 'csr6', 'csrr6', 'csr7', 'csrr7', 'csr8', 'csrr8', 'csrr', 'cih', 'at1', 'at2', 'exs', 'exc', 'usr', 'pwd', 'aeu', 'ts1', 'ts2', 'aes', 'opp', 'ost', 'osd'], m.at, m.at
from (select x.project_code, x.service, split_part(x.row_key,'|',1) as c, split_part(x.row_key,'|',2)::int as d, max(coalesce(x.updated_at, now())) as at,
             coalesce(jsonb_object_agg(e.key, e.value order by x.row_key desc) filter (where e.value not in ('""'::jsonb, 'null'::jsonb)), '{}'::jsonb) as data
      from public.sheet_entries x left join lateral jsonb_each(x.data) e on true
      where x.sheet = 'Exam day Calling' and x.row_key ~ '^[^|]+[|][0-9]+([|]S[0-9]+)?$'
      group by x.project_code, x.service, split_part(x.row_key,'|',1), split_part(x.row_key,'|',2)::int) m
join public.projects p on p.code = m.project_code
on conflict do nothing;
insert into public.guard_list(project_code, project_id, service, group_key, "total_h_guard_as_per_vm", "total_guard_as_per_vm", "h_guards_google_sheet", "guards_google_sheet", "h_guards_pending_as_per_google_sheet", "guards_pending_as_per_google_sheet", "list_status", "vendor_rating", "uniform_status", "mail_status", "am_mapping", "experience_fresher", "mock_issues_with_vendor", "mock_date", "remarks", "gp_remarks", "csr_consignee_name", "csr_consignee_contact_no", "address_with_pin_code", "pin_code", "ready_for_dispatch", "docate_number", "csr_status", "handover_audit_date", "uniform_remarks", "training_video_recieved", "training_video_date", "head_guard_count", "frisking_done_sticker_delivery", "frisking_done_sticker_delivery_status_rm", "distribution_status", "other_remarks_distribution", "group_created", "deduction_shared", "deduction_remarks_others", "final_deduction_remarks", "final_deduction_remarks_others", "max_guard_list", "pm_remarks", "age_less_than_18", "vendor_email", "ach_email", "super_viser_no_saved", "city_head_no_saved", "intraactive_video", extra, created_at, updated_at)
select public.svc_pcode(se.project_code, se.service), se.project_code, se.service, se.row_key, se.data->>'hvm', se.data->>'gvm', coalesce(se.data->>'g0', se.data->>'h_guards_google_sheet'), coalesce(se.data->>'g1', se.data->>'guards_google_sheet'), coalesce(se.data->>'g2', se.data->>'h_guards_pending_as_per_google_sheet'), coalesce(se.data->>'g3', se.data->>'guards_pending_as_per_google_sheet'), coalesce(se.data->>'g4', se.data->>'list_status'), coalesce(se.data->>'g5', se.data->>'vendor_rating'), coalesce(se.data->>'g6', se.data->>'uniform_status'), coalesce(se.data->>'g7', se.data->>'mail_status'), coalesce(se.data->>'g8', se.data->>'am_mapping'), coalesce(se.data->>'g9', se.data->>'experience_fresher'), coalesce(se.data->>'g10', se.data->>'mock_issues_with_vendor'), coalesce(se.data->>'g11', se.data->>'mock_date'), coalesce(se.data->>'g12', se.data->>'remarks'), coalesce(se.data->>'g13', se.data->>'gp_remarks'), coalesce(se.data->>'g14', se.data->>'csr_consignee_name'), coalesce(se.data->>'g15', se.data->>'csr_consignee_contact_no'), coalesce(se.data->>'g16', se.data->>'address_with_pin_code'), coalesce(se.data->>'g17', se.data->>'pin_code'), coalesce(se.data->>'g18', se.data->>'ready_for_dispatch'), coalesce(se.data->>'g19', se.data->>'docate_number'), coalesce(se.data->>'g20', se.data->>'csr_status'), coalesce(se.data->>'g21', se.data->>'handover_audit_date'), coalesce(se.data->>'g22', se.data->>'uniform_remarks'), coalesce(se.data->>'g23', se.data->>'training_video_recieved'), coalesce(se.data->>'g24', se.data->>'training_video_date'), coalesce(se.data->>'g25', se.data->>'head_guard_count'), coalesce(se.data->>'g26', se.data->>'frisking_done_sticker_delivery'), coalesce(se.data->>'g27', se.data->>'frisking_done_sticker_delivery_status_rm'), coalesce(se.data->>'g28', se.data->>'distribution_status'), coalesce(se.data->>'g29', se.data->>'other_remarks_distribution'), coalesce(se.data->>'g30', se.data->>'group_created'), coalesce(se.data->>'g31', se.data->>'deduction_shared'), coalesce(se.data->>'g32', se.data->>'deduction_remarks_others'), coalesce(se.data->>'g33', se.data->>'final_deduction_remarks'), coalesce(se.data->>'g34', se.data->>'final_deduction_remarks_others'), coalesce(se.data->>'g35', se.data->>'max_guard_list'), coalesce(se.data->>'g36', se.data->>'pm_remarks'), coalesce(se.data->>'g37', se.data->>'age_less_than_18'), coalesce(se.data->>'g38', se.data->>'vendor_email'), coalesce(se.data->>'g39', se.data->>'ach_email'), coalesce(se.data->>'g40', se.data->>'super_viser_no_saved'), coalesce(se.data->>'g41', se.data->>'city_head_no_saved'), coalesce(se.data->>'g42', se.data->>'intraactive_video'),
       se.data - array['g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9', 'g10', 'g11', 'g12', 'g13', 'g14', 'g15', 'g16', 'g17', 'g18', 'g19', 'g20', 'g21', 'g22', 'g23', 'g24', 'g25', 'g26', 'g27', 'g28', 'g29', 'g30', 'g31', 'g32', 'g33', 'g34', 'g35', 'g36', 'g37', 'g38', 'g39', 'g40', 'g41', 'g42', 'hvm', 'gvm', 'h_guards_google_sheet', 'guards_google_sheet', 'h_guards_pending_as_per_google_sheet', 'guards_pending_as_per_google_sheet', 'list_status', 'vendor_rating', 'uniform_status', 'mail_status', 'am_mapping', 'experience_fresher', 'mock_issues_with_vendor', 'mock_date', 'remarks', 'gp_remarks', 'csr_consignee_name', 'csr_consignee_contact_no', 'address_with_pin_code', 'pin_code', 'ready_for_dispatch', 'docate_number', 'csr_status', 'handover_audit_date', 'uniform_remarks', 'training_video_recieved', 'training_video_date', 'head_guard_count', 'frisking_done_sticker_delivery', 'frisking_done_sticker_delivery_status_rm', 'distribution_status', 'other_remarks_distribution', 'group_created', 'deduction_shared', 'deduction_remarks_others', 'final_deduction_remarks', 'final_deduction_remarks_others', 'max_guard_list', 'pm_remarks', 'age_less_than_18', 'vendor_email', 'ach_email', 'super_viser_no_saved', 'city_head_no_saved', 'intraactive_video'], coalesce(se.updated_at, now()), coalesce(se.updated_at, now())
from public.sheet_entries se join public.projects p on p.code = se.project_code
where se.sheet = 'Guard List' on conflict do nothing;
insert into public.op_list(project_code, project_id, service, group_key, "total_supervisor_as_per_vm", "total_op_as_per_vm", "supervisor_google_sheet", "op_google_sheet", "supervisor_pending_as_per_google_sheet", "op_pending_as_per_google_sheet", "center_with_0_login", "operator_list_status", "remarks", "rm_mapping", "am_mapping", "experience_fresher", "group_created", "mock_date", "mock_time_remarks", "device_distribution", "device_distribution_remarks", "training_date", "training_time_remarks", "csr_consignee_name", "csr_consignee_contact_no", "address_with_pin_code", "pin_code", "ready_for_dispatch", "docket_number", "csr_status", "handover_audit_date", "max_op_list_received", "manpower_details_received_on_time", "replacement_provided", "mock_rating", "manpower_training_done", "unique_op_profiles_center", "device_damages_losses_delays", "over_all_rating", "vendor_email", "ach_email", "age_18", extra, created_at, updated_at)
select public.svc_pcode(se.project_code, se.service), se.project_code, se.service, se.row_key, se.data->>'svm', se.data->>'ovm', coalesce(se.data->>'g0', se.data->>'supervisor_google_sheet'), coalesce(se.data->>'g1', se.data->>'op_google_sheet'), coalesce(se.data->>'g2', se.data->>'supervisor_pending_as_per_google_sheet'), coalesce(se.data->>'g3', se.data->>'op_pending_as_per_google_sheet'), coalesce(se.data->>'g4', se.data->>'center_with_0_login'), coalesce(se.data->>'g5', se.data->>'operator_list_status'), coalesce(se.data->>'g6', se.data->>'remarks'), coalesce(se.data->>'g7', se.data->>'rm_mapping'), coalesce(se.data->>'g8', se.data->>'am_mapping'), coalesce(se.data->>'g9', se.data->>'experience_fresher'), coalesce(se.data->>'g10', se.data->>'group_created'), coalesce(se.data->>'g11', se.data->>'mock_date'), coalesce(se.data->>'g12', se.data->>'mock_time_remarks'), coalesce(se.data->>'g13', se.data->>'device_distribution'), coalesce(se.data->>'g14', se.data->>'device_distribution_remarks'), coalesce(se.data->>'g15', se.data->>'training_date'), coalesce(se.data->>'g16', se.data->>'training_time_remarks'), coalesce(se.data->>'g17', se.data->>'csr_consignee_name'), coalesce(se.data->>'g18', se.data->>'csr_consignee_contact_no'), coalesce(se.data->>'g19', se.data->>'address_with_pin_code'), coalesce(se.data->>'g20', se.data->>'pin_code'), coalesce(se.data->>'g21', se.data->>'ready_for_dispatch'), coalesce(se.data->>'g22', se.data->>'docket_number'), coalesce(se.data->>'g23', se.data->>'csr_status'), coalesce(se.data->>'g24', se.data->>'handover_audit_date'), coalesce(se.data->>'g25', se.data->>'max_op_list_received'), coalesce(se.data->>'g26', se.data->>'manpower_details_received_on_time'), coalesce(se.data->>'g27', se.data->>'replacement_provided'), coalesce(se.data->>'g28', se.data->>'mock_rating'), coalesce(se.data->>'g29', se.data->>'manpower_training_done'), coalesce(se.data->>'g30', se.data->>'unique_op_profiles_center'), coalesce(se.data->>'g31', se.data->>'device_damages_losses_delays'), coalesce(se.data->>'g32', se.data->>'over_all_rating'), coalesce(se.data->>'g33', se.data->>'vendor_email'), coalesce(se.data->>'g34', se.data->>'ach_email'), coalesce(se.data->>'g35', se.data->>'age_18'),
       se.data - array['g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9', 'g10', 'g11', 'g12', 'g13', 'g14', 'g15', 'g16', 'g17', 'g18', 'g19', 'g20', 'g21', 'g22', 'g23', 'g24', 'g25', 'g26', 'g27', 'g28', 'g29', 'g30', 'g31', 'g32', 'g33', 'g34', 'g35', 'svm', 'ovm', 'supervisor_google_sheet', 'op_google_sheet', 'supervisor_pending_as_per_google_sheet', 'op_pending_as_per_google_sheet', 'center_with_0_login', 'operator_list_status', 'remarks', 'rm_mapping', 'am_mapping', 'experience_fresher', 'group_created', 'mock_date', 'mock_time_remarks', 'device_distribution', 'device_distribution_remarks', 'training_date', 'training_time_remarks', 'csr_consignee_name', 'csr_consignee_contact_no', 'address_with_pin_code', 'pin_code', 'ready_for_dispatch', 'docket_number', 'csr_status', 'handover_audit_date', 'max_op_list_received', 'manpower_details_received_on_time', 'replacement_provided', 'mock_rating', 'manpower_training_done', 'unique_op_profiles_center', 'device_damages_losses_delays', 'over_all_rating', 'vendor_email', 'ach_email', 'age_18'], coalesce(se.updated_at, now()), coalesce(se.updated_at, now())
from public.sheet_entries se join public.projects p on p.code = se.project_code
where se.sheet = 'OP List' on conflict do nothing;

-- Cell-level change log for the new tables
create or replace function public.flat_row(t text, j jsonb) returns jsonb language plpgsql immutable as $$
declare
  calc jsonb := '{"operator_calling": ["project_code_calc", "op", "client_code", "center_code_calc", "center_name", "city_calc", "state_calc", "rm_name", "am_id", "am_name", "vendor_name", "zm_name", "ach_name_no", "total_shift", "exam_date_calc", "key"], "mock_calling": ["project_code_calc", "client_code", "center_code_calc", "center_name", "city_calc", "state_calc", "rm_name", "am_id", "am_name", "vendor_name", "vm_name", "ach_name_no", "csup_name_number", "dr_name_no", "total_opr", "vc_name", "supervisor_name_no", "exam_date_calc", "exam_dates"], "tv_data_download_calling": ["project_code_calc", "client_code", "center_code_calc", "center_name", "city_calc", "state_calc", "rm_name", "am_id", "am_name", "vendor_name", "vm_name", "ach_name_no", "csup_name_number", "total_operator", "supervisor_name_no", "exam_date_calc", "exam_dates", "pending_data_download_devices", "dd_less_than_op", "devices_transaction_pending", "pending_transation_less_then_op", "uniless_than_op_unique_device"], "exam_day_calling": ["project_code_calc", "client_code", "center_code_calc", "center_name", "city_calc", "state_calc", "rm_name", "am_id", "am_name", "vendor_name", "vm_name", "ach_name_no", "csup_name_number", "dr_name_no", "jco_rm", "jco_name_no", "vc_name", "fri_rm", "fri_name_no", "fri_vendor", "bio_rm", "bio_name_no", "supervisor_name_number", "opr_name_no_1", "exam_date_calc", "shift", "total_shift", "total_operator", "bio_op_difference_pending_partial_completed", "tab", "fps", "iris", "otg", "hologram", "id_card", "supervisor_no"], "guard_list": ["project_code_calc", "state_calc", "city_calc", "vendor_name", "vendor_number", "vm_name", "city_head_name", "city_head_number", "total_center", "total_manpower", "h_g_pending", "all_g_pending", "total_head_guards_recieved", "total_guards_recieved", "pending_head_guards", "pending_guards", "pending_guards_calc", "h_guard_confirmed", "going", "reject", "not_connect", "calling_pending", "seqrview_onboard", "pm_name", "rm_name", "am_id", "am_name", "am_number", "am_email", "mock_done", "pending_mock", "pending_mock_calc", "seqrview_onboard_calc", "seqrview_onboard_day1", "seqrview_onboard_day2"], "op_list": ["project_code_calc", "state_calc", "city_calc", "vendor_name", "vendor_number", "vc_name", "vm_name", "city_head_name", "city_head_number", "days_total_center", "max_all_days", "sup_pending_as_per_vm", "op_pending_as_per_vm", "seqrview_onboard", "total_supervisor_received", "total_op_received", "pending_supervisor", "pending_op", "supervisor_confirmed", "going", "reject", "not_connect", "calling_mnp_pending", "pending", "device", "devices_data_download", "pending_download", "devices_transaction_done", "pending_transaction", "less_than_op", "total_calling_done", "total_calling_pending", "pm_name", "rm_name", "am_id", "am_name", "am_number", "am_email", "mock_done", "pending_mock", "pending_mock_calc", "seqrview_onboard_calc", "seqrview_onboard_day1", "seqrview_onboard_day2"]}'::jsonb;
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
create or replace function public.log_changes() returns trigger language plpgsql security definer set search_path = public as $$
declare w record; o jsonb; n jsonb; r record; pc text; rk text; lbl text;
  ins text := 'insert into change_log(actor_id, actor_email, actor_name, table_name, project_code, row_key, action, field, old_value, new_value) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)';
begin
  select * into w from public.who();
  n := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  o := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  pc := coalesce(n->>'project_code', o->>'project_code', case when tg_table_name = 'projects' then coalesce(n->>'code', o->>'code') end);
  rk := case tg_table_name
          when 'sheet_entries'   then coalesce(n->>'sheet', o->>'sheet') || ' ' || coalesce(n->>'row_key', o->>'row_key')
          when 'operator_calling' then coalesce(n->>'service', o->>'service') || ' ' || 'Operator Calling ' || coalesce(n->>'center_code', o->>'center_code') || ' ' || coalesce(n->>'exam_date', o->>'exam_date') || ' OP ' || coalesce(n->>'op_no', o->>'op_no')
          when 'mock_calling' then coalesce(n->>'service', o->>'service') || ' ' || 'Mock Calling ' || coalesce(n->>'center_code', o->>'center_code')
          when 'tv_data_download_calling' then coalesce(n->>'service', o->>'service') || ' ' || 'TV Data Download Calling ' || coalesce(n->>'center_code', o->>'center_code')
          when 'exam_day_calling' then coalesce(n->>'service', o->>'service') || ' ' || 'Exam day Calling ' || coalesce(n->>'center_code', o->>'center_code') || ' ' || coalesce(n->>'exam_date', o->>'exam_date')
          when 'guard_list' then coalesce(n->>'service', o->>'service') || ' ' || 'Guard List ' || coalesce(n->>'group_key', o->>'group_key')
          when 'op_list' then coalesce(n->>'service', o->>'service') || ' ' || 'OP List ' || coalesce(n->>'group_key', o->>'group_key')
          when 'zm_state'        then coalesce(n->>'state', o->>'state') || ' / ' || coalesce(n->>'zm_name', o->>'zm_name')
          when 'vc_state'        then coalesce(n->>'state', o->>'state') || ' / ' || coalesce(n->>'vc_code', o->>'vc_code')
          when 'project_vendors' then coalesce(n->>'project_code', o->>'project_code') || ' / ' || coalesce(n->>'vendor_code', o->>'vendor_code')
          when 'centers'         then coalesce(n->>'center_code', o->>'center_code') || ' (' || coalesce(n->>'service', o->>'service') || ')'
          when 'center_assignments' then coalesce(n->>'center_code', o->>'center_code')
          when 'employees'       then coalesce(n->>'id', o->>'id') || ' ' || coalesce(n->>'name', o->>'name')
          when 'profiles'        then coalesce(n->>'name', o->>'name')
          else coalesce(n->>'code', o->>'code', n->>'id', o->>'id') end;

  if tg_op = 'INSERT' then
    if tg_table_name = 'centers' then
      execute ins using w.uid, w.email, w.name, tg_table_name, pc, rk, 'created', null::text, null::text, null::text;
    else
      for r in select key as f, value as v from jsonb_each(public.flat_row(tg_table_name, n)) where coalesce(public.fmt_val(value),'') <> '' loop
        execute ins using w.uid, w.email, w.name, tg_table_name, pc, rk, 'added', public.field_label(tg_table_name, r.f), null::text, public.fmt_val(r.v);
      end loop;
    end if;
  elsif tg_op = 'DELETE' then
    execute ins using w.uid, w.email, w.name, tg_table_name, pc, rk, 'deleted', null::text, null::text, null::text;
  else
    for r in select coalesce(a.key, b.key) as f, a.value as ov, b.value as nv
             from jsonb_each(public.flat_row(tg_table_name, o)) a full join jsonb_each(public.flat_row(tg_table_name, n)) b on a.key = b.key
             where coalesce(public.fmt_val(a.value),'') <> coalesce(public.fmt_val(b.value),'') loop
      execute ins using w.uid, w.email, w.name, tg_table_name, pc, rk, 'modified', public.field_label(tg_table_name, r.f), public.fmt_val(r.ov), public.fmt_val(r.nv);
    end loop;
  end if;
  return null;
end $$;

-- Access: same rules as before (scope by project and center), written once for every table
create or replace function public._pol(t text, sel text, wr text) returns void language plpgsql as $$
begin
  execute format('drop policy if exists %I on public.%I', 'sel_' || t, t); execute format('drop policy if exists %I on public.%I', 'ins_' || t, t);
  execute format('drop policy if exists %I on public.%I', 'upd_' || t, t); execute format('drop policy if exists %I on public.%I', 'del_' || t, t);
  execute format('create policy %I on public.%I for select to authenticated using (%s)', 'sel_' || t, t, sel);
  if wr is not null then
    execute format('create policy %I on public.%I for insert to authenticated with check (%s)', 'ins_' || t, t, wr);
    execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', 'upd_' || t, t, wr, wr);
    execute format('create policy %I on public.%I for delete to authenticated using (%s)', 'del_' || t, t, wr);
  end if;
end $$;
do $$ declare t text; begin
  foreach t in array array['operator_calling', 'mock_calling', 'tv_data_download_calling', 'exam_day_calling', 'guard_list', 'op_list'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    perform public._pol(t, case when t in ('guard_list','op_list') then 'can_scope_sheet(project_id, group_key)' else 'can_scope_sheet(project_id, center_code)' end,
                           case when t in ('guard_list','op_list') then 'app_role() in (''Super Admin'',''Admin'',''Vendor Manager'')'   -- vendor sheets: view only for PM, RM and AM
                                else 'app_role() <> ''Vendor Manager'' and can_scope_sheet(project_id, center_code)' end);   -- operations sheets: not for Vendor Manager
    execute format('drop trigger if exists sheet_pcode on public.%I', t);
    execute format('create trigger sheet_pcode before insert or update on public.%I for each row execute function public.sheet_pcode()', t);
    execute format('drop trigger if exists stamp_who on public.%I', t);
    execute format('create trigger stamp_who before insert or update on public.%I for each row execute function public.stamp_who()', t);
    execute format('drop trigger if exists log_changes on public.%I', t);
    execute format('create trigger log_changes after insert or update or delete on public.%I for each row execute function public.log_changes()', t);
  end loop;
end $$;

-- Opsview, AI and Training video columns: only an Admin (bulk upload) can change them; for anyone else the old value stays
create or replace function public.admin_only_cols() returns trigger language plpgsql security definer set search_path = public as $$
declare j jsonb := to_jsonb(new); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end; c text;
begin
  if auth.uid() is null or coalesce(app_role(), '') in ('Super Admin', 'Admin') then return new; end if;   -- admins, and the database owner running a script
  foreach c in array tg_argv loop j := jsonb_set(j, array[c], coalesce(o -> c, 'null'::jsonb)); end loop;
  return jsonb_populate_record(new, j);
end $$;
drop trigger if exists admin_only_cols on public.operator_calling;
create trigger admin_only_cols before insert or update on public.operator_calling for each row execute function public.admin_only_cols('ai_calling_status', 'recording_url', 'ai_calling', 'training_video_watched', 'video_watched_count', 'video_watched_status');
drop trigger if exists admin_only_cols on public.mock_calling;
create trigger admin_only_cols before insert or update on public.mock_calling for each row execute function public.admin_only_cols('ops_view_selfie_upload', 'ops_view_mock_report');
drop trigger if exists admin_only_cols on public.tv_data_download_calling;
create trigger admin_only_cols before insert or update on public.tv_data_download_calling for each row execute function public.admin_only_cols('training_video_received');
drop trigger if exists admin_only_cols on public.exam_day_calling;
create trigger admin_only_cols before insert or update on public.exam_day_calling for each row execute function public.admin_only_cols('ai_eta_ae1', 'ai_eta_ae2', 'ai_principal_confirmation', 'ai_eta_url', 'ai_eta_status', 'opsview_status_total_task', 'opsview_status_task_done');

notify pgrst, 'reload schema';

