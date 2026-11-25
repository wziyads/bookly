-- Plan 35: a guest's SMS is capped per booker; a service's or staff member's links are saved in one transaction.
--
-- 1. _notify_booking (0043) with one change: before a booking for a guest (not for oneself, not a group, not a pet)
--    queues the guest's SMS, the booker's guest_booked notifications of the last 24 hours are counted (those queued for
--    any of their bookings, cancelled or not). At 3 or more this booking's guest SMS is skipped: guest_booked and the
--    guest's reminder_24h / reminder_2h SMS. Pushes to the booker, the owner and staff, and every other booking, are
--    unchanged. A skipped SMS queues no row, so the count is of the SMS actually queued.
-- 2. set_service_staff / set_staff_services: the owner of the business only (auth_required, forbidden); every id must
--    belong to the same business (invalid), duplicates ignored; the links not listed are deleted and the missing ones
--    inserted in one transaction, so a failure leaves the old links. The table's triggers still run: check_staff_service
--    (same business and section, else invalid) and 0043's guard, which leaves a client's write to a site visit's links
--    undone. The functions run as the database owner, which that guard does not see, so they keep the visit's rule
--    themselves: set_service_staff for a site visit is forbidden (set_site_visits alone sets its staff), and
--    set_staff_services neither inserts nor deletes a visit's link (a visit among the ids is ignored: the editor never
--    sends one, and a client's insert of it was left undone before).
--
-- Written to apply on top of the live schema (0001-0055).

-- A push must never stall the app behind a lock: wait at most 5 seconds for one, then fail (and be retried).
set lock_timeout = '5s';

-- ---------------------------------------------------------------- 1. the guest SMS cap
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
    if new.status = 'cancelled_by_business' and not _group_told(new.group_id, new.id, 'cancelled_by_business') then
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

-- ---------------------------------------------------------------- 2. links saved all or nothing
create function set_service_staff(p_service_id uuid, p_staff_ids uuid[])
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_business uuid;
  v_kind text;
  v_ids uuid[];
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  select business_id, kind into v_business, v_kind from services where id = p_service_id;
  if v_business is null or not is_business_owner(v_business) then raise exception 'APP:forbidden'; end if;
  if v_kind = 'site_visit' then raise exception 'APP:forbidden'; end if;
  if p_staff_ids is null or array_position(p_staff_ids, null) is not null then raise exception 'APP:invalid'; end if;
  select coalesce(array_agg(distinct u.id), '{}') into v_ids from unnest(p_staff_ids) u(id);
  if exists (select 1 from unnest(v_ids) u(id)
              where not exists (select 1 from staff st where st.id = u.id and st.business_id = v_business)) then
    raise exception 'APP:invalid';
  end if;
  delete from staff_services where service_id = p_service_id and staff_id <> all(v_ids);
  insert into staff_services (staff_id, service_id)
  select u.id, p_service_id from unnest(v_ids) u(id) on conflict do nothing;
end $$;

create function set_staff_services(p_staff_id uuid, p_service_ids uuid[])
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_business uuid;
  v_ids uuid[];
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  select business_id into v_business from staff where id = p_staff_id;
  if v_business is null or not is_business_owner(v_business) then raise exception 'APP:forbidden'; end if;
  if p_service_ids is null or array_position(p_service_ids, null) is not null then raise exception 'APP:invalid'; end if;
  select coalesce(array_agg(distinct u.id), '{}') into v_ids from unnest(p_service_ids) u(id);
  if exists (select 1 from unnest(v_ids) u(id)
              where not exists (select 1 from services sv where sv.id = u.id and sv.business_id = v_business)) then
    raise exception 'APP:invalid';
  end if;
  -- A site visit's link is set only by set_site_visits: never dropped or added here.
  delete from staff_services ss
   where ss.staff_id = p_staff_id and ss.service_id <> all(v_ids)
     and not exists (select 1 from services sv where sv.id = ss.service_id and sv.kind = 'site_visit');
  insert into staff_services (staff_id, service_id)
  select p_staff_id, sv.id from services sv where sv.id = any(v_ids) and sv.kind <> 'site_visit'
  on conflict do nothing;
end $$;

-- ---------------------------------------------------------------- privileges
-- _notify_booking is replaced in place and keeps its privileges (stated again); the new functions are for clients
-- (anon only to receive APP:auth_required).
revoke all on function _notify_booking() from public, anon, authenticated;
revoke all on function set_service_staff(uuid, uuid[]) from public, anon, authenticated;
revoke all on function set_staff_services(uuid, uuid[]) from public, anon, authenticated;
grant execute on function set_service_staff(uuid, uuid[]) to anon, authenticated;
grant execute on function set_staff_services(uuid, uuid[]) to anon, authenticated;
