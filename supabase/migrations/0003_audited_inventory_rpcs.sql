-- Lock down client writes to stock tables and expose audited inventory RPCs.
-- Apply after 0002_order_receipt_posting.sql.

drop policy if exists batches_member_access on public.inventory_batches;
create policy batches_member_read on public.inventory_batches
for select using (public.is_household_member(household_id));

drop policy if exists stock_member_append on public.stock_events;

create or replace function public.add_manual_inventory(
  p_household_id uuid,
  p_product_name text,
  p_quantity numeric,
  p_unit text,
  p_category text default null,
  p_expires_on date default null,
  p_storage_location text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch_id uuid;
  v_key text := 'manual-receipt:' || gen_random_uuid()::text;
begin
  if not public.is_household_member(p_household_id) then
    raise exception 'Household membership required';
  end if;
  if nullif(trim(p_product_name),'') is null or nullif(trim(p_unit),'') is null then
    raise exception 'Product name and unit are required';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be greater than zero';
  end if;

  insert into public.inventory_batches(
    household_id, product_name, quantity_received, unit, category,
    expires_on, storage_location, source, confidence
  ) values (
    p_household_id, trim(p_product_name), p_quantity, trim(p_unit), p_category,
    p_expires_on, nullif(trim(p_storage_location),''), 'manual', 'confirmed'
  ) returning id into v_batch_id;

  insert into public.stock_events(
    household_id, inventory_batch_id, event_type, quantity_delta,
    unit, reason, idempotency_key, created_by
  ) values (
    p_household_id, v_batch_id, 'received', p_quantity,
    trim(p_unit), 'Manual inventory entry', v_key, auth.uid()
  );
  return v_batch_id;
end;
$$;

create or replace function public.consume_inventory_batch(
  p_batch_id uuid,
  p_quantity numeric,
  p_reason text default 'Household consumption',
  p_idempotency_key text default null
)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch public.inventory_batches%rowtype;
  v_available numeric(12,3);
  v_key text;
begin
  select * into v_batch from public.inventory_batches where id=p_batch_id for update;
  if not found then raise exception 'Inventory batch not found'; end if;
  if not public.is_household_member(v_batch.household_id) then
    raise exception 'Household membership required';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Consumption quantity must be greater than zero';
  end if;
  v_key := nullif(trim(p_idempotency_key),'');
  if v_key is null then raise exception 'Idempotency key is required'; end if;

  if exists(select 1 from public.stock_events where household_id=v_batch.household_id and idempotency_key=v_key) then
    if not exists(select 1 from public.stock_events where household_id=v_batch.household_id and idempotency_key=v_key and inventory_batch_id=p_batch_id and event_type='consumed') then
      raise exception 'Idempotency key was already used for a different stock event';
    end if;
    select coalesce(sum(quantity_delta),0) into v_available
    from public.stock_events where inventory_batch_id=p_batch_id;
    return v_available;
  end if;

  select coalesce(sum(quantity_delta),0) into v_available
  from public.stock_events where inventory_batch_id=p_batch_id;
  if p_quantity > v_available then
    raise exception 'Consumption exceeds available stock';
  end if;

  insert into public.stock_events(
    household_id, inventory_batch_id, event_type, quantity_delta,
    unit, reason, idempotency_key, created_by
  ) values (
    v_batch.household_id, p_batch_id, 'consumed', -p_quantity,
    v_batch.unit, left(coalesce(p_reason,'Household consumption'),200), v_key, auth.uid()
  );
  return v_available-p_quantity;
end;
$$;

revoke all on function public.add_manual_inventory(uuid,text,numeric,text,text,date,text) from public;
revoke all on function public.consume_inventory_batch(uuid,numeric,text,text) from public;
grant execute on function public.add_manual_inventory(uuid,text,numeric,text,text,date,text) to authenticated;
grant execute on function public.consume_inventory_batch(uuid,numeric,text,text) to authenticated;

revoke all on function public.is_household_member(uuid) from public;
revoke all on function public.is_household_admin(uuid) from public;
grant execute on function public.is_household_member(uuid) to authenticated;
grant execute on function public.is_household_admin(uuid) to authenticated;
