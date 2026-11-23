-- Plan 3, Task 1: rules the owner's editors rely on.

-- 1. Business guard: CR and phone checked and stored plain; fields that need review are locked after approval.
--    Arabic-Indic digits are accepted (the app converts too; the database must agree with the demo backend).
create or replace function _guard_business() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.cr_number is distinct from old.cr_number then
    new.cr_number := regexp_replace(translate(coalesce(new.cr_number, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '\s', '', 'g');
    if new.cr_number !~ '^[0-9]{10}$' then raise exception 'APP:bad_cr'; end if;
  end if;
  if tg_op = 'INSERT' or new.phone is distinct from old.phone then
    new.phone := nullif(normalize_phone(translate(new.phone, '٠١٢٣٤٥٦٧٨٩', '0123456789')), '');
    if new.phone is not null and new.phone !~ '^\+9665[0-9]{8}$' then raise exception 'APP:invalid_phone'; end if;
  end if;

  if auth.uid() is null or is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.owner_id := auth.uid();
  elsif new.status is distinct from old.status
     or new.owner_id is distinct from old.owner_id
     or new.serves is distinct from old.serves then
    raise exception 'APP:forbidden';
  elsif old.status = 'approved'
     and (new.name_ar is distinct from old.name_ar
          or new.cr_number is distinct from old.cr_number
          or new.category_slug is distinct from old.category_slug
          or new.city_id is distinct from old.city_id) then
    raise exception 'APP:forbidden';
  end if;
  return new;
end $$;

-- 2. Spa treatments always need staff of the client's gender (spec 7.1).
create function _spa_same_gender() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select category_slug from businesses where id = new.business_id) = 'spa' then
    new.same_gender_staff := true;
  end if;
  return new;
end $$;
create trigger spa_same_gender before insert or update on services
  for each row execute function _spa_same_gender();

-- 3. Rows that bookings point at are deactivated, never deleted (past bookings keep their names).
create index if not exists bookings_service_idx on bookings (service_id);
create index if not exists bookings_room_idx on bookings (room_id) where room_id is not null;

create function _refuse_delete_if_booked() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (tg_table_name = 'staff' and exists (select 1 from bookings where staff_id = old.id))
     or (tg_table_name = 'services' and exists (select 1 from bookings where service_id = old.id))
     or (tg_table_name = 'rooms' and exists (select 1 from bookings where room_id = old.id)) then
    raise exception 'APP:in_use';
  end if;
  return old;
end $$;
create trigger refuse_delete_if_booked before delete on staff
  for each row execute function _refuse_delete_if_booked();
create trigger refuse_delete_if_booked before delete on services
  for each row execute function _refuse_delete_if_booked();
create trigger refuse_delete_if_booked before delete on rooms
  for each row execute function _refuse_delete_if_booked();

-- 4. Photo consent: once a staff row is linked, only that person may make the photo public.
create function _guard_staff_photo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not coalesce(is_admin(), false)
     and new.show_photo and not old.show_photo
     and old.profile_id is not null and auth.uid() is distinct from old.profile_id then
    raise exception 'APP:photo_consent';
  end if;
  return new;
end $$;
create trigger guard_staff_photo before update on staff
  for each row execute function _guard_staff_photo();

-- 5. Linked staff see business-wide closures and their own time off, not colleagues' reasons.
drop policy time_off_read on time_off;
create policy time_off_read on time_off for select using (
  is_business_owner(business_id)
  or is_admin()
  or (is_business_staff(business_id)
      and (staff_id is null
           or exists (select 1 from staff s
                       where s.id = time_off.staff_id and s.profile_id = auth.uid() and s.active))));

-- 6. One staff member's shifts for one schedule, replaced in a single call.
create function set_staff_shifts(p_staff_id uuid, p_schedule schedule_kind, p_shifts jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_biz uuid;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  select business_id into v_biz from staff where id = p_staff_id;
  if v_biz is null or not coalesce(is_business_owner(v_biz), false) then raise exception 'APP:forbidden'; end if;
  if p_schedule is null or p_shifts is null or jsonb_typeof(p_shifts) <> 'array' then
    raise exception 'APP:invalid';
  end if;
  if exists (select 1 from jsonb_array_elements(p_shifts) e
              where jsonb_typeof(e) <> 'object'
                 or coalesce(e ->> 'weekday', '') !~ '^[0-6]$'
                 or coalesce(e ->> 'start', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
                 or coalesce(e ->> 'end', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
                 or e ->> 'start' = e ->> 'end') then
    raise exception 'APP:invalid';
  end if;
  -- minutes from midnight; a shift that ends before it starts runs to 24:00 for this check
  if exists (
    with x as (
      select row_number() over () as i, (e ->> 'weekday')::int as wd,
             extract(epoch from (e ->> 'start')::time) / 60 as s,
             case when (e ->> 'end')::time < (e ->> 'start')::time then 1440
                  else extract(epoch from (e ->> 'end')::time) / 60 end as f
        from jsonb_array_elements(p_shifts) e)
    select 1 from x a join x b on a.wd = b.wd and a.i < b.i and a.s < b.f and b.s < a.f) then
    raise exception 'APP:shift_overlap';
  end if;

  delete from shifts where staff_id = p_staff_id and schedule = p_schedule;
  insert into shifts (staff_id, schedule, weekday, start_time, end_time)
  select p_staff_id, p_schedule, (e ->> 'weekday')::int, (e ->> 'start')::time, (e ->> 'end')::time
    from jsonb_array_elements(p_shifts) e;
end $$;

revoke all on function _spa_same_gender() from public, anon, authenticated;
revoke all on function _refuse_delete_if_booked() from public, anon, authenticated;
revoke all on function _guard_staff_photo() from public, anon, authenticated;
revoke all on function set_staff_shifts(uuid, schedule_kind, jsonb) from public, anon, authenticated;
grant execute on function set_staff_shifts(uuid, schedule_kind, jsonb) to anon, authenticated;
