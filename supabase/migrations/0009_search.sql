-- Task 9: business search (approved businesses only; callable by anon).
create function search_businesses(
  p_category text default null,
  p_city_id uuid default null,
  p_person_gender gender default null,
  p_female_staff boolean default false,
  p_max_price numeric default null,
  p_day date default null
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
               and exists (select 1 from available_slots(sv.id, p_day, p_person_gender))))
   order by b.name_ar;
end $$;

grant execute on function search_businesses(text, uuid, gender, boolean, numeric, date) to anon, authenticated;
