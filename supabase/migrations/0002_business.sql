create table businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users,
  category_slug text not null references categories(slug),
  name_ar text not null,
  name_en text not null default '',
  description text not null default '',
  city_id uuid not null references cities(id),
  district text not null default '',
  address text not null default '',
  lat double precision,
  lng double precision,
  phone text,
  cr_number text not null,
  serves serves not null,
  status business_status not null default 'pending',
  hide_staff_photos boolean not null default false,
  closes_for_prayer boolean not null default true,
  prayer_minutes int not null default 30 check (prayer_minutes between 10 and 60),
  jumuah_minutes int not null default 60 check (jumuah_minutes between 30 and 120),
  slot_interval_min int not null default 15 check (slot_interval_min in (5, 10, 15, 20, 30, 60)),
  min_notice_min int not null default 30 check (min_notice_min >= 0),
  max_days_ahead int not null default 60 check (max_days_ahead > 0),
  cancel_free_hours int not null default 2 check (cancel_free_hours >= 0),
  created_at timestamptz not null default now()
);

create function _guard_business() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.owner_id := auth.uid();
  elsif new.status is distinct from old.status
     or new.owner_id is distinct from old.owner_id
     or new.serves is distinct from old.serves then
    raise exception 'APP:forbidden';
  end if;
  return new;
end $$;
create trigger guard_business before insert or update on businesses
  for each row execute function _guard_business();

create table sections (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  gender gender not null,
  unique (business_id, gender),
  unique (id, business_id)
);

create function _create_sections() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.serves in ('men', 'both') then
    insert into sections (business_id, gender) values (new.id, 'male');
  end if;
  if new.serves in ('women', 'both') then
    insert into sections (business_id, gender) values (new.id, 'female');
  end if;
  return new;
end $$;
create trigger create_sections after insert on businesses
  for each row execute function _create_sections();

create table staff (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  section_id uuid not null,
  profile_id uuid references profiles(id),
  name text not null,
  title text not null default '',
  phone text,
  gender gender not null,
  show_photo boolean not null default false,
  photo_path text,
  active boolean not null default true,
  unique (id, business_id),
  foreign key (section_id, business_id) references sections (id, business_id)
);

create function _staff_defaults() returns trigger
language plpgsql set search_path = public as $$
begin
  new.phone := normalize_phone(new.phone);
  if new.gender is distinct from (select gender from sections where id = new.section_id) then
    raise exception 'APP:gender_section';
  end if;
  return new;
end $$;
create trigger staff_defaults before insert or update on staff
  for each row execute function _staff_defaults();

create table rooms (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  section_id uuid not null,
  name text not null,
  active boolean not null default true,
  foreign key (section_id, business_id) references sections (id, business_id)
);

create table services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  section_id uuid not null,
  name_ar text not null,
  name_en text not null default '',
  duration_min int not null check (duration_min between 5 and 720),
  buffer_min int not null default 0 check (buffer_min between 0 and 120),
  price numeric(10, 2) not null check (price >= 0),
  same_gender_staff boolean not null default false,
  through_prayer boolean not null default false,
  needs_room boolean not null default false,
  active boolean not null default true,
  foreign key (section_id, business_id) references sections (id, business_id)
);

create table staff_services (
  staff_id uuid not null references staff(id) on delete cascade,
  service_id uuid not null references services(id) on delete cascade,
  primary key (staff_id, service_id)
);

create function _check_staff_service() returns trigger
language plpgsql set search_path = public as $$
begin
  if not exists (
    select 1 from staff st, services sv
    where st.id = new.staff_id and sv.id = new.service_id
      and st.business_id = sv.business_id and st.section_id = sv.section_id
  ) then
    raise exception 'APP:invalid';
  end if;
  return new;
end $$;
create trigger check_staff_service before insert or update on staff_services
  for each row execute function _check_staff_service();

create function is_business_owner(p_business_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from businesses where id = p_business_id and owner_id = auth.uid())
$$;

create function is_business_staff(p_business_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from staff
    where business_id = p_business_id and profile_id = auth.uid() and active
  )
$$;
