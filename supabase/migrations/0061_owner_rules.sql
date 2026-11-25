-- Three small rules the owner decided (Plan 39; repo audit 2026-11-25, smaller items).
--  1. A staff member (not the owner) who cancels a group booking cancels only the group's people booked with them; the
--     owner still cancels the whole group. The booker is told once per cancel action (not once per group for ever), and a
--     partial cancel says so (_notify_booking, _notif_text).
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

-- 0056's _notify_booking with one change: a business cancel of a group's person is told once per cancel action, not once
-- per group for ever. Other kinds keep _group_told.
create or replace function _notify_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
  v_staff uuid;
  -- the person served, when they have the account; in a group or for a pet, the booker (the phone on the row is theirs)
  v_person uuid := case when new.for_self or new.group_id is not null or new.pet_id is not null then new.booked_by end;
  -- a guest's SMS (the booking's, and its two reminders) is skipped once this booker has had 3 guest bookings in 24 hours
  v_capped boolean := false;
begin
  if new.source <> 'app' then return new; end if; -- walk-ins are at the counter already
  select owner_id into v_owner from businesses where id = new.business_id;
  select profile_id into v_staff from staff where id = new.staff_id;
  if v_staff = v_owner then v_staff := null; end if;

  if tg_op = 'INSERT' then
    if new.status <> 'confirmed' then return new; end if;
    -- A group is one booking: its booker hears of it once (from the first row stored); the business of each person.
    if _group_told(new.group_id, new.id, 'booking_confirmed') then
      perform _queue('new_booking', 'push', v_owner, null, new.id, new.business_id, now());
      perform _queue('new_booking', 'push', v_staff, null, new.id, new.business_id, now());
      return new;
    end if;
    perform _queue('booking_confirmed', 'push', new.booked_by, null, new.id, new.business_id, now());
    if new.for_self or new.group_id is not null or new.pet_id is not null then
      perform _queue('booking_confirmed', 'sms', new.booked_by, new.person_phone, new.id, new.business_id, now());
    else
      select count(*) >= 3 into v_capped from notifications n join bookings b on b.id = n.booking_id
       where n.kind = 'guest_booked' and b.booked_by = new.booked_by and n.created_at > now() - interval '24 hours';
      if not v_capped then
        perform _queue('guest_booked', 'sms', null, new.person_phone, new.id, new.business_id, now());
      end if;
    end if;
    -- Not when the booking is barely more than a day away: it would arrive minutes after the confirmation.
    if new.starts_at > now() + interval '30 hours' then
      perform _queue('reminder_24h', 'push', new.booked_by, null, new.id, new.business_id, new.starts_at - interval '24 hours');
      if not v_capped then
        perform _queue('reminder_24h', 'sms', v_person, new.person_phone, new.id, new.business_id, new.starts_at - interval '24 hours');
      end if;
    end if;
    if new.starts_at - interval '2 hours' > now() then
      perform _queue('reminder_2h', 'push', new.booked_by, null, new.id, new.business_id, new.starts_at - interval '2 hours');
      if not v_capped then
        perform _queue('reminder_2h', 'sms', v_person, new.person_phone, new.id, new.business_id, new.starts_at - interval '2 hours');
      end if;
    end if;
    perform _queue('new_booking', 'push', v_owner, null, new.id, new.business_id, now());
    perform _queue('new_booking', 'push', v_staff, null, new.id, new.business_id, now());
  elsif new.status is distinct from old.status then
    -- One notice per cancel action: not when another person of the group was told in this same transaction (an owner's
    -- cancel of the whole group), while a later, separate cancel (a staff member's, then the owner's) tells again.
    if new.status = 'cancelled_by_business' and not exists (
         select 1 from bookings g join notifications x on x.booking_id = g.id
          where g.group_id = new.group_id and g.id <> new.id and x.kind = 'cancelled_by_business' and x.created_at = now()) then
      perform _queue('cancelled_by_business', 'push', new.booked_by, null, new.id, new.business_id, now());
      perform _queue('cancelled_by_business', 'sms', v_person, new.person_phone, new.id, new.business_id, now());
    elsif new.status = 'cancelled_by_customer' then
      perform _queue('cancelled_by_customer', 'push', v_owner, null, new.id, new.business_id, now());
      perform _queue('cancelled_by_customer', 'push', v_staff, null, new.id, new.business_id, now());
    elsif new.status = 'completed' and not _group_told(new.group_id, new.id, 'review_request')
          and not exists (select 1 from services s where s.id = new.service_id and s.kind = 'site_visit') then
      -- Ask the person who booked for a review once the visit has settled.
      perform _queue('review_request', 'push', new.booked_by, null, new.id, new.business_id, now() + interval '2 hours');
    end if;
  end if;
  return new;
