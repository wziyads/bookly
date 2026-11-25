-- Three small rules the owner decided (Plan 39; repo audit 2026-11-25, smaller items).
--  1. A staff member (not the owner) who cancels a group booking cancels only the group's people booked with them; the
--     owner still cancels the whole group. Notifications are unchanged: the trigger tells the booker once per group.
--  2. A no_show frees its time for app bookings too, as it already did for walk-ins: _slot_check no longer counts it busy.
--     The exclusion constraints on bookings (0033) already cover only pending_payment/confirmed/completed, so they need no
--     change: a no-show never blocked an insert, and turning one back into completed still fails with staff_busy / no_room
--     when the time was given away meanwhile (set_booking_status, 0042).
--  3. A never-approved (pending or rejected) business's owner can delete their account although a package was recorded for
--     it: its packages are removed before the business, so the services' in-use guard (0032) no longer refuses.
set lock_timeout = '5s';

-- 0047's _slot_check with one change: no_show is not a busy status for the staff member or the room.
create or replace function _slot_check(p_service_id uuid, p_staff_id uuid, p_start timestamptz, p_person_gender gender,
                            p_at_home boolean default false)
returns text
language plpgsql stable set search_path = public as $$
declare
  sv services%rowtype;
  st staff%rowtype;
  b businesses%rowtype;
  v_sec_gender gender;
  v_end timestamptz;
  v_busy timestamptz;
  v_day date;
  v_home boolean := coalesce(p_at_home, false);
  v_travel interval := interval '0';
  v_from timestamptz;
begin
  select * into sv from services where id = p_service_id;
  select * into st from staff where id = p_staff_id;
  select * into b from businesses where id = sv.business_id;
  if sv.id is null or st.id is null or b.id is null
     or not sv.active or not st.active or b.status <> 'approved'
     or st.business_id <> sv.business_id then
    return 'unavailable';
  end if;
  if v_home then
    if not (b.home_visits and sv.home_visit) then return 'home_unavailable'; end if;
    if b.lat is null or b.lng is null then return 'no_location'; end if;
    v_travel := make_interval(mins => b.home_travel_min);
  end if;
  v_from := p_start - v_travel;
  if not exists (select 1 from staff_services where staff_id = p_staff_id and service_id = p_service_id) then
    return 'staff_cannot';
  end if;
  if b.category_slug <> 'pet_clinic' and sv.kind <> 'site_visit' then
    if p_person_gender is null then return 'gender_required'; end if;
    select gender into v_sec_gender from sections where id = sv.section_id;
    if p_person_gender <> v_sec_gender then return 'gender_section'; end if;
    if sv.same_gender_staff and st.gender <> p_person_gender then return 'gender_staff'; end if;
  end if;
  if v_from < now() + make_interval(mins => b.min_notice_min) then return 'too_soon'; end if;
  v_day := (p_start at time zone 'Asia/Riyadh')::date;
  if v_day > (now() at time zone 'Asia/Riyadh')::date + b.max_days_ahead then return 'too_far'; end if;
  v_end := _booking_end(p_service_id, p_start);
  if v_end is null then return 'prayer'; end if;
  v_busy := v_end + make_interval(mins => sv.buffer_min) + v_travel;
  if sv.kind = 'site_visit' and _venue_unavailable(sv.business_id, p_start, v_end) then return 'venue_busy'; end if;
  if not exists (
    select 1 from (select * from _staff_shifts(p_staff_id, v_day)
                   union all select * from _staff_shifts(p_staff_id, v_day - 1)) sh
     where sh.shift_start <= v_from and sh.shift_end >= v_busy) then
    return 'not_on_shift';
  end if;
  if exists (select 1 from time_off t
              where t.business_id = sv.business_id and (t.staff_id is null or t.staff_id = p_staff_id)
                and t.starts_at < v_busy and t.ends_at > v_from) then
    return 'time_off';
  end if;
  if exists (select 1 from bookings k
              where k.staff_id = p_staff_id
                and k.status in ('pending_payment', 'confirmed', 'completed')
                and k.busy_from < v_busy and k.busy_until > v_from) then
    return 'staff_busy';
  end if;
  if sv.needs_room and not v_home and not exists (
    select 1 from rooms r
     where r.section_id = sv.section_id and r.active
       and not exists (select 1 from bookings k
                        where k.room_id = r.id
                          and k.status in ('pending_payment', 'confirmed', 'completed')
                          and k.busy_from < v_busy and k.busy_until > p_start)) then
    return 'no_room';
  end if;
  return null;
