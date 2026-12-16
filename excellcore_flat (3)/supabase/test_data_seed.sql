-- ExcellCore TEST DATA: 5 projects x 500 centers, for trying the portal. NOT a migration - run only when you want test data.
-- Run in Supabase > SQL Editor (as the owner). Remove it all again with test_data_cleanup.sql.
--
--   TEST/MOCK-EXAM-A/151226   Biometric + Frisking + CSO   15-16 Dec 2026   Active
--   TEST/MOCK-EXAM-B/201226   Biometric + Frisking + CSO   20-21 Dec 2026   Active
--   TEST/MOCK-EXAM-C/101226   Biometric only               10-11 Dec 2026   Active
--   TEST/MOCK-EXAM-D/051226   Biometric only               05 Dec 2026      Active
--   TEST/MOCK-EXAM-E/120127   Frisking only                12-13 Jan 2027   Upcoming
--
-- ZM names use the four real ZMs (Chetan, Deven, Girish, Monu): the database only accepts those.
-- Also: 4 test PMs, 10 RMs, 20 AMs (ids TEST-...), 30 test vendors in the Vendor DB (TEST-VC01 ...), RM / AM / CSUP on every center,
-- about 70% of operators filled in Operator Calling (calling status, designation), some Mock Calling, TV data, Exam day and
-- Guard List / OP List progress. Everything is named "Test ..." and every code starts with TEST, so it is easy to spot and remove.
-- The test people have @example.com emails and cannot sign in. Mobile numbers are made up (6000xxxxxx / 7000xxxxxx).
--
-- While it runs (a few seconds) the change log, audit log and Recycle bin copy are paused for these tables only, so the test rows
-- do not flood them; they are switched back on at the end. All in one transaction: if anything fails, nothing is left behind.

begin;

do $$ begin
  if exists (select 1 from projects where code like 'TEST/MOCK-EXAM-%') then
    raise exception 'Test data is already there. Run test_data_cleanup.sql first if you want to create it again.';
  end if;
end $$;

do $$ declare t text; g text; begin
  foreach t in array array['projects','employees','vc_master','centers','center_assignments','operator_calling','mock_calling','tv_data_download_calling','exam_day_calling','op_list','guard_list'] loop
    foreach g in array array['log_changes','keep_deleted','audit_' || t] loop
      if exists (select 1 from pg_trigger where tgrelid = ('public.' || t)::regclass and tgname = g) then execute format('alter table public.%I disable trigger %I', t, g); end if;
    end loop;
  end loop;
end $$;

-- ---------- people ----------
insert into employees(id, name, role, contact, email, status, extra)
select 'TEST-PM' || i, 'Test PM ' || i, 'Project Manager', '60000001' || lpad(i::text, 2, '0'), 'test.pm' || i || '@example.com', 'Active', '{}'::jsonb from generate_series(1, 4) i
union all
select 'TEST-RM' || i, 'Test RM ' || i, 'Regional Manager', '60000002' || lpad(i::text, 2, '0'), 'test.rm' || i || '@example.com', 'Active', '{}'::jsonb from generate_series(1, 10) i
union all
select 'TEST-AM' || i, 'Test AM ' || i, 'Area Manager', '60000003' || lpad(i::text, 2, '0'), 'test.am' || i || '@example.com', 'Active', '{}'::jsonb from generate_series(1, 20) i;

-- ---------- Vendor DB ----------
insert into vc_master(code, holder_name, gst_no, vendor_name, zm, vm, service, status, email, extra)
select c, 'Test Vendor ' || lpad(i::text, 2, '0') || ' Pvt Ltd', '09TESTV' || lpad(i::text, 4, '0') || 'Z1', 'Test Vendor ' || lpad(i::text, 2, '0'),
       (array['Chetan','Deven','Girish','Monu'])[1 + i % 4], 'Test VM ' || (1 + i % 6), case when i % 3 = 0 then 'Frisking' else 'Biometric' end, 'Active', 'vendor' || lpad(i::text, 2, '0') || '@test-vendor.example',
       jsonb_build_object('code', c, 'holder', 'Test Vendor ' || lpad(i::text, 2, '0') || ' Pvt Ltd', 'vname', 'Test Vendor ' || lpad(i::text, 2, '0'), 'contact', '70000000' || lpad(i::text, 2, '0'),
                          'email', 'vendor' || lpad(i::text, 2, '0') || '@test-vendor.example', 'zm', (array['Chetan','Deven','Girish','Monu'])[1 + i % 4], 'vm', 'Test VM ' || (1 + i % 6), 'status', 'Active')
