-- Plan 14 (wave 2b): pet records and "due" reminders (spec §8.6 pet clinics, §8.9 "vaccine due", §3 anti-goal 4; pet
-- health records are sensitive). Vaccines, check-ups and treatments in a table closed to clients, read and written only
-- through the functions below:
--   the pet's owner sees every record of their pet, adds older ones (labelled "added by owner"), edits their own, and
--     deletes any record of their pet;
--   a clinic (its owner or active staff) sees every record of a pet it has a booking for (past or upcoming, whatever
--     its state) unless that booking was cancelled before its visit, and always the records it created; it adds a record
--     after a visit (a completed booking, or a confirmed one from its day on) and corrects its own within 7 days.
-- A daily job at 09:00 Riyadh queues a push and an SMS to the owner 7 days before a record's next due date and on the
-- day, through the notifications outbox (at most 10 pushes and 3 SMS per owner a day; the SMS names the kind and the pet,
-- never the record's free text); the text is rendered at send time from current data, so a record changed or replaced
-- since is skipped, and a deleted record or pet takes its queued reminders with it. At most 200 records per pet.
--
-- One function is redefined: _notif_text (0034), its latest text with only the two pet reminder kinds added.
-- Account deletion needs no change: delete_my_account (0037) deletes the person's pets, and their records go with them.

-- ---------------------------------------------------------------- records
-- business_id: the clinic that added the record; null for a record the owner added. A clinic with records always has
-- bookings (it needs one to add a record), and bookings already keep a business from being deleted, so a clinic's
-- record can never lose its clinic and pass for the owner's.
create table pet_records (
  id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references pets(id) on delete cascade,
  kind text not null check (kind in ('vaccine', 'checkup', 'treatment')),
  name text not null check (char_length(name) between 1 and 80),
  given_on date not null,
  next_due date check (next_due > given_on),
  note text not null default '' check (char_length(note) <= 300),
  business_id uuid references businesses(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index pet_records_pet_idx on pet_records (pet_id, given_on desc);
create index pet_records_business_idx on pet_records (business_id) where business_id is not null;
create index pet_records_due_idx on pet_records (next_due) where next_due is not null;
-- Closed to clients: no privileges, and RLS on with no policies as a second lock (as notifications, packages, reviews).
revoke all on pet_records from anon, authenticated;
alter table pet_records enable row level security;

-- A known kind (invalid), name and note trimmed (name_required; too_long over 80 and 300), no control or direction
-- override characters (invalid; a note keeps its line breaks: the name is shown in notifications and lists), given on a
-- day that is not in the future in Riyadh (invalid), next due after it when set (invalid); at most 200 records per pet
-- (too_many_records, counted with the pet locked so two saves cannot both take the last place).
create function _guard_pet_record() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind is null or new.kind not in ('vaccine', 'checkup', 'treatment') then raise exception 'APP:invalid'; end if;
  new.name := btrim(coalesce(new.name, ''));
  if new.name = '' then raise exception 'APP:name_required'; end if;
  new.note := btrim(coalesce(new.note, ''));
  if char_length(new.name) > 80 or char_length(new.note) > 300 then raise exception 'APP:too_long'; end if;
  if new.name ~ '[\x01-\x1f\x7f-\x9f‪-‮⁦-⁩]'
     or new.note ~ '[\x01-\x09\x0b\x0c\x0e-\x1f\x7f-\x9f‪-‮⁦-⁩]' then
    raise exception 'APP:invalid';
  end if;
  if new.given_on is null or new.given_on > (now() at time zone 'Asia/Riyadh')::date then raise exception 'APP:invalid'; end if;
  if new.next_due <= new.given_on then raise exception 'APP:invalid'; end if;
  if tg_op = 'INSERT' then
    perform 1 from pets where id = new.pet_id for update;
    if (select count(*) from pet_records where pet_id = new.pet_id) >= 200 then raise exception 'APP:too_many_records'; end if;
  end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
create trigger guard_pet_record before insert or update on pet_records
  for each row execute function _guard_pet_record();

-- A record is replaced by a later one of the same kind and name for the same pet (the vaccine given again): its due
-- date is no longer due. "Later" is by the day given, then by entry, so of two entries for one shot only the later counts.
create function _pet_record_superseded(p_id uuid) returns boolean
language sql stable set search_path = public as $$
  select exists (
    select 1 from pet_records r
      join pet_records x on x.pet_id = r.pet_id and x.kind = r.kind and lower(x.name) = lower(r.name) and x.id <> r.id
     where r.id = p_id
       and (x.given_on, x.created_at, x.id) > (r.given_on, r.created_at, r.id))
$$;

-- ---------------------------------------------------------------- the owner
-- Every record of one of the caller's pets (not_your_pet, also for an unknown pet), newest first, with the clinic's name
-- on a clinic's record. editable: the owner's own records.
create function my_pet_records(p_pet_id uuid)
returns table (id uuid, pet_id uuid, kind text, name text, given_on date, next_due date, note text, added_by_owner boolean,
               business_id uuid, clinic_name_ar text, clinic_name_en text, editable boolean,
               created_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not exists (select 1 from pets p where p.id = p_pet_id and p.owner_id = auth.uid()) then
    raise exception 'APP:not_your_pet';
  end if;
  return query
  select r.id, r.pet_id, r.kind, r.name, r.given_on, r.next_due, r.note, r.business_id is null, r.business_id,
         b.name_ar, b.name_en, r.business_id is null, r.created_at, r.updated_at
    from pet_records r
    left join businesses b on b.id = r.business_id
   where r.pet_id = p_pet_id
   order by r.given_on desc, r.created_at desc, r.id;
end $$;

-- Adds an owner's record to one of the caller's pets (not_your_pet), or with p_id edits one of the owner's records of
-- that pet (not_found; a clinic's record is the clinic's: forbidden). Returns the record's id.
create function save_pet_record(p_pet_id uuid, p_kind text, p_name text, p_given_on date, p_next_due date default null,
                                p_note text default '', p_id uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  r pet_records%rowtype;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not exists (select 1 from pets p where p.id = p_pet_id and p.owner_id = auth.uid()) then
    raise exception 'APP:not_your_pet';
  end if;
  if p_id is null then
    insert into pet_records (pet_id, kind, name, given_on, next_due, note)
    values (p_pet_id, p_kind, p_name, p_given_on, p_next_due, p_note)
    returning id into v_id;
    return v_id;
  end if;
  select * into r from pet_records where id = p_id and pet_id = p_pet_id for update;
  if not found then raise exception 'APP:not_found'; end if;
  if r.business_id is not null then raise exception 'APP:forbidden'; end if;
  update pet_records set kind = p_kind, name = p_name, given_on = p_given_on, next_due = p_next_due, note = p_note
   where id = p_id;
  return p_id;
end $$;

-- Any record of one of the caller's pets, a clinic's included (spec: the owner can delete all of their pet's data).
-- Anything else, a clinic's own record included, is not_found.
create function delete_pet_record(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  delete from pet_records r using pets p
   where r.id = p_id and p.id = r.pet_id and p.owner_id = auth.uid();
  if not found then raise exception 'APP:not_found'; end if;
end $$;

-- ---------------------------------------------------------------- clinics
-- For the clinic's owner and its active staff (forbidden): every record of the pet while the clinic has a booking for it
-- that was not cancelled before its visit (past or upcoming, any other state; a cancellation without a time counts as
-- before), and always the records the clinic created; nothing else, for an unknown pet too. editable: the clinic's own
-- records younger than 7 days.
create function clinic_pet_records(p_business_id uuid, p_pet_id uuid)
returns table (id uuid, pet_id uuid, kind text, name text, given_on date, next_due date, note text, added_by_owner boolean,
               business_id uuid, clinic_name_ar text, clinic_name_en text, editable boolean,
               created_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  v_all boolean;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not (coalesce(is_business_owner(p_business_id), false) or coalesce(is_business_staff(p_business_id), false)) then
    raise exception 'APP:forbidden';
  end if;
  v_all := exists (
    select 1 from bookings k
     where k.business_id = p_business_id and k.pet_id = p_pet_id
       and not (k.status in ('cancelled_by_customer', 'cancelled_by_business') and coalesce(k.cancelled_at < k.starts_at, true)));
  return query
  select r.id, r.pet_id, r.kind, r.name, r.given_on, r.next_due, r.note, r.business_id is null, r.business_id,
         b.name_ar, b.name_en,
         coalesce(r.business_id = p_business_id and now() < r.created_at + interval '7 days', false),
         r.created_at, r.updated_at
    from pet_records r
    left join businesses b on b.id = r.business_id
   where r.pet_id = p_pet_id and (v_all or r.business_id = p_business_id)
   order by r.given_on desc, r.created_at desc, r.id;
end $$;

-- For the clinic's owner and its active staff (forbidden). A new record needs a visit of the pet at this clinic: a
-- completed booking, or a confirmed one starting today (Riyadh) or earlier (no_visit, also for an unknown pet). With p_id
-- it corrects a record of that pet (not_found) that this clinic created (forbidden: the owner's or another clinic's)
-- less than 7 days ago (too_late). The record carries the clinic. Returns the record's id.
create function save_clinic_record(p_business_id uuid, p_pet_id uuid, p_kind text, p_name text, p_given_on date,
                                   p_next_due date default null, p_note text default '', p_id uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  r pet_records%rowtype;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not (coalesce(is_business_owner(p_business_id), false) or coalesce(is_business_staff(p_business_id), false)) then
    raise exception 'APP:forbidden';
  end if;
  if p_id is null then
    if not exists (
      select 1 from bookings k
       where k.business_id = p_business_id and k.pet_id = p_pet_id
         and (k.status = 'completed'
              or (k.status = 'confirmed'
                  and (k.starts_at at time zone 'Asia/Riyadh')::date <= (now() at time zone 'Asia/Riyadh')::date))) then
      raise exception 'APP:no_visit';
    end if;
    insert into pet_records (pet_id, kind, name, given_on, next_due, note, business_id)
    values (p_pet_id, p_kind, p_name, p_given_on, p_next_due, p_note, p_business_id)
    returning id into v_id;
    return v_id;
  end if;
  select * into r from pet_records where id = p_id and pet_id = p_pet_id for update;
  if not found then raise exception 'APP:not_found'; end if;
  if r.business_id is distinct from p_business_id then raise exception 'APP:forbidden'; end if;
  if now() >= r.created_at + interval '7 days' then raise exception 'APP:too_late'; end if;
  update pet_records set kind = p_kind, name = p_name, given_on = p_given_on, next_due = p_next_due, note = p_note
   where id = p_id;
  return p_id;
end $$;

-- ---------------------------------------------------------------- reminders
-- Two kinds: 7 days before a record's next due date, and on the day. Each reminder row names its record; deleting the
-- record (or its pet, or the account) deletes the row, sent or not. One row per record, stage, channel and due date: the
-- job running twice, or again after sending, queues nothing; a new due date is a new reminder.
alter type notification_kind add value if not exists 'pet_due_7d';
alter type notification_kind add value if not exists 'pet_due_today';

alter table notifications add column pet_record_id uuid references pet_records(id) on delete cascade;
create unique index notifications_pet_record_once on notifications (pet_record_id, kind, channel, (data ->> 'due'))
  where pet_record_id is not null;

-- For the Riyadh day p_day: a push to the pet's owner, and an SMS to the number on their profile when there is one, for
-- each record due 7 days later or that day and not replaced by a later record; at most 10 pushes and 3 SMS per owner
-- that day, the day's own reminders first. Returns the rows queued.
create function enqueue_pet_reminders(p_day date) returns int
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  with due as (
    select r.id as rid, p.owner_id as uid, nullif(btrim(coalesce(pr.phone, '')), '') as phone, r.next_due,
           (case when r.next_due = p_day then 'pet_due_today' else 'pet_due_7d' end)::notification_kind as kind
      from pet_records r
      join pets p on p.id = r.pet_id
      join profiles pr on pr.id = p.owner_id
     where r.next_due in (p_day, p_day + 7)
       and not _pet_record_superseded(r.id)
  ), fresh as (
    -- Not queued yet, ranked per owner and channel: the day's own reminders first, then by due date.
    select d.rid, d.uid, d.phone, d.next_due, d.kind, c.channel,
           row_number() over (partition by d.uid, c.channel
                              order by d.kind = 'pet_due_today' desc, d.next_due, d.rid) as rn
      from due d cross join (values ('push'), ('sms')) as c(channel)
     where (c.channel = 'push' or d.phone is not null)
       and not exists (select 1 from notifications n
                        where n.pet_record_id = d.rid and n.kind = d.kind and n.channel = c.channel
                          and n.data ->> 'due' = d.next_due::text)
  ), queued as (
    -- Already queued for this day (an earlier run): they count toward the day's limits.
    select n.user_id, n.channel, count(*)::int as cnt
      from notifications n
     where n.pet_record_id is not null
       and (n.data ->> 'due')::date - (case when n.kind = 'pet_due_7d' then 7 else 0 end) = p_day
     group by n.user_id, n.channel
  ), ins as (
    -- At most 10 pushes and 3 SMS per owner a day: records are written by clinics too, and an SMS costs money.
    insert into notifications (kind, channel, user_id, phone, pet_record_id, data)
    select f.kind, f.channel, f.uid, case when f.channel = 'sms' then f.phone end, f.rid, jsonb_build_object('due', f.next_due)
      from fresh f
      left join queued q on q.user_id = f.uid and q.channel = f.channel
     where f.rn + coalesce(q.cnt, 0) <= (case when f.channel = 'sms' then 3 else 10 end)
    on conflict (pet_record_id, kind, channel, (data ->> 'due')) where pet_record_id is not null do nothing
    returning 1
  )
  select count(*)::int into v from ins;
  return v;
end $$;

-- 0034's _notif_text with the two pet reminder kinds: the record's kind in the title, «موعد {{record}} لـ{{pet}} بعد ٧
-- أيام» / «… اليوم» (English alike) in the push and «موعد تطعيم {{pet}} بعد ٧ أيام» (the kind, not the record's name) in
-- the SMS, opening the pet's page; nothing when it is no longer true (skipped as not_current).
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

-- Live project only: queue the day's reminders at 09:00 Riyadh (06:00 UTC); the every-minute dispatch job sends them.
-- Where pg_cron is missing (the PGlite tests) this does nothing. Re-running replaces the job.
do $outer$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(j.jobname) from cron.job j where j.jobname = 'pet-reminders';
    perform cron.schedule('pet-reminders', '0 6 * * *',
      $job$select public.enqueue_pet_reminders((now() at time zone 'Asia/Riyadh')::date);$job$);
  end if;
end
$outer$;

-- ---------------------------------------------------------------- privileges
-- Internal helpers: nobody but the owner. Client functions: anon may execute them only to receive APP:auth_required.
revoke all on function _guard_pet_record() from public, anon, authenticated;
revoke all on function _pet_record_superseded(uuid) from public, anon, authenticated;
revoke all on function enqueue_pet_reminders(date) from public, anon, authenticated;
revoke all on function _notif_text(uuid, timestamptz) from public, anon, authenticated;
revoke all on function my_pet_records(uuid) from public, anon, authenticated;
revoke all on function save_pet_record(uuid, text, text, date, date, text, uuid) from public, anon, authenticated;
revoke all on function delete_pet_record(uuid) from public, anon, authenticated;
revoke all on function clinic_pet_records(uuid, uuid) from public, anon, authenticated;
revoke all on function save_clinic_record(uuid, uuid, text, text, date, date, text, uuid) from public, anon, authenticated;
grant execute on function my_pet_records(uuid) to anon, authenticated;
grant execute on function save_pet_record(uuid, text, text, date, date, text, uuid) to anon, authenticated;
grant execute on function delete_pet_record(uuid) to anon, authenticated;
grant execute on function clinic_pet_records(uuid, uuid) to anon, authenticated;
grant execute on function save_clinic_record(uuid, uuid, text, text, date, date, text, uuid) to anon, authenticated;
