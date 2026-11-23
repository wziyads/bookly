-- Plan 17 (wave 3a): venues (spec §1 "session on a date", §3 anti-goal 3 "two customers hold the same venue session",
-- the comparison table "named sessions with real start and end times, per section", §7 venues, §8.4 mode 4, §8.5).
-- Wedding halls, istirahas and chalets: a `venue` category whose sections (the existing men's and women's sections) carry
-- a capacity; named sessions with real start and end times (an end not after the start is the next day, so at most 24
-- hours); a weekday and a weekend price per session and section, and dated overrides (a price or closed) for Eid, peaks
-- and closures; add-ons; versioned terms. A customer books one date, one session, one or more sections, a guest count,
-- add-ons, and accepts the current terms. Bookings are confirmed at once (no online payment yet: the venue arranges
-- payment directly; deposits, payment and refund schedules, site visits and Tabby/Tamara come with the gateway).
--
-- Rulings (the builder's, within the plan):
--   * Config is written only through the owner's SECURITY DEFINER functions below (the tables grant clients SELECT only,
--     readable while the venue is visible, as services are). Terms in particular are never edited: a new text is a new
--     version, and the newest version is current.
--   * Weekend = Thursday, Friday and Saturday dates (the plan's call). An override applies to a date range, one session
--     or all, one section or all (the section choice is ours: one price for the men's and the women's hall rarely fits);
--     a closure that applies wins over any price (a seasonal price never reopens a day shut for maintenance; to open one
--     session the owner narrows the closure), otherwise the most specific price override wins (session over all
--     sessions, then section over all sections). Two overrides of the same scope never
--     overlap (an exclusion constraint), so the winner is always one row. An override never offers a section the session
--     has no base price for.
--   * A section is offered for a session when it has a capacity and a base price for that session. Booking requires the
--     venue approved, the session active, the date after today (Riyadh) and at most max_days_ahead away (365 by default
--     for a new venue), every chosen section offered and not closed that date, guests at most the chosen sections'
--     capacity, active add-ons of this venue, and the venue's current terms when it has any (a venue without terms has
--     nothing to accept: terms_id stays null). The price is computed here: each section's price for that date, plus each
--     add-on (per booking, or per guest × guests); the lines are stored with the booking and never follow later changes.
--     An optional expected total refuses a price that changed since it was shown (price_changed).
--   * Exclusivity: venue_booking_sections carries its booking's state and times (kept equal by a cascading foreign key)
--     and an exclusion constraint on (section, time range) for pending_payment, confirmed and completed, as bookings do: a
--     no-show frees the section, and turning it back into completed over a booking made since is refused (section_busy).
--   * Limits: at most three upcoming venue bookings per venue and account (venue bookings counted on their own), and one
--     account cannot hold two overlapping venue bookings anywhere (person_busy), which stops one person holding several
--     halls for the same night; another section of the same venue, date and session is the same event and allowed. Lock order as create_booking: the venue's row, then the account's advisory lock; every
--     config saver takes the same row lock, so a booking sees one consistent config.
--   * Status: the customer cancels before the start (late_cancel inside the venue's cancel_free_hours); the owner cancels;
--     the owner or the venue's active staff mark completed or no-show after the start, correctable for 7 days. Staff read
--     the venue's bookings with the first name only; name, phone and notes go to the owner only (§7.2).
--   * Notifications reuse the booking kinds with venue texts, through the outbox: the confirmation (push and SMS), a
--     reminder 24 hours before (the day before; not for a booking barely a day away), the owner's push for a new booking
--     and a customer's cancellation, the customer's push and SMS when the venue cancels. Rows name venue_booking_id.
--     The SMS names the venue, the day and the time, never the session's name (free text the owner writes).
--   * Discovery: search_businesses lists venues (for any gender: a venue is booked for an event), with the lowest base
--     price as "from", and its date filter finds a venue with at least one free section in an active session that date
--     (no gender needed when searching venues). next_free_slots ("available today") is unchanged: venues have no slots.
--
-- Redefined from their latest text with only the venue change: _notif_text (0039; the venue booking texts),
-- search_businesses (0037; venues), admin_businesses (0037; venue_type at the end, upcoming venue bookings counted),
-- delete_my_account (0037; a business with venue bookings keeps its owner, the person's venue bookings are cancelled when
-- upcoming and forget the person).

-- ---------------------------------------------------------------- category, type, amenities
insert into categories (slug, name_ar, name_en, sort_order) values
  ('venue', 'قاعات واستراحات', 'Halls & istirahas', 5)
on conflict (slug) do nothing;

alter table businesses
  add column venue_type text check (venue_type in ('hall', 'istiraha', 'chalet')),
  add column amenities text[] not null default '{}' check (
    array_position(amenities, null) is null
    and amenities <@ array['parking', 'kitchen', 'pool', 'play_area', 'prayer_room', 'stage', 'sound_system', 'wifi',
                           'private_entrance']::text[]);

-- Venues only (invalid): a known type, or none yet; known amenity tags, stored once and sorted. A new venue takes bookings
-- up to a year ahead unless it asked for another window.
create function _guard_venue_business() returns trigger
language plpgsql set search_path = public as $$
begin
  new.amenities := coalesce(new.amenities, '{}');
  if new.category_slug is distinct from 'venue' then
    if new.venue_type is not null or cardinality(new.amenities) > 0 then raise exception 'APP:invalid'; end if;
    return new;
  end if;
  if new.venue_type is not null and new.venue_type not in ('hall', 'istiraha', 'chalet') then
    raise exception 'APP:invalid';
  end if;
  if exists (select 1 from unnest(new.amenities) a(tag)
              where a.tag is null
                 or a.tag not in ('parking', 'kitchen', 'pool', 'play_area', 'prayer_room', 'stage', 'sound_system',
                                  'wifi', 'private_entrance')) then
    raise exception 'APP:invalid';
  end if;
  new.amenities := array(select distinct a.tag from unnest(new.amenities) a(tag) order by a.tag);
  if tg_op = 'INSERT' and new.max_days_ahead = 60 then new.max_days_ahead := 365; end if;
  return new;
end $$;
create trigger guard_venue_business before insert or update on businesses
  for each row execute function _guard_venue_business();

-- ---------------------------------------------------------------- capacity
-- Guests a section holds; venues only (invalid). Set through save_venue_section (sections stay read-only to clients).
alter table sections add column capacity int check (capacity between 1 and 5000);

create function _guard_section_capacity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.capacity is not null
     and (select category_slug from businesses where id = new.business_id) is distinct from 'venue' then
    raise exception 'APP:invalid';
  end if;
  return new;
end $$;
create trigger guard_section_capacity before insert or update of capacity on sections
  for each row execute function _guard_section_capacity();

-- ---------------------------------------------------------------- config
-- Times are Riyadh wall-clock times; an end not after the start is the next day (equal: 24 hours).
create table venue_sessions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name_ar text not null check (char_length(name_ar) between 1 and 40),
  name_en text not null default '' check (char_length(name_en) <= 40),
  start_time time not null,
  end_time time not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, business_id)
);
create index venue_sessions_business_idx on venue_sessions (business_id);

