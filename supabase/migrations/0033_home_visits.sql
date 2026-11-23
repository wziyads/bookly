-- Plan 9: home visits (spec 8.4 mode 2). Barbers and event services may offer them: the customer's location must be
-- within the business's radius, a travel fee is stored next to the price, and the staff member is busy for the trip
-- there before the service and the trip back after it.
--
-- Bookings get busy_from (the start for a visit in the shop, start minus travel for a home visit) next to busy_until;
-- every overlap check and both exclusion constraints move from starts_at to busy_from. For a visit in the shop
-- busy_from = starts_at, so nothing changes there. Each function below is its latest text with only that change, plus
-- the "at home" option where named.

-- ---------------------------------------------------------------- settings
alter table businesses
  add column home_visits boolean not null default false,
  add column home_radius_km int not null default 10 check (home_radius_km between 1 and 50),
  add column home_fee numeric(10, 2) not null default 0 check (home_fee between 0 and 500),
  add column home_travel_min int not null default 30 check (home_travel_min between 0 and 120);

alter table services add column home_visit boolean not null default false;

-- Only barbers and event services may offer home visits (spec 8.4).
create function _guard_home_visits() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.home_visits and new.category_slug not in ('barber', 'event_service') then
    raise exception 'APP:invalid';
  end if;
  return new;
end $$;
create trigger guard_home_visits before insert or update on businesses
  for each row execute function _guard_home_visits();

-- ---------------------------------------------------------------- bookings
alter table bookings
  add column busy_from timestamptz,
  add column at_home boolean not null default false,
  add column home_lat double precision,
  add column home_lng double precision,
  add column home_address text check (char_length(home_address) <= 300),
  add column travel_fee numeric(10, 2) not null default 0 check (travel_fee >= 0);
update bookings set busy_from = starts_at;
alter table bookings
  alter column busy_from set not null,
  add constraint bookings_busy_from_check check (busy_from <= starts_at);

-- An insert that does not say otherwise (walk-ins, older code) is busy from its start; moving a booking's start moves
-- its travel time with it.
create function _busy_from() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.busy_from := coalesce(new.busy_from, new.starts_at);
  elsif new.starts_at is distinct from old.starts_at and new.busy_from is not distinct from old.busy_from then
    new.busy_from := new.starts_at - (old.starts_at - old.busy_from);
  end if;
  return new;
end $$;
create trigger busy_from before insert or update of starts_at on bookings
  for each row execute function _busy_from();

-- 0024's constraints on the busy time including travel.
alter table bookings drop constraint bookings_staff_no_overlap;
alter table bookings drop constraint bookings_room_no_overlap;
alter table bookings add constraint bookings_staff_no_overlap exclude using gist (
  staff_id with =, tstzrange(busy_from, busy_until) with &&
) where (status in ('pending_payment', 'confirmed', 'completed'));
alter table bookings add constraint bookings_room_no_overlap exclude using gist (
  room_id with =, tstzrange(busy_from, busy_until) with &&
) where (status in ('pending_payment', 'confirmed', 'completed') and room_id is not null);

-- Straight-line distance in kilometres (haversine).
create function _distance_km(p_lat1 double precision, p_lng1 double precision, p_lat2 double precision, p_lng2 double precision)
returns double precision
language sql immutable set search_path = public as $$
  select 2 * 6371.0 * asin(least(1.0, sqrt(
    power(sin(radians(p_lat2 - p_lat1) / 2), 2)
    + cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(radians(p_lng2 - p_lng1) / 2), 2))))
$$;

-- ---------------------------------------------------------------- slots
-- 0006's _slot_check, 0014's available_slots and 0017's slots_on_date with p_at_home. At home: the business and the
-- service must offer it and the business must have its location; the staff member is busy from start − travel to
-- end + buffer + travel, all within one shift, and no room is taken. Prayer rules apply to the service time as in the
-- shop. The notice counts from when the staff member has to leave.
drop function slots_on_date(uuid, date, gender, uuid);
drop function available_slots(uuid, date, gender, uuid);
drop function _slot_check(uuid, uuid, timestamptz, gender);

