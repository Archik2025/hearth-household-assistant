-- Delivered groceries go into the pantry by themselves; a member only corrects mistakes.
-- The ledger stays append-only: corrections and cancellations are new events, never edits.

-- Posts one delivered grocery line, once. Internal: callers check membership and order state.
create or replace function public.post_receipt(p_line uuid, p_quantity numeric, p_user uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_line public.order_lines%rowtype;
  v_order public.imported_orders%rowtype;
  v_batch uuid;
begin
  select * into strict v_line from public.order_lines where id = p_line for update;
  select * into strict v_order from public.imported_orders where id = v_line.order_id;
  if v_order.order_type <> 'grocery' or v_order.status not in ('delivered', 'partially_delivered') then
    raise exception 'Only delivered groceries can enter the pantry';
  end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity > v_line.ordered_quantity then
    raise exception 'Quantity must be between 1 and the ordered amount';
  end if;
  if exists (select 1 from public.stock_events where household_id = v_order.household_id and order_line_id = p_line and event_type = 'received') then
    return;
  end if;
  -- "estimated": the provider's email said it was delivered, and nobody has checked it.
  update public.order_lines set delivered_quantity = p_quantity,
    line_status = case when p_quantity < ordered_quantity then 'partial' else 'delivered' end,
    confidence = case when p_user is null then 'estimated' else 'confirmed' end
  where id = p_line;
  insert into public.inventory_batches(household_id, order_line_id, product_name, normalized_product_key,
    quantity_received, unit, purchased_at, delivered_at, source, confidence)
  values (v_order.household_id, p_line, v_line.product_name, v_line.normalized_product_key, p_quantity, v_line.unit,
    v_order.ordered_at, v_order.delivered_at, v_order.provider, case when p_user is null then 'estimated' else 'confirmed' end)
  returning id into v_batch;
  insert into public.stock_events(household_id, inventory_batch_id, order_line_id, event_type, quantity_delta, unit, reason, idempotency_key, created_by)
  values (v_order.household_id, v_batch, p_line, 'received', p_quantity, v_line.unit,
    case when p_user is null then 'Delivered, added automatically' else 'Added from an order' end,
    'order-line:' || p_line::text || ':receipt:v1', p_user);
end $$;

-- Everything in a delivered grocery order, except the advertising leaflets Instamart lists as items.
create or replace function public.stock_delivered_order(p_order uuid)
returns integer language plpgsql security definer set search_path = public
as $$
declare v_line record; v_count integer := 0;
begin
  for v_line in select l.id, l.ordered_quantity from public.order_lines l
    where l.order_id = p_order and l.ordered_quantity > 0 and l.product_name !~* '^\s*flyer\M' order by l.id loop
    perform public.post_receipt(v_line.id, v_line.ordered_quantity, null);
    v_count := v_count + 1;
  end loop;
  update public.import_reviews set status = 'resolved', resolved_at = now() where imported_order_id = p_order and status = 'open';
  return v_count;
end $$;

-- A member corrects how many of an ordered item arrived: 0 takes it out, more puts it (back) in.
-- Setting the same number again changes nothing, so a repeated tap is safe.
create or replace function public.fix_order_line(p_line_id uuid, p_quantity numeric)
returns numeric language plpgsql security definer set search_path = public
as $$
declare
  v_line public.order_lines%rowtype;
  v_order public.imported_orders%rowtype;
  v_batch public.inventory_batches%rowtype;
  v_left numeric;
  v_delta numeric;
begin
  select * into v_line from public.order_lines where id = p_line_id for update;
  if not found then raise exception 'Item not found'; end if;
  select * into v_order from public.imported_orders where id = v_line.order_id;
  if not public.is_household_member(v_order.household_id) then raise exception 'Item not found'; end if;
  if v_order.order_type <> 'grocery' or v_order.status not in ('delivered', 'partially_delivered') then
    raise exception 'Only delivered groceries can enter the pantry';
  end if;
  if p_quantity is null or p_quantity < 0 or p_quantity > v_line.ordered_quantity then
    raise exception 'Quantity must be between 0 and the ordered amount';
  end if;
  if p_quantity = v_line.delivered_quantity then return p_quantity; end if;

  select * into v_batch from public.inventory_batches where order_line_id = p_line_id order by created_at limit 1 for update;
  if not found then
    perform public.post_receipt(p_line_id, p_quantity, auth.uid());
    return p_quantity;
  end if;
  select coalesce(sum(quantity_delta), 0) into v_left from public.stock_events where inventory_batch_id = v_batch.id;
  -- What was already used stays used; the pantry never goes below nothing.
  v_delta := greatest(p_quantity - v_line.delivered_quantity, -v_left);
  insert into public.stock_events(household_id, inventory_batch_id, order_line_id, event_type, quantity_delta, unit, reason, idempotency_key, created_by)
  values (v_order.household_id, v_batch.id, p_line_id, case when v_delta < 0 then 'reversed' else 'adjusted' end, v_delta, v_line.unit,
    'Corrected how many arrived', 'order-line:' || p_line_id::text || ':fix:' || gen_random_uuid()::text, auth.uid());
  update public.inventory_batches set quantity_received = greatest(p_quantity, v_left + v_delta), confidence = 'confirmed' where id = v_batch.id;
  update public.order_lines set delivered_quantity = p_quantity, confidence = 'confirmed',
    line_status = case when p_quantity = 0 then 'needs_review' when p_quantity < ordered_quantity then 'partial' else 'delivered' end
  where id = p_line_id;
  return p_quantity;
end $$;

-- As in 0005, and now: a delivered grocery order fills the pantry in the same transaction, and a
-- cancellation takes out what is left of it.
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
    insert into public.stock_events(household_id, inventory_batch_id, order_line_id, event_type, quantity_delta, unit, reason, idempotency_key)
    select b.household_id, b.id, b.order_line_id, 'reversed', -sum(e.quantity_delta), b.unit, 'Order cancelled',
      'order-line:' || b.order_line_id::text || ':cancel:v1'
    from public.inventory_batches b join public.order_lines l on l.id = b.order_line_id
    join public.stock_events e on e.inventory_batch_id = b.id
    where l.order_id = v_order.id group by b.id having sum(e.quantity_delta) > 0
    on conflict (household_id, idempotency_key) do nothing;
    update public.order_lines set line_status = 'cancelled', delivered_quantity = 0 where order_id = v_order.id;
    update public.import_reviews set status = 'resolved', resolved_at = now() where imported_order_id = v_order.id and status = 'open';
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

  if v_type = 'grocery' and v_status = 'delivered' then
    perform public.stock_delivered_order(v_id);
  end if;
  update public.import_reviews set status = 'resolved', resolved_at = now()
  where imported_order_id = v_id and status = 'open';
  return 'imported';
end $$;

-- As in 0008, but saying "still the same" is recorded too: the app stops guessing from that moment.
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
  insert into public.stock_events(household_id, inventory_batch_id, event_type, quantity_delta, unit, reason, idempotency_key, created_by)
  values (v_batch.household_id, p_batch_id, case when v_left < v_now then 'consumed' else 'adjusted' end,
    v_left - v_now, v_batch.unit, left(coalesce(p_reason, 'Amount left'), 200), p_idempotency_key, auth.uid());
  return v_left;
end $$;

-- checked_at: when a member last said something about this item. Estimates restart from there.
-- Accepting a delivery days later counts, because the member had it in front of them.
create or replace view public.pantry_items with (security_invoker = true) as
select b.id, b.household_id, b.product_name, b.unit, b.category, b.expires_on, b.storage_location,
  b.source, coalesce(b.delivered_at, b.created_at) as added_at, sum(e.quantity_delta) as quantity,
  b.quantity_received, b.order_line_id,
  max(e.created_at) filter (where e.created_by is not null and
    (e.event_type <> 'received' or e.created_at > coalesce(b.delivered_at, b.created_at) + interval '1 day')) as checked_at
from public.inventory_batches b
join public.stock_events e on e.inventory_batch_id = b.id
group by b.id
having sum(e.quantity_delta) > 0;

revoke all on function public.post_receipt(uuid, numeric, uuid) from public, anon, authenticated;
revoke all on function public.stock_delivered_order(uuid) from public, anon, authenticated;
revoke all on function public.fix_order_line(uuid, numeric) from public, anon;
grant execute on function public.fix_order_line(uuid, numeric) to authenticated;

-- Deliveries that were still waiting for someone to confirm them. Orders a member skipped stay skipped.
select public.stock_delivered_order(o.id) from public.imported_orders o
where o.order_type = 'grocery' and o.status = 'delivered' and o.provider_order_id is not null
  and exists (select 1 from public.import_reviews r where r.imported_order_id = o.id and r.status = 'open');
