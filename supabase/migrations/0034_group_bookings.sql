-- Plan 10: group bookings (spec 8.4 mode 3). For event services, one booker books 2 to 6 people at once: together
-- (everyone at the same start, each with a different staff member) or one after another (each next person starts when
-- the previous person's staff time ends: end plus buffer, any eligible staff, the same one allowed). Each person is an
-- ordinary booking row tied to a booking_groups row, so staff and room constraints, prayer rules, the calendar and every
-- business screen keep working per person. A group is one booking: created all or nothing, one place in the limit of
-- three, cancelled as a whole.
--
-- Redefined from their latest text with only the group change: create_booking (0033; the limit counts a group once),
-- set_booking_status (0024; cancelling one person cancels the group), business_bookings and my_bookings (0033; group
-- fields at the end).

-- ---------------------------------------------------------------- settings
alter table businesses add column group_bookings boolean not null default false;

-- Only event services may offer group bookings (spec 8.4).
create function _guard_group_bookings() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.group_bookings and new.category_slug <> 'event_service' then
    raise exception 'APP:invalid';
  end if;
  return new;
end $$;
create trigger guard_group_bookings before insert or update on businesses
  for each row execute function _guard_group_bookings();

-- ---------------------------------------------------------------- groups
-- Closed to clients: read through my_bookings and business_bookings. The booker goes with their account (the rows
-- keep the group).
create table booking_groups (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  booked_by uuid references profiles(id) on delete set null,
  arrangement text not null check (arrangement in ('together', 'sequence')),
  created_at timestamptz not null default now()
);
revoke all on booking_groups from anon, authenticated;
alter table booking_groups enable row level security;

alter table bookings add column group_id uuid references booking_groups(id) on delete set null;
create index bookings_group_idx on bookings (group_id) where group_id is not null;

-- ---------------------------------------------------------------- helpers
-- The people's services in order. invalid: an arrangement other than together/sequence, not an array of 2 to 6 objects,
-- a missing or malformed service_id, a gender other than male/female, a service of another business;
-- group_unavailable: the business does not take groups.
create function _group_services(p_business_id uuid, p_people jsonb, p_arrangement text)
returns uuid[]
language plpgsql stable set search_path = public as $$
declare
  v_ids uuid[];
begin
  if p_arrangement is null or p_arrangement not in ('together', 'sequence') then raise exception 'APP:invalid'; end if;
  if p_people is null or jsonb_typeof(p_people) <> 'array' or jsonb_array_length(p_people) not between 2 and 6 then
    raise exception 'APP:invalid';
  end if;
  if exists (select 1 from jsonb_array_elements(p_people) x(e)
              where jsonb_typeof(x.e) <> 'object'
                 or jsonb_typeof(x.e -> 'service_id') is distinct from 'string'
                 or coalesce(jsonb_typeof(x.e -> 'gender'), 'null') not in ('string', 'null')
                 or (x.e ->> 'gender') not in ('male', 'female')) then
    raise exception 'APP:invalid';
  end if;
  begin
    select array_agg((x.e ->> 'service_id')::uuid order by x.n) into v_ids
      from jsonb_array_elements(p_people) with ordinality x(e, n);
  exception when invalid_text_representation then
    raise exception 'APP:invalid';
  end;
  if not exists (select 1 from businesses where id = p_business_id and group_bookings) then
    raise exception 'APP:group_unavailable';
  end if;
  if exists (select 1 from unnest(v_ids) u(id)
              where not exists (select 1 from services s where s.id = u.id and s.business_id = p_business_id)) then
    raise exception 'APP:invalid';
  end if;
  return v_ids;
end $$;

-- Each person's start. Together: everyone at p_start. One after another: each next person when the previous person's
-- staff time ends (end plus buffer). The list stops at a person whose service cannot be placed (a prayer), so it is
-- shorter than the people then.
create function _group_starts(p_services uuid[], p_start timestamptz, p_arrangement text)
returns timestamptz[]
language plpgsql stable set search_path = public as $$
declare
  v_starts timestamptz[] := array[p_start];
  v_end timestamptz;
begin
  for i in 2 .. cardinality(p_services) loop
    if p_arrangement = 'together' then
      v_starts := v_starts || p_start;
    else
      v_end := _booking_end(p_services[i - 1], v_starts[i - 1]);
      exit when v_end is null;
      v_starts := v_starts
        || (v_end + make_interval(mins => (select s.buffer_min from services s where s.id = p_services[i - 1])));
    end if;
  end loop;
  return v_starts;
end $$;

-- Every active staff member who does the service, least busy that day first (create_booking's "anyone" order), with
-- the reason they cannot take this person at p_start (null when they can). p_grid: the start must be on their grid.
create function _group_candidates(p_service_id uuid, p_gender gender, p_start timestamptz, p_grid boolean)
returns table (staff_id uuid, code text, n bigint)
language sql stable set search_path = public as $$
  select c.staff_id,
         coalesce(_slot_check(p_service_id, c.staff_id, p_start, p_gender),
                  case when p_grid and not _on_grid(c.staff_id, p_start, b.slot_interval_min) then 'off_grid' end),
         c.n
    from (select ss.staff_id,
                 (select count(*) from bookings k
                   where k.staff_id = ss.staff_id
                     and k.status in ('pending_payment', 'confirmed', 'completed', 'no_show')
                     and (k.starts_at at time zone 'Asia/Riyadh')::date = (p_start at time zone 'Asia/Riyadh')::date) as n
            from staff_services ss join staff st on st.id = ss.staff_id
           where ss.service_id = p_service_id and st.active) c
    cross join services sv
    join businesses b on b.id = sv.business_id
   where sv.id = p_service_id
   order by c.n, c.staff_id
$$;

-- A different staff member for each person, by backtracking (at most 6 people). p_ok holds, per person in order, the
-- staff who can take them (a JSON array of arrays of ids, in order of preference). Null when there is no way.
create function _group_match(p_ok jsonb, p_used uuid[] default '{}')
returns uuid[]
language plpgsql immutable set search_path = public as $$
declare
  v_i int := coalesce(cardinality(p_used), 0);
  v_s text;
  v_rest uuid[];
begin
  if v_i >= jsonb_array_length(p_ok) then return p_used; end if;
  for v_s in select x.s from jsonb_array_elements_text(p_ok -> v_i) with ordinality x(s, n) order by x.n loop
    if not (v_s::uuid = any(p_used)) then
      v_rest := _group_match(p_ok, p_used || v_s::uuid);
      if v_rest is not null then return v_rest; end if;
    end if;
  end loop;
  return null;
end $$;

-- Together, people who need a room need one each. Everyone starts at p_start, so a room free for a longer person is
-- free for every shorter one: per section, the k-th longest person needs at least k rooms free over their time. Rooms
-- count as taken as in _free_room.
create function _group_rooms_ok(p_services uuid[], p_start timestamptz)
returns boolean
language sql stable set search_path = public as $$
  with p as (
    select sv.section_id, _booking_end(sv.id, p_start) + make_interval(mins => sv.buffer_min) as busy
      from unnest(p_services) u(id) join services sv on sv.id = u.id
     where sv.needs_room
  ), r as (
    select row_number() over (partition by p.section_id order by p.busy desc) as need,
           (select count(*) from rooms rm
             where rm.section_id = p.section_id and rm.active
               and not exists (select 1 from bookings k
                                where k.room_id = rm.id
                                  and k.status in ('pending_payment', 'confirmed', 'completed')
                                  and k.busy_from < p.busy and k.busy_until > p_start)) as free
      from p
  )
  select coalesce(bool_and(r.free >= r.need), true) from r
$$;

-- ---------------------------------------------------------------- group slots
-- The starts on the calendar date p_date (Riyadh) where every person fits. p_people: [{service_id, gender}, ...].
-- The start is on the grid of the first person's staff (of everyone's staff, together); notice and days ahead as for
-- a single booking (_slot_check, per person at their own start).
create function group_slots(p_business_id uuid, p_people jsonb, p_date date, p_arrangement text)
returns table (start_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  v_services uuid[];
  v_genders gender[];
  v_together boolean := p_arrangement = 'together';
  v_interval int;
  v_t timestamptz;
  v_starts timestamptz[];
  v_staff uuid[];
  v_ok jsonb;
  v_fits boolean;
  v_i int;
begin
  v_services := _group_services(p_business_id, p_people, p_arrangement);
  select array_agg((x.e ->> 'gender')::gender order by x.n) into v_genders
    from jsonb_array_elements(p_people) with ordinality x(e, n);
  select b.slot_interval_min into v_interval from businesses b where b.id = p_business_id;
  for v_t in
    select distinct g.t
      from staff_services ss
      cross join generate_series(-1, 0) dd(off)
      cross join lateral _staff_shifts(ss.staff_id, p_date + dd.off) sh
      cross join lateral generate_series(sh.shift_start, sh.shift_end - interval '1 microsecond',
                                         make_interval(mins => v_interval)) g(t)
     where ss.service_id = v_services[1]
       and g.t >= (p_date::timestamp at time zone 'Asia/Riyadh')
       and g.t < ((p_date + 1)::timestamp at time zone 'Asia/Riyadh')
     order by g.t
  loop
    v_starts := _group_starts(v_services, v_t, p_arrangement);
    v_fits := cardinality(v_starts) = cardinality(v_services);
    v_ok := '[]';
    v_i := 1;
    while v_fits and v_i <= cardinality(v_services) loop
      v_staff := array(select c.staff_id
                         from _group_candidates(v_services[v_i], v_genders[v_i], v_starts[v_i], v_together or v_i = 1) c
                        where c.code is null
                        order by c.n, c.staff_id);
      v_fits := cardinality(v_staff) > 0;
      v_ok := v_ok || jsonb_build_array(to_jsonb(v_staff));
      v_i := v_i + 1;
    end loop;
    if v_fits and v_together then
      v_fits := _group_match(v_ok) is not null and _group_rooms_ok(v_services, v_t);
    end if;
    if v_fits then
      start_at := v_t;
      return next;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- group booking
-- p_people: [{service_id, name, gender, self}, ...]; at most one self, booked under the profile's name and gender (as a
-- booking for self). All or nothing: every check runs first and any failure raises, so nothing is stored. Codes, in
-- order: auth_required; invalid / group_unavailable (_group_services), invalid (self not a boolean, more than one self);
-- name_required, too_long (names, then notes); duplicate (two people with one name); unavailable (business not
-- approved, a service inactive); booking_limit (a group counts once); person_busy (any person, at their own time); the
-- first person nobody can take raises their reason as create_booking's "anyone" does (gender_required, gender_section,
-- prayer, staff_busy, off_grid, no_room, ...); staff_busy (together: no way to give everyone a different staff member);
-- no_room / staff_busy while storing (a room or the time taken meanwhile). Each row: source app, for_self per person,
-- the booker's phone, the group.
create function create_group_booking(p_business_id uuid, p_start timestamptz, p_arrangement text, p_people jsonb,
                                     p_notes text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  pr profiles%rowtype;
  v_biz businesses%rowtype;
  sv services%rowtype;
  v_together boolean := p_arrangement = 'together';
  v_count int;
  v_services uuid[];
  v_self boolean[];
  v_names text[];
  v_genders gender[];
  v_starts timestamptz[];
  v_ends timestamptz[];
  v_ok jsonb := '[]';
  v_firsts uuid[];
  v_cand uuid[];
  v_codes text[];
  v_c record;
  v_staff uuid[];
  v_order int[];
  v_busy timestamptz;
  v_room uuid;
  v_group uuid;
  v_con text;
  v_i int;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  v_services := _group_services(p_business_id, p_people, p_arrangement);
  v_count := cardinality(v_services);
  if exists (select 1 from jsonb_array_elements(p_people) x(e)
              where coalesce(jsonb_typeof(x.e -> 'self'), 'null') not in ('boolean', 'null')) then
    raise exception 'APP:invalid';
  end if;
  select array_agg(coalesce((x.e ->> 'self')::boolean, false) order by x.n),
         array_agg(x.e ->> 'name' order by x.n),
         array_agg((x.e ->> 'gender')::gender order by x.n)
    into v_self, v_names, v_genders
    from jsonb_array_elements(p_people) with ordinality x(e, n);
  if (select count(*) from unnest(v_self) s where s) > 1 then raise exception 'APP:invalid'; end if;

  select * into pr from profiles where id = v_uid;
  for v_i in 1 .. v_count loop
    if v_self[v_i] then v_names[v_i] := pr.full_name; v_genders[v_i] := pr.gender; end if;
    v_names[v_i] := btrim(coalesce(v_names[v_i], ''));
    if v_names[v_i] = '' then raise exception 'APP:name_required'; end if;
    if char_length(v_names[v_i]) > 80 then raise exception 'APP:too_long'; end if;
  end loop;
  if char_length(coalesce(p_notes, '')) > 500 then raise exception 'APP:too_long'; end if;
  if (select count(distinct lower(x.nm)) from unnest(v_names) x(nm)) < v_count then
    raise exception 'APP:duplicate';
  end if;

  -- Same locks as create_booking, in the same order: the business row, then the account.
  select * into v_biz from businesses where id = p_business_id for update;
  if v_biz.status <> 'approved' then raise exception 'APP:unavailable'; end if;
  if exists (select 1 from services s where s.id = any(v_services) and not s.active) then
    raise exception 'APP:unavailable';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  -- At most three upcoming app bookings per business; a group is one of them.
  if (select count(distinct coalesce(k.group_id, k.id)) from bookings k
       where k.business_id = p_business_id and k.booked_by = v_uid and k.source = 'app'
         and k.status in ('pending_payment', 'confirmed') and k.starts_at > now()) >= 3 then
    raise exception 'APP:booking_limit';
  end if;

  -- No person may hold another booking at their time, at any business (create_booking's rule, per person).
  v_starts := _group_starts(v_services, p_start, p_arrangement);
  for v_i in 1 .. cardinality(v_starts) loop
    v_ends[v_i] := _booking_end(v_services[v_i], v_starts[v_i]);
    if v_ends[v_i] is not null and exists (
         select 1 from bookings k
          where k.booked_by = v_uid and k.for_self = v_self[v_i]
            and (v_self[v_i] or lower(btrim(k.person_name)) = lower(v_names[v_i]))
            and k.status in ('pending_payment', 'confirmed')
            and tstzrange(k.starts_at, k.ends_at) && tstzrange(v_starts[v_i], v_ends[v_i])) then
      raise exception 'APP:person_busy';
    end if;
  end loop;

  -- Who can take each person (the chosen start on the staff member's grid: everyone's together, the first person's one
  -- after another). A person nobody can take raises their reason, as create_booking's "anyone" does.
  for v_i in 1 .. v_count loop
    if v_starts[v_i] is null then raise exception 'APP:prayer'; end if;
    v_cand := '{}';
    v_codes := '{}';
    for v_c in select c.staff_id, c.code
                 from _group_candidates(v_services[v_i], v_genders[v_i], v_starts[v_i], v_together or v_i = 1) c
                order by c.n, c.staff_id loop
      if v_c.code is null then v_cand := v_cand || v_c.staff_id; else v_codes := v_codes || v_c.code; end if;
    end loop;
    if cardinality(v_cand) = 0 then
      if 'off_grid' = any(v_codes) then raise exception 'APP:off_grid'; end if;
      if cardinality(v_codes) > 0 and (select count(distinct c) from unnest(v_codes) c) = 1 then
        raise exception 'APP:%', v_codes[1];
      end if;
      raise exception 'APP:staff_busy';
    end if;
    v_ok := v_ok || jsonb_build_array(to_jsonb(v_cand));
    v_firsts[v_i] := v_cand[1];
  end loop;

  if v_together then
    v_staff := _group_match(v_ok);
    if v_staff is null then raise exception 'APP:staff_busy'; end if;
  else
    v_staff := v_firsts;
  end if;

  insert into booking_groups (business_id, booked_by, arrangement)
  values (p_business_id, v_uid, p_arrangement)
  returning id into v_group;

  -- Together, the longest first, so each person's room is one the shorter ones could also have used; one after
  -- another, in order. Any failure here undoes the rows already stored.
  v_order := array(select x.i
                     from generate_series(1, v_count) x(i) join services s on s.id = v_services[x.i]
                    order by case when v_together then v_ends[x.i] + make_interval(mins => s.buffer_min) end desc, x.i);
  foreach v_i in array v_order loop
    select * into sv from services where id = v_services[v_i];
    v_busy := v_ends[v_i] + make_interval(mins => sv.buffer_min);
    v_room := null;
    if sv.needs_room then
      v_room := _free_room(sv.section_id, v_starts[v_i], v_busy);
      if v_room is null then raise exception 'APP:no_room'; end if;
    end if;
    begin
      insert into bookings (business_id, section_id, service_id, staff_id, room_id, booked_by, for_self,
                            person_name, person_phone, person_gender, source, starts_at, ends_at,
                            busy_until, price, status, notes, busy_from, group_id)
      values (sv.business_id, sv.section_id, sv.id, v_staff[v_i], v_room, v_uid, v_self[v_i],
              v_names[v_i], pr.phone, v_genders[v_i], 'app', v_starts[v_i], v_ends[v_i],
              v_busy, sv.price, 'confirmed', coalesce(p_notes, ''), v_starts[v_i], v_group);
    exception when exclusion_violation then
      get stacked diagnostics v_con = constraint_name;
      if v_con = 'bookings_room_no_overlap' then raise exception 'APP:no_room'; end if;
      raise exception 'APP:staff_busy';
    end;
  end loop;
  return v_group;
end $$;

-- ---------------------------------------------------------------- single bookings
-- 0033's create_booking with one change: the limit of three counts a group once (count distinct group or booking).
create or replace function create_booking(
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
  if (select count(distinct coalesce(k.group_id, k.id)) from bookings k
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

-- ---------------------------------------------------------------- status
-- 0024's set_booking_status with the group rule: cancelling one person (by the booker or the business) cancels every
-- person of the group still to come, and only them; the booker's free window counts from the group's first start.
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
    if now() >= b.starts_at then raise exception 'APP:too_late'; end if;
    select * into v_biz from businesses where id = b.business_id;
    -- A group is one booking: every person still to come is cancelled, and the free window counts from its first start.
    v_first := coalesce((select min(g.starts_at) from bookings g where g.group_id = b.group_id), b.starts_at);
    update bookings
       set status = p_status, cancelled_at = now(),
           late_cancel = (v_first - now() < make_interval(hours => v_biz.cancel_free_hours))
     where id = b.id or (group_id = b.group_id and status = 'confirmed' and starts_at > now());
  elsif p_status = 'cancelled_by_business' then
    update bookings set status = p_status, cancelled_at = now()
     where id = b.id or (group_id = b.group_id and status = 'confirmed' and starts_at > now());
  else
    if now() < b.starts_at then raise exception 'APP:too_early'; end if;
    update bookings set status = p_status where id = b.id;
  end if;
end $$;

-- ---------------------------------------------------------------- reads
-- 0033's business_bookings and my_bookings with the group at the end of each row: group_id, group_size (people in
-- the group) and, for the booker, group_arrangement. Null for a single booking.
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
  home_lng double precision, group_id uuid, group_size int)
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
         case when b.group_id is not null then (select count(*)::int from bookings g where g.group_id = b.group_id) end
    from bookings b
    join services sv on sv.id = b.service_id
    join staff st on st.id = b.staff_id
   where b.business_id = p_business_id
     and b.starts_at < p_to and b.ends_at > p_from
     and (p_staff_id is null or b.staff_id = p_staff_id)
     and (p_include_cancelled or b.status not in ('cancelled_by_customer', 'cancelled_by_business'))
   order by b.starts_at, b.id;
end $$;

drop function my_bookings(boolean, int, int);

create function my_bookings(p_upcoming boolean default true, p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, business_id uuid, business_name_ar text, business_name_en text, business_phone text,
  district text, cancel_free_hours int, service_name_ar text, service_name_en text, staff_name text,
  starts_at timestamptz, ends_at timestamptz, price numeric, status booking_status,
  for_self boolean, person_name text, late_cancel boolean, notes text,
  at_home boolean, travel_fee numeric, home_address text, home_lat double precision, home_lng double precision,
  group_id uuid, group_size int, group_arrangement text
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
         (select bg.arrangement from booking_groups bg where bg.id = bk.group_id)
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

-- ---------------------------------------------------------------- privileges
-- Internal helpers: nobody but the owner. Client functions: revoke the default, grant explicitly (anon may execute
-- create_group_booking only to receive APP:auth_required; group_slots is open like slots_on_date).
revoke all on function _guard_group_bookings() from public, anon, authenticated;
revoke all on function _group_services(uuid, jsonb, text) from public, anon, authenticated;
revoke all on function _group_starts(uuid[], timestamptz, text) from public, anon, authenticated;
revoke all on function _group_candidates(uuid, gender, timestamptz, boolean) from public, anon, authenticated;
revoke all on function _group_match(jsonb, uuid[]) from public, anon, authenticated;
revoke all on function _group_rooms_ok(uuid[], timestamptz) from public, anon, authenticated;
revoke all on function group_slots(uuid, jsonb, date, text) from public, anon, authenticated;
revoke all on function create_group_booking(uuid, timestamptz, text, jsonb, text) from public, anon, authenticated;
revoke all on function business_bookings(uuid, timestamptz, timestamptz, uuid, boolean) from public, anon, authenticated;
revoke all on function my_bookings(boolean, int, int) from public, anon, authenticated;
grant execute on function group_slots(uuid, jsonb, date, text) to anon, authenticated;
grant execute on function create_group_booking(uuid, timestamptz, text, jsonb, text) to anon, authenticated;
grant execute on function business_bookings(uuid, timestamptz, timestamptz, uuid, boolean) to anon, authenticated;
grant execute on function my_bookings(boolean, int, int) to anon, authenticated;
