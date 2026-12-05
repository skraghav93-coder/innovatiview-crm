-- ExcellCore database, part 035 (run after sql_029-034_param_loginas_zmvc.sql). Safe to run again.
-- [035] Speed: the ZM / VC check on OP List and Guard List ran a lookup for EVERY row (statement timeout on those lists).
-- The person's states / cities are now worked out once per request and each row is only compared with that list.
create or replace function public.ec_zone_keys() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(a.state || '|' || coalesce(a.city, '')), '{}') from public.ec_zone_areas() a $$;
grant execute on function public.ec_zone_keys() to authenticated;
do $$ declare p record; q text; c text; z text := '((SELECT public.ec_zone_kind()) = ''all'' OR (public.ec_norm(state) || ''|'') = ANY ((SELECT public.ec_zone_keys())::text[]) OR (public.ec_norm(state) || ''|'' || public.ec_norm(city)) = ANY ((SELECT public.ec_zone_keys())::text[]))';
  n int := 0;
begin
  for p in select * from pg_policies where schemaname = 'public' and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'ec_zone_sc\(state, city\)' loop
    q := replace(p.qual, 'ec_zone_sc(state, city)', z); c := replace(p.with_check, 'ec_zone_sc(state, city)', z);
    execute format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename)
         || case when q is not null then format(' using (%s)', q) else '' end || case when c is not null then format(' with check (%s)', c) else '' end;
    n := n + 1;
  end loop;
  raise notice '% OP List / Guard List rules made fast', n;
end $$;

-- ZM / VC: their centers found through an index on the state instead of normalising every center's state on each request
create index if not exists centers_state_norm on public.centers (public.ec_norm(state));
create or replace function public.ec_zone_centers() returns table(project_code text, center_code text) language plpgsql stable security definer set search_path = public as $$
declare keys text[] := public.ec_zone_keys(); sts text[];
begin
  if cardinality(keys) = 0 then return; end if;
  sts := array(select distinct split_part(x, '|', 1) from unnest(keys) x);
  return query select distinct c.project_code, c.center_code from centers c
    where public.ec_norm(c.state) = any (sts)
      and ((public.ec_norm(c.state) || '|') = any (keys) or (public.ec_norm(c.state) || '|' || public.ec_norm(c.city)) = any (keys));
end $$;

-- Call status: the portal shows only the LATEST status of each center, but read the whole history at sign-in.
-- This view gives the latest row per center, with the same access rules as calling_log (security_invoker).
create index if not exists calling_log_latest_idx on public.calling_log (project_code, center_code, id desc);
create or replace view public.calling_log_latest with (security_invoker = on) as
  select distinct on (project_code, center_code) id, project_code, center_code, status, note, called_by, called_at
    from public.calling_log order by project_code, center_code, id desc;
grant select on public.calling_log_latest to authenticated;
analyze public.centers; analyze public.calling_log;