-- A section is offered in a session when it has a row here (and a capacity).
create table venue_prices (
  session_id uuid not null,
  section_id uuid not null,
  business_id uuid not null,
  weekday_price numeric(10, 2) not null check (weekday_price between 0 and 1000000),
  weekend_price numeric(10, 2) not null check (weekend_price between 0 and 1000000),
  primary key (session_id, section_id),
  foreign key (session_id, business_id) references venue_sessions (id, business_id) on delete cascade,
  foreign key (section_id, business_id) references sections (id, business_id) on delete cascade
);
create index venue_prices_session_idx on venue_prices (session_id, business_id);
create index venue_prices_section_idx on venue_prices (section_id, business_id);

-- A dated price or closure: one session or all (session_id null), one section or all (section_id null).
create table venue_price_overrides (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  session_id uuid,
  section_id uuid,
  closed boolean not null default false,
  price numeric(10, 2),
  label text not null default '' check (char_length(label) <= 40),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on and ends_on - starts_on <= 366),
  check ((closed and price is null) or (not closed and price is not null and price between 0 and 1000000)),
  foreign key (session_id, business_id) references venue_sessions (id, business_id) on delete cascade,
  foreign key (section_id, business_id) references sections (id, business_id) on delete cascade,
  constraint venue_price_overrides_no_overlap exclude using gist (
    business_id with =,
    (coalesce(session_id, '00000000-0000-0000-0000-000000000000'::uuid)) with =,
    (coalesce(section_id, '00000000-0000-0000-0000-000000000000'::uuid)) with =,
    daterange(starts_on, ends_on, '[]') with &&)
);
create index venue_price_overrides_session_idx on venue_price_overrides (session_id, business_id);
create index venue_price_overrides_section_idx on venue_price_overrides (section_id, business_id);

create table venue_addons (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name_ar text not null check (char_length(name_ar) between 1 and 60),
  name_en text not null default '' check (char_length(name_en) <= 60),
  price numeric(10, 2) not null check (price between 0 and 100000),
  per_guest boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index venue_addons_business_idx on venue_addons (business_id);

-- Versioned; the newest version is current. A version is never edited (a booking names the one it accepted).
create table venue_terms (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  version int not null check (version >= 1),
  body text not null check (char_length(body) between 1 and 5000),
  created_at timestamptz not null default now(),
  unique (business_id, version),
  unique (id, business_id)
);

create function _freeze_venue_terms() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'APP:forbidden';
end $$;
create trigger freeze_venue_terms before update on venue_terms
  for each row execute function _freeze_venue_terms();

-- ---------------------------------------------------------------- bookings
-- Always in the booker's own name and number (from their profile). Closed to clients: read through my_venue_bookings
-- and business_venue_bookings, written through the functions below.
create table venue_bookings (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  session_id uuid not null,
  booked_by uuid references profiles(id),
  event_date date not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status booking_status not null default 'confirmed',
  person_name text not null check (char_length(person_name) between 1 and 80),
  person_phone text,
  guests int not null check (guests between 1 and 10000),
  terms_id uuid,
  terms_accepted_at timestamptz,
  price_lines jsonb not null default '[]' check (jsonb_typeof(price_lines) = 'array'),
  total numeric(14, 2) not null check (total >= 0),
  notes text not null default '' check (char_length(notes) <= 500),
  late_cancel boolean not null default false,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  check (starts_at < ends_at and ends_at <= starts_at + interval '24 hours'),
  check ((terms_id is null) = (terms_accepted_at is null)),
  foreign key (session_id, business_id) references venue_sessions (id, business_id),
  foreign key (terms_id, business_id) references venue_terms (id, business_id),
  unique (id, business_id, status, starts_at, ends_at)
);
create index venue_bookings_business_idx on venue_bookings (business_id, starts_at);
create index venue_bookings_booked_by_idx on venue_bookings (booked_by, starts_at);
create index venue_bookings_session_idx on venue_bookings (session_id, business_id);
create index venue_bookings_terms_idx on venue_bookings (terms_id, business_id);

-- One row per booked section, with its booking's state and times (the foreign key cascades every status change and
-- refuses a row that differs), so the exclusion constraint can see them: no section holds two bookings for overlapping
-- times, whatever code writes them (spec §3 anti-goal 3).
create table venue_booking_sections (
  booking_id uuid not null,
  section_id uuid not null,
  business_id uuid not null,
  status booking_status not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  price numeric(10, 2) not null check (price >= 0),
  primary key (booking_id, section_id),
  foreign key (booking_id, business_id, status, starts_at, ends_at)
    references venue_bookings (id, business_id, status, starts_at, ends_at) on update cascade on delete cascade,
  foreign key (section_id, business_id) references sections (id, business_id),
  constraint venue_booking_sections_no_overlap exclude using gist (
    section_id with =, tstzrange(starts_at, ends_at) with &&
  ) where (status in ('pending_payment', 'confirmed', 'completed'))
);
create index venue_booking_sections_booking_idx on venue_booking_sections (booking_id, business_id, status, starts_at, ends_at);
create index venue_booking_sections_section_idx on venue_booking_sections (section_id, business_id);

-- The add-ons as booked: name and price at the time, the quantity (1, or the guests for a per-guest add-on), the amount.
create table venue_booking_addons (
  booking_id uuid not null references venue_bookings(id) on delete cascade,
  addon_id uuid not null references venue_addons(id),
  name_ar text not null,
  name_en text not null default '',
  unit_price numeric(10, 2) not null,
  per_guest boolean not null,
  quantity int not null check (quantity >= 1),
  amount numeric(14, 2) not null,
  primary key (booking_id, addon_id)
);
create index venue_booking_addons_addon_idx on venue_booking_addons (addon_id);

