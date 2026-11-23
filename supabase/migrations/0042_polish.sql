-- Plan 18 (polish after waves 2–3): the deferred review items that matter now that pet records (0039) and venues (0041)
-- are live. Each function is its latest text with only the change named above it.
--
-- Rulings (the builder's, within the plan):
--   * No business-written free text in any customer SMS. Ordinary booking SMS leave the service name out, as the venue
--     SMS leave the session name (0041) and the reminder SMS the record name (0039): the confirmation, the guest's
--     "booked for you", both reminders and the business's cancellation. The business name stays (locked after approval
--     and reviewed by the admin). A group's SMS keep "group of 3": those are Bookly's words, not the business's. Pushes
--     are unchanged.
--   * A notification date in another year than now's (in Riyadh) gains its year: Gregorian in English, the Gregorian
--     year and the Umm al-Qura date in Arabic, in parentheses after the Gregorian date. Only the full-date form changes:
--     today, tomorrow and the coming week's day names stay as they are even across the new year. Postgres has no Hijri
--     calendar, so _hijri_parts reads the first day of each month of 1440–1480 AH from a table generated with the ICU
--     calendar the app itself uses; beyond it the Arabic text carries the Gregorian year alone (as the app shows the
--     Gregorian date alone where it cannot do Hijri).
--   * Venue bookings store the session's names when booked (backfilled from the session for the bookings already made);
--     both reads and the push use them, so a rename no longer rewrites history.
--   * A business cannot cancel a booking after its end (too_late): venue bookings, and ordinary bookings too, where
--     set_booking_status let the owner or the assigned staff member cancel at any time, so the customer was told of a
--     cancellation for a visit that had already happened. Completed and no-show stay as they were; the time under way
--     still allows a cancellation. Walk-ins stay cancellable after their time (a mistaken entry; no customer is told).
--   * SMS name the business by its Arabic name (locked after approval); the English name is not locked.
--   * The migration waits at most 5 seconds for a lock (lock_timeout), then fails and can be pushed again.
--
-- Written to apply on top of the live schema (0001–0041): functions are replaced in place (same arguments and results,
-- so their privileges stay), the new columns are added if missing and backfilled before the not-null.

-- A push must never stall the app behind a lock: wait at most 5 seconds for one, then fail (and be retried).
set lock_timeout = '5s';

-- ---------------------------------------------------------------- 3. venue bookings keep their session name
-- The session's names as booked: filled by create_venue_booking, and for the bookings already made from their session
-- as it is now. A later rename no longer rewrites them.
alter table venue_bookings
  add column if not exists session_name_ar text,
  add column if not exists session_name_en text not null default '';
update venue_bookings k set session_name_ar = s.name_ar, session_name_en = s.name_en
  from venue_sessions s
 where s.id = k.session_id and k.session_name_ar is null;
alter table venue_bookings alter column session_name_ar set not null;

