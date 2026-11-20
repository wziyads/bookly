-- Prayer windows and booking end time.

create function _prayer_windows(p_business_id uuid, p_from timestamptz, p_to timestamptz)
returns table (win_start timestamptz, win_end timestamptz)
language sql stable as $$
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

create function _prayer_data_ok(p_business_id uuid, p_from timestamptz, p_to timestamptz)
returns boolean
language sql stable as $$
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

create function _booking_end(p_service_id uuid, p_start timestamptz)
returns timestamptz
language plpgsql stable as $$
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

  -- Data must cover every Riyadh date the booking can touch: the end plus
  -- at most five pauses (one per prayer) of the longest kind.
  if not _prayer_data_ok(v_biz, p_start,
       case when v_through then v_end + make_interval(mins => 5 * v_max_pause) else v_end end) then
    return null;
  end if;

  if exists (select 1 from _prayer_windows(v_biz, p_start, p_start + interval '1 microsecond')
              where win_start <= p_start and win_end > p_start) then
    return null;
  end if;

  if not v_through then
    if exists (select 1 from _prayer_windows(v_biz, p_start, v_end)) then return null; end if;
    return v_end;
  end if;

  for w in select * from _prayer_windows(v_biz, p_start, v_end + make_interval(mins => 5 * v_max_pause))
           where win_start >= p_start order by win_start loop
    exit when w.win_start >= v_end;
    v_end := v_end + (w.win_end - w.win_start);
  end loop;
  return v_end;
end $$;
