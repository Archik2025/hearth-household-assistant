-- Append-only stock receipt posting. Apply after 0001_initial.sql.
-- All stock changes should be represented by stock_events; this RPC posts an
-- imported grocery line once, after a member has confirmed its delivered qty.

create or replace function public.receive_order_line(
  p_order_line_id uuid,
  p_storage_location text default null,
  p_expires_on date default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_line public.order_lines%rowtype;
  v_order public.imported_orders%rowtype;
  v_batch_id uuid;
  v_existing_batch uuid;
  v_key text;
begin
  select * into v_line
  from public.order_lines
  where id = p_order_line_id;
  if not found then raise exception 'Order line not found'; end if;

  select * into v_order
  from public.imported_orders
  where id = v_line.order_id;
  if not found then raise exception 'Parent order not found'; end if;

  if not public.is_household_member(v_order.household_id) then
    raise exception 'Household membership required';
  end if;
  if v_order.order_type <> 'grocery' then
    raise exception 'Restaurant and non-grocery orders cannot create pantry stock';
  end if;
  if v_order.status not in ('delivered','partially_delivered') then
    raise exception 'Order is not in a receivable delivery state';
  end if;
  if v_line.line_status not in ('delivered','partial') or v_line.confidence <> 'confirmed' then
    raise exception 'Order line must be reviewed and confirmed before receiving';
  end if;
  if v_line.delivered_quantity <= 0 or v_line.delivered_quantity > v_line.ordered_quantity then
    raise exception 'Delivered quantity is invalid';
  end if;

  v_key := 'order-line:' || v_line.id::text || ':receipt:v1';
  perform pg_advisory_xact_lock(hashtext(v_key));

  select inventory_batch_id into v_existing_batch
  from public.stock_events
  where household_id = v_order.household_id and idempotency_key = v_key;
  if found then return v_existing_batch; end if;

  insert into public.inventory_batches(
    household_id, order_line_id, product_name, normalized_product_key,
    quantity_received, unit, purchased_at, delivered_at, expires_on,
    storage_location, source, confidence
  ) values (
    v_order.household_id, v_line.id, v_line.product_name, v_line.normalized_product_key,
    v_line.delivered_quantity, v_line.unit, v_order.ordered_at, v_order.delivered_at,
    p_expires_on, nullif(trim(p_storage_location), ''),
    v_order.provider, 'confirmed'
  ) returning id into v_batch_id;

  insert into public.stock_events(
    household_id, inventory_batch_id, order_line_id, event_type,
    quantity_delta, unit, reason, idempotency_key, created_by
  ) values (
    v_order.household_id, v_batch_id, v_line.id, 'received',
    v_line.delivered_quantity, v_line.unit, 'Confirmed delivered grocery order line',
    v_key, auth.uid()
  );

  return v_batch_id;
end;
$$;

revoke all on function public.receive_order_line(uuid,text,date) from public;
grant execute on function public.receive_order_line(uuid,text,date) to authenticated;

-- Stock events are an audit ledger: members can read and append, but cannot
-- edit or delete history through the client API.
drop policy if exists stock_member_access on public.stock_events;
create policy stock_member_read on public.stock_events
for select using (public.is_household_member(household_id));
create policy stock_member_append on public.stock_events
for insert with check (public.is_household_member(household_id) and created_by = auth.uid());
