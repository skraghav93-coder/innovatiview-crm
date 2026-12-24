-- sql_048  (v=20261216a)  Run once in Supabase → SQL Editor. Safe to run again.
-- 1. Admin can hide columns for everyone  (portal_settings.hidden_cols: { "<sheet>": ["Column", ...] })
-- 2. ZM / VC access by state matches close spellings of the same state:
--    "Jammu & Kashmir" = "Jammu and Kashmir" = "Jammu, Kashmir" = "JAMMU  AND KASHMIR"

-- ---------------------------------------------------------------- 1. hide columns for all
alter table public.portal_settings add column if not exists hidden_cols jsonb not null default '{}'::jsonb;

-- ---------------------------------------------------------------- 2. close state names
-- the state as a set of words: lower case, "&" = "and", punctuation dropped, "and" / "the" / "of" ignored, words sorted
create or replace function public.ec_state_key(x text) returns text language sql immutable as $$
  select coalesce(string_agg(w, ' ' order by w), '')
    from (select distinct w from regexp_split_to_table(
            regexp_replace(replace(lower(coalesce(x, '')), '&', ' and '), '[^a-z0-9]+', ' ', 'g'), ' ') w
          where w <> '' and w not in ('and', 'the', 'of')) s $$;
grant execute on function public.ec_state_key(text) to authenticated;

-- the ZM / VC keys (state|city) now also carry every spelling of the same state used by the centers,
-- so the existing fast rules (sql_035) find "Jammu, Kashmir" centers for a ZM listed under "Jammu & Kashmir"
create or replace function public.ec_zone_keys() returns text[] language sql stable security definer set search_path = public as $$
  with a as (select public.ec_norm(state) st, coalesce(public.ec_norm(city), '') ci from public.ec_zone_areas()),
       sp as (select distinct public.ec_norm(c.state) st from public.centers c where c.state is not null)
  select coalesce(array_agg(distinct k), '{}') from (
    select a.st || '|' || a.ci k from a
    union
    select sp.st || '|' || a.ci from a join sp on public.ec_state_key(sp.st) = public.ec_state_key(a.st) and sp.st <> a.st
  ) z $$;
grant execute on function public.ec_zone_keys() to authenticated;

-- check: select public.ec_state_key('Jammu & Kashmir'), public.ec_state_key('Jammu, Kashmir'), public.ec_state_key('jammu and  kashmir');

-- the row-by-row check (used by a few older rules) matches close state names too
create or replace function public.ec_zone_sc(st text, ct text) returns boolean language sql stable security definer set search_path = public as $$
  select public.ec_zone_kind() = 'all'
      or exists (select 1 from public.ec_zone_areas() a where public.ec_state_key(a.state) = public.ec_state_key(st) and (a.city is null or a.city = public.ec_norm(ct))) $$;
