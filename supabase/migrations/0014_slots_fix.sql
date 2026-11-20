-- Fixes from the final review.
-- 1. available_slots: overlapping shift rows must not list the same staff id twice (distinct).
--    create or replace keeps the existing execute grants (anon, authenticated).
-- 2. The three internal prayer functions pin search_path (bodies and signatures unchanged from
--    0004_prayer.sql and 0005_prayer_fix.sql). create or replace keeps them ungranted.

create or replace function available_slots(p_service_id uuid, p_day date, p_person_gender gender, p_staff_id uuid default null)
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
  select ok.t, _booking_end(p_service_id, ok.t), array_agg(distinct ok.staff_id order by ok.staff_id)
    from ok group by ok.t order by ok.t;
$$;

create or replace function _prayer_windows(p_business_id uuid, p_from timestamptz, p_to timestamptz)
returns table (win_start timestamptz, win_end timestamptz)
language sql stable set search_path = public as $$
  select w.s, w.s + make_interval(mins => w.m)
  from businesses b
  join prayer_times pt on pt.city_id = b.city_id
   and pt.day between ((p_from at time zone 'Asia/Riyadh')::date - 1)
                  and ((p_to at time zone 'Asia/Riyadh')::date + 1),
  lateral (
    select v.s,
           case when v.is_dhuhr and extract(dow from pt.dhuhr at time zone 'Asia/Riyadh') = 5
                then b.jumuah_minutes else b.prayer_minutes end as m
    from (values (pt.fajr, false), (pt.dhuhr, true), (pt.asr, false),
                 (pt.maghrib, false), (pt.isha, false)) as v(s, is_dhuhr)
  ) w
  where b.id = p_business_id
    and b.closes_for_prayer
    and w.s < p_to
    and w.s + make_interval(mins => w.m) > p_from
  order by w.s
$$;

create or replace function _prayer_data_ok(p_business_id uuid, p_from timestamptz, p_to timestamptz)
returns boolean
language sql stable set search_path = public as $$
  select coalesce((
    select not b.closes_for_prayer or not exists (
      select 1
      from generate_series((p_from at time zone 'Asia/Riyadh')::date,
                           ((greatest(p_to, p_from + interval '1 microsecond') - interval '1 microsecond')
                              at time zone 'Asia/Riyadh')::date,
                           interval '1 day') g(d)
      where not exists (select 1 from prayer_times pt
                        where pt.city_id = b.city_id and pt.day = g.d::date)
    )
    from businesses b where b.id = p_business_id
  ), false)
$$;

create or replace function _booking_end(p_service_id uuid, p_start timestamptz)
returns timestamptz
language plpgsql stable set search_path = public as $$
declare
  v_biz uuid;
  v_dur int;
  v_through boolean;
  v_max_pause int;
  v_end timestamptz;
  w record;
begin
  select s.business_id, s.duration_min, s.through_prayer,
         greatest(b.prayer_minutes, b.jumuah_minutes)
    into v_biz, v_dur, v_through, v_max_pause
    from services s join businesses b on b.id = s.business_id
   where s.id = p_service_id;
  if not found then return null; end if;

  v_end := p_start + make_interval(mins => v_dur);

  if exists (select 1 from _prayer_windows(v_biz, p_start, p_start + interval '1 microsecond')
              where win_start <= p_start and win_end > p_start) then
    return null;
  end if;

  if not v_through then
    if not _prayer_data_ok(v_biz, p_start, v_end) then return null; end if;
    if exists (select 1 from _prayer_windows(v_biz, p_start, v_end)) then return null; end if;
    return v_end;
  end if;

  for w in select * from _prayer_windows(v_biz, p_start, v_end + make_interval(mins => 5 * v_max_pause))
           where win_start >= p_start order by win_start loop
    exit when w.win_start >= v_end;
    v_end := v_end + (w.win_end - w.win_start);
  end loop;

  -- Windows on uncovered dates are absent; they matter only if the final end
  -- reaches such a date, which this check catches.
  if not _prayer_data_ok(v_biz, p_start, v_end) then return null; end if;
  return v_end;
end $$;
