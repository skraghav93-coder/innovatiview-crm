-- 026: SeQRView results saved in the database for EVERY operator row (not only the rows someone had on screen).
-- Run once in Supabase → SQL Editor. Safe to run again.

-- PART 1 (always): when each row was last checked in SeQRView, so the seqrview-sync function knows what to check next
alter table public.operator_calling add column if not exists seqrview_checked_at timestamptz;
create index if not exists operator_calling_sq_checked_idx on public.operator_calling (seqrview_checked_at nulls first);
-- a changed operator number or SeQRView number must be checked again
create or replace function public.sq_recheck() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and (new.biometric_operator_number is distinct from old.biometric_operator_number or new.seqview_number is distinct from old.seqview_number)
    then new.seqrview_checked_at := null; end if;
  return new;
end $$;
drop trigger if exists sq_recheck on public.operator_calling;
create trigger sq_recheck before update on public.operator_calling for each row execute function public.sq_recheck();

-- PART 2 (optional, needs the pg_cron and pg_net extensions switched on in Database → Extensions):
-- runs the seqrview-sync function every 15 minutes, so the database stays up to date by itself.
-- Before running PART 2, replace YOUR-PROJECT-REF and YOUR-SYNC-TOKEN (the same text you saved as the SYNC_TOKEN secret of the function).
/*
select cron.unschedule('excellcore-seqrview-sync') where exists (select 1 from cron.job where jobname = 'excellcore-seqrview-sync');
select cron.schedule('excellcore-seqrview-sync', '0,15,30,45 * * * *', $job$
  select net.http_post(
    url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/seqrview-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-token', 'YOUR-SYNC-TOKEN'),
    body := '{}'::jsonb, timeout_milliseconds := 150000);
$job$);
*/
