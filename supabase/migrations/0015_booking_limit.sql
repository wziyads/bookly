-- Stops one account from filling a business's calendar: create_booking refuses a fourth upcoming
-- booking at the same business with APP:booking_limit. Walk-ins are not limited. The rest of the
-- function is unchanged from 0007; replacing it keeps its owner and grants.
create or replace function create_booking(
  p_service_id uuid, p_start timestamptz, p_staff_id uuid default null,
  p_person_name text default null, p_person_phone text default null,
  p_person_gender gender default null, p_notes text default ''
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  sv services%rowtype;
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

  perform 1 from businesses where id = sv.business_id for update;

  -- One account may hold at most three upcoming app bookings per business, whoever they are for.
  -- The row lock above makes the count safe against concurrent calls.
  if (select count(*) from bookings k
       where k.business_id = sv.business_id and k.booked_by = v_uid and k.source = 'app'
         and k.status in ('pending_payment', 'confirmed') and k.starts_at > now()) >= 3 then
    raise exception 'APP:booking_limit';
  end if;

  if p_staff_id is not null then
    v_code := _slot_check(p_service_id, p_staff_id, p_start, v_gender);
    if v_code is not null then raise exception 'APP:%', v_code; end if;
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
      v_code := _slot_check(p_service_id, v_cand.staff_id, p_start, v_gender);
      if v_code is null then v_staff := v_cand.staff_id; exit; end if;
      v_codes := v_codes || v_code;
    end loop;
    if v_staff is null then
      if cardinality(v_codes) > 0 and (select count(distinct c) from unnest(v_codes) c) = 1 then
        raise exception 'APP:%', v_codes[1];
      end if;
      raise exception 'APP:staff_busy';
    end if;
  end if;

  v_end := _booking_end(p_service_id, p_start);
  v_busy := v_end + make_interval(mins => sv.buffer_min);
  if sv.needs_room then
    v_room := _free_room(sv.section_id, p_start, v_busy);
    if v_room is null then raise exception 'APP:no_room'; end if;
  end if;

  begin
    insert into bookings (business_id, section_id, service_id, staff_id, room_id, booked_by, for_self,
                          person_name, person_phone, person_gender, source, starts_at, ends_at,
                          busy_until, price, status, notes)
    values (sv.business_id, sv.section_id, sv.id, v_staff, v_room, v_uid, v_for_self,
            v_name, v_phone, v_gender, 'app', p_start, v_end, v_busy, sv.price, 'confirmed',
            coalesce(p_notes, ''))
    returning id into v_id;
  exception when exclusion_violation then
    get stacked diagnostics v_con = constraint_name;
    if v_con = 'bookings_room_no_overlap' then raise exception 'APP:no_room'; end if;
    raise exception 'APP:staff_busy';
  end;
  return v_id;
end $$;
