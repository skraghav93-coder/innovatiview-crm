-- ExcellCore database, part 040 (run after sql_039_recording_link.sql). Safe to run again.
-- Vendor deployment mail from each user's own Gmail (Google Workspace): "Connect Gmail" once (Google sign-in, permission to send mail only),
-- then OP / Guard / CSO List → ✉ Vendor mail sends each vendor its mail with its own center list as Excel.
--   mail_accounts      the connected Gmail of a login (the Google refresh token: read only by the vendor-mail server function)
--   mail_oauth_states  a sign-in in progress (a few minutes)
--   mail_templates     the mail text with {variables}; Super Admin / Admin change it
--   vendor_mails       every mail sent (or failed): who, from which Gmail, to which vendor, for which exam

create table if not exists public.mail_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  refresh_token text not null,
  connected_at timestamptz not null default now()
);
alter table public.mail_accounts enable row level security;   -- no policy: only the server function (service role) reads it
revoke all on public.mail_accounts from anon, authenticated;

create table if not exists public.mail_oauth_states (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.mail_oauth_states enable row level security;
revoke all on public.mail_oauth_states from anon, authenticated;

-- which Gmail the signed-in person has connected (never the token)
create or replace function public.my_mail_account() returns table(email text, connected_at timestamptz)
language sql stable security definer set search_path to 'public' as $$
  select m.email, m.connected_at from public.mail_accounts m where m.user_id = auth.uid() $$;
grant execute on function public.my_mail_account() to authenticated;

create table if not exists public.mail_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  service text not null default '',     -- Biometric / Frisking: each service has its own mail format
  subject text not null default '',
  html text not null default '',
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);
alter table public.mail_templates add column if not exists service text not null default '';
alter table public.mail_templates enable row level security;
drop policy if exists mail_templates_read on public.mail_templates;
create policy mail_templates_read on public.mail_templates for select to authenticated using (true);
drop policy if exists mail_templates_write on public.mail_templates;
create policy mail_templates_write on public.mail_templates for all to authenticated
  using ((select public.app_role()) in ('Super Admin', 'Admin')) with check ((select public.app_role()) in ('Super Admin', 'Admin'));
grant select, insert, update, delete on public.mail_templates to authenticated;

create table if not exists public.vendor_mails (
  id uuid primary key default gen_random_uuid(),
  project_id text not null,
  service text not null,
  list_name text,
  vendor_code text,
  vendor_name text,
  to_email text,
  cc text,
  subject text,
  status text not null,            -- Sent / Error
  error text,
  gmail_id text,
  sent_by uuid,
  sent_by_name text,
  sent_from text,                  -- the Gmail it went from
  vars jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists vendor_mails_lookup_idx on public.vendor_mails (project_id, service, vendor_code, created_at desc);
alter table public.vendor_mails enable row level security;
drop policy if exists vendor_mails_read on public.vendor_mails;
create policy vendor_mails_read on public.vendor_mails for select to authenticated
  using ((select public.app_role()) in ('Super Admin', 'Admin', 'Project Manager', 'RM', 'Vendor Manager'));
grant select on public.vendor_mails to authenticated;   -- written only by the server function
