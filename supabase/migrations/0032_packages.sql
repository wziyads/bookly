-- Package tracking (Plan 8; spec spas, decision 14): packages are sold in the shop; the app tracks the sessions left.
-- Closed to clients; owners record and close, owners and staff read, customers see their own.

create table packages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  phone text,
  person_name text not null default '' check (char_length(person_name) <= 80),
  service_id uuid not null references services(id),
  sessions_total int not null check (sessions_total between 1 and 50),
  sessions_used int not null default 0 check (sessions_used >= 0 and sessions_used <= sessions_total),
  expires_on date,
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index packages_lookup_idx on packages (business_id, phone, service_id);
create table package_uses (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references packages(id) on delete cascade,
  booking_id uuid not null unique references bookings(id),
  used_at timestamptz not null default now()
);
revoke all on packages, package_uses from anon, authenticated;
alter table packages enable row level security;
alter table package_uses enable row level security;

create function save_package(p_business_id uuid, p_phone text, p_name text, p_service_id uuid, p_sessions int,
                             p_expires_on date default null, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_phone text := nullif(normalize_phone(translate(coalesce(p_phone, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789')), '');
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  if v_phone is null or v_phone !~ '^\+9665[0-9]{8}$' then raise exception 'APP:invalid_phone'; end if;
  if not exists (select 1 from services where id = p_service_id and business_id = p_business_id) then raise exception 'APP:invalid'; end if;
  if p_sessions is null or p_sessions not between 1 and 50 then raise exception 'APP:invalid'; end if;
  if p_expires_on is not null and p_expires_on < (now() at time zone 'Asia/Riyadh')::date then raise exception 'APP:invalid'; end if;
  if char_length(btrim(coalesce(p_note, ''))) > 200 then raise exception 'APP:too_long'; end if;
  insert into packages (business_id, phone, person_name, service_id, sessions_total, expires_on, note)
  values (p_business_id, v_phone, left(btrim(coalesce(p_name, '')), 80), p_service_id, p_sessions, p_expires_on, btrim(coalesce(p_note, '')))
  returning id into v_id;
  return v_id;
end $$;

create function close_package(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_business uuid;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  select business_id into v_business from packages where id = p_id;
  if not found then raise exception 'APP:not_found'; end if;
  if not coalesce(is_business_owner(v_business), false) then raise exception 'APP:forbidden'; end if;
  update packages set closed_at = coalesce(closed_at, now()) where id = p_id;
end $$;

create function business_packages(p_business_id uuid, p_phone text default null)
returns table (package_id uuid, phone text, person_name text, service_id uuid, service_name_ar text, service_name_en text,
               sessions_total int, sessions_used int, sessions_left int, expires_on date, note text, created_at timestamptz, closed boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_phone text := nullif(normalize_phone(translate(coalesce(p_phone, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789')), '');
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  -- Owner only: clients' names and numbers are for the owner (and the assigned staff member per booking), spec decision 10.
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  return query
  select p.id, p.phone, p.person_name, p.service_id, s.name_ar, s.name_en, p.sessions_total, p.sessions_used,
         p.sessions_total - p.sessions_used, p.expires_on, p.note, p.created_at, p.closed_at is not null
    from packages p join services s on s.id = p.service_id
   where p.business_id = p_business_id and (v_phone is null or p.phone = v_phone)
   order by p.created_at desc, p.id;
end $$;

create function my_packages()
returns table (package_id uuid, business_id uuid, business_name_ar text, business_name_en text, service_name_ar text,
               service_name_en text, sessions_total int, sessions_left int, expires_on date)
language plpgsql stable security definer set search_path = public as $$
declare v_phone text;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  select phone into v_phone from profiles where id = auth.uid();
  return query
  select p.id, b.id, b.name_ar, b.name_en, s.name_ar, s.name_en, p.sessions_total, p.sessions_total - p.sessions_used, p.expires_on
    from packages p join businesses b on b.id = p.business_id join services s on s.id = p.service_id
   where v_phone is not null and p.phone = v_phone and p.closed_at is null and p.sessions_used < p.sessions_total
     and (p.expires_on is null or p.expires_on >= (now() at time zone 'Asia/Riyadh')::date)
   order by p.created_at desc, p.id;
end $$;

-- A visit marked completed uses a session of the oldest open package for that number and service (not expired by
-- the visit's day); a correction away from completed gives it back. A failure here never blocks the status change.
create function _use_package() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_pkg uuid;
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    if new.person_phone is null or exists (select 1 from package_uses where booking_id = new.id) then return new; end if;
    select p.id into v_pkg from packages p
     where p.business_id = new.business_id and p.phone = new.person_phone and p.service_id = new.service_id
       and p.closed_at is null and p.sessions_used < p.sessions_total
       and (p.expires_on is null or p.expires_on >= (new.starts_at at time zone 'Asia/Riyadh')::date)
       -- A visit from before the day the package was sold never uses it.
       and (new.starts_at at time zone 'Asia/Riyadh')::date >= (p.created_at at time zone 'Asia/Riyadh')::date
     order by p.created_at, p.id
     limit 1
     for update;
    if v_pkg is not null then
      insert into package_uses (package_id, booking_id) values (v_pkg, new.id);
      update packages set sessions_used = sessions_used + 1 where id = v_pkg;
    end if;
  elsif old.status = 'completed' and new.status is distinct from 'completed' then
    with gone as (delete from package_uses where booking_id = new.id returning package_id)
    update packages set sessions_used = greatest(sessions_used - 1, 0) where id in (select package_id from gone);
  end if;
  return new;
exception when others then
  raise warning 'use_package %: %', new.id, sqlerrm;
  return new;
end $$;
create trigger use_package after update of status on bookings
  for each row execute function _use_package();

-- A service with a package cannot be deleted either (deactivate it instead); 0019 plus the packages check.
create or replace function _refuse_delete_if_booked() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (tg_table_name = 'staff' and exists (select 1 from bookings where staff_id = old.id))
     or (tg_table_name = 'services' and (exists (select 1 from bookings where service_id = old.id)
                                         or exists (select 1 from packages where service_id = old.id)))
     or (tg_table_name = 'rooms' and exists (select 1 from bookings where room_id = old.id)) then
    raise exception 'APP:in_use';
  end if;
  return old;
end $$;

-- Account deletion also removes the person from packages (0030 plus one step).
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
  -- The business keeps that an appointment happened, not who it was for: their own bookings, and past bookings that
  -- carry their number whoever made them (a walk-in, a relative). Upcoming bookings others made for them stand.
  update bookings set person_name = 'عميل محذوف', person_phone = null, notes = ''
   where (booked_by = v_uid and for_self)
      or (v_phone is not null and person_phone = v_phone and starts_at <= now());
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

  -- The sign-in account; the profile, device tokens and the person's notifications go with it.
  delete from auth.users where id = v_uid;
end $$;

revoke all on function save_package(uuid, text, text, uuid, int, date, text) from public, anon, authenticated;
revoke all on function close_package(uuid) from public, anon, authenticated;
revoke all on function business_packages(uuid, text) from public, anon, authenticated;
revoke all on function my_packages() from public, anon, authenticated;
grant execute on function save_package(uuid, text, text, uuid, int, date, text) to anon, authenticated;
grant execute on function close_package(uuid) to anon, authenticated;
grant execute on function business_packages(uuid, text) to anon, authenticated;
grant execute on function my_packages() to anon, authenticated;
