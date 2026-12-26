-- Hearth initial Supabase schema. Review before applying to a live project.
-- Provider credentials are deliberately NOT stored in browser-readable tables.
create extension if not exists pgcrypto;

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create table if not exists public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','member')),
  joined_at timestamptz not null default now(),
  primary key (household_id,user_id)
);
create table if not exists public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  token_hash text not null unique,
  invited_by uuid not null references auth.users(id),
  expires_at timestamptz not null,
  accepted_by uuid references auth.users(id),
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.connected_accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('gmail','swiggy_instamart','swiggy_food','zomato','blinkit','zepto','amazon','flipkart')),
  account_label text,
  status text not null default 'pending' check (status in ('pending','connected','expired','revoked','error')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Put OAuth refresh/access tokens in encrypted server-side secret storage, never in this table.
create table if not exists public.imported_orders (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  connected_account_id uuid references public.connected_accounts(id) on delete set null,
  provider text not null,
  provider_order_id text,
  provider_message_id text,
  order_type text not null check (order_type in ('grocery','restaurant','other')),
  status text not null check (status in ('detected','confirmed','delivered','partially_delivered','cancelled','refunded','returned','needs_review')),
  currency text not null default 'INR',
  total_amount numeric(12,2),
  ordered_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  unique(provider,connected_account_id,provider_order_id),
  unique(provider,connected_account_id,provider_message_id)
);
create table if not exists public.order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.imported_orders(id) on delete cascade,
  provider_line_id text,
  product_name text not null,
  normalized_product_key text,
  ordered_quantity numeric(12,3) not null default 0 check (ordered_quantity >= 0),
  delivered_quantity numeric(12,3) not null default 0 check (delivered_quantity >= 0 and delivered_quantity <= ordered_quantity),
  unit text not null,
  unit_price numeric(12,2),
  line_status text not null default 'unknown' check (line_status in ('unknown','delivered','partial','cancelled','refunded','returned','needs_review')),
  confidence text not null default 'needs_review' check (confidence in ('confirmed','estimated','needs_review')),
  created_at timestamptz not null default now()
);
create table if not exists public.inventory_batches (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  order_line_id uuid references public.order_lines(id) on delete set null,
  product_name text not null,
  normalized_product_key text,
  quantity_received numeric(12,3) not null check (quantity_received >= 0),
  unit text not null,
  category text,
  purchased_at timestamptz,
  delivered_at timestamptz,
  expires_on date,
  storage_location text,
  source text not null default 'manual',
  confidence text not null default 'confirmed' check (confidence in ('confirmed','estimated','needs_review')),
  created_at timestamptz not null default now()
);
create table if not exists public.stock_events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  inventory_batch_id uuid references public.inventory_batches(id) on delete set null,
  order_line_id uuid references public.order_lines(id) on delete set null,
  event_type text not null check (event_type in ('received','consumed','adjusted','returned','wasted','reversed')),
  quantity_delta numeric(12,3) not null,
  unit text not null,
  reason text,
  idempotency_key text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique(household_id,idempotency_key)
);
create table if not exists public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null,
  quantity numeric(12,3),
  unit text,
  is_done boolean not null default false,
  added_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create table if not exists public.import_reviews (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  imported_order_id uuid references public.imported_orders(id) on delete cascade,
  order_line_id uuid references public.order_lines(id) on delete cascade,
  reason text not null,
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists idx_members_user on public.household_members(user_id);
create index if not exists idx_batches_expiry on public.inventory_batches(household_id,expires_on);
create index if not exists idx_orders_status on public.imported_orders(household_id,status);
create index if not exists idx_reviews_open on public.import_reviews(household_id,status);

-- SECURITY DEFINER membership predicate avoids recursive RLS policy evaluation.
create or replace function public.is_household_member(target_household uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.household_members m where m.household_id=target_household and m.user_id=auth.uid()) $$;
create or replace function public.is_household_admin(target_household uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.household_members m where m.household_id=target_household and m.user_id=auth.uid() and m.role in ('owner','admin')) $$;

-- Create a household and its owner membership atomically.
create or replace function public.create_household(household_name text)
returns uuid language plpgsql security definer set search_path=public
as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  insert into public.households(name,created_by) values (left(trim(household_name),80),auth.uid()) returning id into new_id;
  insert into public.household_members(household_id,user_id,role) values(new_id,auth.uid(),'owner');
  return new_id;
end $$;

-- Invite tokens are random and only their SHA-256 hash is stored.
create or replace function public.create_household_invite(target_household uuid, validity interval default interval '7 days')
returns text language plpgsql security definer set search_path=public
as $$
declare raw_token text;
begin
  if not public.is_household_admin(target_household) then raise exception 'Household admin required'; end if;
  raw_token := encode(gen_random_bytes(32),'hex');
  insert into public.household_invites(household_id,token_hash,invited_by,expires_at)
  values(target_household,encode(digest(raw_token,'sha256'),'hex'),auth.uid(),now()+least(greatest(validity,interval '1 hour'),interval '30 days'));
  return raw_token;
end $$;
create or replace function public.accept_household_invite(raw_token text)
returns uuid language plpgsql security definer set search_path=public
as $$
declare invite_row public.household_invites%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into invite_row from public.household_invites
  where token_hash=encode(digest(raw_token,'sha256'),'hex') and accepted_at is null and expires_at>now()
  for update;
  if not found then raise exception 'Invite is invalid or expired'; end if;
  insert into public.household_members(household_id,user_id,role)
  values(invite_row.household_id,auth.uid(),'member') on conflict do nothing;
  update public.household_invites set accepted_by=auth.uid(),accepted_at=now() where id=invite_row.id;
  return invite_row.household_id;
end $$;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;
alter table public.connected_accounts enable row level security;
alter table public.imported_orders enable row level security;
alter table public.order_lines enable row level security;
alter table public.inventory_batches enable row level security;
alter table public.stock_events enable row level security;
alter table public.shopping_items enable row level security;
alter table public.import_reviews enable row level security;

create policy households_member_read on public.households for select using (public.is_household_member(id));
create policy members_read on public.household_members for select using (public.is_household_member(household_id));
create policy invites_admin_read on public.household_invites for select using (public.is_household_admin(household_id));
create policy accounts_member_read on public.connected_accounts for select using (public.is_household_member(household_id));
create policy accounts_owner_write on public.connected_accounts for all using (user_id=auth.uid() and public.is_household_member(household_id)) with check (user_id=auth.uid() and public.is_household_member(household_id));
create policy orders_member_access on public.imported_orders for all using (public.is_household_member(household_id)) with check (public.is_household_member(household_id));
create policy order_lines_member_access on public.order_lines for all using (exists(select 1 from public.imported_orders o where o.id=order_id and public.is_household_member(o.household_id))) with check (exists(select 1 from public.imported_orders o where o.id=order_id and public.is_household_member(o.household_id)));
create policy batches_member_access on public.inventory_batches for all using (public.is_household_member(household_id)) with check (public.is_household_member(household_id));
create policy stock_member_access on public.stock_events for all using (public.is_household_member(household_id)) with check (public.is_household_member(household_id));
create policy shopping_member_access on public.shopping_items for all using (public.is_household_member(household_id)) with check (public.is_household_member(household_id));
create policy reviews_member_access on public.import_reviews for all using (public.is_household_member(household_id)) with check (public.is_household_member(household_id));

revoke all on function public.create_household(text) from public;
revoke all on function public.create_household_invite(uuid,interval) from public;
revoke all on function public.accept_household_invite(text) from public;
grant execute on function public.create_household(text) to authenticated;
grant execute on function public.create_household_invite(uuid,interval) to authenticated;
grant execute on function public.accept_household_invite(text) to authenticated;
