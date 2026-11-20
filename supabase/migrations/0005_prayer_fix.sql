-- Fix: check prayer data against the actual final booking end, not a worst case.
create or replace function _booking_end(p_service_id uuid, p_start timestamptz)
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
