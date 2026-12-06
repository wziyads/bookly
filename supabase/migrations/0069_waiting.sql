-- Plan 57: waiting for a full day (spec section 11, "Later": waitlist). A customer who finds a day full asks to be told when a
-- time opens on it.
--
--  1. waiting_days, closed to clients like business_reports: who waits for which day, and for which choice (service, staff
--     member or anyone, who, at home or not). One open request for each person and choice.
--  2. _day_state says if a day is open, full or closed, from the same candidates and the same _slot_check as slots_on_date
--     (0058), so "open" means the time step would show a time. Full means only a booking is in the way.
--  3. day_is_full (for visitors too, it says no more than the empty list does), wait_for_day, stop_waiting, my_waiting.
--  4. tell_waiting, the job: looks at a few choices at a time, and tells everyone waiting for a choice that has a free time,
--     once (new kind waiting_open). Nothing is held for anyone: the time goes to whoever books it first. On the live project
--     it runs every 5 minutes from 08:00 to 23:55 Riyadh. Days that are over are removed.
--  5. _notif_day: the day part of _notif_when (0042), for the push text. _notif_when itself is untouched.
--
-- The kind is added and then used only inside plpgsql bodies, which are not checked until they run (after this migration's
-- transaction has committed), as in 0053, 0067 and 0068. _notif_text is 0068's with the waiting_open branch added.
-- delete_my_account (0066) needs no change: the requests go with the profile (cascade).
set lock_timeout = '5s';

alter type notification_kind add value if not exists 'waiting_open';

-- ---------------------------------------------------------------- table
create table waiting_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  service_id uuid not null references services(id) on delete cascade,
  staff_id uuid references staff(id) on delete cascade, -- null: anyone
  day date not null,
  person_gender gender not null,
  at_home boolean not null default false,
  for_self boolean not null default true,
  created_at timestamptz not null default now(),
  checked_at timestamptz, -- null until the job first looks
  told_at timestamptz -- null while waiting
);
-- One open request for each person and choice. A told one does not count: asking again is a new request.
create unique index waiting_days_open_once on waiting_days
  (user_id, service_id, coalesce(staff_id, '00000000-0000-0000-0000-000000000000'), day, person_gender, at_home, for_self)
  where told_at is null;
-- The job takes the choices looked at longest ago.
create index waiting_days_check on waiting_days (checked_at nulls first) where told_at is null;
create index waiting_days_service on waiting_days (service_id);
create index waiting_days_staff on waiting_days (staff_id);
revoke all on waiting_days from anon, authenticated;
alter table waiting_days enable row level security;

-- ---------------------------------------------------------------- the state of a day
-- 'open': a time is free. 'full': none is, and at least one is only taken by a booking. 'closed': nothing a booking could
-- free (a day off, a holiday, hours over, too far ahead, another section, a business that is not approved).
-- _slot_check asks about bookings last, so staff_busy and no_room mean that only a booking is in the way.
create function _day_state(p_service_id uuid, p_day date, p_person_gender gender, p_staff_id uuid, p_at_home boolean)
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  r record;
  v_iv int;
  v_full boolean := false;
  v_check text;
begin
  select b.slot_interval_min into v_iv from services s join businesses b on b.id = s.business_id where s.id = p_service_id;
  if v_iv is null then return 'closed'; end if;
  -- slots_on_date's candidates (0058): the shifts of the day before (past midnight) and of the day itself, only starts
  -- inside the day in Riyadh.
  for r in
    select x.staff_id, x.t from (
      select st.staff_id, g.t
        from (select ss.staff_id from staff_services ss
               where ss.service_id = p_service_id and (p_staff_id is null or ss.staff_id = p_staff_id)) st
        cross join lateral _staff_shifts(st.staff_id, p_day - 1) sh
        cross join lateral generate_series(sh.shift_start, sh.shift_end - interval '1 microsecond', make_interval(mins => v_iv)) g(t)
       where g.t >= (p_day::timestamp at time zone 'Asia/Riyadh')
      union
      select st.staff_id, g.t
        from (select ss.staff_id from staff_services ss
               where ss.service_id = p_service_id and (p_staff_id is null or ss.staff_id = p_staff_id)) st
        cross join lateral _staff_shifts(st.staff_id, p_day) sh
        cross join lateral generate_series(sh.shift_start, sh.shift_end - interval '1 microsecond', make_interval(mins => v_iv)) g(t)
       where g.t < ((p_day + 1)::timestamp at time zone 'Asia/Riyadh')
    ) x order by x.t, x.staff_id
  loop
    v_check := _slot_check(p_service_id, r.staff_id, r.t, p_person_gender, p_at_home);
    if v_check is null then return 'open'; end if;
    if v_check in ('staff_busy', 'no_room') then v_full := true; end if;
  end loop;
  return case when v_full then 'full' else 'closed' end;
