-- Background email checks and the weekly message.
-- pg_cron wakes Postgres, which asks the Edge Functions to work. They accept the request because of a
-- random key made here. It can only start these jobs: it gives no access to data or accounts.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.job_settings (
  only_row boolean primary key default true check (only_row),
  job_key text not null,
  functions_url text not null,
  push_public_key text,
  push_private_ciphertext text -- Encrypted by the Edge Function; Postgres never sees the key itself.
);
insert into private.job_settings(job_key, functions_url)
values (encode(extensions.gen_random_bytes(32), 'hex'), 'https://wvxgjkwqrjqbzdrojqoa.supabase.co/functions/v1/') on conflict do nothing;
revoke all on private.job_settings from public, anon, authenticated;

alter table public.connected_accounts add column if not exists checked_at timestamptz; -- Last completed check.
alter table public.connected_accounts add column if not exists queued_at timestamptz;  -- Last background attempt.
grant select (checked_at) on public.connected_accounts to authenticated;

-- One row per browser that asked for the weekly message. The app can only add or remove its own.
create table if not exists public.push_subscriptions (
  endpoint text primary key check (char_length(endpoint) <= 2000 and endpoint ~ '^https://'),
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,40}$'),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists idx_push_user on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security; -- No policy: nobody reads it from a browser.
revoke all on public.push_subscriptions from public, anon, authenticated;
grant all on public.push_subscriptions to service_role;

create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  -- Same browser, another person signing in: the message follows whoever is signed in now.
  insert into public.push_subscriptions(endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, sent_at = null;
  delete from public.push_subscriptions where user_id = auth.uid() and endpoint not in
    (select endpoint from public.push_subscriptions where user_id = auth.uid() order by created_at desc limit 10);
end $$;
create or replace function public.remove_push(p_endpoint text)
returns void language sql security definer set search_path = public
as $$ delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid() $$;

-- For the Edge Functions only.
create or replace function public.is_job_key(p_key text)
returns boolean language sql stable security definer set search_path = public, extensions
as $$ select exists (select 1 from private.job_settings where digest(job_key, 'sha256') = digest(coalesce(p_key, ''), 'sha256')) $$;
create or replace function public.push_keys()
returns table (public_key text, private_ciphertext text) language sql stable security definer set search_path = public
as $$ select push_public_key, push_private_ciphertext from private.job_settings where push_public_key is not null $$;
-- First one wins, so two simultaneous requests end up with the same pair.
create or replace function public.save_push_keys(p_public text, p_private_ciphertext text)
returns void language sql security definer set search_path = public
as $$ update private.job_settings set push_public_key = p_public, push_private_ciphertext = p_private_ciphertext where push_public_key is null $$;

create or replace function private.ask_function(p_name text, p_body jsonb)
returns void language plpgsql security definer set search_path = private
as $$
declare v private.job_settings%rowtype;
begin
  select * into strict v from private.job_settings;
  perform net.http_post(url := v.functions_url || p_name, body := p_body,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hearth-job', v.job_key), timeout_milliseconds := 60000);
end $$;
-- Each connected Gmail about every four hours, a few at a time. Without a refresh token there is nothing to try.
create or replace function private.queue_scans()
returns integer language plpgsql security definer set search_path = private, public
as $$
declare v_id uuid; v_count integer := 0;
begin
  for v_id in
    update public.connected_accounts set queued_at = now() where id in (
      select id from public.connected_accounts
      where provider = 'gmail' and status = 'connected' and refresh_token_ciphertext is not null
        and coalesce(greatest(queued_at, checked_at), '-infinity') < now() - interval '4 hours'
      order by queued_at nulls first limit 20 for update skip locked) returning id
  loop
    perform private.ask_function('gmail-import', jsonb_build_object('account_id', v_id));
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
create or replace function private.queue_weekly()
returns integer language plpgsql security definer set search_path = private, public
as $$
declare v_id uuid; v_count integer := 0;
begin
  for v_id in select distinct m.household_id from public.household_members m join public.push_subscriptions s on s.user_id = m.user_id loop
    perform private.ask_function('weekly-message', jsonb_build_object('household_id', v_id));
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

revoke all on all functions in schema private from public, anon, authenticated;
revoke all on function public.save_push(text, text, text), public.remove_push(text), public.is_job_key(text),
  public.push_keys(), public.save_push_keys(text, text) from public, anon, authenticated;
grant execute on function public.save_push(text, text, text), public.remove_push(text) to authenticated;
grant execute on function public.is_job_key(text), public.push_keys(), public.save_push_keys(text, text) to service_role;

-- A plain PostgreSQL used for tests has neither extension.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
    create extension if not exists pg_cron;
    perform cron.schedule('hearth-scan', '7,37 * * * *', 'select private.queue_scans()');
    perform cron.schedule('hearth-weekly', '30 4 * * 6', 'select private.queue_weekly()'); -- Saturday 10:00 in India.
    perform cron.schedule('hearth-tidy', '50 21 * * *', $job$delete from cron.job_run_details where end_time < now() - interval '7 days'$job$);
  end if;
end $$;