create function _slot_check(p_service_id uuid, p_staff_id uuid, p_start timestamptz, p_person_gender gender,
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
  if p_person_gender is null then return 'gender_required'; end if;
  select gender into v_sec_gender from sections where id = sv.section_id;
  if p_person_gender <> v_sec_gender then return 'gender_section'; end if;
  if sv.same_gender_staff and st.gender <> p_person_gender then return 'gender_staff'; end if;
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

create function available_slots(p_service_id uuid, p_day date, p_person_gender gender, p_staff_id uuid default null,
                                p_at_home boolean default false)
returns table (slot_start timestamptz, slot_end timestamptz, staff_ids uuid[])
language sql stable security definer set search_path = public as $$
  with sv as (
    select s.id, b.slot_interval_min as iv
      from services s join businesses b on b.id = s.business_id
     where s.id = p_service_id
  ),
  cand as (
    select st.staff_id, g.t as t
      from (select ss.staff_id from staff_services ss
             where ss.service_id = p_service_id
               and (p_staff_id is null or ss.staff_id = p_staff_id)) st
      cross join sv
      cross join lateral _staff_shifts(st.staff_id, p_day) sh
      cross join lateral generate_series(sh.shift_start, sh.shift_end - interval '1 microsecond',
                                         make_interval(mins => sv.iv)) g(t)
  ),
  ok as (
    select c.t, c.staff_id from cand c
     where _slot_check(p_service_id, c.staff_id, c.t, p_person_gender, p_at_home) is null
  )
  select ok.t, _booking_end(p_service_id, ok.t), array_agg(distinct ok.staff_id order by ok.staff_id)
    from ok group by ok.t order by ok.t;
$$;

-- A business day can run past midnight (a shift ending 01:00 belongs to the day it started).
-- slots_on_date lists the slots whose start falls on the calendar date p_date in Riyadh.
create function slots_on_date(p_service_id uuid, p_date date, p_person_gender gender, p_staff_id uuid default null,
                              p_at_home boolean default false)
returns table (slot_start timestamptz, slot_end timestamptz, staff_ids uuid[])
language sql stable security definer set search_path = public as $$
  select x.slot_start, x.slot_end, x.staff_ids
    from (
      select a.* from available_slots(p_service_id, p_date - 1, p_person_gender, p_staff_id, p_at_home) a
       where a.slot_start >= (p_date::timestamp at time zone 'Asia/Riyadh')
      union all
      select a.* from available_slots(p_service_id, p_date, p_person_gender, p_staff_id, p_at_home) a
       where a.slot_start < ((p_date + 1)::timestamp at time zone 'Asia/Riyadh')
    ) x
   order by x.slot_start;
$$;

-- ---------------------------------------------------------------- booking
-- 0018's create_booking with the home-visit arguments. At home: offered (home_unavailable), the business has its
-- location (no_location), an address line of at most 300 characters (address_required, too_long), the device location
-- (invalid when missing) within the radius (out_of_area). The price is the service's; the travel fee is stored apart.
drop function create_booking(uuid, timestamptz, uuid, text, text, gender, text);

create function create_booking(
  p_service_id uuid, p_start timestamptz, p_staff_id uuid default null,
  p_person_name text default null, p_person_phone text default null,
  p_person_gender gender default null, p_notes text default '',
  p_at_home boolean default false, p_home_lat double precision default null,
  p_home_lng double precision default null, p_home_address text default null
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
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  select * into sv from services where id = p_service_id;
  if sv.id is null or not sv.active then raise exception 'APP:unavailable'; end if;
  if v_for_self then
    select * into pr from profiles where id = v_uid;
    v_name := pr.full_name; v_phone := pr.phone; v_gender := pr.gender;
  else
    v_name := p_person_name; v_phone := normalize_phone(p_person_phone); v_gender := p_person_gender;
  end if;

  v_name := btrim(coalesce(v_name, ''));
  if v_name = '' then raise exception 'APP:name_required'; end if;
  if char_length(v_name) > 80 then raise exception 'APP:too_long'; end if;
  if char_length(coalesce(p_notes, '')) > 500 then raise exception 'APP:too_long'; end if;
  if not v_for_self and p_person_phone is not null and v_phone !~ '^\+9665\d{8}$' then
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
  if (select count(*) from bookings k
       where k.business_id = sv.business_id and k.booked_by = v_uid and k.source = 'app'
         and k.status in ('pending_payment', 'confirmed') and k.starts_at > now()) >= 3 then
    raise exception 'APP:booking_limit';
  end if;

  -- The same person cannot hold two overlapping bookings, at any business.
  v_end := _booking_end(p_service_id, p_start);
  if v_end is not null and exists (
       select 1 from bookings k
        where k.booked_by = v_uid and k.for_self = v_for_self
          and (v_for_self or lower(btrim(k.person_name)) = lower(btrim(v_name)))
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
                          busy_from, at_home, home_lat, home_lng, home_address, travel_fee)
    values (sv.business_id, sv.section_id, sv.id, v_staff, v_room, v_uid, v_for_self,
            v_name, v_phone, v_gender, 'app', p_start, v_end, v_busy, sv.price, 'confirmed',
            coalesce(p_notes, ''),
            p_start - v_travel, v_home, case when v_home then p_home_lat end, case when v_home then p_home_lng end,
            v_address, v_fee)
    returning id into v_id;
  exception when exclusion_violation then
    get stacked diagnostics v_con = constraint_name;
    if v_con = 'bookings_room_no_overlap' then raise exception 'APP:no_room'; end if;
    raise exception 'APP:staff_busy';
  end;
  return v_id;
end $$;

-- ---------------------------------------------------------------- rooms and walk-ins (0024, busy_from only)
create or replace function _free_room(p_section_id uuid, p_start timestamptz, p_busy_until timestamptz)
returns uuid
language sql stable set search_path = public as $$
  select r.id from rooms r
   where r.section_id = p_section_id and r.active
     and not exists (select 1 from bookings k
                      where k.room_id = r.id
                        and k.status in ('pending_payment', 'confirmed', 'completed')
                        and k.busy_from < p_busy_until and k.busy_until > p_start)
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

-- ---------------------------------------------------------------- reads
-- 0022's calendar and client history, and 0017's my_bookings, with the home-visit fields at the end. "Needs attention"
-- is checked over the busy time (busy_from). The location and address follow the phone's rule: the owner and the
-- assigned staff member only (client_history is the owner's); the customer sees their own.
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
  home_lng double precision)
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
         case when v_owner or b.staff_id = any(v_mine) then b.home_lng end
    from bookings b
    join services sv on sv.id = b.service_id
    join staff st on st.id = b.staff_id
   where b.business_id = p_business_id
     and b.starts_at < p_to and b.ends_at > p_from
     and (p_staff_id is null or b.staff_id = p_staff_id)
     and (p_include_cancelled or b.status not in ('cancelled_by_customer', 'cancelled_by_business'))
   order by b.starts_at, b.id;
end $$;

drop function client_history(uuid, text);

create function client_history(p_business_id uuid, p_phone text)
returns table (
  id uuid, service_id uuid, service_name_ar text, service_name_en text, staff_id uuid, staff_name text,
  room_id uuid, starts_at timestamptz, ends_at timestamptz, busy_until timestamptz, status booking_status,
  source booking_source, person_first_name text, person_name text, person_phone text, person_gender gender,
  notes text, price numeric, late_cancel boolean, conflict boolean,
  busy_from timestamptz, at_home boolean, travel_fee numeric, home_address text, home_lat double precision,
  home_lng double precision)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  return query
  select b.id, b.service_id, sv.name_ar, sv.name_en, b.staff_id, st.name, b.room_id,
         b.starts_at, b.ends_at, b.busy_until, b.status, b.source,
         split_part(btrim(b.person_name), ' ', 1), b.person_name, b.person_phone, b.person_gender, b.notes,
         b.price, b.late_cancel,
         _booking_conflict(b.status, b.source, b.business_id, b.staff_id, st.active, b.busy_from, b.busy_until),
         b.busy_from, b.at_home, b.travel_fee, b.home_address, b.home_lat, b.home_lng
    from bookings b
    join services sv on sv.id = b.service_id
    join staff st on st.id = b.staff_id
   where b.business_id = p_business_id and b.person_phone = _client_phone(p_phone)
   order by b.starts_at desc, b.id;
end $$;

drop function my_bookings(boolean, int, int);

create function my_bookings(p_upcoming boolean default true, p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, business_id uuid, business_name_ar text, business_name_en text, business_phone text,
  district text, cancel_free_hours int, service_name_ar text, service_name_en text, staff_name text,
  starts_at timestamptz, ends_at timestamptz, price numeric, status booking_status,
  for_self boolean, person_name text, late_cancel boolean, notes text,
  at_home boolean, travel_fee numeric, home_address text, home_lat double precision, home_lng double precision
)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  return query
  select bk.id, bk.business_id, b.name_ar, b.name_en, b.phone,
         b.district, b.cancel_free_hours, sv.name_ar, sv.name_en, st.name,
         bk.starts_at, bk.ends_at, bk.price, bk.status,
         bk.for_self, bk.person_name, bk.late_cancel, bk.notes,
         bk.at_home, bk.travel_fee, bk.home_address, bk.home_lat, bk.home_lng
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

-- ---------------------------------------------------------------- account deletion
-- 0032's delete_my_account plus one step: the home location goes with the person.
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
                and (b.status not in ('pending', 'rejected') or exists (select 1 from bookings k where k.business_id = b.id))) then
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
   where (booked_by = v_uid and for_self)
      or (v_phone is not null and person_phone = v_phone and starts_at <= now());
  -- Bookings made for a guest keep the guest's details (the guest's data and the business's record).
  update bookings set booked_by = null where booked_by = v_uid;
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
  delete from businesses where owner_id = v_uid;

  -- The sign-in account; the profile, device tokens and the person's notifications go with it.
  delete from auth.users where id = v_uid;
end $$;

-- ---------------------------------------------------------------- privileges
-- Internal helpers: nobody but the owner. Client functions: revoke the default, grant explicitly (anon may execute
-- the signed-in ones only to receive APP:auth_required; each checks auth.uid() first).
revoke all on function _guard_home_visits() from public, anon, authenticated;
revoke all on function _busy_from() from public, anon, authenticated;
revoke all on function _distance_km(double precision, double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function _slot_check(uuid, uuid, timestamptz, gender, boolean) from public, anon, authenticated;
revoke all on function available_slots(uuid, date, gender, uuid, boolean) from public, anon, authenticated;
revoke all on function slots_on_date(uuid, date, gender, uuid, boolean) from public, anon, authenticated;
revoke all on function create_booking(uuid, timestamptz, uuid, text, text, gender, text, boolean, double precision, double precision, text) from public, anon, authenticated;
revoke all on function business_bookings(uuid, timestamptz, timestamptz, uuid, boolean) from public, anon, authenticated;
revoke all on function client_history(uuid, text) from public, anon, authenticated;
revoke all on function my_bookings(boolean, int, int) from public, anon, authenticated;
grant execute on function available_slots(uuid, date, gender, uuid, boolean) to anon, authenticated;
grant execute on function slots_on_date(uuid, date, gender, uuid, boolean) to anon, authenticated;
grant execute on function create_booking(uuid, timestamptz, uuid, text, text, gender, text, boolean, double precision, double precision, text) to anon, authenticated;
grant execute on function business_bookings(uuid, timestamptz, timestamptz, uuid, boolean) to anon, authenticated;
grant execute on function client_history(uuid, text) to anon, authenticated;
grant execute on function my_bookings(boolean, int, int) to anon, authenticated;
