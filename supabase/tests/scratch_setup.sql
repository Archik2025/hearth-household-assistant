-- Minimal stand-in for Supabase's roles and auth schema, for a scratch database only.
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
-- Supabase installs extensions outside the public schema.
create schema extensions; grant usage on schema extensions to anon, authenticated, service_role;
create extension pgcrypto schema extensions;