end $$;

-- ---------------------------------------------------------------- the day's words
-- The day part of 0042's _notif_when, on its own. _notif_when stays as it is; a test holds that it starts with this.
create function _notif_day(p_day date, p_locale text, p_now timestamptz) returns text
language plpgsql stable set search_path = public as $$
declare
  diff int := p_day - (p_now at time zone 'Asia/Riyadh')::date;
  dow int := extract(dow from p_day)::int;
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
begin
  day_part := case
    when diff = 0 then case when en then 'Today' else 'اليوم' end
    when diff = 1 then case when en then 'Tomorrow' else 'غدًا' end
    when diff between 2 and 6 then case when en then en_days[dow + 1] else ar_days[dow + 1] end
    else case when en then en_days[dow + 1] || ' ' || extract(day from p_day)::int || ' ' || en_months[extract(month from p_day)::int]
              else ar_days[dow + 1] || ' ' || extract(day from p_day)::int || ' ' || ar_months[extract(month from p_day)::int] end
  end;
  if diff not between 0 and 6 and extract(year from p_day) <> extract(year from p_now at time zone 'Asia/Riyadh') then
    day_part := day_part || ' ' || extract(year from p_day)::int;
    if not en then
      select x.y, x.m, x.d into hy, hm, hd from _hijri_parts(p_day) x;
      if hy is not null then day_part := day_part || ' (' || hd || ' ' || hijri_months[hm] || ' ' || hy || ' هـ)'; end if;
    end if;
  end if;
  if en then return day_part; end if;
  return translate(day_part, '0123456789', '٠١٢٣٤٥٦٧٨٩');
end $$;

-- ---------------------------------------------------------------- client functions
create function day_is_full(p_service_id uuid, p_day date, p_person_gender gender, p_staff_id uuid default null,
                            p_at_home boolean default false)
returns boolean
language sql stable security definer set search_path = public as $$
  select _day_state(p_service_id, p_day, p_person_gender, p_staff_id, coalesce(p_at_home, false)) = 'full';
$$;

create function wait_for_day(p_service_id uuid, p_day date, p_person_gender gender, p_staff_id uuid, p_at_home boolean,
                             p_for_self boolean)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_home boolean := coalesce(p_at_home, false);
  v_id uuid;
  v_state text;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  if p_service_id is null or p_day is null or p_person_gender is null or p_for_self is null
     or not exists (select 1 from services where id = p_service_id)
     or (p_staff_id is not null
         and not exists (select 1 from staff_services where staff_id = p_staff_id and service_id = p_service_id)) then
    raise exception 'APP:invalid';
  end if;
  -- One person at a time: the same request twice at once, and the count of ten, cannot slip past each other.
  perform pg_advisory_xact_lock(hashtextextended('waiting_person:' || v_uid::text, 0));
  select id into v_id from waiting_days
   where user_id = v_uid and service_id = p_service_id and staff_id is not distinct from p_staff_id and day = p_day
     and person_gender = p_person_gender and at_home = v_home and for_self = p_for_self and told_at is null;
  if found then return v_id; end if;
  v_state := _day_state(p_service_id, p_day, p_person_gender, p_staff_id, v_home);
  if v_state = 'open' then raise exception 'APP:times_open'; end if;
  if v_state = 'closed' then raise exception 'APP:not_full'; end if;
  if (select count(*) from waiting_days
       where user_id = v_uid and told_at is null and day >= (now() at time zone 'Asia/Riyadh')::date) >= 10 then
    raise exception 'APP:too_many_waiting';
  end if;
  -- An earlier request for the same choice that was told: this one replaces it.
  delete from waiting_days
   where user_id = v_uid and service_id = p_service_id and staff_id is not distinct from p_staff_id and day = p_day
     and person_gender = p_person_gender and at_home = v_home and for_self = p_for_self and told_at is not null;
  insert into waiting_days (user_id, service_id, staff_id, day, person_gender, at_home, for_self)
  values (v_uid, p_service_id, p_staff_id, p_day, p_person_gender, v_home, p_for_self)
  returning id into v_id;
  return v_id;
end $$;

