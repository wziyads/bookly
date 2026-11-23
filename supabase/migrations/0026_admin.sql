-- Admin mode (Plan 4a): business decisions with a reason, adjustable Ramadan and Eid dates (with the Ramadan Isha
-- following them), cities with their prayer times, and category names. Every admin function checks is_admin().

-- 1. The reason for a rejection or suspension, shown to the owner; owners cannot change it.
alter table businesses
  add column status_note text not null default '' check (char_length(status_note) <= 300),
  add column status_changed_at timestamptz;

create or replace function _guard_business() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.cr_number is distinct from old.cr_number then
    new.cr_number := regexp_replace(translate(coalesce(new.cr_number, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '\s', '', 'g');
    if new.cr_number !~ '^[0-9]{10}$' then raise exception 'APP:bad_cr'; end if;
  end if;
  if tg_op = 'INSERT' or new.phone is distinct from old.phone then
    new.phone := nullif(normalize_phone(translate(new.phone, '٠١٢٣٤٥٦٧٨٩', '0123456789')), '');
    if new.phone is not null and new.phone !~ '^\+9665[0-9]{8}$' then raise exception 'APP:invalid_phone'; end if;
  end if;

  if auth.uid() is null or is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.owner_id := auth.uid();
    new.status_note := '';
    new.status_changed_at := null;
  elsif new.status is distinct from old.status
     or new.owner_id is distinct from old.owner_id
     or new.serves is distinct from old.serves
     or new.status_note is distinct from old.status_note
     or new.status_changed_at is distinct from old.status_changed_at then
    raise exception 'APP:forbidden';
  elsif old.status = 'approved'
     and (new.name_ar is distinct from old.name_ar
          or new.cr_number is distinct from old.cr_number
          or new.category_slug is distinct from old.category_slug
          or new.city_id is distinct from old.city_id) then
    raise exception 'APP:forbidden';
  end if;
  return new;
end $$;

-- The owner's list carries the reason, so business mode can show why a business is not listed.
drop function my_businesses();
create function my_businesses()
returns table (business_id uuid, name_ar text, name_en text, status business_status, role text, staff_id uuid, status_note text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  return query
  select x.bid, x.nar, x.nen, x.st, x.rl, x.sid, x.note
    from (
      select b.id as bid, b.name_ar as nar, b.name_en as nen, b.status as st, 'owner'::text as rl, null::uuid as sid,
             b.status_note as note
        from businesses b where b.owner_id = auth.uid()
      union all
      select b.id, b.name_ar, b.name_en, b.status, 'staff'::text, s.id, b.status_note
        from staff s join businesses b on b.id = s.business_id
       where s.profile_id = auth.uid() and s.active and b.owner_id <> auth.uid()
    ) x
   order by (x.rl <> 'owner'), x.nar, x.bid;
end $$;
revoke all on function my_businesses() from public, anon, authenticated;
grant execute on function my_businesses() to anon, authenticated;

-- 2. Business decisions.
drop function admin_set_business_status(uuid, business_status);

create function admin_set_business_status(p_business_id uuid, p_status business_status, p_note text default '')
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old business_status;
  v_note text := btrim(coalesce(p_note, ''));
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  select status into v_old from businesses where id = p_business_id;
  if not found then raise exception 'APP:not_found'; end if;
  if p_status = 'pending' then raise exception 'APP:invalid'; end if;
  if p_status = v_old then raise exception 'APP:invalid_transition'; end if;
  if p_status in ('rejected', 'suspended') then
    if v_note = '' then raise exception 'APP:note_required'; end if;
    if char_length(v_note) > 300 then raise exception 'APP:too_long'; end if;
  else
    v_note := '';
  end if;
  update businesses set status = p_status, status_note = v_note, status_changed_at = now() where id = p_business_id;
end $$;

create function admin_businesses(p_status business_status default null)
returns table (business_id uuid, name_ar text, name_en text, category_slug text, city_id uuid, district text,
               serves serves, status business_status, status_note text, cr_number text, phone text,
               owner_name text, owner_phone text, services int, staff int, photos int, upcoming int,
               created_at timestamptz, status_changed_at timestamptz)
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
         (select count(*)::int from bookings k where k.business_id = b.id and k.status = 'confirmed' and k.starts_at >= now()),
         b.created_at, b.status_changed_at
    from businesses b
    left join profiles p on p.id = b.owner_id
   where p_status is null or b.status = p_status
   order by (b.status <> 'pending'),
            case when b.status = 'pending' then b.created_at end,
            b.name_ar, b.id;
end $$;

-- 3. Ramadan and Eid dates an admin can move by a few days; the generator keeps those moves.
alter table calendar_periods add column hijri_year int;
-- The seeded rows are 2027–2029 (Hijri 1448–1450), where the Hijri year is the Gregorian year minus 579.
update calendar_periods set hijri_year = extract(year from starts_on)::int - 579 where hijri_year is null;
alter table calendar_periods
  alter column hijri_year set not null,
  add constraint calendar_periods_kind_year unique (kind, hijri_year),
  add column adjusted boolean not null default false;

create function admin_set_period(p_id uuid, p_starts_on date, p_ends_on date) returns void
language plpgsql security definer set search_path = public as $$
declare
  c calendar_periods%rowtype;
  v_days int;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  select * into c from calendar_periods where id = p_id;
  if not found then raise exception 'APP:not_found'; end if;
  if p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on then raise exception 'APP:invalid'; end if;
  -- A moon-sighting correction is a day or two; a bigger move is a typo.
  if abs(p_starts_on - c.starts_on) > 3 or abs(p_ends_on - c.ends_on) > 3 then raise exception 'APP:invalid'; end if;
  v_days := p_ends_on - p_starts_on + 1;
  if (c.kind = 'ramadan' and v_days not in (29, 30)) or (c.kind <> 'ramadan' and v_days not between 1 and 5) then
    raise exception 'APP:invalid';
  end if;
  if exists (select 1 from calendar_periods o
              where o.id <> c.id and daterange(o.starts_on, o.ends_on, '[]') && daterange(p_starts_on, p_ends_on, '[]')) then
    raise exception 'APP:period_overlap';
  end if;
  update calendar_periods set starts_on = p_starts_on, ends_on = p_ends_on, adjusted = true where id = p_id;
end $$;

-- Umm al-Qura: Isha is 90 minutes after Maghrib, 120 in Ramadan. Derived from the Ramadan period, so moving
-- Ramadan moves Isha too; the stored isha column is no longer read.
create or replace function _prayer_windows(p_business_id uuid, p_from timestamptz, p_to timestamptz)
returns table (win_start timestamptz, win_end timestamptz)
language sql stable set search_path = public as $$
  select w.s, w.s + make_interval(mins => w.m)
  from businesses b
  join prayer_times pt on pt.city_id = b.city_id
   and pt.day between ((p_from at time zone 'Asia/Riyadh')::date - 1)
                  and ((p_to at time zone 'Asia/Riyadh')::date + 1),
  lateral (
    select v.s,
           case when v.is_dhuhr and extract(dow from pt.dhuhr at time zone 'Asia/Riyadh') = 5
                then b.jumuah_minutes else b.prayer_minutes end as m
    from (values (pt.fajr, false), (pt.dhuhr, true), (pt.asr, false), (pt.maghrib, false),
                 (pt.maghrib + make_interval(mins => case when exists (
                    select 1 from calendar_periods c
                     where c.kind = 'ramadan' and pt.day between c.starts_on and c.ends_on) then 120 else 90 end), false)
         ) as v(s, is_dhuhr)
  ) w
  where b.id = p_business_id
    and b.closes_for_prayer
    and w.s < p_to
    and w.s + make_interval(mins => w.m) > p_from
  order by w.s
$$;

-- 4. Cities, with prayer times computed by the app (Umm al-Qura, @app/core) and sent along.
create function admin_save_city(p_id uuid, p_slug text, p_name_ar text, p_name_en text,
                                p_lat double precision, p_lng double precision, p_prayer jsonb default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := p_id;
  v_ar text := btrim(coalesce(p_name_ar, ''));
  v_en text := btrim(coalesce(p_name_en, ''));
  v_has boolean := p_prayer is not null and jsonb_typeof(p_prayer) = 'array' and jsonb_array_length(p_prayer) > 0;
  c cities%rowtype;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  if v_ar = '' or v_en = '' then raise exception 'APP:name_required'; end if;
  if p_slug is null or p_slug !~ '^[a-z0-9-]{2,40}$' then raise exception 'APP:invalid'; end if;
  -- Saudi Arabia lies within these bounds.
  if p_lat is null or p_lng is null or p_lat not between 16 and 33 or p_lng not between 34 and 56 then
    raise exception 'APP:invalid';
  end if;
  if exists (select 1 from cities x where x.slug = p_slug and x.id is distinct from p_id) then
    raise exception 'APP:duplicate';
  end if;
  if p_id is null then
    if not v_has then raise exception 'APP:invalid'; end if;
    insert into cities (slug, name_ar, name_en, lat, lng) values (p_slug, v_ar, v_en, p_lat, p_lng) returning id into v_id;
  else
    select * into c from cities where id = p_id;
    if not found then raise exception 'APP:not_found'; end if;
    if (c.lat <> p_lat or c.lng <> p_lng) and not v_has then raise exception 'APP:invalid'; end if;
    update cities set slug = p_slug, name_ar = v_ar, name_en = v_en, lat = p_lat, lng = p_lng where id = p_id;
  end if;
  if v_has then
    insert into prayer_times (city_id, day, fajr, dhuhr, asr, maghrib, isha)
    select v_id, (e->>'day')::date, (e->>'fajr')::timestamptz, (e->>'dhuhr')::timestamptz, (e->>'asr')::timestamptz,
           (e->>'maghrib')::timestamptz, (e->>'isha')::timestamptz
      from jsonb_array_elements(p_prayer) e
    on conflict (city_id, day) do update set
      fajr = excluded.fajr, dhuhr = excluded.dhuhr, asr = excluded.asr, maghrib = excluded.maghrib, isha = excluded.isha;
  end if;
  return v_id;
end $$;

-- 5. Category names (no new categories: the app's rules depend on the three slugs).
create function admin_save_category(p_slug text, p_name_ar text, p_name_en text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ar text := btrim(coalesce(p_name_ar, ''));
  v_en text := btrim(coalesce(p_name_en, ''));
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  if not exists (select 1 from categories where slug = p_slug) then raise exception 'APP:not_found'; end if;
  if v_ar = '' or v_en = '' then raise exception 'APP:name_required'; end if;
  update categories set name_ar = v_ar, name_en = v_en where slug = p_slug;
end $$;

-- Client functions: anon may execute only to receive APP:auth_required (each checks auth.uid() first).
revoke all on function admin_set_business_status(uuid, business_status, text) from public, anon, authenticated;
revoke all on function admin_businesses(business_status) from public, anon, authenticated;
revoke all on function admin_set_period(uuid, date, date) from public, anon, authenticated;
revoke all on function admin_save_city(uuid, text, text, text, double precision, double precision, jsonb) from public, anon, authenticated;
revoke all on function admin_save_category(text, text, text) from public, anon, authenticated;
grant execute on function admin_set_business_status(uuid, business_status, text) to anon, authenticated;
grant execute on function admin_businesses(business_status) to anon, authenticated;
grant execute on function admin_set_period(uuid, date, date) to anon, authenticated;
grant execute on function admin_save_city(uuid, text, text, text, double precision, double precision, jsonb) to anon, authenticated;
grant execute on function admin_save_category(text, text, text) to anon, authenticated;
