-- Scratch database only. Run after the migrations.
\set ON_ERROR_STOP on
create function pg_temp.act_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000001' || u, false) $$;
create function pg_temp.must_fail(q text, expected text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm ilike '%' || expected || '%' then return; end if;
    raise exception 'Wrong error for %: %', q, sqlerrm;
  end;
  raise exception 'Expected failure: %', q;
end $$;
insert into auth.users(id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-000000000101', 'one@example.com', '{"full_name":"Asha One"}'),
  ('00000000-0000-0000-0000-000000000102', 'two@example.com', '{}'),
  ('00000000-0000-0000-0000-000000000103', 'three@example.com', '{}');

set role authenticated;
select pg_temp.act_as('01'); select public.ensure_household() as h1 \gset
select public.create_household_invite(:'h1', '2 days') as link \gset
select public.create_household_invite(:'h1', '2 days') as link2 \gset
select pg_temp.act_as('02'); select public.ensure_household() as h2 \gset
insert into public.shopping_items(household_id, name) values (:'h2', 'Tea');
select public.add_manual_inventory(:'h2', 'Rice', 2, 'kg', null, null, null) as x \gset
reset role;
insert into public.connected_accounts(id, household_id, user_id, provider, status) values
  ('00000000-0000-0000-0000-0000000001a1', :'h1', '00000000-0000-0000-0000-000000000101', 'gmail', 'connected'),
  ('00000000-0000-0000-0000-0000000001a2', :'h2', '00000000-0000-0000-0000-000000000102', 'gmail', 'connected');
insert into public.imported_orders(household_id, connected_account_id, provider, provider_order_id, order_type, status) values
  (:'h1', '00000000-0000-0000-0000-0000000001a1', 'gmail', 's-a', 'grocery', 'delivered'),
  (:'h1', '00000000-0000-0000-0000-0000000001a1', 'gmail', 's-both', 'grocery', 'delivered'),
  (:'h2', '00000000-0000-0000-0000-0000000001a2', 'gmail', 's-b', 'grocery', 'delivered'),
  (:'h2', '00000000-0000-0000-0000-0000000001a2', 'gmail', 's-both', 'grocery', 'delivered');

set role authenticated;
select pg_temp.act_as('02');
select pg_temp.must_fail('select public.join_household(''wrong'')', 'expired');
select pg_temp.must_fail(format('select public.home_members(%L)', :'h1'), 'not found');
select pg_temp.must_fail(format('select public.create_household_invite(%L)', :'h1'), 'admin');
select invited_by = 'Asha One' and not already_member as preview_ok from public.preview_invite(:'link') \gset
select public.join_household(:'link') = :'h1' and :'preview_ok'::boolean as joined \gset
select set_config('t.h1', :'h1', false), set_config('t.joined', :'joined', false) \gset
do $$ begin
  assert current_setting('t.joined')::boolean, 'joined the inviter''s home';
  assert public.ensure_household() = current_setting('t.h1')::uuid, 'the shared home is now the home';
  assert (select count(*) from public.imported_orders) = 3, 'both people''s orders, shared one once';
  assert (select quantity from public.pantry_items where product_name = 'Rice') = 2, 'own pantry came along';
  assert (select count(*) from public.shopping_items) = 1, 'own list came along';
  assert (select count(*) from public.home_members(current_setting('t.h1')::uuid)) = 2;
  assert (select count(*) from public.households) = 1, 'old home gone';
end $$;
select pg_temp.act_as('01');
do $$ begin assert (select count(*) from public.imported_orders) = 3, 'inviter sees both too'; end $$;
select public.join_household(:'link2') as same \gset
select count(*) as unused from public.preview_invite(:'link2') \gset
\if :unused
\else
  select pg_temp.must_fail('select 1', 'opening your own link must not use it up');
\endif

select pg_temp.act_as('03'); select public.ensure_household() as h3 \gset
select pg_temp.must_fail(format('select public.join_household(%L)', :'link'), 'already used');
select public.create_household_invite(:'h3', '2 days') as link3 \gset
select pg_temp.act_as('02');
select pg_temp.must_fail(format('select public.join_household(%L)', :'link3'), 'already share');
select pg_temp.must_fail(format('select public.remove_member(%L, %L)', :'h1', '00000000-0000-0000-0000-000000000101'), 'Only the owner');
select pg_temp.act_as('03');
select pg_temp.must_fail(format('select public.remove_member(%L, %L)', :'h1', '00000000-0000-0000-0000-000000000102'), 'not found');
select pg_temp.must_fail(format('select public.remove_member(%L, %L)', :'h3', '00000000-0000-0000-0000-000000000103'), 'only person');
select pg_temp.must_fail('select public.member_name(''00000000-0000-0000-0000-000000000101'')', 'permission');
select pg_temp.act_as('01');
select public.remove_member(:'h1', '00000000-0000-0000-0000-000000000101');
select pg_temp.act_as('02');
do $$ begin
  assert (select role from public.home_members(current_setting('t.h1')::uuid)) = 'owner', 'a new owner takes over';
  assert (select array_agg(provider_order_id) from public.imported_orders) = array['s-b'], 'leaver''s orders left with them';
  assert (select count(*) from public.pantry_items) = 1, 'shared pantry stays';
end $$;
select pg_temp.act_as('01');
do $$ begin assert public.ensure_household() <> current_setting('t.h1')::uuid, 'leaver starts a fresh home'; end $$;
reset role;
\echo SHARE HOME TESTS PASSED
