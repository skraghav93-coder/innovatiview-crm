-- [018] City Head "Name-Mobile" on the center list
-- Super Admin, Admin and Vendor Manager already save centers directly.
-- An RM may change only the City Head of the centers where he is the RM; he does it through
-- set_city_head(), which checks that and touches nothing but city_head (and extra.ch).
-- Run after 017. Safe to run again.

create or replace function public.set_city_head(p_project text, p_service text, p_center text, p_value text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v text := nullif(btrim(coalesce(p_value, '')), '');
  num text;
  nm text;
  n int;
begin
  if app_role() is null then raise exception 'Not signed in'; end if;
  if not (app_role() in ('Super Admin', 'Admin', 'Vendor Manager')
          or (app_role() = 'RM' and exists (select 1 from center_assignments a
                where a.project_code = p_project and a.center_code = p_center and a.rm_id::text = my_employee_id()))) then
    raise exception 'Only Super Admin, Admin, Vendor Manager or the center''s RM can change the City Head';
  end if;
  if v is not null then
    num := substring(v from '([+0-9][0-9 -]{3,})$');   -- the number at the end, as in Sandeep-9654448223
    if num is not null then
      nm := btrim(regexp_replace(left(v, length(v) - length(num)), '[\s\-:,]+$', ''));
      num := regexp_replace(num, '\D', '', 'g');
      if length(num) = 12 and left(num, 2) = '91' then num := right(num, 10); end if;
      if length(num) = 11 and left(num, 1) = '0' then num := right(num, 10); end if;
      if num !~ '^[6-9][0-9]{9}$' then raise exception 'City Head mobile must be a 10 digit mobile number starting with 6, 7, 8 or 9'; end if;
      v := case when nm = '' then num else nm || '-' || num end;   -- kept as Name-Mobile
    end if;
  end if;
  update centers set city_head = v,
         extra = case when v is null then coalesce(extra, '{}'::jsonb) - 'ch' else jsonb_set(coalesce(extra, '{}'::jsonb), '{ch}', to_jsonb(v)) end
   where project_code = p_project and service = p_service and center_code = p_center;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Center % not found', p_center; end if;
  return v;
end $$;

revoke all on function public.set_city_head(text, text, text, text) from public, anon;
grant execute on function public.set_city_head(text, text, text, text) to authenticated;
