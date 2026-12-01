-- [025] Operator number works like a LOOK-UP of earlier calls
-- When an Operator Calling row gets a number (typed, uploaded, or changed), the calling results are taken from earlier calls to that
-- same number for the same project, service and center: other rows of the sheet (manual Biometric Calling Status) and AI / click to
-- call results (call_jobs). With several, the most positive wins (Going over Not Connected ...); with the same, the latest.
-- Nothing found: the results are empty (as 024). A value given in the same change (e.g. uploaded with the number) is kept.
-- Replaces the trigger of 024. Run after 024. Safe to run again.

create index if not exists call_jobs_lookup_idx on public.call_jobs (project_id, center_code, number);
create index if not exists operator_calling_center_idx on public.operator_calling (project_id, service, center_code);

-- most positive first (Biometric Calling Status words); anything else after these
create or replace function public.ec_status_rank(s text) returns int language sql immutable as $$
  select coalesce(array_position(array['Going','Going to Different Center','No. Not available but confirmed','Doesn''t Know Where to Go',
    'Language Barrier','Denied to work','Wrong Number','Switch off','Not Connected'], s), 50) $$;

-- the best earlier result for a number at a center; ex_date / ex_op: the row itself, left out
create or replace function public.ec_number_lookup(p_project text, p_service text, p_center text, p_number text, ex_date date default null, ex_op int default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with n as (select right(regexp_replace(coalesce(p_number, ''), '\D', '', 'g'), 10) as d),
  c as (
    -- other rows of Operator Calling with the same number (their Biometric Calling Status, typed or filled by a call)
    select o.biometric_calling_status as bcs, o.ai_calling_status as aics, o.ai_calling as aic, o.recording_url as rec,
           coalesce(o.updated_at, o.created_at) as at, 'Operator Calling ' || o.exam_date || ' OP ' || o.op_no as src
      from operator_calling o, n
     where o.project_id = p_project and o.service = p_service and o.center_code = p_center and length(n.d) = 10
       and right(regexp_replace(coalesce(o.biometric_operator_number, ''), '\D', '', 'g'), 10) = n.d
       and (ex_date is null or ex_op is null or not (o.exam_date = ex_date and o.op_no = ex_op))
       and coalesce(o.biometric_calling_status, o.ai_calling_status, '') <> ''
    union all
    -- finished calls to that number (AI call, click to call)
    select case when public.ec_status_rank(j.result->>'status') < 50 then j.result->>'status' end, j.result->>'status', nullif(j.result->>'answer', ''), nullif(j.result->>'recording', ''),
           coalesce(j.completed_at, j.created_at), coalesce(j.provider_name, 'call') || ' ' || to_char(j.created_at, 'DD Mon HH24:MI')
      from call_jobs j, n
     where j.project_id = p_project and j.center_code = p_center and coalesce(j.service, p_service) = p_service and j.number = n.d
       and j.status = 'completed' and coalesce(j.result->>'status', '') <> ''
  )
  select to_jsonb(x) from (
    select bcs, aics, aic, rec, src, at from c
     order by public.ec_status_rank(coalesce(bcs, aics)), at desc nulls last limit 1) x $$;

-- for the portal: the same look-up, for a center the signed-in person may see
create or replace function public.number_lookup(p_project text, p_service text, p_center text, p_number text, ex_date date default null, ex_op int default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not ((select public.ec_role()) in ('Super Admin','Admin','Vendor Manager','Special')
          or ((select public.ec_role()) = 'Project Manager' and p_project in (select public.ec_pm_projects()))
          or ((select public.ec_role()) in ('RM','AM') and (p_project, p_service, p_center) in (select * from public.ec_my_centers()))) then
    return null;
  end if;
  return public.ec_number_lookup(p_project, p_service, p_center, p_number, ex_date, ex_op);
end $$;
revoke all on function public.number_lookup(text, text, text, text, date, int) from public, anon;
grant execute on function public.number_lookup(text, text, text, text, date, int) to authenticated;
revoke all on function public.ec_number_lookup(text, text, text, text, date, int) from public, anon, authenticated;

create or replace function public.ec_number_reset() returns trigger language plpgsql security definer set search_path = public as $$
declare b jsonb; changed boolean;
begin
  if tg_op = 'INSERT' then
    -- the portal saves with "insert, or update when it exists": only a row that is really new is looked up here (an existing one is
    -- handled by the update below, so a status someone cleared on purpose is not filled again)
    changed := coalesce(new.biometric_operator_number, '') <> ''
               and not exists (select 1 from operator_calling o where o.project_code = new.project_code and o.service = new.service
                                 and o.center_code = new.center_code and o.exam_date = new.exam_date and o.op_no = new.op_no);
  else
    changed := regexp_replace(coalesce(new.biometric_operator_number, ''), '\D', '', 'g') is distinct from regexp_replace(coalesce(old.biometric_operator_number, ''), '\D', '', 'g');
  end if;
  if not changed then return new; end if;
  b := case when coalesce(new.biometric_operator_number, '') <> ''
            then public.ec_number_lookup(new.project_id, new.service, new.center_code, new.biometric_operator_number, new.exam_date, new.op_no) end;
  if tg_op = 'INSERT' then
    -- a new row: only what was not given with it
    new.biometric_calling_status := coalesce(new.biometric_calling_status, b->>'bcs');
    new.ai_calling_status := coalesce(new.ai_calling_status, b->>'aics');
    new.ai_calling := coalesce(new.ai_calling, b->>'aic');
    new.recording_url := coalesce(new.recording_url, b->>'rec');
    return new;
  end if;
  if new.biometric_calling_status is not distinct from old.biometric_calling_status then new.biometric_calling_status := b->>'bcs'; end if;
  if new.ai_calling_status        is not distinct from old.ai_calling_status        then new.ai_calling_status := b->>'aics'; end if;
  if new.ai_calling               is not distinct from old.ai_calling               then new.ai_calling := b->>'aic'; end if;
  if new.recording_url            is not distinct from old.recording_url            then new.recording_url := b->>'rec'; end if;
  -- SeQRView values belonged to the old number: the portal looks the new one up
  if new.seqrview_status          is not distinct from old.seqrview_status          then new.seqrview_status := null; end if;
  if new.seqrview_name            is not distinct from old.seqrview_name            then new.seqrview_name := null; end if;
  if new.seqrview_onboard         is not distinct from old.seqrview_onboard         then new.seqrview_onboard := null; end if;
  if new.seqrview_onboarded_on    is not distinct from old.seqrview_onboarded_on    then new.seqrview_onboarded_on := null; end if;
  if new.onboarded                is not distinct from old.onboarded                then new.onboarded := null; end if;
  return new;
end $$;

drop trigger if exists zz_number_reset on public.operator_calling;
create trigger zz_number_reset before insert or update on public.operator_calling for each row execute function public.ec_number_reset();
