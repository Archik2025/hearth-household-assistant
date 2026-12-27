-- Sharing one home: invite link, join (bringing your own orders along), member list, leave or remove.
-- A person belongs to one home at a time, so everyone in it sees the same orders and pantry.

create or replace function public.member_name(p_user uuid)
returns text language sql stable security definer set search_path = public
as $$
  select left(coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'), ''), split_part(u.email, '@', 1), 'Someone'), 60)
  from auth.users u where u.id = p_user
$$;

create or replace function public.home_members(p_household uuid)
returns table (user_id uuid, name text, role text)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_household_member(p_household) then raise exception 'Home not found'; end if;
  return query select m.user_id, public.member_name(m.user_id), m.role
  from public.household_members m where m.household_id = p_household order by m.joined_at, m.user_id;
end $$;

-- What the invited person sees before deciding. Knowing the random link is the permission.
create or replace function public.preview_invite(raw_token text)
returns table (invited_by text, already_member boolean)
language plpgsql stable security definer set search_path = public, extensions
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  return query select public.member_name(i.invited_by), public.is_household_member(i.household_id)
  from public.household_invites i
  where i.token_hash = encode(digest(raw_token, 'sha256'), 'hex') and i.accepted_at is null and i.expires_at > now();
end $$;

create or replace function public.join_household(raw_token text)
returns uuid language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_user uuid := auth.uid();
  v_invite public.household_invites%rowtype;
  v_new uuid;
  v_old uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ensure_household:' || v_user::text, 0));
  select * into v_invite from public.household_invites
  where token_hash = encode(digest(raw_token, 'sha256'), 'hex') and accepted_at is null and expires_at > now() for update;
  if not found then raise exception 'This invite link has expired or was already used. Ask for a new one.'; end if;
  v_new := v_invite.household_id;
  if public.is_household_member(v_new) then return v_new; end if;
  if exists (select 1 from public.household_members mine join public.household_members other using (household_id)
             where mine.user_id = v_user and other.user_id <> v_user) then
    raise exception 'You already share a home with someone. Leave it in Settings first, then open the link again.';
  end if;

  insert into public.household_members(household_id, user_id, role) values (v_new, v_user, 'member');
  update public.household_invites set accepted_by = v_user, accepted_at = now() where id = v_invite.id;

  -- Bring along everything from the person's own home, then remove the empty shell.
  for v_old in select household_id from public.household_members where user_id = v_user and household_id <> v_new loop
    delete from public.imported_orders o where o.household_id = v_old and exists (
      select 1 from public.imported_orders t where t.household_id = v_new and t.provider = o.provider and t.provider_order_id = o.provider_order_id);
    update public.connected_accounts set household_id = v_new where household_id = v_old;
    update public.imported_orders set household_id = v_new where household_id = v_old;
    update public.import_reviews set household_id = v_new where household_id = v_old;
    update public.inventory_batches set household_id = v_new where household_id = v_old;
    update public.stock_events set household_id = v_new where household_id = v_old;
    update public.shopping_items set household_id = v_new where household_id = v_old;
    delete from public.households where id = v_old;
  end loop;
  -- One connection per person and provider: keep the most recent.
  delete from public.connected_accounts a using public.connected_accounts b
  where a.user_id = v_user and b.user_id = v_user and a.provider = b.provider
    and (a.created_at, a.id) < (b.created_at, b.id);
  return v_new;
end $$;

-- Leave a shared home, or (owner only) remove someone. Their own imported orders go with them;
-- the shared pantry and shopping list stay.
create or replace function public.remove_member(p_household uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_heir uuid;
begin
  perform 1 from public.households where id = p_household for update;
  if not public.is_household_member(p_household) then raise exception 'Home not found'; end if;
  if p_user is distinct from auth.uid() and not exists (
    select 1 from public.household_members where household_id = p_household and user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can remove someone';
  end if;
  if not exists (select 1 from public.household_members where household_id = p_household and user_id = p_user) then
    raise exception 'This person is not in your home';
  end if;
  select user_id into v_heir from public.household_members where household_id = p_household and user_id <> p_user
  order by array_position(array['owner','admin','member'], role), joined_at, user_id limit 1;
  if v_heir is null then raise exception 'You are the only person in this home'; end if;
  if not exists (select 1 from public.household_members where household_id = p_household and user_id <> p_user and role = 'owner') then
    update public.household_members set role = 'owner' where household_id = p_household and user_id = v_heir;
  end if;
  update public.households set created_by = v_heir where id = p_household and created_by = p_user;
  delete from public.imported_orders where household_id = p_household
    and connected_account_id in (select id from public.connected_accounts where user_id = p_user);
  delete from public.connected_accounts where household_id = p_household and user_id = p_user;
  delete from public.household_invites where household_id = p_household and invited_by = p_user and accepted_at is null;
  delete from public.household_members where household_id = p_household and user_id = p_user;
end $$;

revoke all on function public.member_name(uuid) from public, anon, authenticated;
revoke all on function public.home_members(uuid) from public, anon;
revoke all on function public.preview_invite(text) from public, anon;
revoke all on function public.join_household(text) from public, anon;
revoke all on function public.remove_member(uuid, uuid) from public, anon;
grant execute on function public.home_members(uuid), public.preview_invite(text), public.join_household(text), public.remove_member(uuid, uuid) to authenticated;
-- Replaced by join_household, which never leaves a person in two homes.
revoke execute on function public.accept_household_invite(text) from public, anon, authenticated;
-- Supabase keeps pgcrypto in "extensions", so creating an invite failed there until now.
alter function public.create_household_invite(uuid, interval) set search_path = public, extensions;
