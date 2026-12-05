-- Plan 52: a business's district and description in English too. Arabic stays the required text; the English columns are
-- optional (empty means "show the Arabic") and owners edit them like the Arabic ones (_guard_business, 0049, locks
-- neither). No length limit, matching district and description.
--
-- Every function that returns district also returns district_en, each its latest definition plus that one column:
-- search_businesses (0045), search_districts (0045), my_bookings (0043), my_venue_bookings (0042) and admin_businesses
-- (0041). Their return types change, so each is dropped and created again, with the privileges it had.
--
-- The district filter keeps matching by the Arabic key (_district_key, 0045). search_districts adds the English label of
-- each key: the most common trimmed English spelling among that key's listed businesses that have one (ties:
-- alphabetically first), or '' when none has.

alter table businesses
  add column district_en text not null default '',
  add column description_en text not null default '';

-- ---------------------------------------------------------------- search_districts
drop function search_districts(uuid);

create function search_districts(p_city_id uuid) returns table (district text, district_en text)
language sql stable security definer set search_path = public as $$
  with listed as (
    select _district_key(b.district) as k,
           regexp_replace(btrim(regexp_replace(b.district, '\s+', ' ', 'g')), '^حى ', 'حي ') as label,
           btrim(regexp_replace(b.district_en, '\s+', ' ', 'g')) as label_en
      from businesses b
     where b.status = 'approved' and b.city_id = p_city_id
       and nullif(_district_key(b.district), '') is not null
       and (case when b.category_slug = 'venue'
                 then exists (select 1 from venue_prices vp
                                join venue_sessions vs on vs.id = vp.session_id and vs.active
                                join sections sc on sc.id = vp.section_id and sc.capacity is not null
                               where vp.business_id = b.id)
                 else exists (select 1 from services sv where sv.business_id = b.id and sv.active) end)
  ), ar as (
    select distinct on (x.k) x.k, x.label
      from (select l.k, l.label, count(*) as n from listed l group by 1, 2) x
     order by x.k, x.n desc, x.label
  ), en as (
    select distinct on (x.k) x.k, x.label_en
      from (select l.k, l.label_en, count(*) as n from listed l where l.label_en <> '' group by 1, 2) x
     order by x.k, x.n desc, x.label_en
  )
  select ar.label, coalesce(en.label_en, '')
    from ar
    left join en on en.k = ar.k
   order by ar.label
   limit 100
$$;

-- ---------------------------------------------------------------- search_businesses
drop function search_businesses(text, uuid, gender, boolean, numeric, date, int, int, text, text, boolean, numeric);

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
  district text, serves serves, min_price numeric, has_female_staff boolean, cover_path text, district_en text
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
           where bp.business_id = b.id order by bp.sort_order, bp.created_at limit 1),
         b.district_en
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

-- ---------------------------------------------------------------- my_bookings
drop function my_bookings(boolean, int, int);

