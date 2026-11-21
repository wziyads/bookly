-- Plan 3 final review fixes: photo consent, invites, photo storage limits, and a no-show no longer blocks its time.

-- ---------------------------------------------------------------- photo consent (spec 7.2, anti-goal 2)
-- Once a person is linked, their consent rules: linking resets the flag (they decide), unlinking or leaving removes
-- the photo, and an owner replacing a linked person's photo makes it private until they agree again.
create function _staff_consent() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.profile_id is distinct from old.profile_id then
    new.show_photo := false;
    if old.profile_id is not null and new.profile_id is null then
      new.photo_path := null;
    end if;
  elsif new.photo_path is distinct from old.photo_path
        and old.profile_id is not null and auth.uid() is distinct from old.profile_id then
    new.show_photo := false;
  end if;
  return new;
end $$;
create trigger staff_consent before update on staff
  for each row execute function _staff_consent();

-- ---------------------------------------------------------------- invites
-- Only an approved business can put its name in someone's Profile.
create or replace function my_staff_invites()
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
     and b.status = 'approved'
     and p.phone is not null
     and s.phone = p.phone
     and u.phone_confirmed_at is not null
     and normalize_phone(u.phone) = p.phone
   order by b.name_ar, s.name, s.id;
end $$;

-- A decline is the invited person's; a client's direct write to it is ignored. Runs as the caller (not definer),
-- so the invite functions (security definer) may still set it; named to run before clear_invite_decline.
create function _keep_invite_decline() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') and new.invite_declined_at is distinct from old.invite_declined_at then
    new.invite_declined_at := old.invite_declined_at;
  end if;
  return new;
end $$;
create trigger aa_keep_invite_decline before update on staff
  for each row execute function _keep_invite_decline();

-- ---------------------------------------------------------------- photo storage
update storage.buckets
   set file_size_limit = 5242880, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'photos';

