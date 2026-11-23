-- Plan 3, Task 2: a staff row is linked to an account only when its owner says yes,
-- and only for a phone number the auth service has verified.

alter table staff add column invite_declined_at timestamptz;

-- A new phone number is a new invite: forget an earlier decline. Compared after normalising, because
-- staff_defaults (which normalises) runs after this trigger.
create function _clear_invite_decline() returns trigger
language plpgsql set search_path = public as $$
begin
  if normalize_phone(new.phone) is distinct from old.phone then
    new.invite_declined_at := null;
  end if;
  return new;
end $$;
create trigger clear_invite_decline before update on staff
  for each row execute function _clear_invite_decline();

create function my_staff_invites()
returns table (staff_id uuid, business_id uuid, business_name_ar text, business_name_en text, staff_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  return query
  select s.id, b.id, b.name_ar, b.name_en, s.name
    from staff s
    join businesses b on b.id = s.business_id
    join profiles p on p.id = auth.uid()
    join auth.users u on u.id = auth.uid()
   where s.profile_id is null
     and s.active
     and s.invite_declined_at is null
     and b.status in ('pending', 'approved')
     and p.phone is not null
     and s.phone = p.phone
     and u.phone_confirmed_at is not null
     and normalize_phone(u.phone) = p.phone
   order by b.name_ar, s.name, s.id;
end $$;

create function answer_staff_invite(p_staff_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if p_accept is null then raise exception 'APP:invalid'; end if;
  perform 1 from staff where id = p_staff_id for update;
  if not exists (select 1 from my_staff_invites() i where i.staff_id = p_staff_id) then
    raise exception 'APP:not_found';
  end if;
  if p_accept then
    update staff set profile_id = auth.uid() where id = p_staff_id and profile_id is null;
  else
    update staff set invite_declined_at = now() where id = p_staff_id;
  end if;
end $$;

-- Leaving also declines, so the same row is not offered again straight away.
create function leave_staff(p_staff_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  update staff set profile_id = null, invite_declined_at = now()
   where id = p_staff_id and profile_id = auth.uid();
  if not found then raise exception 'APP:not_found'; end if;
end $$;

create function set_my_photo_visible(p_staff_id uuid, p_visible boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if p_visible is null then raise exception 'APP:invalid'; end if;
  update staff set show_photo = p_visible where id = p_staff_id and profile_id = auth.uid();
  if not found then raise exception 'APP:not_found'; end if;
end $$;

drop function link_staff_account();

revoke all on function _clear_invite_decline() from public, anon, authenticated;
revoke all on function my_staff_invites() from public, anon, authenticated;
revoke all on function answer_staff_invite(uuid, boolean) from public, anon, authenticated;
revoke all on function leave_staff(uuid) from public, anon, authenticated;
revoke all on function set_my_photo_visible(uuid, boolean) from public, anon, authenticated;
grant execute on function my_staff_invites() to anon, authenticated;
grant execute on function answer_staff_invite(uuid, boolean) to anon, authenticated;
grant execute on function leave_staff(uuid) to anon, authenticated;
grant execute on function set_my_photo_visible(uuid, boolean) to anon, authenticated;
