-- 041  Process Excellence tab (10 Dec 2026)
-- One table holds every Process Excellence sheet: the audit answers typed by the team, ratings, escalations and the
-- sheet settings (PM reporting time ...). Rows and fixed columns (centers, RM, AM, vendor, city head, counts) are not
-- stored: the CRM builds them from the project's own data each time.
--   project_code + service + sheet + row_key -> data (jsonb: column key -> value)
-- Who:
--   read : Super Admin, Admin, Special logins (Process Excellence team), and PM / RM / AM of the project
--   write: Super Admin, Admin; Special logins with "edit" on the sheet "Process Excellence" (or all sheets);
--          Project Manager of the project on "Rating by PM" and "Escalations" only
-- Safe to run more than once.

create table if not exists public.pe_data (
  project_code text not null,
  service      text not null,
  sheet        text not null,
  row_key      text not null,
  data         jsonb not null default '{}'::jsonb,
  updated_by   uuid default auth.uid(),
  updated_by_name text,
  updated_at   timestamptz not null default now(),
  primary key (project_code, service, sheet, row_key)
);
create index if not exists pe_data_proj on public.pe_data (project_code, service);
alter table public.pe_data enable row level security;

create or replace function public.pe_can_edit(pc text, sh text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    app_role() in ('Super Admin','Admin')
    or (app_role() = 'Special' and exists (
          select 1 from special_logins s, jsonb_array_elements(coalesce(s.perms,'[]'::jsonb)) e
           where s.email = lower(auth.jwt()->>'email') and s.active
             and e->>'mode' = 'edit'
             and ((e->'sheets') ? '*' or (e->'sheets') ? 'Process Excellence')))
    or (app_role() = 'Project Manager' and sh in ('Rating by PM','Escalations') and can_scope_project(pc)),
  false) $$;

drop policy if exists pe_read on public.pe_data;
create policy pe_read on public.pe_data for select to authenticated
  using (app_role() in ('Super Admin','Admin','Special') or can_scope_project(project_code));

drop policy if exists pe_ins on public.pe_data;
create policy pe_ins on public.pe_data for insert to authenticated with check (public.pe_can_edit(project_code, sheet));
drop policy if exists pe_upd on public.pe_data;
create policy pe_upd on public.pe_data for update to authenticated
  using (public.pe_can_edit(project_code, sheet)) with check (public.pe_can_edit(project_code, sheet));
drop policy if exists pe_del on public.pe_data;
create policy pe_del on public.pe_data for delete to authenticated using (public.pe_can_edit(project_code, sheet));

grant select, insert, update, delete on public.pe_data to authenticated;
