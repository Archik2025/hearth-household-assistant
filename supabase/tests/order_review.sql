-- Run against a scratch database only (see README). Every check raises on failure.
\set ON_ERROR_STOP on
create function pg_temp.act_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
create function pg_temp.must_fail(q text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then return; end;
  raise exception 'Expected failure: %', q;
end $$;
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');

set role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
do $$ begin assert public.ensure_household() = public.ensure_household(), 'one home only'; end $$;
select public.ensure_household() as home_a \gset
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
select public.ensure_household() as home_b \gset
reset role;

insert into public.connected_accounts(id, household_id, user_id, provider, status) values
  ('00000000-0000-0000-0000-0000000000c1', :'home_a', '00000000-0000-0000-0000-00000000000a', 'gmail', 'connected');
-- A row left behind by the first importer: no order id, no items.
insert into public.imported_orders(household_id, connected_account_id, provider, provider_message_id, order_type, status)
  values (:'home_a', '00000000-0000-0000-0000-0000000000c1', 'gmail', 'm1', 'grocery', 'needs_review');

set role service_role;
create temp table r as select public.import_provider_order(:'home_a', '00000000-0000-0000-0000-0000000000c1', 'gmail', o::jsonb) x from unnest(array[
 '{"order_id":"1001","message_id":"m1","order_type":"grocery","status":"delivered","merchant_name":"Swiggy Instamart","total_amount":70,"received_at":"2026-12-27T00:00:00Z","lines":[{"name":"Beans","quantity":2,"unit_price":17},{"name":"Milk","quantity":1,"unit_price":36}]}',
 '{"order_id":"1001","message_id":"m1b","order_type":"grocery","status":"delivered","received_at":"2026-12-27T00:00:00Z","lines":[{"name":"Beans","quantity":2}]}',
 '{"order_id":"2002","message_id":"m2","order_type":"restaurant","status":"delivered","received_at":"2026-12-27T00:00:00Z","lines":[{"name":"Rice","quantity":1}]}',
 '{"order_id":"3003","message_id":"m3","order_type":"grocery","status":"cancelled","received_at":"2026-12-27T00:00:00Z","lines":[]}']) o;
do $$ begin
  assert (select array_agg(x) from r) = array['imported','duplicate','imported','skipped'], 'import results';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.imported_orders) = 2, 'old row completed, not duplicated';
  assert (select count(*) from public.order_lines) = 3;
  assert (select count(*) from public.stock_events) = 2, 'delivered groceries are stocked, meals are not';
end $$;
-- Start again from an order that waits for a member, as orders skipped or imported before 0009 do.
delete from public.stock_events; delete from public.inventory_batches;
update public.order_lines set delivered_quantity = 0, line_status = 'needs_review', confidence = 'needs_review';
insert into public.import_reviews(household_id, imported_order_id, reason) select household_id, id, 'Confirm' from public.imported_orders where order_type = 'grocery';
select id as grocery from public.imported_orders where provider_order_id = '1001' \gset
select id as meal from public.imported_orders where provider_order_id = '2002' \gset
select id as beans from public.order_lines where product_name = 'Beans' \gset
select id as rice from public.order_lines where product_name = 'Rice' \gset

set role authenticated;
-- Another household sees nothing and can do nothing.
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
do $$ begin
  assert (select count(*) from public.imported_orders) = 0 and (select count(*) from public.connected_accounts) = 0, 'isolation';
end $$;
select pg_temp.must_fail(format($q$select public.accept_order_lines(%L, '[{"line_id":"%s","quantity":1}]')$q$, :'grocery', :'beans'));

select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
select pg_temp.must_fail(format($q$select public.accept_order_lines(%L, '[{"line_id":"%s","quantity":3}]')$q$, :'grocery', :'beans'));
select pg_temp.must_fail(format($q$select public.accept_order_lines(%L, '[{"line_id":"%s","quantity":0}]')$q$, :'grocery', :'beans'));
select pg_temp.must_fail(format($q$select public.accept_order_lines(%L, '[{"line_id":"%s","quantity":1}]')$q$, :'grocery', :'rice'));
select pg_temp.must_fail(format($q$select public.accept_order_lines(%L, '[{"line_id":"%s","quantity":1}]')$q$, :'meal', :'rice'));
select pg_temp.must_fail('select access_token_ciphertext from public.connected_accounts');
select pg_temp.must_fail('delete from public.connected_accounts');
select pg_temp.must_fail(format($q$select public.import_provider_order(%L, '00000000-0000-0000-0000-0000000000c1', 'gmail', '{"order_id":"9"}')$q$, :'home_a'));
select public.accept_order_lines(:'grocery', format('[{"line_id":"%s","quantity":1}]', :'beans')::jsonb) as first,
       public.accept_order_lines(:'grocery', format('[{"line_id":"%s","quantity":1}]', :'beans')::jsonb) as again \gset
select :first = 1 and :again = 0 as ok \gset
\if :ok
\else
  select pg_temp.must_fail('select 1');
\endif
select id as batch from public.pantry_items \gset
select public.update_inventory_batch(:'batch', '2027-01-02', ' Fridge ', '');
do $$ begin
  assert (select count(*) = 1 and min(quantity) = 1 and min(product_name) = 'Beans' and min(storage_location) = 'Fridge' from public.pantry_items), 'only the accepted quantity';
  assert (select bool_and(status = 'resolved') from public.import_reviews), 'review closed';
end $$;
select public.consume_inventory_batch(:'batch', 1, 'Used', 'k1');
do $$ begin
  assert (select count(*) from public.pantry_items) = 0, 'used up';
  assert (select count(*) from public.stock_events) = 2, 'history kept';
end $$;
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
select pg_temp.must_fail(format('select public.update_inventory_batch(%L, null, null, null)', :'batch'));
reset role;
set role anon;
select pg_temp.must_fail('select public.create_household(''x'')');
select pg_temp.must_fail('select * from public.pantry_items');
reset role;
\echo ORDER REVIEW TESTS PASSED
