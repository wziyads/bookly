-- Customer read functions: slots by calendar date, paged search, the caller's own bookings.

-- A business day can run past midnight (a shift ending 01:00 belongs to the day it started).
-- slots_on_date lists the slots whose start falls on the calendar date p_date in Riyadh.
create function slots_on_date(p_service_id uuid, p_date date, p_person_gender gender, p_staff_id uuid default null)
returns table (slot_start timestamptz, slot_end timestamptz, staff_ids uuid[])
language sql stable security definer set search_path = public as $$
  select x.slot_start, x.slot_end, x.staff_ids
    from (
      select a.* from available_slots(p_service_id, p_date - 1, p_person_gender, p_staff_id) a
       where a.slot_start >= (p_date::timestamp at time zone 'Asia/Riyadh')
      union all
      select a.* from available_slots(p_service_id, p_date, p_person_gender, p_staff_id) a
       where a.slot_start < ((p_date + 1)::timestamp at time zone 'Asia/Riyadh')
    ) x
   order by x.slot_start;
$$;
grant execute on function slots_on_date(uuid, date, gender, uuid) to anon, authenticated;

drop function search_businesses(text, uuid, gender, boolean, numeric, date);
create function search_businesses(
  p_category text default null,
  p_city_id uuid default null,
  p_person_gender gender default null,
  p_female_staff boolean default false,
  p_max_price numeric default null,
  p_day date default null,
  p_limit int default 20,
  p_offset int default 0
) returns table (
  business_id uuid, name_ar text, name_en text, category_slug text, city_id uuid,
  district text, serves serves, min_price numeric, has_female_staff boolean
)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_day is not null and p_person_gender is null then
    raise exception 'APP:gender_required';
  end if;
  return query
  select b.id, b.name_ar, b.name_en, b.category_slug, b.city_id, b.district, b.serves,
         m.min_price,
         exists (select 1 from staff st
                  where st.business_id = b.id and st.active and st.gender = 'female')
    from businesses b
    cross join lateral (
      select min(sv.price) as min_price
        from services sv
        join sections sc on sc.id = sv.section_id
       where sv.business_id = b.id and sv.active
         and (p_person_gender is null or sc.gender = p_person_gender)
    ) m
   where b.status = 'approved'
     and exists (select 1 from services sv where sv.business_id = b.id and sv.active)
     and (p_category is null or b.category_slug = p_category)
     and (p_city_id is null or b.city_id = p_city_id)
     and (p_person_gender is null or exists (
            select 1 from sections sc where sc.business_id = b.id and sc.gender = p_person_gender))
     and (p_person_gender is null or m.min_price is not null)
     and (coalesce(p_female_staff, false) is false or exists (
            select 1 from staff st
             where st.business_id = b.id and st.active and st.gender = 'female'))
     and (p_max_price is null or m.min_price <= p_max_price)
     and (p_day is null or exists (
            select 1 from services sv
              join sections sc on sc.id = sv.section_id
             where sv.business_id = b.id and sv.active and sc.gender = p_person_gender
               and exists (select 1 from slots_on_date(sv.id, p_day, p_person_gender))))
   order by b.name_ar, b.id
   limit greatest(1, least(coalesce(p_limit, 20), 50))
   offset greatest(0, coalesce(p_offset, 0));
end $$;
grant execute on function search_businesses(text, uuid, gender, boolean, numeric, date, int, int) to anon, authenticated;

create function my_bookings(p_upcoming boolean default true, p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, business_id uuid, business_name_ar text, business_name_en text, business_phone text,
  district text, cancel_free_hours int, service_name_ar text, service_name_en text, staff_name text,
  starts_at timestamptz, ends_at timestamptz, price numeric, status booking_status,
  for_self boolean, person_name text, late_cancel boolean, notes text
)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  return query
  select bk.id, bk.business_id, b.name_ar, b.name_en, b.phone,
         b.district, b.cancel_free_hours, sv.name_ar, sv.name_en, st.name,
         bk.starts_at, bk.ends_at, bk.price, bk.status,
         bk.for_self, bk.person_name, bk.late_cancel, bk.notes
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
grant execute on function my_bookings(boolean, int, int) to anon, authenticated;
