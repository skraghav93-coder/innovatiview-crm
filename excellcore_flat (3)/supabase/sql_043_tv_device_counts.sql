-- 043  TV Data Download Calling: device counts from PARAM (13 Dec 2026)
-- The four PARAM counts are no longer typed on the screen, so PARAM's figure is written as it is (0 included) for every
-- center PARAM has seen. Centers PARAM has not seen keep what they had.
--   # Devices Data Download     = devices in the data download report (exam shift)
--   # Devices Transaction Done  = devices with Aadhaar transactions in the training shift (was: training enrollment devices)
--   # Unique Bio Device         = distinct bio devices in the training shift enrollments
--   # Unique Aadhar Transaction = devices with Aadhaar transactions in the training shift
-- "# Device" is no longer stored: the screen shows Tab of the Bio Center List.
-- Needs 029 (harry_devices). Safe to run more than once; refreshes every project at the end.

create or replace function public.harry_apply_tv(pid text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into tv_data_download_calling as t (project_code, project_id, service, center_code,
         devices_data_download, devices_transaction_done, unique_bio_device, unique_aadhar_transaction)
  select coalesce(public.svc_pcode(pid, 'Biometric'), pid), pid, 'Biometric', s.center_code, s.dd::text, s.tx::text, s.ub::text, s.tx::text
    from (select center_code,
                 count(*) filter (where src = 'dd') dd,
                 count(distinct nullif(bio_device, '')) filter (where src = 'train') ub,
                 count(*) filter (where src = 'train_tx') tx
            from harry_devices where project_id = pid group by center_code) s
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

-- refresh every project that has PARAM devices
select project_id, public.harry_apply_tv(project_id) as centers_updated from (select distinct project_id from public.harry_devices) d;
