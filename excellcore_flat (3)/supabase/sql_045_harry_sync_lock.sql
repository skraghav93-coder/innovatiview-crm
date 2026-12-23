-- 045  PARAM sync: no more "deadlock detected" (13 Dec 2026)
-- Two PARAM syncs of the same project at the same moment (the automatic schedule and "Sync now", or two people) wrote the same
-- rows in a different order and PostgreSQL stopped one of them ("deadlock detected", sync shown as partial).
-- Now every PARAM write of a project takes the same lock (harry-sync takes it per report; this function takes it too), so a
-- second sync waits a few seconds instead of failing; TV Data Download rows are written in center-code order.
-- Needs 043. Deploy the updated harry-sync function too. Safe to run more than once.

create or replace function public.harry_apply_tv(pid text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform pg_advisory_xact_lock(hashtext('harry:' || pid));   -- waits for a PARAM sync of the same project
  insert into tv_data_download_calling as t (project_code, project_id, service, center_code,
         devices_data_download, devices_transaction_done, unique_bio_device, unique_aadhar_transaction)
  select coalesce(public.svc_pcode(pid, 'Biometric'), pid), pid, 'Biometric', s.center_code, s.dd::text, s.tx::text, s.ub::text, s.tx::text
    from (select center_code,
                 count(*) filter (where src = 'dd') dd,
                 count(distinct nullif(bio_device, '')) filter (where src = 'train') ub,
                 count(*) filter (where src = 'train_tx') tx
            from harry_devices where project_id = pid group by center_code) s
   order by s.center_code   -- rows always locked in the same order
  on conflict (project_code, service, center_code) do update set
    devices_data_download = excluded.devices_data_download,
    devices_transaction_done = excluded.devices_transaction_done,
    unique_bio_device = excluded.unique_bio_device,
    unique_aadhar_transaction = excluded.unique_aadhar_transaction,
    updated_at = now()
  where (t.devices_data_download, t.devices_transaction_done, t.unique_bio_device, t.unique_aadhar_transaction)
        is distinct from (excluded.devices_data_download, excluded.devices_transaction_done, excluded.unique_bio_device, excluded.unique_aadhar_transaction);
  get diagnostics n = row_count; return n;
end $$;
revoke execute on function public.harry_apply_tv(text) from public, anon, authenticated;
