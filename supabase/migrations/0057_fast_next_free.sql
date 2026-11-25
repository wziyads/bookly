-- Plan 36: the earliest free time on a card stops at the first free slot.
--
-- 0043's next_free_slots ran slots_on_date for every active service of a business, for each day, which builds every
-- candidate slot of the day (and of the previous day, for shifts past midnight) and runs _slot_check (about 15 queries)
-- on each, only to take min(). Here _first_free_slot builds the same candidates without checking them, orders them by
-- start, and returns the first that _slot_check accepts. The candidate set is the one slots_on_date / available_slots
-- (0033) build for every active non-site-visit service of the business in a section the person's gender may use (any
-- section at a pet clinic): the same staff_services links, the same step (businesses.slot_interval_min), the same
-- _staff_shifts of the day (starts on the day) and of the previous day (starts on the day, the after-midnight part).
-- Only the order and the early stop are new, plus one pure pruning: a candidate that starts before now + the business's
-- minimum notice, or on a day beyond its horizon, can only be refused by _slot_check (too_soon / too_far), so it is not
-- checked. slots_on_date and available_slots are untouched (the time step's lists keep using them).
-- next_free_slots is 0043's text with the per-day min() over slots_on_date replaced by _first_free_slot.
set lock_timeout = '5s';

create or replace function _first_free_slot(p_business_id uuid, p_day date, p_person_gender gender)
returns timestamptz
language plpgsql stable security definer set search_path = public as $$
declare
  r record;
begin
  for r in
    select c.service_id, c.staff_id, c.t
      from (
        select sv.id as service_id, ss.staff_id, g.t, b.min_notice_min, b.max_days_ahead
          from services sv
          join sections sc on sc.id = sv.section_id
          join businesses b on b.id = sv.business_id
          join staff_services ss on ss.service_id = sv.id
          cross join lateral (
            select g1.t
              from _staff_shifts(ss.staff_id, p_day - 1) sh
              cross join lateral generate_series(sh.shift_start, sh.shift_end - interval '1 microsecond',
                                                 make_interval(mins => b.slot_interval_min)) g1(t)
             where g1.t >= (p_day::timestamp at time zone 'Asia/Riyadh')
            union all
            select g2.t
              from _staff_shifts(ss.staff_id, p_day) sh
              cross join lateral generate_series(sh.shift_start, sh.shift_end - interval '1 microsecond',
                                                 make_interval(mins => b.slot_interval_min)) g2(t)
             where g2.t < ((p_day + 1)::timestamp at time zone 'Asia/Riyadh')
          ) g
         where sv.business_id = p_business_id and sv.active and sv.kind <> 'site_visit'
           and (sc.gender = p_person_gender or b.category_slug = 'pet_clinic')
      ) c
     where c.t >= now() + make_interval(mins => c.min_notice_min)
       and (c.t at time zone 'Asia/Riyadh')::date <= (now() at time zone 'Asia/Riyadh')::date + c.max_days_ahead
     order by c.t
  loop
    if _slot_check(r.service_id, r.staff_id, r.t, p_person_gender) is null then
      return r.t;
    end if;
  end loop;
  return null;
end $$;

-- 0043's next_free_slots with one change: the day's earliest free time comes from _first_free_slot.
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
      v_best := _first_free_slot(v_id, v_today + d, p_person_gender);
      exit when v_best is not null;
    end loop;
    if v_best is not null then
      business_id := v_id;
      slot_start := v_best;
      return next;
    end if;
  end loop;
end $$;

revoke all on function _first_free_slot(uuid, date, gender) from public, anon, authenticated;
revoke all on function next_free_slots(uuid[], gender, int) from public, anon, authenticated;
grant execute on function next_free_slots(uuid[], gender, int) to anon, authenticated;
