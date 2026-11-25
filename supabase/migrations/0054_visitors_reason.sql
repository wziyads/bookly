-- Plan 32: site visitors are tagged in a venue's Clients; the admin's reason is the owner's, not the linked staff's.
--
-- 1. business_clients (0037) gains visitor boolean as its last column: true when every booking that counts for the client
--    at this business (the rows the list already counts) is a site visit (services.kind = 'site_visit', 0043). Every
--    other column, filter and order is as before. The result type changes, so the function is dropped and created again
--    with 0022's grants (no later migration changed them). An old build ignores the extra column.
-- 2. my_businesses (0026) sends '' as the note on a linked staff member's rows: staff see that the business is rejected or
--    suspended, not why. The owner's rows are unchanged. Same result type, so it is replaced in place and keeps its grants.
-- 3. businesses.status_note is no longer selectable by a client role. 0013 granted select on the whole table to anon and
--    authenticated, and businesses_read (0038) lets a linked staff member read their business's row, so the reason was
--    one direct query away. A column cannot be hidden from some rows only, so select becomes per column: every column but
--    status_note, for both roles, exactly as before otherwise (rows are still decided by businesses_read). The owner reads
--    the reason through my_businesses and admins through admin_businesses (0041), as the app always has; no client
--    selects status_note or * from the table. A column added to businesses from now on needs its own
--    grant select (column) to anon, authenticated (50-visitors-reason checks every column).
--
-- Written to apply on top of the live schema (0001–0053).

-- A push must never stall the app behind a lock: wait at most 5 seconds for one, then fail (and be retried).
set lock_timeout = '5s';

-- ---------------------------------------------------------------- 1. business_clients
-- 0037's business_clients with visitor at the end of each row.
drop function business_clients(uuid, text, int, int);

create function business_clients(p_business_id uuid, p_search text default null, p_limit int default 50, p_offset int default 0)
returns table (phone text, name text, visits int, no_shows int, upcoming int, last_visit timestamptz, note text, visitor boolean)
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
           max(k.starts_at) filter (where k.status = 'completed') as lv,
           -- every counted booking is a site visit (bookings.service_id is not null, so the join keeps every row)
           bool_and(s.kind = 'site_visit') as vis
      from bookings k
      join services s on s.id = k.service_id
     where k.business_id = p_business_id and k.person_phone is not null
       -- a group's guest carries the booker's number: the booker is the client, through their own row
       and not (k.group_id is not null and not k.for_self)
     group by k.person_phone)
  select g.ph, g.nm, g.v, g.ns, g.up, g.lv, coalesce(n.note, ''), g.vis
    from g
    left join client_notes n on n.business_id = p_business_id and n.phone = g.ph
   where v_q is null
      or strpos(lower(g.nm), lower(v_q)) > 0
      or (v_digits is not null and strpos(g.ph, v_digits) > 0)
   order by g.lv desc nulls last, g.nm, g.ph
   limit greatest(1, least(coalesce(p_limit, 50), 100))
   offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- ---------------------------------------------------------------- 2. my_businesses
-- 0026's my_businesses with '' as the note on staff rows.
create or replace function my_businesses()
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
      -- the admin's reason is the owner's: a linked staff member sees the status only
      select b.id, b.name_ar, b.name_en, b.status, 'staff'::text, s.id, ''::text
        from staff s join businesses b on b.id = s.business_id
       where s.profile_id = auth.uid() and s.active and b.owner_id <> auth.uid()
    ) x
   order by (x.rl <> 'owner'), x.nar, x.bid;
end $$;

-- ---------------------------------------------------------------- 3. businesses.status_note
revoke select on businesses from anon, authenticated;
grant select (id, owner_id, category_slug, name_ar, name_en, description, city_id, district, address, lat, lng, phone,
              cr_number, serves, status, hide_staff_photos, closes_for_prayer, prayer_minutes, jumuah_minutes,
              slot_interval_min, min_notice_min, max_days_ahead, cancel_free_hours, created_at, status_changed_at,
              home_visits, home_radius_km, home_fee, home_travel_min, group_bookings, vet_licence, venue_type, amenities)
  on businesses to anon, authenticated;

-- ---------------------------------------------------------------- privileges
-- business_clients, dropped to change its result: the same privileges as 0022 gave it (anon may execute it only to receive
-- APP:auth_required).
revoke all on function business_clients(uuid, text, int, int) from public, anon, authenticated;
grant execute on function business_clients(uuid, text, int, int) to anon, authenticated;
