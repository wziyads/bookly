create extension if not exists btree_gist;

create type gender as enum ('male', 'female');
create type serves as enum ('men', 'women', 'both');
create type business_status as enum ('pending', 'approved', 'rejected', 'suspended');
create type booking_status as enum ('pending_payment', 'confirmed', 'completed', 'no_show', 'cancelled_by_customer', 'cancelled_by_business');
create type booking_source as enum ('app', 'walk_in');
create type schedule_kind as enum ('regular', 'ramadan');
create type period_kind as enum ('ramadan', 'eid_fitr', 'eid_adha');

create table cities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name_ar text not null,
  name_en text not null,
  lat double precision not null,
  lng double precision not null
);
insert into cities (slug, name_ar, name_en, lat, lng) values
  ('buraydah', 'بريدة', 'Buraydah', 26.3260, 43.9750),
  ('unaizah', 'عنيزة', 'Unaizah', 26.0840, 43.9935),
  ('ar-rass', 'الرس', 'Ar Rass', 25.8694, 43.4973);

create table categories (
  slug text primary key,
  name_ar text not null,
  name_en text not null,
  sort_order int not null default 0
);
insert into categories (slug, name_ar, name_en, sort_order) values
  ('barber', 'حلاق', 'Barber', 1),
  ('spa', 'سبا', 'Spa', 2),
  ('event_service', 'خدمات المناسبات', 'Event services', 3);

create table calendar_periods (
  id uuid primary key default gen_random_uuid(),
  kind period_kind not null,
  starts_on date not null,
  ends_on date not null,
  check (ends_on >= starts_on)
);

create table prayer_times (
  city_id uuid not null references cities(id),
  day date not null,
  fajr timestamptz not null,
  dhuhr timestamptz not null,
  asr timestamptz not null,
  maghrib timestamptz not null,
  isha timestamptz not null,
  primary key (city_id, day)
);

create function normalize_phone(p text) returns text
language plpgsql immutable as $$
declare c text := regexp_replace(coalesce(p, ''), '[\s\-]', '', 'g');
begin
  if p is null then return null; end if;
  if c ~ '^\+?9665\d{8}$' then return '+966' || right(c, 9); end if;
  if c ~ '^0?5\d{8}$' then return '+966' || right(c, 9); end if;
  return btrim(p);
end $$;

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text not null default '',
  phone text,
  gender gender,
  locale text not null default 'ar' check (locale in ('ar', 'en')),
  hijri_first boolean not null default true,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false)
$$;

create function _handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, phone, full_name)
  values (new.id, normalize_phone(new.phone), coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function _handle_new_user();

create function _guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_admin()
     and (new.phone is distinct from old.phone or new.is_admin is distinct from old.is_admin) then
    raise exception 'APP:forbidden';
  end if;
  return new;
end $$;
create trigger guard_profile before update on profiles
  for each row execute function _guard_profile();
