-- [033] ZM / VC mobile and email in ZM/VC DB, and logins straight from there.
--   ZM List gets ZM Mobile + ZM Email; Vendor Coordinator list gets VC Email.
--   Whoever signs in with a ZM Email becomes a ZM login (Vendor Manager) for the states of those rows; with a VC Email, a VC login for
--   those cities. No entry in PM/RM/AM DB is needed (that route from 032 still works too).
-- Run after 032. Safe to run again.

alter table public.zm_state add column if not exists zm_mobile text;
alter table public.zm_state add column if not exists zm_email text;
alter table public.vc_coordinators add column if not exists vc_email text;
create index if not exists zm_state_email on public.zm_state (lower(trim(zm_email)));
create index if not exists vc_coordinators_email on public.vc_coordinators (lower(trim(vc_email)));

-- the zone: by email in ZM/VC DB first, then by designation in PM/RM/AM DB (032)
create or replace function public.ec_zone_kind() returns text language sql stable security definer set search_path = public as $$
  select case when public.app_role() <> 'Vendor Manager' then 'all'
              when exists (select 1 from zm_state z where lower(trim(z.zm_email)) = public.ec_email() and coalesce(z.status, '') !~* 'inactive') then 'zm'
              when exists (select 1 from vc_coordinators v where lower(trim(v.vc_email)) = public.ec_email() and coalesce(v.status, '') !~* 'inactive') then 'vc'
              when e.role ~* '^\s*(zm|zonal\s*(manager|head))\s*$' then 'zm'
              when e.role ~* '^\s*(vc|vendor\s*co-?ordinator)\s*$' then 'vc'
              else 'all' end
    from (select (select role from employees where id::text = public.my_employee_id()) role) e $$;
create or replace function public.ec_zone_areas() returns table(state text, city text) language plpgsql stable security definer set search_path = public as $$
declare k text := public.ec_zone_kind(); e record; em text := public.ec_email();
begin
  if k = 'all' then return; end if;
  select * into e from employees where id::text = public.my_employee_id();
  if k = 'zm' then
    return query select distinct public.ec_norm(z.state), null::text from zm_state z
      where coalesce(z.status, '') !~* 'inactive'
        and (lower(trim(z.zm_email)) = em or (e.id is not null and public.ec_norm(z.zm_name) = public.ec_norm(e.name)));
  else
    return query select distinct public.ec_norm(v.state), public.ec_norm(v.city) from vc_coordinators v
      where coalesce(v.status, '') !~* 'inactive'
        and (lower(trim(v.vc_email)) = em
             or (e.id is not null and (public.ec_norm(v.coordinator_name) = public.ec_norm(e.name)
                 or (length(regexp_replace(coalesce(v.mobile, ''), '\D', '', 'g')) >= 10
                     and right(regexp_replace(coalesce(v.mobile, ''), '\D', '', 'g'), 10) = right(regexp_replace(coalesce(e.contact, ''), '\D', '', 'g'), 10)))));
  end if;
end $$;

-- a login whose email is a ZM / VC email becomes Vendor Manager (only from AM, the starting role; never Super Admin / Admin / PM / RM / Special)
create or replace function public.link_zone(only_email text default null) returns void language sql security definer set search_path = public as $$
  update profiles pr set role = 'Vendor Manager'
   where pr.role = 'AM' and (only_email is null or lower(pr.email) = lower(only_email))
     and (exists (select 1 from zm_state z where lower(trim(z.zm_email)) = lower(pr.email) and coalesce(z.status, '') !~* 'inactive')
       or exists (select 1 from vc_coordinators v where lower(trim(v.vc_email)) = lower(pr.email) and coalesce(v.status, '') !~* 'inactive')) $$;
revoke execute on function public.link_zone(text) from public, anon, authenticated;
create or replace function public.link_on_profile() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.link_profiles(new.email); perform public.link_zone(new.email); return null; end $$;
create or replace function public.link_on_zone() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.link_zone(null); return null; end $$;
drop trigger if exists link_on_zm on public.zm_state;
create trigger link_on_zm after insert or update of zm_email, status on public.zm_state for each statement execute function public.link_on_zone();
drop trigger if exists link_on_vco on public.vc_coordinators;
create trigger link_on_vco after insert or update of vc_email, status on public.vc_coordinators for each statement execute function public.link_on_zone();
select public.link_zone(null);   -- people who have already signed in

-- the signed-in person's email: from the login token, else from their profile (more robust)
create or replace function public.ec_email() returns text language sql stable security definer set search_path = public as $$
  select case when public.ec_view_as() is not null then (select lower(email) from profiles where id = public.ec_view_as())
              else coalesce(nullif(lower(auth.jwt() ->> 'email'), ''), (select lower(email) from profiles where id = auth.uid())) end $$;

-- sign-in: besides Innovatiview accounts, PM/RM/AM DB and special logins, a ZM Email / VC Email from ZM/VC DB may sign in
create or replace function public.only_innovatiview() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if lower(split_part(new.email, '@', 2)) in ('innovatiview.in', 'innovatiview.com') then return new; end if;
  if exists (select 1 from employees e where lower(trim(e.email)) = lower(trim(new.email)) and coalesce(e.status, 'Active') <> 'Inactive') then return new; end if;
  if exists (select 1 from special_logins s where s.email = lower(trim(new.email)) and s.active) then return new; end if;
  if exists (select 1 from zm_state z where lower(trim(z.zm_email)) = lower(trim(new.email)) and coalesce(z.status, '') !~* 'inactive') then return new; end if;
  if exists (select 1 from vc_coordinators v where lower(trim(v.vc_email)) = lower(trim(new.email)) and coalesce(v.status, '') !~* 'inactive') then return new; end if;
  raise exception 'This email is not allowed. Use an Innovatiview account or ask an Admin to add your email to the people list or ZM/VC DB.';
end $$;
