-- Order review -> pantry workflow, race-free household creation, and tighter grants.
-- Additive: no existing row is changed or removed.

alter table public.imported_orders add column if not exists merchant_name text;

-- One household never holds the same provider order twice, even after Gmail is reconnected.
create unique index if not exists imported_orders_household_order_key
  on public.imported_orders(household_id, provider, provider_order_id)
  where provider_order_id is not null;

-- Returns the caller's oldest household, creating one only if none exists.
-- The lock stops two simultaneous page loads from creating two homes.
create or replace function public.ensure_household()
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ensure_household:' || auth.uid()::text, 0));
  select h.id into v_id
  from public.household_members m join public.households h on h.id = m.household_id
  where m.user_id = auth.uid()
  order by h.created_at, h.id limit 1;
  if v_id is null then v_id := public.create_household('My Home'); end if;
  return v_id;
end $$;

-- Stores one parsed provider email atomically. Server-side importer only.
-- Never creates stock: grocery lines stay "needs_review" until a member accepts them.
create or replace function public.import_provider_order(p_household uuid, p_account uuid, p_provider text, p_order jsonb)
returns text language plpgsql security definer set search_path = public
as $$
declare
  v_order public.imported_orders%rowtype;
  v_found boolean;
  v_id uuid;
  v_type text := p_order->>'order_type';
  v_status text := p_order->>'status';
begin
  if nullif(p_order->>'order_id', '') is null then raise exception 'Order id required'; end if;
  if not exists (select 1 from public.connected_accounts where id = p_account and household_id = p_household) then
    raise exception 'Connected account does not belong to household';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('import:' || p_household::text || p_provider || (p_order->>'order_id'), 0));

  select * into v_order from public.imported_orders
  where household_id = p_household and provider = p_provider and provider_order_id = p_order->>'order_id'
  for update;
  v_found := found;

  if v_status = 'cancelled' then
    if not v_found then return 'skipped'; end if;
    if v_order.status = 'cancelled' then return 'duplicate'; end if;
    update public.imported_orders set status = 'cancelled' where id = v_order.id;
    return 'updated';
  end if;
  if v_found then return 'duplicate'; end if;

  -- The first importer stored this email without an order id or items; complete that row.
  update public.imported_orders set
    provider_order_id = p_order->>'order_id', order_type = v_type, status = v_status,
    merchant_name = p_order->>'merchant_name', total_amount = (p_order->>'total_amount')::numeric,
    ordered_at = (p_order->>'received_at')::timestamptz, delivered_at = (p_order->>'received_at')::timestamptz
  where household_id = p_household and provider = p_provider
    and provider_message_id = p_order->>'message_id' and provider_order_id is null
  returning id into v_id;

  if v_id is null then
    insert into public.imported_orders(household_id, connected_account_id, provider, provider_order_id,
      provider_message_id, order_type, status, merchant_name, total_amount, ordered_at, delivered_at)
    values (p_household, p_account, p_provider, p_order->>'order_id', p_order->>'message_id', v_type, v_status,
      p_order->>'merchant_name', (p_order->>'total_amount')::numeric,
      (p_order->>'received_at')::timestamptz, (p_order->>'received_at')::timestamptz)
    returning id into v_id;
  end if;

  insert into public.order_lines(order_id, provider_line_id, product_name, normalized_product_key,
    ordered_quantity, delivered_quantity, unit, unit_price, line_status, confidence)
  select v_id, (n - 1)::text, l->>'name', lower(l->>'name'), (l->>'quantity')::numeric, 0,
    'item', (l->>'unit_price')::numeric, 'needs_review', 'needs_review'
  from jsonb_array_elements(p_order->'lines') with ordinality as t(l, n);

  if v_type = 'grocery' then
    if not exists (select 1 from public.import_reviews where imported_order_id = v_id) then
      insert into public.import_reviews(household_id, imported_order_id, reason)
      values (p_household, v_id, 'Confirm which delivered groceries to add to the pantry');
    end if;
  else
    update public.import_reviews set status = 'resolved', resolved_at = now()
    where imported_order_id = v_id and status = 'open';
  end if;
  return 'imported';
end $$;

