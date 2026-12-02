-- [024] When the operator number of an Operator Calling row is changed or removed, the calling results of that row belonged to
-- the old number, so they are cleared: Biometric Calling Status, AI Calling Status, AI Calling, Recording URL and the SeQRView values.
-- Done in the database too, so it holds whoever changes the number and however (screen, upload, another tool).
-- A value given in the same change (e.g. a new number and its status uploaded together) is kept. Run after 023. Safe to run again.

create or replace function public.ec_number_reset() returns trigger language plpgsql as $$
begin
  if regexp_replace(coalesce(new.biometric_operator_number, ''), '\D', '', 'g') is distinct from regexp_replace(coalesce(old.biometric_operator_number, ''), '\D', '', 'g') then
    if new.biometric_calling_status is not distinct from old.biometric_calling_status then new.biometric_calling_status := null; end if;
    if new.ai_calling_status        is not distinct from old.ai_calling_status        then new.ai_calling_status := null; end if;
    if new.ai_calling               is not distinct from old.ai_calling               then new.ai_calling := null; end if;
    if new.recording_url            is not distinct from old.recording_url            then new.recording_url := null; end if;
    if new.seqrview_status          is not distinct from old.seqrview_status          then new.seqrview_status := null; end if;
    if new.seqrview_name            is not distinct from old.seqrview_name            then new.seqrview_name := null; end if;
    if new.seqrview_onboard         is not distinct from old.seqrview_onboard         then new.seqrview_onboard := null; end if;
    if new.seqrview_onboarded_on    is not distinct from old.seqrview_onboarded_on    then new.seqrview_onboarded_on := null; end if;
    if new.onboarded                is not distinct from old.onboarded                then new.onboarded := null; end if;
  end if;
  return new;
end $$;

-- "zz_" so it runs after the other checks on the table (they run in name order)
drop trigger if exists zz_number_reset on public.operator_calling;
create trigger zz_number_reset before update on public.operator_calling for each row execute function public.ec_number_reset();
