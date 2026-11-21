-- Plan 3, Task 4: the owner's client list, visit history and private notes.
-- Clients are people who booked with a phone number; notes belong to the business.

-- One definition of "needs attention", shared by the calendar and the client history.
create function _booking_conflict(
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
       where sh.shift_start <= p_start and sh.shift_end >= p_busy_until))
$$;

create or replace function business_bookings(
  p_business_id uuid, p_from timestamptz, p_to timestamptz,
  p_staff_id uuid default null, p_include_cancelled boolean default false)
returns table (
  id uuid, service_id uuid, service_name_ar text, service_name_en text, staff_id uuid, staff_name text,
  room_id uuid, starts_at timestamptz, ends_at timestamptz, busy_until timestamptz, status booking_status,
  source booking_source, person_first_name text, person_name text, person_phone text, person_gender gender,
  notes text, price numeric, late_cancel boolean, conflict boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  v_owner boolean;
  v_mine uuid[];
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  v_owner := coalesce(is_business_owner(p_business_id), false);
  select array_agg(s.id) into v_mine from staff s
   where s.business_id = p_business_id and s.profile_id = auth.uid() and s.active;
  if not v_owner and v_mine is null then raise exception 'APP:forbidden'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '31 days' then
    raise exception 'APP:invalid';
  end if;
  return query
  select b.id, b.service_id, sv.name_ar, sv.name_en, b.staff_id, st.name, b.room_id,
         b.starts_at, b.ends_at, b.busy_until, b.status, b.source,
         split_part(btrim(b.person_name), ' ', 1),
         case when v_owner or b.staff_id = any(v_mine) then b.person_name end,
         case when v_owner or b.staff_id = any(v_mine) then b.person_phone end,
         b.person_gender,
         case when v_owner or b.staff_id = any(v_mine) then b.notes end,
         b.price, b.late_cancel,
         _booking_conflict(b.status, b.source, b.business_id, b.staff_id, st.active, b.starts_at, b.busy_until)
    from bookings b
    join services sv on sv.id = b.service_id
    join staff st on st.id = b.staff_id
   where b.business_id = p_business_id
     and b.starts_at < p_to and b.ends_at > p_from
     and (p_staff_id is null or b.staff_id = p_staff_id)
     and (p_include_cancelled or b.status not in ('cancelled_by_customer', 'cancelled_by_business'))
   order by b.starts_at, b.id;
end $$;

create table client_notes (
  business_id uuid not null references businesses(id) on delete cascade,
  phone text not null,
  note text not null default '' check (char_length(note) <= 1000),
  updated_at timestamptz not null default now(),
  primary key (business_id, phone)
);
alter table client_notes enable row level security;
-- no policies and no client grants: read and written only through the functions below

create function _client_phone(p text) returns text
language sql immutable set search_path = public as $$
  select nullif(normalize_phone(translate(p, '٠١٢٣٤٥٦٧٨٩', '0123456789')), '')
$$;

create function business_clients(p_business_id uuid, p_search text default null, p_limit int default 50, p_offset int default 0)
returns table (phone text, name text, visits int, no_shows int, upcoming int, last_visit timestamptz, note text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_digits text;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  v_digits := nullif(regexp_replace(translate(coalesce(v_q, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '[^0-9]', '', 'g'), '');
  return query
  with g as (
    select k.person_phone as ph,
           (array_agg(k.person_name order by k.starts_at desc, k.created_at desc))[1] as nm,
           (count(*) filter (where k.status = 'completed'))::int as v,
           (count(*) filter (where k.status = 'no_show'))::int as ns,
           (count(*) filter (where k.status = 'confirmed' and k.starts_at > now()))::int as up,
           max(k.starts_at) filter (where k.status = 'completed') as lv
      from bookings k
     where k.business_id = p_business_id and k.person_phone is not null
     group by k.person_phone)
  select g.ph, g.nm, g.v, g.ns, g.up, g.lv, coalesce(n.note, '')
    from g
    left join client_notes n on n.business_id = p_business_id and n.phone = g.ph
   where v_q is null
      or strpos(lower(g.nm), lower(v_q)) > 0
      or (v_digits is not null and strpos(g.ph, v_digits) > 0)
   order by g.lv desc nulls last, g.nm, g.ph
   limit greatest(1, least(coalesce(p_limit, 50), 100))
   offset greatest(coalesce(p_offset, 0), 0);
end $$;

create function client_history(p_business_id uuid, p_phone text)
returns table (
  id uuid, service_id uuid, service_name_ar text, service_name_en text, staff_id uuid, staff_name text,
  room_id uuid, starts_at timestamptz, ends_at timestamptz, busy_until timestamptz, status booking_status,
  source booking_source, person_first_name text, person_name text, person_phone text, person_gender gender,
  notes text, price numeric, late_cancel boolean, conflict boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  return query
  select b.id, b.service_id, sv.name_ar, sv.name_en, b.staff_id, st.name, b.room_id,
         b.starts_at, b.ends_at, b.busy_until, b.status, b.source,
         split_part(btrim(b.person_name), ' ', 1), b.person_name, b.person_phone, b.person_gender, b.notes,
         b.price, b.late_cancel,
         _booking_conflict(b.status, b.source, b.business_id, b.staff_id, st.active, b.starts_at, b.busy_until)
    from bookings b
    join services sv on sv.id = b.service_id
    join staff st on st.id = b.staff_id
   where b.business_id = p_business_id and b.person_phone = _client_phone(p_phone)
   order by b.starts_at desc, b.id;
end $$;

create function set_client_note(p_business_id uuid, p_phone text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_phone text := _client_phone(p_phone);
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  if char_length(coalesce(p_note, '')) > 1000 then raise exception 'APP:too_long'; end if;
  if v_phone is null or not exists (select 1 from bookings where business_id = p_business_id and person_phone = v_phone) then
    raise exception 'APP:not_found';
  end if;
  insert into client_notes (business_id, phone, note) values (p_business_id, v_phone, coalesce(p_note, ''))
  on conflict (business_id, phone) do update set note = excluded.note, updated_at = now();
end $$;

revoke all on function _booking_conflict(booking_status, booking_source, uuid, uuid, boolean, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function _client_phone(text) from public, anon, authenticated;
revoke all on function business_bookings(uuid, timestamptz, timestamptz, uuid, boolean) from public, anon, authenticated;
revoke all on function business_clients(uuid, text, int, int) from public, anon, authenticated;
revoke all on function client_history(uuid, text) from public, anon, authenticated;
revoke all on function set_client_note(uuid, text, text) from public, anon, authenticated;
grant execute on function business_bookings(uuid, timestamptz, timestamptz, uuid, boolean) to anon, authenticated;
grant execute on function business_clients(uuid, text, int, int) to anon, authenticated;
grant execute on function client_history(uuid, text) to anon, authenticated;
grant execute on function set_client_note(uuid, text, text) to anon, authenticated;
