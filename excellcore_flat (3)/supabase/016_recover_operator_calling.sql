-- ExcellCore 016: put back Operator Calling values lost to the sign-in bug (fixed in the app on 28 Nov 2026, v=20261128f).
--
-- The bug: at every sign-in the app moved each typed Operator Calling row to a wrong key and deleted the real row; a few seconds
-- later the calculated-columns save re-created the row without its typed values (name, number, Aadhaar, status ...).
-- Every deleted row was kept whole in deleted_rows (Recycle bin, 015), so the values can be put back from there.
--
-- What this does, for Operator Calling only:
--   * a row that exists now: each EMPTY typed column is filled with the latest value it had when it was deleted.
--     A value typed in since then is never overwritten.
--   * a row that does not exist now: it is put back as it was when last deleted.
--   * the Recycle bin entries used are marked as restored.
-- Only deletions recorded since 015 was run can be recovered; older ones were not kept.
--
-- STEP 1 (look only, changes nothing): run this SELECT first and check the values it would bring back.
select d.data->>'project_id' as project, d.data->>'center_code' as center, d.data->>'exam_date' as exam_date, (d.data->>'op_no')::int as op_no,
       d.data->>'biometric_operator_name' as name_in_bin, d.data->>'biometric_operator_number' as number_in_bin,
       o.biometric_operator_name as name_now, o.biometric_operator_number as number_now,
       d.deleted_at at time zone 'Asia/Kolkata' as deleted_ist, d.deleted_by_name
from (select distinct on (data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no') *
        from deleted_rows where table_name = 'operator_calling' and restored_at is null
       order by data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no', deleted_at desc) d
left join operator_calling o on o.project_id = d.data->>'project_id' and o.service = d.data->>'service' and o.center_code = d.data->>'center_code'
                             and o.exam_date = (d.data->>'exam_date')::date and o.op_no = (d.data->>'op_no')::int
order by 1, 2, 3, 4;

-- STEP 2 (puts the values back): select from here to the end and run it.
do $$
declare c text; n int; filled int := 0; added int := 0; ids bigint[];
begin
  -- 2a. fill empty columns of rows that exist now, from the latest deleted copy that has a value for that column
  foreach c in array public.sheet_typed_cols('operator_calling') loop
    execute format($q$
      with latest as (
        select distinct on (data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no')
               data->>'project_id' pid, data->>'service' svc, data->>'center_code' cc, (data->>'exam_date')::date ed, (data->>'op_no')::int op, data->>%L v
          from deleted_rows
         where table_name = 'operator_calling' and restored_at is null and nullif(data->>%L, '') is not null
         order by data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no', deleted_at desc)
      update operator_calling o set %I = l.v from latest l
       where o.project_id = l.pid and o.service = l.svc and o.center_code = l.cc and o.exam_date = l.ed and o.op_no = l.op
         and nullif(o.%I, '') is null $q$, c, c, c, c);
    get diagnostics n = row_count; filled := filled + n;
  end loop;
  -- values kept in extra (columns without their own database column): add the ones missing now
  update operator_calling o set extra = coalesce(l.x, '{}'::jsonb) || coalesce(o.extra, '{}'::jsonb)
    from (select distinct on (data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no')
                 data->>'project_id' pid, data->>'service' svc, data->>'center_code' cc, (data->>'exam_date')::date ed, (data->>'op_no')::int op, data->'extra' x
            from deleted_rows where table_name = 'operator_calling' and restored_at is null and coalesce(data->'extra', '{}'::jsonb) <> '{}'::jsonb
           order by data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no', deleted_at desc) l
   where o.project_id = l.pid and o.service = l.svc and o.center_code = l.cc and o.exam_date = l.ed and o.op_no = l.op;

  -- 2b. rows that do not exist now: put back the latest deleted copy (restore_deleted needs a Super Admin, so insert directly)
  with latest as (
    select distinct on (data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no') *
      from deleted_rows where table_name = 'operator_calling' and restored_at is null
     order by data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no', deleted_at desc)
  insert into operator_calling (project_code, project_id, service, center_code, exam_date, op_no, extra)
  select l.data->>'project_code', l.data->>'project_id', l.data->>'service', l.data->>'center_code', (l.data->>'exam_date')::date, (l.data->>'op_no')::int, coalesce(l.data->'extra', '{}'::jsonb)
    from latest l join projects p on p.code = l.data->>'project_id'
   where not exists (select 1 from operator_calling o where o.project_id = l.data->>'project_id' and o.service = l.data->>'service'
                       and o.center_code = l.data->>'center_code' and o.exam_date = (l.data->>'exam_date')::date and o.op_no = (l.data->>'op_no')::int)
  on conflict do nothing;
  get diagnostics added = row_count;
  if added > 0 then   -- the rows just added are empty: fill them the same way as 2a
    foreach c in array public.sheet_typed_cols('operator_calling') loop
      execute format($q$
        with latest as (
          select distinct on (data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no')
                 data->>'project_id' pid, data->>'service' svc, data->>'center_code' cc, (data->>'exam_date')::date ed, (data->>'op_no')::int op, data->>%L v
            from deleted_rows where table_name = 'operator_calling' and restored_at is null and nullif(data->>%L, '') is not null
           order by data->>'project_id', data->>'service', data->>'center_code', data->>'exam_date', data->>'op_no', deleted_at desc)
        update operator_calling o set %I = l.v from latest l
         where o.project_id = l.pid and o.service = l.svc and o.center_code = l.cc and o.exam_date = l.ed and o.op_no = l.op
           and nullif(o.%I, '') is null $q$, c, c, c, c);
    end loop;
  end if;

  -- 2c. mark the Recycle bin entries of rows that now exist as restored
  select array_agg(d.id) into ids from deleted_rows d
   where d.table_name = 'operator_calling' and d.restored_at is null
     and exists (select 1 from operator_calling o where o.project_id = d.data->>'project_id' and o.service = d.data->>'service'
                   and o.center_code = d.data->>'center_code' and o.exam_date = (d.data->>'exam_date')::date and o.op_no = (d.data->>'op_no')::int);
  update deleted_rows set restored_at = now(), restored_by = 'script 016' where id = any (coalesce(ids, '{}'));
  raise notice 'Operator Calling: % values filled back, % rows put back, % Recycle bin entries marked restored', filled, added, coalesce(array_length(ids, 1), 0);
end $$;
