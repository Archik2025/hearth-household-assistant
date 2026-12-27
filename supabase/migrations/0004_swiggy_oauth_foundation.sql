-- Recorded from the deployed project (applied 2026-12-26 as swiggy_oauth_foundation).
create table if not exists public.swiggy_oauth_states (
  id uuid primary key default gen_random_uuid(),
  state_hash text not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  code_verifier text not null,
  client_id text not null,
  redirect_uri text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.swiggy_oauth_states enable row level security;

alter table public.connected_accounts
  add column if not exists access_token_ciphertext text,
  add column if not exists refresh_token_ciphertext text,
  add column if not exists token_expires_at timestamptz,
  add column if not exists token_updated_at timestamptz;

create or replace function public.consume_swiggy_oauth_state(p_state_hash text)
returns table (
  user_id uuid,
  household_id uuid,
  code_verifier text,
  client_id text,
  redirect_uri text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  delete from public.swiggy_oauth_states s
  where s.state_hash = p_state_hash
    and s.expires_at > now()
  returning s.user_id, s.household_id, s.code_verifier, s.client_id, s.redirect_uri;
end;
$$;
revoke all on function public.consume_swiggy_oauth_state(text) from public, anon, authenticated;
grant execute on function public.consume_swiggy_oauth_state(text) to service_role;
