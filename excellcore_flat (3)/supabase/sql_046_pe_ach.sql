-- 046  Process Excellence: ACH Name & No refreshed by hand (13 Dec 2026)
-- The Process Excellence tab no longer follows the center list's ACH Name & No live. It uses the copy kept here, taken when
-- the Process Excellence team presses "Refresh ACH from CRM" (the first copy is taken the first time an editor opens the project).
-- Who can refresh: whoever can edit the ACH Audit sheet (Super Admin / Admin / Process Excellence login with edit).
-- Needs 041 (pe_can_edit). Safe to run more than once.

create table if not exists public.pe_ach (
  project_code text not null references public.projects(code) on delete cascade,
  service text not null,
  center_code text not null,
  ach text not null default '',
  refreshed_at timestamptz not null default now(),
  refreshed_by_name text,
  primary key (project_code, service, center_code)
);
alter table public.pe_ach enable row level security;
drop policy if exists pe_ach_read on public.pe_ach;
create policy pe_ach_read on public.pe_ach for select to authenticated
  using (app_role() in ('Super Admin', 'Admin', 'Special') or can_scope_project(project_code));
drop policy if exists pe_ach_ins on public.pe_ach;
create policy pe_ach_ins on public.pe_ach for insert to authenticated with check (public.pe_can_edit(project_code, 'ACH Audit'));
drop policy if exists pe_ach_upd on public.pe_ach;
create policy pe_ach_upd on public.pe_ach for update to authenticated using (public.pe_can_edit(project_code, 'ACH Audit')) with check (public.pe_can_edit(project_code, 'ACH Audit'));
drop policy if exists pe_ach_del on public.pe_ach;
create policy pe_ach_del on public.pe_ach for delete to authenticated using (public.pe_can_edit(project_code, 'ACH Audit'));
grant select, insert, update, delete on public.pe_ach to authenticated;
