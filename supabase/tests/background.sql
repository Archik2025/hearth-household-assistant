-- Run after the other suites, against a scratch database only. Every check raises on failure.
\set ON_ERROR_STOP on
create function pg_temp.act_as(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false) $$;
create function pg_temp.must_fail(q text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then return; end;
  raise exception 'Expected failure: %', q;
end $$;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000f1'), ('00000000-0000-0000-0000-0000000000f2');
\set key 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
\set auth 'BTBZMqHH6r4Tts7J_aSIgg'
set role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select public.ensure_household() as home \gset
select public.save_push('https://fcm.googleapis.com/a', :'key', :'auth'), public.save_push('https://fcm.googleapis.com/a', :'key', :'auth');
select pg_temp.must_fail(format('select public.save_push(''http://x'', %L, %L)', :'key', :'auth'));
select pg_temp.must_fail(format('select public.save_push(''https://x'', ''short'', %L)', :'auth'));
select pg_temp.must_fail('select * from public.push_subscriptions');
select pg_temp.must_fail('select public.is_job_key(''x'')');
select pg_temp.must_fail('select * from public.push_keys()');
select pg_temp.must_fail('select public.save_push_keys(''a'',''b'')');
select pg_temp.must_fail('select private.queue_scans()');
select pg_temp.must_fail('select * from private.job_settings');
select pg_temp.must_fail('select queued_at from public.connected_accounts');
select checked_at from public.connected_accounts limit 0;
-- Someone else can't remove it, and takes it over only by signing in on that same browser.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f2');
select public.remove_push('https://fcm.googleapis.com/a');
reset role;
do $$ begin assert (select count(*) from public.push_subscriptions) = 1; end $$;

delete from net.sent;
update public.connected_accounts set refresh_token_ciphertext = null;
insert into public.connected_accounts(id, household_id, user_id, provider, status, refresh_token_ciphertext, checked_at) values
  ('00000000-0000-0000-0000-0000000000f7', :'home', '00000000-0000-0000-0000-0000000000f1', 'gmail', 'connected', 'x', now() - interval '5 hours'),
  ('00000000-0000-0000-0000-0000000000f8', :'home', '00000000-0000-0000-0000-0000000000f2', 'gmail', 'connected', 'x', now() - interval '1 hour');
do $$ begin
  assert private.queue_scans() = 1, 'only the one that is due';
  assert private.queue_scans() = 0, 'not again straight away';
  assert private.queue_weekly() = 1;
  assert (select array_agg(split_part(url, '/v1/', 2) order by url) from net.sent) = array['gmail-import', 'weekly-message'];
  assert (select bool_and(public.is_job_key(headers->>'x-hearth-job')) from net.sent), 'the functions will accept it';
  assert not public.is_job_key('') and not public.is_job_key(null) and not public.is_job_key('guess');
end $$;
set role service_role;
select public.save_push_keys('one', 'c1'), public.save_push_keys('two', 'c2');
do $$ begin assert (select public_key || private_ciphertext from public.push_keys()) = 'onec1', 'first pair stays'; end $$;
reset role;
set role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select public.remove_push('https://fcm.googleapis.com/a');
reset role;
do $$ begin assert (select count(*) from public.push_subscriptions) = 0; end $$;
\echo BACKGROUND TESTS PASSED
