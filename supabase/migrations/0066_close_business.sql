-- Plan 54: an owner can close their business for good, and then delete their account.
--
-- A closed business is status 'closed' (0065). Every visitor path already asks for 'approved', so it leaves search, its page and
-- booking without touching those functions. The owner closes it with close_business (the guard lets only that function set it,
-- through app.close); it is permanent: the owner cannot edit it, the admin cannot change it, nothing reopens it.
--
--  1. closing_summary(business): what closing would cancel and leave open (owner only), for the confirmation.
--  2. close_business(business): locks the business, sets it closed, cancels its upcoming bookings and hall bookings
--     (confirmed or pending_payment, starting later; a group once). The existing triggers tell each customer: push and SMS,
--     once. Past and started bookings and all packages stay.
--  3. _guard_business (0050) with the closing and the closed rules; admin_set_business_status (0052) refuses a closed business
--     and the value 'closed'; create_walk_in (0048) checks the status again under the lock (create_booking, create_group_booking
--     and create_venue_booking already check it after theirs).
--  4. delete_my_account (0061): an owner whose businesses are all closed may delete the account. A closed business with a
--     booking, hall booking or package stays by name only, ownerless (businesses.owner_id becomes nullable), and its personal
--     data goes; a closed one without any goes with the account.
--  5. A closed business takes on nothing new: no package is sold and no service or team member added (_refuse_when_closed).
--
-- Every use of businesses.owner_id was checked for a null owner (see the Plan 54 follow-up notes): the policies and
-- is_business_owner compare with = (null never matches); the notification triggers read it into a variable that _queue skips
-- when null; admin_businesses joins profiles with a left join; my_businesses, enqueue_daily_agenda and the staff-linked reads use
-- <> or join on status 'approved', and a closed business is neither. No other function changes.
set lock_timeout = '5s';

alter table businesses alter column owner_id drop not null;

create or replace function _guard_business() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- The Arabic business name: required, at most 80 characters, stored trimmed of all whitespace incl. tab, newline, U+00A0 and U+3000 (every writer, admins included).
  if tg_op = 'INSERT' or new.name_ar is distinct from old.name_ar then
    new.name_ar := regexp_replace(coalesce(new.name_ar, ''), E'^[\\s\u00A0\u3000]+|[\\s\u00A0\u3000]+$', '', 'g');
    if new.name_ar = '' then raise exception 'APP:name_required'; end if;
    if char_length(new.name_ar) > 80 then raise exception 'APP:too_long'; end if;
  end if;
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

  -- Closing goes through close_business and is permanent, for an admin who owns the business too.
  if tg_op = 'UPDATE' and auth.uid() is not null and new.status is distinct from old.status
     and (old.status = 'closed'
          or (new.status = 'closed' and current_setting('app.close', true) is distinct from old.id::text)) then
    raise exception 'APP:forbidden';
  end if;

  if auth.uid() is null or is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.owner_id := auth.uid();
    new.status_note := '';
    new.status_changed_at := null;
  elsif old.status = 'rejected' and new.status = 'pending'
     and current_setting('app.resubmit', true) = old.id::text
     and new.status_note is not distinct from old.status_note
     and new.owner_id is not distinct from old.owner_id
     and new.serves is not distinct from old.serves then
    null; -- the owner's resubmission, from resubmit_business: only the status and its time change hands; the earlier reason stays for the admin
  elsif old.status <> 'closed' and new.status = 'closed'
     and current_setting('app.close', true) = old.id::text
     and new.owner_id is not distinct from old.owner_id
     and new.serves is not distinct from old.serves then
    null; -- the owner's own closing, from close_business: the status, its note and its time change hands
  elsif old.status = 'closed' and new.status = 'closed' and new.owner_id is null
     and old.owner_id = auth.uid()
     and current_setting('app.close_clear', true) = old.id::text then
    null; -- the closed business's owner deleting the account, from delete_my_account: the owner, the phone, the address and the owner's text go
  elsif old.status = 'closed' then
    raise exception 'APP:forbidden'; -- a closed business cannot be edited or reopened
  elsif new.status is distinct from old.status
     or new.owner_id is distinct from old.owner_id
     or new.serves is distinct from old.serves
     or new.status_note is distinct from old.status_note
     or new.status_changed_at is distinct from old.status_changed_at then
    raise exception 'APP:forbidden';
  elsif old.status in ('approved', 'suspended')
     and (new.name_ar is distinct from old.name_ar
          or new.cr_number is distinct from old.cr_number
          or new.category_slug is distinct from old.category_slug
          or new.city_id is distinct from old.city_id
          or new.vet_licence is distinct from old.vet_licence) then
    raise exception 'APP:forbidden';
  end if;
  return new;
end $$;

-- The row is read with the lock the foreign key takes anyway, so an insert that meets a closing waits for it and is refused.
create function _refuse_when_closed() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_status business_status;
begin
  if auth.uid() is null then return new; end if;
  select status into v_status from businesses where id = new.business_id for key share;
  if v_status = 'closed' then raise exception 'APP:forbidden'; end if;
  return new;
