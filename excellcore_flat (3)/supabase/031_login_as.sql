-- [031] Login as (Super Admin): Settings → Login as another user. The portal sends the chosen person's id in the x-view-as header;
-- the database then answers EXACTLY as for that person (their role, projects, centers, columns, edits) - but only when the real
-- signed-in user is an active Super Admin; for anyone else the header is ignored.
-- Changes made this way are saved under the person's name with "(via <Super Admin>)" in the change history, and every
-- "login as" is recorded in Login history.
-- Run after 030 (and run it again after re-running any older file that redefines app_role / my_employee_id / who). Safe to run again.

-- the person being viewed as (null when not in "login as")
create or replace function public.ec_view_as() returns uuid language plpgsql stable security definer set search_path = public as $$
declare h text;
begin
  begin h := current_setting('request.headers', true)::json ->> 'x-view-as'; exception when others then return null; end;
  if h is null or h !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or h::uuid = auth.uid() then return null; end if;
  if not exists (select 1 from profiles where id = auth.uid() and active and role = 'Super Admin') then return null; end if;
  return h::uuid;
end $$;
-- who the database treats as signed in: the viewed person, else the real user
create or replace function public.ec_uid() returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(public.ec_view_as(), auth.uid()) $$;
create or replace function public.ec_email() returns text language sql stable security definer set search_path = public as $$
  select case when public.ec_view_as() is not null then (select lower(email) from profiles where id = public.ec_view_as())
              else lower(auth.jwt() ->> 'email') end $$;
grant execute on function public.ec_view_as(), public.ec_uid(), public.ec_email() to authenticated;

-- every rule and check that asked "who is signed in" now asks ec_uid() / ec_email() (login_allowed and log_login keep the real user)
do $$ declare f record; src text; n int := 0;
begin
  for f in select p.oid, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'public' and p.proname not in ('ec_view_as', 'ec_uid', 'ec_email', 'who', 'log_login', 'login_allowed', 'log_view_as')
              and p.prosrc ~ 'auth\.(uid|jwt)\(\)' loop
    src := pg_get_functiondef(f.oid);
    src := regexp_replace(src, 'auth\.jwt\(\)\s*->>\s*''email''(::text)?', 'public.ec_email()', 'g');
    src := regexp_replace(src, 'auth\.uid\(\)', 'public.ec_uid()', 'g');
    if src ~ 'auth\.(uid|jwt)\(\)' then raise notice 'left as is (other use of auth.jwt): %', f.proname; continue; end if;
    execute src; n := n + 1;
  end loop;
  raise notice '% functions now follow Login as', n;
end $$;
do $$ declare p record; q text; c text; n int := 0;
begin
  for p in select * from pg_policies where schemaname = 'public' and (qual ~ 'auth\.(uid|jwt)\(\)' or with_check ~ 'auth\.(uid|jwt)\(\)') loop
    q := regexp_replace(regexp_replace(p.qual, 'auth\.jwt\(\)\s*->>\s*''email''(::text)?', 'public.ec_email()', 'g'), 'auth\.uid\(\)', 'public.ec_uid()', 'g');
    c := regexp_replace(regexp_replace(p.with_check, 'auth\.jwt\(\)\s*->>\s*''email''(::text)?', 'public.ec_email()', 'g'), 'auth\.uid\(\)', 'public.ec_uid()', 'g');
    execute format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename)
         || case when q is not null then format(' using (%s)', q) else '' end
         || case when c is not null then format(' with check (%s)', c) else '' end;
    n := n + 1;
  end loop;
  raise notice '% row rules now follow Login as', n;
end $$;

-- the name written into "changed by": the person, with the Super Admin who made the change
create or replace function public.who() returns table(uid uuid, email text, name text) language sql stable security definer set search_path = public as $$
  select public.ec_uid(), public.ec_email(),
         case when public.ec_view_as() is not null
              then coalesce((select p.name from profiles p where p.id = public.ec_view_as()), public.ec_email())
                   || ' (via ' || coalesce((select p.name from profiles p where p.id = auth.uid()), nullif(auth.jwt() ->> 'email', ''), 'Super Admin') || ')'
              else coalesce((select p.name from profiles p where p.id = auth.uid()), nullif(auth.jwt() -> 'user_metadata' ->> 'full_name', ''), nullif(auth.jwt() ->> 'email', '')) end $$;

-- Login history: "Login as" is recorded against the person, saying which Super Admin did it
create or replace function public.log_view_as(target uuid, p_device text default '') returns void language plpgsql security definer set search_path = public as $$
declare me record; t record;
begin
  select * into me from profiles where id = auth.uid() and active and role = 'Super Admin';
  if me.id is null then raise exception 'Only a Super Admin can log in as another user'; end if;
  select * into t from profiles where id = target; if t.id is null then raise exception 'No such user'; end if;
  insert into login_events(user_id, email, name, role, device) values (t.id, t.email, t.name, t.role, left('Login as by ' || coalesce(me.name, me.email) || ' · ' || coalesce(p_device, ''), 300));
end $$;
revoke execute on function public.log_view_as(uuid, text) from public, anon;
grant execute on function public.log_view_as(uuid, text) to authenticated;
