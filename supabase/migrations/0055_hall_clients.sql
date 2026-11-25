-- Plan 33: a venue's hall customers are its clients; their hall bookings are in their history.
--
-- 1. business_clients (0054) counts the business's venue_bookings (0041) with its bookings, matched by phone, so a
--    customer who booked only the hall is a client. Every venue row with a number counts, whatever its status, as every
--    ordinary row already does: completed ones are visits (and the last visit), no-shows are no-shows, confirmed ones
--    ahead are upcoming, and the latest-starting row of either kind names the client (a hall booking by its person_name;
--    the pet-booker rule stays for ordinary rows). visitor is true only when the client has an ordinary row, every
--    ordinary row is a site visit and there is no hall booking: any hall booking, even a cancelled one, ends the tag.
--    venue_bookings.person_phone is the booker's profile phone (create_venue_booking, 0042), the same value
--    create_booking stores for one's own and a pet's booking, so the two group under one number as stored. Venue
--    bookings are only ever written confirmed, then cancelled, completed or no_show (set_venue_booking_status, 0042);
--    pending_payment is never written, so upcoming stays confirmed only. The search, order and pages are unchanged, and
--    so is the result: replaced in place, it keeps 0054's grants.
-- 2. client_venue_history (new): one phone's hall bookings at a venue, for its owner only (auth_required, then
--    forbidden), every status, latest first, in business_venue_bookings' (0042) columns, unmasked (the owner's view).
--    Its grants are client_history's.
-- 3. set_client_note (0022) accepts a number with a hall booking at the business, so a hall-only client can be given a
--    note. Otherwise unchanged; replaced in place, it keeps its grants.
--
-- Written to apply on top of the live schema (0001–0054).

-- A push must never stall the app behind a lock: wait at most 5 seconds for one, then fail (and be retried).
set lock_timeout = '5s';

-- ---------------------------------------------------------------- 1. business_clients
-- 0054's business_clients with the business's hall bookings counted alongside its bookings.
create or replace function business_clients(p_business_id uuid, p_search text default null, p_limit int default 50, p_offset int default 0)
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
  with u as (
    -- the bookings that count, as before (bookings.service_id is not null, so the join keeps every row)
    select k.person_phone as ph,
           coalesce(case when k.pet_id is not null
                         then (select nullif(btrim(pr.full_name), '') from profiles pr where pr.id = k.booked_by) end,
                    k.person_name) as nm,
           k.starts_at as st, k.created_at as ct, k.status as stt, s.kind = 'site_visit' as is_visit, false as is_venue
      from bookings k
      join services s on s.id = k.service_id
     where k.business_id = p_business_id and k.person_phone is not null
       -- a group's guest carries the booker's number: the booker is the client, through their own row
       and not (k.group_id is not null and not k.for_self)
    union all
    -- the hall bookings, every status
    select v.person_phone, v.person_name, v.starts_at, v.created_at, v.status, false, true
      from venue_bookings v
     where v.business_id = p_business_id and v.person_phone is not null),
  g as (
    select u.ph,
           (array_agg(u.nm order by u.st desc, u.ct desc))[1] as nm,
           (count(*) filter (where u.stt = 'completed'))::int as v,
           (count(*) filter (where u.stt = 'no_show'))::int as ns,
           (count(*) filter (where u.stt = 'confirmed' and u.st > now()))::int as up,
           max(u.st) filter (where u.stt = 'completed') as lv,
           -- an ordinary row, every one a site visit, and no hall booking
           coalesce(bool_and(u.is_visit) filter (where not u.is_venue), false) and not bool_or(u.is_venue) as vis
      from u
     group by u.ph)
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

-- ---------------------------------------------------------------- 2. client_venue_history
-- One phone's hall bookings at the venue, latest first, every status: business_venue_bookings' columns as its owner
-- sees them (name, number and notes unmasked). The owner's only, like client_history.
create function client_venue_history(p_business_id uuid, p_phone text)
returns table (
  id uuid, session_id uuid, session_name_ar text, session_name_en text, event_date date, starts_at timestamptz,
  ends_at timestamptz, status booking_status, person_first_name text, person_name text, person_phone text, guests int,
  price_lines jsonb, total numeric, notes text, terms_version int, terms_accepted_at timestamptz, late_cancel boolean,
  cancelled_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  return query
  select k.id, k.session_id, k.session_name_ar, k.session_name_en, k.event_date, k.starts_at, k.ends_at, k.status,
         _first_name(k.person_name), k.person_name, k.person_phone,
         k.guests, k.price_lines, k.total, k.notes,
         t.version, k.terms_accepted_at, k.late_cancel, k.cancelled_at, k.created_at
    from venue_bookings k
    left join venue_terms t on t.id = k.terms_id
   where k.business_id = p_business_id and k.person_phone = _client_phone(p_phone)
   order by k.starts_at desc, k.id;
end $$;

-- ---------------------------------------------------------------- 3. set_client_note
-- 0022's set_client_note with one change: a number with a hall booking at the business is a client too.
create or replace function set_client_note(p_business_id uuid, p_phone text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_phone text := _client_phone(p_phone);
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  if char_length(coalesce(p_note, '')) > 1000 then raise exception 'APP:too_long'; end if;
  if v_phone is null
     or not (exists (select 1 from bookings where business_id = p_business_id and person_phone = v_phone)
             or exists (select 1 from venue_bookings where business_id = p_business_id and person_phone = v_phone)) then
    raise exception 'APP:not_found';
  end if;
  insert into client_notes (business_id, phone, note) values (p_business_id, v_phone, coalesce(p_note, ''))
  on conflict (business_id, phone) do update set note = excluded.note, updated_at = now();
end $$;

-- ---------------------------------------------------------------- privileges
-- client_venue_history: client_history's privileges (anon may execute it only to receive APP:auth_required).
revoke all on function client_venue_history(uuid, text) from public, anon, authenticated;
grant execute on function client_venue_history(uuid, text) to anon, authenticated;
