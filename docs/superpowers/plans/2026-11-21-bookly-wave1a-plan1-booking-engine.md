# Bookly Wave 1a · Plan 1 of 4 · Booking Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A tested Postgres schema and date library that enforce every Bookly booking rule for slot categories (barbers, spas, event services), with no app on top yet.

**Architecture:** All booking rules live in Postgres (Supabase). Customers and businesses never insert bookings directly; they call `create_booking`, `create_walk_in`, and `set_booking_status`, which re-check every rule under a per-business lock, backed by exclusion constraints. Prayer times and Ramadan/Eid dates are computed in TypeScript (`packages/core`) and stored in tables the database reads, so slot logic stays in SQL and an admin can adjust dates.

**Tech Stack:** Node 22 · npm workspaces · Supabase Postgres SQL migrations · PGlite 0.3.x with `btree_gist` for in-process database tests · `node --test` · TypeScript + Vitest + `adhan` in `packages/core`.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` (§7 cultural rules, §8.1–8.5, §12). Reference prototype: `~/myproject` (BookAll); read `supabase/tests/booking-logic.test.mjs` there for the PGlite harness pattern. Do not copy its schema.

**Wave 1a plans:** 1 Booking engine (this) → 2 Customer app → 3 Business mode → 4 Admin panel and notifications. Plans 2–4 are written after this one is built, against its real interfaces (outline in the last section).

## Global Constraints

- The app name is on hold (owner, 2026-11-21). "Bookly" is a working title: do not put it in code identifiers, error codes, package names, or database objects. Use the neutral `APP:` error prefix and the `@app/*` package scope.
- Timezone is `Asia/Riyadh` everywhere; all instants are `timestamptz`. Currency is SAR; prices are `numeric(10,2)`, VAT-inclusive.
- Weekdays are `0 = Sunday … 6 = Saturday`.
- Every error raised to a client is `raise exception 'APP:<code>'` with a code from the list in Task 5. No free-text errors.
- Every function callable by clients is `security definer set search_path = public` and checks `auth.uid()` itself.
- Functions whose names start with `_` are internal: clients must not be able to execute them (Task 8 revokes this). Tests call them as superuser.
- A booking always has a specific `staff_id`. There are no unassigned bookings.
- Breaks are modelled as gaps between shifts. Eid closures use `time_off`; Eid special hours use `shift_overrides`.
- Gender values are `'male' | 'female'`. The gender checked is that of the person being served.
- Wave 1a has no online payment: no holds, no deposits. `pending_payment` exists in the status enum but nothing sets it.
- Migrations are plain SQL files applied in filename order. Never edit a migration after its task is committed; add a new one.
- Database tests must not depend on the real date: fixtures use 2030-01-06 (Sunday) and 2030-01-11 (Friday) with `max_days_ahead = 36500`.
- Commit messages end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Review Focus

1. **Shifts that cross midnight** (a barber open 16:00–01:00, common in Ramadan): slots after midnight must be offered under the business day they belong to, and be bookable. → tests in Tasks 3 and 5.
2. **A long service that meets two prayers** (starts before Maghrib, still running at Isha): each pause must be added, including a prayer that only falls inside the booking because of the first pause. → Task 4.
3. **Two people taking the last slot at the same instant:** the second must fail even if application checks are bypassed. → Task 6 (direct insert against the exclusion constraint).
4. **A customer who never set a gender** tries to book: a clear `gender_required` error, never a booking into the wrong section. → Task 6.
5. **Missing prayer data** (calendar not generated for that day) at a business that closes for prayer: offer no slots and refuse bookings, rather than silently ignoring prayer. → Tasks 4 and 5.

---

## File Structure

```
bookly/
  package.json                      npm workspaces root; scripts: test:db, test:core, test
  .gitignore
  supabase/
    migrations/
      0001_reference.sql            extensions, enums, cities, categories, calendar_periods, prayer_times, profiles
      0002_business.sql             businesses, sections, staff, rooms, services, staff_services, guard triggers
      0003_schedule.sql             shifts, shift_overrides, time_off, _staff_shifts
      0004_prayer.sql               _prayer_windows, _booking_end
      0005_slots.sql                bookings table + constraints, _slot_check, available_slots
      0006_booking.sql              create_booking, create_walk_in
      0007_status.sql               set_booking_status
      0008_security.sql             RLS, grants, staff_public view, business_bookings, admin + staff-link functions
      0009_search.sql               search_businesses
    seed/calendar.sql               generated prayer_times + calendar_periods (Task 10)
    tests/
      helpers.mjs                   makeDb, as, expectCode, ry
      fixture.mjs                   seedFixture
      01-reference.test.mjs … 10-seed.test.mjs
  packages/core/
    package.json  tsconfig.json
    src/hijri.ts  src/prayer.ts  src/periods.ts  src/index.ts
    src/*.test.ts
    scripts/generate-calendar.ts
```

### Shared test fixture (defined in Task 1–2, extended as tables appear)

`seedFixture(db)` inserts as superuser and returns an object of ids. All times are Riyadh local.

| Key | What |
|---|---|
| users | `OWNER`, `OWNER2`, `STAFF_USER` (phone `+966500000001`), `CUST_M` (male), `CUST_F` (female), `CUST_NOGENDER`, `ADMIN` (`is_admin`) |
| city | `BURAYDAH`; `prayer_times` rows for 2030-01-06 and 2030-01-11: fajr 05:30, dhuhr 12:00, asr 15:00, maghrib 17:30, isha 19:00 |
| `BARBER` | category `barber`, serves `men`, approved, owner `OWNER`, `closes_for_prayer = true`, `prayer_minutes = 30`, `jumuah_minutes = 60`, `slot_interval_min = 30`, `min_notice_min = 0`, `max_days_ahead = 36500`. Staff `S1`, `S2` (male; `S1.phone = '0500000001'`). Service `HAIRCUT` (30 min, buffer 0, 40.00, both staff). Shifts: `S1` Sunday 09:00–12:30 and 16:00–01:00; `S2` Sunday 16:00–22:00; `S1` Friday 09:00–14:00 |
| `SPA` | category `spa`, serves `both`, approved, owner `OWNER2`, `closes_for_prayer = false`, interval 30. Sections `SPA_M`, `SPA_F`. Staff `TM` (male, `SPA_M`), `TF` (female, `SPA_F`). Rooms `RM1` (`SPA_M`), `RF1` (`SPA_F`). Services `MASSAGE_M` and `MASSAGE_F`: 60 min, buffer 15, 200.00, `needs_room`, `same_gender_staff`. Both staff Sunday 10:00–18:00 |
| `SALON` | category `event_service`, serves `women`, approved, owner `OWNER2`, `closes_for_prayer = true`, 30/60 minutes, interval 30. Staff `ARTIST` (female, `show_photo = false`). Service `BRIDAL` (180 min, `through_prayer = true`, 1500.00). Shift Sunday 13:00–23:00 |
| `PENDING_BIZ` | category `barber`, status `pending`, owner `OWNER2` |

---

### Task 1: Repository, test harness, reference tables

**Files:**
- Create: `package.json`, `.gitignore`, `supabase/migrations/0001_reference.sql`, `supabase/tests/helpers.mjs`, `supabase/tests/fixture.mjs`, `supabase/tests/01-reference.test.mjs`

**Interfaces:**
- Produces (`helpers.mjs`):
  - `makeDb(): Promise<PGlite>` — new PGlite with the `btree_gist` extension, roles `anon` and `authenticated`, schema `auth` with `auth.users(id uuid primary key, phone text, raw_user_meta_data jsonb default '{}')` and `auth.uid()` reading `request.jwt.claim.sub`; applies every file in `supabase/migrations` in name order; then grants schema usage and table privileges (not function privileges) to both roles, as Supabase does. Calling `db.query` directly runs as superuser; tests use that for fixtures and for `_`-prefixed helpers.
  - `as(db, uid | null, sql, params?): Promise<QueryResult>` — runs as that user (`authenticated`) or as `anon` when null, then resets the role.
  - `expectCode(promise, code): Promise<void>` — asserts rejection whose message contains `APP:<code>`.
  - `ry(local: string): string` — `'2030-01-06 09:00'` → `'2030-01-06T09:00:00+03:00'`.
- Produces (SQL):
  - Types `gender ('male','female')`, `serves ('men','women','both')`, `business_status ('pending','approved','rejected','suspended')`, `booking_status ('pending_payment','confirmed','completed','no_show','cancelled_by_customer','cancelled_by_business')`, `booking_source ('app','walk_in')`, `schedule_kind ('regular','ramadan')`, `period_kind ('ramadan','eid_fitr','eid_adha')`.
  - `cities(id uuid pk, slug text unique, name_ar, name_en, lat double precision, lng double precision)` seeded with `buraydah` (26.3260, 43.9750), `unaizah` (26.0840, 43.9935), `ar-rass` (25.8694, 43.4973).
  - `categories(slug text pk, name_ar, name_en, sort_order int)` seeded with `barber`, `spa`, `event_service`.
  - `calendar_periods(id uuid pk, kind period_kind, starts_on date, ends_on date, check (ends_on >= starts_on))`.
  - `prayer_times(city_id, day date, fajr, dhuhr, asr, maghrib, isha timestamptz, primary key (city_id, day))`.
  - `profiles(id uuid pk references auth.users on delete cascade, full_name text default '', phone text, gender gender, locale text default 'ar' check in ('ar','en'), hijri_first boolean default true, is_admin boolean default false, created_at)`.
  - Trigger on `auth.users` insert creating the profile with `phone` normalised by `normalize_phone`.
  - `normalize_phone(text) returns text` — Saudi mobiles to E.164: `0500000001`, `500000001`, `966500000001`, `+966 50 000 0001` all → `+966500000001`; anything else returned trimmed.
  - `is_admin() returns boolean`.
  - Trigger on `profiles` update: `phone` and `is_admin` cannot be changed by a non-admin caller (`APP:forbidden`).

- [ ] **Step 1: Scaffold.** Root `package.json` with `"workspaces": ["packages/*"]`, `"type": "module"`, devDependency `@electric-sql/pglite@^0.3`, scripts `"test:db": "node --test supabase/tests/"`, `"test:core": "npm test -w packages/core"`, `"test": "npm run test:db && npm run test:core"`. `.gitignore`: `node_modules`, `.env*`, `.expo`, `dist`. Run `npm install`.
- [ ] **Step 2: Write `helpers.mjs` and the failing tests** in `01-reference.test.mjs`:
  - `btree_gist works`: creating a table with `exclude using gist (a with =, r with &&)` (uuid, tstzrange) succeeds.
  - `seeds`: `select count(*) from cities` = 3; `categories` = 3.
  - `profile is created with a normalised phone`: insert `auth.users(id, phone '0500000001')` → `profiles.phone = '+966500000001'`.
  - `normalize_phone`: the four forms above all equal `+966500000001`.
  - `user cannot make themselves admin`: `as(db, U, "update profiles set is_admin = true where id = $1")` → `expectCode(..., 'forbidden')`.
  - `user can set own gender and locale`: update succeeds and reads back.
- [ ] **Step 3: Run** `npm run test:db` → FAIL (no migration).
- [ ] **Step 4: Write `0001_reference.sql`** to the interface above.
- [ ] **Step 5: Run** `npm run test:db` → all pass.
- [ ] **Step 6: Commit** the scaffold together with the existing `docs/` (spec and plan): `chore: repo scaffold, db test harness, reference tables`.

### Task 2: Businesses, sections, staff, rooms, services

**Files:**
- Create: `supabase/migrations/0002_business.sql`, `supabase/tests/02-business.test.mjs`
- Modify: `supabase/tests/fixture.mjs` (users, city, the four businesses with staff, rooms, services)

**Interfaces:**
- Consumes: Task 1 types, `is_admin()`, `normalize_phone`.
- Produces:
  - `businesses(id, owner_id → auth.users, category_slug, name_ar, name_en default '', description default '', city_id, district default '', address default '', lat, lng, phone, cr_number text not null, serves serves not null, status business_status default 'pending', hide_staff_photos boolean default false, closes_for_prayer boolean default true, prayer_minutes int default 30 check 10..60, jumuah_minutes int default 60 check 30..120, slot_interval_min int default 15 check in (5,10,15,20,30,60), min_notice_min int default 30 check >= 0, max_days_ahead int default 60 check > 0, cancel_free_hours int default 2 check >= 0, created_at)`.
  - `sections(id, business_id, gender gender, unique (business_id, gender), unique (id, business_id))`. A trigger on business insert creates them: `men` → male; `women` → female; `both` → both.
  - `staff(id, business_id, section_id, profile_id → profiles null, name, title default '', phone text, gender gender not null, show_photo boolean default false, photo_path text, active boolean default true)`, composite FK `(section_id, business_id)` → `sections`; `phone` stored through `normalize_phone`; `staff.gender` must equal its section's gender (`APP:gender_section`).
  - `rooms(id, business_id, section_id, name, active default true)` with the same composite FK.
  - `services(id, business_id, section_id, name_ar, name_en default '', duration_min int check 5..720, buffer_min int default 0 check 0..120, price numeric(10,2) check >= 0, same_gender_staff boolean default false, through_prayer boolean default false, needs_room boolean default false, active boolean default true)` with the composite FK.
  - `staff_services(staff_id, service_id, primary key)`; a trigger rejects pairs from different businesses or different sections (`APP:invalid`).
  - `is_business_owner(p_business_id uuid) returns boolean`; `is_business_staff(p_business_id uuid) returns boolean` (true when a `staff` row of that business has `profile_id = auth.uid()` and is active).
  - Guard trigger on `businesses`: on insert by a non-admin, `status` is forced to `'pending'` and `owner_id` to `auth.uid()`; on update by a non-admin, changing `status`, `owner_id`, or `serves` raises `APP:forbidden`.

- [ ] **Step 1: Write the failing tests:**
  - `new business is always pending`: `as(OWNER)` inserts with `status 'approved'` → stored status `pending`, `owner_id = OWNER`.
  - `sections follow serves`: fixture `BARBER` has 1 male section; `SPA` has 2; `SALON` has 1 female.
  - `owner cannot approve own business`: update status → `forbidden`.
  - `owner cannot change serves` → `forbidden`.
  - `staff gender must match section`: insert female staff into `BARBER`'s section → `gender_section`.
  - `service and staff from different sections cannot be linked`: `TM` + `MASSAGE_F` → `invalid`.
  - `staff phone is normalised`: `S1.phone = '+966500000001'`.
  - `is_business_owner`: true for `OWNER` on `BARBER`, false for `OWNER2`.
- [ ] **Step 2: Run** `npm run test:db` → new tests FAIL.
- [ ] **Step 3: Write `0002_business.sql`** and the fixture rows.
- [ ] **Step 4: Run** → all pass.
- [ ] **Step 5: Commit** `feat(db): businesses, sections, staff, rooms, services`.

### Task 3: Schedules

**Files:**
- Create: `supabase/migrations/0003_schedule.sql`, `supabase/tests/03-schedule.test.mjs`
- Modify: `supabase/tests/fixture.mjs` (shifts)

**Interfaces:**
- Produces:
  - `shifts(id, staff_id, schedule schedule_kind default 'regular', weekday smallint 0..6, start_time time, end_time time, check (start_time <> end_time))`. `end_time < start_time` means the shift ends the next day.
  - `shift_overrides(id, staff_id, day date, start_time time, end_time time)` — if a staff member has any rows for a day, they replace that day's weekly shifts. Same midnight rule.
  - `time_off(id, business_id, staff_id uuid null, starts_at timestamptz, ends_at timestamptz, reason text default '', check (ends_at > starts_at))` — `staff_id` null means the whole business.
  - `_staff_shifts(p_staff_id uuid, p_day date) returns table (shift_start timestamptz, shift_end timestamptz)` — resolution order: overrides for that day; else `ramadan` shifts for that weekday when `p_day` is inside a `calendar_periods` row of kind `ramadan` **and** the staff member has at least one `ramadan` shift on any weekday; else `regular` shifts. Local times are converted with `Asia/Riyadh`. Rows are ordered by `shift_start`. `time_off` is **not** applied here (Task 5 does that).

- [ ] **Step 1: Write the failing tests** (`2030-01-06` is a Sunday):
  - `split shifts`: `_staff_shifts(S1, '2030-01-06')` returns 2 rows: `09:00–12:30` and `16:00–(Jan 7) 01:00`, compared against `ry(...)`.
  - `overnight shift ends next day`: the second row's `shift_end = ry('2030-01-07 01:00')`.
  - `no shifts on a day off`: `_staff_shifts(S1, '2030-01-07')` returns 0 rows.
  - `ramadan schedule applies only inside the period`: add a `ramadan` shift for `S2` Sunday 21:00–03:00 and a period `ramadan 2030-01-05..2030-02-03`. Sunday 2030-01-06 → `21:00–(Jan 7) 03:00`; Sunday 2030-02-10 → regular `16:00–22:00`.
  - `staff without ramadan shifts keep regular hours in Ramadan`: `S1` on 2030-01-06 with that period still returns the two regular rows.
  - `override replaces the day`: override `S1` 2030-01-06 `10:00–11:00` → exactly 1 row.
- [ ] **Step 2: Run** → FAIL. **Step 3: Write `0003_schedule.sql`.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `feat(db): shifts, overrides, time off, shift resolution`.

### Task 4: Prayer windows and booking end time

**Files:**
- Create: `supabase/migrations/0004_prayer.sql`, `supabase/tests/04-prayer.test.mjs`

**Interfaces:**
- Consumes: `prayer_times`, `businesses.closes_for_prayer / prayer_minutes / jumuah_minutes / city_id`, `services.duration_min / through_prayer`.
- Produces:
  - `_prayer_windows(p_business_id uuid, p_from timestamptz, p_to timestamptz) returns table (win_start timestamptz, win_end timestamptz)` — one window per prayer, starting at the prayer time and lasting `prayer_minutes`; Friday dhuhr lasts `jumuah_minutes`. Returns windows overlapping `[p_from, p_to)`, ordered. Returns nothing when `closes_for_prayer` is false.
  - `_prayer_data_ok(p_business_id uuid, p_from timestamptz, p_to timestamptz) returns boolean` — true when `closes_for_prayer` is false, or `prayer_times` has a row for the business's city for every Riyadh date touched by `[p_from, p_to)`.
  - `_booking_end(p_service_id uuid, p_start timestamptz) returns timestamptz` — the end of service including prayer pauses, or **null** when the start is not allowed.

**Algorithm for `_booking_end`** (the signature does not determine this):
```
end := p_start + duration
if not _prayer_data_ok(business, p_start, end + 24h)      -> null
if p_start falls inside any window                        -> null
if service.through_prayer is false:
    if any window overlaps [p_start, end)                 -> null
    return end
for each window W ordered by start, with W.start >= p_start:
    exit when W.start >= end
    end := end + (W.end - W.start)       -- may pull the next window into range
return end
```

- [ ] **Step 1: Write the failing tests:**
  - `windows`: `BARBER`, Sunday 00:00–24:00 → 5 windows; dhuhr is `12:00–12:30`.
  - `jumuah is longer`: Friday 2030-01-11 dhuhr window is `12:00–13:00`.
  - `no windows when the business stays open`: `SPA` → 0 rows.
  - `short service cannot overlap prayer`: `_booking_end(HAIRCUT, ry('2030-01-06 11:45'))` is null; at `11:30` it is `12:00`.
  - `cannot start during prayer`: `_booking_end(BRIDAL, ry('2030-01-06 17:45'))` is null.
  - `long service pauses for two prayers`: `_booking_end(BRIDAL, ry('2030-01-06 16:00'))` = `ry('2030-01-06 20:00')` (19:00 + 30 for Maghrib = 19:30, which now reaches Isha at 19:00, + 30 = 20:00).
  - `long service with no prayer in range`: `_booking_end(BRIDAL, ry('2030-01-06 13:00'))`: 16:00 base, Asr at 15:00 adds 30 → `16:30`.
  - `missing prayer data fails closed`: `_booking_end(HAIRCUT, ry('2030-01-08 10:00'))` (no `prayer_times` row) is null; `_booking_end(MASSAGE_M, ry('2030-01-08 10:00'))` = `11:00` (spa stays open).
- [ ] **Step 2: Run** → FAIL. **Step 3: Write `0004_prayer.sql`.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `feat(db): prayer windows and booking end with pauses`.

### Task 5: Bookings table, slot check, available slots

**Files:**
- Create: `supabase/migrations/0005_slots.sql`, `supabase/tests/05-slots.test.mjs`

**Interfaces:**
- Consumes: `_staff_shifts`, `_booking_end`, `time_off`, Task 2 tables.
- Produces:
  - `bookings(id uuid pk, business_id, section_id, service_id, staff_id not null, room_id null, booked_by → profiles null, for_self boolean default true, person_name text not null, person_phone text, person_gender gender not null, source booking_source default 'app', starts_at timestamptz, ends_at timestamptz, busy_until timestamptz, price numeric(10,2), status booking_status default 'confirmed', late_cancel boolean default false, notes text default '', created_at, cancelled_at, check (starts_at < ends_at and ends_at <= busy_until))`.
  - A generated or helper predicate "active" = `status in ('pending_payment','confirmed','completed','no_show')`.
  - Exclusion constraints, both `where` active: `bookings_staff_no_overlap` on `(staff_id with =, tstzrange(starts_at, busy_until) with &&)`; `bookings_room_no_overlap` on `(room_id with =, tstzrange(starts_at, busy_until) with &&)` additionally `where room_id is not null`.
  - Indexes on `(business_id, starts_at)`, `(booked_by, starts_at)`, `(staff_id, starts_at)`.
  - `_slot_check(p_service_id uuid, p_staff_id uuid, p_start timestamptz, p_person_gender gender) returns text` — null when bookable, else the first failing code in this order:

| Order | Code | Condition |
|---|---|---|
| 1 | `unavailable` | service, staff member, or business missing or inactive, or business not `approved` |
| 2 | `staff_cannot` | no `staff_services` row |
| 3 | `gender_required` | `p_person_gender` is null |
| 4 | `gender_section` | person's gender ≠ the service's section gender |
| 5 | `gender_staff` | `same_gender_staff` and staff gender ≠ person's gender |
| 6 | `too_soon` | `p_start < now() + min_notice_min` |
| 7 | `too_far` | `p_start`'s Riyadh date > today + `max_days_ahead` |
| 8 | `prayer` | `_booking_end` is null |
| 9 | `not_on_shift` | `[p_start, end + buffer)` is not inside one `_staff_shifts` row for the day of `p_start` or the day before |
| 10 | `time_off` | a `time_off` row for the staff member or the whole business overlaps `[p_start, end + buffer)` |
| 11 | `staff_busy` | an active booking for the staff member overlaps `[p_start, end + buffer)` |
| 12 | `no_room` | `needs_room` and no active room in the section is free for `[p_start, end + buffer)` |

  - `available_slots(p_service_id uuid, p_day date, p_person_gender gender, p_staff_id uuid default null) returns table (slot_start timestamptz, slot_end timestamptz, staff_ids uuid[])` — candidates are every `slot_interval_min` from the start of each shift belonging to `p_day` (so after-midnight slots of an overnight shift are listed under `p_day`). A row is returned when `_slot_check` is null for at least one eligible staff member; `staff_ids` lists them all; `slot_end` is `_booking_end`. Ordered by `slot_start`. Callable by `anon`.

- [ ] **Step 1: Write the failing tests** (customer gender passed explicitly):
  - `barber day`: `available_slots(HAIRCUT, '2030-01-06', 'male', S1)` returns **22** rows: 09:00–11:30 (6) and 16:00–00:30 without 17:30 and 19:00 (16). First is `09:00`, last is `ry('2030-01-07 00:30')`.
  - `anyone merges staff`: without `p_staff_id`, the `16:00` row has `staff_ids` containing both `S1` and `S2`; the `09:00` row has only `S1`.
  - `after-midnight slot belongs to the business day`: `available_slots(HAIRCUT, '2030-01-07', 'male', S1)` returns 0 rows.
  - `friday`: `available_slots(HAIRCUT, '2030-01-11', 'male', S1)` has no slot from 11:45 to 12:59; `13:00` and `13:30` are present; `11:30` is present.
  - `wrong gender sees nothing`: `available_slots(HAIRCUT, '2030-01-06', 'female')` → 0 rows; `_slot_check(HAIRCUT, S1, 09:00, 'female')` = `gender_section`.
  - `gender order`: `_slot_check(HAIRCUT, S1, 09:00, null)` = `gender_required`.
  - `spa section and staff`: `_slot_check(MASSAGE_F, TF, 10:00, 'female')` is null; with `'male'` → `gender_section`.
  - `buffer must fit in shift`: `MASSAGE_M` (60 + 15) with shift ending 18:00: `16:30` is offered, `17:00` is not.
  - `time off blocks`: `time_off` for `S1` 09:00–10:00 → `09:00` and `09:30` missing for `S1`.
  - `business-wide time off blocks everyone`: `time_off` with null staff 16:00–17:00 → no 16:00 or 16:30 slot at all.
  - `missing prayer data offers nothing`: add an `S1` override on 2030-01-08 09:00–12:00 (no prayer row) → 0 rows.
  - `min notice`: set `min_notice_min = 60`; `_slot_check(HAIRCUT, S1, now() + 30 min, 'male')` = `too_soon`.
  - `max days ahead`: set `max_days_ahead = 30` → `_slot_check(…, ry('2030-01-06 09:00'), 'male')` = `too_far`.
  - `pending business`: a service at `PENDING_BIZ` → `unavailable`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Write `0005_slots.sql`.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `feat(db): bookings table, slot check, available slots`.

### Task 6: Creating bookings and walk-ins

**Files:**
- Create: `supabase/migrations/0006_booking.sql`, `supabase/tests/06-booking.test.mjs`

**Interfaces:**
- Consumes: `_slot_check`, `_booking_end`, `is_business_owner`, `is_business_staff`.
- Produces:
  - `create_booking(p_service_id uuid, p_start timestamptz, p_staff_id uuid default null, p_person_name text default null, p_person_phone text default null, p_person_gender gender default null, p_notes text default '') returns uuid`
    - Requires sign-in (`APP:auth_required`).
    - `p_person_name` null → booking for self: name, phone, gender come from the caller's profile. Otherwise for someone else: `for_self = false`, `p_person_gender` is required, phone is normalised.
    - Locks the business row `for update`, then runs `_slot_check`; raises `APP:<code>` on failure.
    - `p_staff_id` null → candidates are the active staff linked to the service. Among those passing `_slot_check`, picks the one with the fewest active bookings starting on that Riyadh date; ties broken by `staff.id`. If none pass: when every candidate failed with the same code, raise that code; otherwise (or with no candidates) `APP:staff_busy`. A missing or inactive service is `APP:unavailable`.
    - `needs_room` → assigns the free active room in the section with the lowest `name`.
    - Stores `ends_at = _booking_end`, `busy_until = ends_at + buffer`, `price = services.price`, `status = 'confirmed'`, `source = 'app'`.
  - `create_walk_in(p_service_id uuid, p_staff_id uuid, p_start timestamptz default now(), p_person_name text default '') returns uuid`
    - Caller must be the business owner, or the linked staff member acting for themselves (`APP:forbidden`).
    - Skips notice, max-days, prayer, shift, and time-off checks. `ends_at = p_start + duration`. Person gender = the section's gender. Still fails with `staff_busy` / `no_room` on overlap. `source = 'walk_in'`, `booked_by = null`.
  - Any exclusion-constraint violation inside these functions is caught and re-raised as `APP:staff_busy` or `APP:no_room`.

- [ ] **Step 1: Write the failing tests:**
  - `book for self`: `as(CUST_M) create_booking(HAIRCUT, ry('2030-01-06 09:00'), S1)` → row with `person_gender 'male'`, `for_self`, `price 40.00`, `ends_at 09:30`, `status confirmed`.
  - `slot disappears`: afterwards `available_slots(…, S1)` has 21 rows and no `09:00`.
  - `second customer is refused`: another user, same slot and staff → `staff_busy`.
  - `anyone picks the least busy`: with one `S1` booking at 16:00, `create_booking(HAIRCUT, 16:30)` without staff → assigned `S2`.
  - `anon cannot book` → `auth_required`.
  - `no gender on profile`: `as(CUST_NOGENDER)` → `gender_required`, and no row is inserted.
  - `woman cannot book the men's barber`: `as(CUST_F)`, with a staff member and with "anyone" → `gender_section` both times.
  - `booking for mother`: `as(CUST_M) create_booking(MASSAGE_F, ry('2030-01-06 10:00'), null, 'Umm Ahmad', '0555555555', 'female')` → `for_self false`, `person_phone '+966555555555'`, `staff_id = TF`, `room_id = RF1`.
  - `booking for someone needs their gender`: name given, gender null → `gender_required`.
  - `room runs out`: add a second female therapist `TF2` on the same shift and service; a booking at 10:00 with staff `TF` takes `RF1`; a second at 10:00 with staff `TF2` → `no_room`.
  - `buffer blocks the next slot`: after a `MASSAGE_M` booking at 10:00 (busy until 11:15), `11:00` for `TM` → `staff_busy`; `11:30` succeeds.
  - `overnight slot is bookable`: `create_booking(HAIRCUT, ry('2030-01-07 00:30'), S1)` succeeds.
  - `through-prayer booking stores the paused end`: `as(CUST_F) create_booking(BRIDAL, ry('2030-01-06 16:00'))` → `ends_at = ry('2030-01-06 20:00')`.
  - `constraint holds without the function` (Review Focus 3): as superuser, insert two overlapping active bookings for `S1` directly → second fails with SQLSTATE `23P01`; the same pair with the first `cancelled_by_customer` succeeds.
  - `walk-in by owner`: `as(OWNER) create_walk_in(HAIRCUT, S1, ry('2030-01-06 12:00'))` succeeds although 12:00 is a prayer window; `source 'walk_in'`, `booked_by` null.
  - `walk-in by a customer` → `forbidden`. `walk-in over an existing booking` → `staff_busy`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement the two functions.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `feat(db): create_booking and create_walk_in`.

### Task 7: Booking status changes

**Files:**
- Create: `supabase/migrations/0007_status.sql`, `supabase/tests/07-status.test.mjs`

**Interfaces:**
- Produces: `set_booking_status(p_booking_id uuid, p_status booking_status) returns void`. Allowed moves, all from `confirmed` only (else `APP:invalid_transition`):

| To | Who | Extra rule |
|---|---|---|
| `cancelled_by_customer` | `booked_by` | only before `starts_at` (else `too_late`); sets `cancelled_at`; `late_cancel = true` when less than `cancel_free_hours` remain |
| `cancelled_by_business` | owner or the assigned linked staff member | sets `cancelled_at` |
| `completed`, `no_show` | owner or the assigned linked staff member | only at or after `starts_at` (else `too_early`) |

Anyone else → `APP:forbidden`. Unknown id → `APP:not_found`.

- [ ] **Step 1: Write the failing tests:** customer cancels own (slot becomes free again, count back to 22); another customer cannot cancel it (`forbidden`); late cancel sets `late_cancel` (set `cancel_free_hours` so the fixture booking is inside the window); owner cannot mark a future booking completed (`too_early`); owner marks a past walk-in completed (create the walk-in with `p_start = now() - interval '1 hour'`); completed cannot be cancelled (`invalid_transition`); business cancels a future booking; linked staff member can complete their own booking but not a colleague's (`forbidden`). `link_staff_account` does not exist yet, so the test sets `staff.profile_id = STAFF_USER` on `S1` as superuser.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `feat(db): booking status transitions`.

### Task 8: Security and privacy

**Files:**
- Create: `supabase/migrations/0008_security.sql`, `supabase/tests/08-security.test.mjs`
- Modify: `supabase/tests/helpers.mjs` only if a grant is missing

**Interfaces:**
- Produces:
  - RLS enabled on every table from Tasks 1–5.
  - **Read rules.** `cities`, `categories`, `calendar_periods`, `prayer_times`: everyone. `businesses`, `sections`, `rooms`, `services`, `staff_services`, `shifts`, `shift_overrides`: everyone when the business is `approved`; the owner, linked staff, and admins always. `time_off`: owner, linked staff, admins. `staff` table: owner, linked staff, admins only. `profiles`: own row, admins. `bookings`: `booked_by`, the owner, the assigned linked staff member, admins.
  - **Write rules.** The owner writes their own `businesses` row (through the Task 2 guard) and all child rows of their business. Admins write `cities`, `categories`, `calendar_periods`, `prayer_times`. Nobody inserts, updates, or deletes `bookings` directly.
  - View `staff_public(id, business_id, section_id, name, title, gender, photo_path)` for approved businesses and active staff; `photo_path` is null unless `staff.show_photo` and not `businesses.hide_staff_photos`. Never exposes `phone` or `profile_id`. Readable by `anon`.
  - `business_bookings(p_business_id uuid, p_from timestamptz, p_to timestamptz) returns table (id, service_id, staff_id, room_id, starts_at, ends_at, status, source, person_first_name text, person_name text, person_phone text, person_gender gender, notes text)` — for the owner and linked staff (`APP:forbidden` otherwise). `person_name`, `person_phone`, and `notes` are null unless the caller is the owner or the assigned staff member. `person_first_name` is the first word of the name.
  - `admin_set_business_status(p_business_id uuid, p_status business_status) returns void` — admins only.
  - Execute on every `_`-prefixed function is revoked from `public`, `anon`, and `authenticated`.
  - `link_staff_account() returns int` — sets `profile_id = auth.uid()` on every `staff` row whose `phone` equals the caller's profile phone and whose `profile_id` is null; returns the count.

- [ ] **Step 1: Write the failing tests** (one per anti-goal in spec §3, plus roles):
  - `direct booking insert is blocked` for a customer and for an owner.
  - `customer sees only own bookings`; `owner sees all of their business's`; `other owner sees none`.
  - `pending business is invisible to the public` and `visible to its owner`; its services are invisible too.
  - `staff table is not public`: `as(CUST_M) select * from staff` → 0 rows; `staff_public` returns `S1` with no `phone` column.
  - `hidden photo stays hidden` (anti-goal 2): set `ARTIST.photo_path`; `staff_public.photo_path` is null. Set `show_photo = true` → shown. Then `hide_staff_photos = true` on `SALON` → null again.
  - `phone privacy` (anti-goal 4): `STAFF_USER` links via `link_staff_account()` (returns 1, becomes `S1`). A booking assigned to `S2` appears in `business_bookings` for `STAFF_USER` with `person_first_name` set and `person_name`, `person_phone` null; a booking assigned to `S1` shows both; `OWNER` sees both for all rows.
  - `outsider cannot read the calendar`: `as(CUST_M) business_bookings(BARBER, …)` → `forbidden`.
  - `link is by verified phone only`: a user with a different phone gets 0.
  - `only admin approves`: `as(OWNER) admin_set_business_status(PENDING_BIZ,'approved')` → `forbidden`; `as(ADMIN)` succeeds and the business becomes publicly visible.
  - `owner edits only their own business`: `as(OWNER)` updating a `SPA` service affects 0 rows.
  - `customer cannot read another profile`.
  - `internal helpers are not callable`: `as(CUST_M) select _slot_check(...)` fails with a permission error, while `available_slots` still works for `anon`.
  - `earlier suites still pass` (run the whole `npm run test:db`).
- [ ] **Step 2: Run** → FAIL. **Step 3: Write `0008_security.sql`.** **Step 4: Run** the full suite → pass.
- [ ] **Step 5: Commit** `feat(db): row-level security, privacy views, admin and staff linking`.

### Task 9: Search

**Files:**
- Create: `supabase/migrations/0009_search.sql`, `supabase/tests/09-search.test.mjs`

**Interfaces:**
- Produces: `search_businesses(p_category text default null, p_city_id uuid default null, p_person_gender gender default null, p_female_staff boolean default false, p_max_price numeric default null, p_day date default null) returns table (business_id uuid, name_ar text, name_en text, category_slug text, city_id uuid, district text, serves serves, min_price numeric, has_female_staff boolean)`. Approved businesses only. `p_person_gender` keeps businesses with a section of that gender. `p_max_price` compares against `min_price` of active services. `p_day` keeps businesses with at least one `available_slots` row that day for `p_person_gender` (required with `p_day`, else `APP:gender_required`). Ordered by `name_ar`. Callable by `anon`.

- [ ] **Step 1: Write the failing tests:** no filters → `BARBER`, `SPA`, `SALON` and never `PENDING_BIZ`; `p_category 'spa'` → `SPA`; `p_person_gender 'female'` → `SPA`, `SALON`; `p_female_staff` → `SPA`, `SALON`; `p_max_price 100` → `BARBER`; `p_day '2030-01-06'` with `'male'` → `BARBER`, `SPA`; `p_day '2030-01-07'` with `'male'` → none; `p_day` without gender → `gender_required`; `min_price` for `BARBER` = 40.00.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `feat(db): business search`.

### Task 10: Date library and calendar seed

**Files:**
- Create: `packages/core/package.json` (name `@app/core`, deps `adhan`, devDeps `typescript`, `vitest`, `tsx`; script `"test": "vitest run"`), `packages/core/tsconfig.json`, `packages/core/src/hijri.ts`, `src/prayer.ts`, `src/periods.ts`, `src/index.ts`, `src/hijri.test.ts`, `src/prayer.test.ts`, `src/periods.test.ts`, `packages/core/scripts/generate-calendar.ts`
- Create (generated): `supabase/seed/calendar.sql`
- Create: `supabase/tests/10-seed.test.mjs`

**Interfaces:**
- Produces:
  - `hijriParts(isoDay: string): { year: number; month: number; day: number }` — Umm al-Qura via `Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { timeZone: 'UTC' })` on noon UTC of that day.
  - `formatDualDate(isoDay: string, locale: 'ar' | 'en', hijriFirst: boolean): string` — both dates joined by ` · `, in that order.
  - `calendarPeriods(hijriYear: number): { kind: 'ramadan' | 'eid_fitr' | 'eid_adha'; startsOn: string; endsOn: string }[]` — Ramadan = month 9, all days; Eid al-Fitr = 1–3 Shawwal; Eid al-Adha = 10–13 Dhul Hijjah. Found by scanning Gregorian days with `hijriParts`.
  - `prayerTimesFor(coords: { lat: number; lng: number }, isoDay: string): { fajr: Date; dhuhr: Date; asr: Date; maghrib: Date; isha: Date }` — `adhan` with `CalculationMethod.UmmAlQura()`; Isha is 90 minutes after Maghrib, 120 when `hijriParts(isoDay).month === 9`.
  - `scripts/generate-calendar.ts --from YYYY-MM-DD --to YYYY-MM-DD` — writes `supabase/seed/calendar.sql`: `prayer_times` upserts for the three seeded cities (looked up by slug) for every day, and `calendar_periods` for every Hijri year touched. Idempotent (`on conflict do update` / delete-then-insert for periods).

- [ ] **Step 1: Write the failing tests.** These values were checked against Node 22 on 2026-11-21; if one fails, check the official Umm al-Qura calendar before changing the expectation.
  - `hijriParts('2026-02-18')` = `{ year: 1447, month: 9, day: 1 }`; `'2026-03-20'` = `{ 1447, 10, 1 }`; `'2026-05-27'` = `{ 1447, 12, 10 }`; `'2027-02-08'` = `{ 1448, 9, 1 }`.
  - `calendarPeriods(1447)`: ramadan `2026-02-18..2026-03-19`; eid_fitr `2026-03-20..2026-03-22`; eid_adha `2026-05-27..2026-05-30`.
  - `formatDualDate('2026-02-18', 'en', true)` starts with the Hijri part and contains `1447` and `2026`; with `false` the order is reversed; `'ar'` output contains Arabic letters.
  - `prayerTimesFor(buraydah, '2026-11-21')`: `fajr < dhuhr < asr < maghrib < isha`; dhuhr is between 11:40 and 12:05 Riyadh time; `isha - maghrib` = 90 minutes.
  - `prayerTimesFor(buraydah, '2026-02-20')`: `isha - maghrib` = 120 minutes.
- [ ] **Step 2: Run** `npm run test:core` → FAIL. **Step 3: Implement the four modules.** **Step 4: Run** → pass.
- [ ] **Step 5: Generate the seed:** `npx tsx packages/core/scripts/generate-calendar.ts --from 2026-11-01 --to 2028-12-31`.
- [ ] **Step 6: Write and run `10-seed.test.mjs`:** apply `supabase/seed/calendar.sql` to `makeDb()` twice (idempotent); `prayer_times` has 3 × 792 = 2376 rows; a `ramadan` period starting `2027-02-08` exists; with the seed loaded, `_prayer_windows` for a Buraydah business on `2027-02-10` returns 5 windows.
- [ ] **Step 7: Run** `npm test` → everything passes. **Commit** `feat(core): hijri, prayer times, calendar periods, calendar seed`.

---

## After this plan

Done means `npm test` passes from a clean clone, with no Supabase account. Applying the migrations to a real Supabase project happens in Plan 2, when the app needs it.

**Outline of the remaining Wave 1a plans** (each gets its own full plan when its turn comes):

- **Plan 2 — Customer app:** Expo project in `apps/mobile` · Arabic/English and right-to-left · phone login with Supabase test numbers · gender at sign-up · discovery with `search_businesses` · business page with `staff_public` · booking flow with `available_slots` and `create_booking`, including "book for someone else" · my bookings and cancel · dual Hijri/Gregorian dates from `@app/core` · error codes mapped to translated messages · demo mode.
- **Plan 3 — Business mode:** business sign-up with CR number · editors for services, staff, rooms, shifts, Ramadan shifts, overrides, time off, prayer settings · calendar from `business_bookings` · walk-ins · complete / no-show / cancel · client list · staff account linking.
- **Plan 4 — Admin panel and notifications:** Next.js admin for approvals, cities, and calendar period adjustments · push and SMS notification pipeline (confirmation, reminders, cancellations, daily agenda) behind a provider interface, with a console provider until the SMS sender is registered · Maestro end-to-end tests of the main flows · Sentry.
