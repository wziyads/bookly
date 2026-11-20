-- Fix round 1 for 0010_security.sql.

-- 1. Deactivated staff lose access to their assigned bookings.
drop policy bookings_read on bookings;
create policy bookings_read on bookings for select using (
  booked_by = auth.uid()
  or is_business_owner(business_id)
  or exists (select 1 from staff s where s.id = bookings.staff_id and s.profile_id = auth.uid() and s.active)
  or is_admin());

-- 2. staff_public with security_barrier (same columns and grants).
create or replace view staff_public with (security_barrier) as
select s.id, s.business_id, s.section_id, s.name, s.title, s.gender,
       case when s.show_photo and not b.hide_staff_photos then s.photo_path end as photo_path
from staff s
join businesses b on b.id = s.business_id
where b.status = 'approved' and s.active;

-- 3. Link guard compares the caller's phone with the phone already on the row (old.phone),
--    and the phone may not change in the same statement.
create or replace function _guard_staff_link() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(is_admin(), false) then return new; end if;
  if tg_op = 'INSERT' then
    if new.profile_id is not null then raise exception 'APP:forbidden'; end if;
  elsif new.profile_id is distinct from old.profile_id and new.profile_id is not null then
    if not (old.profile_id is null
            and new.profile_id = auth.uid()
            and old.phone is not null
            and new.phone is not distinct from old.phone
            and old.phone = (select p.phone from profiles p where p.id = auth.uid())) then
      raise exception 'APP:forbidden';
    end if;
  end if;
  return new;
end $$;

-- 4. Functions created from now on (by the role running migrations) are not executable by clients
--    until a migration grants them explicitly.
-- The PUBLIC default is global (a schema-scoped revoke cannot remove it); anon/authenticated grants
-- (as set up by Supabase) are schema-scoped.
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
