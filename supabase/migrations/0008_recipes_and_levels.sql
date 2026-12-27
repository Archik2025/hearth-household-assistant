-- A home's own recipes, what was cooked, and "how much is left" for a pantry item.
-- Additive: existing rows are unchanged.

create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  minutes integer check (minutes between 1 and 1440),
  ingredients text[] not null default '{}' check (cardinality(ingredients) <= 80),
  steps text not null default '' check (char_length(steps) <= 10000),
  source_url text check (char_length(source_url) <= 2000 and source_url ~* '^https?://'),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.cooked_meals (
  id uuid primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  recipe_id uuid references public.recipes(id) on delete set null,
  name text not null check (char_length(trim(name)) between 1 and 120),
  created_by uuid references auth.users(id) on delete set null,
  cooked_at timestamptz not null default now()
);
create index if not exists idx_recipes_household on public.recipes(household_id);
create index if not exists idx_cooked_household on public.cooked_meals(household_id, cooked_at desc);

alter table public.recipes enable row level security;
alter table public.cooked_meals enable row level security;
create policy recipes_member_read on public.recipes for select to authenticated using (public.is_household_member(household_id));
create policy recipes_member_add on public.recipes for insert to authenticated
  with check (public.is_household_member(household_id) and created_by = auth.uid());
create policy recipes_member_edit on public.recipes for update to authenticated
  using (public.is_household_member(household_id)) with check (public.is_household_member(household_id));
create policy recipes_member_remove on public.recipes for delete to authenticated using (public.is_household_member(household_id));
create policy cooked_member_read on public.cooked_meals for select to authenticated using (public.is_household_member(household_id));

revoke all on public.recipes, public.cooked_meals from public, anon, authenticated;
grant select, insert, delete on public.recipes to authenticated;
grant update (name, minutes, ingredients, steps, source_url) on public.recipes to authenticated;
grant select on public.cooked_meals to authenticated; -- Written only by log_meal.
grant all on public.recipes, public.cooked_meals to service_role;

-- New columns go last so the view can be replaced in place.
create or replace view public.pantry_items with (security_invoker = true) as
select b.id, b.household_id, b.product_name, b.unit, b.category, b.expires_on, b.storage_location,
  b.source, coalesce(b.delivered_at, b.created_at) as added_at, sum(e.quantity_delta) as quantity,
  b.quantity_received, b.order_line_id
from public.inventory_batches b
join public.stock_events e on e.inventory_batch_id = b.id
group by b.id
having sum(e.quantity_delta) > 0;

-- Records what a member says is left. The ledger keeps the difference, so history is never rewritten.
create or replace function public.set_inventory_level(p_batch_id uuid, p_left numeric, p_reason text, p_idempotency_key text)
returns numeric language plpgsql security definer set search_path = public
as $$
declare
  v_batch public.inventory_batches%rowtype;
  v_now numeric;
  v_left numeric := round(p_left, 3);
begin
  select * into v_batch from public.inventory_batches where id = p_batch_id for update;
  if not found or not public.is_household_member(v_batch.household_id) then raise exception 'Pantry item not found'; end if;
  if nullif(trim(p_idempotency_key), '') is null then raise exception 'Idempotency key is required'; end if;
  if v_left is null or v_left < 0 or v_left > v_batch.quantity_received then
    raise exception 'The amount left must be between nothing and what you bought';
  end if;
  select coalesce(sum(quantity_delta), 0) into v_now from public.stock_events where inventory_batch_id = p_batch_id;
  if exists (select 1 from public.stock_events where household_id = v_batch.household_id and idempotency_key = p_idempotency_key) then
    return v_now;
  end if;
  if v_left <> v_now then
    insert into public.stock_events(household_id, inventory_batch_id, event_type, quantity_delta, unit, reason, idempotency_key, created_by)
    values (v_batch.household_id, p_batch_id, case when v_left < v_now then 'consumed' else 'adjusted' end,
      v_left - v_now, v_batch.unit, left(coalesce(p_reason, 'Amount left'), 200), p_idempotency_key, auth.uid());
  end if;
  return v_left;
