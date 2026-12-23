-- ExcellCore database, part 038 (run after sql_037_guard_cso_rights.sql). Safe to run again.
-- Quick columns: a Super Admin or Admin adds a column to a calling sheet (Operator, Exam day, Mock, TV Data Download Calling) or to
-- OP / Guard / CSO List, for all projects or one project. Its values are kept in the row's "extra" (no table change per column).
-- On OP / Guard / CSO List a column is typed either by the Vendor Manager (who = 'vm') or by PM / RM only (who = 'pmrm').

create table if not exists public.custom_columns (
  id uuid primary key default gen_random_uuid(),
  sheet text not null,                 -- 'Operator Calling', 'Exam day Calling', 'Mock Calling', 'TV Data Download Calling', 'OP List', 'Guard List', 'CSO List'
  table_name text not null,            -- the table the values live in (extra)
  project_code text,                   -- null = every project
  key text not null unique,            -- field name in the row's extra, e.g. cx_decline_reason_k3f
  label text not null,
  type text not null default 'text' check (type in ('text', 'dropdown', 'number', 'date')),
  choices text[] not null default '{}',
  who text not null default 'all' check (who in ('all', 'vm', 'pmrm')),
  after_label text,                    -- shown after this column (empty = at the end)
  active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists custom_columns_sheet_idx on public.custom_columns (sheet) where active;
alter table public.custom_columns enable row level security;
drop policy if exists custom_columns_read on public.custom_columns;
create policy custom_columns_read on public.custom_columns for select to authenticated using (true);
drop policy if exists custom_columns_write on public.custom_columns;
create policy custom_columns_write on public.custom_columns for all to authenticated
  using ((select public.app_role()) in ('Super Admin', 'Admin')) with check ((select public.app_role()) in ('Super Admin', 'Admin'));
grant select, insert, update on public.custom_columns to authenticated;

-- values kept in "extra" that only PM / RM may change on OP / Guard / CSO List: the fixed ones (037) and every quick column with who = 'pmrm'
create or replace function public.vendor_extra_pmrm(t text) returns text[] language sql stable security definer set search_path to 'public' as $$
  select (case t when 'op_list' then array['cso_list_status', 'max_cso_list_received'] else '{}' end)::text[]
    || coalesce((select array_agg(c.key) from public.custom_columns c where c.active and c.who = 'pmrm' and c.table_name = t), '{}'::text[]) $$;
