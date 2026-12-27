-- Scratch database only. Run after the migrations.
\set ON_ERROR_STOP on
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000d1'), ('00000000-0000-0000-0000-0000000000d2');
insert into public.households(id, name, created_by) values
  ('00000000-0000-0000-0000-0000000000e1', 'Alone', '00000000-0000-0000-0000-0000000000d1'),
  ('00000000-0000-0000-0000-0000000000e2', 'Shared', '00000000-0000-0000-0000-0000000000d1');
insert into public.household_members(household_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 'owner'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d1', 'owner'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d2', 'member');
insert into public.household_invites(household_id, token_hash, invited_by, accepted_by, expires_at) values
  ('00000000-0000-0000-0000-0000000000e2', 'x1', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2', now()),
  ('00000000-0000-0000-0000-0000000000e2', 'x2', '00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000d1', now());
insert into public.connected_accounts(id, household_id, user_id, provider, status) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d1', 'gmail', 'revoked'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000d2', 'gmail', 'connected');
insert into public.imported_orders(household_id, connected_account_id, provider, provider_order_id, order_type, status) values
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000f1', 'gmail', 'mine', 'grocery', 'delivered'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000f2', 'gmail', 'theirs', 'grocery', 'delivered');
insert into public.order_lines(order_id, product_name, ordered_quantity, unit)
  select id, 'Rice', 1, 'item' from public.imported_orders where provider_order_id in ('mine', 'theirs');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
select public.accept_order_lines(o.id, jsonb_build_array(jsonb_build_object('line_id', l.id, 'quantity', 1)))
  from public.imported_orders o join public.order_lines l on l.order_id = o.id where o.provider_order_id = 'mine';
insert into public.shopping_items(household_id, name, added_by) values
  ('00000000-0000-0000-0000-0000000000e1', 'Salt', '00000000-0000-0000-0000-0000000000d1'),
  ('00000000-0000-0000-0000-0000000000e2', 'Tea', '00000000-0000-0000-0000-0000000000d1');

set role authenticated;
do $$ begin
  begin perform public.delete_member_data('00000000-0000-0000-0000-0000000000d2'); exception when insufficient_privilege then return; end;
  raise exception 'members must not be able to call this';
end $$;
reset role;
select public.delete_member_data('00000000-0000-0000-0000-0000000000d1');
select public.delete_member_data('00000000-0000-0000-0000-0000000000d1'); -- Safe to repeat.
delete from auth.users where id = '00000000-0000-0000-0000-0000000000d1'; -- Fails if any reference is left.
do $$ begin
  assert not exists (select 1 from public.households where name = 'Alone'), 'own home removed';
  assert (select role from public.household_members where user_id = '00000000-0000-0000-0000-0000000000d2') = 'owner', 'someone still owns the shared home';
  assert not exists (select 1 from public.imported_orders where provider_order_id = 'mine'), 'own orders removed';
  assert exists (select 1 from public.imported_orders where provider_order_id = 'theirs'), 'other orders kept';
  assert (select sum(quantity) from public.pantry_items where household_id = '00000000-0000-0000-0000-0000000000e2') = 1, 'shared pantry kept';
  assert (select count(*) from public.shopping_items where name in ('Tea', 'Salt')) = 1, 'shared list kept';
end $$;
\echo DELETE MEMBER DATA TESTS PASSED
