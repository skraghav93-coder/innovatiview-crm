-- 028: Call log. Every call (AI and click to call) is kept with its project, service, sheet, center and call type, so it can be searched,
-- filtered and exported in the "Call log" screen, now and later.
-- Run once in Supabase → SQL Editor. Safe to run again.

-- 1. The call type (Duty confirmation, SeQRView onboarding info, Exam day ETA, Principal confirmation, ACH readiness ...)
alter table public.call_jobs add column if not exists call_type text;
-- calls placed before this had no type: named from how they were placed
update public.call_jobs set call_type = case when kind = 'click' then 'Click to call' when sheet = 'Test call' then 'Test call'
  when sheet = 'Operator Calling' then 'Duty confirmation' when sheet = 'Exam day Calling' then 'Exam day call' else coalesce(sheet, 'AI call') end
 where call_type is null;

-- 2. Fast search on the usual filters
create index if not exists call_jobs_created_idx on public.call_jobs (created_at desc);
create index if not exists call_jobs_type_idx on public.call_jobs (call_type, created_at desc);
create index if not exists call_jobs_status_idx on public.call_jobs (status, created_at desc);
create index if not exists call_jobs_number_idx on public.call_jobs (number);
create index if not exists call_jobs_by_idx on public.call_jobs (created_by_id, created_at desc);
create index if not exists call_jobs_scope_idx on public.call_jobs (project_id, service, center_code);

-- 3. Who sees which calls: Super Admin / Admin all; Project Manager the calls of their projects;
--    RM / AM the calls of their own centers (per service); everyone their own calls. (Set-based, like 023, so it stays fast.)
drop policy if exists sel_call_jobs on public.call_jobs;
create policy sel_call_jobs on public.call_jobs for select to authenticated using (
     (select public.ec_role()) in ('Super Admin', 'Admin')
  or created_by_id = (select auth.uid())
  or ((select public.ec_role()) = 'Project Manager' and project_id in (select public.ec_pm_projects()))
  or ((select public.ec_role()) in ('RM', 'AM') and (project_id, service, center_code) in (select * from public.ec_my_centers())));

-- 4. Calls are kept for tracking: the clean-up no longer deletes them. After 180 days only the bulky provider messages are
--    trimmed (what was sent / the full reply); who, when, which project / sheet / center / number, type, status and result stay.
create or replace function public.cleanup_old_data() returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb := '{}'::jsonb; n int;
begin
  delete from deleted_rows where deleted_at < now() - interval '90 days';  get diagnostics n = row_count; r := r || jsonb_build_object('recycle_bin', n);
  update call_jobs set request = null, response = null, result = case when result ? 'raw' then result - 'raw' else result end
   where created_at < now() - interval '180 days' and (request is not null or response is not null or result ? 'raw');
  get diagnostics n = row_count; r := r || jsonb_build_object('call_jobs_trimmed', n);
  delete from change_log   where at < now() - interval '365 days';         get diagnostics n = row_count; r := r || jsonb_build_object('change_log', n);
  delete from audit_log    where at < now() - interval '365 days';         get diagnostics n = row_count; r := r || jsonb_build_object('audit_log', n);
  delete from login_events where at < now() - interval '180 days';         get diagnostics n = row_count; r := r || jsonb_build_object('login_events', n);
  return r;
end $$;
revoke all on function public.cleanup_old_data() from public, anon, authenticated;
