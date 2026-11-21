-- One place at a time per person, made safe under concurrency and renames.
-- create_booking is replaced (same signature, so owner and grants are kept); the body is 0016's
-- plus a per-account advisory lock and a self-booking match that ignores the stored name.
create or replace function create_booking(
  p_service_id uuid, p_start timestamptz, p_staff_id uuid default null,
  p_person_name text default null, p_person_phone text default null,
  p_person_gender gender default null, p_notes text default ''
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  sv services%rowtype;
  v_interval int;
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

  v_name := btrim(coalesce(v_name, ''));
  if v_name = '' then raise exception 'APP:name_required'; end if;
  if char_length(v_name) > 80 then raise exception 'APP:too_long'; end if;
  if char_length(coalesce(p_notes, '')) > 500 then raise exception 'APP:too_long'; end if;
  if not v_for_self and p_person_phone is not null and v_phone !~ '^\+9665\d{8}$' then
    raise exception 'APP:invalid_phone';
  end if;

  perform 1 from businesses where id = sv.business_id for update;
  select slot_interval_min into v_interval from businesses where id = sv.business_id;

  -- One place at a time per person must hold across businesses too, so serialise this account's
  -- bookings. Lock order is always business first, then account, so two calls cannot deadlock.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  -- One account may hold at most three upcoming app bookings per business, whoever they are for.
  -- The row lock above makes the count safe against concurrent calls.
  if (select count(*) from bookings k
       where k.business_id = sv.business_id and k.booked_by = v_uid and k.source = 'app'
         and k.status in ('pending_payment', 'confirmed') and k.starts_at > now()) >= 3 then
    raise exception 'APP:booking_limit';
  end if;

  -- The same person cannot hold two overlapping bookings, at any business.
  v_end := _booking_end(p_service_id, p_start);
  if v_end is not null and exists (
       select 1 from bookings k
        where k.booked_by = v_uid and k.for_self = v_for_self
          and (v_for_self or lower(btrim(k.person_name)) = lower(btrim(v_name)))
          and k.status in ('pending_payment', 'confirmed')
          and tstzrange(k.starts_at, k.ends_at) && tstzrange(p_start, v_end)) then
    raise exception 'APP:person_busy';
  end if;

  if p_staff_id is not null then
    v_code := _slot_check(p_service_id, p_staff_id, p_start, v_gender);
    if v_code is not null then raise exception 'APP:%', v_code; end if;
    if not _on_grid(p_staff_id, p_start, v_interval) then raise exception 'APP:off_grid'; end if;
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
      if v_code is null and not _on_grid(v_cand.staff_id, p_start, v_interval) then v_code := 'off_grid'; end if;
      if v_code is null then v_staff := v_cand.staff_id; exit; end if;
      v_codes := v_codes || v_code;
    end loop;
    if v_staff is null then
      if 'off_grid' = any(v_codes) then raise exception 'APP:off_grid'; end if;
      if cardinality(v_codes) > 0 and (select count(distinct c) from unnest(v_codes) c) = 1 then
        raise exception 'APP:%', v_codes[1];
      end if;
      raise exception 'APP:staff_busy';
    end if;
  end if;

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