-- 0041's create_venue_booking with one change: the booking stores the session's names.
create or replace function create_venue_booking(
  p_business_id uuid, p_date date, p_session_id uuid, p_section_ids uuid[], p_guests int,
  p_addons jsonb default '[]', p_terms_id uuid default null, p_notes text default '', p_expected_total numeric default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  b businesses%rowtype;
  s venue_sessions%rowtype;
  pr profiles%rowtype;
  v_today date := (now() at time zone 'Asia/Riyadh')::date;
  v_start timestamptz;
  v_end timestamptz;
  v_addons uuid[] := '{}';
  v_terms uuid;
  v_lines jsonb;
  v_total numeric(14, 2);
  v_extra jsonb;
  v_extra_total numeric(14, 2);
  v_name text;
  v_id uuid;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  if p_date is null or p_session_id is null or p_section_ids is null or cardinality(p_section_ids) = 0
     or array_position(p_section_ids, null) is not null
     or (select count(distinct u.id) from unnest(p_section_ids) u(id)) <> cardinality(p_section_ids)
     or p_guests is null or p_guests < 1 then
    raise exception 'APP:invalid';
  end if;
  if p_addons is not null and jsonb_typeof(p_addons) <> 'null' then
    if jsonb_typeof(p_addons) <> 'array'
       or exists (select 1 from jsonb_array_elements(p_addons) e(v) where jsonb_typeof(e.v) <> 'string') then
      raise exception 'APP:invalid';
    end if;
    begin
      select coalesce(array_agg(e.v::uuid), '{}') into v_addons from jsonb_array_elements_text(p_addons) e(v);
    exception when invalid_text_representation then
      raise exception 'APP:invalid';
    end;
    if (select count(distinct u.id) from unnest(v_addons) u(id)) <> cardinality(v_addons) then
      raise exception 'APP:invalid';
    end if;
  end if;
  if char_length(coalesce(p_notes, '')) > 500 then raise exception 'APP:too_long'; end if;

  -- The venue's row first (every booking and config change at this venue queues on it), then the account.
  select * into b from businesses where id = p_business_id for update;
  if not found or b.category_slug <> 'venue' or b.status <> 'approved' then raise exception 'APP:unavailable'; end if;
  select * into s from venue_sessions where id = p_session_id and business_id = p_business_id;
  if not found or not s.active then raise exception 'APP:unavailable'; end if;
  if p_date <= v_today then raise exception 'APP:too_soon'; end if;
  if p_date > v_today + b.max_days_ahead then raise exception 'APP:too_far'; end if;
  select t.starts_at, t.ends_at into v_start, v_end from _venue_times(p_date, s.start_time, s.end_time) t;

  if exists (select 1 from unnest(p_section_ids) u(id)
              where not exists (select 1 from sections sc where sc.id = u.id and sc.business_id = p_business_id)) then
    raise exception 'APP:invalid';
  end if;
  if exists (select 1 from sections sc
              where sc.id = any(p_section_ids)
                and (sc.capacity is null
                     or not exists (select 1 from venue_prices p where p.session_id = p_session_id and p.section_id = sc.id))) then
    raise exception 'APP:unavailable';
  end if;
  if exists (select 1 from unnest(p_section_ids) u(id) cross join lateral _venue_price(p_session_id, u.id, p_date) vp
              where vp.kind = 'closed') then
    raise exception 'APP:closed';
  end if;
  if p_guests > (select sum(sc.capacity) from sections sc where sc.id = any(p_section_ids)) then
    raise exception 'APP:over_capacity';
  end if;
  if exists (select 1 from unnest(v_addons) u(id)
              where not exists (select 1 from venue_addons a where a.id = u.id and a.business_id = p_business_id and a.active)) then
    raise exception 'APP:addon_unavailable';
  end if;
  select t.id into v_terms from venue_terms t where t.business_id = p_business_id order by t.version desc limit 1;
  if v_terms is not null and p_terms_id is null then raise exception 'APP:terms_required'; end if;
  if p_terms_id is distinct from v_terms then raise exception 'APP:terms_changed'; end if;

  -- The price, line by line: each section's price for the date, then each add-on.
  select coalesce(jsonb_agg(jsonb_build_object('type', 'section', 'section_id', sc.id, 'gender', sc.gender,
                                               'price_kind', vp.kind, 'amount', vp.price) order by sc.gender), '[]'::jsonb),
         coalesce(sum(vp.price), 0)
    into v_lines, v_total
    from sections sc
    cross join lateral _venue_price(p_session_id, sc.id, p_date) vp
   where sc.id = any(p_section_ids);
  select coalesce(jsonb_agg(jsonb_build_object('type', 'addon', 'addon_id', a.id, 'name_ar', a.name_ar, 'name_en', a.name_en,
                                               'unit_price', a.price, 'per_guest', a.per_guest,
                                               'quantity', case when a.per_guest then p_guests else 1 end,
                                               'amount', a.price * case when a.per_guest then p_guests else 1 end)
                            order by a.name_ar, a.id), '[]'::jsonb),
         coalesce(sum(a.price * case when a.per_guest then p_guests else 1 end), 0)
    into v_extra, v_extra_total
    from venue_addons a
   where a.id = any(v_addons);
  v_lines := v_lines || v_extra;
  v_total := v_total + v_extra_total;
  if p_expected_total is not null and p_expected_total <> v_total then raise exception 'APP:price_changed'; end if;

  select * into pr from profiles where id = v_uid;
  v_name := btrim(coalesce(pr.full_name, ''));
  if v_name = '' then raise exception 'APP:name_required'; end if;
  if char_length(v_name) > 80 then raise exception 'APP:too_long'; end if;

  -- One account's bookings one at a time, across venues (lock order: the venue's row above, then this).
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
  if (select count(*) from venue_bookings k
       where k.business_id = p_business_id and k.booked_by = v_uid
         and k.status in ('pending_payment', 'confirmed') and k.starts_at > now()) >= 3 then
    raise exception 'APP:booking_limit';
  end if;
  -- Another section of the same venue, date and session is the same event, not a clash (the sections stay exclusive).
  if exists (select 1 from venue_bookings k
              where k.booked_by = v_uid and k.status in ('pending_payment', 'confirmed')
                and tstzrange(k.starts_at, k.ends_at) && tstzrange(v_start, v_end)
                and not (k.business_id = p_business_id and k.session_id = p_session_id and k.event_date = p_date)) then
    raise exception 'APP:person_busy';
  end if;
  if exists (select 1 from unnest(p_section_ids) u(id) where not _venue_section_free(u.id, v_start, v_end)) then
    raise exception 'APP:section_busy';
  end if;

  begin
    insert into venue_bookings (business_id, session_id, booked_by, event_date, starts_at, ends_at, status, person_name,
                                person_phone, guests, terms_id, terms_accepted_at, price_lines, total, notes,
                                session_name_ar, session_name_en)
    values (p_business_id, p_session_id, v_uid, p_date, v_start, v_end, 'confirmed', v_name,
            pr.phone, p_guests, v_terms, case when v_terms is not null then now() end, v_lines, v_total,
            btrim(coalesce(p_notes, '')), s.name_ar, s.name_en)
    returning id into v_id;
    insert into venue_booking_sections (booking_id, section_id, business_id, status, starts_at, ends_at, price)
    select v_id, sc.id, p_business_id, 'confirmed', v_start, v_end, vp.price
      from sections sc
      cross join lateral _venue_price(p_session_id, sc.id, p_date) vp
     where sc.id = any(p_section_ids);
    insert into venue_booking_addons (booking_id, addon_id, name_ar, name_en, unit_price, per_guest, quantity, amount)
    select v_id, a.id, a.name_ar, a.name_en, a.price, a.per_guest,
           case when a.per_guest then p_guests else 1 end,
           a.price * case when a.per_guest then p_guests else 1 end
      from venue_addons a
     where a.id = any(v_addons);
  exception when exclusion_violation then
    raise exception 'APP:section_busy';
  end;
  return v_id;
end $$;


