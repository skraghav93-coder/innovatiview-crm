-- [019] Vendor Coordinator (VC) by location
-- The VC Name on the center list, Mock Calling, Exam day Calling and OP List is the Vendor Coordinator of the center's location,
-- no longer the vendor name from the Vendor DB. Admins keep the list in ZM/VC DB: State, City (empty = the whole state), name, mobile.
-- A center can still be given another coordinator by hand on the center list (kept in centers.extra.vco).
-- Run after 018. Safe to run again.

create table if not exists public.vc_coordinators (
  state            text not null,
  city             text not null default '',          -- '' = every city of the state without its own row
  coordinator_name text not null,
  mobile           text,
  status           text not null default 'Active',
  created_at timestamptz, created_by_id uuid, created_by_email text, created_by_name text,
  updated_at timestamptz, updated_by_id uuid, updated_by_email text, updated_by_name text,
  primary key (state, city)
);

alter table public.vc_coordinators enable row level security;
grant select, insert, update, delete on public.vc_coordinators to authenticated;
drop policy if exists sel_vc_coordinators on public.vc_coordinators;
drop policy if exists ins_vc_coordinators on public.vc_coordinators;
drop policy if exists upd_vc_coordinators on public.vc_coordinators;
drop policy if exists del_vc_coordinators on public.vc_coordinators;
create policy sel_vc_coordinators on public.vc_coordinators for select to authenticated using (app_role() is not null);
create policy ins_vc_coordinators on public.vc_coordinators for insert to authenticated with check (app_role() in ('Super Admin', 'Admin'));
create policy upd_vc_coordinators on public.vc_coordinators for update to authenticated using (app_role() in ('Super Admin', 'Admin')) with check (app_role() in ('Super Admin', 'Admin'));
create policy del_vc_coordinators on public.vc_coordinators for delete to authenticated using (app_role() in ('Super Admin', 'Admin'));

drop trigger if exists stamp_who on public.vc_coordinators;
create trigger stamp_who before insert or update on public.vc_coordinators for each row execute function public.stamp_who();