exception when others then
  -- A notification must never undo the booking or the cancellation itself.
  raise warning 'notify_booking %: %', new.id, sqlerrm;
  return new;
end $$;

-- 0053's _notif_text with one change: a group's cancelled_by_business notice, when people of the group are still booked,
-- says part of the booking was cancelled ("n of total") and that the rest stands. Every other text is unchanged.
create or replace function _notif_text(p_id uuid, p_now timestamptz) returns table (title text, body text, open text)
language plpgsql stable security definer set search_path = public as $$
declare
  n notifications%rowtype;
  k bookings%rowtype;
  b businesses%rowtype;
  loc text := 'ar';
  en boolean;
  svc text;
  biz text;
  w text;
  who text;
  cnt int;
  first_at timestamptz;
  pr pet_records%rowtype;
  pt pets%rowtype;
  vk venue_bookings%rowtype;
  visit boolean;
  rest int := 0;
  total int := 0;
begin
  select * into n from notifications where id = p_id;
  if not found then return; end if;
  if n.user_id is not null then select coalesce(p.locale, 'ar') into loc from profiles p where p.id = n.user_id; end if;
  loc := coalesce(loc, 'ar');
  en := loc = 'en';

  -- A venue booking: the session in place of the service; only while what it says is still true.
  if n.venue_booking_id is not null then
    select * into vk from venue_bookings where id = n.venue_booking_id;
    if not found then return; end if;
    select * into b from businesses where id = vk.business_id;
    -- An SMS names the business by its Arabic name, locked after approval; the English one is not locked (it could carry
    -- the business's own words to the customer's phone).
    biz := case when en and n.channel <> 'sms' and coalesce(b.name_en, '') <> '' then b.name_en else b.name_ar end;
    -- The name the session was booked under, not its current one.
    svc := case when en and coalesce(vk.session_name_en, '') <> '' then vk.session_name_en else vk.session_name_ar end;
    -- The SMS leaves the session name out: it is free text the owner writes (and may rename after booking), and must not
    -- carry a link, a number or a message to the customer's phone under the Bookly sender. The push keeps it.
    if n.channel = 'sms' then svc := null; end if;
    w := _notif_when(vk.starts_at, loc, p_now);
    if n.kind = 'booking_confirmed' then
      if vk.status <> 'confirmed' or vk.starts_at <= p_now then return; end if;
      return query select
        case when en then 'Booking confirmed' else 'تم تأكيد حجزك' end,
        case when en then 'Booking confirmed' || coalesce(': ' || svc, '') || ' at ' || biz || ', ' || w || '.'
             else 'تم تأكيد حجزك' || coalesce(': ' || svc, '') || ' لدى ' || biz || '، ' || w || '.' end,
        '/venue-booking/' || vk.id;
    elsif n.kind = 'reminder_24h' then
      if vk.status <> 'confirmed' or vk.starts_at <= p_now or vk.starts_at > p_now + interval '26 hours' then return; end if;
      return query select
        case when en then 'Booking reminder' else 'تذكير بحجزك' end,
        case when en then 'Reminder: your booking is ' || w || ' at ' || biz || coalesce(' (' || svc || ')', '') || '.'
             else 'تذكير: حجزك ' || w || ' لدى ' || biz || coalesce(' (' || svc || ')', '') || '.' end,
        '/venue-booking/' || vk.id;
    elsif n.kind = 'cancelled_by_business' then
      if vk.status <> 'cancelled_by_business' then return; end if;
      return query select
        case when en then 'Booking cancelled' else 'أُلغي حجزك' end,
        case when en then biz || ' cancelled your booking ' || w || coalesce(' (' || svc || ')', '') || '. Sorry about that.'
             else 'أُلغي حجزك لدى ' || biz || ' ' || w || coalesce(' (' || svc || ')', '') || '. نعتذر عن ذلك.' end,
        '/venue-booking/' || vk.id;
    elsif n.kind = 'new_booking' then
      if vk.status <> 'confirmed' then return; end if;
      return query select
        case when en then 'New booking' else 'حجز جديد' end,
        case when en then vk.person_name || ': ' || svc || ', ' || w || '.'
             else vk.person_name || ': ' || svc || '، ' || w || '.' end,
        '/biz/venue-booking/' || vk.id;
    elsif n.kind = 'cancelled_by_customer' then
      if vk.status <> 'cancelled_by_customer' then return; end if;
      return query select
        case when en then 'Booking cancelled' else 'أُلغي حجز' end,
        case when en then 'Booking cancelled: ' || vk.person_name || ', ' || svc || ', ' || w || '.'
             else 'أُلغي حجز ' || vk.person_name || ': ' || svc || '، ' || w || '.' end,
        '/biz/venue-booking/' || vk.id;
    end if;
    return;
  end if;

  if n.booking_id is not null then
    select * into k from bookings where id = n.booking_id;
    if not found then return; end if;
    select * into b from businesses where id = k.business_id;
    select case when en and coalesce(s.name_en, '') <> '' then s.name_en else s.name_ar end, s.kind = 'site_visit'
      into svc, visit from services s where s.id = k.service_id;
    -- The SMS leaves the service name out: it is free text the business writes (and may rename at any time), and must
    -- not carry a link, a number or a message to the customer's phone under the Bookly sender. The push keeps it; a
    -- group's own words ("group of 3") are Bookly's and stay.
    if n.channel = 'sms' then svc := null; end if;
    -- A site visit is named in Bookly's own words, in the SMS too (never the row's name).
    if visit then svc := case when en then 'Site visit' else 'زيارة معاينة' end; end if;
    w := _notif_when(k.starts_at, loc, p_now);
    -- A group is one booking for its booker: "group of 3" in place of the service, at the group's first start (its people
    -- in this row's state: everyone, unless one had started before the business cancelled the rest).
    if k.group_id is not null and n.kind in ('booking_confirmed', 'reminder_24h', 'reminder_2h', 'cancelled_by_business') then
      select count(*)::int, min(g.starts_at) into cnt, first_at from bookings g
       where g.group_id = k.group_id and g.status = k.status;
      svc := case when en then 'group of ' || cnt else 'مجموعة، ' || translate(cnt::text, '0123456789', '٠١٢٣٤٥٦٧٨٩') end;
      w := _notif_when(first_at, loc, p_now);
      -- A group cancelled in part (a staff member's own people): people of it still to come (confirmed, not yet started).
      if n.kind = 'cancelled_by_business' then
        select count(*) filter (where g.status = 'confirmed' and g.starts_at > p_now)::int, count(*)::int into rest, total from bookings g
         where g.group_id = k.group_id;
      end if;
    end if;
  elsif n.business_id is not null then
    select * into b from businesses where id = n.business_id;
    if not found then return; end if;
  end if;
  -- An SMS names the business by its Arabic name, locked after approval (the English one is not locked).
  biz := case when en and n.channel <> 'sms' and coalesce(b.name_en, '') <> '' then b.name_en else b.name_ar end;

  if n.kind = 'booking_confirmed' then
    if k.status <> 'confirmed' or k.starts_at <= p_now then return; end if;
    return query select
      case when en then 'Booking confirmed' else 'تم تأكيد حجزك' end,
      case when en then 'Booking confirmed' || coalesce(': ' || svc, '') || ' at ' || biz || ', ' || w || '.'
           else 'تم تأكيد حجزك' || coalesce(': ' || svc, '') || ' لدى ' || biz || '، ' || w || '.' end,
      '/booking/' || k.id;
  elsif n.kind = 'guest_booked' then
    if k.status <> 'confirmed' or k.starts_at <= p_now then return; end if;
    -- The booker's name goes to someone else's phone: letters and spaces only, at most 30, so it cannot carry a
    -- link, a number or a message.
    select nullif(left(btrim(regexp_replace(regexp_replace(p.full_name, '[^A-Za-z ء-يٱ-ۓ]', '', 'g'), '\s+', ' ', 'g')), 30), '')
      into who from profiles p where p.id = k.booked_by;
    who := nullif(btrim(who), '');
    return query select
      case when en then 'Appointment booked for you' else 'حُجز لك موعد' end,
      case when en then case when svc is null then coalesce(who || ' booked an appointment for you', 'An appointment was booked for you')
                             else coalesce(who || ' booked you: ', 'Booked for you: ') || svc end || ' at ' || biz || ', ' || w || '.'
           else coalesce('حجز لك ' || who || ' موعدًا', 'حُجز لك موعد') || coalesce(': ' || svc, '') || ' لدى ' || biz || '، ' || w || '.' end,
      '/booking/' || k.id;
  elsif n.kind in ('reminder_24h', 'reminder_2h') then
    -- Only while the booking still stands, starts later, and has not been moved further away.
    if k.status <> 'confirmed' or k.starts_at <= p_now
       or k.starts_at > p_now + (case when n.kind = 'reminder_24h' then interval '26 hours' else interval '3 hours' end) then
      return;
    end if;
    return query select
      case when en then 'Appointment reminder' else 'تذكير بموعدك' end,
      case when en then 'Reminder: your appointment is ' || w || ' at ' || biz || coalesce(' (' || svc || ')', '') || '.'
           else 'تذكير: موعدك ' || w || ' لدى ' || biz || coalesce(' (' || svc || ')', '') || '.' end,
      '/booking/' || k.id;
  elsif n.kind = 'cancelled_by_business' then
    if k.status <> 'cancelled_by_business' then return; end if;
    if rest > 0 then
      return query select
        case when en then 'Booking cancelled' else 'أُلغي حجزك' end,
        case when en then biz || ' cancelled part of your booking ' || w || ' (' || cnt || ' of ' || total
                          || '). The rest of your group is still booked. Sorry about that.'
             else 'أُلغي جزء من حجزك لدى ' || biz || ' ' || w || ' (' || translate(cnt::text, '0123456789', '٠١٢٣٤٥٦٧٨٩')
                  || ' من ' || translate(total::text, '0123456789', '٠١٢٣٤٥٦٧٨٩')
                  || '). باقي المجموعة ما زال محجوزًا. نعتذر عن ذلك.' end,
        '/booking/' || k.id;
      return;
    end if;
    return query select
      case when en then 'Booking cancelled' else 'أُلغي حجزك' end,
      case when en then biz || ' cancelled your booking ' || w || coalesce(' (' || svc || ')', '') || '. Sorry about that.'
           else 'أُلغي حجزك لدى ' || biz || ' ' || w || coalesce(' (' || svc || ')', '') || '. نعتذر عن ذلك.' end,
      '/booking/' || k.id;
  elsif n.kind = 'new_booking' then
    if k.status <> 'confirmed' then return; end if;
    return query select
      case when en then 'New booking' else 'حجز جديد' end,
      case when en then k.person_name || ': ' || svc || ', ' || w || '.' else k.person_name || ': ' || svc || '، ' || w || '.' end,
      '/biz/booking/' || k.id;
  elsif n.kind = 'cancelled_by_customer' then
    if k.status <> 'cancelled_by_customer' then return; end if;
    return query select
      case when en then 'Booking cancelled' else 'أُلغي حجز' end,
      case when en then 'Booking cancelled: ' || k.person_name || ', ' || svc || ', ' || w || '.'
           else 'أُلغي حجز ' || k.person_name || ': ' || svc || '، ' || w || '.' end,
      '/biz/booking/' || k.id;
  elsif n.kind = 'review_request' then
    -- Nothing to ask once the 30-day review window has closed, or for a business that is not approved (suspended).
    if k.status <> 'completed' or k.ends_at < p_now - interval '30 days' or b.status <> 'approved'
       or exists (select 1 from reviews r join bookings g on g.id = r.booking_id
                   where g.id = k.id or g.group_id = k.group_id) then return; end if;
    return query select
      case when en then 'Rate your visit' else 'قيّم زيارتك' end,
      case when en then 'How was your visit to ' || biz || '? Share your rating.'
           else 'كيف كانت زيارتك لدى ' || biz || '؟ شاركنا تقييمك.' end,
      '/booking/' || k.id;
  elsif n.kind = 'daily_agenda' then
    -- "today" is only true on that day; a late delivery is skipped.
    if (n.data ->> 'day') is distinct from ((p_now at time zone 'Asia/Riyadh')::date)::text then return; end if;
    cnt := coalesce((n.data ->> 'count')::int, 0);
    return query select
      case when en then 'Today''s appointments' else 'مواعيد اليوم' end,
      case when en then 'You have ' || cnt || case when cnt = 1 then ' appointment' else ' appointments' end || ' today at ' || biz || '.'
           else 'لديك ' || _ar_appointments(cnt) || ' اليوم في ' || biz || '.' end,
      '/calendar'::text;
  elsif n.kind in ('business_approved', 'business_rejected', 'business_suspended') then
    if b.status::text <> substr(n.kind::text, 10) then return; end if; -- decided otherwise since
    return query select
      case n.kind when 'business_approved' then case when en then 'Your business is approved' else 'اعتُمدت منشأتك' end
                  when 'business_rejected' then case when en then 'Your business was not approved' else 'لم تُعتمد منشأتك' end
                  else case when en then 'Your business is suspended' else 'أُوقفت منشأتك مؤقتًا' end end,
      case n.kind when 'business_approved' then case when en then biz || ' is approved and now visible to customers.'
                                                     else 'تم اعتماد ' || biz || '، ويمكن للعملاء الآن الحجز لديك.' end
                  when 'business_rejected' then case when en then biz || ' was not approved. Reason: ' || coalesce(n.data ->> 'note', '')
                                                     else 'لم يتم اعتماد ' || biz || '. السبب: ' || coalesce(n.data ->> 'note', '') end
                  else case when en then biz || ' is suspended and hidden from customers. Reason: ' || coalesce(n.data ->> 'note', '')
                            else 'تم إيقاف ' || biz || ' مؤقتًا عن الظهور للعملاء. السبب: ' || coalesce(n.data ->> 'note', '') end end,
      '/profile'::text;
  elsif n.kind = 'business_pending' then
    -- Only while it still waits (another admin may have decided since) and the recipient is still an admin.
    if b.status is distinct from 'pending'
       or not exists (select 1 from profiles p where p.id = n.user_id and p.is_admin) then return; end if;
    return query select
      case when en then 'A business is waiting for review' else 'منشأة بانتظار المراجعة' end,
      case when n.data -> 'resubmitted' = 'true'::jsonb
           then case when en then biz || ' resubmitted its details for review.' else 'أعادت منشأة ' || biz || ' إرسال بياناتها للمراجعة.' end
           else case when en then biz || ' registered and is waiting for your decision.' else 'سُجّلت منشأة ' || biz || ' وتنتظر قرارك.' end end,
      '/admin/business/' || b.id;
  elsif n.kind in ('pet_due_7d', 'pet_due_today') then
    -- Only while the record and its pet stand (the pet still the recipient's), the due date is the one queued, the day
    -- in Riyadh is the stage's (7 days before it, or the day itself), and no later record has replaced it.
    select * into pr from pet_records where id = n.pet_record_id;
    if not found then return; end if;
    select * into pt from pets where id = pr.pet_id;
    if not found or pt.owner_id is distinct from n.user_id then return; end if;
    if pr.next_due is distinct from (n.data ->> 'due')::date
       or pr.next_due - (p_now at time zone 'Asia/Riyadh')::date <> (case when n.kind = 'pet_due_7d' then 7 else 0 end)
       or _pet_record_superseded(pr.id) then
      return;
    end if;
    return query select
      case pr.kind when 'vaccine' then case when en then 'Vaccine reminder' else 'تذكير بموعد تطعيم' end
                   when 'checkup' then case when en then 'Check-up reminder' else 'تذكير بموعد فحص' end
                   else case when en then 'Treatment reminder' else 'تذكير بموعد علاج' end end,
      -- The SMS names only the kind and the pet: a record's name is free text a clinic writes, and must not carry a
      -- link, a number or a message to the customer's phone under the Bookly sender.
      case when n.channel = 'sms'
           then case when en then (case pr.kind when 'vaccine' then 'Vaccine' when 'checkup' then 'Check-up' else 'Treatment' end)
                                  || ' for ' || pt.name
                                  || (case when n.kind = 'pet_due_7d' then ' is due in 7 days' else ' is due today' end)
                     else 'موعد ' || (case pr.kind when 'vaccine' then 'تطعيم' when 'checkup' then 'فحص' else 'علاج' end)
                                  || ' ' || pt.name || (case when n.kind = 'pet_due_7d' then ' بعد ٧ أيام' else ' اليوم' end) end
           when n.kind = 'pet_due_7d'
           then case when en then pr.name || ' for ' || pt.name || ' is due in 7 days'
                     else 'موعد ' || pr.name || ' لـ' || pt.name || ' بعد ٧ أيام' end
           else case when en then pr.name || ' for ' || pt.name || ' is due today'
                     else 'موعد ' || pr.name || ' لـ' || pt.name || ' اليوم' end end,
      '/pet/' || pt.id;
  end if;
end $$;
