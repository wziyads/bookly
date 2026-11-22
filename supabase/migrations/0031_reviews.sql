-- Reviews (Plan 7; spec §8.8): one review per completed booking, a public reply from the business, admins hide
-- abusive reviews, and a review request two hours after the visit. The table is closed to clients; everything goes
-- through the functions below.

alter type notification_kind add value if not exists 'review_request';

create table reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references bookings(id),
  business_id uuid not null references businesses(id) on delete cascade,
  author_id uuid not null references profiles(id) on delete cascade, -- deleting an account deletes its reviews
  rating int not null check (rating between 1 and 5),
  body text not null default '' check (char_length(body) <= 500),
  reply text check (reply is null or char_length(reply) <= 500),
  replied_at timestamptz,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index reviews_business_idx on reviews (business_id, created_at desc);
revoke all on reviews from anon, authenticated;
alter table reviews enable row level security;

-- The public first name: the first word, or the first two when the first is part of a compound name
-- (عبد الرحمن، أبو بكر، أم كلثوم، بن …); any whitespace separates words.
create function _first_name(p text) returns text
language sql immutable as $$
  select case when w[1] in ('عبد', 'أبو', 'ابو', 'أم', 'ام', 'بن') and coalesce(w[2], '') <> '' then w[1] || ' ' || w[2]
              else coalesce(w[1], '') end
    from (select regexp_split_to_array(btrim(coalesce(p, '')), '\s+') as w) x
$$;

create function submit_review(p_booking_id uuid, p_rating int, p_body text default '') returns uuid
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
   where id = p_booking_id and booked_by = auth.uid() and status = 'completed' and ends_at >= now() - interval '30 days';
  if not found then raise exception 'APP:not_reviewable'; end if;
  -- No reviews of one's own business (owner or linked staff).
  if coalesce(is_business_owner(k.business_id), false) or coalesce(is_business_staff(k.business_id), false) then
    raise exception 'APP:not_reviewable';
  end if;
  if exists (select 1 from reviews where booking_id = k.id) then raise exception 'APP:already_reviewed'; end if;
  insert into reviews (booking_id, business_id, author_id, rating, body)
  values (k.id, k.business_id, auth.uid(), p_rating, v_body) returning id into v_id;
  return v_id;
end $$;

create function my_reviewable_bookings() returns setof uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  return query
  select k.id from bookings k
   where k.booked_by = auth.uid() and k.status = 'completed' and k.ends_at >= now() - interval '30 days'
     and not exists (select 1 from reviews r where r.booking_id = k.id)
     and not coalesce(is_business_owner(k.business_id), false) and not coalesce(is_business_staff(k.business_id), false);
end $$;

