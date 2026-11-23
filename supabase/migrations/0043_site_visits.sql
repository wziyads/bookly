-- Plan 19 (wave 3b): venue site visits (spec §7 venues "an optional site visit, booked as a slot, before the session
-- booking"; §8.3 slot rules; §8.4 mode 1; §8.9). A visit is a booking of a hidden, free service «زيارة معاينة» / "Site
-- visit" that the venue's owner switches on, so it brings the slot engine with it: the staff's hours and split shifts,
-- prayer blocking, Ramadan hours, closures, minimum notice and the booking window, staff time (and its exclusion
-- constraint), booking_limit and person_busy, cancellation, notifications and the business calendar. Only what differs
-- from an ordinary service is new.
--
-- Rulings (the builder's, within the plan):
--   * The marker is services.kind, 'service' (the default) or 'site_visit'. A visit is free and never a home visit (a
--     check, whatever writes it), and a section has at most one (a unique index).
--   * Only set_site_visits (the venue's owner) creates, edits, switches and links a visit. Clients write services and
--     staff_services under the owner's policies, so two triggers close the visit's rows to them: creating, marking,
--     changing or deleting a visit is forbidden; a plain insert or delete of a visit's staff link is left undone without
--     an error (the staff editor replaces a staff member's links wholesale, and must neither drop nor need to resend
--     them). The function itself runs as the database owner, which the triggers tell apart by current_user, as 0024 does.
--   * set_site_visits(p_business_id, p_on, p_minutes, p_staff_ids): on with 30, 45 or 60 minutes (invalid) and at least
--     one (staff_required) distinct active staff member of this venue (invalid) makes or keeps one visit per section,
--     linked to the chosen staff of that section (staff belong to one section, as for every service); a section's visit
--     is offered (active) only while someone there receives visitors. Off makes every visit inactive and keeps the rows,
--     the links and every visit booked; on again reactivates the same rows.
--   * A visit is always the booker's own (a guest's name or a home visit is invalid; a pet is already refused outside
--     pet clinics), in any section whatever the booker's gender or none, with staff of either gender (as venue bookings
--     are for any gender). One upcoming visit per venue and account (visit_limit), on top of booking_limit.
--   * Hidden where services are listed: next_free_slots ("available today") never offers a visit, a walk-in is never a
--     visit (unavailable), no package is sold for one (invalid). search_businesses needs no change: a venue's "from"
--     price and listing come from its session prices (0041), and only venues have visits. The app leaves visits out of
--     its services lists; my_bookings and business_bookings say which bookings are visits (site_visit, at the end).
--   * Messages are the ordinary booking kinds; the visit is named «زيارة معاينة» / "Site visit" in place of the service,
--     in the SMS too (Bookly's own words, not the business's). No review request, and a visit is not reviewable.
--   * Visits are confirmed at once and the venue sees them in its calendar like any booking: completed, no-show and
--     cancellation as set_booking_status has them, except that cancelling a free visit is never late (the venue's
--     free-cancel hours are for its sessions). A visit is offered only while an active staff member receives visitors:
--     deactivating, moving or removing the last one stops offering it until the owner chooses again.
--
-- Redefined from their latest text with only the visit change: _slot_check (0037; a visit asks no gender),
-- create_booking (0037; for the booker only, visit_limit), next_free_slots (0037; never a visit), create_walk_in (0037;
-- never a visit), business_bookings and my_bookings (0037; site_visit at the end), _notify_booking (0037; no review
-- request), _notif_text (0042; the visit's name), save_package (0032; never a visit), submit_review and
-- my_reviewable_bookings (0034; a visit is not reviewed).
--
-- Written to apply on top of the live schema (0001–0042).

-- A push must never stall the app behind a lock: wait at most 5 seconds for one, then fail (and be retried).
set lock_timeout = '5s';

-- ---------------------------------------------------------------- the marker
alter table services
  add column kind text not null default 'service' check (kind in ('service', 'site_visit')),
  add constraint services_site_visit_free check (kind = 'service' or (price = 0 and not home_visit));
create unique index services_site_visit_idx on services (section_id) where kind = 'site_visit';

-- Clients (the owner, through the services policies) never create, mark, change or delete a site visit: only
-- set_site_visits does, running as the database owner.
create function _guard_site_visit_service() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated')
     and ((tg_op = 'INSERT' and new.kind <> 'service')
          or (tg_op = 'UPDATE' and (old.kind <> 'service' or new.kind <> 'service'))
          or (tg_op = 'DELETE' and old.kind <> 'service')) then
    raise exception 'APP:forbidden';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger guard_site_visit_service before insert or update or delete on services
  for each row execute function _guard_site_visit_service();

-- A visit's staff are set only through set_site_visits: a client's insert, update or delete of a visit's link is left
-- undone (no error: the staff editor replaces a staff member's links wholesale). Deleting the staff member or the
-- business still removes the link (a cascade runs as the table owner). Runs before check_staff_service.
create function _guard_site_visit_links() returns trigger
language plpgsql set search_path = public as $$
declare
  v_ids uuid[];
begin
  if current_user in ('anon', 'authenticated') then
    v_ids := case tg_op when 'INSERT' then array[new.service_id] when 'DELETE' then array[old.service_id]
                        else array[old.service_id, new.service_id] end;
    if exists (select 1 from services s where s.id = any(v_ids) and s.kind = 'site_visit') then return null; end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger aa_guard_site_visit_links before insert or update or delete on staff_services
  for each row execute function _guard_site_visit_links();

-- ---------------------------------------------------------------- switching visits on and off
-- The venue's owner (auth_required, forbidden; invalid for a business that is not a venue), under the venue's row lock.
-- On: p_minutes 30, 45 or 60 (invalid); p_staff_ids at least one (staff_required) distinct active staff member of this
-- venue (invalid). Each section gets (or keeps) its visit, free, named «زيارة معاينة» / "Site visit", linked to the
-- chosen staff of that section and offered while it has any. Off (p_minutes and p_staff_ids ignored): every visit is no
-- longer offered; the rows, their links and the visits booked stay.
create function set_site_visits(p_business_id uuid, p_on boolean, p_minutes int default 30, p_staff_ids uuid[] default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  sc record;
  v_id uuid;
begin
  perform _venue_for_owner(p_business_id);
  if p_on is null then raise exception 'APP:invalid'; end if;
  if not p_on then
    update services set active = false where business_id = p_business_id and kind = 'site_visit';
    return;
  end if;
  if p_minutes is null or p_minutes not in (30, 45, 60) then raise exception 'APP:invalid'; end if;
  if p_staff_ids is null or cardinality(p_staff_ids) = 0 then raise exception 'APP:staff_required'; end if;
  if array_position(p_staff_ids, null) is not null
     or (select count(distinct u.id) from unnest(p_staff_ids) u(id)) <> cardinality(p_staff_ids)
     or exists (select 1 from unnest(p_staff_ids) u(id)
                 where not exists (select 1 from staff st where st.id = u.id and st.business_id = p_business_id and st.active)) then
    raise exception 'APP:invalid';
  end if;
  for sc in select s.id from sections s where s.business_id = p_business_id order by s.gender loop
    select v.id into v_id from services v where v.section_id = sc.id and v.kind = 'site_visit';
    if v_id is null then
      insert into services (business_id, section_id, kind, name_ar, name_en, duration_min, buffer_min, price,
                            same_gender_staff, through_prayer, needs_room, home_visit, active)
      values (p_business_id, sc.id, 'site_visit', 'زيارة معاينة', 'Site visit', p_minutes, 0, 0, false, false, false, false, false)
      returning id into v_id;
    end if;
    delete from staff_services where service_id = v_id and staff_id <> all(p_staff_ids);
    insert into staff_services (staff_id, service_id)
    select st.id, v_id from staff st where st.id = any(p_staff_ids) and st.section_id = sc.id
    on conflict do nothing;
    update services
       set name_ar = 'زيارة معاينة', name_en = 'Site visit', duration_min = p_minutes, buffer_min = 0, price = 0,
           same_gender_staff = false, through_prayer = false, needs_room = false, home_visit = false,
           active = exists (select 1 from staff_services ss where ss.service_id = v_id)
     where id = v_id;
  end loop;
end $$;

-- A visit is offered only while an active staff member receives visitors: when the last one is deactivated, moved or
-- removed from the team, the visit is no longer offered (review I1). Reactivating a staff member does not offer it again
-- by itself (the owner may have switched visits off); the owner does, from the settings (set_site_visits).
create function _site_visit_receivers() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_biz uuid := coalesce(new.business_id, old.business_id);
begin
  update services s set active = false
   where s.business_id = v_biz and s.kind = 'site_visit' and s.active
     and not exists (select 1 from staff_services ss join staff st on st.id = ss.staff_id
                      where ss.service_id = s.id and st.active);
  return null;
end $$;
create trigger site_visit_receivers after delete or update of active, section_id on staff
  for each row execute function _site_visit_receivers();

-- ---------------------------------------------------------------- slots and booking
-- 0037's _slot_check with one change: a site visit asks no gender (any section, staff of either gender), as a pet
-- clinic's services do; slots_on_date, available_slots and create_booking follow.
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
                and k.status in ('pending_payment', 'confirmed', 'completed', 'no_show')
                and k.busy_from < v_busy and k.busy_until > v_from) then
    return 'staff_busy';
  end if;
  if sv.needs_room and not v_home and not exists (
    select 1 from rooms r
     where r.section_id = sv.section_id and r.active
       and not exists (select 1 from bookings k
                        where k.room_id = r.id
                          and k.status in ('pending_payment', 'confirmed', 'completed', 'no_show')
                          and k.busy_from < v_busy and k.busy_until > p_start)) then
    return 'no_room';
  end if;
  return null;
end $$;

-- 0037's create_booking with one change: a site visit is the booker's own at the venue (a guest's name or a home visit is
-- invalid), and an account holds at most one upcoming visit per venue (visit_limit, after booking_limit).
create or replace function create_booking(
  p_service_id uuid, p_start timestamptz, p_staff_id uuid default null,
  p_person_name text default null, p_person_phone text default null,
  p_person_gender gender default null, p_notes text default '',
  p_at_home boolean default false, p_home_lat double precision default null,
  p_home_lng double precision default null, p_home_address text default null,
  p_pet_id uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  sv services%rowtype;
  v_interval int;
  pr profiles%rowtype;
  v_for_self boolean := p_person_name is null;
  v_name text;
  v_phone text;
  v_gender gender;
  v_staff uuid;
  v_code text;
  v_codes text[] := '{}';
  v_cand record;
  v_day date := (p_start at time zone 'Asia/Riyadh')::date;
  v_end timestamptz;
  v_busy timestamptz;
  v_room uuid;
  v_id uuid;
  v_con text;
  v_home boolean := coalesce(p_at_home, false);
  v_biz businesses%rowtype;
  v_address text;
  v_travel interval := interval '0';
  v_fee numeric(10, 2) := 0;
  pt pets%rowtype;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  select * into sv from services where id = p_service_id;
  if sv.id is null or not sv.active then raise exception 'APP:unavailable'; end if;
  if (select category_slug from businesses where id = sv.business_id) = 'pet_clinic' then
    if p_pet_id is null then raise exception 'APP:pet_required'; end if;
    select * into pt from pets where id = p_pet_id and owner_id = v_uid;
    if pt.id is null then raise exception 'APP:not_your_pet'; end if;
    v_for_self := false;
  elsif p_pet_id is not null then
    raise exception 'APP:invalid';
  end if;
  -- A site visit is always the booker's own, at the venue: no guest, no home visit.
  if sv.kind = 'site_visit' and (p_person_name is not null or coalesce(p_at_home, false)) then
    raise exception 'APP:invalid';
  end if;
  if v_for_self then
    select * into pr from profiles where id = v_uid;
    v_name := pr.full_name; v_phone := pr.phone; v_gender := pr.gender;
  elsif pt.id is not null then
    select * into pr from profiles where id = v_uid;
    v_name := pt.name; v_phone := pr.phone; v_gender := pr.gender;
  else
    v_name := p_person_name; v_phone := normalize_phone(p_person_phone); v_gender := p_person_gender;
  end if;

  v_name := btrim(coalesce(v_name, ''));
  if v_name = '' then raise exception 'APP:name_required'; end if;
  if char_length(v_name) > 80 then raise exception 'APP:too_long'; end if;
  if char_length(coalesce(p_notes, '')) > 500 then raise exception 'APP:too_long'; end if;
  if not v_for_self and pt.id is null and p_person_phone is not null and v_phone !~ '^\+9665\d{8}$' then
    raise exception 'APP:invalid_phone';
  end if;

  perform 1 from businesses where id = sv.business_id for update;
  select slot_interval_min into v_interval from businesses where id = sv.business_id;

  if v_home then
    select * into v_biz from businesses where id = sv.business_id;
    if not (v_biz.home_visits and sv.home_visit) then raise exception 'APP:home_unavailable'; end if;
    if v_biz.lat is null or v_biz.lng is null then raise exception 'APP:no_location'; end if;
    v_address := btrim(coalesce(p_home_address, ''));
    if v_address = '' then raise exception 'APP:address_required'; end if;
    if char_length(v_address) > 300 then raise exception 'APP:too_long'; end if;
    if p_home_lat is null or p_home_lng is null
       or p_home_lat not between -90 and 90 or p_home_lng not between -180 and 180 then
      raise exception 'APP:invalid';
    end if;
    if _distance_km(v_biz.lat, v_biz.lng, p_home_lat, p_home_lng) > v_biz.home_radius_km then
      raise exception 'APP:out_of_area';
    end if;
    v_travel := make_interval(mins => v_biz.home_travel_min);
    v_fee := v_biz.home_fee;
  end if;

  -- One place at a time per person must hold across businesses too, so serialise this account's
  -- bookings. Lock order is always business first, then account, so two calls cannot deadlock.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  -- One account may hold at most three upcoming app bookings per business, whoever they are for.
  -- The row lock above makes the count safe against concurrent calls.
  if (select count(distinct coalesce(k.group_id, k.id)) from bookings k
       where k.business_id = sv.business_id and k.booked_by = v_uid and k.source = 'app'
         and k.status in ('pending_payment', 'confirmed') and k.starts_at > now()) >= 3 then
    raise exception 'APP:booking_limit';
  end if;
  -- At most one upcoming site visit per venue and account (counted under the same locks).
  if sv.kind = 'site_visit' and exists (
       select 1 from bookings k join services s on s.id = k.service_id
        where k.business_id = sv.business_id and k.booked_by = v_uid and s.kind = 'site_visit'
          and k.status in ('pending_payment', 'confirmed') and k.starts_at > now()) then
    raise exception 'APP:visit_limit';
  end if;

  -- The same person cannot hold two overlapping bookings, at any business.
  v_end := _booking_end(p_service_id, p_start);
  if v_end is not null and exists (
       select 1 from bookings k
        where k.booked_by = v_uid and k.for_self = v_for_self
          and k.pet_id is not distinct from p_pet_id
          and (v_for_self or p_pet_id is not null or lower(btrim(k.person_name)) = lower(btrim(v_name)))
          and k.status in ('pending_payment', 'confirmed')
          and tstzrange(k.starts_at, k.ends_at) && tstzrange(p_start, v_end)) then
    raise exception 'APP:person_busy';
  end if;

  if p_staff_id is not null then
    v_code := _slot_check(p_service_id, p_staff_id, p_start, v_gender, v_home);
    if v_code is not null then raise exception 'APP:%', v_code; end if;
    if not _on_grid(p_staff_id, p_start, v_interval) then raise exception 'APP:off_grid'; end if;
    v_staff := p_staff_id;
  else
    for v_cand in
      select ss.staff_id,
             (select count(*) from bookings k
               where k.staff_id = ss.staff_id
                 and k.status in ('pending_payment', 'confirmed', 'completed', 'no_show')
                 and (k.starts_at at time zone 'Asia/Riyadh')::date = v_day) as n
        from staff_services ss join staff st on st.id = ss.staff_id
       where ss.service_id = p_service_id and st.active
       order by n, ss.staff_id
    loop
      v_code := _slot_check(p_service_id, v_cand.staff_id, p_start, v_gender, v_home);
      if v_code is null and not _on_grid(v_cand.staff_id, p_start, v_interval) then v_code := 'off_grid'; end if;
      if v_code is null then v_staff := v_cand.staff_id; exit; end if;
      v_codes := v_codes || v_code;
    end loop;
    if v_staff is null then
      if 'off_grid' = any(v_codes) then raise exception 'APP:off_grid'; end if;
      if cardinality(v_codes) > 0 and (select count(distinct c) from unnest(v_codes) c) = 1 then
        raise exception 'APP:%', v_codes[1];
      end if;
      raise exception 'APP:staff_busy';
    end if;
  end if;

  v_busy := v_end + make_interval(mins => sv.buffer_min) + v_travel;
  if sv.needs_room and not v_home then
    v_room := _free_room(sv.section_id, p_start, v_busy);
    if v_room is null then raise exception 'APP:no_room'; end if;
  end if;

  begin
    insert into bookings (business_id, section_id, service_id, staff_id, room_id, booked_by, for_self,
                          person_name, person_phone, person_gender, source, starts_at, ends_at,
                          busy_until, price, status, notes,
                          busy_from, at_home, home_lat, home_lng, home_address, travel_fee, pet_id)
    values (sv.business_id, sv.section_id, sv.id, v_staff, v_room, v_uid, v_for_self,
            v_name, v_phone, v_gender, 'app', p_start, v_end, v_busy,
            coalesce((sv.size_prices ->> pt.size)::numeric, sv.price), 'confirmed',
            coalesce(p_notes, ''),
            p_start - v_travel, v_home, case when v_home then p_home_lat end, case when v_home then p_home_lng end,
            v_address, v_fee, pt.id)
    returning id into v_id;
  exception when exclusion_violation then
    get stacked diagnostics v_con = constraint_name;
    if v_con = 'bookings_room_no_overlap' then raise exception 'APP:no_room'; end if;
    raise exception 'APP:staff_busy';
  end;
  return v_id;
end $$;

-- 0037's next_free_slots with one change: a site visit's free time never makes a business "available".
create or replace function next_free_slots(p_business_ids uuid[], p_person_gender gender, p_days int default 7)
returns table (business_id uuid, slot_start timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  v_days int := least(greatest(coalesce(p_days, 7), 1), 14);
  v_today date := (now() at time zone 'Asia/Riyadh')::date;
  v_id uuid;
  v_best timestamptz;
  d int;
begin
  if p_business_ids is null then return; end if;
  foreach v_id in array coalesce(p_business_ids[1:50], '{}'::uuid[]) loop
    continue when not exists (select 1 from businesses b where b.id = v_id and b.status = 'approved'
                                and (p_person_gender is not null or b.category_slug = 'pet_clinic'));
    v_best := null;
    for d in 0 .. v_days - 1 loop
      select min(s.slot_start) into v_best
        from services sv
        join sections sc on sc.id = sv.section_id
        cross join lateral slots_on_date(sv.id, v_today + d, p_person_gender) s
       where sv.business_id = v_id and sv.active and sv.kind <> 'site_visit'
         and (sc.gender = p_person_gender or exists (select 1 from businesses b where b.id = v_id and b.category_slug = 'pet_clinic'));
      exit when v_best is not null;
    end loop;
    if v_best is not null then
      business_id := v_id;
      slot_start := v_best;
      return next;
    end if;
  end loop;
end $$;

-- 0037's create_walk_in with one change: a site visit is never a walk-in (unavailable).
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
  if st.id is null or not sv.active or sv.kind = 'site_visit' or not st.active or st.business_id <> sv.business_id
     or not exists (select 1 from businesses where id = sv.business_id and status = 'approved') then
    raise exception 'APP:unavailable';
  end if;
  if char_length(v_name) > 80 then raise exception 'APP:too_long'; end if;
  if v_phone is not null and v_phone !~ '^\+9665[0-9]{8}$' then raise exception 'APP:invalid_phone'; end if;
  select gender into v_gender from sections where id = sv.section_id;
  if st.section_id <> sv.section_id then raise exception 'APP:gender_section'; end if;
  if sv.same_gender_staff and st.gender <> v_gender
     and (select category_slug from businesses where id = sv.business_id) is distinct from 'pet_clinic' then
    raise exception 'APP:gender_staff';
  end if;
  if not exists (select 1 from staff_services where staff_id = p_staff_id and service_id = p_service_id) then
    raise exception 'APP:staff_cannot';
  end if;

  perform 1 from businesses where id = sv.business_id for update;

  v_end := p_start + make_interval(mins => sv.duration_min);
  v_busy := v_end + make_interval(mins => sv.buffer_min);
  if exists (select 1 from bookings k
              where k.staff_id = p_staff_id
                and k.status in ('pending_payment', 'confirmed', 'completed')
                and k.busy_from < v_busy and k.busy_until > p_start) then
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

-- 0032's save_package with one change: no package for a site visit (invalid).
create or replace function save_package(p_business_id uuid, p_phone text, p_name text, p_service_id uuid, p_sessions int,
                             p_expires_on date default null, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_phone text := nullif(normalize_phone(translate(coalesce(p_phone, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789')), '');
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  if v_phone is null or v_phone !~ '^\+9665[0-9]{8}$' then raise exception 'APP:invalid_phone'; end if;
  if not exists (select 1 from services where id = p_service_id and business_id = p_business_id and kind <> 'site_visit') then raise exception 'APP:invalid'; end if;
  if p_sessions is null or p_sessions not between 1 and 50 then raise exception 'APP:invalid'; end if;
  if p_expires_on is not null and p_expires_on < (now() at time zone 'Asia/Riyadh')::date then raise exception 'APP:invalid'; end if;
  if char_length(btrim(coalesce(p_note, ''))) > 200 then raise exception 'APP:too_long'; end if;
  insert into packages (business_id, phone, person_name, service_id, sessions_total, expires_on, note)
  values (p_business_id, v_phone, left(btrim(coalesce(p_name, '')), 80), p_service_id, p_sessions, p_expires_on, btrim(coalesce(p_note, '')))
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- reads
-- 0037's business_bookings with one change: site_visit at the end of each row (the booking is a site visit).
drop function business_bookings(uuid, timestamptz, timestamptz, uuid, boolean);

create function business_bookings(
  p_business_id uuid, p_from timestamptz, p_to timestamptz,
  p_staff_id uuid default null, p_include_cancelled boolean default false)
returns table (
  id uuid, service_id uuid, service_name_ar text, service_name_en text, staff_id uuid, staff_name text,
  room_id uuid, starts_at timestamptz, ends_at timestamptz, busy_until timestamptz, status booking_status,
  source booking_source, person_first_name text, person_name text, person_phone text, person_gender gender,
  notes text, price numeric, late_cancel boolean, conflict boolean,
  busy_from timestamptz, at_home boolean, travel_fee numeric, home_address text, home_lat double precision,
  home_lng double precision, group_id uuid, group_size int,
  pet_id uuid, pet_species text, pet_breed text, pet_size text, pet_sex text, pet_birth_date date, site_visit boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  v_owner boolean;
  v_mine uuid[];
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  v_owner := coalesce(is_business_owner(p_business_id), false);
  select array_agg(s.id) into v_mine from staff s
   where s.business_id = p_business_id and s.profile_id = auth.uid() and s.active;
  if not v_owner and v_mine is null then raise exception 'APP:forbidden'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '31 days' then
    raise exception 'APP:invalid';
  end if;
  return query
  select b.id, b.service_id, sv.name_ar, sv.name_en, b.staff_id, st.name, b.room_id,
         b.starts_at, b.ends_at, b.busy_until, b.status, b.source,
         split_part(btrim(b.person_name), ' ', 1),
         case when v_owner or b.staff_id = any(v_mine) then b.person_name end,
         case when v_owner or b.staff_id = any(v_mine) then b.person_phone end,
         b.person_gender,
         case when v_owner or b.staff_id = any(v_mine) then b.notes end,
         b.price, b.late_cancel,
         _booking_conflict(b.status, b.source, b.business_id, b.staff_id, st.active, b.busy_from, b.busy_until),
         b.busy_from, b.at_home, b.travel_fee,
         case when v_owner or b.staff_id = any(v_mine) then b.home_address end,
         case when v_owner or b.staff_id = any(v_mine) then b.home_lat end,
         case when v_owner or b.staff_id = any(v_mine) then b.home_lng end,
         b.group_id,
         case when b.group_id is not null then (select count(*)::int from bookings g where g.group_id = b.group_id) end,
         b.pet_id,
         case when v_owner or b.staff_id = any(v_mine) then pt.species end,
         case when v_owner or b.staff_id = any(v_mine) then pt.breed end,
         case when v_owner or b.staff_id = any(v_mine) then pt.size end,
         case when v_owner or b.staff_id = any(v_mine) then pt.sex end,
         case when v_owner or b.staff_id = any(v_mine) then pt.birth_date end,
         sv.kind = 'site_visit'
    from bookings b
    join services sv on sv.id = b.service_id
    join staff st on st.id = b.staff_id
    left join pets pt on pt.id = b.pet_id
   where b.business_id = p_business_id
     and b.starts_at < p_to and b.ends_at > p_from
     and (p_staff_id is null or b.staff_id = p_staff_id)
     and (p_include_cancelled or b.status not in ('cancelled_by_customer', 'cancelled_by_business'))
   order by b.starts_at, b.id;
end $$;

-- 0037's my_bookings with one change: site_visit at the end of each row.
drop function my_bookings(boolean, int, int);

create function my_bookings(p_upcoming boolean default true, p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, business_id uuid, business_name_ar text, business_name_en text, business_phone text,
  district text, cancel_free_hours int, service_name_ar text, service_name_en text, staff_name text,
  starts_at timestamptz, ends_at timestamptz, price numeric, status booking_status,
  for_self boolean, person_name text, late_cancel boolean, notes text,
  at_home boolean, travel_fee numeric, home_address text, home_lat double precision, home_lng double precision,
  group_id uuid, group_size int, group_arrangement text, busy_from timestamptz, pet_id uuid, site_visit boolean
)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  return query
  select bk.id, bk.business_id, b.name_ar, b.name_en, b.phone,
         b.district, b.cancel_free_hours, sv.name_ar, sv.name_en, st.name,
         bk.starts_at, bk.ends_at, bk.price, bk.status,
         bk.for_self, bk.person_name, bk.late_cancel, bk.notes,
         bk.at_home, bk.travel_fee, bk.home_address, bk.home_lat, bk.home_lng,
         bk.group_id,
         case when bk.group_id is not null then (select count(*)::int from bookings g where g.group_id = bk.group_id) end,
         (select bg.arrangement from booking_groups bg where bg.id = bk.group_id),
         bk.busy_from, bk.pet_id, sv.kind = 'site_visit'
    from bookings bk
    join businesses b on b.id = bk.business_id
    join services sv on sv.id = bk.service_id
    join staff st on st.id = bk.staff_id
   where bk.booked_by = auth.uid()
     and (coalesce(p_upcoming, true) = (bk.status in ('pending_payment', 'confirmed') and bk.ends_at > now()))
   order by case when coalesce(p_upcoming, true) then bk.starts_at end asc,
            bk.starts_at desc, bk.id
   limit greatest(1, least(coalesce(p_limit, 50), 100))
   offset greatest(0, coalesce(p_offset, 0));
end $$;

-- 0042's set_booking_status with one change: cancelling a free site visit is never a late cancellation (the venue's
-- free-cancel hours are set for its session bookings, often days; a visit costs nothing to cancel).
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
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  -- A group's people change together: its row is locked before the booking's, so two calls on one group queue.
  select group_id into v_group from bookings where id = p_booking_id;
  if v_group is not null then perform 1 from booking_groups where id = v_group for update; end if;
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
    update bookings set status = p_status, cancelled_at = now()
     where id = b.id or (group_id = b.group_id and status = 'confirmed' and starts_at > now());
  else
    if now() < b.starts_at then raise exception 'APP:too_early'; end if;
    update bookings set status = p_status where id = b.id;
  end if;
end $$;

-- ---------------------------------------------------------------- messages and reviews
-- 0037's _notify_booking with one change: no review request after a site visit (it is free and not a service).
create or replace function _notify_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
  v_staff uuid;
  -- the person served, when they have the account; in a group or for a pet, the booker (the phone on the row is theirs)
  v_person uuid := case when new.for_self or new.group_id is not null or new.pet_id is not null then new.booked_by end;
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
      perform _queue('guest_booked', 'sms', null, new.person_phone, new.id, new.business_id, now());
    end if;
    -- Not when the booking is barely more than a day away: it would arrive minutes after the confirmation.
    if new.starts_at > now() + interval '30 hours' then
      perform _queue('reminder_24h', 'push', new.booked_by, null, new.id, new.business_id, new.starts_at - interval '24 hours');
      perform _queue('reminder_24h', 'sms', v_person, new.person_phone, new.id, new.business_id, new.starts_at - interval '24 hours');
    end if;
    if new.starts_at - interval '2 hours' > now() then
      perform _queue('reminder_2h', 'push', new.booked_by, null, new.id, new.business_id, new.starts_at - interval '2 hours');
      perform _queue('reminder_2h', 'sms', v_person, new.person_phone, new.id, new.business_id, new.starts_at - interval '2 hours');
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

-- 0042's _notif_text with one change: a site visit is named «زيارة معاينة» / "Site visit" in place of the service, in the
-- SMS too (Bookly's own words). Every other text is unchanged.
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
      svc := case when en then 'group of ' || cnt else 'مجموعة · ' || translate(cnt::text, '0123456789', '٠١٢٣٤٥٦٧٨٩') end;
      w := _notif_when(first_at, loc, p_now);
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
    if k.status <> 'completed' or exists (select 1 from reviews r join bookings g on g.id = r.booking_id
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

-- 0034's submit_review and my_reviewable_bookings with one change: a site visit is not reviewed (not_reviewable).
create or replace function submit_review(p_booking_id uuid, p_rating int, p_body text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare
  k bookings%rowtype;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'APP:invalid'; end if;
  if char_length(v_body) > 500 then raise exception 'APP:too_long'; end if;
  select * into k from bookings
   where id = p_booking_id and booked_by = auth.uid() and status = 'completed' and ends_at >= now() - interval '30 days'
     and not exists (select 1 from services s where s.id = bookings.service_id and s.kind = 'site_visit');
  if not found then raise exception 'APP:not_reviewable'; end if;
  -- No reviews of one's own business (owner or linked staff).
  if coalesce(is_business_owner(k.business_id), false) or coalesce(is_business_staff(k.business_id), false) then
    raise exception 'APP:not_reviewable';
  end if;
  -- A group is one booking: one review, on any of its people's rows (the group row lock holds that for two calls at once).
  if k.group_id is not null then perform 1 from booking_groups where id = k.group_id for update; end if;
  if exists (select 1 from reviews r join bookings g on g.id = r.booking_id
              where g.id = k.id or g.group_id = k.group_id) then raise exception 'APP:already_reviewed'; end if;
  insert into reviews (booking_id, business_id, author_id, rating, body)
  values (k.id, k.business_id, auth.uid(), p_rating, v_body) returning id into v_id;
  return v_id;
end $$;

create or replace function my_reviewable_bookings() returns setof uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  return query
  select k.id from bookings k
   where k.booked_by = auth.uid() and k.status = 'completed' and k.ends_at >= now() - interval '30 days'
     and not exists (select 1 from services s where s.id = k.service_id and s.kind = 'site_visit')
     and not exists (select 1 from reviews r join bookings g on g.id = r.booking_id
                      where g.id = k.id or g.group_id = k.group_id)
     -- a group once: the row of its first person who can still be reviewed
     and not exists (select 1 from bookings g
                      where g.group_id = k.group_id and g.booked_by = k.booked_by and g.status = 'completed'
                        and g.ends_at >= now() - interval '30 days' and (g.starts_at, g.id) < (k.starts_at, k.id))
     and not coalesce(is_business_owner(k.business_id), false) and not coalesce(is_business_staff(k.business_id), false);
end $$;

-- ---------------------------------------------------------------- privileges
-- The guards are internal; set_site_visits is for clients (anon only to receive APP:auth_required). business_bookings
-- and my_bookings were dropped to change their result: the same privileges as before. The functions replaced in place
-- keep theirs; stated again.
revoke all on function _guard_site_visit_service() from public, anon, authenticated;
revoke all on function _guard_site_visit_links() from public, anon, authenticated;
revoke all on function _site_visit_receivers() from public, anon, authenticated;
revoke all on function set_booking_status(uuid, booking_status) from public, anon, authenticated;
grant execute on function set_booking_status(uuid, booking_status) to anon, authenticated;
revoke all on function _slot_check(uuid, uuid, timestamptz, gender, boolean) from public, anon, authenticated;
revoke all on function _notify_booking() from public, anon, authenticated;
revoke all on function _notif_text(uuid, timestamptz) from public, anon, authenticated;
revoke all on function set_site_visits(uuid, boolean, int, uuid[]) from public, anon, authenticated;
revoke all on function create_booking(uuid, timestamptz, uuid, text, text, gender, text, boolean, double precision, double precision, text, uuid) from public, anon, authenticated;
revoke all on function next_free_slots(uuid[], gender, int) from public, anon, authenticated;
revoke all on function create_walk_in(uuid, uuid, timestamptz, text, text) from public, anon, authenticated;
revoke all on function save_package(uuid, text, text, uuid, int, date, text) from public, anon, authenticated;
revoke all on function business_bookings(uuid, timestamptz, timestamptz, uuid, boolean) from public, anon, authenticated;
revoke all on function my_bookings(boolean, int, int) from public, anon, authenticated;
revoke all on function submit_review(uuid, int, text) from public, anon, authenticated;
revoke all on function my_reviewable_bookings() from public, anon, authenticated;
grant execute on function set_site_visits(uuid, boolean, int, uuid[]) to anon, authenticated;
grant execute on function create_booking(uuid, timestamptz, uuid, text, text, gender, text, boolean, double precision, double precision, text, uuid) to anon, authenticated;
grant execute on function next_free_slots(uuid[], gender, int) to anon, authenticated;
grant execute on function create_walk_in(uuid, uuid, timestamptz, text, text) to anon, authenticated;
grant execute on function save_package(uuid, text, text, uuid, int, date, text) to anon, authenticated;
grant execute on function business_bookings(uuid, timestamptz, timestamptz, uuid, boolean) to anon, authenticated;
grant execute on function my_bookings(boolean, int, int) to anon, authenticated;
grant execute on function submit_review(uuid, int, text) to anon, authenticated;
grant execute on function my_reviewable_bookings() to anon, authenticated;
