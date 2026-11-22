-- Notifications (Plan 4b, spec §8.9). Changes write rows to an outbox; dispatch_notifications() renders each due row in
-- the recipient's language from fresh data, sends push through the Expo push service (pg_net) and records SMS until a
-- Saudi SMS provider exists; collect_push_results() reads Expo's replies. Clients can read none of it.

create table push_tokens (
  token text primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null default now()
);
create index push_tokens_user on push_tokens (user_id);

create type notification_kind as enum (
  'booking_confirmed', 'guest_booked', 'reminder_24h', 'reminder_2h', 'cancelled_by_business',
  'new_booking', 'cancelled_by_customer', 'daily_agenda', 'business_approved', 'business_rejected', 'business_suspended'
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  kind notification_kind not null,
  channel text not null check (channel in ('push', 'sms')),
  user_id uuid references profiles(id) on delete cascade,
  phone text,
  booking_id uuid references bookings(id) on delete cascade,
  business_id uuid references businesses(id) on delete cascade,
  data jsonb not null default '{}',
  send_after timestamptz not null default now(),
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'recorded', 'skipped', 'failed')),
  attempts int not null default 0,
  body text,
  last_error text,
  push_request bigint,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index notifications_due on notifications (status, send_after);
create index notifications_booking on notifications (booking_id);

-- Which Expo message (by position in the request) went to which token for which notification.
create table push_messages (
  request_id bigint not null,
  idx int not null,
  notification_id uuid not null references notifications(id) on delete cascade,
  token text not null,
  primary key (request_id, idx)
);

-- Server-only tables: no client privileges at all, and RLS on with no policies as a second lock.
revoke all on push_tokens, notifications, push_messages from anon, authenticated;
alter table push_tokens enable row level security;
alter table notifications enable row level security;
alter table push_messages enable row level security;

-- Device tokens --------------------------------------------------------------------------------------------------

create function register_push_token(p_token text, p_platform text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[^]]{8,}\]$' or p_platform is null or p_platform not in ('ios', 'android') then
    raise exception 'APP:invalid';
  end if;
  insert into push_tokens (token, user_id, platform, updated_at) values (p_token, auth.uid(), p_platform, now())
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
  -- Keep the ten most recent devices per person (Expo takes at most 100 messages per request).
  delete from push_tokens
   where user_id = auth.uid()
     and token not in (select t.token from push_tokens t where t.user_id = auth.uid() order by t.updated_at desc, t.token desc limit 10);
end $$;

