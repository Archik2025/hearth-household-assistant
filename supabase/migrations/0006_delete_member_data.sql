-- Erases everything Hearth holds about one member. Server-side only (called by the "account" function).
-- A home nobody else uses is removed completely. A shared home stays for the others: the leaving
-- member's own imported orders go, and pantry stock and shopping items stay without their name.
create or replace function public.delete_member_data(p_user uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_home uuid;
  v_heir uuid;
begin
  if p_user is null then raise exception 'User required'; end if;
  for v_home in select household_id from public.household_members where user_id = p_user order by household_id loop
    perform 1 from public.households where id = v_home for update;
    select user_id into v_heir from public.household_members
    where household_id = v_home and user_id <> p_user
    order by array_position(array['owner','admin','member'], role), joined_at, user_id limit 1;
    if v_heir is null then
      delete from public.households where id = v_home;
      continue;
    end if;
    if not exists (select 1 from public.household_members where household_id = v_home and user_id <> p_user and role = 'owner') then
      update public.household_members set role = 'owner' where household_id = v_home and user_id = v_heir;
    end if;
    update public.households set created_by = v_heir where id = v_home and created_by = p_user;
    delete from public.imported_orders where household_id = v_home
      and connected_account_id in (select id from public.connected_accounts where user_id = p_user);
  end loop;
  -- Also covers homes the member had already left.
  update public.households h set created_by = (select m.user_id from public.household_members m where m.household_id = h.id and m.user_id <> p_user order by m.joined_at limit 1)
  where h.created_by = p_user and exists (select 1 from public.household_members m where m.household_id = h.id and m.user_id <> p_user);
  delete from public.households where created_by = p_user;
  delete from public.household_invites where invited_by = p_user;
  update public.household_invites set accepted_by = null where accepted_by = p_user;
  update public.stock_events set created_by = null where created_by = p_user;
  update public.shopping_items set added_by = null where added_by = p_user;
  delete from public.connected_accounts where user_id = p_user;
  delete from public.swiggy_oauth_states where user_id = p_user;
  delete from public.household_members where user_id = p_user;
end $$;
revoke all on function public.delete_member_data(uuid) from public, anon, authenticated;
grant execute on function public.delete_member_data(uuid) to service_role;
