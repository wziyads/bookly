create or replace function create_walk_in(
  p_service_id uuid, p_staff_id uuid, p_start timestamptz default now(), p_person_name text default ''
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  sv services%rowtype;
  st staff%rowtype;
  v_gender gender;
  v_end timestamptz;
  v_busy timestamptz;
  v_room uuid;
  v_id uuid;
  v_con text;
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
  if st.id is null or not sv.active or not st.active or st.business_id <> sv.business_id
     or not exists (select 1 from businesses where id = sv.business_id and status = 'approved') then
    raise exception 'APP:unavailable';
  end if;
  select gender into v_gender from sections where id = sv.section_id;
  if st.section_id <> sv.section_id then raise exception 'APP:gender_section'; end if;
  if sv.same_gender_staff and st.gender <> v_gender then raise exception 'APP:gender_staff'; end if;
  if not exists (select 1 from staff_services where staff_id = p_staff_id and service_id = p_service_id) then
    raise exception 'APP:staff_cannot';
  end if;

  perform 1 from businesses where id = sv.business_id for update;

  v_end := p_start + make_interval(mins => sv.duration_min);
  v_busy := v_end + make_interval(mins => sv.buffer_min);
  if exists (select 1 from bookings k
              where k.staff_id = p_staff_id
                and k.status in ('pending_payment', 'confirmed', 'completed', 'no_show')
                and k.starts_at < v_busy and k.busy_until > p_start) then
    raise exception 'APP:staff_busy';
  end if;
  if sv.needs_room then
    v_room := _free_room(sv.section_id, p_start, v_busy);
    if v_room is null then raise exception 'APP:no_room'; end if;
  end if;

  begin
    insert into bookings (business_id, section_id, service_id, staff_id, room_id, booked_by, for_self,
                          person_name, person_gender, source, starts_at, ends_at, busy_until, price, status)
    values (sv.business_id, sv.section_id, sv.id, p_staff_id, v_room, null, false,
            coalesce(p_person_name, ''), v_gender, 'walk_in', p_start, v_end, v_busy, sv.price, 'confirmed')
    returning id into v_id;
  exception when exclusion_violation then
    get stacked diagnostics v_con = constraint_name;
    if v_con = 'bookings_room_no_overlap' then raise exception 'APP:no_room'; end if;
    raise exception 'APP:staff_busy';
  end;
  return v_id;
end $$;
grant execute on function create_walk_in(uuid, uuid, timestamptz, text) to authenticated;
