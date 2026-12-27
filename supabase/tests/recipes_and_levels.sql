-- Scratch database only. Run after the migrations.
\set ON_ERROR_STOP on
create or replace function pg_temp.act_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000002' || u, false) $$;
create or replace function pg_temp.must_fail(q text, expected text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm ilike '%' || expected || '%' then return; end if;
    raise exception 'Wrong error for %: %', q, sqlerrm;
  end;
  raise exception 'Expected failure: %', q;
end $$;
insert into auth.users(id, email) select ('00000000-0000-0000-0000-0000000002' || n)::uuid, n || '@example.com' from unnest(array['01','02']) n;
set role authenticated;
select pg_temp.act_as('01'); select public.ensure_household() as h1 \gset
select public.create_household_invite(:'h1', '2 days') as link \gset
select public.add_manual_inventory(:'h1', 'Onion 1 kg', 2, 'item') as onion \gset
select pg_temp.act_as('02'); select public.ensure_household() as h2 \gset
select public.add_manual_inventory(:'h2', 'Rice', 1, 'item') as rice \gset
insert into public.recipes(household_id, name, ingredients) values (:'h2', 'Khichdi', '{Rice,Dal}') returning id as khichdi \gset
select public.log_meal('00000000-0000-0000-0000-00000000c001', :'h2', 'Khichdi', :'khichdi', jsonb_build_array(jsonb_build_object('batch_id', :'rice', 'left', 0.5)));
-- The same tap again, now claiming nothing is left, changes nothing.
select public.log_meal('00000000-0000-0000-0000-00000000c001', :'h2', 'Khichdi', :'khichdi', jsonb_build_array(jsonb_build_object('batch_id', :'rice', 'left', 0)));

-- Another home's things are out of reach.
select pg_temp.must_fail(format('select public.set_inventory_level(%L, 1, null, ''k'')', :'onion'), 'not found');
select pg_temp.must_fail(format('select public.log_meal(gen_random_uuid(), %L, ''x'', null, null)', :'h1'), 'not found');
select pg_temp.must_fail(format('select public.log_meal(gen_random_uuid(), %L, ''x'', null, ''[{"batch_id":"%s","left":0}]'')', :'h2', :'onion'), 'not found');
select pg_temp.must_fail(format('insert into public.recipes(household_id, name) values (%L, ''x'')', :'h1'), 'row-level security');
select pg_temp.must_fail(format('insert into public.recipes(household_id, name, source_url) values (%L, ''x'', ''javascript:alert(1)'')', :'h2'), 'source_url');
select pg_temp.must_fail(format('insert into public.cooked_meals(id, household_id, name) values (gen_random_uuid(), %L, ''x'')', :'h2'), 'permission denied');
select pg_temp.must_fail(format('update public.recipes set household_id = %L', :'h1'), 'permission denied');
select set_config('t.onion', :'onion', false), set_config('t.rice', :'rice', false), set_config('t.h1', :'h1', false) \gset
do $$ begin
  assert (select count(*) from public.recipes) = 1 and (select count(*) from public.cooked_meals) = 1, 'one recipe, one meal';
  assert (select quantity from public.pantry_items) = 0.5 and (select quantity_received from public.pantry_items) = 1, 'half left';
end $$;
select public.join_household(:'link') as joined \gset
do $$ begin
  assert (select count(*) from public.recipes where household_id = current_setting('t.h1')::uuid) = 1, 'recipe came along';
  assert (select count(*) from public.cooked_meals where household_id = current_setting('t.h1')::uuid) = 1, 'meal came along';
end $$;
select pg_temp.act_as('01');
do $$
declare b uuid := current_setting('t.onion')::uuid;
begin
  assert (select count(*) from public.recipes) = 1, 'the other person sees the recipe';
  assert public.set_inventory_level(b, 0.5, 'Checked', 'a') = 0.5;
  assert public.set_inventory_level(b, 2, 'Checked', 'b') = 2, 'can be corrected upwards';
  assert public.set_inventory_level(b, 0, 'Checked', 'a') = 2, 'a used key does nothing';
  assert public.set_inventory_level(b, 0, 'Checked', 'c') = 0;
  assert not exists (select 1 from public.pantry_items where id = b), 'finished items leave the pantry';
  assert (select count(*) from public.stock_events where inventory_batch_id = b) = 4, 'history kept';
end $$;
select pg_temp.must_fail(format('select public.set_inventory_level(%L, 3, null, ''d'')', :'onion'), 'between');
select pg_temp.must_fail(format('select public.set_inventory_level(%L, -1, null, ''e'')', :'onion'), 'between');
select pg_temp.must_fail(format('select public.set_inventory_level(%L, null, null, ''f'')', :'onion'), 'between');
set role anon;
select pg_temp.must_fail('select * from public.recipes', 'permission denied');
reset role;
select 'recipes_and_levels PASSED';