-- Member confirms what arrived. p_lines: [{"line_id": uuid, "quantity": number}].
-- All-or-nothing, and safe to repeat: a line already in the pantry is never posted twice.
create or replace function public.accept_order_lines(p_order_id uuid, p_lines jsonb)
returns integer language plpgsql security definer set search_path = public
as $$
declare
  v_order public.imported_orders%rowtype;
  v_line public.order_lines%rowtype;
  v_item jsonb;
  v_qty numeric;
  v_count integer := 0;
begin
  select * into v_order from public.imported_orders where id = p_order_id for update;
  if not found or not public.is_household_member(v_order.household_id) then raise exception 'Order not found'; end if;
  if v_order.order_type <> 'grocery' then raise exception 'Only grocery orders can be added to the pantry'; end if;
  if v_order.status not in ('delivered', 'partially_delivered') then raise exception 'This order was not delivered'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Choose at least one item';
  end if;

  for v_item in select * from jsonb_array_elements(p_lines) loop
    select * into v_line from public.order_lines
    where id = (v_item->>'line_id')::uuid and order_id = p_order_id for update;
    if not found then raise exception 'Item does not belong to this order'; end if;
    v_qty := (v_item->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 or v_qty > v_line.ordered_quantity then
      raise exception 'Quantity must be between 1 and the ordered amount';
    end if;
    continue when exists (select 1 from public.stock_events
      where household_id = v_order.household_id and order_line_id = v_line.id and event_type = 'received');
    update public.order_lines set delivered_quantity = v_qty, confidence = 'confirmed',
      line_status = case when v_qty < ordered_quantity then 'partial' else 'delivered' end
    where id = v_line.id;
    perform public.receive_order_line(v_line.id, null, null);
    v_count := v_count + 1;
  end loop;

  update public.import_reviews set status = 'resolved', resolved_at = now()
  where imported_order_id = p_order_id;
  return v_count;
end $$;

create or replace function public.update_inventory_batch(
  p_batch_id uuid, p_expires_on date, p_storage_location text, p_category text
)
returns void language plpgsql security definer set search_path = public
as $$
begin
  update public.inventory_batches set expires_on = p_expires_on,
    storage_location = nullif(left(trim(p_storage_location), 60), ''), category = nullif(left(trim(p_category), 40), '')
  where id = p_batch_id and public.is_household_member(household_id);
  if not found then raise exception 'Pantry item not found'; end if;
end $$;

-- What is actually left: the sum of the append-only ledger. RLS of the caller applies.
create or replace view public.pantry_items with (security_invoker = true) as
select b.id, b.household_id, b.product_name, b.unit, b.category, b.expires_on, b.storage_location,
  b.source, coalesce(b.delivered_at, b.created_at) as added_at, sum(e.quantity_delta) as quantity
from public.inventory_batches b
join public.stock_events e on e.inventory_batch_id = b.id
group by b.id
having sum(e.quantity_delta) > 0;

revoke all on public.pantry_items from public, anon, authenticated;
grant select on public.pantry_items to authenticated;

-- Browsers never need token ciphertext and never write connections directly; Edge Functions do that.
revoke all on public.connected_accounts from anon, authenticated;
grant select (id, household_id, user_id, provider, account_label, status, token_expires_at, created_at, updated_at)
  on public.connected_accounts to authenticated;

revoke all on function public.ensure_household() from public, anon;
revoke all on function public.accept_order_lines(uuid, jsonb) from public, anon;
revoke all on function public.update_inventory_batch(uuid, date, text, text) from public, anon;
revoke all on function public.import_provider_order(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.ensure_household() to authenticated;
grant execute on function public.accept_order_lines(uuid, jsonb) to authenticated;
grant execute on function public.update_inventory_batch(uuid, date, text, text) to authenticated;
grant execute on function public.import_provider_order(uuid, uuid, text, jsonb) to service_role;

-- Signed-out visitors have no use for these; earlier migrations left them callable.
revoke execute on function public.create_household(text), public.create_household_invite(uuid, interval),
  public.accept_household_invite(text), public.receive_order_line(uuid, text, date),
  public.add_manual_inventory(uuid, text, numeric, text, text, date, text),
  public.consume_inventory_batch(uuid, numeric, text, text),
  public.is_household_member(uuid), public.is_household_admin(uuid) from anon;
