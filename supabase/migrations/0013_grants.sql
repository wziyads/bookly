-- Explicit least-privilege table grants. RLS stays the row-level barrier; these grants decide which
-- statements a client role may attempt at all, so the shipped privileges no longer depend on the
-- platform's default grants. Derived from the policies in 0010_security.sql and 0011_security_fix.sql.

revoke all on all tables in schema public from anon, authenticated;

-- Tables created from now on (by the role running migrations) get no client privileges until a
-- migration grants them explicitly.
alter default privileges in schema public revoke all on tables from anon, authenticated;

-- anon: select only, and only where a read policy can be true without a session
-- (using (true) on reference tables; status = 'approved' / is_business_visible on business data).
grant select on cities, categories, calendar_periods, prayer_times,
                businesses, sections, rooms, services, staff_services, shifts, shift_overrides,
                staff_public
  to anon;

-- authenticated: select on every table (each has a read policy for signed-in users).
grant select on cities, categories, calendar_periods, prayer_times, profiles,
                businesses, sections, staff, rooms, services, staff_services, shifts, shift_overrides,
                time_off, bookings,
                staff_public
  to authenticated;

-- reference tables: *_admin policies (for all, is_admin()).
grant insert, update, delete on cities, categories, calendar_periods, prayer_times to authenticated;

-- profiles: profiles_update only (rows are created by the auth trigger).
grant update on profiles to authenticated;

-- businesses: businesses_insert and businesses_update; there is no delete policy.
grant insert, update on businesses to authenticated;

-- owner write policies (for all, is_business_owner(...)).
grant insert, update, delete on staff, rooms, services, staff_services, shifts, shift_overrides, time_off
  to authenticated;

-- sections (created by trigger) and bookings (written only through security definer functions):
-- select only, granted above.
