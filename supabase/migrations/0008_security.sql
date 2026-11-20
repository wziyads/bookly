-- Task 8: row-level security, grants, privacy view, admin and staff functions.

-- ---------------------------------------------------------------- helpers
create function is_business_visible(p_business_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select b.status = 'approved'
        or b.owner_id = auth.uid()
        or exists (select 1 from staff s where s.business_id = b.id and s.profile_id = auth.uid() and s.active)
        or is_admin()
    from businesses b where b.id = p_business_id
  ), false)
$$;

create function staff_business_id(p_staff_id uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select business_id from staff where id = p_staff_id
$$;

-- ---------------------------------------------------------------- triggers
create function _forbid_scope_change() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null
     and (new.business_id is distinct from old.business_id
          or new.section_id is distinct from old.section_id) then
    raise exception 'APP:forbidden';
  end if;
  return new;
end $$;
create trigger forbid_scope_change before update on staff
  for each row execute function _forbid_scope_change();
create trigger forbid_scope_change before update on rooms
  for each row execute function _forbid_scope_change();
create trigger forbid_scope_change before update on services
  for each row execute function _forbid_scope_change();

create function _forbid_time_off_business_change() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and new.business_id is distinct from old.business_id then
    raise exception 'APP:forbidden';
  end if;
  return new;
end $$;
create trigger forbid_business_change before update on time_off
  for each row execute function _forbid_time_off_business_change();

-- staff.profile_id: clients may only unlink (set null). Linking is allowed only when the caller sets it
-- to their own id on an unlinked row whose phone equals their (client-uneditable) profile phone, which
-- is exactly what link_staff_account does; this cannot be spoofed because both inputs are server-held.
create function _guard_staff_link() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(is_admin(), false) then return new; end if;
  if tg_op = 'INSERT' then
    if new.profile_id is not null then raise exception 'APP:forbidden'; end if;
  elsif new.profile_id is distinct from old.profile_id and new.profile_id is not null then
    if not (old.profile_id is null
            and new.profile_id = auth.uid()
            and new.phone is not null
            and new.phone = (select p.phone from profiles p where p.id = auth.uid())) then
      raise exception 'APP:forbidden';
    end if;
  end if;
  return new;
end $$;
create trigger guard_staff_link before insert or update on staff
  for each row execute function _guard_staff_link();

create function _check_time_off_staff() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.staff_id is not null
     and (select business_id from staff where id = new.staff_id) is distinct from new.business_id then
    raise exception 'APP:invalid';
  end if;
  return new;
end $$;
create trigger check_time_off_staff before insert or update on time_off
  for each row execute function _check_time_off_staff();

-- ---------------------------------------------------------------- RLS on
alter table cities enable row level security;
alter table categories enable row level security;
alter table calendar_periods enable row level security;
alter table prayer_times enable row level security;
alter table profiles enable row level security;
alter table businesses enable row level security;
alter table sections enable row level security;
alter table staff enable row level security;
alter table rooms enable row level security;
alter table services enable row level security;
alter table staff_services enable row level security;
alter table shifts enable row level security;
alter table shift_overrides enable row level security;
alter table time_off enable row level security;
alter table bookings enable row level security;

-- reference tables: public read, admin write
create policy cities_read on cities for select using (true);
create policy cities_admin on cities for all using (is_admin()) with check (is_admin());
create policy categories_read on categories for select using (true);
create policy categories_admin on categories for all using (is_admin()) with check (is_admin());
create policy calendar_periods_read on calendar_periods for select using (true);
create policy calendar_periods_admin on calendar_periods for all using (is_admin()) with check (is_admin());
create policy prayer_times_read on prayer_times for select using (true);
create policy prayer_times_admin on prayer_times for all using (is_admin()) with check (is_admin());

-- profiles
create policy profiles_read on profiles for select using (id = auth.uid() or is_admin());
create policy profiles_update on profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

-- businesses
create policy businesses_read on businesses for select using (
  status = 'approved' or owner_id = auth.uid() or is_business_staff(id) or is_admin());
create policy businesses_insert on businesses for insert with check (owner_id = auth.uid());
create policy businesses_update on businesses for update
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- sections (created by trigger from businesses.serves; read-only for clients)
create policy sections_read on sections for select using (is_business_visible(business_id));

-- staff: owner, the linked member's own row, admins
create policy staff_read on staff for select using (
  is_business_owner(business_id) or profile_id = auth.uid() or is_admin());
create policy staff_write on staff for all
  using (is_business_owner(business_id)) with check (is_business_owner(business_id));

-- rooms, services
create policy rooms_read on rooms for select using (is_business_visible(business_id));
create policy rooms_write on rooms for all
  using (is_business_owner(business_id)) with check (is_business_owner(business_id));
create policy services_read on services for select using (is_business_visible(business_id));
create policy services_write on services for all
  using (is_business_owner(business_id)) with check (is_business_owner(business_id));

-- tables reached through the staff row
create policy staff_services_read on staff_services for select
  using (is_business_visible(staff_business_id(staff_id)));
create policy staff_services_write on staff_services for all
  using (is_business_owner(staff_business_id(staff_id)))
  with check (is_business_owner(staff_business_id(staff_id)));
create policy shifts_read on shifts for select
  using (is_business_visible(staff_business_id(staff_id)));
create policy shifts_write on shifts for all
  using (is_business_owner(staff_business_id(staff_id)))
  with check (is_business_owner(staff_business_id(staff_id)));
create policy shift_overrides_read on shift_overrides for select
  using (is_business_visible(staff_business_id(staff_id)));
create policy shift_overrides_write on shift_overrides for all
  using (is_business_owner(staff_business_id(staff_id)))
  with check (is_business_owner(staff_business_id(staff_id)));

-- time_off: owner, linked staff, admins
create policy time_off_read on time_off for select using (
  is_business_owner(business_id) or is_business_staff(business_id) or is_admin());
create policy time_off_write on time_off for all
  using (is_business_owner(business_id)) with check (is_business_owner(business_id));

-- bookings: read only; all writes go through security definer functions
create policy bookings_read on bookings for select using (
  booked_by = auth.uid()
  or is_business_owner(business_id)
  or exists (select 1 from staff s where s.id = bookings.staff_id and s.profile_id = auth.uid())
  or is_admin());

-- ---------------------------------------------------------------- staff_public
create view staff_public as
select s.id, s.business_id, s.section_id, s.name, s.title, s.gender,
       case when s.show_photo and not b.hide_staff_photos then s.photo_path end as photo_path
from staff s
join businesses b on b.id = s.business_id
where b.status = 'approved' and s.active;
revoke all on staff_public from public, anon, authenticated;
grant select on staff_public to anon, authenticated;

-- ---------------------------------------------------------------- functions
create function business_bookings(p_business_id uuid, p_from timestamptz, p_to timestamptz)
returns table (
  id uuid, service_id uuid, staff_id uuid, room_id uuid, starts_at timestamptz, ends_at timestamptz,
  status booking_status, source booking_source, person_first_name text, person_name text,
  person_phone text, person_gender gender, notes text)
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
  return query
  select b.id, b.service_id, b.staff_id, b.room_id, b.starts_at, b.ends_at, b.status, b.source,
         split_part(btrim(b.person_name), ' ', 1),
         case when v_owner or b.staff_id = any(v_mine) then b.person_name end,
         case when v_owner or b.staff_id = any(v_mine) then b.person_phone end,
         b.person_gender,
         case when v_owner or b.staff_id = any(v_mine) then b.notes end
    from bookings b
   where b.business_id = p_business_id and b.starts_at < p_to and b.ends_at > p_from
   order by b.starts_at;
end $$;

create function admin_set_business_status(p_business_id uuid, p_status business_status) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  update businesses set status = p_status where id = p_business_id;
  if not found then raise exception 'APP:not_found'; end if;
end $$;

create function link_staff_account() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_phone text;
  v_n int;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  select phone into v_phone from profiles where id = auth.uid();
  if v_phone is null then return 0; end if;
  update staff set profile_id = auth.uid() where phone = v_phone and profile_id is null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------- privileges
do $$
declare r record;
begin
  -- every internal helper (name starts with _): nobody but the owner
  for r in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' and p.proname like '\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
  -- client functions: revoke the default, grant explicitly
  for r in select p.oid::regprocedure as sig, p.proname from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f'
             and p.proname in ('available_slots', 'create_booking', 'create_walk_in', 'set_booking_status',
                               'business_bookings', 'admin_set_business_status', 'link_staff_account',
                               'is_admin', 'is_business_owner', 'is_business_staff',
                               'is_business_visible', 'staff_business_id') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    -- anon may execute the client functions only to receive APP:auth_required (each checks auth.uid() first)
    execute format('grant execute on function %s to anon, authenticated', r.sig);
  end loop;
end $$;