end $$;

-- One cooked meal and what it used, all or nothing. p_id comes from the browser, so a repeated tap is
-- recorded once. p_levels: [{"batch_id": uuid, "left": number}].
create or replace function public.log_meal(p_id uuid, p_household uuid, p_name text, p_recipe uuid, p_levels jsonb)
returns void language plpgsql security definer set search_path = public
as $$
declare v_item jsonb;
begin
  if not public.is_household_member(p_household) then raise exception 'Home not found'; end if;
  if p_recipe is not null and not exists (select 1 from public.recipes where id = p_recipe and household_id = p_household) then
    raise exception 'Recipe not found';
  end if;
  insert into public.cooked_meals(id, household_id, recipe_id, name, created_by)
  values (p_id, p_household, p_recipe, trim(p_name), auth.uid()) on conflict (id) do nothing;
  if not found then return; end if;
  for v_item in select * from jsonb_array_elements(coalesce(p_levels, '[]'::jsonb)) loop
    if not exists (select 1 from public.inventory_batches where id = (v_item->>'batch_id')::uuid and household_id = p_household) then
      raise exception 'Pantry item not found';
    end if;
    perform public.set_inventory_level((v_item->>'batch_id')::uuid, (v_item->>'left')::numeric,
      'Cooked: ' || trim(p_name), 'meal:' || p_id::text || ':' || (v_item->>'batch_id'));
  end loop;
end $$;

revoke all on function public.set_inventory_level(uuid, numeric, text, text) from public, anon;
revoke all on function public.log_meal(uuid, uuid, text, uuid, jsonb) from public, anon;
grant execute on function public.set_inventory_level(uuid, numeric, text, text), public.log_meal(uuid, uuid, text, uuid, jsonb) to authenticated;

-- As before, and recipes and cooked meals now come along when someone joins.
create or replace function public.join_household(raw_token text)
returns uuid language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_user uuid := auth.uid();
  v_invite public.household_invites%rowtype;
  v_new uuid;
  v_old uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ensure_household:' || v_user::text, 0));
  select * into v_invite from public.household_invites
  where token_hash = encode(digest(raw_token, 'sha256'), 'hex') and accepted_at is null and expires_at > now() for update;
  if not found then raise exception 'This invite link has expired or was already used. Ask for a new one.'; end if;
  v_new := v_invite.household_id;
  if public.is_household_member(v_new) then return v_new; end if;
  if exists (select 1 from public.household_members mine join public.household_members other using (household_id)
             where mine.user_id = v_user and other.user_id <> v_user) then
    raise exception 'You already share a home with someone. Leave it in Settings first, then open the link again.';
  end if;

  insert into public.household_members(household_id, user_id, role) values (v_new, v_user, 'member');
  update public.household_invites set accepted_by = v_user, accepted_at = now() where id = v_invite.id;

  -- Bring along everything from the person's own home, then remove the empty shell.
  for v_old in select household_id from public.household_members where user_id = v_user and household_id <> v_new loop
    delete from public.imported_orders o where o.household_id = v_old and exists (
      select 1 from public.imported_orders t where t.household_id = v_new and t.provider = o.provider and t.provider_order_id = o.provider_order_id);
    update public.connected_accounts set household_id = v_new where household_id = v_old;
    update public.imported_orders set household_id = v_new where household_id = v_old;
    update public.import_reviews set household_id = v_new where household_id = v_old;
    update public.inventory_batches set household_id = v_new where household_id = v_old;
    update public.stock_events set household_id = v_new where household_id = v_old;
    update public.shopping_items set household_id = v_new where household_id = v_old;
    update public.recipes set household_id = v_new where household_id = v_old;
    update public.cooked_meals set household_id = v_new where household_id = v_old;
    delete from public.households where id = v_old;
  end loop;
  -- One connection per person and provider: keep the most recent.
  delete from public.connected_accounts a using public.connected_accounts b
  where a.user_id = v_user and b.user_id = v_user and a.provider = b.provider
    and (a.created_at, a.id) < (b.created_at, b.id);
  return v_new;
end $$;
