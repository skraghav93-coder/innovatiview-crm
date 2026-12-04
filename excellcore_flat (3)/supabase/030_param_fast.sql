-- [030] PARAM sync, fast version: the harry-sync function now streams each PARAM report straight into the database (COPY) and the
-- counting is done here in SQL, so even a report of several lakh rows fits in the function's limits ("WORKER_RESOURCE_LIMIT").
-- Run after 029. Safe to run again.

-- a number inside a text cell ("1,200" -> 1200, "60%" -> 60); empty / no number -> null
create or replace function public.harry_num(x text) returns numeric language sql immutable parallel safe as $$
  select nullif(substring(replace(coalesce(x, ''), ',', '') from '-?\d+(?:\.\d+)?'), '')::numeric $$;
-- seconds since midnight of the first hh:mm[:ss] in a text cell (download time)
create or replace function public.harry_secs(x text) returns int language sql immutable parallel safe as $$
  select case when m is null then null else m[1]::int * 3600 + m[2]::int * 60 + coalesce(m[3], '0')::int end
    from (select regexp_match(coalesce(x, ''), '(\d{1,2}):(\d{2})(?::(\d{2}))?') m) s $$;

-- Shift_Enrollment: for every two consecutive exam shifts of a day, the roll numbers enrolled in one and not the other
create or replace function public.harry_shift_mismatch(pid text, dt date) returns void language plpgsql security definer set search_path = public as $$
declare sh text[]; i int;
begin
  select array_agg(shift order by nullif(regexp_replace(shift, '\D', '', 'g'), '')::int nulls last, shift) into sh
    from (select distinct shift from harry_shifts where project_id = pid and kind = 'ES' and exam_date = dt) s;
  if sh is null or array_length(sh, 1) < 2 then return; end if;
  for i in 1 .. array_length(sh, 1) - 1 loop
    continue when not exists (select 1 from harry_center where project_id = pid and exam_date = dt and shift = sh[i] and rolls is not null)
              or not exists (select 1 from harry_center where project_id = pid and exam_date = dt and shift = sh[i + 1] and rolls is not null);
    -- shift i: enrolled here, not in shift i+1
    update harry_center h set d = h.d || jsonb_build_object('x_next', cardinality(z.df), 'x_next_rolls', to_jsonb(z.df[1:300]), 'x_next_shift', sh[i + 1])
      from (select a.center_code, array(select unnest(a.rolls) except select unnest(coalesce(b.rolls, '{}'))) df
              from harry_center a left join harry_center b on b.project_id = a.project_id and b.exam_date = a.exam_date and b.shift = sh[i + 1] and b.center_code = a.center_code
             where a.project_id = pid and a.exam_date = dt and a.shift = sh[i] and a.rolls is not null) z
     where h.project_id = pid and h.exam_date = dt and h.shift = sh[i] and h.center_code = z.center_code;
    -- shift i+1: enrolled here, not in shift i
    update harry_center h set d = h.d || jsonb_build_object('x_prev', cardinality(z.df), 'x_prev_rolls', to_jsonb(z.df[1:300]), 'x_prev_shift', sh[i])
      from (select b.center_code, array(select unnest(b.rolls) except select unnest(coalesce(a.rolls, '{}'))) df
              from harry_center b left join harry_center a on a.project_id = b.project_id and a.exam_date = b.exam_date and a.shift = sh[i] and a.center_code = b.center_code
             where b.project_id = pid and b.exam_date = dt and b.shift = sh[i + 1] and b.rolls is not null) z
     where h.project_id = pid and h.exam_date = dt and h.shift = sh[i + 1] and h.center_code = z.center_code;
  end loop;
end $$;
revoke execute on function public.harry_shift_mismatch(text, date) from public, anon, authenticated;
