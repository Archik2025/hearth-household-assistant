-- Run after the other suites, against a scratch database only. Every check raises on failure.
\set ON_ERROR_STOP on
create function pg_temp.act_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
create function pg_temp.must_fail(q text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then return; end;
  raise exception 'Expected failure: %', q;
end $$;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000e1'), ('00000000-0000-0000-0000-0000000000e2');
set role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
select public.ensure_household() as home \gset
reset role;
insert into public.connected_accounts(id, household_id, user_id, provider, status)
  values ('00000000-0000-0000-0000-0000000000e9', :'home', '00000000-0000-0000-0000-0000000000e1', 'gmail', 'connected');

set role service_role;
create temp table r as select public.import_provider_order(:'home', '00000000-0000-0000-0000-0000000000e9', 'gmail', o::jsonb) x from unnest(array[
 '{"order_id":"51","message_id":"e1","order_type":"grocery","status":"delivered","received_at":"2026-12-20T00:00:00Z","lines":[{"name":"Milk","quantity":3},{"name":"Flyer - Festive Story","quantity":1},{"name":"Onion","quantity":1}]}',
 '{"order_id":"51","message_id":"e1","order_type":"grocery","status":"delivered","received_at":"2026-12-20T00:00:00Z","lines":[{"name":"Milk","quantity":3}]}',
 '{"order_id":"52","message_id":"e2","order_type":"restaurant","status":"delivered","received_at":"2026-12-20T00:00:00Z","lines":[{"name":"Fried Rice","quantity":1}]}']) o;
reset role;
select id as milk from public.order_lines where product_name = 'Milk' and order_id in (select id from public.imported_orders where household_id = :'home') \gset
select id as onion from public.order_lines where product_name = 'Onion' and order_id in (select id from public.imported_orders where household_id = :'home') \gset
select id as flyer from public.order_lines where product_name like 'Flyer%' and order_id in (select id from public.imported_orders where household_id = :'home') \gset
select id as rice from public.order_lines where product_name = 'Fried Rice' \gset

set role authenticated;
do $$ begin
  assert (select array_agg(product_name || quantity::int order by product_name) from public.pantry_items) = array['Milk3', 'Onion1'], 'groceries only, no leaflet, no meal, no repeat';
  assert (select bool_and(checked_at is null) from public.pantry_items), 'nobody has checked anything';
  assert (select count(*) from public.import_reviews where status = 'open') = 0, 'nothing waits';
  assert (select bool_and(created_by is null) from public.stock_events), 'automatic';
end $$;

-- Corrections: down, repeated, to nothing, back, and never past what was ordered.
select public.fix_order_line(:'milk', 2), public.fix_order_line(:'milk', 2);
do $$ begin
  assert (select quantity = 2 and quantity_received = 2 and checked_at is not null from public.pantry_items where product_name = 'Milk');
  assert (select count(*) from public.stock_events where event_type = 'reversed') = 1, 'a repeat changes nothing';
end $$;
select id as batch from public.pantry_items where product_name = 'Milk' \gset
select public.set_inventory_level(:'batch', 0.5, 'Checked', 'lvl1');
select public.fix_order_line(:'milk', 1);
do $$ begin assert (select count(*) from public.pantry_items where product_name = 'Milk') = 0, 'used stays used, never below nothing'; end $$;
select public.fix_order_line(:'milk', 3);
do $$ begin assert (select quantity = 2 and quantity_received = 3 from public.pantry_items where product_name = 'Milk'), 'put back'; end $$;
select public.fix_order_line(:'flyer', 1);
select public.fix_order_line(:'flyer', 0);
do $$ begin assert (select count(*) from public.pantry_items where product_name like 'Flyer%') = 0; end $$;
select pg_temp.must_fail(format('select public.fix_order_line(%L, 4)', :'milk'));
select pg_temp.must_fail(format('select public.fix_order_line(%L, -1)', :'milk'));
select pg_temp.must_fail(format('select public.fix_order_line(%L, 1)', :'rice'));
select pg_temp.must_fail(format('select public.stock_delivered_order(%L)', :'milk'));
select pg_temp.must_fail(format('select public.post_receipt(%L, 1, null)', :'milk'));

-- "Still have it" changes no amount but is remembered.
select id as onions, quantity as was from public.pantry_items where product_name = 'Onion' \gset
select public.set_inventory_level(:'onions', :was, 'Still have it', 'yes1'), public.set_inventory_level(:'onions', :was, 'Still have it', 'yes1');
do $$ begin
  assert (select quantity = 1 and checked_at is not null from public.pantry_items where product_name = 'Onion');
  assert (select count(*) from public.stock_events where idempotency_key = 'yes1') = 1;
end $$;

-- Someone from another home.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e2');
select public.ensure_household();
select pg_temp.must_fail(format('select public.fix_order_line(%L, 1)', :'milk'));
do $$ begin assert (select count(*) from public.pantry_items) = 0; end $$;
reset role;

-- A cancellation takes out what is left, once, and keeps the history.
set role service_role;
insert into r select public.import_provider_order(:'home', '00000000-0000-0000-0000-0000000000e9', 'gmail', '{"order_id":"51","message_id":"e3","order_type":"grocery","status":"cancelled","lines":[]}') from generate_series(1, 2);
do $$ begin assert (select array_agg(x) from r) = array['imported', 'duplicate', 'imported', 'updated', 'duplicate']; end $$;
reset role;
set role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
do $$ begin
  assert (select count(*) from public.pantry_items) = 0, 'cancelled order is out';
  assert (select count(*) from public.stock_events where reason = 'Order cancelled') = 2;
end $$;
select pg_temp.must_fail(format('select public.fix_order_line(%L, 1)', :'milk'));
reset role;
\echo AUTOMATIC PANTRY TESTS PASSED
