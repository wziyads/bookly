-- Plan 55: reporting reviews, and a say over one's own (Apple guideline 1.2 for reviews and the businesses' replies).
--
--  1. Tables, closed to clients like reviews: review_reports (who reported which review and why, open until handled),
--     review_blocks (authors stopped from reviewing), review_words (the filter's list, already normalised by _ar_norm).
--  2. A word filter, _review_text_ok, used by submit_review (0052) and reply_to_review (0031): bad_words, nothing saved.
--     reviews.reply_locked: a reply the admins removed cannot be written again (reply_locked).
--  3. report_review: a signed-in person who can see the review reports it (its author only for the business's reply); one
--     report each, twenty a day at most; the first open report on a review tells each admin once (new kind review_reported,
--     as business_pending in 0053).
--  4. my_review and delete_my_review: an author reads and removes their own review (not a hidden one: deleting it and writing
--     it again would undo the admin's decision). The visit can be reviewed again while its 30 days last.
--  5. The admins: admin_reviews gains p_reported and reports, reasons, author_blocked (dropped and created: its result
--     grows); admin_set_review_hidden also handles the open reports; admin_keep_review, admin_remove_reply,
--     admin_set_reviewer_blocked.
--  6. A blocked author: my_reviewable_bookings lists nothing, submit_review raises not_reviewable, _notif_text renders no
--     review_request.
--
-- The kind is added and then used only inside plpgsql bodies, which are not checked until they run (after this migration's
-- transaction has committed), as in 0053. _notif_text is 0062's with the review_reported branch and the block check added.
-- delete_my_account (0066) needs no change: reviews go with their author (0031), a report keeps its review and loses its
-- reporter (set null), a block goes with the profile.
set lock_timeout = '5s';

alter type notification_kind add value if not exists 'review_reported';

-- ---------------------------------------------------------------- tables
create table review_reports (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references reviews(id) on delete cascade,
  reporter_id uuid references profiles(id) on delete set null,
  reason text not null check (reason in ('offensive', 'false_info', 'private_info', 'other')),
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  unique (review_id, reporter_id)
);
create index review_reports_open on review_reports (review_id) where handled_at is null;
create index review_reports_reporter on review_reports (reporter_id, created_at);
create table review_blocks (
  profile_id uuid primary key references profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
-- A word or two together, in the form _ar_norm gives (a later insert: insert into review_words values (_ar_norm('...'))).
create table review_words (
  word text primary key check (word <> '' and word = _ar_norm(word) and word ~ '^[a-z0-9ء-يٱ-ۓ]+( [a-z0-9ء-يٱ-ۓ]+)?$')
);
alter table reviews add column reply_locked boolean not null default false;
revoke all on review_reports, review_blocks, review_words from anon, authenticated;
alter table review_reports enable row level security;
alter table review_blocks enable row level security;
alter table review_words enable row level security;

-- Plain insults and obscenities. Left out on purpose, for an ordinary use in a salon, a vet clinic or a hall: كلب, حمار and other
-- animals, body parts, وسخ and dirty, and also bitch, shit, ass, dick, خرا, قذر, قواد, شاذ.
insert into review_words (word)
select _ar_norm(w) from unnest(array[
  'شرموطة', 'شرموط', 'شراميط', 'عاهرة', 'عاهرات', 'قحبة', 'قحاب', 'منيوك', 'منيوكة', 'متناك', 'متناكة', 'ينيك', 'عرص', 'معرص',
  'معرصين', 'ديوث', 'كسمك', 'كسختك', 'كس امك', 'كس اختك', 'لقيط', 'خول', 'لوطي',
  'fuck', 'fucks', 'fucking', 'fuckin', 'fucked', 'fucker', 'fuckers', 'motherfucker', 'motherfuckers', 'motherfucking',
  'bastard', 'bastards', 'asshole', 'assholes', 'cunt', 'cunts', 'slut', 'sluts', 'whore', 'whores', 'retard', 'retarded',
  'wanker', 'wankers', 'twat', 'faggot', 'faggots', 'nigger', 'niggers']) w;

-- ---------------------------------------------------------------- the filter
-- Whole words only (two together for a pair in the list), after _ar_norm, also with و, ال, يا or وال attached in front; invisible
-- joiners and direction marks are dropped first, and the Persian ی and ک count as ي and ك. A word inside another never matches.
create function _review_text_ok(p text) returns boolean
language sql stable security definer set search_path = public as $$
  with words as (
    select t.w, lead(t.w) over (order by t.n) as next
      from regexp_split_to_table(
             translate(regexp_replace(_ar_norm(p), E'[​-‏‪-‮⁠﻿]', '', 'g'), E'یک', E'يك'),
             '[^a-z0-9ء-يٱ-ۓ]+') with ordinality t(w, n)
     where t.w <> '')
  select not exists (
    select 1
      from words
      cross join lateral (values (words.w), (words.w || ' ' || words.next)) c(said)
      cross join (values (''), ('و'), ('ال'), ('يا'), ('وال')) x(pre)
     where left(c.said, length(x.pre)) = x.pre
       and substr(c.said, length(x.pre) + 1) in (select word from review_words))
$$;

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
  if not _review_text_ok(v_body) then raise exception 'APP:bad_words'; end if;
  -- One author at a time against a block: a review being written lands before the block (which then hides it) or is refused.
  perform pg_advisory_xact_lock(hashtextextended('review_author:' || auth.uid()::text, 0));
  if exists (select 1 from review_blocks where profile_id = auth.uid()) then raise exception 'APP:not_reviewable'; end if;
  select * into k from bookings
   where id = p_booking_id and booked_by = auth.uid() and status = 'completed' and ends_at >= now() - interval '30 days'
     and not exists (select 1 from services s where s.id = bookings.service_id and s.kind = 'site_visit')
     and exists (select 1 from businesses b where b.id = bookings.business_id and b.status = 'approved');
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

create or replace function reply_to_review(p_review_id uuid, p_reply text) returns void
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
  if not _review_text_ok(v_reply) then raise exception 'APP:bad_words'; end if;
  -- An admin removing the reply at the same moment is seen here, once their change is in.
  update reviews set reply = v_reply, replied_at = now() where id = p_review_id and not reply_locked;
  if not found then raise exception 'APP:reply_locked'; end if;
end $$;

create or replace function my_reviewable_bookings() returns setof uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  return query
  select k.id from bookings k
   where k.booked_by = auth.uid() and k.status = 'completed' and k.ends_at >= now() - interval '30 days'
     and not exists (select 1 from review_blocks bl where bl.profile_id = auth.uid())
     and not exists (select 1 from services s where s.id = k.service_id and s.kind = 'site_visit')
     and exists (select 1 from businesses b where b.id = k.business_id and b.status = 'approved')
     and not exists (select 1 from reviews r join bookings g on g.id = r.booking_id
                      where g.id = k.id or g.group_id = k.group_id)
     -- a group once: the row of its first person who can still be reviewed
     and not exists (select 1 from bookings g
                      where g.group_id = k.group_id and g.booked_by = k.booked_by and g.status = 'completed'
                        and g.ends_at >= now() - interval '30 days' and (g.starts_at, g.id) < (k.starts_at, k.id))
     and not coalesce(is_business_owner(k.business_id), false) and not coalesce(is_business_staff(k.business_id), false);
end $$;

-- ---------------------------------------------------------------- reporting
create function report_review(p_review_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  r reviews%rowtype;
  v_first boolean;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  if p_reason is null or p_reason not in ('offensive', 'false_info', 'private_info', 'other') then raise exception 'APP:invalid'; end if;
  -- Locked: two first reports at once tell the admins once, not twice.
  select * into r from reviews where id = p_review_id for update;
  -- A customer sees a review that is not hidden, of an approved business; the business's owner and staff see all of theirs.
  if not found
     or not ((not r.hidden and exists (select 1 from businesses b where b.id = r.business_id and b.status = 'approved'))
             or coalesce(is_business_owner(r.business_id), false) or coalesce(is_business_staff(r.business_id), false)) then
    raise exception 'APP:not_found';
  end if;
  -- The author has no report against their own words, but the business's reply may be the insult.
  if r.author_id = v_uid and r.reply is null then raise exception 'APP:forbidden'; end if;
  -- One person at a time for the daily count.
  perform pg_advisory_xact_lock(hashtextextended('review_report:' || v_uid::text, 0));
  if exists (select 1 from review_reports where review_id = r.id and reporter_id = v_uid) then return; end if; -- also once handled
  if (select count(*) from review_reports where reporter_id = v_uid and created_at > now() - interval '24 hours') >= 20 then
    raise exception 'APP:too_many_reports';
  end if;
  v_first := not exists (select 1 from review_reports where review_id = r.id and handled_at is null);
  insert into review_reports (review_id, reporter_id, reason) values (r.id, v_uid, p_reason);
  if v_first then
    begin
      perform _queue('review_reported', 'push', p.id, null, null, r.business_id, now(), jsonb_build_object('review_id', r.id))
         from profiles p
        where p.is_admin and p.id <> v_uid;
    exception when others then
      -- A notification must never undo the report.
      raise warning 'report_review %: %', r.id, sqlerrm;
    end;
  end if;
end $$;

-- ---------------------------------------------------------------- one's own review
create function my_review(p_booking_id uuid)
returns table (review_id uuid, rating int, body text, created_at timestamptz, reply text, replied_at timestamptz, hidden boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  -- A group has one review, on any of its people's rows.
  return query
  select r.id, r.rating, r.body, r.created_at, r.reply, r.replied_at, r.hidden
    from bookings k
    join bookings g on g.id = k.id or (k.group_id is not null and g.group_id = k.group_id)
    join reviews r on r.booking_id = g.id
   where k.id = p_booking_id and k.booked_by = auth.uid() and r.author_id = auth.uid()
   limit 1;
end $$;

create function delete_my_review(p_review_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r reviews%rowtype;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  -- Locked, so an admin hiding it at the same moment is seen below.
  select * into r from reviews where id = p_review_id and author_id = auth.uid() for update;
  if not found then raise exception 'APP:not_found'; end if;
  if r.hidden then raise exception 'APP:forbidden'; end if;
  delete from reviews where id = r.id; -- its reports go with it
end $$;

-- ---------------------------------------------------------------- the admins
drop function admin_reviews(boolean, int, int);
create function admin_reviews(p_hidden boolean default null, p_limit int default 50, p_offset int default 0,
                              p_reported boolean default false)
returns table (review_id uuid, business_id uuid, business_name_ar text, business_name_en text, rating int, body text,
               author text, created_at timestamptz, reply text, hidden boolean, service_name_ar text, service_name_en text,
               reports int, reasons text[], author_blocked boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  return query
  select r.id, r.business_id, b.name_ar, b.name_en, r.rating, r.body, _first_name(p.full_name),
         r.created_at, r.reply, r.hidden, s.name_ar, s.name_en,
         o.n, coalesce(o.reasons, '{}'), exists (select 1 from review_blocks bl where bl.profile_id = r.author_id)
    from reviews r join businesses b on b.id = r.business_id left join profiles p on p.id = r.author_id
    left join bookings k on k.id = r.booking_id left join services s on s.id = k.service_id
    cross join lateral (select count(*)::int n, array_agg(distinct q.reason order by q.reason) reasons, min(q.created_at) first_at
                          from review_reports q where q.review_id = r.id and q.handled_at is null) o
   where (p_hidden is null or r.hidden = p_hidden)
     and (not coalesce(p_reported, false) or o.n > 0)
   order by case when coalesce(p_reported, false) then o.first_at end, r.created_at desc, r.id
   limit least(greatest(coalesce(p_limit, 50), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
end $$;

create or replace function admin_set_review_hidden(p_review_id uuid, p_hidden boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  if p_hidden is null then raise exception 'APP:invalid'; end if;
  update reviews set hidden = p_hidden where id = p_review_id;
  if not found then raise exception 'APP:not_found'; end if;
  update review_reports set handled_at = now() where review_id = p_review_id and handled_at is null;
end $$;

create function admin_keep_review(p_review_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  if not exists (select 1 from reviews where id = p_review_id) then raise exception 'APP:not_found'; end if;
  update review_reports set handled_at = now() where review_id = p_review_id and handled_at is null;
end $$;

-- A business's insult in its reply should not cost the customer their review: only the reply goes, and it cannot be written again
-- (it would show at once, with no open report left to tell anyone).
create function admin_remove_reply(p_review_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  update reviews set reply = null, replied_at = null, reply_locked = true where id = p_review_id;
  if not found then raise exception 'APP:not_found'; end if;
  update review_reports set handled_at = now() where review_id = p_review_id and handled_at is null;
end $$;

-- It takes the review, not the person, so the app never holds an author's id.
create function admin_set_reviewer_blocked(p_review_id uuid, p_blocked boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_author uuid;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  if p_blocked is null then raise exception 'APP:invalid'; end if;
  select author_id into v_author from reviews where id = p_review_id;
  if not found then raise exception 'APP:not_found'; end if;
  -- Against submit_review for the same author: a review being written lands before this and is hidden, or is refused.
  perform pg_advisory_xact_lock(hashtextextended('review_author:' || v_author::text, 0));
  if p_blocked then
    insert into review_blocks (profile_id) values (v_author) on conflict do nothing;
    update reviews set hidden = true where author_id = v_author;
    update review_reports set handled_at = now()
     where handled_at is null and review_id in (select id from reviews where author_id = v_author);
  else
    delete from review_blocks where profile_id = v_author; -- shows nothing again by itself
  end if;
end $$;

-- ---------------------------------------------------------------- the push text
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
-- The new client functions are for a signed-in person only; the internal ones get no grant. The replaced ones keep theirs
-- (create or replace); admin_reviews was dropped and created, so 0064's state is put back: signed-in only.
revoke all on function _review_text_ok(text) from public, anon, authenticated;
revoke all on function report_review(uuid, text) from public, anon, authenticated;
revoke all on function my_review(uuid) from public, anon, authenticated;
revoke all on function delete_my_review(uuid) from public, anon, authenticated;
revoke all on function admin_reviews(boolean, int, int, boolean) from public, anon, authenticated;
revoke all on function admin_keep_review(uuid) from public, anon, authenticated;
revoke all on function admin_remove_reply(uuid) from public, anon, authenticated;
revoke all on function admin_set_reviewer_blocked(uuid, boolean) from public, anon, authenticated;
grant execute on function report_review(uuid, text) to authenticated;
grant execute on function my_review(uuid) to authenticated;
grant execute on function delete_my_review(uuid) to authenticated;
grant execute on function admin_reviews(boolean, int, int, boolean) to authenticated;
grant execute on function admin_keep_review(uuid) to authenticated;
grant execute on function admin_remove_reply(uuid) to authenticated;
grant execute on function admin_set_reviewer_blocked(uuid, boolean) to authenticated;