-- ---------------------------------------------------------------- access
-- Config: readable while the venue is visible (approved, or to its owner, staff and admins), as services are; written
-- only through the functions below. Bookings: no client privileges, and RLS on with no policies as a second lock.
alter table venue_sessions enable row level security;
alter table venue_prices enable row level security;
alter table venue_price_overrides enable row level security;
alter table venue_addons enable row level security;
alter table venue_terms enable row level security;
alter table venue_bookings enable row level security;
alter table venue_booking_sections enable row level security;
alter table venue_booking_addons enable row level security;
create policy venue_sessions_read on venue_sessions for select using (is_business_visible(business_id));
create policy venue_prices_read on venue_prices for select using (is_business_visible(business_id));
create policy venue_price_overrides_read on venue_price_overrides for select using (is_business_visible(business_id));
create policy venue_addons_read on venue_addons for select using (is_business_visible(business_id));
create policy venue_terms_read on venue_terms for select using (is_business_visible(business_id));
revoke all on venue_sessions, venue_prices, venue_price_overrides, venue_addons, venue_terms,
              venue_bookings, venue_booking_sections, venue_booking_addons from anon, authenticated;
grant select on venue_sessions, venue_prices, venue_price_overrides, venue_addons, venue_terms to anon, authenticated;

-- ---------------------------------------------------------------- helpers
-- A session's start and end on a date (Riyadh has no daylight saving time).
create function _venue_times(p_date date, p_start time, p_end time, out starts_at timestamptz, out ends_at timestamptz)
language sql stable set search_path = public as $$
  select (p_date + p_start) at time zone 'Asia/Riyadh',
         (p_date + (case when p_end <= p_start then 1 else 0 end) + p_end) at time zone 'Asia/Riyadh'
$$;

-- A section's price in a session on a date: closed when any override that applies that day closes it (a closure wins, so
-- a wider seasonal price never reopens a day shut for maintenance; to open one session, the owner narrows the closure),
-- else the most specific price override (one session over all sessions, then one section over all sections), else the
-- weekend price on a Thursday, Friday or Saturday, else the weekday price. No row when the section is not offered.
create function _venue_price(p_session_id uuid, p_section_id uuid, p_date date)
returns table (price numeric, kind text)
language sql stable set search_path = public as $$
  select case when o.closed then null
              when o.id is not null then o.price
              when extract(dow from p_date) in (4, 5, 6) then p.weekend_price
              else p.weekday_price end,
         case when o.closed then 'closed'
              when o.id is not null then 'override'
              when extract(dow from p_date) in (4, 5, 6) then 'weekend'
              else 'weekday' end
    from venue_prices p
    left join lateral (
      select x.id, x.closed, x.price
        from venue_price_overrides x
       where x.business_id = p.business_id
         and p_date between x.starts_on and x.ends_on
         and (x.session_id is null or x.session_id = p.session_id)
         and (x.section_id is null or x.section_id = p.section_id)
       order by x.closed desc, (x.session_id is not null) desc, (x.section_id is not null) desc
       limit 1) o on true
   where p.session_id = p_session_id and p.section_id = p_section_id
$$;

-- No booking holds the section at any moment of [p_from, p_to) (the states the exclusion constraint covers).
create function _venue_section_free(p_section_id uuid, p_from timestamptz, p_to timestamptz) returns boolean
language sql stable set search_path = public as $$
  select not exists (
    select 1 from venue_booking_sections s
     where s.section_id = p_section_id
       and s.status in ('pending_payment', 'confirmed', 'completed')
       and tstzrange(s.starts_at, s.ends_at) && tstzrange(p_from, p_to))
$$;

-- The owner's config functions: signed in (auth_required), the venue's owner (forbidden), a venue (invalid). Takes the
-- venue's row lock, which create_venue_booking takes too.
create function _venue_for_owner(p_business_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_business_owner(p_business_id), false) then raise exception 'APP:forbidden'; end if;
  perform 1 from businesses where id = p_business_id for update;
  if (select category_slug from businesses where id = p_business_id) <> 'venue' then raise exception 'APP:invalid'; end if;
end $$;

-- ---------------------------------------------------------------- the owner's config
-- A section's capacity, 1 to 5000 (invalid; invalid too for a section that is not a venue's). not_found, forbidden.
create function save_venue_section(p_section_id uuid, p_capacity int) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_business uuid;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  select business_id into v_business from sections where id = p_section_id;
  if not found then raise exception 'APP:not_found'; end if;
  perform _venue_for_owner(v_business);
  if p_capacity is null or p_capacity not between 1 and 5000 then raise exception 'APP:invalid'; end if;
  update sections set capacity = p_capacity where id = p_section_id;
end $$;