create function my_bookings(p_upcoming boolean default true, p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, business_id uuid, business_name_ar text, business_name_en text, business_phone text,
  district text, cancel_free_hours int, service_name_ar text, service_name_en text, staff_name text,
  starts_at timestamptz, ends_at timestamptz, price numeric, status booking_status,
  for_self boolean, person_name text, late_cancel boolean, notes text,
  at_home boolean, travel_fee numeric, home_address text, home_lat double precision, home_lng double precision,
  group_id uuid, group_size int, group_arrangement text, busy_from timestamptz, pet_id uuid, site_visit boolean,
  district_en text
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
         bk.busy_from, bk.pet_id, sv.kind = 'site_visit',
         b.district_en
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

-- ---------------------------------------------------------------- my_venue_bookings
drop function my_venue_bookings(boolean, int, int);

create function my_venue_bookings(p_upcoming boolean default true, p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, business_id uuid, business_name_ar text, business_name_en text, business_phone text, district text,
  venue_type text, cancel_free_hours int, session_id uuid, session_name_ar text, session_name_en text, event_date date,
  starts_at timestamptz, ends_at timestamptz, status booking_status, guests int, price_lines jsonb, total numeric,
  notes text, terms_id uuid, terms_version int, terms_accepted_at timestamptz, late_cancel boolean,
  cancelled_at timestamptz, created_at timestamptz, district_en text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  return query
  select k.id, k.business_id, b.name_ar, b.name_en, b.phone, b.district, b.venue_type, b.cancel_free_hours,
         k.session_id, k.session_name_ar, k.session_name_en, k.event_date, k.starts_at, k.ends_at, k.status, k.guests,
         k.price_lines,
         k.total, k.notes, k.terms_id, t.version, k.terms_accepted_at, k.late_cancel, k.cancelled_at, k.created_at,
         b.district_en
    from venue_bookings k
    join businesses b on b.id = k.business_id
    left join venue_terms t on t.id = k.terms_id
   where k.booked_by = auth.uid()
     and (coalesce(p_upcoming, true) = (k.status in ('pending_payment', 'confirmed') and k.ends_at > now()))
   order by case when coalesce(p_upcoming, true) then k.starts_at end asc, k.starts_at desc, k.id
   limit greatest(1, least(coalesce(p_limit, 50), 100))
   offset greatest(0, coalesce(p_offset, 0));
end $$;

-- ---------------------------------------------------------------- admin_businesses
drop function admin_businesses(business_status);

create function admin_businesses(p_status business_status default null)
returns table (business_id uuid, name_ar text, name_en text, category_slug text, city_id uuid, district text,
               serves serves, status business_status, status_note text, cr_number text, phone text,
               owner_name text, owner_phone text, services int, staff int, photos int, upcoming int,
               created_at timestamptz, status_changed_at timestamptz, vet_licence text, venue_type text,
               district_en text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  return query
  select b.id, b.name_ar, b.name_en, b.category_slug, b.city_id, b.district, b.serves, b.status, b.status_note,
         b.cr_number, b.phone, coalesce(p.full_name, ''), p.phone,
         (select count(*)::int from services s where s.business_id = b.id and s.active),
         (select count(*)::int from staff m where m.business_id = b.id and m.active),
         (select count(*)::int from business_photos ph where ph.business_id = b.id),
         (select count(*)::int from bookings k where k.business_id = b.id and k.status = 'confirmed' and k.starts_at >= now())
         + (select count(*)::int from venue_bookings v where v.business_id = b.id and v.status = 'confirmed' and v.starts_at >= now()),
         b.created_at, b.status_changed_at, b.vet_licence, b.venue_type,
         b.district_en
    from businesses b
    left join profiles p on p.id = b.owner_id
   where p_status is null or b.status = p_status
   order by (b.status <> 'pending'),
            case when b.status = 'pending' then b.created_at end,
            b.name_ar, b.id;
end $$;

-- ---------------------------------------------------------------- privileges, as before
revoke all on function search_districts(uuid) from public, anon, authenticated;
revoke all on function search_businesses(text, uuid, gender, boolean, numeric, date, int, int, text, text, boolean, numeric) from public, anon, authenticated;
revoke all on function my_bookings(boolean, int, int) from public, anon, authenticated;
revoke all on function my_venue_bookings(boolean, int, int) from public, anon, authenticated;
revoke all on function admin_businesses(business_status) from public, anon, authenticated;
grant execute on function search_districts(uuid) to anon, authenticated;
grant execute on function search_businesses(text, uuid, gender, boolean, numeric, date, int, int, text, text, boolean, numeric) to anon, authenticated;
grant execute on function my_bookings(boolean, int, int) to anon, authenticated;
grant execute on function my_venue_bookings(boolean, int, int) to anon, authenticated;
grant execute on function admin_businesses(business_status) to anon, authenticated;
