-- Plan 10: group bookings (spec 8.4 mode 3). For event services, one booker books 2 to 6 people at once: together
-- (everyone at the same start, each with a different staff member) or one after another (each next person starts when
-- the previous person's staff time ends: end plus buffer, any eligible staff, the same one allowed). Each person is an
-- ordinary booking row tied to a booking_groups row, so staff and room constraints, prayer rules, the calendar and every
-- business screen keep working per person. A group is one booking: created all or nothing, one place in the limit of
-- three, cancelled as a whole.
--
-- Redefined from their latest text with only the group change: create_booking (0033; the limit counts a group once),
-- set_booking_status (0024; cancelling one person cancels the group), business_bookings and my_bookings (0033; group
-- fields at the end), _notify_booking and _notif_text (0031; one message to the booker per group), _use_package (0032;
-- a guest in a group uses no package), submit_review and my_reviewable_bookings (0031; one review per group),
-- delete_my_account (0033) and business_clients (0022) (the booker's number on guests' rows).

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
-- staff time ends (end plus buffer); when a prayer is in the way of their service there, they start when that prayer
-- ends (the business's prayer windows, as _booking_end reads them, Jumu'ah length included), at most three times. The
-- list stops at a person whose service still cannot be placed, so it is shorter than the people then.
create function _group_starts(p_services uuid[], p_start timestamptz, p_arrangement text)
returns timestamptz[]
language plpgsql stable set search_path = public as $$
declare
  v_starts timestamptz[] := array[p_start];
  v_end timestamptz;
  v_t timestamptz;
  v_wait timestamptz;
  sv services%rowtype;
begin
  for i in 2 .. cardinality(p_services) loop
    if p_arrangement = 'together' then
      v_starts := v_starts || p_start;
    else
      v_end := _booking_end(p_services[i - 1], v_starts[i - 1]);
      exit when v_end is null;
      v_t := v_end + make_interval(mins => (select s.buffer_min from services s where s.id = p_services[i - 1]));
      select * into sv from services where id = p_services[i];
      for m in 1 .. 3 loop
        exit when _booking_end(sv.id, v_t) is not null;
        -- the first prayer in the way: for a service that runs through prayers, only one it would start inside
        select w.win_end into v_wait
          from _prayer_windows(sv.business_id, v_t, v_t + make_interval(mins => sv.duration_min)) w
         where not sv.through_prayer or w.win_start <= v_t
         order by w.win_start
         limit 1;
        exit when v_wait is null;
        v_t := v_wait;
        v_wait := null;
      end loop;
      v_starts := v_starts || v_t;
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

-- _group_match with the most constrained people first (fewest staff who can take them), which finds "no way" at once
-- when it is so; also no way at once when someone has no one, or when people with exactly the same choices outnumber
-- them. Same answer as _group_match whether a way exists; the staff come back in the people's order.
create function _group_assign(p_ok jsonb)
returns uuid[]
language plpgsql immutable set search_path = public as $$
declare
  v_order int[];
  v_match uuid[];
  v_out uuid[];
begin
  if exists (select 1 from jsonb_array_elements(p_ok) x(e) group by x.e
              having count(*) > min(jsonb_array_length(x.e))) then
    return null;
  end if;
  v_order := array(select x.n::int from jsonb_array_elements(p_ok) with ordinality x(e, n)
                    order by jsonb_array_length(x.e), x.n);
  v_match := _group_match((select jsonb_agg(p_ok -> (o.i - 1) order by o.k)
                             from unnest(v_order) with ordinality o(i, k)));
  if v_match is null then return null; end if;
  v_out := array_fill(null::uuid, array[cardinality(v_order)]);
  for k in 1 .. cardinality(v_order) loop
    v_out[v_order[k]] := v_match[k];
  end loop;
  return v_out;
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
  v_fits boolean;
  v_i int;
  v_seq int[];
  v_sets jsonb[];
  v_seen jsonb;
  v_key text;
begin
  v_services := _group_services(p_business_id, p_people, p_arrangement);
  select array_agg((x.e ->> 'gender')::gender order by x.n) into v_genders
    from jsonb_array_elements(p_people) with ordinality x(e, n);
  select b.slot_interval_min into v_interval from businesses b where b.id = p_business_id;
  -- People whose service the fewest staff do are looked at first: when someone has no one, the start is out at once.
  v_seq := array(select x.i from generate_subscripts(v_services, 1) x(i)
                  order by (select count(*) from staff_services ss join staff st on st.id = ss.staff_id
                             where ss.service_id = v_services[x.i] and st.active), x.i);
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
    v_sets := array_fill(null::jsonb, array[cardinality(v_services)]);
    v_seen := '{}';
    foreach v_i in array v_seq loop
      exit when not v_fits;
      -- people with the same service, gender and start have the same choices: looked up once
      v_key := concat_ws('/', v_services[v_i], v_genders[v_i], v_starts[v_i], v_together or v_i = 1);
      if v_seen ? v_key then
        v_sets[v_i] := v_seen -> v_key;
      else
        v_staff := array(select c.staff_id
                           from _group_candidates(v_services[v_i], v_genders[v_i], v_starts[v_i], v_together or v_i = 1) c
                          where c.code is null
                          order by c.n, c.staff_id);
        v_sets[v_i] := to_jsonb(v_staff);
        v_seen := v_seen || jsonb_build_object(v_key, v_sets[v_i]);
      end if;
      v_fits := jsonb_array_length(v_sets[v_i]) > 0;
    end loop;
    if v_fits and v_together then
      v_fits := _group_assign(to_jsonb(v_sets)) is not null and _group_rooms_ok(v_services, v_t);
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
    v_staff := _group_assign(v_ok);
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

-- ---------------------------------------------------------------- one booking: one message, one package use, one review
-- A group is one booking for its booker. Messages to the booker (confirmation, reminders, the business's cancellation,
-- the review request) go once per group, from the first person's row that queues them, and name the group ("group of
-- 3", at its first start); messages to the business stay per person. A guest's row carries the booker's phone, so it
-- never uses the booker's package. One review per group, on any person's row; the reviewable list shows one row.

-- True when another person's row of the group has already queued this kind of message.
create function _group_told(p_group uuid, p_booking uuid, p_kind notification_kind) returns boolean
language sql stable set search_path = public as $$
  select p_group is not null and exists (
    select 1 from bookings g join notifications x on x.booking_id = g.id
     where g.group_id = p_group and g.id <> p_booking and x.kind = p_kind)
$$;

-- 0031's _notify_booking: the booker's messages once per group; group SMS go to the booker as the booker's.
create or replace function _notify_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
  v_staff uuid;
  -- the person served, when they have the account; in a group, the booker (the phone on every person's row is theirs)
  v_person uuid := case when new.for_self or new.group_id is not null then new.booked_by end;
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
    if new.for_self or new.group_id is not null then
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
    elsif new.status = 'completed' and not _group_told(new.group_id, new.id, 'review_request') then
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

-- 0031's _notif_text: a group's messages name the group and its first start; a group's review request lapses once any
-- person's row is reviewed.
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
begin
  select * into n from notifications where id = p_id;
  if not found then return; end if;
  if n.user_id is not null then select coalesce(p.locale, 'ar') into loc from profiles p where p.id = n.user_id; end if;
  loc := coalesce(loc, 'ar');
  en := loc = 'en';

  if n.booking_id is not null then
    select * into k from bookings where id = n.booking_id;
    if not found then return; end if;
    select * into b from businesses where id = k.business_id;
    select case when en and coalesce(s.name_en, '') <> '' then s.name_en else s.name_ar end into svc from services s where s.id = k.service_id;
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
  biz := case when en and coalesce(b.name_en, '') <> '' then b.name_en else b.name_ar end;

  if n.kind = 'booking_confirmed' then
    if k.status <> 'confirmed' or k.starts_at <= p_now then return; end if;
    return query select
      case when en then 'Booking confirmed' else 'تم تأكيد حجزك' end,
      case when en then 'Booking confirmed: ' || svc || ' at ' || biz || ', ' || w || '.'
           else 'تم تأكيد حجزك: ' || svc || ' لدى ' || biz || '، ' || w || '.' end,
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
      case when en then coalesce(who || ' booked you: ', 'Booked for you: ') || svc || ' at ' || biz || ', ' || w || '.'
           else coalesce('حجز لك ' || who || ' موعدًا: ', 'حُجز لك موعد: ') || svc || ' لدى ' || biz || '، ' || w || '.' end,
      '/booking/' || k.id;
  elsif n.kind in ('reminder_24h', 'reminder_2h') then
    -- Only while the booking still stands, starts later, and has not been moved further away.
    if k.status <> 'confirmed' or k.starts_at <= p_now
       or k.starts_at > p_now + (case when n.kind = 'reminder_24h' then interval '26 hours' else interval '3 hours' end) then
      return;
    end if;
    return query select
      case when en then 'Appointment reminder' else 'تذكير بموعدك' end,
      case when en then 'Reminder: your appointment is ' || w || ' at ' || biz || ' (' || svc || ').'
           else 'تذكير: موعدك ' || w || ' لدى ' || biz || ' (' || svc || ').' end,
      '/booking/' || k.id;
  elsif n.kind = 'cancelled_by_business' then
    if k.status <> 'cancelled_by_business' then return; end if;
    return query select
      case when en then 'Booking cancelled' else 'أُلغي حجزك' end,
      case when en then biz || ' cancelled your booking ' || w || ' (' || svc || '). Sorry about that.'
           else 'أُلغي حجزك لدى ' || biz || ' ' || w || ' (' || svc || '). نعتذر عن ذلك.' end,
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
  end if;
end $$;

-- 0032's _use_package: a guest's row in a group uses nothing.
create or replace function _use_package() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_pkg uuid;
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    -- A guest in a group carries the booker's phone, not their own: they never use the booker's package.
    if new.person_phone is null or (new.group_id is not null and not new.for_self)
       or exists (select 1 from package_uses where booking_id = new.id) then return new; end if;
    select p.id into v_pkg from packages p
     where p.business_id = new.business_id and p.phone = new.person_phone and p.service_id = new.service_id
       and p.closed_at is null and p.sessions_used < p.sessions_total
       and (p.expires_on is null or p.expires_on >= (new.starts_at at time zone 'Asia/Riyadh')::date)
       -- A visit from before the day the package was sold never uses it.
       and (new.starts_at at time zone 'Asia/Riyadh')::date >= (p.created_at at time zone 'Asia/Riyadh')::date
     order by p.created_at, p.id
     limit 1
     for update;
    if v_pkg is not null then
      insert into package_uses (package_id, booking_id) values (v_pkg, new.id);
      update packages set sessions_used = sessions_used + 1 where id = v_pkg;
    end if;
  elsif old.status = 'completed' and new.status is distinct from 'completed' then
    with gone as (delete from package_uses where booking_id = new.id returning package_id)
    update packages set sessions_used = greatest(sessions_used - 1, 0) where id in (select package_id from gone);
  end if;
  return new;
exception when others then
  raise warning 'use_package %: %', new.id, sqlerrm;
  return new;
end $$;

-- 0031's submit_review and my_reviewable_bookings: one review per group.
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
   where id = p_booking_id and booked_by = auth.uid() and status = 'completed' and ends_at >= now() - interval '30 days';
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
     and not exists (select 1 from reviews r join bookings g on g.id = r.booking_id
                      where g.id = k.id or g.group_id = k.group_id)
     -- a group once: the row of its first person who can still be reviewed
     and not exists (select 1 from bookings g
                      where g.group_id = k.group_id and g.booked_by = k.booked_by and g.status = 'completed'
                        and g.ends_at >= now() - interval '30 days' and (g.starts_at, g.id) < (k.starts_at, k.id))
     and not coalesce(is_business_owner(k.business_id), false) and not coalesce(is_business_staff(k.business_id), false);
end $$;

-- ---------------------------------------------------------------- the booker's number on guests' rows
-- Every person's row in a group carries the booker's phone. 0033's delete_my_account also clears it from the guests'
-- rows of the groups the account booked; 0022's business_clients leaves those rows out, so the booker is the client
-- (through their own row, once per group visit) and no guest is listed under the booker's number.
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
  -- A group's guests carry the booker's number, not their own: it goes with the booker.
  update bookings set person_phone = null where booked_by = v_uid and group_id is not null and not for_self;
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

create or replace function business_clients(p_business_id uuid, p_search text default null, p_limit int default 50, p_offset int default 0)
returns table (phone text, name text, visits int, no_shows int, upcoming int, last_visit timestamptz, note text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_digits text;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  v_digits := nullif(regexp_replace(translate(coalesce(v_q, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '[^0-9]', '', 'g'), '');
  return query
  with g as (
    select k.person_phone as ph,
           (array_agg(k.person_name order by k.starts_at desc, k.created_at desc))[1] as nm,
           (count(*) filter (where k.status = 'completed'))::int as v,
           (count(*) filter (where k.status = 'no_show'))::int as ns,
           (count(*) filter (where k.status = 'confirmed' and k.starts_at > now()))::int as up,
           max(k.starts_at) filter (where k.status = 'completed') as lv
      from bookings k
     where k.business_id = p_business_id and k.person_phone is not null
       -- a group's guest carries the booker's number: the booker is the client, through their own row
       and not (k.group_id is not null and not k.for_self)
     group by k.person_phone)
  select g.ph, g.nm, g.v, g.ns, g.up, g.lv, coalesce(n.note, '')
    from g
    left join client_notes n on n.business_id = p_business_id and n.phone = g.ph
   where v_q is null
      or strpos(lower(g.nm), lower(v_q)) > 0
      or (v_digits is not null and strpos(g.ph, v_digits) > 0)
   order by g.lv desc nulls last, g.nm, g.ph
   limit greatest(1, least(coalesce(p_limit, 50), 100))
   offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- ---------------------------------------------------------------- privileges
-- Internal helpers: nobody but the owner. Client functions: revoke the default, grant explicitly (anon may execute
-- create_group_booking only to receive APP:auth_required; group_slots is open like slots_on_date).
revoke all on function _guard_group_bookings() from public, anon, authenticated;
revoke all on function _group_services(uuid, jsonb, text) from public, anon, authenticated;
revoke all on function _group_starts(uuid[], timestamptz, text) from public, anon, authenticated;
revoke all on function _group_candidates(uuid, gender, timestamptz, boolean) from public, anon, authenticated;
revoke all on function _group_match(jsonb, uuid[]) from public, anon, authenticated;
revoke all on function _group_assign(jsonb) from public, anon, authenticated;
revoke all on function _group_rooms_ok(uuid[], timestamptz) from public, anon, authenticated;
revoke all on function _group_told(uuid, uuid, notification_kind) from public, anon, authenticated;
revoke all on function group_slots(uuid, jsonb, date, text) from public, anon, authenticated;
revoke all on function create_group_booking(uuid, timestamptz, text, jsonb, text) from public, anon, authenticated;
revoke all on function business_bookings(uuid, timestamptz, timestamptz, uuid, boolean) from public, anon, authenticated;
revoke all on function my_bookings(boolean, int, int) from public, anon, authenticated;
grant execute on function group_slots(uuid, jsonb, date, text) to anon, authenticated;
grant execute on function create_group_booking(uuid, timestamptz, text, jsonb, text) to anon, authenticated;
grant execute on function business_bookings(uuid, timestamptz, timestamptz, uuid, boolean) to anon, authenticated;
grant execute on function my_bookings(boolean, int, int) to anon, authenticated;