end $$;

-- 0043's set_booking_status with one change: a staff member's business cancel of a group booking reaches only the group's
-- rows of their own (staff_id); the owner's reaches every person still to come.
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
  v_group uuid;
  v_first timestamptz;
  v_owner boolean;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  -- A group's people change together: its row is locked before the booking's, so two calls on one group queue.
  select group_id into v_group from bookings where id = p_booking_id;
  if v_group is not null then perform 1 from booking_groups where id = v_group for update; end if;
  select * into b from bookings where id = p_booking_id for update;
  if b.id is null then raise exception 'APP:not_found'; end if;

  v_is_booker := coalesce(b.booked_by = v_uid, false);
  v_owner := coalesce(is_business_owner(b.business_id), false);
  v_is_manager := coalesce(
    v_owner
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
    -- A home visit counts from when the staff member leaves (busy_from); a visit in the shop from its start.
    if now() >= (case when b.at_home then b.busy_from else b.starts_at end) then raise exception 'APP:too_late'; end if;
    select * into v_biz from businesses where id = b.business_id;
    -- A group is one booking: every person still to come is cancelled, and the free window counts from its first start
    -- (for home visits, its first departure).
    v_first := coalesce((select min(case when g.at_home then g.busy_from else g.starts_at end)
                           from bookings g where g.group_id = b.group_id),
                        case when b.at_home then b.busy_from else b.starts_at end);
    update bookings
       set status = p_status, cancelled_at = now(),
           late_cancel = (v_first - now() < make_interval(hours => v_biz.cancel_free_hours)
                          and not exists (select 1 from services v where v.id = b.service_id and v.kind = 'site_visit'))
     where id = b.id or (group_id = b.group_id and status = 'confirmed' and starts_at > now());
  elsif p_status = 'cancelled_by_business' then
    -- Not once an app booking has ended: there is nothing left to cancel (it is completed or a no-show), and the customer
    -- would be told of it. A walk-in entered by mistake can still be removed: no customer is told of a walk-in.
    if b.source = 'app' and now() >= b.ends_at then raise exception 'APP:too_late'; end if;
    -- The owner cancels the whole group; a staff member cancels only the group's people booked with them.
    update bookings set status = p_status, cancelled_at = now()
     where id = b.id
        or (group_id = b.group_id and status = 'confirmed' and starts_at > now() and (v_owner or staff_id = b.staff_id));
  else
    if now() < b.starts_at then raise exception 'APP:too_early'; end if;
    update bookings set status = p_status where id = b.id;
  end if;
end $$;

-- 0041's delete_my_account with one change: the packages of the owner's businesses are deleted before the businesses.
create or replace function delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  -- A listed business, or one with any booking, cannot be left without an owner: the team closes or hands it over.
  -- A registration still waiting or rejected, never booked, goes with the account.
  if exists (select 1 from businesses b
              where b.owner_id = v_uid
                and (b.status not in ('pending', 'rejected') or exists (select 1 from bookings k where k.business_id = b.id)
                     or exists (select 1 from venue_bookings v where v.business_id = b.id))) then
    raise exception 'APP:owns_business';
  end if;
  select phone into v_phone from profiles where id = v_uid;

  -- Upcoming bookings they made are cancelled as by the customer (the business is told by the notification trigger).
  update bookings set status = 'cancelled_by_customer', cancelled_at = now()
   where booked_by = v_uid and status in ('confirmed', 'pending_payment') and starts_at > now();
  -- Home-visit locations go with the person: on every booking they made (the location came from their device), and
  -- on the past bookings that carry their number. An upcoming visit someone else booked for them keeps its address.
  update bookings set home_lat = null, home_lng = null, home_address = null
   where booked_by = v_uid
      or (v_phone is not null and person_phone = v_phone and starts_at <= now());
  -- The business keeps that an appointment happened, not who it was for: their own bookings, and past bookings that
  -- carry their number whoever made them (a walk-in, a relative). Upcoming bookings others made for them stand.
  update bookings set person_name = 'عميل محذوف', person_phone = null, notes = ''
   where ((booked_by = v_uid and for_self)
      or (v_phone is not null and person_phone = v_phone and starts_at <= now()))
     and pet_id is null
     and not (booked_by = v_uid and exists (select 1 from businesses b where b.id = bookings.business_id and b.category_slug = 'pet_clinic'));
  -- A group's guests carry the booker's number, not their own: it goes with the booker.
  update bookings set person_phone = null where booked_by = v_uid and group_id is not null and not for_self;
  -- A pet's bookings keep the pet's name only: the booker's number and notes go with the booker. At a pet clinic every
  -- booking they made is for a pet, also once the pet itself was deleted (its link is gone then).
  update bookings set person_phone = null, notes = ''
   where booked_by = v_uid
     and (pet_id is not null
          or exists (select 1 from businesses b where b.id = bookings.business_id and b.category_slug = 'pet_clinic'));
  -- Bookings made for a guest keep the guest's details (the guest's data and the business's record).
  update bookings set booked_by = null where booked_by = v_uid;
  -- Venue bookings are in the booker's own name and number: upcoming ones are cancelled as by the customer (the venue is
  -- told by the notification trigger; the sections are freed), and the venue keeps that each event happened, not who
  -- booked it: every one they made, and past ones that carry their number.
  update venue_bookings set status = 'cancelled_by_customer', cancelled_at = now()
   where booked_by = v_uid and status in ('confirmed', 'pending_payment') and starts_at > now();
  update venue_bookings set person_name = 'عميل محذوف', person_phone = null, notes = ''
   where booked_by = v_uid or (v_phone is not null and person_phone = v_phone and starts_at <= now());
  update venue_bookings set booked_by = null where booked_by = v_uid;
  -- Businesses' private notes about this person.
  if v_phone is not null then delete from client_notes where phone = v_phone; end if;
  -- Packages bought in the shop stay as the business's record, without the person.
  if v_phone is not null then update packages set phone = null, person_name = 'عميل محذوف' where phone = v_phone; end if;

  -- A linked staff entry stays with the business, unlinked, without their photo or number; invitations to their
  -- number lose it too.
  insert into storage_cleanup (path)
  select s.photo_path from staff s where s.profile_id = v_uid and s.photo_path is not null
  on conflict (path) do nothing;
  update staff set profile_id = null, show_photo = false, photo_path = null, phone = null where profile_id = v_uid;
  if v_phone is not null then update staff set phone = null where phone = v_phone; end if;

  -- Their unbooked registrations (checked above) and everything under them; photo files are queued for removal.
  insert into storage_cleanup (path)
  select p.path from business_photos p join businesses b on b.id = p.business_id where b.owner_id = v_uid
  union
  select s.photo_path from staff s join businesses b on b.id = s.business_id where b.owner_id = v_uid and s.photo_path is not null
  on conflict (path) do nothing;
  -- A package recorded for a business that was never approved goes with it (the services under it refuse to go while a
  -- package refers to them); an approved or suspended business never reaches here.
  delete from packages where business_id in (select id from businesses where owner_id = v_uid);
  delete from businesses where owner_id = v_uid;

  -- Their pets; each pet's photo is queued by its delete, and anything else left in their folder here.
  insert into storage_cleanup (bucket, path)
  select 'pets', o.name from storage.objects o where o.bucket_id = 'pets' and o.name like v_uid::text || '/%'
  on conflict (path) do nothing;
  delete from pets where owner_id = v_uid;

  -- The sign-in account; the profile, device tokens and the person's notifications go with it.
  delete from auth.users where id = v_uid;
end $$;
