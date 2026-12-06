-- Plan 56: reporting a business (Apple guideline 1.2: a business's photos, description, services and team change after the admins
-- approved it, and nobody could report them). Plan 55 (0067) did the same for reviews and replies.
--
--  1. business_reports, closed to clients like review_reports: who reported which business and why, open until handled. Unlike a
--     review, a page changes, so the same person may report a business again once their earlier report was handled: the unique
--     index is on the open reports only.
--  2. report_business: a signed-in person reports an approved business that is not theirs (not its owner, not its linked staff);
--     twenty a day at most; the first open report on a business tells each admin once (new kind business_reported, as
--     review_reported in 0067).
--  3. The admins: admin_business_reports lists the approved businesses with open reports (a function of its own, so
--     admin_businesses and old app builds stay as they are); admin_keep_business marks them handled and changes nothing else;
--     admin_set_business_status (0066) also marks them handled: any decision answers them.
--
-- The kind is added and then used only inside plpgsql bodies, which are not checked until they run (after this migration's
-- transaction has committed), as in 0053 and 0067. _notif_text is 0067's with the business_reported branch added.
-- delete_my_account (0066) needs no change: a report keeps its business and loses its reporter (set null). Closing a business
-- (0066) needs none either: a closed business is no longer approved, so its reports are not listed.
set lock_timeout = '5s';

alter type notification_kind add value if not exists 'business_reported';

-- ---------------------------------------------------------------- table
create table business_reports (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  reporter_id uuid references profiles(id) on delete set null,
  reason text not null check (reason in ('photos', 'offensive', 'false_info', 'other')),
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
-- One open report per person and business. A reporter who is gone (null) never collides with another.
create unique index business_reports_open_once on business_reports (business_id, reporter_id) where handled_at is null;
create index business_reports_reporter on business_reports (reporter_id, created_at);
revoke all on business_reports from anon, authenticated;
alter table business_reports enable row level security;

-- ---------------------------------------------------------------- reporting
create function report_business(p_business_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  b businesses%rowtype;
  v_first boolean;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  if p_reason is null or p_reason not in ('photos', 'offensive', 'false_info', 'other') then raise exception 'APP:invalid'; end if;
  -- A shared lock: bookings and other reports go on. A decision or an owner's edit at the same moment waits for this short
  -- transaction, so a report never lands on a business that has just been suspended.
  select * into b from businesses where id = p_business_id for share;
  if not found or b.status <> 'approved' then raise exception 'APP:not_found'; end if;
  if coalesce(is_business_owner(b.id), false) or coalesce(is_business_staff(b.id), false) then raise exception 'APP:forbidden'; end if;
  -- Two first reports at once tell the admins once, not twice; then one person at a time for the daily count. Always in this
  -- order, so two reports cannot wait for each other.
  perform pg_advisory_xact_lock(hashtextextended('business_report:' || b.id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('business_report_person:' || v_uid::text, 0));
  if exists (select 1 from business_reports where business_id = b.id and reporter_id = v_uid and handled_at is null) then return; end if;
  if (select count(*) from business_reports where reporter_id = v_uid and created_at > now() - interval '24 hours') >= 20 then
    raise exception 'APP:too_many_reports';
  end if;
  v_first := not exists (select 1 from business_reports where business_id = b.id and handled_at is null);
  insert into business_reports (business_id, reporter_id, reason) values (b.id, v_uid, p_reason);
  if v_first then
    begin
      perform _queue('business_reported', 'push', p.id, null, null, b.id, now(), '{}'::jsonb)
         from profiles p
        where p.is_admin and p.id <> v_uid;
    exception when others then
      -- A notification must never undo the report.
      raise warning 'report_business %: %', b.id, sqlerrm;
    end;
  end if;
end $$;

-- ---------------------------------------------------------------- the admins
-- No reporter in the result: the admins decide on the page, not on who complained.
create function admin_business_reports()
returns table (business_id uuid, name_ar text, name_en text, reports int, reasons text[])
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  return query
  select b.id, b.name_ar, b.name_en, o.n, o.reasons
    from businesses b
    join lateral (select count(*)::int n, min(r.created_at) first_at, array_agg(distinct r.reason order by r.reason) reasons
                    from business_reports r where r.business_id = b.id and r.handled_at is null) o on o.n > 0
   where b.status = 'approved'
   order by o.first_at, b.id;
end $$;

create function admin_keep_business(p_business_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  if not exists (select 1 from businesses where id = p_business_id) then raise exception 'APP:not_found'; end if;
  update business_reports set handled_at = now() where business_id = p_business_id and handled_at is null;
end $$;

-- ---------------------------------------------------------------- the decision, and the push text
-- 0066's, with the last statement added.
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
  -- Any decision answers the open reports: suspending, rejecting or approving again leaves none behind.
  update business_reports set handled_at = now() where business_id = p_business_id and handled_at is null;
end $$;

-- 0067's, with the business_reported branch added after review_reported.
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
-- The new functions are for a signed-in person only. The replaced ones keep theirs (create or replace keeps grants).
revoke all on function report_business(uuid, text) from public, anon, authenticated;
revoke all on function admin_business_reports() from public, anon, authenticated;
revoke all on function admin_keep_business(uuid) from public, anon, authenticated;
grant execute on function report_business(uuid, text) to authenticated;
grant execute on function admin_business_reports() to authenticated;
grant execute on function admin_keep_business(uuid) to authenticated;
