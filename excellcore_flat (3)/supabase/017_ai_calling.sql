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