from generate_series(1, 30) i, lateral (select 'TEST-VC' || lpad(i::text, 2, '0') c) x;

-- ---------- projects ----------
create temp table tp(code text, letter text, svcs text[], dates text[], status text, pmby jsonb) on commit drop;
insert into tp values
 ('TEST/MOCK-EXAM-A/151226', 'A', '{Biometric,Frisking,CSO}', '{2026-12-15,2026-12-16}', 'Active',   '{"Biometric":["TEST-PM1","TEST-PM2"],"Frisking":["TEST-PM1"],"CSO":["TEST-PM2"]}'),
 ('TEST/MOCK-EXAM-B/201226', 'B', '{Biometric,Frisking,CSO}', '{2026-12-20,2026-12-21}', 'Active',   '{"Biometric":["TEST-PM3"],"Frisking":["TEST-PM3","TEST-PM4"],"CSO":["TEST-PM4"]}'),
 ('TEST/MOCK-EXAM-C/101226', 'C', '{Biometric}',              '{2026-12-10,2026-12-11}', 'Active',   '{"Biometric":["TEST-PM1"]}'),
 ('TEST/MOCK-EXAM-D/051226', 'D', '{Biometric}',              '{2026-12-05}',            'Active',   '{"Biometric":["TEST-PM2","TEST-PM3"]}'),
 ('TEST/MOCK-EXAM-E/120127', 'E', '{Frisking}',               '{2027-01-12,2027-01-13}', 'Upcoming', '{"Frisking":["TEST-PM4"]}');

insert into projects(code, name, client, exam, start_date, end_date, services, status, pm_ids, details)
select tp.code, 'Test Exam ' || tp.letter, 'Test Client', 'Test Mock Exam ' || tp.letter, tp.dates[1]::date, tp.dates[array_length(tp.dates, 1)]::date, tp.svcs, tp.status,
       array(select distinct jsonb_array_elements_text(v) from jsonb_each(tp.pmby) e(k, v)),
       jsonb_build_object('code', tp.code, 'name', 'Test Exam ' || tp.letter, 'exam', 'Test Mock Exam ' || tp.letter, 'client', 'Test Client', 'status', tp.status,
         'services', to_jsonb(tp.svcs), 'dates', to_jsonb(tp.dates), 'start', tp.dates[1], 'end', tp.dates[array_length(tp.dates, 1)],
         'shifts', '2', 'opRatio', '100', 'frRatio', '80', 'pmBy', tp.pmby,
         'pm', to_jsonb(array(select distinct jsonb_array_elements_text(v) from jsonb_each(tp.pmby) e(k, v))),
         'pcodes', (select jsonb_object_agg(s, tp.code || '/' || upper(s) || '/TESTVENDOR') from unnest(tp.svcs) s),
         'created', '2026-11-28')
from tp;

-- ---------- centers: 500 per service, the same center codes in every service of a project ----------
create temp table tc on commit drop as
select tp.code pid, tp.letter, tp.dates, s.svc, n,
       'T' || tp.letter || lpad(n::text, 4, '0') cc,
       (array['Uttar Pradesh','Bihar','Rajasthan','Madhya Pradesh','Maharashtra','Gujarat','Haryana','Punjab','Delhi','West Bengal'])[1 + (n % 10)] st,
       (n % 10) si, (n / 10) % 3 ci,
       150 + (n * 37) % 450 s1, case when n % 7 = 0 then 0 else 100 + (n * 53) % 400 end s2
from tp, unnest(tp.svcs) s(svc), generate_series(1, 500) n;
alter table tc add column city text, add column vc text;
update tc set city = st || ' City ' || (ci + 1), vc = 'TEST-VC' || lpad((1 + (si * 3 + ci) % 30)::text, 2, '0');