-- Adds a session, or with p_id edits one of this venue's (not_found). Names trimmed (name_required; too_long over 40;
-- invalid with control or direction characters: the name goes into SMS), whole-minute times (invalid). At most 10 active
-- and 50 in all per venue (too_many). Sessions are never deleted, only made inactive (bookings name them).
create function save_venue_session(p_business_id uuid, p_name_ar text, p_name_en text, p_start_time time, p_end_time time,
                                   p_active boolean default true, p_id uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_ar text := btrim(coalesce(p_name_ar, ''));
  v_en text := btrim(coalesce(p_name_en, ''));
  v_active boolean := coalesce(p_active, true);
  v_was boolean;
  v_id uuid;
begin
  perform _venue_for_owner(p_business_id);
  if p_id is not null then
    select active into v_was from venue_sessions where id = p_id and business_id = p_business_id;
    if not found then raise exception 'APP:not_found'; end if;
  end if;
  if v_ar = '' then raise exception 'APP:name_required'; end if;
  if char_length(v_ar) > 40 or char_length(v_en) > 40 then raise exception 'APP:too_long'; end if;
  if v_ar ~ '[\x01-\x1f\x7f-\x9f‪-‮⁦-⁩]' or v_en ~ '[\x01-\x1f\x7f-\x9f‪-‮⁦-⁩]'
     or p_start_time is null or p_end_time is null
     or extract(second from p_start_time) <> 0 or extract(second from p_end_time) <> 0 then
    raise exception 'APP:invalid';
  end if;
  if (p_id is null and (select count(*) from venue_sessions where business_id = p_business_id) >= 50)
     or (v_active and not coalesce(v_was, false)
         and (select count(*) from venue_sessions where business_id = p_business_id and active) >= 10) then
    raise exception 'APP:too_many';
  end if;
  if p_id is null then
    insert into venue_sessions (business_id, name_ar, name_en, start_time, end_time, active)
    values (p_business_id, v_ar, v_en, p_start_time, p_end_time, v_active)
    returning id into v_id;
    return v_id;
  end if;
  update venue_sessions
     set name_ar = v_ar, name_en = v_en, start_time = p_start_time, end_time = p_end_time, active = v_active
   where id = p_id;
  return p_id;
end $$;

-- A section's weekday and weekend price in a session (not_found for an unknown session; forbidden; invalid for another
-- business's section). Both 0 to 1,000,000 SAR with at most two decimals (invalid); both null removes the price (the
-- section is then not offered in that session).
create function save_venue_prices(p_session_id uuid, p_section_id uuid, p_weekday_price numeric, p_weekend_price numeric)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_business uuid;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  select business_id into v_business from venue_sessions where id = p_session_id;
  if not found then raise exception 'APP:not_found'; end if;
  perform _venue_for_owner(v_business);
  if not exists (select 1 from sections where id = p_section_id and business_id = v_business) then
    raise exception 'APP:invalid';
  end if;
  if p_weekday_price is null and p_weekend_price is null then
    delete from venue_prices where session_id = p_session_id and section_id = p_section_id;
    return;
  end if;
  if p_weekday_price is null or p_weekend_price is null
     or p_weekday_price not between 0 and 1000000 or p_weekend_price not between 0 and 1000000
     or p_weekday_price <> round(p_weekday_price, 2) or p_weekend_price <> round(p_weekend_price, 2) then
    raise exception 'APP:invalid';
  end if;
  insert into venue_prices (session_id, section_id, business_id, weekday_price, weekend_price)
  values (p_session_id, p_section_id, v_business, p_weekday_price, p_weekend_price)
  on conflict (session_id, section_id)
  do update set weekday_price = excluded.weekday_price, weekend_price = excluded.weekend_price;
end $$;

