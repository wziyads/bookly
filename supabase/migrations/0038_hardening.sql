-- Plan 15: database hardening from the Supabase advisors (run 2026-11-22). No behaviour change.

-- 1. Security: the two helpers flagged with a mutable search_path get a fixed one. Both use only built-ins
--    (pg_catalog is always searched first), so their results do not change.
alter function _ar_appointments(int) set search_path = public, pg_temp;
alter function _first_name(text) set search_path = public, pg_temp;

-- 2. Performance: RLS policies call auth.uid() once per statement (an initplan) instead of once per row.
--    Each policy is recreated from its latest definition with auth.uid() → (select auth.uid()) as the only change.

-- profiles (0010_security.sql)
drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select using (id = (select auth.uid()) or is_admin());
drop policy if exists profiles_update on profiles;
create policy profiles_update on profiles for update
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- businesses (0010_security.sql)
drop policy if exists businesses_read on businesses;
create policy businesses_read on businesses for select using (
  status = 'approved' or owner_id = (select auth.uid()) or is_business_staff(id) or is_admin());
drop policy if exists businesses_insert on businesses;
create policy businesses_insert on businesses for insert with check (owner_id = (select auth.uid()));
drop policy if exists businesses_update on businesses;
create policy businesses_update on businesses for update
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- staff (0010_security.sql)
drop policy if exists staff_read on staff;
create policy staff_read on staff for select using (
  is_business_owner(business_id) or profile_id = (select auth.uid()) or is_admin());

-- bookings (0011_security_fix.sql)
drop policy if exists bookings_read on bookings;
create policy bookings_read on bookings for select using (
  booked_by = (select auth.uid())
  or is_business_owner(business_id)
  or exists (select 1 from staff s where s.id = bookings.staff_id and s.profile_id = (select auth.uid()) and s.active)
  or is_admin());

-- time_off (0019_business_rules.sql)
drop policy if exists time_off_read on time_off;
create policy time_off_read on time_off for select using (
  is_business_owner(business_id)
  or is_admin()
  or (is_business_staff(business_id)
      and (staff_id is null
           or exists (select 1 from staff s
                       where s.id = time_off.staff_id and s.profile_id = (select auth.uid()) and s.active))));

-- 3. Performance: indexes for the foreign keys on hot paths (deletes of the parent row and joins from it).
--    businesses (category_slug) and (city_id) stay unindexed: every lookup by city or category (search_businesses)
--    also filters status = 'approved', which businesses_status_city_idx (status, city_id) serves, and cities and
--    categories are small admin-only tables whose rows are not deleted in practice.
create index if not exists bookings_section_idx on bookings (section_id, business_id);
create index if not exists booking_groups_business_idx on booking_groups (business_id);
create index if not exists booking_groups_booked_by_idx on booking_groups (booked_by);
create index if not exists notifications_user_idx on notifications (user_id);
create index if not exists notifications_business_idx on notifications (business_id);
create index if not exists package_uses_package_idx on package_uses (package_id);
create index if not exists packages_service_idx on packages (service_id);
create index if not exists push_messages_notification_idx on push_messages (notification_id);
create index if not exists reviews_author_idx on reviews (author_id);
create index if not exists rooms_business_idx on rooms (business_id);
create index if not exists rooms_section_idx on rooms (section_id, business_id);
create index if not exists services_section_idx on services (section_id, business_id);
create index if not exists staff_section_idx on staff (section_id, business_id);
create index if not exists staff_services_service_idx on staff_services (service_id);
create index if not exists time_off_staff_idx on time_off (staff_id);