-- Someone else's request, or one that is gone, does nothing.
create function stop_waiting(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  delete from waiting_days where id = p_id and user_id = auth.uid();
end $$;

-- Only the person's own rows: no client function shows who else waits, or how many.
create function my_waiting()
returns table (id uuid, business_id uuid, business_name_ar text, business_name_en text, service_id uuid,
               service_name_ar text, service_name_en text, staff_id uuid, staff_name text, day date,
               person_gender gender, at_home boolean, for_self boolean, told boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  return query
  select w.id, b.id, b.name_ar, b.name_en, sv.id, sv.name_ar, sv.name_en, st.id, st.name, w.day,
         w.person_gender, w.at_home, w.for_self, w.told_at is not null
    from waiting_days w
    join services sv on sv.id = w.service_id and sv.active
    join businesses b on b.id = sv.business_id and b.status = 'approved'
    left join staff st on st.id = w.staff_id
   where w.user_id = auth.uid()
     and w.day >= (now() at time zone 'Asia/Riyadh')::date
     and (w.staff_id is null or st.active)
     and not _waiting_booked(w.user_id, w.service_id, w.day, w.for_self)
   order by w.day, w.created_at, w.id;
end $$;

-- Has the person a confirmed booking of this service on this day in Riyadh, for the same one (themselves or a guest)?
create function _waiting_booked(p_user uuid, p_service_id uuid, p_day date, p_for_self boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from bookings k
                  where k.booked_by = p_user and k.service_id = p_service_id and k.for_self = p_for_self
                    and k.status = 'confirmed' and (k.starts_at at time zone 'Asia/Riyadh')::date = p_day);
$$;

-- ---------------------------------------------------------------- the job
-- Looks at the p_limit choices (service, staff member, day, who, at home) looked at longest ago, and tells the people waiting
-- for each one that has a free time. Returns how many were told. A second run at the same time does nothing, so a slow run
-- cannot pile up, and nobody is told twice.
create function tell_waiting(p_limit int default 40) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Riyadh')::date;
  v_told int := 0;
  c record;
  r record;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('tell_waiting', 0)) then return 0; end if;
  delete from waiting_days where day < v_today;
  for c in
    select w.service_id, w.staff_id, w.day, w.person_gender, w.at_home
      from waiting_days w
     where w.told_at is null
     group by w.service_id, w.staff_id, w.day, w.person_gender, w.at_home
     order by min(coalesce(w.checked_at, '-infinity'::timestamptz)), w.day, w.service_id
     limit greatest(1, coalesce(p_limit, 40))
  loop
    -- Marked before it is looked at, outside the block below: a choice that fails goes to the back of the line.
    update waiting_days w set checked_at = now()
     where w.told_at is null and w.service_id = c.service_id and w.staff_id is not distinct from c.staff_id
       and w.day = c.day and w.person_gender = c.person_gender and w.at_home = c.at_home;
    begin
      if _day_state(c.service_id, c.day, c.person_gender, c.staff_id, c.at_home) = 'open' then
        -- Someone who booked it meanwhile is not told, and the request goes.
        delete from waiting_days w
         where w.told_at is null and w.service_id = c.service_id and w.staff_id is not distinct from c.staff_id
           and w.day = c.day and w.person_gender = c.person_gender and w.at_home = c.at_home
           and _waiting_booked(w.user_id, w.service_id, w.day, w.for_self);
        for r in
          with t as (
            update waiting_days w set told_at = now()
             where w.told_at is null and w.service_id = c.service_id and w.staff_id is not distinct from c.staff_id
               and w.day = c.day and w.person_gender = c.person_gender and w.at_home = c.at_home
            returning w.id, w.user_id)
          select t.id, t.user_id, (select sv.business_id from services sv where sv.id = c.service_id) as business_id from t
        loop
          perform _queue('waiting_open', 'push', r.user_id, null, null, r.business_id, now(), jsonb_build_object('waiting', r.id));
          v_told := v_told + 1;
        end loop;
      end if;
    exception when others then
      -- One choice must not stop the others.
      raise warning 'tell_waiting % %: %', c.service_id, c.day, sqlerrm;
    end;
  end loop;
  return v_told;
end $$;

-- Live project only: every 5 minutes from 08:00 to 23:55 Riyadh (05:00 to 20:55 UTC), so that nobody is woken.
-- Where pg_cron is missing (the PGlite tests) this does nothing. Re-running replaces the job.
do $outer$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(j.jobname) from cron.job j where j.jobname = 'tell-waiting';
    perform cron.schedule('tell-waiting', '*/5 5-20 * * *', $job$select public.tell_waiting();$job$);
  end if;
end
$outer$;

-- ---------------------------------------------------------------- the push text
-- 0068's, with the waiting_open branch added after business_reported.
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
  visit boolean;
  rest int := 0;
  total int := 0;
  -- The facts both kinds of booking give the shared texts (null when the notification names no booking).
  venue boolean := false;
  st text;
  starts timestamptz;
  rid uuid;
  pname text;
  wd waiting_days%rowtype;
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
    -- A venue booking has these five texts and the 24-hour reminder; nothing else.
    if n.kind not in ('booking_confirmed', 'reminder_24h', 'cancelled_by_business', 'new_booking', 'cancelled_by_customer') then return; end if;
    select * into b from businesses where id = vk.business_id;
    venue := true; st := vk.status::text; starts := vk.starts_at; rid := vk.id; pname := vk.person_name;
    -- The name the session was booked under, not its current one.
    svc := case when en and coalesce(vk.session_name_en, '') <> '' then vk.session_name_en else vk.session_name_ar end;
    -- The SMS leaves the session name out: it is free text the owner writes (and may rename after booking), and must not
    -- carry a link, a number or a message to the customer's phone under the Bookly sender. The push keeps it.
    if n.channel = 'sms' then svc := null; end if;
    w := _notif_when(vk.starts_at, loc, p_now);
  elsif n.booking_id is not null then
    select * into k from bookings where id = n.booking_id;
    if not found then return; end if;
    select * into b from businesses where id = k.business_id;
    st := k.status::text; starts := k.starts_at; rid := k.id; pname := k.person_name;
    select case when en and coalesce(s.name_en, '') <> '' then s.name_en else s.name_ar end, s.kind = 'site_visit'
      into svc, visit from services s where s.id = k.service_id;
    -- The SMS leaves the service name out: it is free text the business writes (and may rename at any time), and must
    -- not carry a link, a number or a message to the customer's phone under the Bookly sender. The push keeps it; a
    -- group's own words ("group of 3") are Bookly's and stay.
    if n.channel = 'sms' then svc := null; end if;
    -- A site visit is named in Bookly's own words, in the SMS too (never the row's name).
    if visit then svc := case when en then 'Site visit' else 'زيارة معاينة' end; end if;
    w := _notif_when(k.starts_at, loc, p_now);
    -- A group is one booking for its booker: "group of 3" in place of the service, at the group's first start (its people
    -- in this row's state: everyone, unless one had started before the business cancelled the rest).
    if k.group_id is not null and n.kind in ('booking_confirmed', 'reminder_24h', 'reminder_2h', 'cancelled_by_business') then
      select count(*)::int, min(g.starts_at) into cnt, first_at from bookings g
       where g.group_id = k.group_id and g.status = k.status;
      svc := case when en then 'group of ' || cnt else 'مجموعة، ' || translate(cnt::text, '0123456789', '٠١٢٣٤٥٦٧٨٩') end;
      w := _notif_when(first_at, loc, p_now);
      -- A group cancelled in part (a staff member's own people): people of it still to come (confirmed, not yet started).
      if n.kind = 'cancelled_by_business' then
        select count(*) filter (where g.status = 'confirmed' and g.starts_at > p_now)::int, count(*)::int into rest, total from bookings g
         where g.group_id = k.group_id;
      end if;
    end if;
  elsif n.business_id is not null then
    select * into b from businesses where id = n.business_id;
    if not found then return; end if;
  end if;
  -- An SMS names the business by its Arabic name, locked after approval (the English one is not locked; it could carry
  -- the business's own words to the customer's phone).
  biz := case when en and n.channel <> 'sms' and coalesce(b.name_en, '') <> '' then b.name_en else b.name_ar end;

  -- The texts a venue booking and an ordinary booking share, written once. Each only while what it says is still true.
  if n.kind = 'booking_confirmed' then
    if st <> 'confirmed' or starts <= p_now then return; end if;
    return query select
      case when en then 'Booking confirmed' else 'تم تأكيد حجزك' end,
      case when en then 'Booking confirmed' || coalesce(': ' || svc, '') || ' at ' || biz || ', ' || w || '.'
           else 'تم تأكيد حجزك' || coalesce(': ' || svc, '') || ' لدى ' || biz || '، ' || w || '.' end,
      case when venue then '/venue-booking/' else '/booking/' end || rid;
    return;
  elsif n.kind in ('reminder_24h', 'reminder_2h') then
    -- Only while the booking still stands, starts later, and has not been moved further away.
    if st <> 'confirmed' or starts <= p_now
       or starts > p_now + (case when n.kind = 'reminder_24h' then interval '26 hours' else interval '3 hours' end) then
      return;
    end if;
    return query select
      case when en then (case when venue then 'Booking reminder' else 'Appointment reminder' end)
           else (case when venue then 'تذكير بحجزك' else 'تذكير بموعدك' end) end,
      case when en then 'Reminder: your ' || (case when venue then 'booking' else 'appointment' end) || ' is ' || w || ' at ' || biz
                        || coalesce(' (' || svc || ')', '') || '.'
           else 'تذكير: ' || (case when venue then 'حجزك' else 'موعدك' end) || ' ' || w || ' لدى ' || biz
                || coalesce(' (' || svc || ')', '') || '.' end,
      case when venue then '/venue-booking/' else '/booking/' end || rid;
    return;
  elsif n.kind = 'cancelled_by_business' then
    if st <> 'cancelled_by_business' then return; end if;
    if rest > 0 then
      return query select
        case when en then 'Booking cancelled' else 'أُلغي حجزك' end,
        case when en then biz || ' cancelled part of your booking ' || w || ' (' || cnt || ' of ' || total
                          || '). The rest of your group is still booked. Sorry about that.'
             else 'أُلغي جزء من حجزك لدى ' || biz || ' ' || w || ' (' || translate(cnt::text, '0123456789', '٠١٢٣٤٥٦٧٨٩')
                  || ' من ' || translate(total::text, '0123456789', '٠١٢٣٤٥٦٧٨٩')
                  || '). باقي المجموعة ما زال محجوزًا. نعتذر عن ذلك.' end,
        '/booking/' || rid;
      return;
    end if;
    return query select
      case when en then 'Booking cancelled' else 'أُلغي حجزك' end,
      case when en then biz || ' cancelled your booking ' || w || coalesce(' (' || svc || ')', '') || '. Sorry about that.'
           else 'أُلغي حجزك لدى ' || biz || ' ' || w || coalesce(' (' || svc || ')', '') || '. نعتذر عن ذلك.' end,
      case when venue then '/venue-booking/' else '/booking/' end || rid;
    return;
  elsif n.kind = 'new_booking' then
    if st <> 'confirmed' then return; end if;
    return query select
      case when en then 'New booking' else 'حجز جديد' end,
      case when en then pname || ': ' || svc || ', ' || w || '.' else pname || ': ' || svc || '، ' || w || '.' end,
      case when venue then '/biz/venue-booking/' else '/biz/booking/' end || rid;
    return;
  elsif n.kind = 'cancelled_by_customer' then
    if st <> 'cancelled_by_customer' then return; end if;
    return query select
      case when en then 'Booking cancelled' else 'أُلغي حجز' end,
      case when en then 'Booking cancelled: ' || pname || ', ' || svc || ', ' || w || '.'
           else 'أُلغي حجز ' || pname || ': ' || svc || '، ' || w || '.' end,
      case when venue then '/biz/venue-booking/' else '/biz/booking/' end || rid;
    return;
  end if;

  -- What follows is for ordinary bookings and businesses only, exactly as before.
  if n.kind = 'guest_booked' then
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
    if rest > 0 then
      return query select
        case when en then 'Booking cancelled' else 'أُلغي حجزك' end,
        case when en then biz || ' cancelled part of your booking ' || w || ' (' || cnt || ' of ' || total
                          || '). The rest of your group is still booked. Sorry about that.'
             else 'أُلغي جزء من حجزك لدى ' || biz || ' ' || w || ' (' || translate(cnt::text, '0123456789', '٠١٢٣٤٥٦٧٨٩')
                  || ' من ' || translate(total::text, '0123456789', '٠١٢٣٤٥٦٧٨٩')
                  || '). باقي المجموعة ما زال محجوزًا. نعتذر عن ذلك.' end,
        '/booking/' || k.id;
      return;
    end if;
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
    -- Nothing to ask once the 30-day review window has closed, or for a business that is not approved (suspended), or of
    -- someone stopped from reviewing.
    if k.status <> 'completed' or k.ends_at < p_now - interval '30 days' or b.status <> 'approved'
       or exists (select 1 from review_blocks bl where bl.profile_id = n.user_id)
       or exists (select 1 from reviews r join bookings g on g.id = r.booking_id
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
  elsif n.kind = 'business_pending' then
    -- Only while it still waits (another admin may have decided since) and the recipient is still an admin.
    if b.status is distinct from 'pending'
       or not exists (select 1 from profiles p where p.id = n.user_id and p.is_admin) then return; end if;
    return query select
      case when en then 'A business is waiting for review' else 'منشأة بانتظار المراجعة' end,
      case when n.data -> 'resubmitted' = 'true'::jsonb
           then case when en then biz || ' resubmitted its details for review.' else 'أعادت منشأة ' || biz || ' إرسال بياناتها للمراجعة.' end
           else case when en then biz || ' registered and is waiting for your decision.' else 'سُجّلت منشأة ' || biz || ' وتنتظر قرارك.' end end,
      '/admin/business/' || b.id;
  elsif n.kind = 'review_reported' then
    -- Only while the review still has an open report and the recipient is still an admin. It names the business and never
    -- quotes the review.
    if not exists (select 1 from review_reports q where q.review_id::text = n.data ->> 'review_id' and q.handled_at is null)
       or not exists (select 1 from profiles p where p.id = n.user_id and p.is_admin) then return; end if;
    return query select
      case when en then 'A review was reported' else 'بلاغ عن تقييم' end,
      case when en then 'A review of ' || biz || ' was reported. Open the app to look at it.'
           else 'أُبلغ عن تقييم في ' || biz || '. افتح التطبيق لمراجعته.' end,
      '/admin/reviews'::text;
  elsif n.kind = 'business_reported' then
    -- Only while the business is still approved and has an open report, and the recipient is still an admin. It names the
    -- business and never the reporter or the reason.
    if b.status is distinct from 'approved'
       or not exists (select 1 from business_reports q where q.business_id = b.id and q.handled_at is null)
       or not exists (select 1 from profiles p where p.id = n.user_id and p.is_admin) then return; end if;
    return query select
      case when en then 'A business was reported' else 'بلاغ عن منشأة' end,
      case when en then biz || ' was reported. Open the app to look at it.'
           else 'أُبلغ عن منشأة ' || biz || '. افتح التطبيق لمراجعتها.' end,
      '/admin/business/' || b.id;
  elsif n.kind = 'waiting_open' then
    -- Only while the request still stands (stopping it stops the push), is the recipient's, its day is not over, and the
    -- business is approved.
    select * into wd from waiting_days q where q.id = (n.data ->> 'waiting')::uuid;
    if not found or wd.user_id is distinct from n.user_id or wd.day < (p_now at time zone 'Asia/Riyadh')::date
       or b.status is distinct from 'approved' then return; end if;
    select case when en and coalesce(s.name_en, '') <> '' then s.name_en else s.name_ar end into svc from services s where s.id = wd.service_id;
    return query select
      case when en then 'A time opened' else 'توفّر موعد' end,
      case when en then 'A time opened at ' || biz || ': ' || svc || ', ' || _notif_day(wd.day, loc, p_now) || '. It goes to whoever books first.'
           else 'توفّر موعد لدى ' || biz || ': ' || svc || '، ' || _notif_day(wd.day, loc, p_now) || '. الموعد لمن يحجزه أولًا.' end,
      '/waiting/' || wd.id;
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

-- ---------------------------------------------------------------- privileges
-- Internal: nobody but the owner. day_is_full is for visitors too (it says no more than the empty list); the rest is for a
-- signed-in person. The replaced _notif_text keeps its grants.
revoke all on function _day_state(uuid, date, gender, uuid, boolean) from public, anon, authenticated;
revoke all on function _notif_day(date, text, timestamptz) from public, anon, authenticated;
revoke all on function _waiting_booked(uuid, uuid, date, boolean) from public, anon, authenticated;
revoke all on function tell_waiting(int) from public, anon, authenticated;
revoke all on function day_is_full(uuid, date, gender, uuid, boolean) from public, anon, authenticated;
revoke all on function wait_for_day(uuid, date, gender, uuid, boolean, boolean) from public, anon, authenticated;
revoke all on function stop_waiting(uuid) from public, anon, authenticated;
revoke all on function my_waiting() from public, anon, authenticated;
grant execute on function day_is_full(uuid, date, gender, uuid, boolean) to anon, authenticated;
grant execute on function wait_for_day(uuid, date, gender, uuid, boolean, boolean) to authenticated;
grant execute on function stop_waiting(uuid) to authenticated;
grant execute on function my_waiting() to authenticated;