-- Public: visible reviews of a listed business, newest first; the author's first name only.
create function business_reviews(p_business_id uuid, p_limit int default 20, p_offset int default 0)
returns table (review_id uuid, rating int, body text, author text, service_name_ar text, service_name_en text,
               created_at timestamptz, reply text, replied_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, r.rating, r.body, _first_name(p.full_name), s.name_ar, s.name_en,
         r.created_at, r.reply, r.replied_at
    from reviews r
    join businesses b on b.id = r.business_id and b.status = 'approved'
    join bookings k on k.id = r.booking_id
    join services s on s.id = k.service_id
    left join profiles p on p.id = r.author_id
   where r.business_id = p_business_id and not r.hidden
   order by r.created_at desc, r.id
   limit least(greatest(coalesce(p_limit, 20), 1), 50) offset greatest(coalesce(p_offset, 0), 0)
$$;

create function review_summaries(p_business_ids uuid[]) returns table (business_id uuid, average numeric, reviews int)
language sql stable security definer set search_path = public as $$
  select r.business_id, round(avg(r.rating)::numeric, 1), count(*)::int
    from reviews r join businesses b on b.id = r.business_id and b.status = 'approved'
   where r.business_id = any(coalesce(p_business_ids[1:50], '{}')) and not r.hidden
   group by r.business_id
$$;

-- The business: every review, hidden ones marked (owner and linked staff read; only the owner replies).
create function owner_reviews(p_business_id uuid, p_limit int default 50, p_offset int default 0)
returns table (review_id uuid, rating int, body text, author text, service_name_ar text, service_name_en text,
               created_at timestamptz, reply text, replied_at timestamptz, hidden boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not (coalesce(is_business_owner(p_business_id), false) or coalesce(is_business_staff(p_business_id), false)) then
    raise exception 'APP:forbidden';
  end if;
  return query
  select r.id, r.rating, r.body, _first_name(p.full_name), s.name_ar, s.name_en,
         r.created_at, r.reply, r.replied_at, r.hidden
    from reviews r
    join bookings k on k.id = r.booking_id
    join services s on s.id = k.service_id
    left join profiles p on p.id = r.author_id
   where r.business_id = p_business_id
   order by r.created_at desc, r.id
   limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
end $$;

create function reply_to_review(p_review_id uuid, p_reply text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_business uuid;
  v_reply text := btrim(coalesce(p_reply, ''));
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  select business_id into v_business from reviews where id = p_review_id;
  if not found then raise exception 'APP:not_found'; end if;
  if not coalesce(is_business_owner(v_business), false) then raise exception 'APP:forbidden'; end if;
  if v_reply = '' then raise exception 'APP:invalid'; end if;
  if char_length(v_reply) > 500 then raise exception 'APP:too_long'; end if;
  update reviews set reply = v_reply, replied_at = now() where id = p_review_id;
end $$;

create function admin_reviews(p_hidden boolean default null, p_limit int default 50, p_offset int default 0)
returns table (review_id uuid, business_id uuid, business_name_ar text, business_name_en text, rating int, body text,
               author text, created_at timestamptz, reply text, hidden boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  return query
  select r.id, r.business_id, b.name_ar, b.name_en, r.rating, r.body, _first_name(p.full_name),
         r.created_at, r.reply, r.hidden
    from reviews r join businesses b on b.id = r.business_id left join profiles p on p.id = r.author_id
   where p_hidden is null or r.hidden = p_hidden
   order by r.created_at desc, r.id
   limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
end $$;

create function admin_set_review_hidden(p_review_id uuid, p_hidden boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  if p_hidden is null then raise exception 'APP:invalid'; end if;
  update reviews set hidden = p_hidden where id = p_review_id;
  if not found then raise exception 'APP:not_found'; end if;
end $$;

-- The review request: queued when a visit is marked completed, shown only while it is unreviewed.
create or replace function _notify_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
  v_staff uuid;
  v_person uuid := case when new.for_self then new.booked_by end; -- the person served, when they have the account
begin
  if new.source <> 'app' then return new; end if; -- walk-ins are at the counter already
  select owner_id into v_owner from businesses where id = new.business_id;
  select profile_id into v_staff from staff where id = new.staff_id;
  if v_staff = v_owner then v_staff := null; end if;

  if tg_op = 'INSERT' then
    if new.status <> 'confirmed' then return new; end if;
    perform _queue('booking_confirmed', 'push', new.booked_by, null, new.id, new.business_id, now());
    if new.for_self then
      perform _queue('booking_confirmed', 'sms', new.booked_by, new.person_phone, new.id, new.business_id, now());
    else
      perform _queue('guest_booked', 'sms', null, new.person_phone, new.id, new.business_id, now());
    end if;
    -- Not when the booking is barely more than a day away: it would arrive minutes after the confirmation.
    if new.starts_at > now() + interval '30 hours' then
      perform _queue('reminder_24h', 'push', new.booked_by, null, new.id, new.business_id, new.starts_at - interval '24 hours');
      perform _queue('reminder_24h', 'sms', v_person, new.person_phone, new.id, new.business_id, new.starts_at - interval '24 hours');
    end if;
    if new.starts_at - interval '2 hours' > now() then
      perform _queue('reminder_2h', 'push', new.booked_by, null, new.id, new.business_id, new.starts_at - interval '2 hours');
      perform _queue('reminder_2h', 'sms', v_person, new.person_phone, new.id, new.business_id, new.starts_at - interval '2 hours');
    end if;
    perform _queue('new_booking', 'push', v_owner, null, new.id, new.business_id, now());
    perform _queue('new_booking', 'push', v_staff, null, new.id, new.business_id, now());
  elsif new.status is distinct from old.status then
    if new.status = 'cancelled_by_business' then
      perform _queue('cancelled_by_business', 'push', new.booked_by, null, new.id, new.business_id, now());
      perform _queue('cancelled_by_business', 'sms', v_person, new.person_phone, new.id, new.business_id, now());
    elsif new.status = 'cancelled_by_customer' then
      perform _queue('cancelled_by_customer', 'push', v_owner, null, new.id, new.business_id, now());
      perform _queue('cancelled_by_customer', 'push', v_staff, null, new.id, new.business_id, now());
    elsif new.status = 'completed' then
      -- Ask the person who booked for a review once the visit has settled.
      perform _queue('review_request', 'push', new.booked_by, null, new.id, new.business_id, now() + interval '2 hours');
    end if;
  end if;
  return new;
exception when others then
  -- A notification must never undo the booking or the cancellation itself.
  raise warning 'notify_booking %: %', new.id, sqlerrm;
  return new;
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
begin
  select * into n from notifications where id = p_id;
  if not found then return; end if;
  if n.user_id is not null then select coalesce(p.locale, 'ar') into loc from profiles p where p.id = n.user_id; end if;
  loc := coalesce(loc, 'ar');
  en := loc = 'en';

  if n.booking_id is not null then
    select * into k from bookings where id = n.booking_id;
    if not found then return; end if;
    select * into b from businesses where id = k.business_id;
    select case when en and coalesce(s.name_en, '') <> '' then s.name_en else s.name_ar end into svc from services s where s.id = k.service_id;
    w := _notif_when(k.starts_at, loc, p_now);
  elsif n.business_id is not null then
    select * into b from businesses where id = n.business_id;
    if not found then return; end if;
  end if;
  biz := case when en and coalesce(b.name_en, '') <> '' then b.name_en else b.name_ar end;

  if n.kind = 'booking_confirmed' then
    if k.status <> 'confirmed' or k.starts_at <= p_now then return; end if;
    return query select
      case when en then 'Booking confirmed' else 'تم تأكيد حجزك' end,
      case when en then 'Booking confirmed: ' || svc || ' at ' || biz || ', ' || w || '.'
           else 'تم تأكيد حجزك: ' || svc || ' لدى ' || biz || '، ' || w || '.' end,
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
      case when en then coalesce(who || ' booked you: ', 'Booked for you: ') || svc || ' at ' || biz || ', ' || w || '.'
           else coalesce('حجز لك ' || who || ' موعدًا: ', 'حُجز لك موعد: ') || svc || ' لدى ' || biz || '، ' || w || '.' end,
      '/booking/' || k.id;
  elsif n.kind in ('reminder_24h', 'reminder_2h') then
    -- Only while the booking still stands, starts later, and has not been moved further away.
    if k.status <> 'confirmed' or k.starts_at <= p_now
       or k.starts_at > p_now + (case when n.kind = 'reminder_24h' then interval '26 hours' else interval '3 hours' end) then
      return;
    end if;
    return query select
      case when en then 'Appointment reminder' else 'تذكير بموعدك' end,
      case when en then 'Reminder: your appointment is ' || w || ' at ' || biz || ' (' || svc || ').'
           else 'تذكير: موعدك ' || w || ' لدى ' || biz || ' (' || svc || ').' end,
      '/booking/' || k.id;
  elsif n.kind = 'cancelled_by_business' then
    if k.status <> 'cancelled_by_business' then return; end if;
    return query select
      case when en then 'Booking cancelled' else 'أُلغي حجزك' end,
      case when en then biz || ' cancelled your booking ' || w || ' (' || svc || '). Sorry about that.'
           else 'أُلغي حجزك لدى ' || biz || ' ' || w || ' (' || svc || '). نعتذر عن ذلك.' end,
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
    if k.status <> 'completed' or exists (select 1 from reviews r where r.booking_id = k.id) then return; end if;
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
  end if;
end $$;

revoke all on function _first_name(text) from public, anon, authenticated;
revoke all on function submit_review(uuid, int, text) from public, anon, authenticated;
revoke all on function my_reviewable_bookings() from public, anon, authenticated;
revoke all on function business_reviews(uuid, int, int) from public, anon, authenticated;
revoke all on function review_summaries(uuid[]) from public, anon, authenticated;
revoke all on function owner_reviews(uuid, int, int) from public, anon, authenticated;
revoke all on function reply_to_review(uuid, text) from public, anon, authenticated;
revoke all on function admin_reviews(boolean, int, int) from public, anon, authenticated;
revoke all on function admin_set_review_hidden(uuid, boolean) from public, anon, authenticated;
grant execute on function submit_review(uuid, int, text) to anon, authenticated;
grant execute on function my_reviewable_bookings() to anon, authenticated;
grant execute on function business_reviews(uuid, int, int) to anon, authenticated;
grant execute on function review_summaries(uuid[]) to anon, authenticated;
grant execute on function owner_reviews(uuid, int, int) to anon, authenticated;
grant execute on function reply_to_review(uuid, text) to anon, authenticated;
grant execute on function admin_reviews(boolean, int, int) to anon, authenticated;
grant execute on function admin_set_review_hidden(uuid, boolean) to anon, authenticated;