end $$;
create trigger refuse_when_closed before insert on packages
  for each row execute function _refuse_when_closed();
create trigger refuse_when_closed before insert on staff
  for each row execute function _refuse_when_closed();
create trigger refuse_when_closed before insert on services
  for each row execute function _refuse_when_closed();

create or replace function admin_set_business_status(p_business_id uuid, p_status business_status, p_note text default '',
                                          p_name_ar text default null, p_cr_number text default null,
                                          p_vet_licence text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  b businesses%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  -- Locked: an owner's edit in flight lands before the comparison below, or waits until after the decision.
  select * into b from businesses where id = p_business_id for update;
  if not found then raise exception 'APP:not_found'; end if;
  -- A closed business cannot be changed, and closing is the owner's act: the admin never sets it.
  if b.status = 'closed' then raise exception 'APP:invalid_transition'; end if;
  if p_status in ('pending', 'closed') then raise exception 'APP:invalid'; end if;
  if p_status = b.status then raise exception 'APP:invalid_transition'; end if;
  if p_status in ('rejected', 'suspended') then
    if v_note = '' then raise exception 'APP:note_required'; end if;
    if char_length(v_note) > 300 then raise exception 'APP:too_long'; end if;
  else
    v_note := '';
    -- Approval is of the version the admin saw: each value sent must still be the stored one.
    if (p_name_ar is not null and b.name_ar <> p_name_ar)
       or (p_cr_number is not null and b.cr_number <> p_cr_number)
       or (p_vet_licence is not null and coalesce(b.vet_licence, '') <> p_vet_licence) then
      raise exception 'APP:details_changed';
    end if;
  end if;
  update businesses set status = p_status, status_note = v_note, status_changed_at = now() where id = p_business_id;
end $$;

create or replace function create_walk_in(
  p_service_id uuid, p_staff_id uuid, p_start timestamptz default now(),
  p_person_name text default '', p_person_phone text default null, p_size text default null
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
  v_price numeric;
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
  if st.id is null or not sv.active or sv.kind = 'site_visit' or not st.active or st.business_id <> sv.business_id
     or not exists (select 1 from businesses where id = sv.business_id and status = 'approved') then
    raise exception 'APP:unavailable';
  end if;
  if p_size is not null then
    if p_size not in ('small', 'medium', 'large') or sv.size_prices is null then raise exception 'APP:invalid'; end if;
    v_price := (sv.size_prices ->> p_size)::numeric;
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
  -- Again under the lock: a business closed while this call waited takes no walk-in.
  if not exists (select 1 from businesses where id = sv.business_id and status = 'approved') then
    raise exception 'APP:unavailable';
  end if;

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
            v_name, v_phone, v_gender, 'walk_in', p_start, v_end, v_busy, coalesce(v_price, sv.price), 'confirmed')
    returning id into v_id;
  exception when exclusion_violation then
    get stacked diagnostics v_con = constraint_name;
    if v_con = 'bookings_room_no_overlap' then raise exception 'APP:no_room'; end if;
    raise exception 'APP:staff_busy';
  end;
  return v_id;
end $$;

create or replace function delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
  r record;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  -- A listed business, or one with any booking, cannot be left without an owner: the owner closes it first (close_business).
  -- A registration still waiting or rejected, never booked, goes with the account; so does a closed one never booked.
  if exists (select 1 from businesses b
              where b.owner_id = v_uid and b.status <> 'closed'
                and (b.status not in ('pending', 'rejected') or exists (select 1 from bookings k where k.business_id = b.id)
                     or exists (select 1 from venue_bookings v where v.business_id = b.id))) then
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
  -- Venue bookings are in the booker's own name and number: upcoming ones are cancelled as by the customer (the venue is
  -- told by the notification trigger; the sections are freed), and the venue keeps that each event happened, not who
  -- booked it: every one they made, and past ones that carry their number.
  update venue_bookings set status = 'cancelled_by_customer', cancelled_at = now()
   where booked_by = v_uid and status in ('confirmed', 'pending_payment') and starts_at > now();
  update venue_bookings set person_name = 'عميل محذوف', person_phone = null, notes = ''
   where booked_by = v_uid or (v_phone is not null and person_phone = v_phone and starts_at <= now());
  update venue_bookings set booked_by = null where booked_by = v_uid;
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

  -- A closed business that was booked or sold a package stays, so its customers keep their own history: by name only,
  -- with no owner, phone, address, location or description, no photo, no staff link, number, photo or time off, no private
  -- note about a client or on a package, and no phone, note or home address on its bookings (the person's name stays: the
  -- customer's own list shows it; a package keeps its number, which is how its customer finds it). Staff and photo files are
  -- queued for removal. The business row goes last: its guard allows this one change from this function only.
  for r in select b.id from businesses b
            where b.owner_id = v_uid and b.status = 'closed'
              and (exists (select 1 from bookings k where k.business_id = b.id)
                   or exists (select 1 from venue_bookings v where v.business_id = b.id)
                   or exists (select 1 from packages p where p.business_id = b.id)) loop
    insert into storage_cleanup (path)
    select p.path from business_photos p where p.business_id = r.id
    union
    select s.photo_path from staff s where s.business_id = r.id and s.photo_path is not null
    on conflict (path) do nothing;
    delete from business_photos where business_id = r.id;
    update staff set profile_id = null, phone = null, photo_path = null, show_photo = false where business_id = r.id;
    delete from time_off where business_id = r.id;
    delete from client_notes where business_id = r.id;
    update packages set note = '' where business_id = r.id;
    update bookings set person_phone = null, notes = '', home_lat = null, home_lng = null, home_address = null
     where business_id = r.id;
    update venue_bookings set person_phone = null, notes = '' where business_id = r.id;
    perform set_config('app.close_clear', r.id::text, true);
    update businesses set owner_id = null, phone = null, lat = null, lng = null, address = '', description = '', description_en = ''
     where id = r.id;
    perform set_config('app.close_clear', '', true);
  end loop;

  -- Their unbooked registrations (checked above) and everything under them; photo files are queued for removal.
  insert into storage_cleanup (path)
  select p.path from business_photos p join businesses b on b.id = p.business_id where b.owner_id = v_uid
  union
  select s.photo_path from staff s join businesses b on b.id = s.business_id where b.owner_id = v_uid and s.photo_path is not null
  on conflict (path) do nothing;
  -- A package recorded for a business that was never approved goes with it (the services under it refuse to go while a
  -- package refers to them); an approved or suspended business never reaches here, and a closed one that stays has no owner now.
  delete from packages where business_id in (select id from businesses where owner_id = v_uid);
  delete from businesses where owner_id = v_uid;

  -- Their pets; each pet's photo is queued by its delete, and anything else left in their folder here.
  insert into storage_cleanup (bucket, path)
  select 'pets', o.name from storage.objects o where o.bucket_id = 'pets' and o.name like v_uid::text || '/%'
  on conflict (path) do nothing;
  delete from pets where owner_id = v_uid;

  -- The sign-in account; the profile, device tokens and the person's notifications go with it.
  delete from auth.users where id = v_uid;
end $$;

-- ---------------------------------------------------------------- closing_summary, close_business
create function closing_summary(p_business_id uuid) returns table (upcoming int, packages int)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  return query
  select (select count(distinct coalesce(k.group_id, k.id))::int from bookings k
           where k.business_id = p_business_id and k.status in ('confirmed', 'pending_payment') and k.starts_at > now())
         + (select count(*)::int from venue_bookings v
             where v.business_id = p_business_id and v.status in ('confirmed', 'pending_payment') and v.starts_at > now()),
         (select count(*)::int from packages p
           where p.business_id = p_business_id and p.closed_at is null and p.sessions_used < p.sessions_total
             and (p.expires_on is null or p.expires_on >= (now() at time zone 'Asia/Riyadh')::date));
end $$;

create function close_business(p_business_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  b businesses%rowtype;
  v_bookings int;
  v_halls int;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  -- Locked first, as the booking functions do: a booking being made lands before the cancellations or is refused after.
  select * into b from businesses where id = p_business_id for update;
  if b.status = 'closed' then raise exception 'APP:invalid_transition'; end if;

  perform set_config('app.close', p_business_id::text, true);
  update businesses set status = 'closed', status_note = '', status_changed_at = now() where id = p_business_id;
  perform set_config('app.close', '', true);

  -- A group's row is locked before its bookings, as set_booking_status does, so a call on the same group cannot deadlock this.
  perform 1 from booking_groups g
   where g.id in (select k.group_id from bookings k
                   where k.business_id = p_business_id and k.group_id is not null
                     and k.status in ('confirmed', 'pending_payment') and k.starts_at > now())
   order by g.id for update;
  with cancelled as (
    update bookings set status = 'cancelled_by_business', cancelled_at = now()
     where business_id = p_business_id and status in ('confirmed', 'pending_payment') and starts_at > now()
    returning id, group_id)
  select count(distinct coalesce(group_id, id))::int into v_bookings from cancelled;
  with cancelled as (
    update venue_bookings set status = 'cancelled_by_business', cancelled_at = now()
     where business_id = p_business_id and status in ('confirmed', 'pending_payment') and starts_at > now()
    returning id)
  select count(*)::int into v_halls from cancelled;
  return v_bookings + v_halls;
end $$;

-- ---------------------------------------------------------------- privileges
-- The new functions are for a signed-in owner only. The replaced ones keep theirs (create or replace); 0064 took anon off
-- create_walk_in, admin_set_business_status and delete_my_account, and stays.
revoke all on function _refuse_when_closed() from public, anon, authenticated;
revoke all on function closing_summary(uuid) from public, anon, authenticated;
revoke all on function close_business(uuid) from public, anon, authenticated;
grant execute on function closing_summary(uuid) to authenticated;
grant execute on function close_business(uuid) to authenticated;