-- 0041's my_venue_bookings with one change: the session's names as booked (the result is unchanged).
create or replace function my_venue_bookings(p_upcoming boolean default true, p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, business_id uuid, business_name_ar text, business_name_en text, business_phone text, district text,
  venue_type text, cancel_free_hours int, session_id uuid, session_name_ar text, session_name_en text, event_date date,
  starts_at timestamptz, ends_at timestamptz, status booking_status, guests int, price_lines jsonb, total numeric,
  notes text, terms_id uuid, terms_version int, terms_accepted_at timestamptz, late_cancel boolean,
  cancelled_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  return query
  select k.id, k.business_id, b.name_ar, b.name_en, b.phone, b.district, b.venue_type, b.cancel_free_hours,
         k.session_id, k.session_name_ar, k.session_name_en, k.event_date, k.starts_at, k.ends_at, k.status, k.guests,
         k.price_lines,
         k.total, k.notes, k.terms_id, t.version, k.terms_accepted_at, k.late_cancel, k.cancelled_at, k.created_at
    from venue_bookings k
    join businesses b on b.id = k.business_id
    left join venue_terms t on t.id = k.terms_id
   where k.booked_by = auth.uid()
     and (coalesce(p_upcoming, true) = (k.status in ('pending_payment', 'confirmed') and k.ends_at > now()))
   order by case when coalesce(p_upcoming, true) then k.starts_at end asc, k.starts_at desc, k.id
   limit greatest(1, least(coalesce(p_limit, 50), 100))
   offset greatest(0, coalesce(p_offset, 0));
end $$;


-- 0041's business_venue_bookings with one change: the session's names as booked (the result is unchanged).
create or replace function business_venue_bookings(p_business_id uuid, p_from timestamptz, p_to timestamptz,
                                        p_include_cancelled boolean default false)
returns table (
  id uuid, session_id uuid, session_name_ar text, session_name_en text, event_date date, starts_at timestamptz,
  ends_at timestamptz, status booking_status, person_first_name text, person_name text, person_phone text, guests int,
  price_lines jsonb, total numeric, notes text, terms_version int, terms_accepted_at timestamptz, late_cancel boolean,
  cancelled_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  v_owner boolean;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  v_owner := coalesce(is_business_owner(p_business_id), false);
  if not v_owner and not coalesce(is_business_staff(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '93 days' then
    raise exception 'APP:invalid';
  end if;
  return query
  select k.id, k.session_id, k.session_name_ar, k.session_name_en, k.event_date, k.starts_at, k.ends_at, k.status,
         _first_name(k.person_name),
         case when v_owner then k.person_name end,
         case when v_owner then k.person_phone end,
         k.guests, k.price_lines, k.total,
         case when v_owner then k.notes end,
         t.version, k.terms_accepted_at, k.late_cancel, k.cancelled_at, k.created_at
    from venue_bookings k
    left join venue_terms t on t.id = k.terms_id
   where k.business_id = p_business_id
     and k.starts_at < p_to and k.ends_at > p_from
     and (coalesce(p_include_cancelled, false) or k.status not in ('cancelled_by_customer', 'cancelled_by_business'))
   order by k.starts_at, k.id;
end $$;


-- ---------------------------------------------------------------- 1. SMS without the business's words
-- 0041's _notif_text with two changes: an ordinary booking's SMS leaves the service name out (the confirmation, the
-- guest's "booked for you", both reminders and the business's cancellation; a group keeps "group of 3"); a venue
-- booking's texts name the session it was booked under (venue_bookings.session_name_*, above), not its current name.
-- Pushes are unchanged; every other kind is unchanged.
create or replace function _notif_text(p_id uuid, p_now timestamptz) returns table (title text, body text, open text)
language plpgsql stable security definer set search_path = public as $$
declare
  n notifications%rowtype;
  k bookings%rowtype;
  b businesses%rowtype;
  loc text := 'ar';
  en boolean;
  svc text;
  biz text;
  w text;
  who text;
  cnt int;
  first_at timestamptz;
  pr pet_records%rowtype;
  pt pets%rowtype;
  vk venue_bookings%rowtype;
begin
  select * into n from notifications where id = p_id;
  if not found then return; end if;
  if n.user_id is not null then select coalesce(p.locale, 'ar') into loc from profiles p where p.id = n.user_id; end if;
  loc := coalesce(loc, 'ar');
  en := loc = 'en';

  -- A venue booking: the session in place of the service; only while what it says is still true.
  if n.venue_booking_id is not null then
    select * into vk from venue_bookings where id = n.venue_booking_id;
    if not found then return; end if;
    select * into b from businesses where id = vk.business_id;
    -- An SMS names the business by its Arabic name, locked after approval; the English one is not locked (it could carry
    -- the business's own words to the customer's phone).
    biz := case when en and n.channel <> 'sms' and coalesce(b.name_en, '') <> '' then b.name_en else b.name_ar end;
    -- The name the session was booked under, not its current one.
    svc := case when en and coalesce(vk.session_name_en, '') <> '' then vk.session_name_en else vk.session_name_ar end;
    -- The SMS leaves the session name out: it is free text the owner writes (and may rename after booking), and must not
    -- carry a link, a number or a message to the customer's phone under the Bookly sender. The push keeps it.
    if n.channel = 'sms' then svc := null; end if;
    w := _notif_when(vk.starts_at, loc, p_now);
    if n.kind = 'booking_confirmed' then
      if vk.status <> 'confirmed' or vk.starts_at <= p_now then return; end if;
      return query select
        case when en then 'Booking confirmed' else 'تم تأكيد حجزك' end,
        case when en then 'Booking confirmed' || coalesce(': ' || svc, '') || ' at ' || biz || ', ' || w || '.'
             else 'تم تأكيد حجزك' || coalesce(': ' || svc, '') || ' لدى ' || biz || '، ' || w || '.' end,
        '/venue-booking/' || vk.id;
    elsif n.kind = 'reminder_24h' then
      if vk.status <> 'confirmed' or vk.starts_at <= p_now or vk.starts_at > p_now + interval '26 hours' then return; end if;
      return query select
        case when en then 'Booking reminder' else 'تذكير بحجزك' end,
        case when en then 'Reminder: your booking is ' || w || ' at ' || biz || coalesce(' (' || svc || ')', '') || '.'
             else 'تذكير: حجزك ' || w || ' لدى ' || biz || coalesce(' (' || svc || ')', '') || '.' end,
        '/venue-booking/' || vk.id;
    elsif n.kind = 'cancelled_by_business' then
      if vk.status <> 'cancelled_by_business' then return; end if;
      return query select
        case when en then 'Booking cancelled' else 'أُلغي حجزك' end,
        case when en then biz || ' cancelled your booking ' || w || coalesce(' (' || svc || ')', '') || '. Sorry about that.'
             else 'أُلغي حجزك لدى ' || biz || ' ' || w || coalesce(' (' || svc || ')', '') || '. نعتذر عن ذلك.' end,
        '/venue-booking/' || vk.id;
    elsif n.kind = 'new_booking' then
      if vk.status <> 'confirmed' then return; end if;
      return query select
        case when en then 'New booking' else 'حجز جديد' end,
        case when en then vk.person_name || ': ' || svc || ', ' || w || '.'
             else vk.person_name || ': ' || svc || '، ' || w || '.' end,
        '/biz/venue-booking/' || vk.id;
    elsif n.kind = 'cancelled_by_customer' then
      if vk.status <> 'cancelled_by_customer' then return; end if;
      return query select
        case when en then 'Booking cancelled' else 'أُلغي حجز' end,
        case when en then 'Booking cancelled: ' || vk.person_name || ', ' || svc || ', ' || w || '.'
             else 'أُلغي حجز ' || vk.person_name || ': ' || svc || '، ' || w || '.' end,
        '/biz/venue-booking/' || vk.id;
    end if;
    return;
  end if;

  if n.booking_id is not null then
    select * into k from bookings where id = n.booking_id;
    if not found then return; end if;
    select * into b from businesses where id = k.business_id;
    select case when en and coalesce(s.name_en, '') <> '' then s.name_en else s.name_ar end into svc from services s where s.id = k.service_id;
    -- The SMS leaves the service name out: it is free text the business writes (and may rename at any time), and must
    -- not carry a link, a number or a message to the customer's phone under the Bookly sender. The push keeps it; a
    -- group's own words ("group of 3") are Bookly's and stay.
    if n.channel = 'sms' then svc := null; end if;
    w := _notif_when(k.starts_at, loc, p_now);
    -- A group is one booking for its booker: "group of 3" in place of the service, at the group's first start (its people
    -- in this row's state: everyone, unless one had started before the business cancelled the rest).
    if k.group_id is not null and n.kind in ('booking_confirmed', 'reminder_24h', 'reminder_2h', 'cancelled_by_business') then
      select count(*)::int, min(g.starts_at) into cnt, first_at from bookings g
       where g.group_id = k.group_id and g.status = k.status;
      svc := case when en then 'group of ' || cnt else 'مجموعة · ' || translate(cnt::text, '0123456789', '٠١٢٣٤٥٦٧٨٩') end;
      w := _notif_when(first_at, loc, p_now);
    end if;
  elsif n.business_id is not null then
    select * into b from businesses where id = n.business_id;
    if not found then return; end if;
  end if;
  -- An SMS names the business by its Arabic name, locked after approval (the English one is not locked).
  biz := case when en and n.channel <> 'sms' and coalesce(b.name_en, '') <> '' then b.name_en else b.name_ar end;

  if n.kind = 'booking_confirmed' then
    if k.status <> 'confirmed' or k.starts_at <= p_now then return; end if;
    return query select
      case when en then 'Booking confirmed' else 'تم تأكيد حجزك' end,
      case when en then 'Booking confirmed' || coalesce(': ' || svc, '') || ' at ' || biz || ', ' || w || '.'
           else 'تم تأكيد حجزك' || coalesce(': ' || svc, '') || ' لدى ' || biz || '، ' || w || '.' end,
      '/booking/' || k.id;
  elsif n.kind = 'guest_booked' then
    if k.status <> 'confirmed' or k.starts_at <= p_now then return; end if;
    -- The booker's name goes to someone else's phone: letters and spaces only, at most 30, so it cannot carry a
    -- link, a number or a message.
    select nullif(left(btrim(regexp_replace(regexp_replace(p.full_name, '[^A-Za-z ء-يٱ-ۓ]', '', 'g'), '\s+', ' ', 'g')), 30), '')
      into who from profiles p where p.id = k.booked_by;
    who := nullif(btrim(who), '');
    return query select
      case when en then 'Appointment booked for you' else 'حُجز لك موعد' end,
      case when en then case when svc is null then coalesce(who || ' booked an appointment for you', 'An appointment was booked for you')
                             else coalesce(who || ' booked you: ', 'Booked for you: ') || svc end || ' at ' || biz || ', ' || w || '.'
           else coalesce('حجز لك ' || who || ' موعدًا', 'حُجز لك موعد') || coalesce(': ' || svc, '') || ' لدى ' || biz || '، ' || w || '.' end,
      '/booking/' || k.id;
  elsif n.kind in ('reminder_24h', 'reminder_2h') then
    -- Only while the booking still stands, starts later, and has not been moved further away.
    if k.status <> 'confirmed' or k.starts_at <= p_now
       or k.starts_at > p_now + (case when n.kind = 'reminder_24h' then interval '26 hours' else interval '3 hours' end) then
      return;
    end if;
    return query select
      case when en then 'Appointment reminder' else 'تذكير بموعدك' end,
      case when en then 'Reminder: your appointment is ' || w || ' at ' || biz || coalesce(' (' || svc || ')', '') || '.'
           else 'تذكير: موعدك ' || w || ' لدى ' || biz || coalesce(' (' || svc || ')', '') || '.' end,
      '/booking/' || k.id;
  elsif n.kind = 'cancelled_by_business' then
    if k.status <> 'cancelled_by_business' then return; end if;
    return query select
      case when en then 'Booking cancelled' else 'أُلغي حجزك' end,
      case when en then biz || ' cancelled your booking ' || w || coalesce(' (' || svc || ')', '') || '. Sorry about that.'
           else 'أُلغي حجزك لدى ' || biz || ' ' || w || coalesce(' (' || svc || ')', '') || '. نعتذر عن ذلك.' end,
      '/booking/' || k.id;
  elsif n.kind = 'new_booking' then
    if k.status <> 'confirmed' then return; end if;
    return query select
      case when en then 'New booking' else 'حجز جديد' end,
      case when en then k.person_name || ': ' || svc || ', ' || w || '.' else k.person_name || ': ' || svc || '، ' || w || '.' end,
      '/biz/booking/' || k.id;
  elsif n.kind = 'cancelled_by_customer' then
    if k.status <> 'cancelled_by_customer' then return; end if;
    return query select
      case when en then 'Booking cancelled' else 'أُلغي حجز' end,
      case when en then 'Booking cancelled: ' || k.person_name || ', ' || svc || ', ' || w || '.'
           else 'أُلغي حجز ' || k.person_name || ': ' || svc || '، ' || w || '.' end,
      '/biz/booking/' || k.id;
  elsif n.kind = 'review_request' then
    if k.status <> 'completed' or exists (select 1 from reviews r join bookings g on g.id = r.booking_id
                                           where g.id = k.id or g.group_id = k.group_id) then return; end if;
    return query select
      case when en then 'Rate your visit' else 'قيّم زيارتك' end,
      case when en then 'How was your visit to ' || biz || '? Share your rating.'
           else 'كيف كانت زيارتك لدى ' || biz || '؟ شاركنا تقييمك.' end,
      '/booking/' || k.id;
  elsif n.kind = 'daily_agenda' then
    -- "today" is only true on that day; a late delivery is skipped.
    if (n.data ->> 'day') is distinct from ((p_now at time zone 'Asia/Riyadh')::date)::text then return; end if;
    cnt := coalesce((n.data ->> 'count')::int, 0);
    return query select
      case when en then 'Today''s appointments' else 'مواعيد اليوم' end,
      case when en then 'You have ' || cnt || case when cnt = 1 then ' appointment' else ' appointments' end || ' today at ' || biz || '.'
           else 'لديك ' || _ar_appointments(cnt) || ' اليوم في ' || biz || '.' end,
      '/calendar'::text;
  elsif n.kind in ('business_approved', 'business_rejected', 'business_suspended') then
    if b.status::text <> substr(n.kind::text, 10) then return; end if; -- decided otherwise since
    return query select
      case n.kind when 'business_approved' then case when en then 'Your business is approved' else 'اعتُمدت منشأتك' end
                  when 'business_rejected' then case when en then 'Your business was not approved' else 'لم تُعتمد منشأتك' end
                  else case when en then 'Your business is suspended' else 'أُوقفت منشأتك مؤقتًا' end end,
      case n.kind when 'business_approved' then case when en then biz || ' is approved and now visible to customers.'
                                                     else 'تم اعتماد ' || biz || '، ويمكن للعملاء الآن الحجز لديك.' end
                  when 'business_rejected' then case when en then biz || ' was not approved. Reason: ' || coalesce(n.data ->> 'note', '')
                                                     else 'لم يتم اعتماد ' || biz || '. السبب: ' || coalesce(n.data ->> 'note', '') end
                  else case when en then biz || ' is suspended and hidden from customers. Reason: ' || coalesce(n.data ->> 'note', '')
                            else 'تم إيقاف ' || biz || ' مؤقتًا عن الظهور للعملاء. السبب: ' || coalesce(n.data ->> 'note', '') end end,
      '/profile'::text;
  elsif n.kind in ('pet_due_7d', 'pet_due_today') then
    -- Only while the record and its pet stand (the pet still the recipient's), the due date is the one queued, the day
    -- in Riyadh is the stage's (7 days before it, or the day itself), and no later record has replaced it.
    select * into pr from pet_records where id = n.pet_record_id;
    if not found then return; end if;
    select * into pt from pets where id = pr.pet_id;
    if not found or pt.owner_id is distinct from n.user_id then return; end if;
    if pr.next_due is distinct from (n.data ->> 'due')::date
       or pr.next_due - (p_now at time zone 'Asia/Riyadh')::date <> (case when n.kind = 'pet_due_7d' then 7 else 0 end)
       or _pet_record_superseded(pr.id) then
      return;
    end if;
    return query select
      case pr.kind when 'vaccine' then case when en then 'Vaccine reminder' else 'تذكير بموعد تطعيم' end
                   when 'checkup' then case when en then 'Check-up reminder' else 'تذكير بموعد فحص' end
                   else case when en then 'Treatment reminder' else 'تذكير بموعد علاج' end end,
      -- The SMS names only the kind and the pet: a record's name is free text a clinic writes, and must not carry a
      -- link, a number or a message to the customer's phone under the Bookly sender.
      case when n.channel = 'sms'
           then case when en then (case pr.kind when 'vaccine' then 'Vaccine' when 'checkup' then 'Check-up' else 'Treatment' end)
                                  || ' for ' || pt.name
                                  || (case when n.kind = 'pet_due_7d' then ' is due in 7 days' else ' is due today' end)
                     else 'موعد ' || (case pr.kind when 'vaccine' then 'تطعيم' when 'checkup' then 'فحص' else 'علاج' end)
                                  || ' ' || pt.name || (case when n.kind = 'pet_due_7d' then ' بعد ٧ أيام' else ' اليوم' end) end
           when n.kind = 'pet_due_7d'
           then case when en then pr.name || ' for ' || pt.name || ' is due in 7 days'
                     else 'موعد ' || pr.name || ' لـ' || pt.name || ' بعد ٧ أيام' end
           else case when en then pr.name || ' for ' || pt.name || ' is due today'
                     else 'موعد ' || pr.name || ' لـ' || pt.name || ' اليوم' end end,
      '/pet/' || pt.id;
  end if;
end $$;


-- ---------------------------------------------------------------- 2. the year in notification dates
-- The Umm al-Qura date (year, month, day) of a Gregorian day, from the first day of each month of 1440–1480 AH
-- (2018-09-11 to 2058-06-21), generated from the ICU calendar the app formats Hijri dates with
-- (Intl 'islamic-umalqura'); nulls outside that range.
create or replace function _hijri_parts(p_day date, out y int, out m int, out d int)
language plpgsql immutable set search_path = public as $$
declare
  -- 1 Muharram 1440, 1 Safar 1440, ... 1 Dhu al-Hijjah 1480, and 1 Muharram 1481 (the end of the range)
  starts constant date[] := '{
    2018-09-11,2018-10-10,2018-11-09,2018-12-08,2019-01-07,2019-02-06,2019-03-08,2019-04-06,
    2019-05-06,2019-06-04,2019-07-04,2019-08-02,2019-08-31,2019-09-30,2019-10-29,2019-11-28,
    2019-12-27,2020-01-26,2020-02-25,2020-03-25,2020-04-24,2020-05-24,2020-06-22,2020-07-22,
    2020-08-20,2020-09-18,2020-10-18,2020-11-16,2020-12-16,2021-01-14,2021-02-13,2021-03-14,
    2021-04-13,2021-05-13,2021-06-11,2021-07-11,2021-08-09,2021-09-08,2021-10-07,2021-11-06,
    2021-12-05,2022-01-04,2022-02-02,2022-03-04,2022-04-02,2022-05-02,2022-05-31,2022-06-30,
    2022-07-30,2022-08-28,2022-09-27,2022-10-26,2022-11-25,2022-12-25,2023-01-23,2023-02-21,
    2023-03-23,2023-04-21,2023-05-21,2023-06-19,2023-07-19,2023-08-17,2023-09-16,2023-10-16,
    2023-11-15,2023-12-14,2024-01-13,2024-02-11,2024-03-11,2024-04-10,2024-05-09,2024-06-07,
    2024-07-07,2024-08-05,2024-09-04,2024-10-04,2024-11-03,2024-12-02,2025-01-01,2025-01-31,
    2025-03-01,2025-03-30,2025-04-29,2025-05-28,2025-06-26,2025-07-26,2025-08-24,2025-09-23,
    2025-10-23,2025-11-22,2025-12-21,2026-01-20,2026-02-18,2026-03-20,2026-04-18,2026-05-18,
    2026-06-16,2026-07-15,2026-08-14,2026-09-12,2026-10-12,2026-11-11,2026-12-10,2027-01-09,
    2027-02-08,2027-03-09,2027-04-08,2027-05-07,2027-06-06,2027-07-05,2027-08-03,2027-09-02,
    2027-10-01,2027-10-31,2027-11-29,2027-12-29,2028-01-28,2028-02-26,2028-03-27,2028-04-26,
    2028-05-25,2028-06-24,2028-07-23,2028-08-22,2028-09-20,2028-10-19,2028-11-18,2028-12-17,
    2029-01-16,2029-02-14,2029-03-16,2029-04-15,2029-05-14,2029-06-13,2029-07-13,2029-08-12,
    2029-09-10,2029-10-09,2029-11-08,2029-12-07,2030-01-05,2030-02-04,2030-03-06,2030-04-04,
    2030-05-04,2030-06-03,2030-07-02,2030-08-01,2030-08-31,2030-09-29,2030-10-28,2030-11-27,
    2030-12-26,2031-01-24,2031-02-23,2031-03-24,2031-04-23,2031-05-23,2031-06-21,2031-07-21,
    2031-08-20,2031-09-18,2031-10-18,2031-11-16,2031-12-16,2032-01-14,2032-02-12,2032-03-13,
    2032-04-11,2032-05-11,2032-06-09,2032-07-09,2032-08-08,2032-09-06,2032-10-06,2032-11-05,
    2032-12-04,2033-01-03,2033-02-01,2033-03-03,2033-04-01,2033-04-30,2033-05-30,2033-06-28,
    2033-07-28,2033-08-27,2033-09-25,2033-10-25,2033-11-23,2033-12-23,2034-01-22,2034-02-20,
    2034-03-22,2034-04-20,2034-05-19,2034-06-18,2034-07-17,2034-08-16,2034-09-14,2034-10-14,
    2034-11-12,2034-12-12,2035-01-11,2035-02-10,2035-03-11,2035-04-10,2035-05-09,2035-06-07,
    2035-07-07,2035-08-05,2035-09-03,2035-10-03,2035-11-01,2035-12-01,2035-12-31,2036-01-30,
    2036-02-29,2036-03-29,2036-04-28,2036-05-27,2036-06-25,2036-07-25,2036-08-23,2036-09-21,
    2036-10-21,2036-11-19,2036-12-19,2037-01-18,2037-02-17,2037-03-18,2037-04-17,2037-05-17,
    2037-06-15,2037-07-14,2037-08-13,2037-09-11,2037-10-10,2037-11-09,2037-12-08,2038-01-07,
    2038-02-06,2038-03-07,2038-04-06,2038-05-06,2038-06-04,2038-07-04,2038-08-02,2038-09-01,
    2038-09-30,2038-10-29,2038-11-28,2038-12-27,2039-01-26,2039-02-24,2039-03-26,2039-04-25,
    2039-05-24,2039-06-23,2039-07-22,2039-08-21,2039-09-19,2039-10-19,2039-11-18,2039-12-17,
    2040-01-15,2040-02-14,2040-03-14,2040-04-13,2040-05-12,2040-06-11,2040-07-11,2040-08-09,
    2040-09-08,2040-10-07,2040-11-06,2040-12-06,2041-01-04,2041-02-02,2041-03-04,2041-04-02,
    2041-05-02,2041-05-31,2041-06-30,2041-07-29,2041-08-28,2041-09-27,2041-10-27,2041-11-25,
    2041-12-25,2042-01-23,2042-02-22,2042-03-23,2042-04-21,2042-05-21,2042-06-19,2042-07-18,
    2042-08-17,2042-09-16,2042-10-16,2042-11-14,2042-12-14,2043-01-13,2043-02-11,2043-03-13,
    2043-04-11,2043-05-10,2043-06-09,2043-07-08,2043-08-06,2043-09-05,2043-10-05,2043-11-03,
    2043-12-03,2044-01-02,2044-02-01,2044-03-01,2044-03-31,2044-04-29,2044-05-28,2044-06-26,
    2044-07-26,2044-08-24,2044-09-23,2044-10-23,2044-11-21,2044-12-21,2045-01-20,2045-02-18,
    2045-03-20,2045-04-19,2045-05-18,2045-06-16,2045-07-16,2045-08-14,2045-09-13,2045-10-12,
    2045-11-11,2045-12-10,2046-01-09,2046-02-07,2046-03-09,2046-04-08,2046-05-07,2046-06-06,
    2046-07-05,2046-08-04,2046-09-02,2046-10-02,2046-10-31,2046-11-29,2046-12-29,2047-01-27,
    2047-02-26,2047-03-28,2047-04-26,2047-05-26,2047-06-25,2047-07-24,2047-08-23,2047-09-21,
    2047-10-21,2047-11-19,2047-12-18,2048-01-17,2048-02-15,2048-03-16,2048-04-15,2048-05-14,
    2048-06-13,2048-07-13,2048-08-11,2048-09-10,2048-10-09,2048-11-08,2048-12-07,2049-01-05,
    2049-02-04,2049-03-05,2049-04-04,2049-05-03,2049-06-02,2049-07-02,2049-07-31,2049-08-30,
    2049-09-29,2049-10-28,2049-11-27,2049-12-26,2050-01-24,2050-02-23,2050-03-24,2050-04-23,
    2050-05-22,2050-06-21,2050-07-21,2050-08-19,2050-09-18,2050-10-17,2050-11-16,2050-12-15,
    2051-01-14,2051-02-13,2051-03-14,2051-04-12,2051-05-12,2051-06-10,2051-07-10,2051-08-08,
    2051-09-07,2051-10-06,2051-11-05,2051-12-05,2052-01-03,2052-02-02,2052-03-03,2052-04-01,
    2052-04-30,2052-05-30,2052-06-28,2052-07-28,2052-08-26,2052-09-24,2052-10-24,2052-11-23,
    2052-12-22,2053-01-21,2053-02-20,2053-03-22,2053-04-20,2053-05-19,2053-06-18,2053-07-17,
    2053-08-15,2053-09-14,2053-10-13,2053-11-12,2053-12-11,2054-01-10,2054-02-09,2054-03-11,
    2054-04-09,2054-05-09,2054-06-07,2054-07-07,2054-08-05,2054-09-03,2054-10-03,2054-11-01,
    2054-11-30,2054-12-30,2055-01-29,2055-02-28,2055-03-30,2055-04-28,2055-05-28,2055-06-26,
    2055-07-26,2055-08-24,2055-09-22,2055-10-22,2055-11-20,2055-12-20,2056-01-18,2056-02-17,
    2056-03-18,2056-04-16,2056-05-16,2056-06-15,2056-07-14,2056-08-13,2056-09-11,2056-10-10,
    2056-11-09,2056-12-08,2057-01-07,2057-02-05,2057-03-07,2057-04-05,2057-05-05,2057-06-04,
    2057-07-03,2057-08-02,2057-08-31,2057-09-30,2057-10-29,2057-11-28,2057-12-27,2058-01-26,
    2058-02-24,2058-03-26,2058-04-24,2058-05-24,2058-06-22
  }';
  i int;
begin
  if p_day is null or p_day < starts[1] or p_day >= starts[cardinality(starts)] then return; end if;
  select max(u.o)::int into i from unnest(starts) with ordinality u(s, o) where u.s <= p_day;
  y := 1440 + (i - 1) / 12;
  m := (i - 1) % 12 + 1;
  d := p_day - starts[i] + 1;
end $$;

-- 0027's _notif_when with one change: a date in another year than now's (Riyadh) gains its year, Gregorian in English and
-- the Gregorian year plus the Umm al-Qura date in Arabic («الأحد ٦ يناير ٢٠٣٠ (٢ رمضان ١٤٥١ هـ) ٩:٠٠ ص»). Today,
-- tomorrow, the coming week and the rest of this year read exactly as before.
create or replace function _notif_when(p_at timestamptz, p_locale text, p_now timestamptz) returns text
language plpgsql stable set search_path = public as $$
declare
  l timestamp := p_at at time zone 'Asia/Riyadh';
  diff int := (l::date) - (p_now at time zone 'Asia/Riyadh')::date;
  h int := extract(hour from l)::int;
  m int := extract(minute from l)::int;
  dow int := extract(dow from l)::int;
  en boolean := p_locale = 'en';
  ar_days text[] := array['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  en_days text[] := array['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  ar_months text[] := array['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  en_months text[] := array['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  hijri_months text[] := array['محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة', 'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'];
  hy int;
  hm int;
  hd int;
  day_part text;
  t text;
begin
  day_part := case
    when diff = 0 then case when en then 'Today' else 'اليوم' end
    when diff = 1 then case when en then 'Tomorrow' else 'غدًا' end
    when diff between 2 and 6 then case when en then en_days[dow + 1] else ar_days[dow + 1] end
    else case when en then en_days[dow + 1] || ' ' || extract(day from l)::int || ' ' || en_months[extract(month from l)::int]
              else ar_days[dow + 1] || ' ' || extract(day from l)::int || ' ' || ar_months[extract(month from l)::int] end
  end;
  -- A date in another year than now's (in Riyadh) carries its year, and in Arabic its Umm al-Qura date as the app shows
  -- it (none beyond the months _hijri_parts knows). Today, tomorrow and the coming week's day names never do.
  if diff not between 0 and 6 and extract(year from l) <> extract(year from p_now at time zone 'Asia/Riyadh') then
    day_part := day_part || ' ' || extract(year from l)::int;
    if not en then
      select x.y, x.m, x.d into hy, hm, hd from _hijri_parts(l::date) x;
      if hy is not null then day_part := day_part || ' (' || hd || ' ' || hijri_months[hm] || ' ' || hy || ' هـ)'; end if;
    end if;
  end if;
  t := (((h + 11) % 12) + 1)::text || ':' || lpad(m::text, 2, '0') || ' '
       || case when en then case when h < 12 then 'AM' else 'PM' end else case when h < 12 then 'ص' else 'م' end end;
  if en then return day_part || ' ' || t; end if;
  return translate(day_part || ' ' || t, '0123456789', '٠١٢٣٤٥٦٧٨٩');
end $$;


-- ---------------------------------------------------------------- 4. no cancellation of a finished booking
-- 0041's set_venue_booking_status with one change: the owner cancels only until the end (too_late after it).
create or replace function set_venue_booking_status(p_id uuid, p_status booking_status) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  k venue_bookings%rowtype;
  v_booker boolean;
  v_owner boolean;
  v_staff boolean;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  select * into k from venue_bookings where id = p_id for update;
  if not found then raise exception 'APP:not_found'; end if;
  v_booker := coalesce(k.booked_by = v_uid, false);
  v_owner := coalesce(is_business_owner(k.business_id), false);
  v_staff := coalesce(is_business_staff(k.business_id), false);
  if not (v_booker or v_owner or v_staff)
     or (p_status = 'cancelled_by_customer' and not v_booker)
     or (p_status = 'cancelled_by_business' and not v_owner)
     or (p_status in ('completed', 'no_show') and not (v_owner or v_staff)) then
    raise exception 'APP:forbidden';
  end if;

  if k.status in ('completed', 'no_show') and p_status in ('completed', 'no_show') and p_status <> k.status then
    if now() > k.starts_at + interval '7 days' then raise exception 'APP:too_late'; end if;
    begin
      update venue_bookings set status = p_status where id = k.id;
    exception when exclusion_violation then
      raise exception 'APP:section_busy';
    end;
    return;
  end if;

  if k.status <> 'confirmed'
     or p_status not in ('cancelled_by_customer', 'cancelled_by_business', 'completed', 'no_show') then
    raise exception 'APP:invalid_transition';
  end if;
  if p_status = 'cancelled_by_customer' then
    if now() >= k.starts_at then raise exception 'APP:too_late'; end if;
    update venue_bookings
       set status = p_status, cancelled_at = now(),
           late_cancel = (k.starts_at - now() < make_interval(hours => (select b.cancel_free_hours from businesses b
                                                                         where b.id = k.business_id)))
     where id = k.id;
  elsif p_status = 'cancelled_by_business' then
    -- Not once it has ended: there is nothing left to cancel (it is completed or a no-show).
    if now() >= k.ends_at then raise exception 'APP:too_late'; end if;
    update venue_bookings set status = p_status, cancelled_at = now() where id = k.id;
  else
    if now() < k.starts_at then raise exception 'APP:too_early'; end if;
    update venue_bookings set status = p_status where id = k.id;
  end if;
end $$;


-- 0036's set_booking_status with one change: the business cancels only until the end (too_late after it); completed and
-- no-show are as before.
create or replace function set_booking_status(p_booking_id uuid, p_status booking_status)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  b bookings%rowtype;
  v_biz businesses%rowtype;
  v_is_booker boolean;
  v_is_manager boolean;
  v_con text;
  v_group uuid;
  v_first timestamptz;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  -- A group's people change together: its row is locked before the booking's, so two calls on one group queue.
  select group_id into v_group from bookings where id = p_booking_id;
  if v_group is not null then perform 1 from booking_groups where id = v_group for update; end if;
  select * into b from bookings where id = p_booking_id for update;
  if b.id is null then raise exception 'APP:not_found'; end if;

  v_is_booker := coalesce(b.booked_by = v_uid, false);
  v_is_manager := coalesce(
    is_business_owner(b.business_id)
    or exists (select 1 from staff s
                where s.id = b.staff_id and s.profile_id = v_uid and s.active), false);

  if not (v_is_booker or v_is_manager) then raise exception 'APP:forbidden'; end if;
  if p_status = 'cancelled_by_customer' then
    if not v_is_booker then raise exception 'APP:forbidden'; end if;
  elsif p_status in ('cancelled_by_business', 'completed', 'no_show') then
    if not v_is_manager then raise exception 'APP:forbidden'; end if;
  end if;

  -- a mis-tap between completed and no-show may be corrected for 7 days after the start
  if b.status in ('completed', 'no_show') and p_status in ('completed', 'no_show') and p_status <> b.status then
    if now() > b.starts_at + interval '7 days' then raise exception 'APP:too_late'; end if;
    begin
      update bookings set status = p_status where id = b.id;
    exception when exclusion_violation then
      -- the no-show's time was given to someone else meanwhile
      get stacked diagnostics v_con = constraint_name;
      if v_con = 'bookings_room_no_overlap' then raise exception 'APP:no_room'; end if;
      raise exception 'APP:staff_busy';
    end;
    return;
  end if;

  if b.status <> 'confirmed'
     or p_status not in ('cancelled_by_customer', 'cancelled_by_business', 'completed', 'no_show') then
    raise exception 'APP:invalid_transition';
  end if;

  if p_status = 'cancelled_by_customer' then
    -- A home visit counts from when the staff member leaves (busy_from); a visit in the shop from its start.
    if now() >= (case when b.at_home then b.busy_from else b.starts_at end) then raise exception 'APP:too_late'; end if;
    select * into v_biz from businesses where id = b.business_id;
    -- A group is one booking: every person still to come is cancelled, and the free window counts from its first start
    -- (for home visits, its first departure).
    v_first := coalesce((select min(case when g.at_home then g.busy_from else g.starts_at end)
                           from bookings g where g.group_id = b.group_id),
                        case when b.at_home then b.busy_from else b.starts_at end);
    update bookings
       set status = p_status, cancelled_at = now(),
           late_cancel = (v_first - now() < make_interval(hours => v_biz.cancel_free_hours))
     where id = b.id or (group_id = b.group_id and status = 'confirmed' and starts_at > now());
  elsif p_status = 'cancelled_by_business' then
    -- Not once an app booking has ended: there is nothing left to cancel (it is completed or a no-show), and the customer
    -- would be told of it. A walk-in entered by mistake can still be removed: no customer is told of a walk-in.
    if b.source = 'app' and now() >= b.ends_at then raise exception 'APP:too_late'; end if;
    update bookings set status = p_status, cancelled_at = now()
     where id = b.id or (group_id = b.group_id and status = 'confirmed' and starts_at > now());
  else
    if now() < b.starts_at then raise exception 'APP:too_early'; end if;
    update bookings set status = p_status where id = b.id;
  end if;
end $$;


-- ---------------------------------------------------------------- privileges
-- The new helper is internal. The redefined functions were replaced in place and keep their privileges; stated again.
revoke all on function _hijri_parts(date) from public, anon, authenticated;
revoke all on function _notif_when(timestamptz, text, timestamptz) from public, anon, authenticated;
revoke all on function _notif_text(uuid, timestamptz) from public, anon, authenticated;
revoke all on function create_venue_booking(uuid, date, uuid, uuid[], int, jsonb, uuid, text, numeric) from public, anon, authenticated;
revoke all on function my_venue_bookings(boolean, int, int) from public, anon, authenticated;
revoke all on function business_venue_bookings(uuid, timestamptz, timestamptz, boolean) from public, anon, authenticated;
revoke all on function set_venue_booking_status(uuid, booking_status) from public, anon, authenticated;
revoke all on function set_booking_status(uuid, booking_status) from public, anon, authenticated;
grant execute on function create_venue_booking(uuid, date, uuid, uuid[], int, jsonb, uuid, text, numeric) to anon, authenticated;
grant execute on function my_venue_bookings(boolean, int, int) to anon, authenticated;
grant execute on function business_venue_bookings(uuid, timestamptz, timestamptz, boolean) to anon, authenticated;
grant execute on function set_venue_booking_status(uuid, booking_status) to anon, authenticated;
grant execute on function set_booking_status(uuid, booking_status) to anon, authenticated;
