-- Plan 24: a walk-in at a size-priced service (a pet clinic's grooming) records the price of the pet's size instead of
-- the service's lowest price. 0043's create_walk_in with one optional trailing parameter, p_size, and one change: the
-- price. A size must be small, medium or large and the service must have size prices, else invalid; without a size the
-- price is the service's, as before. A walk-in still carries no pet.
drop function create_walk_in(uuid, uuid, timestamptz, text, text);

create or replace function create_walk_in(
  p_service_id uuid, p_staff_id uuid, p_start timestamptz default now(),
  p_person_name text default '', p_person_phone text default null, p_size text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  sv services%rowtype;
  st staff%rowtype;
  v_gender gender;
  v_name text := btrim(coalesce(p_person_name, ''));
  v_phone text := nullif(normalize_phone(translate(p_person_phone, '٠١٢٣٤٥٦٧٨٩', '0123456789')), '');
  v_end timestamptz;
  v_busy timestamptz;
  v_room uuid;
  v_id uuid;
  v_con text;
  v_price numeric;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  select * into sv from services where id = p_service_id;
  if sv.id is null then raise exception 'APP:unavailable'; end if;
  select * into st from staff where id = p_staff_id;
  if not (is_business_owner(sv.business_id)
          or coalesce(st.id is not null and st.business_id = sv.business_id
                      and st.profile_id = v_uid and is_business_staff(sv.business_id), false)) then
    raise exception 'APP:forbidden';
  end if;
  if st.id is null or not sv.active or sv.kind = 'site_visit' or not st.active or st.business_id <> sv.business_id
     or not exists (select 1 from businesses where id = sv.business_id and status = 'approved') then
    raise exception 'APP:unavailable';
  end if;
  if p_size is not null then
    if p_size not in ('small', 'medium', 'large') or sv.size_prices is null then raise exception 'APP:invalid'; end if;
    v_price := (sv.size_prices ->> p_size)::numeric;
  end if;
  if char_length(v_name) > 80 then raise exception 'APP:too_long'; end if;
  if v_phone is not null and v_phone !~ '^\+9665[0-9]{8}$' then raise exception 'APP:invalid_phone'; end if;
  select gender into v_gender from sections where id = sv.section_id;
  if st.section_id <> sv.section_id then raise exception 'APP:gender_section'; end if;
  if sv.same_gender_staff and st.gender <> v_gender
     and (select category_slug from businesses where id = sv.business_id) is distinct from 'pet_clinic' then
    raise exception 'APP:gender_staff';
  end if;
  if not exists (select 1 from staff_services where staff_id = p_staff_id and service_id = p_service_id) then
    raise exception 'APP:staff_cannot';
  end if;

  perform 1 from businesses where id = sv.business_id for update;

  v_end := p_start + make_interval(mins => sv.duration_min);
  v_busy := v_end + make_interval(mins => sv.buffer_min);
  if exists (select 1 from bookings k
              where k.staff_id = p_staff_id
                and k.status in ('pending_payment', 'confirmed', 'completed')
                and k.busy_from < v_busy and k.busy_until > p_start) then
    raise exception 'APP:staff_busy';
  end if;
  if sv.needs_room then
    v_room := _free_room(sv.section_id, p_start, v_busy);
    if v_room is null then raise exception 'APP:no_room'; end if;
  end if;

  begin
    insert into bookings (business_id, section_id, service_id, staff_id, room_id, booked_by, for_self,
                          person_name, person_phone, person_gender, source, starts_at, ends_at, busy_until,
                          price, status)
    values (sv.business_id, sv.section_id, sv.id, p_staff_id, v_room, null, false,
            v_name, v_phone, v_gender, 'walk_in', p_start, v_end, v_busy, coalesce(v_price, sv.price), 'confirmed')
    returning id into v_id;
  exception when exclusion_violation then
    get stacked diagnostics v_con = constraint_name;
    if v_con = 'bookings_room_no_overlap' then raise exception 'APP:no_room'; end if;
    raise exception 'APP:staff_busy';
  end;
  return v_id;
end $$;

revoke all on function create_walk_in(uuid, uuid, timestamptz, text, text, text) from public, anon, authenticated;
grant execute on function create_walk_in(uuid, uuid, timestamptz, text, text, text) to anon, authenticated;
