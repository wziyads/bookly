-- Plan 37: the time step stops building the whole previous day.
--
-- 0033's slots_on_date asked available_slots for the previous day and for the day itself, which runs _slot_check (about 15
-- queries) on every candidate of both days, and only then kept the rows starting on p_date. Here the two branches are
-- available_slots' own text (0033): the same candidates (staff_services, _staff_shifts, generate_series by the business's
-- step), the same _slot_check(..., p_at_home), the same grouping by start with array_agg(distinct staff_id), the same
-- _booking_end. The one change is that the date window moves onto the candidates, before _slot_check: the previous day
-- keeps candidates with t >= p_date 00:00 Riyadh, the day itself those with t < p_date + 1 00:00 Riyadh. The window is a
-- condition on t alone, so it picks the same candidates the old rows came from, and since a row's group is its t, grouping
-- the survivors gives the same rows. The two days stay two separately grouped branches joined by union all and ordered
-- by start, as before (a time present in both days still comes out as two rows). Same signature, result and grants
-- (create or replace keeps them). available_slots is untouched.
set lock_timeout = '5s';

create or replace function slots_on_date(p_service_id uuid, p_date date, p_person_gender gender, p_staff_id uuid default null,
                                         p_at_home boolean default false)
returns table (slot_start timestamptz, slot_end timestamptz, staff_ids uuid[])
language sql stable security definer set search_path = public as $$
  with sv as (
    select s.id, b.slot_interval_min as iv
      from services s join businesses b on b.id = s.business_id
     where s.id = p_service_id
  ),
  cand_prev as (
    select st.staff_id, g.t as t
      from (select ss.staff_id from staff_services ss
             where ss.service_id = p_service_id
               and (p_staff_id is null or ss.staff_id = p_staff_id)) st
      cross join sv
      cross join lateral _staff_shifts(st.staff_id, p_date - 1) sh
      cross join lateral generate_series(sh.shift_start, sh.shift_end - interval '1 microsecond',
                                         make_interval(mins => sv.iv)) g(t)
     where g.t >= (p_date::timestamp at time zone 'Asia/Riyadh')
  ),
  ok_prev as (
    select c.t, c.staff_id from cand_prev c
     where _slot_check(p_service_id, c.staff_id, c.t, p_person_gender, p_at_home) is null
  ),
  cand_day as (
    select st.staff_id, g.t as t
      from (select ss.staff_id from staff_services ss
             where ss.service_id = p_service_id
               and (p_staff_id is null or ss.staff_id = p_staff_id)) st
      cross join sv
      cross join lateral _staff_shifts(st.staff_id, p_date) sh
      cross join lateral generate_series(sh.shift_start, sh.shift_end - interval '1 microsecond',
                                         make_interval(mins => sv.iv)) g(t)
     where g.t < ((p_date + 1)::timestamp at time zone 'Asia/Riyadh')
  ),
  ok_day as (
    select c.t, c.staff_id from cand_day c
     where _slot_check(p_service_id, c.staff_id, c.t, p_person_gender, p_at_home) is null
  )
  select x.slot_start, x.slot_end, x.staff_ids
    from (
      select ok.t as slot_start, _booking_end(p_service_id, ok.t) as slot_end,
             array_agg(distinct ok.staff_id order by ok.staff_id) as staff_ids, 0 as part
        from ok_prev ok group by ok.t
      union all
      select ok.t, _booking_end(p_service_id, ok.t), array_agg(distinct ok.staff_id order by ok.staff_id), 1
        from ok_day ok group by ok.t
    ) x
   order by x.slot_start, x.part;
$$;
