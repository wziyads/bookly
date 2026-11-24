-- Plan 22 review fixes (database).
--
-- 1. submit_review: a second call racing the first for one booking hit the unique key and surfaced as a raw
--    unique_violation. It now says APP:already_reviewed, which the app already translates.
-- 2. _notif_text, review_request: renders nothing (the existing skip) once the 30-day review window has closed
--    (ends_at < p_now - 30 days) or when the business is not approved. The request is still queued as before.
--
-- 0043's submit_review and 0044's _notif_text, each with only that change.

create or replace function submit_review(p_booking_id uuid, p_rating int, p_body text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare
  k bookings%rowtype;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'APP:invalid'; end if;
  if char_length(v_body) > 500 then raise exception 'APP:too_long'; end if;
  select * into k from bookings
   where id = p_booking_id and booked_by = auth.uid() and status = 'completed' and ends_at >= now() - interval '30 days'
     and not exists (select 1 from services s where s.id = bookings.service_id and s.kind = 'site_visit');
  if not found then raise exception 'APP:not_reviewable'; end if;
  -- No reviews of one's own business (owner or linked staff).
  if coalesce(is_business_owner(k.business_id), false) or coalesce(is_business_staff(k.business_id), false) then
    raise exception 'APP:not_reviewable';
  end if;
  -- A group is one booking: one review, on any of its people's rows (the group row lock holds that for two calls at once).
  if k.group_id is not null then perform 1 from booking_groups where id = k.group_id for update; end if;
  if exists (select 1 from reviews r join bookings g on g.id = r.booking_id
              where g.id = k.id or g.group_id = k.group_id) then raise exception 'APP:already_reviewed'; end if;
  begin
    insert into reviews (booking_id, business_id, author_id, rating, body)
    values (k.id, k.business_id, auth.uid(), p_rating, v_body) returning id into v_id;
  exception when unique_violation then
    -- Two calls at once for one booking: the second one lost the race to the unique key.
    raise exception 'APP:already_reviewed';
  end;
  return v_id;
end $$;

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

revoke all on function _notif_text(uuid, timestamptz) from public, anon, authenticated;
revoke all on function submit_review(uuid, int, text) from public, anon, authenticated;
grant execute on function submit_review(uuid, int, text) to anon, authenticated;