insert into centers(project_code, service, center_code, client_code, state, city, name, address, shift_candidates, vc_code, zm, city_head, extra)
select pid, svc, cc, 'CL' || letter || n, st, city, 'Test School ' || n, n || ', Test Road, ' || city,
       (select array_agg(u.v order by g, u.k) from generate_series(1, array_length(dates, 1)) g, unnest(array[s1, s2]) with ordinality u(v, k)),
       vc, (array['Chetan','Deven','Girish','Monu'])[1 + si % 4], 'Test City Head ' || (si * 3 + ci + 1) || ' - 7000001' || lpad((si * 3 + ci)::text, 3, '0'),
       jsonb_build_object('code', cc, 'client', 'CL' || letter || n, 'state', st, 'city', city, 'name', 'Test School ' || n, 'addr', n || ', Test Road, ' || city,
         'vc', vc, 'zm', (array['Chetan','Deven','Girish','Monu'])[1 + si % 4], 'ch', 'Test City Head ' || (si * 3 + ci + 1) || ' - 7000001' || lpad((si * 3 + ci)::text, 3, '0'),
         'cd', (select jsonb_agg(x.a) from (select jsonb_build_array(s1, s2) a from generate_series(1, array_length(dates, 1))) x), 'mf0', '60:40', 'mf1', '60:40')
from tc;

-- RM / AM per service (022): each service of a center gets its own (Frisking and CSO use the next RM / AM numbers)
insert into center_assignments(project_code, service, center_code, rm_id, am_id, csup, extra)
select pid, svc, cc, 'TEST-RM' || (1 + (si + case svc when 'Frisking' then 1 when 'CSO' then 2 else 0 end) % 8), 'TEST-AM' || (1 + (si * 2 + n % 2)),
       case when n % 4 <> 0 then 'Test CSUP ' || n || ' - 9' || lpad((100000000 + n * 11)::text, 9, '0') end, '{}'::jsonb
from (select distinct on (pid, svc, cc) * from tc order by pid, svc, cc) a;

-- ---------- Operator Calling: one row per operator needed, per center, per exam date (about 70% filled) ----------
-- operators needed per day: Biometric = largest shift / 100 (at least 1), Frisking = day total / 80, CSO = 1
insert into operator_calling(project_code, project_id, service, center_code, exam_date, op_no, biometric_designation, experience,
                             biometric_operator_name, biometric_operator_number, biometric_calling_status, remarks, extra)
select pid || '/' || upper(svc) || '/TESTVENDOR', pid, svc, cc, d::date, op,
       case when op = 1 then 'Supervisor' else 'Operator' end, case when (n + op) % 3 = 0 then 'Fresher' else 'Experience' end,
       'Test Operator ' || letter || n || '-' || op, '8' || lpad(((n * 97 + op * 13 + di * 7) % 1000000000)::text, 9, '0'),
       case when (n + op + di) % 10 < 5 then 'Going' when (n + op) % 10 = 5 then 'Not Connected' when (n + op) % 10 = 6 then 'Denied to work' when (n + op) % 10 = 7 then 'Switch off' end,
       case when (n + op) % 25 = 0 then 'Test remark' end, '{}'::jsonb
from tc, lateral unnest(dates) with ordinality u(d, di1), lateral (select di1 - 1 di) z,
     lateral generate_series(1, case svc when 'Biometric' then greatest(1, s1 / 100, s2 / 100) when 'Frisking' then greatest(1, (s1 + s2) / 80) else 1 end) op
where (n * 7 + op * 3 + di) % 10 < 7;

-- ---------- Mock Calling, TV Data Download (Biometric), Exam day Calling ----------
insert into mock_calling(project_code, project_id, service, center_code, material_status, mock_attendance, final_mock, mock_person_name, mock_person_number, extra)
select pid || '/' || upper(svc) || '/TESTVENDOR', pid, svc, cc, (array['Delivered','Pending','Partial'])[1 + n % 3],
       case when n % 5 < 3 then 'Yes' when n % 5 = 3 then 'No' end, case when n % 5 < 3 then 'Done' end,
       'Test Mock Person ' || n, '7' || lpad(((n * 131) % 1000000000)::text, 9, '0'), '{}'::jsonb
from tc where svc in ('Biometric', 'Frisking') and n % 6 <> 0;