-- A business file is public only while a business_photos row points at it (a failed file removal cannot leak).
create or replace function photo_readable(p_path text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_business uuid := _photo_path_id(p_path, 'business');
  v_staff uuid := _photo_path_id(p_path, 'staff');
begin
  if v_business is not null then
    return coalesce(is_business_owner(v_business), false)
        or (coalesce(is_business_visible(v_business), false)
            and exists (select 1 from business_photos bp where bp.path = p_path and bp.business_id = v_business));
  end if;
  if v_staff is not null then
    return exists (select 1 from staff_public sp where sp.photo_path = p_path)
        or coalesce(is_business_owner(staff_business_id(v_staff)), false)
        or exists (select 1 from staff s where s.id = v_staff and s.profile_id = auth.uid());
  end if;
  return false;
end $$;

-- New files: the writer's own folder, and at most 12 files per business folder or 3 per staff folder.
create function photo_insertable(p_path text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_folder text := split_part(p_path, '/', 1) || '/' || split_part(p_path, '/', 2) || '/';
  v_cap int := case split_part(p_path, '/', 1) when 'business' then 12 when 'staff' then 3 else 0 end;
begin
  if not photo_writable(p_path) then return false; end if;
  return (select count(*) from storage.objects o where o.bucket_id = 'photos' and o.name like v_folder || '%') < v_cap;
end $$;

drop policy photos_insert on storage.objects;
create policy photos_insert on storage.objects for insert
  with check (bucket_id = 'photos' and photo_insertable(name));

-- ---------------------------------------------------------------- a no-show frees its time
-- A no-show's chair can be filled by a walk-in. Turning the no-show back into "completed" over a reused time is refused.
alter table bookings drop constraint bookings_staff_no_overlap;
alter table bookings drop constraint bookings_room_no_overlap;
alter table bookings add constraint bookings_staff_no_overlap exclude using gist (
  staff_id with =, tstzrange(starts_at, busy_until) with &&
) where (status in ('pending_payment', 'confirmed', 'completed'));
alter table bookings add constraint bookings_room_no_overlap exclude using gist (
  room_id with =, tstzrange(starts_at, busy_until) with &&
) where (status in ('pending_payment', 'confirmed', 'completed') and room_id is not null);

create or replace function _free_room(p_section_id uuid, p_start timestamptz, p_busy_until timestamptz)
returns uuid
language sql stable set search_path = public as $$
  select r.id from rooms r
   where r.section_id = p_section_id and r.active
     and not exists (select 1 from bookings k
                      where k.room_id = r.id
                        and k.status in ('pending_payment', 'confirmed', 'completed')
                        and k.starts_at < p_busy_until and k.busy_until > p_start)
   order by r.name, r.id
   limit 1
$$;

create or replace function create_walk_in(
  p_service_id uuid, p_staff_id uuid, p_start timestamptz default now(),
  p_person_name text default '', p_person_phone text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  sv services%rowtype;
  st staff%rowtype;
  v_gender gender;
  v_name text := btrim(coalesce(p_person_name, ''));
  v_phone text := nullif(normalize_phone(translate(p_person_phone, '٠١٢٣٤٥٦٧٨٩', '0123456789')), '');
  v_end timestamptz;
  v_busy timestamptz;
  v_room uuid;
  v_id uuid;
  v_con text;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  select * into sv from services where id = p_service_id;
  if sv.id is null then raise exception 'APP:unavailable'; end if;
  select * into st from staff where id = p_staff_id;
  if not (is_business_owner(sv.business_id)
          or coalesce(st.id is not null and st.business_id = sv.business_id
                      and st.profile_id = v_uid and is_business_staff(sv.business_id), false)) then
    raise exception 'APP:forbidden';
  end if;
  if st.id is null or not sv.active or not st.active or st.business_id <> sv.business_id
     or not exists (select 1 from businesses where id = sv.business_id and status = 'approved') then
    raise exception 'APP:unavailable';
  end if;
  if char_length(v_name) > 80 then raise exception 'APP:too_long'; end if;
  if v_phone is not null and v_phone !~ '^\+9665[0-9]{8}$' then raise exception 'APP:invalid_phone'; end if;
  select gender into v_gender from sections where id = sv.section_id;
  if st.section_id <> sv.section_id then raise exception 'APP:gender_section'; end if;
  if sv.same_gender_staff and st.gender <> v_gender then raise exception 'APP:gender_staff'; end if;
  if not exists (select 1 from staff_services where staff_id = p_staff_id and service_id = p_service_id) then
    raise exception 'APP:staff_cannot';
  end if;

  perform 1 from businesses where id = sv.business_id for update;

  v_end := p_start + make_interval(mins => sv.duration_min);
  v_busy := v_end + make_interval(mins => sv.buffer_min);
  if exists (select 1 from bookings k
              where k.staff_id = p_staff_id
                and k.status in ('pending_payment', 'confirmed', 'completed')
                and k.starts_at < v_busy and k.busy_until > p_start) then
    raise exception 'APP:staff_busy';
  end if;
  if sv.needs_room then
    v_room := _free_room(sv.section_id, p_start, v_busy);
    if v_room is null then raise exception 'APP:no_room'; end if;
  end if;

  begin
    insert into bookings (business_id, section_id, service_id, staff_id, room_id, booked_by, for_self,
                          person_name, person_phone, person_gender, source, starts_at, ends_at, busy_until,
                          price, status)
    values (sv.business_id, sv.section_id, sv.id, p_staff_id, v_room, null, false,
            v_name, v_phone, v_gender, 'walk_in', p_start, v_end, v_busy, sv.price, 'confirmed')
    returning id into v_id;
  exception when exclusion_violation then
    get stacked diagnostics v_con = constraint_name;
    if v_con = 'bookings_room_no_overlap' then raise exception 'APP:no_room'; end if;
    raise exception 'APP:staff_busy';
  end;
  return v_id;
end $$;

create or replace function set_booking_status(p_booking_id uuid, p_status booking_status)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  b bookings%rowtype;
  v_biz businesses%rowtype;
  v_is_booker boolean;
  v_is_manager boolean;
  v_con text;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  select * into b from bookings where id = p_booking_id for update;
  if b.id is null then raise exception 'APP:not_found'; end if;

  v_is_booker := coalesce(b.booked_by = v_uid, false);
  v_is_manager := coalesce(
    is_business_owner(b.business_id)
    or exists (select 1 from staff s
                where s.id = b.staff_id and s.profile_id = v_uid and s.active), false);

  if not (v_is_booker or v_is_manager) then raise exception 'APP:forbidden'; end if;
  if p_status = 'cancelled_by_customer' then
    if not v_is_booker then raise exception 'APP:forbidden'; end if;
  elsif p_status in ('cancelled_by_business', 'completed', 'no_show') then
    if not v_is_manager then raise exception 'APP:forbidden'; end if;
  end if;

  -- a mis-tap between completed and no-show may be corrected for 7 days after the start
  if b.status in ('completed', 'no_show') and p_status in ('completed', 'no_show') and p_status <> b.status then
    if now() > b.starts_at + interval '7 days' then raise exception 'APP:too_late'; end if;
    begin
      update bookings set status = p_status where id = b.id;
    exception when exclusion_violation then
      -- the no-show's time was given to someone else meanwhile
      get stacked diagnostics v_con = constraint_name;
      if v_con = 'bookings_room_no_overlap' then raise exception 'APP:no_room'; end if;
      raise exception 'APP:staff_busy';
    end;
    return;
  end if;

  if b.status <> 'confirmed'
     or p_status not in ('cancelled_by_customer', 'cancelled_by_business', 'completed', 'no_show') then
    raise exception 'APP:invalid_transition';
  end if;

  if p_status = 'cancelled_by_customer' then
    if now() >= b.starts_at then raise exception 'APP:too_late'; end if;
    select * into v_biz from businesses where id = b.business_id;
    update bookings
       set status = p_status, cancelled_at = now(),
           late_cancel = (b.starts_at - now() < make_interval(hours => v_biz.cancel_free_hours))
     where id = b.id;
  elsif p_status = 'cancelled_by_business' then
    update bookings set status = p_status, cancelled_at = now() where id = b.id;
  else
    if now() < b.starts_at then raise exception 'APP:too_early'; end if;
    update bookings set status = p_status where id = b.id;
  end if;
end $$;

revoke all on function _staff_consent() from public, anon, authenticated;
revoke all on function _keep_invite_decline() from public, anon, authenticated;
revoke all on function my_staff_invites() from public, anon, authenticated;
revoke all on function photo_readable(text) from public, anon, authenticated;
revoke all on function photo_insertable(text) from public, anon, authenticated;
revoke all on function _free_room(uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function create_walk_in(uuid, uuid, timestamptz, text, text) from public, anon, authenticated;
revoke all on function set_booking_status(uuid, booking_status) from public, anon, authenticated;
grant execute on function my_staff_invites() to anon, authenticated;
grant execute on function photo_readable(text) to anon, authenticated;
grant execute on function photo_insertable(text) to anon, authenticated;
grant execute on function create_walk_in(uuid, uuid, timestamptz, text, text) to anon, authenticated;
grant execute on function set_booking_status(uuid, booking_status) to anon, authenticated;
