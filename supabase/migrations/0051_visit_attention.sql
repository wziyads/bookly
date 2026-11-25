-- Plan 27: a site visit booked before an event or closure that overlaps it needs attention. 0022's _booking_conflict
-- gains a fourth alternative, _venue_unavailable (0047), over the booking's busy window. A business with no
-- venue sections or events (a barber) always gets false.
create or replace function _booking_conflict(
  p_status booking_status, p_source booking_source, p_business_id uuid, p_staff_id uuid, p_staff_active boolean,
  p_start timestamptz, p_busy_until timestamptz) returns boolean
language sql stable set search_path = public as $$
  select p_status = 'confirmed' and p_source = 'app' and (
    not p_staff_active
    or exists (select 1 from time_off t
                where t.business_id = p_business_id
                  and (t.staff_id is null or t.staff_id = p_staff_id)
                  and t.starts_at < p_busy_until and t.ends_at > p_start)
    or not exists (
      select 1 from (
        select * from _staff_shifts(p_staff_id, (p_start at time zone 'Asia/Riyadh')::date)
        union all
        select * from _staff_shifts(p_staff_id, (p_start at time zone 'Asia/Riyadh')::date - 1)) sh
       where sh.shift_start <= p_start and sh.shift_end >= p_busy_until)
    or _venue_unavailable(p_business_id, p_start, p_busy_until))
$$;

revoke all on function _booking_conflict(booking_status, booking_source, uuid, uuid, boolean, timestamptz, timestamptz) from public, anon, authenticated;
