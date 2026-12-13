-- ExcellCore database, part 039 (run after sql_038_custom_columns.sql). Safe to run again.
-- Earlier-call look-up (025) and Vocalis recordings: a Vocalis call keeps "true" as its recording (the audio needs the key), and the
-- look-up copied that "true" into Recording URL when a number was typed. Now it gives the ExcellCore play link of that call
-- (<ExcellCore>#rec=<call>, played inside ExcellCore when signed in), or nothing. Also clears the "true" already in the sheets.

create or replace function public.ec_rec_of(j public.call_jobs) returns text language sql stable as $$
  select case
    when coalesce(j.result->>'recording', '') ~ '^https?://' then j.result->>'recording'
    when lower(coalesce(j.result->>'recording', '')) in ('true', '1', 'yes') and coalesce(j.targets->>'portal', '') ~ '^https?://'
      then (j.targets->>'portal') || '#rec=' || j.id
    else null end $$;

create or replace function public.ec_number_lookup(p_project text, p_service text, p_center text, p_number text, ex_date date default null, ex_op int default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with n as (select right(regexp_replace(coalesce(p_number, ''), '\D', '', 'g'), 10) as d),
  c as (
    select o.biometric_calling_status as bcs, o.ai_calling_status as aics, o.ai_calling as aic,
           case when lower(coalesce(o.recording_url, '')) in ('true', 'false') then null else o.recording_url end as rec,
           coalesce(o.updated_at, o.created_at) as at, 'Operator Calling ' || o.exam_date || ' OP ' || o.op_no as src
      from operator_calling o, n
     where o.project_id = p_project and o.service = p_service and o.center_code = p_center and length(n.d) = 10
       and right(regexp_replace(coalesce(o.biometric_operator_number, ''), '\D', '', 'g'), 10) = n.d
       and (ex_date is null or ex_op is null or not (o.exam_date = ex_date and o.op_no = ex_op))
       and coalesce(o.biometric_calling_status, o.ai_calling_status, '') <> ''
    union all
    select case when public.ec_status_rank(j.result->>'status') < 50 then j.result->>'status' end, j.result->>'status', nullif(j.result->>'answer', ''), public.ec_rec_of(j),
           coalesce(j.completed_at, j.created_at), coalesce(j.provider_name, 'call') || ' ' || to_char(j.created_at, 'DD Mon HH24:MI')
      from call_jobs j, n
     where j.project_id = p_project and j.center_code = p_center and coalesce(j.service, p_service) = p_service and j.number = n.d
       and j.status = 'completed' and coalesce(j.result->>'status', '') <> ''
  )
  select to_jsonb(x) from (
    select bcs, aics, aic, rec, src, at from c
     order by public.ec_status_rank(coalesce(bcs, aics)), at desc nulls last limit 1) x $$;

-- the "true" / "false" already copied into the sheets
update public.operator_calling set recording_url = null where lower(coalesce(recording_url, '')) in ('true', 'false');
update public.mock_calling set recording_url = null where lower(coalesce(recording_url, '')) in ('true', 'false');
update public.tv_data_download_calling set recording_url = null where lower(coalesce(recording_url, '')) in ('true', 'false');
update public.exam_day_calling set ai_eta_url = null where lower(coalesce(ai_eta_url, '')) in ('true', 'false');
