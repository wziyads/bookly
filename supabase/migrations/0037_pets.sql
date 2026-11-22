-- Plan 13 (wave 2a): pet clinics. A pet_clinic category whose businesses also give a veterinary licence; pets kept by
-- their owner (closed to everyone else, photos in a private bucket); a booking at a pet clinic is for one of the
-- booker's pets; grooming services may be priced by pet size. Vaccination records and reminders are Plan 14.
--
-- Each function below is its latest text with only the pet change: _guard_business (0026; the licence next to the CR,
-- pet clinics serve everyone), _staff_defaults (0002) and _spa_same_gender (0019) (a clinic's staff keep their gender,
-- its services never ask for same-gender staff), _slot_check (0033; the booker's gender plays no part at a pet clinic),
-- search_businesses and next_free_slots (0025; nor in discovery), create_walk_in (0033; nor the same-gender flag),
-- create_booking (0034; the pet), business_bookings (0034; the booked pet's basics at the end of each row),
-- my_bookings (0036; pet_id at the end), admin_businesses (0026; vet_licence at the end), business_clients (0034; a
-- pet's client is its owner, by the owner's name), client_history (0036; the visit's pet at the end), _notify_booking
-- (0034; a pet booking messages the booker as their own booking), delete_my_account (0034; the person's pets and their
-- photos go, their bookings keep the pet's name only, also when the pet was deleted first).

-- ---------------------------------------------------------------- category and licence
insert into categories (slug, name_ar, name_en, sort_order) values
  ('pet_clinic', 'عيادة بيطرية وتجميل', 'Pet clinic & grooming', 4)
on conflict (slug) do nothing;

alter table businesses add column vet_licence text;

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
  -- The veterinary licence: pet clinics only, always present (letters, digits, - and /, 3 to 30), stored plain.
  if tg_op = 'INSERT' or new.vet_licence is distinct from old.vet_licence or new.category_slug is distinct from old.category_slug then
    new.vet_licence := nullif(regexp_replace(translate(coalesce(new.vet_licence, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '\s', '', 'g'), '');
    if new.category_slug = 'pet_clinic' then
      if new.vet_licence is null or new.vet_licence !~ '^[A-Za-z0-9/-]{3,30}$' then raise exception 'APP:invalid_licence'; end if;
    elsif new.vet_licence is not null then
      raise exception 'APP:invalid';
    end if;
    -- Pet clinics serve everyone: set on sign-up (a registration for one gender cannot become one: its sections stay).
    if new.category_slug = 'pet_clinic' then new.serves := 'both'; end if;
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
          or new.city_id is distinct from old.city_id
          or new.vet_licence is distinct from old.vet_licence) then
    raise exception 'APP:forbidden';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- pets
-- Owned by the customer and closed to everyone else, the business included: a clinic reads a booked pet's basics only
-- through business_bookings. The photo is <owner id>/<pet id>.jpg in the private bucket "pets".
create table pets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  species text not null check (species in ('cat', 'dog', 'bird', 'rabbit', 'other')),
  breed text check (char_length(breed) between 1 and 40),
  birth_date date,
  sex text not null default 'unknown' check (sex in ('male', 'female', 'unknown')),
  weight_kg numeric(5, 2) check (weight_kg between 0.05 and 150),
  size text not null check (size in ('small', 'medium', 'large')),
  photo_path text,
  created_at timestamptz not null default now()
);
create index pets_owner_idx on pets (owner_id);
alter table pets enable row level security;
create policy pets_owner on pets for all using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
grant select, insert, update, delete on pets to authenticated;

-- Name and breed trimmed (name_required, too_long), no birth date in the future (invalid), the photo only at its own
-- path (invalid), at most 20 pets per account (too_many_pets).
create function _guard_pet() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.name := btrim(coalesce(new.name, ''));
  if new.name = '' then raise exception 'APP:name_required'; end if;
  if char_length(new.name) > 40 then raise exception 'APP:too_long'; end if;
  new.breed := nullif(btrim(coalesce(new.breed, '')), '');
  if char_length(new.breed) > 40 then raise exception 'APP:too_long'; end if;
  if new.birth_date > (now() at time zone 'Asia/Riyadh')::date then raise exception 'APP:invalid'; end if;
  if (tg_op = 'INSERT' or new.photo_path is distinct from old.photo_path)
     and new.photo_path is not null and new.photo_path <> new.owner_id::text || '/' || new.id::text || '.jpg' then
    raise exception 'APP:invalid';
  end if;
  if tg_op = 'INSERT' then
    perform 1 from profiles where id = new.owner_id for update; -- one insert at a time per account
    if (select count(*) from pets where owner_id = new.owner_id) >= 20 then raise exception 'APP:too_many_pets'; end if;
  end if;
  return new;
end $$;
create trigger guard_pet before insert or update on pets
  for each row execute function _guard_pet();

-- ---------------------------------------------------------------- pet photos
-- Files whose rows are gone are queued for the service-role clean-up (0030); the queue now names the bucket. Pet paths
-- start with a uuid, so they never meet a "photos" path (business/..., staff/...).
alter table storage_cleanup add column bucket text not null default 'photos';

-- A deleted pet's photo goes with it (the path is never reused: it carries the pet's id).
create function _queue_pet_photo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.photo_path is not null then
    insert into storage_cleanup (bucket, path) values ('pets', old.photo_path) on conflict (path) do nothing;
  end if;
  return old;
end $$;
create trigger queue_pet_photo after delete on pets
  for each row execute function _queue_pet_photo();

-- Called from storage policies with the caller's role, so granted to clients (like photo_writable): the file of one of
-- the caller's own pets.
create function pet_photo_writable(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from pets p where p.owner_id = auth.uid() and p_path = p.owner_id::text || '/' || p.id::text || '.jpg')
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pets', 'pets', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- The owner alone: reads and removes anything in their folder, writes only their own pets' files.
create policy pets_read on storage.objects for select
  using (bucket_id = 'pets' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy pets_insert on storage.objects for insert
  with check (bucket_id = 'pets' and pet_photo_writable(name));
create policy pets_update on storage.objects for update
  using (bucket_id = 'pets' and pet_photo_writable(name)) with check (bucket_id = 'pets' and pet_photo_writable(name));
create policy pets_delete on storage.objects for delete
  using (bucket_id = 'pets' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------- size prices
-- A grooming price per pet size: all three or none, each 0 to 10,000 SAR (at most two decimals).
alter table services add column size_prices jsonb,
  add constraint services_size_prices_check check (size_prices is null or (
    jsonb_typeof(size_prices) = 'object'
    and size_prices - array['small', 'medium', 'large'] = '{}'::jsonb
    and case when jsonb_typeof(size_prices -> 'small') = 'number' and jsonb_typeof(size_prices -> 'medium') = 'number'
                  and jsonb_typeof(size_prices -> 'large') = 'number'
             then (size_prices ->> 'small')::numeric between 0 and 10000
                  and (size_prices ->> 'medium')::numeric between 0 and 10000
                  and (size_prices ->> 'large')::numeric between 0 and 10000
                  and (size_prices ->> 'small')::numeric = round((size_prices ->> 'small')::numeric, 2)
                  and (size_prices ->> 'medium')::numeric = round((size_prices ->> 'medium')::numeric, 2)
                  and (size_prices ->> 'large')::numeric = round((size_prices ->> 'large')::numeric, 2)
             else false end));

-- Pet clinics only (invalid). The service's price is then its lowest size price, so every reader of the price (search's
-- "from" price, walk-ins) shows what the service starts at; the check above refuses a malformed value.
create function _guard_size_prices() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.size_prices is not null then
    if (select category_slug from businesses where id = new.business_id) is distinct from 'pet_clinic' then
      raise exception 'APP:invalid';
    end if;
    new.price := coalesce(least(
      case when jsonb_typeof(new.size_prices -> 'small') = 'number' then (new.size_prices ->> 'small')::numeric end,
      case when jsonb_typeof(new.size_prices -> 'medium') = 'number' then (new.size_prices ->> 'medium')::numeric end,
      case when jsonb_typeof(new.size_prices -> 'large') = 'number' then (new.size_prices ->> 'large')::numeric end), new.price);
  end if;
  return new;
end $$;
create trigger guard_size_prices before insert or update on services
  for each row execute function _guard_size_prices();

-- ---------------------------------------------------------------- staff and services at a clinic
-- 0002's _staff_defaults: at a pet clinic a staff member keeps the gender they are given, whatever their section (a
-- clinic may run in one section). Elsewhere a staff member's gender is still their section's.
create or replace function _staff_defaults() returns trigger
language plpgsql set search_path = public as $$
begin
  new.phone := normalize_phone(new.phone);
  if new.gender is distinct from (select gender from sections where id = new.section_id)
     and (select category_slug from businesses where id = new.business_id) is distinct from 'pet_clinic' then
    raise exception 'APP:gender_section';
  end if;
  return new;
end $$;

-- 0019's _spa_same_gender: a pet clinic's services never ask for same-gender staff (stored off), as a spa's always do.
create or replace function _spa_same_gender() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select category_slug from businesses where id = new.business_id) = 'spa' then
    new.same_gender_staff := true;
  elsif (select category_slug from businesses where id = new.business_id) = 'pet_clinic' then
    new.same_gender_staff := false;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- bookings
-- The pet a booking is for; when the pet is deleted the booking keeps its name only.
alter table bookings add column pet_id uuid references pets(id) on delete set null;
create index bookings_pet_idx on bookings (pet_id) where pet_id is not null;
-- A pet booking stores the booker's profile gender, which may be missing (the gender plays no part at a pet clinic).
-- Every other booking still has one: _slot_check requires it outside pet clinics, and a walk-in takes its section's.
alter table bookings alter column person_gender drop not null;

-- ---------------------------------------------------------------- slots
-- 0033's _slot_check: at a pet clinic the booker's gender does not matter. Every service is offered to every booker,
-- whatever its section, without a gender (no gender_required, gender_section or gender_staff); slots_on_date,
-- available_slots, next_free_slots, create_booking and group_slots follow. Other categories are unchanged.
create or replace function _slot_check(p_service_id uuid, p_staff_id uuid, p_start timestamptz, p_person_gender gender,
                            p_at_home boolean default false)
returns text
language plpgsql stable set search_path = public as $$
declare
  sv services%rowtype;
  st staff%rowtype;
  b businesses%rowtype;
  v_sec_gender gender;
  v_end timestamptz;
  v_busy timestamptz;
  v_day date;
  v_home boolean := coalesce(p_at_home, false);
  v_travel interval := interval '0';
  v_from timestamptz;
begin
  select * into sv from services where id = p_service_id;
  select * into st from staff where id = p_staff_id;
  select * into b from businesses where id = sv.business_id;
  if sv.id is null or st.id is null or b.id is null
     or not sv.active or not st.active or b.status <> 'approved'
     or st.business_id <> sv.business_id then
    return 'unavailable';
  end if;
  if v_home then
    if not (b.home_visits and sv.home_visit) then return 'home_unavailable'; end if;
    if b.lat is null or b.lng is null then return 'no_location'; end if;
    v_travel := make_interval(mins => b.home_travel_min);
  end if;
  v_from := p_start - v_travel;
  if not exists (select 1 from staff_services where staff_id = p_staff_id and service_id = p_service_id) then
    return 'staff_cannot';
  end if;
  if b.category_slug <> 'pet_clinic' then
    if p_person_gender is null then return 'gender_required'; end if;
    select gender into v_sec_gender from sections where id = sv.section_id;
    if p_person_gender <> v_sec_gender then return 'gender_section'; end if;
    if sv.same_gender_staff and st.gender <> p_person_gender then return 'gender_staff'; end if;
  end if;
  if v_from < now() + make_interval(mins => b.min_notice_min) then return 'too_soon'; end if;
  v_day := (p_start at time zone 'Asia/Riyadh')::date;
  if v_day > (now() at time zone 'Asia/Riyadh')::date + b.max_days_ahead then return 'too_far'; end if;
  v_end := _booking_end(p_service_id, p_start);
  if v_end is null then return 'prayer'; end if;
  v_busy := v_end + make_interval(mins => sv.buffer_min) + v_travel;
  if not exists (
    select 1 from (select * from _staff_shifts(p_staff_id, v_day)
                   union all select * from _staff_shifts(p_staff_id, v_day - 1)) sh
     where sh.shift_start <= v_from and sh.shift_end >= v_busy) then
    return 'not_on_shift';
  end if;
  if exists (select 1 from time_off t
              where t.business_id = sv.business_id and (t.staff_id is null or t.staff_id = p_staff_id)
                and t.starts_at < v_busy and t.ends_at > v_from) then
    return 'time_off';
  end if;
  if exists (select 1 from bookings k
              where k.staff_id = p_staff_id
                and k.status in ('pending_payment', 'confirmed', 'completed', 'no_show')
                and k.busy_from < v_busy and k.busy_until > v_from) then
    return 'staff_busy';
  end if;
  if sv.needs_room and not v_home and not exists (
    select 1 from rooms r
     where r.section_id = sv.section_id and r.active
       and not exists (select 1 from bookings k
                        where k.room_id = r.id
                          and k.status in ('pending_payment', 'confirmed', 'completed', 'no_show')
                          and k.busy_from < v_busy and k.busy_until > p_start)) then
    return 'no_room';
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------- discovery
-- 0025's search_businesses and next_free_slots: the browsing person's gender does not choose a pet clinic's services
-- (its "from" price is over all its active services, it is listed for everyone, a day finds any of its free times);
-- next_free_slots also answers for a pet clinic without a gender. Other categories are unchanged.
create or replace function search_businesses(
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
         and (p_person_gender is null or sc.gender = p_person_gender or b.category_slug = 'pet_clinic')
    ) m
   where b.status = 'approved'
     and exists (select 1 from services sv where sv.business_id = b.id and sv.active)
     and (v_q is null or strpos(_ar_norm(b.name_ar), v_q) > 0 or strpos(_ar_norm(b.name_en), v_q) > 0)
     and (p_category is null or b.category_slug = p_category)
     and (p_city_id is null or b.city_id = p_city_id)
     and (p_person_gender is null or b.category_slug = 'pet_clinic' or exists (
            select 1 from sections sc where sc.business_id = b.id and sc.gender = p_person_gender))
     and (p_person_gender is null or m.min_price is not null)
     and (coalesce(p_female_staff, false) is false or exists (
            select 1 from staff st
             where st.business_id = b.id and st.active and st.gender = 'female'))
     and (p_max_price is null or m.min_price <= p_max_price)
     and (p_day is null or exists (
            select 1 from services sv
              join sections sc on sc.id = sv.section_id
             where sv.business_id = b.id and sv.active and (sc.gender = p_person_gender or b.category_slug = 'pet_clinic')
               and exists (select 1 from slots_on_date(sv.id, p_day, p_person_gender))))
   order by b.name_ar, b.id
   limit greatest(1, least(coalesce(p_limit, 20), 50))
   offset greatest(0, coalesce(p_offset, 0));
end $$;

create or replace function next_free_slots(p_business_ids uuid[], p_person_gender gender, p_days int default 7)
returns table (business_id uuid, slot_start timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  v_days int := least(greatest(coalesce(p_days, 7), 1), 14);
  v_today date := (now() at time zone 'Asia/Riyadh')::date;
  v_id uuid;
  v_best timestamptz;
  d int;
begin
  if p_business_ids is null then return; end if;
  foreach v_id in array coalesce(p_business_ids[1:50], '{}'::uuid[]) loop
    continue when not exists (select 1 from businesses b where b.id = v_id and b.status = 'approved'
                                and (p_person_gender is not null or b.category_slug = 'pet_clinic'));
    v_best := null;
    for d in 0 .. v_days - 1 loop
      select min(s.slot_start) into v_best
        from services sv
        join sections sc on sc.id = sv.section_id
        cross join lateral slots_on_date(sv.id, v_today + d, p_person_gender) s
       where sv.business_id = v_id and sv.active
         and (sc.gender = p_person_gender or exists (select 1 from businesses b where b.id = v_id and b.category_slug = 'pet_clinic'));
      exit when v_best is not null;
    end loop;
    if v_best is not null then
      business_id := v_id;
      slot_start := v_best;
      return next;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- booking
drop function create_booking(uuid, timestamptz, uuid, text, text, gender, text, boolean, double precision, double precision, text);

-- 0034's create_booking with the pet. A pet clinic's service is booked for a pet (pet_required) of the booker's own
-- (not_your_pet, also for an unknown id); any other business refuses a pet (invalid). The booking carries the pet's name
-- (not for the booker themself), the booker's phone and the booker's profile gender (null without one: at a pet clinic
-- _slot_check asks for none), whatever person fields the caller passes. The same pet cannot hold two overlapping
-- bookings; two pets may. The price is the one for the pet's size when the service has size prices.
create function create_booking(
  p_service_id uuid, p_start timestamptz, p_staff_id uuid default null,
  p_person_name text default null, p_person_phone text default null,
  p_person_gender gender default null, p_notes text default '',
  p_at_home boolean default false, p_home_lat double precision default null,
  p_home_lng double precision default null, p_home_address text default null,
  p_pet_id uuid default null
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
  v_home boolean := coalesce(p_at_home, false);
  v_biz businesses%rowtype;
  v_address text;
  v_travel interval := interval '0';
  v_fee numeric(10, 2) := 0;
  pt pets%rowtype;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  select * into sv from services where id = p_service_id;
  if sv.id is null or not sv.active then raise exception 'APP:unavailable'; end if;
  if (select category_slug from businesses where id = sv.business_id) = 'pet_clinic' then
    if p_pet_id is null then raise exception 'APP:pet_required'; end if;
    select * into pt from pets where id = p_pet_id and owner_id = v_uid;
    if pt.id is null then raise exception 'APP:not_your_pet'; end if;
    v_for_self := false;
  elsif p_pet_id is not null then
    raise exception 'APP:invalid';
  end if;
  if v_for_self then
    select * into pr from profiles where id = v_uid;
    v_name := pr.full_name; v_phone := pr.phone; v_gender := pr.gender;
  elsif pt.id is not null then
    select * into pr from profiles where id = v_uid;
    v_name := pt.name; v_phone := pr.phone; v_gender := pr.gender;
  else
    v_name := p_person_name; v_phone := normalize_phone(p_person_phone); v_gender := p_person_gender;
  end if;

  v_name := btrim(coalesce(v_name, ''));
  if v_name = '' then raise exception 'APP:name_required'; end if;
  if char_length(v_name) > 80 then raise exception 'APP:too_long'; end if;
  if char_length(coalesce(p_notes, '')) > 500 then raise exception 'APP:too_long'; end if;
  if not v_for_self and pt.id is null and p_person_phone is not null and v_phone !~ '^\+9665\d{8}$' then
    raise exception 'APP:invalid_phone';
  end if;

  perform 1 from businesses where id = sv.business_id for update;
  select slot_interval_min into v_interval from businesses where id = sv.business_id;

  if v_home then
    select * into v_biz from businesses where id = sv.business_id;
    if not (v_biz.home_visits and sv.home_visit) then raise exception 'APP:home_unavailable'; end if;
    if v_biz.lat is null or v_biz.lng is null then raise exception 'APP:no_location'; end if;
    v_address := btrim(coalesce(p_home_address, ''));
    if v_address = '' then raise exception 'APP:address_required'; end if;
    if char_length(v_address) > 300 then raise exception 'APP:too_long'; end if;
    if p_home_lat is null or p_home_lng is null
       or p_home_lat not between -90 and 90 or p_home_lng not between -180 and 180 then
      raise exception 'APP:invalid';
    end if;
    if _distance_km(v_biz.lat, v_biz.lng, p_home_lat, p_home_lng) > v_biz.home_radius_km then
      raise exception 'APP:out_of_area';
    end if;
    v_travel := make_interval(mins => v_biz.home_travel_min);
    v_fee := v_biz.home_fee;
  end if;

  -- One place at a time per person must hold across businesses too, so serialise this account's
  -- bookings. Lock order is always business first, then account, so two calls cannot deadlock.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));

  -- One account may hold at most three upcoming app bookings per business, whoever they are for.
  -- The row lock above makes the count safe against concurrent calls.
  if (select count(distinct coalesce(k.group_id, k.id)) from bookings k
       where k.business_id = sv.business_id and k.booked_by = v_uid and k.source = 'app'
         and k.status in ('pending_payment', 'confirmed') and k.starts_at > now()) >= 3 then
    raise exception 'APP:booking_limit';
  end if;

  -- The same person cannot hold two overlapping bookings, at any business.
  v_end := _booking_end(p_service_id, p_start);
  if v_end is not null and exists (
       select 1 from bookings k
        where k.booked_by = v_uid and k.for_self = v_for_self
          and k.pet_id is not distinct from p_pet_id
          and (v_for_self or p_pet_id is not null or lower(btrim(k.person_name)) = lower(btrim(v_name)))
          and k.status in ('pending_payment', 'confirmed')
          and tstzrange(k.starts_at, k.ends_at) && tstzrange(p_start, v_end)) then
    raise exception 'APP:person_busy';
  end if;

  if p_staff_id is not null then
    v_code := _slot_check(p_service_id, p_staff_id, p_start, v_gender, v_home);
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
      v_code := _slot_check(p_service_id, v_cand.staff_id, p_start, v_gender, v_home);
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

  v_busy := v_end + make_interval(mins => sv.buffer_min) + v_travel;
  if sv.needs_room and not v_home then
    v_room := _free_room(sv.section_id, p_start, v_busy);
    if v_room is null then raise exception 'APP:no_room'; end if;
  end if;

  begin
    insert into bookings (business_id, section_id, service_id, staff_id, room_id, booked_by, for_self,
                          person_name, person_phone, person_gender, source, starts_at, ends_at,
                          busy_until, price, status, notes,
                          busy_from, at_home, home_lat, home_lng, home_address, travel_fee, pet_id)
    values (sv.business_id, sv.section_id, sv.id, v_staff, v_room, v_uid, v_for_self,
            v_name, v_phone, v_gender, 'app', p_start, v_end, v_busy,
            coalesce((sv.size_prices ->> pt.size)::numeric, sv.price), 'confirmed',
            coalesce(p_notes, ''),
            p_start - v_travel, v_home, case when v_home then p_home_lat end, case when v_home then p_home_lng end,
            v_address, v_fee, pt.id)
    returning id into v_id;
  exception when exclusion_violation then
    get stacked diagnostics v_con = constraint_name;
    if v_con = 'bookings_room_no_overlap' then raise exception 'APP:no_room'; end if;
    raise exception 'APP:staff_busy';
  end;
  return v_id;
end $$;

-- 0033's create_walk_in: at a pet clinic a service's same-gender flag (kept from a spa registration that became a
-- clinic) does not refuse a staff member of another gender.
create or replace function create_walk_in(
  p_service_id uuid, p_staff_id uuid, p_start timestamptz default now(),
  p_person_name text default '', p_person_phone text default null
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
            v_name, v_phone, v_gender, 'walk_in', p_start, v_end, v_busy, sv.price, 'confirmed')
    returning id into v_id;
  exception when exclusion_violation then
    get stacked diagnostics v_con = constraint_name;
    if v_con = 'bookings_room_no_overlap' then raise exception 'APP:no_room'; end if;
    raise exception 'APP:staff_busy';
  end;
  return v_id;
end $$;

-- ---------------------------------------------------------------- reads
-- 0034's business_bookings with the booked pet at the end of each row: pet_id, and for the owner and the booking's own
-- staff member (who see the person's name) its species, breed, size, sex and birth date. Null for a booking without a pet.
drop function business_bookings(uuid, timestamptz, timestamptz, uuid, boolean);

create function business_bookings(
  p_business_id uuid, p_from timestamptz, p_to timestamptz,
  p_staff_id uuid default null, p_include_cancelled boolean default false)
returns table (
  id uuid, service_id uuid, service_name_ar text, service_name_en text, staff_id uuid, staff_name text,
  room_id uuid, starts_at timestamptz, ends_at timestamptz, busy_until timestamptz, status booking_status,
  source booking_source, person_first_name text, person_name text, person_phone text, person_gender gender,
  notes text, price numeric, late_cancel boolean, conflict boolean,
  busy_from timestamptz, at_home boolean, travel_fee numeric, home_address text, home_lat double precision,
  home_lng double precision, group_id uuid, group_size int,
  pet_id uuid, pet_species text, pet_breed text, pet_size text, pet_sex text, pet_birth_date date)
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
         _booking_conflict(b.status, b.source, b.business_id, b.staff_id, st.active, b.busy_from, b.busy_until),
         b.busy_from, b.at_home, b.travel_fee,
         case when v_owner or b.staff_id = any(v_mine) then b.home_address end,
         case when v_owner or b.staff_id = any(v_mine) then b.home_lat end,
         case when v_owner or b.staff_id = any(v_mine) then b.home_lng end,
         b.group_id,
         case when b.group_id is not null then (select count(*)::int from bookings g where g.group_id = b.group_id) end,
         b.pet_id,
         case when v_owner or b.staff_id = any(v_mine) then pt.species end,
         case when v_owner or b.staff_id = any(v_mine) then pt.breed end,
         case when v_owner or b.staff_id = any(v_mine) then pt.size end,
         case when v_owner or b.staff_id = any(v_mine) then pt.sex end,
         case when v_owner or b.staff_id = any(v_mine) then pt.birth_date end
    from bookings b
    join services sv on sv.id = b.service_id
    join staff st on st.id = b.staff_id
    left join pets pt on pt.id = b.pet_id
   where b.business_id = p_business_id
     and b.starts_at < p_to and b.ends_at > p_from
     and (p_staff_id is null or b.staff_id = p_staff_id)
     and (p_include_cancelled or b.status not in ('cancelled_by_customer', 'cancelled_by_business'))
   order by b.starts_at, b.id;
end $$;

-- 0036's my_bookings with pet_id at the end of each row.
drop function my_bookings(boolean, int, int);

create function my_bookings(p_upcoming boolean default true, p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, business_id uuid, business_name_ar text, business_name_en text, business_phone text,
  district text, cancel_free_hours int, service_name_ar text, service_name_en text, staff_name text,
  starts_at timestamptz, ends_at timestamptz, price numeric, status booking_status,
  for_self boolean, person_name text, late_cancel boolean, notes text,
  at_home boolean, travel_fee numeric, home_address text, home_lat double precision, home_lng double precision,
  group_id uuid, group_size int, group_arrangement text, busy_from timestamptz, pet_id uuid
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
         bk.busy_from, bk.pet_id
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

-- 0026's admin_businesses with vet_licence at the end of each row (null for other categories).
drop function admin_businesses(business_status);

create function admin_businesses(p_status business_status default null)
returns table (business_id uuid, name_ar text, name_en text, category_slug text, city_id uuid, district text,
               serves serves, status business_status, status_note text, cr_number text, phone text,
               owner_name text, owner_phone text, services int, staff int, photos int, upcoming int,
               created_at timestamptz, status_changed_at timestamptz, vet_licence text)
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
         b.created_at, b.status_changed_at, b.vet_licence
    from businesses b
    left join profiles p on p.id = b.owner_id
   where p_status is null or b.status = p_status
   order by (b.status <> 'pending'),
            case when b.status = 'pending' then b.created_at end,
            b.name_ar, b.id;
end $$;

-- 0034's business_clients: a pet's booking carries its owner's number, and the client is the owner, under the name on
-- the booker's profile (the visit's name, the pet's, when the profile has none or the booker is gone). A client with two
-- pets is one client. The result columns are unchanged, so it is replaced in place and keeps its grants.
create or replace function business_clients(p_business_id uuid, p_search text default null, p_limit int default 50, p_offset int default 0)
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
           (array_agg(coalesce(case when k.pet_id is not null
                                    then (select nullif(btrim(pr.full_name), '') from profiles pr where pr.id = k.booked_by) end,
                               k.person_name)
                      order by k.starts_at desc, k.created_at desc))[1] as nm,
           (count(*) filter (where k.status = 'completed'))::int as v,
           (count(*) filter (where k.status = 'no_show'))::int as ns,
           (count(*) filter (where k.status = 'confirmed' and k.starts_at > now()))::int as up,
           max(k.starts_at) filter (where k.status = 'completed') as lv
      from bookings k
     where k.business_id = p_business_id and k.person_phone is not null
       -- a group's guest carries the booker's number: the booker is the client, through their own row
       and not (k.group_id is not null and not k.for_self)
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

-- 0036's client_history with the visit's pet at the end of each row: pet_id and its species (the row's name is the
-- pet's). Null for a visit without a pet.
drop function client_history(uuid, text);

create function client_history(p_business_id uuid, p_phone text)
returns table (
  id uuid, service_id uuid, service_name_ar text, service_name_en text, staff_id uuid, staff_name text,
  room_id uuid, starts_at timestamptz, ends_at timestamptz, busy_until timestamptz, status booking_status,
  source booking_source, person_first_name text, person_name text, person_phone text, person_gender gender,
  notes text, price numeric, late_cancel boolean, conflict boolean,
  busy_from timestamptz, at_home boolean, travel_fee numeric, home_address text, home_lat double precision,
  home_lng double precision, pet_id uuid, pet_species text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  return query
  select b.id, b.service_id, sv.name_ar, sv.name_en, b.staff_id, st.name, b.room_id,
         b.starts_at, b.ends_at, b.busy_until, b.status, b.source,
         split_part(btrim(b.person_name), ' ', 1), b.person_name, b.person_phone, b.person_gender, b.notes,
         b.price, b.late_cancel,
         _booking_conflict(b.status, b.source, b.business_id, b.staff_id, st.active, b.busy_from, b.busy_until),
         b.busy_from, b.at_home, b.travel_fee, b.home_address, b.home_lat, b.home_lng, b.pet_id, pt.species
    from bookings b
    join services sv on sv.id = b.service_id
    join staff st on st.id = b.staff_id
    left join pets pt on pt.id = b.pet_id
   where b.business_id = p_business_id and b.person_phone = _client_phone(p_phone)
     -- a group's guest carries the booker's number: the booker's history shows their own row only
     and not (b.group_id is not null and not b.for_self)
   order by b.starts_at desc, b.id;
end $$;

-- ---------------------------------------------------------------- messages
-- 0034's _notify_booking: a pet booking carries the booker's phone, so its messages go to the booker as the booker's
-- (the confirmation, not "booked for you"; reminders and the business's cancellation with their account).
create or replace function _notify_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
  v_staff uuid;
  -- the person served, when they have the account; in a group or for a pet, the booker (the phone on the row is theirs)
  v_person uuid := case when new.for_self or new.group_id is not null or new.pet_id is not null then new.booked_by end;
begin
  if new.source <> 'app' then return new; end if; -- walk-ins are at the counter already
  select owner_id into v_owner from businesses where id = new.business_id;
  select profile_id into v_staff from staff where id = new.staff_id;
  if v_staff = v_owner then v_staff := null; end if;

  if tg_op = 'INSERT' then
    if new.status <> 'confirmed' then return new; end if;
    -- A group is one booking: its booker hears of it once (from the first row stored); the business of each person.
    if _group_told(new.group_id, new.id, 'booking_confirmed') then
      perform _queue('new_booking', 'push', v_owner, null, new.id, new.business_id, now());
      perform _queue('new_booking', 'push', v_staff, null, new.id, new.business_id, now());
      return new;
    end if;
    perform _queue('booking_confirmed', 'push', new.booked_by, null, new.id, new.business_id, now());
    if new.for_self or new.group_id is not null or new.pet_id is not null then
      perform _queue('booking_confirmed', 'sms', new.booked_by, new.person_phone, new.id, new.business_id, now());
    else
      perform _queue('guest_booked', 'sms', null, new.person_phone, new.id, new.business_id, now());
    end if;
    -- Not when the booking is barely more than a day away: it would arrive minutes after the confirmation.
    if new.starts_at > now() + interval '30 hours' then
      perform _queue('reminder_24h', 'push', new.booked_by, null, new.id, new.business_id, new.starts_at - interval '24 hours');
      perform _queue('reminder_24h', 'sms', v_person, new.person_phone, new.id, new.business_id, new.starts_at - interval '24 hours');
    end if;
    if new.starts_at - interval '2 hours' > now() then
      perform _queue('reminder_2h', 'push', new.booked_by, null, new.id, new.business_id, new.starts_at - interval '2 hours');
      perform _queue('reminder_2h', 'sms', v_person, new.person_phone, new.id, new.business_id, new.starts_at - interval '2 hours');
    end if;
    perform _queue('new_booking', 'push', v_owner, null, new.id, new.business_id, now());
    perform _queue('new_booking', 'push', v_staff, null, new.id, new.business_id, now());
  elsif new.status is distinct from old.status then
    if new.status = 'cancelled_by_business' and not _group_told(new.group_id, new.id, 'cancelled_by_business') then
      perform _queue('cancelled_by_business', 'push', new.booked_by, null, new.id, new.business_id, now());
      perform _queue('cancelled_by_business', 'sms', v_person, new.person_phone, new.id, new.business_id, now());
    elsif new.status = 'cancelled_by_customer' then
      perform _queue('cancelled_by_customer', 'push', v_owner, null, new.id, new.business_id, now());
      perform _queue('cancelled_by_customer', 'push', v_staff, null, new.id, new.business_id, now());
    elsif new.status = 'completed' and not _group_told(new.group_id, new.id, 'review_request') then
      -- Ask the person who booked for a review once the visit has settled.
      perform _queue('review_request', 'push', new.booked_by, null, new.id, new.business_id, now() + interval '2 hours');
    end if;
  end if;
  return new;
exception when others then
  -- A notification must never undo the booking or the cancellation itself.
  raise warning 'notify_booking %: %', new.id, sqlerrm;
  return new;
end $$;

-- ---------------------------------------------------------------- account deletion
-- 0034's delete_my_account: the person's pets go, with their photo files (queued); the bookings for a pet keep the
-- pet's name only (not the booker's number or notes; the pet link is cleared by the delete). Their bookings at a pet
-- clinic are pet bookings even when the pet was deleted before.
create or replace function delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  -- A listed business, or one with any booking, cannot be left without an owner: the team closes or hands it over.
  -- A registration still waiting or rejected, never booked, goes with the account.
  if exists (select 1 from businesses b
              where b.owner_id = v_uid
                and (b.status not in ('pending', 'rejected') or exists (select 1 from bookings k where k.business_id = b.id))) then
    raise exception 'APP:owns_business';
  end if;
  select phone into v_phone from profiles where id = v_uid;

  -- Upcoming bookings they made are cancelled as by the customer (the business is told by the notification trigger).
  update bookings set status = 'cancelled_by_customer', cancelled_at = now()
   where booked_by = v_uid and status in ('confirmed', 'pending_payment') and starts_at > now();
  -- Home-visit locations go with the person: on every booking they made (the location came from their device), and
  -- on the past bookings that carry their number. An upcoming visit someone else booked for them keeps its address.
  update bookings set home_lat = null, home_lng = null, home_address = null
   where booked_by = v_uid
      or (v_phone is not null and person_phone = v_phone and starts_at <= now());
  -- The business keeps that an appointment happened, not who it was for: their own bookings, and past bookings that
  -- carry their number whoever made them (a walk-in, a relative). Upcoming bookings others made for them stand.
  update bookings set person_name = 'عميل محذوف', person_phone = null, notes = ''
   where ((booked_by = v_uid and for_self)
      or (v_phone is not null and person_phone = v_phone and starts_at <= now()))
     and pet_id is null
     and not (booked_by = v_uid and exists (select 1 from businesses b where b.id = bookings.business_id and b.category_slug = 'pet_clinic'));
  -- A group's guests carry the booker's number, not their own: it goes with the booker.
  update bookings set person_phone = null where booked_by = v_uid and group_id is not null and not for_self;
  -- A pet's bookings keep the pet's name only: the booker's number and notes go with the booker. At a pet clinic every
  -- booking they made is for a pet, also once the pet itself was deleted (its link is gone then).
  update bookings set person_phone = null, notes = ''
   where booked_by = v_uid
     and (pet_id is not null
          or exists (select 1 from businesses b where b.id = bookings.business_id and b.category_slug = 'pet_clinic'));
  -- Bookings made for a guest keep the guest's details (the guest's data and the business's record).
  update bookings set booked_by = null where booked_by = v_uid;
  -- Businesses' private notes about this person.
  if v_phone is not null then delete from client_notes where phone = v_phone; end if;
  -- Packages bought in the shop stay as the business's record, without the person.
  if v_phone is not null then update packages set phone = null, person_name = 'عميل محذوف' where phone = v_phone; end if;

  -- A linked staff entry stays with the business, unlinked, without their photo or number; invitations to their
  -- number lose it too.
  insert into storage_cleanup (path)
  select s.photo_path from staff s where s.profile_id = v_uid and s.photo_path is not null
  on conflict (path) do nothing;
  update staff set profile_id = null, show_photo = false, photo_path = null, phone = null where profile_id = v_uid;
  if v_phone is not null then update staff set phone = null where phone = v_phone; end if;

  -- Their unbooked registrations (checked above) and everything under them; photo files are queued for removal.
  insert into storage_cleanup (path)
  select p.path from business_photos p join businesses b on b.id = p.business_id where b.owner_id = v_uid
  union
  select s.photo_path from staff s join businesses b on b.id = s.business_id where b.owner_id = v_uid and s.photo_path is not null
  on conflict (path) do nothing;
  delete from businesses where owner_id = v_uid;

  -- Their pets; each pet's photo is queued by its delete, and anything else left in their folder here.
  insert into storage_cleanup (bucket, path)
  select 'pets', o.name from storage.objects o where o.bucket_id = 'pets' and o.name like v_uid::text || '/%'
  on conflict (path) do nothing;
  delete from pets where owner_id = v_uid;

  -- The sign-in account; the profile, device tokens and the person's notifications go with it.
  delete from auth.users where id = v_uid;
end $$;

-- ---------------------------------------------------------------- privileges
-- Internal helpers: nobody but the owner. The functions dropped to change their arguments or result: the same
-- privileges as before (anon may execute the signed-in ones only to receive APP:auth_required).
revoke all on function _guard_pet() from public, anon, authenticated;
revoke all on function _queue_pet_photo() from public, anon, authenticated;
revoke all on function _guard_size_prices() from public, anon, authenticated;
revoke all on function pet_photo_writable(text) from public, anon, authenticated;
revoke all on function create_booking(uuid, timestamptz, uuid, text, text, gender, text, boolean, double precision, double precision, text, uuid) from public, anon, authenticated;
revoke all on function business_bookings(uuid, timestamptz, timestamptz, uuid, boolean) from public, anon, authenticated;
revoke all on function my_bookings(boolean, int, int) from public, anon, authenticated;
revoke all on function admin_businesses(business_status) from public, anon, authenticated;
revoke all on function client_history(uuid, text) from public, anon, authenticated;
grant execute on function pet_photo_writable(text) to anon, authenticated;
grant execute on function create_booking(uuid, timestamptz, uuid, text, text, gender, text, boolean, double precision, double precision, text, uuid) to anon, authenticated;
grant execute on function business_bookings(uuid, timestamptz, timestamptz, uuid, boolean) to anon, authenticated;
grant execute on function my_bookings(boolean, int, int) to anon, authenticated;
grant execute on function admin_businesses(business_status) to anon, authenticated;
grant execute on function client_history(uuid, text) to anon, authenticated;
