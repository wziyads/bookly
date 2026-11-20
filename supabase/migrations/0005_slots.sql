create table bookings (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  section_id uuid not null,
  service_id uuid not null references services(id),
  staff_id uuid not null references staff(id),
  room_id uuid references rooms(id),
  booked_by uuid references profiles(id),
  for_self boolean not null default true,
  person_name text not null,
  person_phone text,
  person_gender gender not null,
  source booking_source not null default 'app',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  busy_until timestamptz not null,
  price numeric(10, 2) not null,
  status booking_status not null default 'confirmed',
  late_cancel boolean not null default false,
  notes text not null default '',
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  foreign key (section_id, business_id) references sections (id, business_id),
  check (starts_at < ends_at and ends_at <= busy_until),
  constraint bookings_staff_no_overlap exclude using gist (
    staff_id with =, tstzrange(starts_at, busy_until) with &&
  ) where (status in ('pending_payment', 'confirmed', 'completed', 'no_show')),
  constraint bookings_room_no_overlap exclude using gist (
    room_id with =, tstzrange(starts_at, busy_until) with &&
  ) where (status in ('pending_payment', 'confirmed', 'completed', 'no_show') and room_id is not null)
);
create index bookings_business_idx on bookings (business_id, starts_at);
create index bookings_booked_by_idx on bookings (booked_by, starts_at);
create index bookings_staff_idx on bookings (staff_id, starts_at);

create function _slot_check(p_service_id uuid, p_staff_id uuid, p_start timestamptz, p_person_gender gender)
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
begin
  select * into sv from services where id = p_service_id;
  select * into st from staff where id = p_staff_id;
  select * into b from businesses where id = sv.business_id;
  if sv.id is null or st.id is null or b.id is null
     or not sv.active or not st.active or b.status <> 'approved'
     or st.business_id <> sv.business_id then
    return 'unavailable';
  end if;
  if not exists (select 1 from staff_services where staff_id = p_staff_id and service_id = p_service_id) then
    return 'staff_cannot';
  end if;
  if p_person_gender is null then return 'gender_required'; end if;
  select gender into v_sec_gender from sections where id = sv.section_id;
  if p_person_gender <> v_sec_gender then return 'gender_section'; end if;
  if sv.same_gender_staff and st.gender <> p_person_gender then return 'gender_staff'; end if;
  if p_start < now() + make_interval(mins => b.min_notice_min) then return 'too_soon'; end if;
  v_day := (p_start at time zone 'Asia/Riyadh')::date;
  if v_day > (now() at time zone 'Asia/Riyadh')::date + b.max_days_ahead then return 'too_far'; end if;
  v_end := _booking_end(p_service_id, p_start);
  if v_end is null then return 'prayer'; end if;
  v_busy := v_end + make_interval(mins => sv.buffer_min);
  if not exists (
    select 1 from (select * from _staff_shifts(p_staff_id, v_day)
                   union all select * from _staff_shifts(p_staff_id, v_day - 1)) sh
     where sh.shift_start <= p_start and sh.shift_end >= v_busy) then
    return 'not_on_shift';
  end if;
  if exists (select 1 from time_off t
              where t.business_id = sv.business_id and (t.staff_id is null or t.staff_id = p_staff_id)
                and t.starts_at < v_busy and t.ends_at > p_start) then
    return 'time_off';
  end if;
  if exists (select 1 from bookings k
              where k.staff_id = p_staff_id
                and k.status in ('pending_payment', 'confirmed', 'completed', 'no_show')
                and k.starts_at < v_busy and k.busy_until > p_start) then
    return 'staff_busy';
  end if;
  if sv.needs_room and not exists (
    select 1 from rooms r
     where r.section_id = sv.section_id and r.active
       and not exists (select 1 from bookings k
                        where k.room_id = r.id
                          and k.status in ('pending_payment', 'confirmed', 'completed', 'no_show')
                          and k.starts_at < v_busy and k.busy_until > p_start)) then
    return 'no_room';
  end if;
  return null;
end $$;

create function available_slots(p_service_id uuid, p_day date, p_person_gender gender, p_staff_id uuid default null)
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
     where _slot_check(p_service_id, c.staff_id, c.t, p_person_gender) is null
  )
  select ok.t, _booking_end(p_service_id, ok.t), array_agg(ok.staff_id order by ok.staff_id)
    from ok group by ok.t order by ok.t;
$$;
grant execute on function available_slots(uuid, date, gender, uuid) to anon, authenticated;