-- Signed in: only one's own token. Signed out (a session that expired before sign-out), whoever holds the token —
-- the device itself — may remove it, so the device stops receiving the previous person's notifications.
create function unregister_push_token(p_token text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from push_tokens where token = p_token and (auth.uid() is null or user_id = auth.uid());
end $$;

-- Queueing -------------------------------------------------------------------------------------------------------

-- A booking message is queued once per recipient and channel; business messages every time.
create function _queue(p_kind notification_kind, p_channel text, p_user uuid, p_phone text, p_booking uuid, p_business uuid,
                       p_after timestamptz, p_data jsonb default '{}') returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_channel = 'push' and p_user is null then return; end if;
  if p_channel = 'sms' and coalesce(p_phone, '') = '' then return; end if;
  insert into notifications (kind, channel, user_id, phone, booking_id, business_id, send_after, data)
  select p_kind, p_channel, p_user, p_phone, p_booking, p_business, p_after, p_data
   where p_booking is null or not exists (
     select 1 from notifications x
      where x.kind = p_kind and x.channel = p_channel and x.booking_id = p_booking
        and x.user_id is not distinct from p_user and x.phone is not distinct from p_phone);
end $$;

create function _notify_booking() returns trigger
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
    if new.starts_at - interval '24 hours' > now() then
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
    end if;
  end if;
  return new;
exception when others then
  -- A notification must never undo the booking or the cancellation itself.
  raise warning 'notify_booking %: %', new.id, sqlerrm;
  return new;
end $$;
create trigger notify_booking after insert or update of status on bookings
  for each row execute function _notify_booking();

create function _notify_business_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and new.status in ('approved', 'rejected', 'suspended') then
    perform _queue(('business_' || new.status)::notification_kind, 'push', new.owner_id, null, null, new.id, now(),
                   jsonb_build_object('note', new.status_note));
  end if;
  return new;
exception when others then
  -- A notification must never undo the admin's decision.
  raise warning 'notify_business_status %: %', new.id, sqlerrm;
  return new;
end $$;
create trigger notify_business_status after update of status on businesses
  for each row execute function _notify_business_status();

-- One push per person (the owner, or a linked staff member for their own bookings) with bookings that Riyadh day.
create function enqueue_daily_agenda(p_day date) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  with per_person as (
    select b.owner_id as uid, b.id as bid, count(*)::int as n
      from bookings k join businesses b on b.id = k.business_id
     where k.status = 'confirmed' and b.status = 'approved' and (k.starts_at at time zone 'Asia/Riyadh')::date = p_day
     group by b.owner_id, b.id
    union all
    select s.profile_id, b.id, count(*)::int
      from bookings k join staff s on s.id = k.staff_id join businesses b on b.id = k.business_id
     where k.status = 'confirmed' and b.status = 'approved' and s.profile_id is not null and s.profile_id <> b.owner_id
       and (k.starts_at at time zone 'Asia/Riyadh')::date = p_day
     group by s.profile_id, b.id
  ), ins as (
    insert into notifications (kind, channel, user_id, business_id, data)
    select 'daily_agenda', 'push', p.uid, p.bid, jsonb_build_object('day', p_day, 'count', p.n)
      from per_person p
     where not exists (select 1 from notifications x
                        where x.kind = 'daily_agenda' and x.user_id = p.uid and x.business_id = p.bid and x.data ->> 'day' = p_day::text)
    returning 1
  )
  select count(*)::int into v from ins;
  return v;
end $$;

-- Text -----------------------------------------------------------------------------------------------------------

-- "اليوم ٤:٠٠ م" / "غدًا ١٠:٠٠ ص" / "الخميس ٩:٠٠ ص" / "الأحد ٦ ديسمبر ٩:٠٠ ص" (a week or more away); English alike.
create function _notif_when(p_at timestamptz, p_locale text, p_now timestamptz) returns text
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
  t := (((h + 11) % 12) + 1)::text || ':' || lpad(m::text, 2, '0') || ' '
       || case when en then case when h < 12 then 'AM' else 'PM' end else case when h < 12 then 'ص' else 'م' end end;
  if en then return day_part || ' ' || t; end if;
  return translate(day_part || ' ' || t, '0123456789', '٠١٢٣٤٥٦٧٨٩');
end $$;

create function _ar_appointments(n int) returns text
language sql immutable as $$
  select translate(case when n = 1 then 'موعد واحد' when n = 2 then 'موعدان'
                        when n between 3 and 10 then n || ' مواعيد' else n || ' موعدًا' end,
                   '0123456789', '٠١٢٣٤٥٦٧٨٩')
$$;

-- The message for one outbox row, from current data; no row when it is no longer true (skip it).
create function _notif_text(p_id uuid, p_now timestamptz) returns table (title text, body text, open text)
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
    select nullif(btrim(p.full_name), '') into who from profiles p where p.id = k.booked_by;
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
  elsif n.kind = 'daily_agenda' then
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

-- Sending --------------------------------------------------------------------------------------------------------

-- The only places that talk to the network (pg_net on the live project); tests replace them.
create function _http_post(p_url text, p_body jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
begin
  return net.http_post(url := p_url, body := p_body,
                       headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb,
                       timeout_milliseconds := 10000);
end $$;

create function _http_response(p_id bigint) returns table (status_code int, body jsonb)
language plpgsql security definer set search_path = public as $$
begin
  return query
  select r.status_code, case when coalesce(r.content, '') = '' then null else r.content::jsonb end
    from net._http_response r where r.id = p_id;
exception when others then
  return; -- not there yet, or not JSON
end $$;

create function dispatch_notifications(p_limit int default 100) returns int
language plpgsql security definer set search_path = public as $$
declare
  r notifications%rowtype;
  t record;
  tokens text[];
  msgs jsonb;
  extra jsonb;
  req bigint;
  handled int := 0;
begin
  for r in
    update notifications set status = 'sending', attempts = attempts + 1, claimed_at = now()
     where id in (select x.id from notifications x where x.status = 'queued' and x.send_after <= now()
                   order by x.send_after, x.created_at limit p_limit for update skip locked)
    returning *
  loop
    handled := handled + 1;
    begin
      select * into t from _notif_text(r.id, now());
      if not found or t.body is null then
        update notifications set status = 'skipped', last_error = 'not_current' where id = r.id;
        continue;
      end if;
      if r.channel = 'sms' then
        -- No SMS provider yet (spec §13): keep the text so it can be checked, and send nothing.
        update notifications set status = 'recorded', body = t.body, sent_at = now() where id = r.id;
        continue;
      end if;
      tokens := array(select p.token from push_tokens p where p.user_id = r.user_id order by p.updated_at desc limit 100);
      if cardinality(tokens) = 0 then
        update notifications set status = 'skipped', last_error = 'no_token', body = t.body where id = r.id;
        continue;
      end if;
      -- Business messages say which business, so the app can switch to it before opening the screen.
      extra := case when r.kind in ('new_booking', 'cancelled_by_customer', 'daily_agenda') and r.business_id is not null
                    then jsonb_build_object('business', r.business_id) else '{}'::jsonb end;
      select jsonb_agg(jsonb_build_object('to', tok, 'title', t.title, 'body', t.body, 'sound', 'default',
                                          'data', jsonb_build_object('open', t.open) || extra) order by o)
        into msgs from unnest(tokens) with ordinality as u(tok, o);
      -- One request per notification: a request Expo refuses then fails only this notification.
      req := _http_post('https://exp.host/--/api/v2/push/send', msgs);
      insert into push_messages (request_id, idx, notification_id, token)
      select req, (o - 1)::int, r.id, tok from unnest(tokens) with ordinality as u(tok, o);
      update notifications set push_request = req, body = t.body where id = r.id;
    exception when others then
      -- One broken row must not stop every other notification, every minute.
      update notifications set status = 'failed', last_error = left(sqlerrm, 200) where id = r.id;
    end;
  end loop;
  return handled;
end $$;

-- A request that failed as a whole: try again in five minutes, three attempts in all.
create function _retry_push(p_req bigint, p_error text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update notifications
     set status = case when attempts < 3 then 'queued' else 'failed' end,
         send_after = case when attempts < 3 then now() + interval '5 minutes' else send_after end,
         push_request = null, last_error = p_error
   where push_request = p_req and status = 'sending';
end $$;

create function collect_push_results() returns int
language plpgsql security definer set search_path = public as $$
declare
  q record;
  resp record;
  handled int := 0;
begin
  for q in select n.push_request as req, min(n.claimed_at) as claimed
             from notifications n where n.status = 'sending' and n.push_request is not null group by n.push_request loop
    select * into resp from _http_response(q.req);
    if not found or resp.status_code is null then
      if q.claimed < now() - interval '10 minutes' then perform _retry_push(q.req, 'no_response'); end if;
      continue;
    end if;
    handled := handled + 1;
    if resp.status_code = 400 and resp.body -> 'errors' -> 0 ->> 'code' = 'PUSH_TOO_MANY_EXPERIENCE_IDS' then
      -- Tokens from more than one Expo project: retrying cannot help; drop them (the app registers again).
      delete from push_tokens where token in (select pm.token from push_messages pm where pm.request_id = q.req);
      update notifications set status = 'failed', last_error = 'PUSH_TOO_MANY_EXPERIENCE_IDS', sent_at = now()
       where push_request = q.req and status = 'sending';
      continue;
    end if;
    if resp.status_code <> 200 or resp.body is null or jsonb_typeof(resp.body -> 'data') is distinct from 'array' then
      perform _retry_push(q.req, 'http_' || resp.status_code);
      continue;
    end if;
    delete from push_tokens where token in (
      select pm.token from push_messages pm
       where pm.request_id = q.req and resp.body -> 'data' -> pm.idx -> 'details' ->> 'error' = 'DeviceNotRegistered');
    update notifications n
       set status = case when exists (select 1 from push_messages pm where pm.request_id = q.req and pm.notification_id = n.id
                                        and resp.body -> 'data' -> pm.idx ->> 'status' = 'ok') then 'sent' else 'failed' end,
           sent_at = now(),
           last_error = (select string_agg(distinct coalesce(resp.body -> 'data' -> pm.idx -> 'details' ->> 'error',
                                                             resp.body -> 'data' -> pm.idx ->> 'message', 'unknown'), ', ')
                           from push_messages pm
                          where pm.request_id = q.req and pm.notification_id = n.id
                            and coalesce(resp.body -> 'data' -> pm.idx ->> 'status', 'error') <> 'ok')
     where n.push_request = q.req and n.status = 'sending';
  end loop;
  return handled;
end $$;

-- Grants: two client functions (anon only to receive APP:auth_required); everything else is server-only.
revoke all on function register_push_token(text, text) from public, anon, authenticated;
revoke all on function unregister_push_token(text) from public, anon, authenticated;
grant execute on function register_push_token(text, text) to anon, authenticated;
grant execute on function unregister_push_token(text) to anon, authenticated;
revoke all on function _queue(notification_kind, text, uuid, text, uuid, uuid, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function enqueue_daily_agenda(date) from public, anon, authenticated;
revoke all on function _notif_when(timestamptz, text, timestamptz) from public, anon, authenticated;
revoke all on function _ar_appointments(int) from public, anon, authenticated;
revoke all on function _notif_text(uuid, timestamptz) from public, anon, authenticated;
revoke all on function _http_post(text, jsonb) from public, anon, authenticated;
revoke all on function _http_response(bigint) from public, anon, authenticated;
revoke all on function dispatch_notifications(int) from public, anon, authenticated;
revoke all on function _retry_push(bigint, text) from public, anon, authenticated;
revoke all on function collect_push_results() from public, anon, authenticated;
