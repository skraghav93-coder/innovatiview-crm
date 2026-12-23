-- RESTORE operator names, numbers and calling status that were emptied by mistake.
-- Uses the change history (change_log): for every Operator Calling row where one of these values was emptied in the last
-- HOURS hours, the last value it had before is put back - only if the row is still empty there now.
-- 1) Run PART 1 alone first: it only SHOWS what would be restored.  2) If it looks right, run PART 2.
-- Change 12 below if the loss happened earlier than 12 hours ago.

-- ================= PART 1: preview (changes nothing) =================
with lost as (
  select distinct on (c.project_code, c.row_key, c.field)
         c.project_code, c.row_key, c.field, c.old_value, c.at, c.actor_email,
         (regexp_match(c.row_key, '^(\S+) Operator Calling (.+) (\d{4}-\d{2}-\d{2}) OP (\d+)$')) as k
    from change_log c
   where c.table_name = 'operator_calling' and c.action = 'modified'
     and c.field in ('Biometric Operator Name', 'Biometric Operator Number', 'Biometric Calling Status')
     and coalesce(c.new_value, '') = '' and coalesce(c.old_value, '') <> ''
     and c.at > now() - interval '12 hours'
   order by c.project_code, c.row_key, c.field, c.at asc   -- the value from before the FIRST time it was emptied
)
select l.project_code, l.k[2] as center, l.k[3] as exam_date, l.k[4] as op, l.field, l.old_value as will_restore,
       to_char(l.at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') as emptied_at_ist, coalesce(l.actor_email, '(server)') as emptied_by
  from lost l
  join operator_calling o on o.project_code = l.project_code and o.service = l.k[1] and o.center_code = l.k[2]
                         and o.exam_date = l.k[3]::date and o.op_no = l.k[4]::int
 where (l.field = 'Biometric Operator Name'   and coalesce(o.biometric_operator_name, '') = '')
    or (l.field = 'Biometric Operator Number' and coalesce(o.biometric_operator_number, '') = '')
    or (l.field = 'Biometric Calling Status'  and coalesce(o.biometric_calling_status, '') = '')
 order by 1, 2, 3, 4, 5;


-- ================= PART 2: restore (run after checking PART 1) =================
/*
with lost as (
  select distinct on (c.project_code, c.row_key, c.field)
         c.project_code, c.row_key, c.field, c.old_value,
         (regexp_match(c.row_key, '^(\S+) Operator Calling (.+) (\d{4}-\d{2}-\d{2}) OP (\d+)$')) as k
    from change_log c
   where c.table_name = 'operator_calling' and c.action = 'modified'
     and c.field in ('Biometric Operator Name', 'Biometric Operator Number', 'Biometric Calling Status')
     and coalesce(c.new_value, '') = '' and coalesce(c.old_value, '') <> ''
     and c.at > now() - interval '12 hours'
   order by c.project_code, c.row_key, c.field, c.at asc
), per_row as (
  select project_code, k[1] as service, k[2] as center, k[3]::date as exam_date, k[4]::int as op,
         max(old_value) filter (where field = 'Biometric Operator Name')   as nm,
         max(old_value) filter (where field = 'Biometric Operator Number') as num,
         max(old_value) filter (where field = 'Biometric Calling Status')  as st
    from lost where k is not null group by 1, 2, 3, 4, 5
)
update operator_calling o
   set biometric_operator_name   = coalesce(nullif(o.biometric_operator_name, ''), r.nm),
       biometric_operator_number = coalesce(nullif(o.biometric_operator_number, ''), r.num),
       biometric_calling_status  = coalesce(nullif(o.biometric_calling_status, ''), r.st)
  from per_row r
 where o.project_code = r.project_code and o.service = r.service and o.center_code = r.center
   and o.exam_date = r.exam_date and o.op_no = r.op
   and (coalesce(o.biometric_operator_name, '') = '' or coalesce(o.biometric_operator_number, '') = '' or coalesce(o.biometric_calling_status, '') = '');
*/
