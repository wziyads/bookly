-- UI refresh: search by business name, a cover photo for cards, and each business's earliest free time.

-- Arabic text in one comparable form: lower case, no tatweel or diacritics, أ/إ/آ→ا, ة→ه, ى→ي, single spaces.
create function _ar_norm(p text) returns text
language sql immutable set search_path = public as $$
  select btrim(regexp_replace(
           translate(regexp_replace(lower(coalesce(p, '')), '[ً-ٰٟـ]', '', 'g'), 'أإآةى', 'اااهي'),
           '\s+', ' ', 'g'))
$$;

drop function search_businesses(text, uuid, gender, boolean, numeric, date, int, int);
create function search_businesses(
  p_category text default null,
  p_city_id uuid default null,
  p_person_gender gender default null,
  p_female_staff boolean default false,
  p_max_price numeric default null,
  p_day date default null,
  p_limit int default 20,
  p_offset int default 0,
  p_query text default null
) returns table (
  business_id uuid, name_ar text, name_en text, category_slug text, city_id uuid,
  district text, serves serves, min_price numeric, has_female_staff boolean, cover_path text
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(_ar_norm(p_query), '');
begin
  if p_day is not null and p_person_gender is null then
    raise exception 'APP:gender_required';
  end if;
  return query
  select b.id, b.name_ar, b.name_en, b.category_slug, b.city_id, b.district, b.serves,
         m.min_price,
         exists (select 1 from staff st
                  where st.business_id = b.id and st.active and st.gender = 'female'),
         (select bp.path from business_photos bp
           where bp.business_id = b.id order by bp.sort_order, bp.created_at limit 1)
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
     and (v_q is null or strpos(_ar_norm(b.name_ar), v_q) > 0 or strpos(_ar_norm(b.name_en), v_q) > 0)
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

-- For each business in the list (the first 50 only), the earliest bookable start for a person of that gender,
-- looking from today (Riyadh) up to p_days days (1–14). Businesses with nothing in the window are left out.
create function next_free_slots(p_business_ids uuid[], p_person_gender gender, p_days int default 7)
returns table (business_id uuid, slot_start timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  v_days int := least(greatest(coalesce(p_days, 7), 1), 14);
  v_today date := (now() at time zone 'Asia/Riyadh')::date;
  v_id uuid;
  v_best timestamptz;
  d int;
begin
  if p_person_gender is null or p_business_ids is null then return; end if;
  foreach v_id in array coalesce(p_business_ids[1:50], '{}'::uuid[]) loop
    continue when not exists (select 1 from businesses b where b.id = v_id and b.status = 'approved');
    v_best := null;
    for d in 0 .. v_days - 1 loop
      select min(s.slot_start) into v_best
        from services sv
        join sections sc on sc.id = sv.section_id
        cross join lateral slots_on_date(sv.id, v_today + d, p_person_gender) s
       where sv.business_id = v_id and sv.active and sc.gender = p_person_gender;
      exit when v_best is not null;
    end loop;
    if v_best is not null then
      business_id := v_id;
      slot_start := v_best;
      return next;
    end if;
  end loop;
end $$;

revoke all on function _ar_norm(text) from public, anon, authenticated;
revoke all on function search_businesses(text, uuid, gender, boolean, numeric, date, int, int, text) from public, anon, authenticated;
revoke all on function next_free_slots(uuid[], gender, int) from public, anon, authenticated;
grant execute on function search_businesses(text, uuid, gender, boolean, numeric, date, int, int, text) to anon, authenticated;
grant execute on function next_free_slots(uuid[], gender, int) to anon, authenticated;
