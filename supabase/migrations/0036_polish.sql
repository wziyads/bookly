-- Plan 12 (wave 1b polish). Each function is its latest text with only the change named here.
--
-- set_booking_status (0034): for a home visit the customer's "too late" point and free-cancel window count from when the
-- staff member leaves (busy_from), not from the start; for a group of home visits, from the group's first departure.
-- A visit in the shop counts from its start as before; the business may cancel or mark as before.
-- client_history (0033): leaves out group guests' rows (they carry the booker's number), the rule of business_clients
-- (0034). The result columns are unchanged, so it is replaced in place and keeps its grants.
-- my_bookings (0034): busy_from at the end of each row, for the customer's cancel copy (the start for a shop visit).

-- ---------------------------------------------------------------- status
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
    -- A home visit counts from when the staff member leaves (busy_from); a visit in the shop from its start.
    if now() >= (case when b.at_home then b.busy_from else b.starts_at end) then raise exception 'APP:too_late'; end if;
    select * into v_biz from businesses where id = b.business_id;
    -- A group is one booking: every person still to come is cancelled, and the free window counts from its first start
    -- (for home visits, its first departure).
    v_first := coalesce((select min(case when g.at_home then g.busy_from else g.starts_at end)
                           from bookings g where g.group_id = b.group_id),
                        case when b.at_home then b.busy_from else b.starts_at end);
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
create or replace function client_history(p_business_id uuid, p_phone text)
returns table (
  id uuid, service_id uuid, service_name_ar text, service_name_en text, staff_id uuid, staff_name text,
  room_id uuid, starts_at timestamptz, ends_at timestamptz, busy_until timestamptz, status booking_status,
  source booking_source, person_first_name text, person_name text, person_phone text, person_gender gender,
  notes text, price numeric, late_cancel boolean, conflict boolean,
  busy_from timestamptz, at_home boolean, travel_fee numeric, home_address text, home_lat double precision,
  home_lng double precision)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  return query
  select b.id, b.service_id, sv.name_ar, sv.name_en, b.staff_id, st.name, b.room_id,
         b.starts_at, b.ends_at, b.busy_until, b.status, b.source,
         split_part(btrim(b.person_name), ' ', 1), b.person_name, b.person_phone, b.person_gender, b.notes,
         b.price, b.late_cancel,
         _booking_conflict(b.status, b.source, b.business_id, b.staff_id, st.active, b.busy_from, b.busy_until),
         b.busy_from, b.at_home, b.travel_fee, b.home_address, b.home_lat, b.home_lng
    from bookings b
    join services sv on sv.id = b.service_id
    join staff st on st.id = b.staff_id
   where b.business_id = p_business_id and b.person_phone = _client_phone(p_phone)
     -- a group's guest carries the booker's number: the booker's history shows their own row only
     and not (b.group_id is not null and not b.for_self)
   order by b.starts_at desc, b.id;
end $$;

drop function my_bookings(boolean, int, int);

create function my_bookings(p_upcoming boolean default true, p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, business_id uuid, business_name_ar text, business_name_en text, business_phone text,
  district text, cancel_free_hours int, service_name_ar text, service_name_en text, staff_name text,
  starts_at timestamptz, ends_at timestamptz, price numeric, status booking_status,
  for_self boolean, person_name text, late_cancel boolean, notes text,
  at_home boolean, travel_fee numeric, home_address text, home_lat double precision, home_lng double precision,
  group_id uuid, group_size int, group_arrangement text, busy_from timestamptz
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
         (select bg.arrangement from booking_groups bg where bg.id = bk.group_id),
         bk.busy_from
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
-- my_bookings was dropped to change its result: the same privileges as 0034 gave it.
revoke all on function my_bookings(boolean, int, int) from public, anon, authenticated;
grant execute on function my_bookings(boolean, int, int) to anon, authenticated;
