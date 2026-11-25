-- Plan 40: _notif_text writes each booking text once. A venue booking and an ordinary booking each work out their facts
-- first (the status the text must still be true of, the start, the person's name, the link, the business, the
-- session/service label, the time phrase), and one shared set of texts renders them. Every (title, body, open) is
-- byte-identical to 0061's, and so is every case that returns no row (58-notif-text-once compares them over a matrix).
-- The kinds only an ordinary booking or a business has (guest_booked, review_request, daily_agenda, business_*, pet_*)
-- are exactly as before.
set lock_timeout = '5s';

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
    -- Nothing to ask once the 30-day review window has closed, or for a business that is not approved (suspended).
    if k.status <> 'completed' or k.ends_at < p_now - interval '30 days' or b.status <> 'approved'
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