insert into tv_data_download_calling(project_code, project_id, service, center_code, device, devices_data_download, devices_transaction_done, training_video_received, extra)
select pid || '/BIOMETRIC/TESTVENDOR', pid, svc, cc, (greatest(1, s1 / 100))::text, (greatest(0, s1 / 100 - n % 2))::text, (greatest(0, s1 / 100 - n % 3))::text,
       case when n % 4 = 0 then 'No' else 'Yes' end, '{}'::jsonb
from tc where svc = 'Biometric' and n % 5 <> 0;

insert into exam_day_calling(project_code, project_id, service, center_code, exam_date, eta, manpower_reached, csr_s1, extra)
select pid || '/' || upper(svc) || '/TESTVENDOR', pid, svc, cc, dates[1]::date, '0' || (7 + n % 2) || ':' || lpad(((n * 7) % 60)::text, 2, '0'),
       case when n % 4 = 0 then 'Partial' else 'Completed' end, case when n % 3 = 0 then 'Received' end, '{}'::jsonb
from tc where n % 3 <> 2;

-- ---------- Guard List (Frisking) and OP List (Biometric): one row per state | city | vendor ----------
insert into op_list(project_code, project_id, service, group_key, operator_list_status, candidate_login, staff_login, experience_fresher, group_created,
                    mock_date, device_distribution, ready_for_dispatch, manpower_details_received_on_time, mock_rating, over_all_rating, remarks, extra)
select distinct on (pid, st, city, vc) pid || '/BIOMETRIC/TESTVENDOR', pid, 'Biometric', st || '|' || city || '|' || vc,
       (array['Sharing','Received','Partial received','Not Connected','Received'])[1 + (si + ci) % 5], case when ci = 0 then 'Shared' else 'Not Shared' end,
       case when si % 2 = 0 then 'Shared' end, 'Experience', (array['Created by vendor','AM created (Team added)','Not Created by vendor'])[1 + ci],
       (dates[1]::date - 3)::text, (array['Distribution Pending','On Going','Distribution done (Op & SUP)'])[1 + (si + ci) % 3], case when ci = 2 then 'No' else 'Yes' end,
       (1 + (si + ci) % 5)::text, (1 + (si * 2 + ci) % 5)::text, case when si % 3 = 0 then (2 + ci)::text end, case when ci = 1 then 'Test OP list remark' end, '{}'::jsonb
from tc where svc = 'Biometric' order by pid, st, city, vc;

insert into guard_list(project_code, project_id, service, group_key, list_status, candidate_login, experience_fresher, distribution_status, group_created,
                       mock_date, ready_for_dispatch, mock_rating, remarks, extra)
select distinct on (pid, st, city, vc) pid || '/FRISKING/TESTVENDOR', pid, 'Frisking', st || '|' || city || '|' || vc,
       (array['Received','Sharing','Only Supervisor Received','Received','Payment Issue'])[1 + (si + ci) % 5], case when ci <> 1 then 'Shared' else 'Not Shared' end,
       'Experience', (array['Distribution done to supervisor','Partial done','Distribution Pending'])[1 + ci], 'Created by vendor',
       (dates[1]::date - 2)::text, case when ci = 0 then 'Yes' else 'No' end, (1 + (si + ci * 2) % 5)::text, case when ci = 2 then 'Test guard remark' end, '{}'::jsonb
from tc where svc = 'Frisking' order by pid, st, city, vc;

-- switch the logs and the Recycle bin copy back on
do $$ declare t text; g text; begin
  foreach t in array array['projects','employees','vc_master','centers','center_assignments','operator_calling','mock_calling','tv_data_download_calling','exam_day_calling','op_list','guard_list'] loop
    foreach g in array array['log_changes','keep_deleted','audit_' || t] loop
      if exists (select 1 from pg_trigger where tgrelid = ('public.' || t)::regclass and tgname = g) then execute format('alter table public.%I enable trigger %I', t, g); end if;
    end loop;
  end loop;
end $$;

commit;

-- what was created
select p.code as project, array_to_string(p.services, ', ') as services, p.status,
       (select count(*) from centers c where c.project_code = p.code) as center_rows,
       (select count(*) from operator_calling o where o.project_id = p.code) as operator_rows,
       (select count(*) from op_list o where o.project_id = p.code) + (select count(*) from guard_list g where g.project_id = p.code) as guard_op_list_rows
from projects p where p.code like 'TEST/MOCK-EXAM-%' order by p.code;
