-- Plan 23: a site visit is a slot at the venue, so it is refused (venue_busy) while the venue is booked for an event
-- (pending_payment, confirmed or completed, any section: visitors would tour the hall mid-event) or closed (the whole
-- venue, or one session's hours; so is a venue whose every section with a capacity is closed; a closure of some sections
-- leaves the venue open). Ordinary services are not asked.
-- Indexes: venue_bookings_business_idx (business_id, starts_at), bounded to events starting within 24 hours before the
-- visit (an event lasts at most 24 hours); venue_price_overrides_no_overlap, whose gist index leads with business_id, and
-- venue_sessions' primary key. Nothing scans a whole table.
create function _venue_unavailable(p_business_id uuid, p_start timestamptz, p_end timestamptz)
returns boolean
language sql stable set search_path = public as $$
  with cl as (
    -- the closures whose day or session hours overlap the visit (a section's, or the whole venue's when section_id is null)
    select o.section_id
      from venue_price_overrides o
      left join venue_sessions s on s.id = o.session_id and s.business_id = o.business_id
      cross join lateral generate_series(
        greatest(o.starts_on, ((p_start at time zone 'Asia/Riyadh')::date) - 1)::timestamp,
        least(o.ends_on, ((p_end - interval '1 microsecond') at time zone 'Asia/Riyadh')::date)::timestamp, interval '1 day') g(d)
     where o.business_id = p_business_id and o.closed
       and o.ends_on >= ((p_start at time zone 'Asia/Riyadh')::date) - 1
       and o.starts_on <= ((p_end - interval '1 microsecond') at time zone 'Asia/Riyadh')::date
       and (o.session_id is null or s.id is not null)
       and p_start < case when o.session_id is null then (g.d::date + 1)::timestamp at time zone 'Asia/Riyadh'
                          else (g.d::date + s.end_time + case when s.end_time <= s.start_time then interval '1 day' else interval '0' end)
                               at time zone 'Asia/Riyadh' end
       and p_end > case when o.session_id is null then g.d::date::timestamp at time zone 'Asia/Riyadh'
                        else (g.d::date + s.start_time) at time zone 'Asia/Riyadh' end)
  select exists (
    select 1 from venue_bookings k
     where k.business_id = p_business_id and k.status in ('pending_payment', 'confirmed', 'completed')
       and k.starts_at > p_start - interval '24 hours' and k.starts_at < p_end and k.ends_at > p_start)
  or exists (select 1 from cl where cl.section_id is null)
  or (exists (select 1 from sections sc where sc.business_id = p_business_id and sc.capacity is not null)
      and not exists (select 1 from sections sc
                       where sc.business_id = p_business_id and sc.capacity is not null
                         and not exists (select 1 from cl where cl.section_id = sc.id)));
$$;

-- 0043's _slot_check with one change: the site-visit venue check.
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

revoke all on function _venue_unavailable(uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function _slot_check(uuid, uuid, timestamptz, gender, boolean) from public, anon, authenticated;
