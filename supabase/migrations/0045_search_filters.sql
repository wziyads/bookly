-- Plan 20 (search filters; spec §8.7): search by district, home visits only and a minimum rating. search_businesses is
-- 0041's text with three parameters added last (each defaults to "no filter", so callers that name their parameters
-- keep working), and search_districts lists a city's districts for the filter sheet.
--
-- Rulings (the builder's, within the plan):
--   * A district is free text typed at sign-up, so spellings must meet: the key is the normalised text (_ar_norm: ى→ي,
--     single spaces) with one leading «حي» word removed. An empty key is "no district"; a blank p_district is no filter.
--   * search_districts: one row per key of a city's listed businesses (what search_businesses lists with no filters:
--     approved, with an active service, or for a venue a price on an active session in a section with capacity), labelled
--     with the most common trimmed spelling, a leading «حى» counting as «حي» (ties: alphabetically first), at most
--     100, by label.
--   * p_home_visit keeps businesses with home visits on, a location and an active home-visit service for the chosen
--     gender; "from" price, p_max_price and p_day then count home-visit services only (at-home slots). No travel fee.
--   * p_min_rating compares the average of visible reviews rounded to one decimal as review_summaries rounds it; a
--     business without a visible review drops out. Only null or 1–5 is allowed (APP:invalid).

create function _district_key(p text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(_ar_norm(p), '^حي\s+', '')
$$;

create function search_districts(p_city_id uuid) returns table (district text)
language sql stable security definer set search_path = public as $$
  select x.label
    from (
      select distinct on (x.k) x.k, x.label
        from (
          select _district_key(b.district) as k,
                 regexp_replace(btrim(regexp_replace(b.district, '\s+', ' ', 'g')), '^حى ', 'حي ') as label,
                 count(*) as n
            from businesses b
           where b.status = 'approved' and b.city_id = p_city_id
             and nullif(_district_key(b.district), '') is not null
             and (case when b.category_slug = 'venue'
                       then exists (select 1 from venue_prices vp
                                      join venue_sessions vs on vs.id = vp.session_id and vs.active
                                      join sections sc on sc.id = vp.section_id and sc.capacity is not null
                                     where vp.business_id = b.id)
                       else exists (select 1 from services sv where sv.business_id = b.id and sv.active) end)
           group by 1, 2
        ) x
       order by x.k, x.n desc, x.label
    ) x
   order by x.label
   limit 100
$$;

drop function search_businesses(text, uuid, gender, boolean, numeric, date, int, int, text);

create function search_businesses(
  p_category text default null,
  p_city_id uuid default null,
  p_person_gender gender default null,
  p_female_staff boolean default false,
  p_max_price numeric default null,
  p_day date default null,
  p_limit int default 20,
  p_offset int default 0,
  p_query text default null,
  p_district text default null,
  p_home_visit boolean default false,
  p_min_rating numeric default null
) returns table (
  business_id uuid, name_ar text, name_en text, category_slug text, city_id uuid,
  district text, serves serves, min_price numeric, has_female_staff boolean, cover_path text
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(_ar_norm(p_query), '');
  v_district text := nullif(_district_key(p_district), '');
  v_home boolean := coalesce(p_home_visit, false);
begin
  if p_min_rating is not null and p_min_rating not between 1 and 5 then raise exception 'APP:invalid'; end if;
  if p_day is not null and p_person_gender is null and p_category is distinct from 'venue' then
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
      select case when b.category_slug = 'venue'
             then (select min(least(vp.weekday_price, vp.weekend_price))
                     from venue_prices vp
                     join venue_sessions vs on vs.id = vp.session_id and vs.active
                     join sections sc on sc.id = vp.section_id and sc.capacity is not null
                    where vp.business_id = b.id)
             else (select min(sv.price)
                     from services sv
                     join sections sc on sc.id = sv.section_id
                    where sv.business_id = b.id and sv.active and (not v_home or sv.home_visit)
                      and (p_person_gender is null or sc.gender = p_person_gender or b.category_slug = 'pet_clinic'))
             end as min_price
    ) m
   where b.status = 'approved'
     and (case when b.category_slug = 'venue' then m.min_price is not null
               else exists (select 1 from services sv where sv.business_id = b.id and sv.active) end)
     and (v_district is null or _district_key(b.district) = v_district)
     and (not v_home or (b.home_visits and b.lat is not null and b.lng is not null and m.min_price is not null))
     and (p_min_rating is null or (select round(avg(r.rating)::numeric, 1) from reviews r
                                    where r.business_id = b.id and not r.hidden) >= p_min_rating)
     and (v_q is null or strpos(_ar_norm(b.name_ar), v_q) > 0 or strpos(_ar_norm(b.name_en), v_q) > 0)
     and (p_category is null or b.category_slug = p_category)
     and (p_city_id is null or b.city_id = p_city_id)
     and (p_person_gender is null or b.category_slug in ('pet_clinic', 'venue') or exists (
            select 1 from sections sc where sc.business_id = b.id and sc.gender = p_person_gender))
     and (p_person_gender is null or m.min_price is not null)
     and (coalesce(p_female_staff, false) is false or exists (
            select 1 from staff st
             where st.business_id = b.id and st.active and st.gender = 'female'))
     and (p_max_price is null or m.min_price <= p_max_price)
     and (p_day is null
          or (b.category_slug = 'venue' and exists (select 1 from venue_availability(b.id, p_day) a where a.free))
          or (b.category_slug <> 'venue' and exists (
            select 1 from services sv
              join sections sc on sc.id = sv.section_id
             where sv.business_id = b.id and sv.active and (not v_home or sv.home_visit)
               and (sc.gender = p_person_gender or b.category_slug = 'pet_clinic')
               and exists (select 1 from slots_on_date(sv.id, p_day, p_person_gender, null, v_home)))))
   order by b.name_ar, b.id
   limit greatest(1, least(coalesce(p_limit, 20), 50))
   offset greatest(0, coalesce(p_offset, 0));
end $$;

revoke all on function _district_key(text) from public, anon, authenticated;
revoke all on function search_districts(uuid) from public, anon, authenticated;
revoke all on function search_businesses(text, uuid, gender, boolean, numeric, date, int, int, text, text, boolean, numeric) from public, anon, authenticated;
grant execute on function search_districts(uuid) to anon, authenticated;
grant execute on function search_businesses(text, uuid, gender, boolean, numeric, date, int, int, text, text, boolean, numeric) to anon, authenticated;
