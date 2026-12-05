-- ExcellCore database, part 036 (run after sql_035_speed.sql). Safe to run again.
-- 1. OP List: columns only the Project Manager and RM change (the Vendor Manager - ZM / VM / VC - sees them but cannot change them):
--    Operator List Status, Candidate Login, Staff Login, Remarks, RM Mapping, AM Mapping, Experience/Fresher, Group Created,
--    Mock Time / Remarks, Device Distribution, Device distribution Remarks, Training Time / Remarks, CSR Consignee Name,
--    CSR Consignee Contact No., ADDRESS / WITH PIN CODE, PIN CODE, Ready for Dispatch, DOCKET NUMBER, CSR Status,
--    Handover Audit Date, Max Op List Received.  (Guard List unchanged.)
--    SUP Pending As per VM / OP Pending As per VM: the Vendor Manager may type them (kept with the row; empty = calculated).
-- 2. Vocalis AI calling: index for calls waiting their turn (30 a minute), and an optional schedule that sends them and asks
--    for results even when nobody has ExcellCore open.

-- ===== 1. OP List =====
create or replace function public.vendor_vm_blocked_cols(t text) returns text[] language sql immutable as $$
  select case t when 'op_list' then array['operator_list_status', 'candidate_login', 'staff_login', 'remarks', 'rm_mapping', 'am_mapping', 'experience_fresher',
    'group_created', 'mock_time_remarks', 'device_distribution', 'device_distribution_remarks', 'training_time_remarks', 'csr_consignee_name',
    'csr_consignee_contact_no', 'address_with_pin_code', 'pin_code', 'ready_for_dispatch', 'docket_number', 'csr_status', 'handover_audit_date',
    'max_op_list_received']::text[] else '{}'::text[] end $$;
create or replace function public.vendor_pmrm_cols(t text) returns text[] language sql immutable as $$
  select case t when 'op_list' then array['operator_list_status', 'candidate_login', 'staff_login', 'remarks', 'experience_fresher', 'group_created', 'mock_date',
    'mock_time_remarks', 'device_distribution', 'device_distribution_remarks', 'training_date', 'training_time_remarks', 'csr_consignee_name',
    'csr_consignee_contact_no', 'address_with_pin_code', 'pin_code', 'ready_for_dispatch', 'docket_number',
    'rm_mapping', 'am_mapping', 'csr_status', 'handover_audit_date', 'max_op_list_received']::text[]
  when 'guard_list' then array['list_status', 'candidate_login', 'staff_login', 'experience_fresher', 'mock_date', 'mock_time_remarks', 'remarks', 'csr_consignee_name',
    'csr_consignee_contact_no', 'address_with_pin_code', 'pin_code', 'ready_for_dispatch', 'docate_number', 'training_date', 'training_time_remarks',
    'distribution_status', 'other_remarks_distribution', 'group_created']::text[] else '{}'::text[] end $$;
-- the column guard: a Vendor Manager also may not change the OP List columns above
do $$ declare src text;
begin
  src := pg_get_functiondef('public.col_guard'::regproc);
  if src !~ 'vendor_vm_blocked_cols' then
    src := replace(src, 'x <> all (public.vendor_restricted_cols())', 'x <> all (public.vendor_restricted_cols() || public.vendor_vm_blocked_cols(tg_table_name))');
    if src !~ 'vendor_vm_blocked_cols' then raise exception 'col_guard has an unexpected shape; OP List rights not changed'; end if;
    execute src;
  end if;
end $$;

-- ===== 2. Vocalis AI calling =====
create index if not exists call_jobs_queue on public.call_jobs (provider_id, status, created_at);
create index if not exists call_jobs_sent_at on public.call_jobs (provider_id, sent_at);

-- PART 2 (optional, needs pg_cron and pg_net): every minute, send AI calls waiting their turn and ask for results, even when nobody
-- has ExcellCore open. Replace YOUR-PROJECT-REF, YOUR-ANON-KEY (Settings → API → anon public) and YOUR-SYNC-TOKEN (the SYNC_TOKEN secret).
/*
select cron.unschedule('excellcore-ai-drain') where exists (select 1 from cron.job where jobname = 'excellcore-ai-drain');
select cron.schedule('excellcore-ai-drain', '* * * * *', $job$
  select net.http_post(url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/ai-calling',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer YOUR-ANON-KEY', 'x-sync-token', 'YOUR-SYNC-TOKEN'),
    body := '{"action":"drain"}'::jsonb, timeout_milliseconds := 60000);
  select net.http_post(url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/ai-calling',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer YOUR-ANON-KEY', 'x-sync-token', 'YOUR-SYNC-TOKEN'),
    body := '{"action":"poll"}'::jsonb, timeout_milliseconds := 60000);
$job$);
*/
