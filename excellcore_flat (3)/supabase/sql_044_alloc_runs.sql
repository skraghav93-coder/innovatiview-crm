-- 044  Vendor allocation through the allocation tool (13 Dec 2026)
-- The CRM sends a project's Bio and / or Frisking center list (Center Code, Client Code, State, City, Center Name, Center Address,
-- Max All Day) to the allocation tool (vendor-allocation-portal) and gets back Center Code -> Vendor Code. All allocation logic,
-- vendors, blacklist, rules and settings stay in the tool. Server function "alloc-portal" does the calls; it keeps every run
-- started from the CRM here (the tool keeps its own copy too). Only that function writes this table.
-- Who: Super Admin / Admin send, refresh and apply; the project's PM sees the runs.
-- Safe to run more than once.

create table if not exists public.alloc_runs (
  id bigint generated always as identity primary key,
  project_code text not null references public.projects(code) on delete cascade,
  mode text not null,                         -- BIO / FRISKING / BOTH
  run_id text,                                -- the tool's run id
  version int,                                -- the tool's run version last fetched
  run_name text,
  status text not null default 'sent',        -- sent / done / failed
  error text,
  centers_sent jsonb not null default '{}',   -- {"Biometric": 239, "Frisking": 239}
  rows jsonb not null default '[]',           -- [{"svc":"Biometric","code":"0101","vc":"V123","remarks":"..."}]
  summary jsonb not null default '{}',        -- counts from the tool (exceptions, not allocated)
  sent_by uuid, sent_by_name text, sent_at timestamptz not null default now(),
  fetched_at timestamptz,
  applied_by_name text, applied_at timestamptz, applied jsonb
);
create index if not exists alloc_runs_project on public.alloc_runs(project_code, sent_at desc);
alter table public.alloc_runs enable row level security;
drop policy if exists alloc_runs_read on public.alloc_runs;
create policy alloc_runs_read on public.alloc_runs for select to authenticated
  using (app_role() in ('Super Admin', 'Admin') or (app_role() = 'Project Manager' and can_scope_project(project_code)));
revoke insert, update, delete on public.alloc_runs from authenticated, anon;
grant select on public.alloc_runs to authenticated;