-- Adds a dated override, or with p_id edits one of this venue's (not_found). invalid: a missing date, an end before the
-- start, more than 366 days, a session or section of another business, closed with a price, open without one, a price
-- outside 0 to 1,000,000 or with more than two decimals, control characters in the label; too_long: a label over 40;
-- too_many: 200 per venue; overlap: another override of the same session and section scope on an overlapping date.
create function save_venue_override(p_business_id uuid, p_starts_on date, p_ends_on date, p_session_id uuid,
                                    p_section_id uuid, p_closed boolean, p_price numeric, p_label text default '',
                                    p_id uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_label text := btrim(coalesce(p_label, ''));
  v_id uuid;
begin
  perform _venue_for_owner(p_business_id);
  if p_id is not null and not exists (select 1 from venue_price_overrides where id = p_id and business_id = p_business_id) then
    raise exception 'APP:not_found';
  end if;
  if p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on or p_ends_on - p_starts_on > 366
     or p_closed is null
     or (p_session_id is not null
         and not exists (select 1 from venue_sessions where id = p_session_id and business_id = p_business_id))
     or (p_section_id is not null
         and not exists (select 1 from sections where id = p_section_id and business_id = p_business_id))
     or (p_closed and p_price is not null)
     or (not p_closed and (p_price is null or p_price not between 0 and 1000000 or p_price <> round(p_price, 2)))
     or v_label ~ '[\x01-\x1f\x7f-\x9f‪-‮⁦-⁩]' then
    raise exception 'APP:invalid';
  end if;
  if char_length(v_label) > 40 then raise exception 'APP:too_long'; end if;
  if p_id is null and (select count(*) from venue_price_overrides where business_id = p_business_id) >= 200 then
    raise exception 'APP:too_many';
  end if;
  begin
    if p_id is null then
      insert into venue_price_overrides (business_id, starts_on, ends_on, session_id, section_id, closed, price, label)
      values (p_business_id, p_starts_on, p_ends_on, p_session_id, p_section_id, p_closed, p_price, v_label)
      returning id into v_id;
    else
      update venue_price_overrides
         set starts_on = p_starts_on, ends_on = p_ends_on, session_id = p_session_id, section_id = p_section_id,
             closed = p_closed, price = p_price, label = v_label
       where id = p_id;
      v_id := p_id;
    end if;
  exception when exclusion_violation then
    raise exception 'APP:overlap';
  end;
  return v_id;
end $$;

-- One of the caller's venues' overrides; anything else is not_found.
create function delete_venue_override(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_business uuid;
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  select business_id into v_business from venue_price_overrides where id = p_id;
  if not found or not coalesce(is_business_owner(v_business), false) then raise exception 'APP:not_found'; end if;
  perform 1 from businesses where id = v_business for update;
  delete from venue_price_overrides where id = p_id;
end $$;

-- Adds an add-on, or with p_id edits one of this venue's (not_found). Names trimmed (name_required; too_long over 60;
-- invalid with control characters), a price of 0 to 100,000 SAR with at most two decimals and per_guest given (invalid).
-- At most 30 active and 100 in all (too_many). Never deleted, only made inactive (bookings name them).
create function save_venue_addon(p_business_id uuid, p_name_ar text, p_name_en text, p_price numeric, p_per_guest boolean,
                                 p_active boolean default true, p_id uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_ar text := btrim(coalesce(p_name_ar, ''));
  v_en text := btrim(coalesce(p_name_en, ''));
  v_active boolean := coalesce(p_active, true);
  v_was boolean;
  v_id uuid;
begin
  perform _venue_for_owner(p_business_id);
  if p_id is not null then
    select active into v_was from venue_addons where id = p_id and business_id = p_business_id;
    if not found then raise exception 'APP:not_found'; end if;
  end if;
  if v_ar = '' then raise exception 'APP:name_required'; end if;
  if char_length(v_ar) > 60 or char_length(v_en) > 60 then raise exception 'APP:too_long'; end if;
  if v_ar ~ '[\x01-\x1f\x7f-\x9f‪-‮⁦-⁩]' or v_en ~ '[\x01-\x1f\x7f-\x9f‪-‮⁦-⁩]'
     or p_price is null or p_price not between 0 and 100000 or p_price <> round(p_price, 2) or p_per_guest is null then
    raise exception 'APP:invalid';
  end if;
  if (p_id is null and (select count(*) from venue_addons where business_id = p_business_id) >= 100)
     or (v_active and not coalesce(v_was, false)
         and (select count(*) from venue_addons where business_id = p_business_id and active) >= 30) then
    raise exception 'APP:too_many';
  end if;
  if p_id is null then
    insert into venue_addons (business_id, name_ar, name_en, price, per_guest, active)
    values (p_business_id, v_ar, v_en, p_price, p_per_guest, v_active)
    returning id into v_id;
    return v_id;
  end if;
  update venue_addons set name_ar = v_ar, name_en = v_en, price = p_price, per_guest = p_per_guest, active = v_active
   where id = p_id;
  return p_id;
end $$;

-- Publishes the venue's terms as its next version (body_required; too_long over 5000), which becomes current. The
-- current text again returns the current version unchanged. Returns the version's id.
create function publish_venue_terms(p_business_id uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
  t venue_terms%rowtype;
  v_id uuid;
begin
  perform _venue_for_owner(p_business_id);
  if v_body = '' then raise exception 'APP:body_required'; end if;
  if char_length(v_body) > 5000 then raise exception 'APP:too_long'; end if;
  select * into t from venue_terms where business_id = p_business_id order by version desc limit 1;
  if found and t.body = v_body then return t.id; end if;
  insert into venue_terms (business_id, version, body)
  values (p_business_id, coalesce(t.version, 0) + 1, v_body)
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- availability
-- For anyone: each active session of a visible venue on a date, with each offered section (a capacity and a base price
-- for that session), the date's price and kind (weekday, weekend, override; closed with no price), and whether it is
-- free; reason says why not: unavailable (the venue is not listed: its owner's preview), too_soon (today or earlier in
-- Riyadh), too_far (beyond max_days_ahead), closed, taken. No rows for anything that is not a visible venue.
create function venue_availability(p_business_id uuid, p_date date)
returns table (session_id uuid, session_name_ar text, session_name_en text, start_time time, end_time time,
               starts_at timestamptz, ends_at timestamptz, section_id uuid, section_gender gender, capacity int,
               price numeric, price_kind text, free boolean, reason text)
language plpgsql stable security definer set search_path = public as $$
declare
  b businesses%rowtype;
  v_today date := (now() at time zone 'Asia/Riyadh')::date;
  v_window text;
begin
  if p_date is null then raise exception 'APP:invalid'; end if;
  select * into b from businesses x where x.id = p_business_id and x.category_slug = 'venue';
  if not found or not coalesce(is_business_visible(p_business_id), false) then return; end if;
  v_window := case when b.status <> 'approved' then 'unavailable'
                   when p_date <= v_today then 'too_soon'
                   when p_date > v_today + b.max_days_ahead then 'too_far' end;
  return query
  select s.id, s.name_ar, s.name_en, s.start_time, s.end_time, t.starts_at, t.ends_at, sc.id, sc.gender, sc.capacity,
         vp.price, vp.kind, w.why is null, w.why
    from venue_sessions s
    cross join lateral _venue_times(p_date, s.start_time, s.end_time) t
    join venue_prices p on p.session_id = s.id
    join sections sc on sc.id = p.section_id and sc.capacity is not null
    cross join lateral _venue_price(s.id, sc.id, p_date) vp
    cross join lateral (
      select coalesce(v_window,
                      case when vp.kind = 'closed' then 'closed'
                           when not _venue_section_free(sc.id, t.starts_at, t.ends_at) then 'taken' end) as why) w
   where s.business_id = p_business_id and s.active
   order by s.start_time, s.name_ar, s.id, sc.gender;
end $$;

-- ---------------------------------------------------------------- booking
-- Books a session for the signed-in customer, in their own name and number, confirmed at once. Returns the booking's id.
-- In order: auth_required; invalid (a missing date or session, no sections or a repeated one, guests under 1, add-ons
-- that are not a JSON array of distinct ids); too_long (notes over 500); then, with the venue's row locked: unavailable
-- (not an approved venue; the session not this venue's or inactive); too_soon (today or earlier); too_far; invalid (a
-- section not this venue's); unavailable (a section without a capacity or a price for the session); closed (an override
-- closes a section that date); over_capacity (guests above the sections' total); addon_unavailable (not an active add-on
-- of this venue); terms_required (the venue has terms and none were accepted); terms_changed (not its current version,
-- or terms given where the venue has none); price_changed (p_expected_total given and not the price); name_required /
-- too_long (the profile's name); then, with the account's lock: booking_limit (three upcoming venue bookings at this
-- venue); person_busy (an overlapping venue booking anywhere but another section of this venue's same session and date);
-- section_busy (a section taken, also when the exclusion
-- constraint catches it).
create function create_venue_booking(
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
                                person_phone, guests, terms_id, terms_accepted_at, price_lines, total, notes)
    values (p_business_id, p_session_id, v_uid, p_date, v_start, v_end, 'confirmed', v_name,
            pr.phone, p_guests, v_terms, case when v_terms is not null then now() end, v_lines, v_total,
            btrim(coalesce(p_notes, '')))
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

-- ---------------------------------------------------------------- reads
-- The caller's venue bookings: upcoming (pending or confirmed, not yet over) soonest first, or the rest latest first.
create function my_venue_bookings(p_upcoming boolean default true, p_limit int default 50, p_offset int default 0)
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
         k.session_id, s.name_ar, s.name_en, k.event_date, k.starts_at, k.ends_at, k.status, k.guests, k.price_lines,
         k.total, k.notes, k.terms_id, t.version, k.terms_accepted_at, k.late_cancel, k.cancelled_at, k.created_at
    from venue_bookings k
    join businesses b on b.id = k.business_id
    join venue_sessions s on s.id = k.session_id
    left join venue_terms t on t.id = k.terms_id
   where k.booked_by = auth.uid()
     and (coalesce(p_upcoming, true) = (k.status in ('pending_payment', 'confirmed') and k.ends_at > now()))
   order by case when coalesce(p_upcoming, true) then k.starts_at end asc, k.starts_at desc, k.id
   limit greatest(1, least(coalesce(p_limit, 50), 100))
   offset greatest(0, coalesce(p_offset, 0));
end $$;

-- A venue's bookings overlapping [p_from, p_to) (at most 93 days; invalid), for its owner and active staff (forbidden).
-- The customer's name, number and notes go to the owner only; staff see the first name (spec §7.2).
create function business_venue_bookings(p_business_id uuid, p_from timestamptz, p_to timestamptz,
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
  select k.id, k.session_id, s.name_ar, s.name_en, k.event_date, k.starts_at, k.ends_at, k.status,
         _first_name(k.person_name),
         case when v_owner then k.person_name end,
         case when v_owner then k.person_phone end,
         k.guests, k.price_lines, k.total,
         case when v_owner then k.notes end,
         t.version, k.terms_accepted_at, k.late_cancel, k.cancelled_at, k.created_at
    from venue_bookings k
    join venue_sessions s on s.id = k.session_id
    left join venue_terms t on t.id = k.terms_id
   where k.business_id = p_business_id
     and k.starts_at < p_to and k.ends_at > p_from
     and (coalesce(p_include_cancelled, false) or k.status not in ('cancelled_by_customer', 'cancelled_by_business'))
   order by k.starts_at, k.id;
end $$;

-- ---------------------------------------------------------------- status
-- auth_required; not_found; forbidden (the customer's cancellation is the booker's; the business's is the owner's;
-- completed and no-show are the owner's or an active staff member's); a completed/no-show mis-tap corrected within 7
-- days of the start (too_late; section_busy when a no-show's section was booked again since); otherwise only from
-- confirmed (invalid_transition): the customer before the start (too_late; late_cancel inside the venue's free-cancel
-- hours), the owner at any time, completed or no-show from the start on (too_early).
create function set_venue_booking_status(p_id uuid, p_status booking_status) returns void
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
    update venue_bookings set status = p_status, cancelled_at = now() where id = k.id;
  else
    if now() < k.starts_at then raise exception 'APP:too_early'; end if;
    update venue_bookings set status = p_status where id = k.id;
  end if;
end $$;

-- ---------------------------------------------------------------- notifications
alter table notifications add column venue_booking_id uuid references venue_bookings(id) on delete cascade;
create index notifications_venue_booking_idx on notifications (venue_booking_id) where venue_booking_id is not null;

-- _queue for a venue booking: once per kind, channel and recipient.
create function _queue_venue(p_kind notification_kind, p_channel text, p_user uuid, p_phone text, p_booking uuid,
                             p_business uuid, p_after timestamptz) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_channel = 'push' and p_user is null then return; end if;
  if p_channel = 'sms' and coalesce(p_phone, '') = '' then return; end if;
  insert into notifications (kind, channel, user_id, phone, venue_booking_id, business_id, send_after)
  select p_kind, p_channel, p_user, p_phone, p_booking, p_business, p_after
   where not exists (
     select 1 from notifications x
      where x.kind = p_kind and x.channel = p_channel and x.venue_booking_id = p_booking
        and x.user_id is not distinct from p_user and x.phone is not distinct from p_phone);
end $$;

-- The booker hears of the confirmation (push and SMS), of a reminder 24 hours before (not when the session is barely more
-- than a day away: it would arrive minutes after the confirmation) and of the venue's cancellation; the owner of a new
-- booking and of the customer's cancellation. The texts are rendered at send time by _notif_text.
create function _notify_venue_booking() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
begin
  select owner_id into v_owner from businesses where id = new.business_id;
  if tg_op = 'INSERT' then
    if new.status <> 'confirmed' then return new; end if;
    perform _queue_venue('booking_confirmed', 'push', new.booked_by, null, new.id, new.business_id, now());
    perform _queue_venue('booking_confirmed', 'sms', new.booked_by, new.person_phone, new.id, new.business_id, now());
    if new.starts_at > now() + interval '30 hours' then
      perform _queue_venue('reminder_24h', 'push', new.booked_by, null, new.id, new.business_id, new.starts_at - interval '24 hours');
      perform _queue_venue('reminder_24h', 'sms', new.booked_by, new.person_phone, new.id, new.business_id,
                           new.starts_at - interval '24 hours');
    end if;
    perform _queue_venue('new_booking', 'push', v_owner, null, new.id, new.business_id, now());
  elsif new.status is distinct from old.status then
    if new.status = 'cancelled_by_business' then
      perform _queue_venue('cancelled_by_business', 'push', new.booked_by, null, new.id, new.business_id, now());
      perform _queue_venue('cancelled_by_business', 'sms', new.booked_by, new.person_phone, new.id, new.business_id, now());
    elsif new.status = 'cancelled_by_customer' then
      perform _queue_venue('cancelled_by_customer', 'push', v_owner, null, new.id, new.business_id, now());
    end if;
  end if;
  return new;
exception when others then
  -- A notification must never undo the booking or the cancellation itself.
  raise warning 'notify_venue_booking %: %', new.id, sqlerrm;
  return new;
end $$;
create trigger notify_venue_booking after insert or update of status on venue_bookings
  for each row execute function _notify_venue_booking();

-- ---------------------------------------------------------------- messages
-- 0039's _notif_text with the venue booking texts: a row naming a venue booking renders from it, the session in place
-- of the service (confirmation, the reminder the day before, the venue's cancellation, the owner's new booking and the
-- customer's cancellation), opening /venue-booking/<id> (the owner's: /biz/venue-booking/<id>); nothing when it is no
-- longer true. Every other kind is unchanged.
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
    biz := case when en and coalesce(b.name_en, '') <> '' then b.name_en else b.name_ar end;
    select case when en and coalesce(s.name_en, '') <> '' then s.name_en else s.name_ar end into svc
      from venue_sessions s where s.id = vk.session_id;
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

-- ---------------------------------------------------------------- discovery
-- 0037's search_businesses with venues: listed for any gender (a venue is booked for an event), "from" the lowest base
-- price of an offered section (a capacity, an active session), listed only when something is offered; a date finds a
-- venue with a free section in an active session that day (venue_availability), and needs no gender when searching
-- venues. Other categories are unchanged.
create or replace function search_businesses(
  p_category text default null,
  p_city_id uuid default null,
  p_person_gender gender default null,
  p_female_staff boolean default false,
  p_max_price numeric default null,
  p_day date default null,
  p_limit int default 20,
  p_offset int default 0,
  p_query text default null
) returns table (
  business_id uuid, name_ar text, name_en text, category_slug text, city_id uuid,
  district text, serves serves, min_price numeric, has_female_staff boolean, cover_path text
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(_ar_norm(p_query), '');
begin
  if p_day is not null and p_person_gender is null and p_category is distinct from 'venue' then
    raise exception 'APP:gender_required';
  end if;
  return query
  select b.id, b.name_ar, b.name_en, b.category_slug, b.city_id, b.district, b.serves,
         m.min_price,
         exists (select 1 from staff st
                  where st.business_id = b.id and st.active and st.gender = 'female'),
         (select bp.path from business_photos bp
           where bp.business_id = b.id order by bp.sort_order, bp.created_at limit 1)
    from businesses b
    cross join lateral (
      select case when b.category_slug = 'venue'
             then (select min(least(vp.weekday_price, vp.weekend_price))
                     from venue_prices vp
                     join venue_sessions vs on vs.id = vp.session_id and vs.active
                     join sections sc on sc.id = vp.section_id and sc.capacity is not null
                    where vp.business_id = b.id)
             else (select min(sv.price)
                     from services sv
                     join sections sc on sc.id = sv.section_id
                    where sv.business_id = b.id and sv.active
                      and (p_person_gender is null or sc.gender = p_person_gender or b.category_slug = 'pet_clinic'))
             end as min_price
    ) m
   where b.status = 'approved'
     and (case when b.category_slug = 'venue' then m.min_price is not null
               else exists (select 1 from services sv where sv.business_id = b.id and sv.active) end)
     and (v_q is null or strpos(_ar_norm(b.name_ar), v_q) > 0 or strpos(_ar_norm(b.name_en), v_q) > 0)
     and (p_category is null or b.category_slug = p_category)
     and (p_city_id is null or b.city_id = p_city_id)
     and (p_person_gender is null or b.category_slug in ('pet_clinic', 'venue') or exists (
            select 1 from sections sc where sc.business_id = b.id and sc.gender = p_person_gender))
     and (p_person_gender is null or m.min_price is not null)
     and (coalesce(p_female_staff, false) is false or exists (
            select 1 from staff st
             where st.business_id = b.id and st.active and st.gender = 'female'))
     and (p_max_price is null or m.min_price <= p_max_price)
     and (p_day is null
          or (b.category_slug = 'venue' and exists (select 1 from venue_availability(b.id, p_day) a where a.free))
          or (b.category_slug <> 'venue' and exists (
            select 1 from services sv
              join sections sc on sc.id = sv.section_id
             where sv.business_id = b.id and sv.active and (sc.gender = p_person_gender or b.category_slug = 'pet_clinic')
               and exists (select 1 from slots_on_date(sv.id, p_day, p_person_gender)))))
   order by b.name_ar, b.id
   limit greatest(1, least(coalesce(p_limit, 20), 50))
   offset greatest(0, coalesce(p_offset, 0));
end $$;

-- ---------------------------------------------------------------- admin
-- 0037's admin_businesses with venue_type at the end of each row (null for other categories); upcoming counts a
-- venue's upcoming confirmed venue bookings too.
drop function admin_businesses(business_status);

create function admin_businesses(p_status business_status default null)
returns table (business_id uuid, name_ar text, name_en text, category_slug text, city_id uuid, district text,
               serves serves, status business_status, status_note text, cr_number text, phone text,
               owner_name text, owner_phone text, services int, staff int, photos int, upcoming int,
               created_at timestamptz, status_changed_at timestamptz, vet_licence text, venue_type text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'APP:auth_required'; end if;
  if not coalesce(is_admin(), false) then raise exception 'APP:forbidden'; end if;
  return query
  select b.id, b.name_ar, b.name_en, b.category_slug, b.city_id, b.district, b.serves, b.status, b.status_note,
         b.cr_number, b.phone, coalesce(p.full_name, ''), p.phone,
         (select count(*)::int from services s where s.business_id = b.id and s.active),
         (select count(*)::int from staff m where m.business_id = b.id and m.active),
         (select count(*)::int from business_photos ph where ph.business_id = b.id),
         (select count(*)::int from bookings k where k.business_id = b.id and k.status = 'confirmed' and k.starts_at >= now())
         + (select count(*)::int from venue_bookings v where v.business_id = b.id and v.status = 'confirmed' and v.starts_at >= now()),
         b.created_at, b.status_changed_at, b.vet_licence, b.venue_type
    from businesses b
    left join profiles p on p.id = b.owner_id
   where p_status is null or b.status = p_status
   order by (b.status <> 'pending'),
            case when b.status = 'pending' then b.created_at end,
            b.name_ar, b.id;
end $$;

-- ---------------------------------------------------------------- account deletion
-- 0037's delete_my_account: a business with venue bookings is not deleted with the account (owns_business); the
-- person's upcoming venue bookings are cancelled as by the customer (the venue is told, the sections are freed), and
-- every venue booking they made, and every past one carrying their number, keeps that the event happened, not who
-- booked it.
create or replace function delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
begin
  if v_uid is null then raise exception 'APP:auth_required'; end if;
  -- A listed business, or one with any booking, cannot be left without an owner: the team closes or hands it over.
  -- A registration still waiting or rejected, never booked, goes with the account.
  if exists (select 1 from businesses b
              where b.owner_id = v_uid
                and (b.status not in ('pending', 'rejected') or exists (select 1 from bookings k where k.business_id = b.id)
                     or exists (select 1 from venue_bookings v where v.business_id = b.id))) then
    raise exception 'APP:owns_business';
  end if;
  select phone into v_phone from profiles where id = v_uid;

  -- Upcoming bookings they made are cancelled as by the customer (the business is told by the notification trigger).
  update bookings set status = 'cancelled_by_customer', cancelled_at = now()
   where booked_by = v_uid and status in ('confirmed', 'pending_payment') and starts_at > now();
  -- Home-visit locations go with the person: on every booking they made (the location came from their device), and
  -- on the past bookings that carry their number. An upcoming visit someone else booked for them keeps its address.
  update bookings set home_lat = null, home_lng = null, home_address = null
   where booked_by = v_uid
      or (v_phone is not null and person_phone = v_phone and starts_at <= now());
  -- The business keeps that an appointment happened, not who it was for: their own bookings, and past bookings that
  -- carry their number whoever made them (a walk-in, a relative). Upcoming bookings others made for them stand.
  update bookings set person_name = 'عميل محذوف', person_phone = null, notes = ''
   where ((booked_by = v_uid and for_self)
      or (v_phone is not null and person_phone = v_phone and starts_at <= now()))
     and pet_id is null
     and not (booked_by = v_uid and exists (select 1 from businesses b where b.id = bookings.business_id and b.category_slug = 'pet_clinic'));
  -- A group's guests carry the booker's number, not their own: it goes with the booker.
  update bookings set person_phone = null where booked_by = v_uid and group_id is not null and not for_self;
  -- A pet's bookings keep the pet's name only: the booker's number and notes go with the booker. At a pet clinic every
  -- booking they made is for a pet, also once the pet itself was deleted (its link is gone then).
  update bookings set person_phone = null, notes = ''
   where booked_by = v_uid
     and (pet_id is not null
          or exists (select 1 from businesses b where b.id = bookings.business_id and b.category_slug = 'pet_clinic'));
  -- Bookings made for a guest keep the guest's details (the guest's data and the business's record).
  update bookings set booked_by = null where booked_by = v_uid;
  -- Venue bookings are in the booker's own name and number: upcoming ones are cancelled as by the customer (the venue is
  -- told by the notification trigger; the sections are freed), and the venue keeps that each event happened, not who
  -- booked it: every one they made, and past ones that carry their number.
  update venue_bookings set status = 'cancelled_by_customer', cancelled_at = now()
   where booked_by = v_uid and status in ('confirmed', 'pending_payment') and starts_at > now();
  update venue_bookings set person_name = 'عميل محذوف', person_phone = null, notes = ''
   where booked_by = v_uid or (v_phone is not null and person_phone = v_phone and starts_at <= now());
  update venue_bookings set booked_by = null where booked_by = v_uid;
  -- Businesses' private notes about this person.
  if v_phone is not null then delete from client_notes where phone = v_phone; end if;
  -- Packages bought in the shop stay as the business's record, without the person.
  if v_phone is not null then update packages set phone = null, person_name = 'عميل محذوف' where phone = v_phone; end if;

  -- A linked staff entry stays with the business, unlinked, without their photo or number; invitations to their
  -- number lose it too.
  insert into storage_cleanup (path)
  select s.photo_path from staff s where s.profile_id = v_uid and s.photo_path is not null
  on conflict (path) do nothing;
  update staff set profile_id = null, show_photo = false, photo_path = null, phone = null where profile_id = v_uid;
  if v_phone is not null then update staff set phone = null where phone = v_phone; end if;

  -- Their unbooked registrations (checked above) and everything under them; photo files are queued for removal.
  insert into storage_cleanup (path)
  select p.path from business_photos p join businesses b on b.id = p.business_id where b.owner_id = v_uid
  union
  select s.photo_path from staff s join businesses b on b.id = s.business_id where b.owner_id = v_uid and s.photo_path is not null
  on conflict (path) do nothing;
  delete from businesses where owner_id = v_uid;

  -- Their pets; each pet's photo is queued by its delete, and anything else left in their folder here.
  insert into storage_cleanup (bucket, path)
  select 'pets', o.name from storage.objects o where o.bucket_id = 'pets' and o.name like v_uid::text || '/%'
  on conflict (path) do nothing;
  delete from pets where owner_id = v_uid;

  -- The sign-in account; the profile, device tokens and the person's notifications go with it.
  delete from auth.users where id = v_uid;
end $$;

-- ---------------------------------------------------------------- privileges
-- Internal helpers and triggers: nobody but the owner. Client functions: anon may execute the signed-in ones only to
-- receive APP:auth_required; venue_availability is public. admin_businesses was dropped to change its result: the same
-- privileges as before.
revoke all on function _guard_venue_business() from public, anon, authenticated;
revoke all on function _guard_section_capacity() from public, anon, authenticated;
revoke all on function _freeze_venue_terms() from public, anon, authenticated;
revoke all on function _venue_times(date, time, time) from public, anon, authenticated;
revoke all on function _venue_price(uuid, uuid, date) from public, anon, authenticated;
revoke all on function _venue_section_free(uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function _venue_for_owner(uuid) from public, anon, authenticated;
revoke all on function _queue_venue(notification_kind, text, uuid, text, uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function _notify_venue_booking() from public, anon, authenticated;
revoke all on function _notif_text(uuid, timestamptz) from public, anon, authenticated;
revoke all on function save_venue_section(uuid, int) from public, anon, authenticated;
revoke all on function save_venue_session(uuid, text, text, time, time, boolean, uuid) from public, anon, authenticated;
revoke all on function save_venue_prices(uuid, uuid, numeric, numeric) from public, anon, authenticated;
revoke all on function save_venue_override(uuid, date, date, uuid, uuid, boolean, numeric, text, uuid) from public, anon, authenticated;
revoke all on function delete_venue_override(uuid) from public, anon, authenticated;
revoke all on function save_venue_addon(uuid, text, text, numeric, boolean, boolean, uuid) from public, anon, authenticated;
revoke all on function publish_venue_terms(uuid, text) from public, anon, authenticated;
revoke all on function venue_availability(uuid, date) from public, anon, authenticated;
revoke all on function create_venue_booking(uuid, date, uuid, uuid[], int, jsonb, uuid, text, numeric) from public, anon, authenticated;
revoke all on function my_venue_bookings(boolean, int, int) from public, anon, authenticated;
revoke all on function business_venue_bookings(uuid, timestamptz, timestamptz, boolean) from public, anon, authenticated;
revoke all on function set_venue_booking_status(uuid, booking_status) from public, anon, authenticated;
revoke all on function admin_businesses(business_status) from public, anon, authenticated;
grant execute on function save_venue_section(uuid, int) to anon, authenticated;
grant execute on function save_venue_session(uuid, text, text, time, time, boolean, uuid) to anon, authenticated;
grant execute on function save_venue_prices(uuid, uuid, numeric, numeric) to anon, authenticated;
grant execute on function save_venue_override(uuid, date, date, uuid, uuid, boolean, numeric, text, uuid) to anon, authenticated;
grant execute on function delete_venue_override(uuid) to anon, authenticated;
grant execute on function save_venue_addon(uuid, text, text, numeric, boolean, boolean, uuid) to anon, authenticated;
grant execute on function publish_venue_terms(uuid, text) to anon, authenticated;
grant execute on function venue_availability(uuid, date) to anon, authenticated;
grant execute on function create_venue_booking(uuid, date, uuid, uuid[], int, jsonb, uuid, text, numeric) to anon, authenticated;
grant execute on function my_venue_bookings(boolean, int, int) to anon, authenticated;
grant execute on function business_venue_bookings(uuid, timestamptz, timestamptz, boolean) to anon, authenticated;
grant execute on function set_venue_booking_status(uuid, booking_status) to anon, authenticated;
grant execute on function admin_businesses(business_status) to anon, authenticated;
