# Bookly Wave 1a · Plan 3 of 4 · Business Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A business owner can register a business with a CR number, set up services, staff, rooms, hours, closures and prayer settings, run the day from a calendar (walk-ins, completed, no-show, cancel), see a client list, and invite staff, who then see and manage their own calendar. This works against the live Supabase project and in demo mode.

**Architecture:** Business mode lives in the same Expo app as a second set of tabs (`src/app/(business)/`), which you switch to from Profile. Data goes through a new `BusinessBackend` interface, reached as `backend.biz`, with a demo implementation and a Supabase implementation that share one contract test, the same way `Backend` does in Plan 2. Owner edits use row-level-security table writes where Plan 1's policies already allow them. Anything that must be atomic, checked or privacy-filtered (shifts, invites, calendar, walk-ins, clients) is a `security definer` function in four new migrations. A fifth migration adds photos in a private Storage bucket.

**Tech Stack:** Same as Plan 2: Expo SDK 58, Expo Router, TypeScript, supabase-js 2.x, React Query 5, i18next, Jest + RNTL, PGlite + `node --test`. New Expo Go packages: `expo-image-picker`, `expo-image-manipulator` (Task 13 only).

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` (§7.1–7.4, §8.1, §8.2, §8.5, §8.6 barbers and spas, §8.10, §11 wave 1a). Also read `docs/superpowers/plans/2026-11-21-plan1-followups.md` (sections "Plan 3" and "Plan 4") and Plan 2 (`docs/superpowers/plans/2026-11-21-bookly-wave1a-plan2-customer-app.md`) for the app's patterns.

**State at the start (2026-11-22):** `main` at `577ef6b`. Migrations `0001`–`0018` are live on project `udnzvnonultkagzexzjo`. The live project has phone sign-in with two test numbers, `+966500000101` and `+966500000102`, both with code `123456`. It also has labelled demo rows: business "[DEMO] Test Barber" `de300000-0000-4000-8000-0000000000b1`, staff `…0000000000c1`, service `…0000000000d1`. Tests: db 161, core 16, mobile 381 + 1 skipped.

## Decisions this plan makes (Builder; the owner may override)

1. **Existing bookings are never moved or cancelled automatically.** This applies when an owner deactivates staff, adds time off or a closure, or changes shifts. The calendar marks affected bookings "needs attention". After saving, the editor says how many upcoming bookings are affected and links to them, so the owner can cancel (the customer sees "cancelled by the business").
2. **Deleting is refused once something has bookings** (`APP:in_use`). Staff, services and rooms are deactivated instead, and the editors offer "Deactivate" whenever delete is refused.
3. **A mis-tap can be corrected.** A completed booking can be changed to no-show and back, by the owner or the assigned staff member, until 7 days after its start.
4. **Staff linking needs the staff member's yes.** A signed-in user whose verified phone matches a staff row sees an invite in Profile and accepts or declines it. Nobody is attached silently.
5. **Photo consent.** Once a staff row is linked, only that staff member can make their photo public. The owner can always hide it.
6. **After approval, the owner cannot change** the Arabic name, CR number, category, city or sections (`serves`) without an admin. (This moves the Plan 4 follow-up "re-review" item here, because the guard is being edited anyway.)
7. **Spa services always require same-gender staff** (spec §7.1). The database sets it; the editor shows the toggle on and locked.
8. **The client list is owner-only and keyed by phone number.** People with no phone (most walk-ins) are not clients. Notes belong to the business, not to the customer.
9. **Staff mode shows only that staff member's own bookings**, plus walk-ins for themselves. Income figures are owner-only.
10. **Demo mode:** registering a business in demo creates it already approved, filled with sample services, staff, hours and today's bookings, so business mode can be tried with no backend. In live mode a new business is `pending` until an admin approves it (the admin panel is Plan 4). While pending, the owner can still set everything up.
11. **Not in this plan:** special Eid prices (no schema yet), packages, deposits, notifications (Plan 4), week grids with staff columns (the week view lists days, and a staff filter replaces columns).

## Global Constraints

- Everything in Plan 2's Global Constraints still holds: neutral names (`APP:` prefix, no "Bookly" except `expo.name`), Arabic default and right to left, every string through `t()` (lint enforces it), logical layout only, `Asia/Riyadh` for every date and time, dual Hijri/Gregorian dates in the user's order, SAR VAT-inclusive prices, Arabic-Indic digits in Arabic and Latin phone numbers left to right, screens never import supabase-js, every failure is an `AppError`, the app runs in Expo Go, read the Expo SDK 58 docs before using an Expo API, and add Expo packages with `npx expo install`.
- Never edit a committed migration; add a new one. Database tests use the fixture days (2030-01-06 is a Sunday) and never the real date.
- Every new client-callable function is `security definer set search_path = public`, checks `auth.uid()` first (`APP:auth_required`), revokes the default execute and grants `anon, authenticated` explicitly, as in `0010_security.sql`. Every new table gets RLS on and explicit grants, and `11-grants.test.mjs`'s matrix is updated to match.
- An owner may act only on businesses they own, and a linked staff member only on their own staff row and bookings. Every new function has a test where another business's owner (`OWNER2` on `BARBER`) gets `APP:forbidden`.
- Phone and CR inputs accept Arabic-Indic digits and spaces: run `toLatinDigits` before validating. Times are `HH:MM`, 24-hour, in Riyadh. A shift whose end is earlier than its start runs past midnight (as `_staff_shifts` already treats it).
- Pushing migrations to the live project, or changing live rows, changes a shared system. Show the owner the dry run or the exact SQL and get a yes before each push. The controller does this, never a subagent.
- Before each commit run `npm test` at the root, and in `apps/mobile` run `npx tsc --noEmit` and `npx expo lint`. Commit messages end with the `Co-Authored-By` line the session specifies.

## Review Focus

1. **Owner changes hours, adds time off, or deactivates staff while customers hold bookings.** Bookings stay, they are flagged `conflict`, and the owner is told how many and where. → Task 3 (flag) and Task 10 (count after save).
2. **A linked staff member tries to see other people's customers:** a colleague's customer's phone or full name, the client list, colleagues' time-off reasons. All refused or masked. → Tasks 1, 3, 4.
3. **One owner uses another business's ids** (service, staff, room, shift, booking, client note, photo). Refused with `forbidden`, or by RLS. → every DB task.
4. **Arabic digits and stray spaces** in CR (`١٠١٠ ١٢٣ ٤٥٦`), price (`٣٠`), duration, times (`٠٩:٣٠`) and phone fields are accepted as Latin digits. → Tasks 7, 9, 10.
5. **A shift past midnight (22:00–02:00), split shifts on one day, and overlapping shifts.** The first two are saved and used for slots; overlaps are refused with `shift_overlap`. → Tasks 1 and 10.

Also pinned: business mode is dropped on sign-out or when another user signs in (Task 7), and two quick taps on "Add walk-in" create one walk-in (Task 8).

---

## File Structure

```
supabase/
  migrations/0019_business_rules.sql      Task 1
  migrations/0020_staff_invites.sql       Task 2
  migrations/0021_business_calendar.sql   Task 3
  migrations/0022_clients.sql             Task 4
  migrations/0023_photos.sql              Task 13
  tests/helpers.mjs                       auth.users.phone_confirmed_at (Task 2); storage stub (Task 13)
  tests/fixture.mjs                       users with a phone get phone_confirmed_at (Task 2)
  tests/17-business-rules.test.mjs … 21-photos.test.mjs
apps/mobile/src/
  data/bizTypes.ts  data/bizBackend.ts  data/biz.contract.ts       Task 5
  data/demo/biz.ts  data/demo/bizSample.ts                         Task 5
  data/supabase/biz.ts  data/supabase/bizMappers.ts                Task 6
  state/mode.tsx  state/bizQueries.ts                              Tasks 7–12
  app/(business)/_layout.tsx calendar.tsx clients.tsx manage.tsx more.tsx
  app/biz/register.tsx  biz/booking/[id].tsx  biz/walk-in.tsx  biz/service/[id].tsx
  app/biz/staff/[id].tsx  biz/room/[id].tsx  biz/hours/[staffId].tsx  biz/closures.tsx
  app/biz/settings.tsx  biz/client/[phone].tsx  biz/photos.tsx
  features/biz/{register,calendar,editors,hours,clients,staffMode,photos}/
  theme/TimeField.tsx  theme/DayField.tsx  theme/Toggle.tsx
```

Route files stay thin, as in Plan 2. `id` = `new` in an editor route means "create".

---

### Task 1: Database — business rules, shifts in one call

**Files:**
- Create: `supabase/migrations/0019_business_rules.sql`
- Test: `supabase/tests/17-business-rules.test.mjs`
- Modify: `supabase/tests/11-grants.test.mjs` (only if a grant changes)

**Interfaces:**
- Consumes: `_guard_business`, `staff`, `services`, `rooms`, `time_off`, `shifts`, `is_business_owner`, `is_business_staff`, fixture ids.
- Produces: error codes `bad_cr`, `in_use`, `photo_consent`, `shift_overlap` (plus existing `invalid_phone`, `forbidden`, `invalid`). Function `set_staff_shifts(p_staff_id uuid, p_schedule schedule_kind, p_shifts jsonb) returns void`. Here `p_shifts` is `[{"weekday":0,"start":"09:00","end":"12:30"}, …]`, and the call replaces all of that staff member's shifts for that schedule.

Rules:
1. `_guard_business` (replace it with `create or replace`, keeping its current behaviour). On insert and on any change to it, `regexp_replace(cr_number, '\s', '', 'g')` must match `^[0-9]{10}$`, else `bad_cr`. Store it without spaces. `phone` is run through `normalize_phone`; when not null it must match `^\+9665[0-9]{8}$`, else `invalid_phone`. For a non-admin caller on a row whose `old.status = 'approved'`, a change to `name_ar`, `cr_number`, `category_slug` or `city_id` → `forbidden`.
2. Services: a `before insert or update` trigger sets `same_gender_staff := true` when the business's category is `spa`.
3. `before delete` triggers on `staff`, `services` and `rooms` raise `in_use` when any booking references the row. This applies to any status, because past bookings must keep their names.
4. Photo consent, in `before update` on `staff`, for a non-admin caller: when `new.show_photo and not old.show_photo` and `old.profile_id is not null` and `auth.uid() is distinct from old.profile_id` → `photo_consent`.
5. `time_off` read policy: replace `time_off_read` so linked staff see only rows where `staff_id is null` or the row's staff is their own. Owners and admins see everything, as before.
6. `set_staff_shifts`: the caller must own the staff member's business (`forbidden`). Every element must have `weekday` 0–6 and valid `HH:MM` start and end with start ≠ end (`invalid`). Two shifts on the same weekday whose time ranges overlap → `shift_overlap`. A shift past midnight counts as running to 24:00 for this check. Deletes and inserts happen in one transaction.

- [ ] **Step 1: Write the failing tests** in `17-business-rules.test.mjs`, in the style of `16-person-lock.test.mjs`:
  - `OWNER` inserts a business with `cr_number = '1010 123 456'` → stored as `'1010123456'`. With `'12345'` → `bad_cr`. With `phone = '0551234567'` → stored `'+966551234567'`; with `phone = '12'` → `invalid_phone`.
  - `OWNER` updates `name_ar` of approved `BARBER` → `forbidden`. Updating `description` works. Updating `name_ar` of their own pending business works. `ADMIN` updating `BARBER.name_ar` works.
  - Inserting a service into `SPA` with `same_gender_staff = false` stores `true`. A `BARBER` service keeps `false`.
  - Deleting `HAIRCUT` after a booking exists for it (any status) → `in_use`. Deleting a fresh unused service works. The same for `S1` and `RM1`.
  - Link `S1` to `STAFF_USER` (as postgres: `update staff set profile_id = …`). Then `OWNER` setting `show_photo = true` on `S1` → `photo_consent`. `OWNER` setting it false works. `STAFF_USER` turning it on through Task 2's function is tested in Task 2.
  - Linked staff `STAFF_USER` (S1) reads `time_off`: sees a business-wide row and an S1 row, not an S2 row. `OWNER` sees all three.
  - `set_staff_shifts(S2, 'regular', '[{"weekday":1,"start":"09:00","end":"12:00"},{"weekday":1,"start":"16:00","end":"02:00"}]')` as `OWNER` → S2 has exactly those two regular shifts, and S2's Ramadan shifts are untouched. Adding `{"weekday":1,"start":"11:00","end":"13:00"}` → `shift_overlap`. `"start":"25:00"` → `invalid`. As `OWNER2` → `forbidden`. As anon → `auth_required`.
  - After the call above, `available_slots(HAIRCUT, '2030-01-07', 'male', S2)` offers 23:00 (only reachable if the 16:00–02:00 shift is read as running past midnight).
- [ ] **Step 2: Run** `npm run test:db`. Expected: 17 fails on the first CR assertion; 00–16 pass.
- [ ] **Step 3: Write `0019_business_rules.sql`** with the rules above.
- [ ] **Step 4: Run** `npm run test:db`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(db): business rules (CR, locked fields, spa gender, in-use deletes, photo consent, shifts in one call)`.

### Task 2: Database — staff invites with consent

**Files:**
- Create: `supabase/migrations/0020_staff_invites.sql`
- Modify: `supabase/tests/helpers.mjs` (add `phone_confirmed_at timestamptz` to the stand-in `auth.users`), `supabase/tests/fixture.mjs` (users with a phone get `phone_confirmed_at = now()`), `supabase/tests/08-security.test.mjs` (replace `link_staff_account` calls)
- Test: `supabase/tests/18-staff-invites.test.mjs`

**Interfaces:**
- Produces:
  - column `staff.invite_declined_at timestamptz`, cleared by a trigger whenever `phone` changes;
  - `my_staff_invites() returns table (staff_id uuid, business_id uuid, business_name_ar text, business_name_en text, staff_name text)`: unlinked, active, not-declined staff rows whose phone equals the caller's profile phone, only when `auth.users.phone_confirmed_at` is not null for the caller (otherwise empty);
  - `answer_staff_invite(p_staff_id uuid, p_accept boolean) returns void`: the row must be in `my_staff_invites()` for the caller, else `not_found`. Accept sets `profile_id = auth.uid()`; decline sets `invite_declined_at = now()`;
  - `leave_staff(p_staff_id uuid) returns void`: the caller's own linked row → `profile_id = null`, else `not_found`;
  - `set_my_photo_visible(p_staff_id uuid, p_visible boolean) returns void`: the caller's own linked row, else `not_found`;
  - `drop function link_staff_account();`.

- [ ] **Step 1: Update the harness and old tests.** Add the column in `helpers.mjs` and the fixture update. In `08-security.test.mjs`, every `link_staff_account()` call becomes `answer_staff_invite(<that staff id>, true)`, keeping each test's intent.
- [ ] **Step 2: Write the failing tests** in `18-staff-invites.test.mjs`:
  - `STAFF_USER` (phone `+966500000001`, confirmed) sees one invite: `S1` at "Barber". After `answer_staff_invite(S1, true)`, `S1.profile_id = STAFF_USER` and the invite list is empty.
  - With `phone_confirmed_at = null` for `STAFF_USER`, the list is empty and accepting → `not_found`.
  - Decline: the invite disappears and `S1` stays unlinked. `OWNER` changes S1's phone and back, and the invite shows again.
  - `CUST_M` accepting `S1` → `not_found`. `STAFF_USER` accepting an inactive staff row → `not_found`.
  - `set_my_photo_visible(S1, true)` by linked `STAFF_USER` → `show_photo = true` (no `photo_consent`). By `CUST_M` → `not_found`.
  - `leave_staff(S1)` → unlinked. A second call → `not_found`.
  - `link_staff_account` no longer exists (`select to_regprocedure('link_staff_account()') is null`).
- [ ] **Step 3: Run** `npm run test:db`. Expected: 18 fails; others pass once Step 1's edits are in (08 fails until the migration exists, which is fine).
- [ ] **Step 4: Write `0020_staff_invites.sql`.** Then **Step 5: run** `npm run test:db`. Expected: all pass.
- [ ] **Step 6: Commit** `feat(db): staff invites need a verified phone and a yes`.

### Task 3: Database — calendar, walk-ins with a phone, status corrections, my businesses

**Files:**
- Create: `supabase/migrations/0021_business_calendar.sql`
- Test: `supabase/tests/19-business-calendar.test.mjs`

**Interfaces:**
- Produces:
  - `business_bookings(p_business_id uuid, p_from timestamptz, p_to timestamptz, p_staff_id uuid default null, p_include_cancelled boolean default false) returns table (id uuid, service_id uuid, service_name_ar text, service_name_en text, staff_id uuid, staff_name text, room_id uuid, starts_at timestamptz, ends_at timestamptz, busy_until timestamptz, status booking_status, source booking_source, person_first_name text, person_name text, person_phone text, person_gender gender, notes text, price numeric, late_cancel boolean, conflict boolean)`. Drop the old three-argument function first. Access and masking are as in `0010` (owner sees all, linked staff see full details only for their own bookings, colleagues' bookings show `person_first_name` only). `p_to - p_from` over 31 days → `invalid`. Cancelled rows are left out unless `p_include_cancelled`. `conflict` is true for a `confirmed` booking with `source = 'app'` when: its staff member is inactive, OR a `time_off` row (business-wide or that staff member) overlaps `[starts_at, busy_until)`, OR no shift from `_staff_shifts` for its Riyadh day or the day before covers `[starts_at, busy_until)`.
  - `create_walk_in(p_service_id uuid, p_staff_id uuid, p_start timestamptz default now(), p_person_name text default '', p_person_phone text default null) returns uuid`: drop the four-argument version and copy `0008`'s body. Add: name `btrim`, over 80 characters → `too_long`; phone optional, `normalize_phone` result must match `^\+9665[0-9]{8}$` else `invalid_phone`, stored in `person_phone`.
  - `set_booking_status`: copy `0009`'s body. Add: a manager may change `completed` → `no_show` or `no_show` → `completed` until `starts_at + 7 days`, after that `too_late`. Every other rule is unchanged.
  - `my_businesses() returns table (business_id uuid, name_ar text, name_en text, status business_status, role text, staff_id uuid)`: owned businesses (`role = 'owner'`, `staff_id` null), then the caller's active linked staff rows (`role = 'staff'`), ordered by `name_ar`.

- [ ] **Step 1: Write the failing tests:**
  - `business_bookings` as `OWNER` returns `service_name_ar = 'Haircut'`, `staff_name = 'S1'`, `price = 40`, `busy_until`, `source`. Cancelled bookings are hidden by default and shown with `p_include_cancelled := true`. `p_staff_id := S2` returns only S2's. A 32-day range → `invalid`.
  - Masking: link S2 to a staff user; that user sees `person_phone` for S2's bookings and null for S1's, while `person_first_name` is set for both.
  - `conflict`: a booking at 2030-01-06 10:00 with S1 is false. Then add `time_off` for S1 09:30–10:30 → true. Remove it and deactivate S1 → true. Reactivate S1 and replace S1's Sunday shifts with 16:00–22:00 via `set_staff_shifts` → true. A walk-in outside any shift → false.
  - `create_walk_in(HAIRCUT, S1, ry('2030-01-06 11:00'), 'Omar', '٠٥٥ ١٢٣ ٤٥٦٧')` as `OWNER` stores `+966551234567` (the function converts Arabic-Indic digits with `translate(p, '٠١٢٣٤٥٦٧٨٩', '0123456789')` before `normalize_phone`). The old four-argument positional call still works. A bad phone → `invalid_phone`. An 81-character name → `too_long`.
  - Correction: complete a past booking (insert as postgres with a past `starts_at` so `too_early` does not fire), then `set_booking_status(id, 'no_show')` works and back to `completed` works. With `starts_at` 8 days ago → `too_late`. A customer (`booked_by`) trying it → `forbidden`.
  - `my_businesses()` as `OWNER2` lists Pending, Salon and Spa as owner (by `name_ar`). As linked `STAFF_USER` it lists Barber as staff with `staff_id = S1`. As anon → `auth_required`.
- [ ] **Step 2: Run** → 19 fails. **Step 3: Write `0021_business_calendar.sql`.** **Step 4: Run** `npm run test:db` → all pass, including 06, 07 and 08, which call the old signatures.
- [ ] **Step 5: Commit** `feat(db): business calendar, walk-in phone, status correction, my businesses`.

### Task 4: Database — client list and notes

**Files:**
- Create: `supabase/migrations/0022_clients.sql`
- Test: `supabase/tests/20-clients.test.mjs`; modify `11-grants.test.mjs` (add `client_notes: { anon: [], authenticated: [] }`, since all access is through functions)

**Interfaces:**
- Produces:
  - table `client_notes (business_id uuid references businesses on delete cascade, phone text not null, note text not null default '' check (char_length(note) <= 1000), updated_at timestamptz not null default now(), primary key (business_id, phone))`, with RLS on and no client grants;
  - `business_clients(p_business_id uuid, p_search text default null, p_limit int default 50, p_offset int default 0) returns table (phone text, name text, visits int, no_shows int, upcoming int, last_visit timestamptz, note text)`: owner only (`forbidden` otherwise, linked staff included). It groups the business's bookings with a non-null `person_phone` by phone; `name` is the `person_name` of the latest booking; `visits` counts `completed`; `no_shows` counts `no_show`; `upcoming` counts `confirmed` with `starts_at > now()`; `last_visit` is the latest `completed` `starts_at`. `p_search` matches name (case-insensitive substring) or phone digits. Ordered by `last_visit desc nulls last, name`. `p_limit` clamped to 1–100;
  - `client_history(p_business_id uuid, p_phone text) returns setof` the same columns as `business_bookings`, for that phone, newest first, cancelled included, owner only;
  - `set_client_note(p_business_id uuid, p_phone text, p_note text) returns void`: owner only, upsert, longer than 1000 → `too_long`. The phone must have at least one booking at the business, else `not_found`.

- [ ] **Step 1: Write the failing tests:** two app bookings by `CUST_M` (profile phone set in the test) plus one completed and one no-show, a guest with a phone, and a walk-in without a phone. `business_clients` as `OWNER` returns two rows (`CUST_M`'s phone, the guest), with the right counts, and no row for the phoneless walk-in. Search by `'cust'` and by the last four digits works. `OWNER2` and linked `STAFF_USER` → `forbidden`. A note round-trips through `business_clients.note`. A note for an unknown phone → `not_found`; 1001 characters → `too_long`. `client_history` returns the customer's bookings newest first. `client_notes` cannot be selected directly by `authenticated` (permission denied).
- [ ] **Step 2: Run** → fails. **Step 3: Write `0022_clients.sql`.** **Step 4: Run** → all pass.
- [ ] **Step 5: Commit** `feat(db): client list with visit counts and private notes`.

### Task 5: App — business data layer and demo implementation

**Files:**
- Create: `src/data/bizTypes.ts`, `src/data/bizBackend.ts`, `src/data/biz.contract.ts`, `src/data/demo/biz.ts`, `src/data/demo/bizSample.ts`, `src/data/demo/biz.test.ts`
- Modify: `src/data/backend.ts` (add `readonly biz: BusinessBackend`), `src/data/demo/demoBackend.ts` (attach `biz`, sharing the session and state), `src/lib/errors.ts` (codes `bad_cr`, `in_use`, `photo_consent`, `shift_overlap`, `too_many_photos`), `src/i18n/ar.ts`, `src/i18n/en.ts` (`errors.*` for the new codes)

**Interfaces** (all methods reject with `AppError` only; times are ISO strings, days `YYYY-MM-DD`, wall times `HH:MM`):

```ts
// bizTypes.ts
export type BusinessStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export interface MyBusiness { id: string; nameAr: string; nameEn: string; status: BusinessStatus; role: 'owner' | 'staff'; staffId: string | null }
export interface NewBusiness { nameAr: string; nameEn: string; categorySlug: string; cityId: string; serves: Serves; crNumber: string; district: string; address: string; phone: string }
export interface BizSettings { id: string; nameAr: string; nameEn: string; description: string; district: string; address: string; phone: string | null; lat: number | null; lng: number | null; categorySlug: string; cityId: string; serves: Serves; crNumber: string; status: BusinessStatus; hideStaffPhotos: boolean; closesForPrayer: boolean; prayerMinutes: number; jumuahMinutes: number; slotIntervalMin: number; minNoticeMin: number; maxDaysAhead: number; cancelFreeHours: number; sections: { id: string; gender: Gender }[] }
export type SettingsPatch = Partial<Omit<BizSettings, 'id' | 'nameAr' | 'categorySlug' | 'cityId' | 'serves' | 'crNumber' | 'status' | 'sections'>>;
export interface BizService { id: string; sectionId: string; nameAr: string; nameEn: string; durationMin: number; bufferMin: number; price: number; sameGenderStaff: boolean; throughPrayer: boolean; needsRoom: boolean; active: boolean; staffIds: string[] }
export type ServiceInput = Omit<BizService, 'id' | 'active'> & { id?: string };
export interface BizStaff { id: string; sectionId: string; name: string; title: string; phone: string | null; gender: Gender; showPhoto: boolean; photoPath: string | null; active: boolean; linked: boolean; serviceIds: string[] }
export type StaffInput = Pick<BizStaff, 'sectionId' | 'name' | 'title' | 'phone' | 'showPhoto' | 'serviceIds'> & { id?: string };
export interface BizRoom { id: string; sectionId: string; name: string; active: boolean }
export interface ShiftRow { staffId: string; schedule: 'regular' | 'ramadan'; weekday: number; start: string; end: string }
export interface ShiftOverride { id: string; staffId: string; day: string; start: string; end: string }
export interface TimeOff { id: string; staffId: string | null; startsAt: string; endsAt: string; reason: string }
export interface BizBooking { id: string; serviceId: string; serviceNameAr: string; serviceNameEn: string; staffId: string; staffName: string; roomId: string | null; start: string; end: string; busyUntil: string; status: BookingStatus; source: 'app' | 'walk_in'; personFirstName: string; personName: string | null; personPhone: string | null; personGender: Gender; notes: string | null; price: number; lateCancel: boolean; conflict: boolean }
export interface WalkInInput { serviceId: string; staffId: string; start?: string; name?: string; phone?: string }
export interface BizClient { phone: string; name: string; visits: number; noShows: number; upcoming: number; lastVisit: string | null; note: string }
export interface StaffInvite { staffId: string; businessId: string; businessNameAr: string; businessNameEn: string; staffName: string }

// bizBackend.ts
export interface BusinessBackend {
  myBusinesses(): Promise<MyBusiness[]>;
  registerBusiness(input: NewBusiness): Promise<string>;
  getSettings(businessId: string): Promise<BizSettings>;
  updateSettings(businessId: string, patch: SettingsPatch): Promise<BizSettings>;
  listServices(businessId: string): Promise<BizService[]>;
  saveService(businessId: string, input: ServiceInput): Promise<BizService>;
  setServiceActive(serviceId: string, active: boolean): Promise<void>;
  deleteService(serviceId: string): Promise<void>;          // 'in_use' when booked
  listStaff(businessId: string): Promise<BizStaff[]>;
  saveStaff(businessId: string, input: StaffInput): Promise<BizStaff>;  // gender = the section's
  setStaffActive(staffId: string, active: boolean): Promise<void>;
  deleteStaff(staffId: string): Promise<void>;
  listRooms(businessId: string): Promise<BizRoom[]>;
  saveRoom(businessId: string, input: { id?: string; sectionId: string; name: string }): Promise<BizRoom>;
  setRoomActive(roomId: string, active: boolean): Promise<void>;
  deleteRoom(roomId: string): Promise<void>;
  listShifts(businessId: string): Promise<ShiftRow[]>;
  setShifts(staffId: string, schedule: ShiftRow['schedule'], rows: Omit<ShiftRow, 'staffId' | 'schedule'>[]): Promise<void>;
  listOverrides(businessId: string, fromDay: string, toDay: string): Promise<ShiftOverride[]>;
  addOverride(o: Omit<ShiftOverride, 'id'>): Promise<void>;
  deleteOverride(id: string): Promise<void>;
  listTimeOff(businessId: string, from: string, to: string): Promise<TimeOff[]>;
  addTimeOff(businessId: string, t: Omit<TimeOff, 'id'>): Promise<void>;
  deleteTimeOff(id: string): Promise<void>;
  bookings(businessId: string, from: string, to: string, opts?: { staffId?: string; includeCancelled?: boolean }): Promise<BizBooking[]>;
  addWalkIn(input: WalkInInput): Promise<string>;
  setStatus(bookingId: string, status: 'completed' | 'no_show' | 'cancelled_by_business'): Promise<void>;
  clients(businessId: string, search?: string, offset?: number): Promise<BizClient[]>;
  clientHistory(businessId: string, phone: string): Promise<BizBooking[]>;
  setClientNote(businessId: string, phone: string, note: string): Promise<void>;
  myInvites(): Promise<StaffInvite[]>;
  answerInvite(staffId: string, accept: boolean): Promise<void>;
  leaveStaff(staffId: string): Promise<void>;
  setMyPhotoVisible(staffId: string, visible: boolean): Promise<void>;
}
```

The demo implementation follows the database rules above, with the same codes. That covers `bad_cr`, `invalid_phone`, `in_use`, `shift_overlap`, `photo_consent`, walk-in `staff_busy`, `invalid_transition`, the 7-day correction window and `forbidden` for another business. Demo calendar `conflict` uses the same three conditions. Demo state is persisted with the customer state (same storage key, new `biz` field) and is cleared on sign-out together with the session. `registerBusiness` in demo returns an approved business filled from `bizSample.ts`: for a barber, the four preset services from Task 7 and two staff; for other categories, one service per section and one staff member per section. Every staff member gets 09:00–13:00 and 16:00–23:00 on all days, and there are four bookings today (one completed earlier, two upcoming, one walk-in). Customer search in demo does not list owner-made businesses.

- [ ] **Step 1: Write `biz.contract.ts`** (`bizContract(name, make)`, test-support code like `backend.contract.ts`), with these cases, each starting from a signed-in owner who registered one business through `make()`:
  - `myBusinesses()` contains it with `role: 'owner'`;
  - `updateSettings` round-trips `prayerMinutes: 20` and `description`, and `prayerMinutes: 5` → `invalid`;
  - `saveService` creates a service with `staffIds`, `listServices` shows it, and a second `saveService` with the same `id` updates the price;
  - a service that has a walk-in: `deleteService` → `in_use`, while `setServiceActive(false)` works;
  - `setShifts` with two overlapping rows → `shift_overlap`;
  - `addWalkIn` then `bookings(today)` includes it with `source: 'walk_in'`;
  - `setStatus(walkIn, 'cancelled_by_business')` → `bookings` hides it by default and shows it with `includeCancelled`;
  - signed out, `myBusinesses()` → `auth_required`.
- [ ] **Step 2: Write `src/data/demo/biz.test.ts`:** runs `bizContract('demo', …)` with `createDemoBackend({ now: () => new Date(TEST_NOW), storage: memoryStorage() })`. Demo-only cases: a registered business is `approved` and has today's four sample bookings; the client list groups the sample bookings by phone; `registerBusiness` with CR `'١٠١٠١٢٣٤٥٦'` succeeds and with `'123'` → `bad_cr`; state survives a new backend over the same storage, and `signOut` clears `biz`.
- [ ] **Step 3: Run** `npm test -w apps/mobile -- src/data/demo/biz.test.ts` → fails.
- [ ] **Step 4: Implement** the types, the interface, `demo/biz.ts`, `bizSample.ts`, the new error codes and their messages in both languages. `createDemoBackend` exposes `biz`, and `biz`'s methods are guarded so only `AppError` escapes, like `Backend`.
- [ ] **Step 5: Run** the mobile suite, `tsc` and lint → pass.
- [ ] **Step 6: Commit** `feat(mobile): business data layer with demo implementation`.

### Task 6: App — live business backend, migrations pushed

**Files:**
- Create: `src/data/supabase/biz.ts`, `src/data/supabase/bizMappers.ts`, `src/data/supabase/biz.live.test.ts`
- Modify: `src/data/supabase/supabaseBackend.ts` (attach `biz`), `src/data/supabase/database.types.ts` (regenerated), `scripts/smoke-live.mjs` (one read-only `my_businesses` call signed out → `auth_required`)

**Interfaces:**
- Consumes: Task 5's `BusinessBackend`; functions from Tasks 1–4; tables `businesses`, `services`, `staff`, `staff_services`, `rooms`, `shifts`, `shift_overrides`, `time_off`.
- Produces: `createSupabaseBusinessBackend(db: Client, userId: () => Promise<string>): BusinessBackend`.

Mapping notes: `saveService` and `saveStaff` write the row and then replace `staff_services` for it (delete, then insert). This is not atomic, so on a failure after the row is written, re-read and return what was stored, then reject with the error. `listShifts` selects `shifts` joined through `staff.business_id`. `listStaff.linked` = `profile_id is not null`; the client may not read other users' profile ids beyond that boolean, so select `profile_id` and map it to a boolean only. `registerBusiness` inserts into `businesses` (the guard sets owner and status) and returns the id.

- [ ] **Step 1 (controller, owner's yes):** run `supabase db push --dry-run` and show the owner the list (0019–0022). After a yes, run `supabase db push`, then `supabase gen types typescript --linked > apps/mobile/src/data/supabase/database.types.ts`.
- [ ] **Step 2 (controller, owner's yes):** prepare live test data. Show this SQL and ask: make the account of `+966500000101` the owner of "[DEMO] Test Barber" (`update businesses set owner_id = (select id from auth.users where phone = '966500000101') where id = 'de300000-0000-4000-8000-0000000000b1'`). This gives the live contract an approved business for calendar and walk-in cases.
- [ ] **Step 3: Write `biz.live.test.ts`**, opt-in like `live.contract.test.ts` (`LIVE_CONTRACT=1`). It signs in as `+966500000101` and runs `bizContract('live', …)`, where `make()` reuses "[DEMO] Test Barber" instead of registering a new business (live registrations cannot be deleted). Its cases create services named `[DEMO] contract <timestamp>` and deactivate them afterwards. Walk-ins are cancelled afterwards. Plus mapper unit tests in `bizMappers.test.ts` for every row-to-type mapping (snake_case to camelCase, `numeric` strings to numbers, `HH:MM:SS` to `HH:MM`).
- [ ] **Step 4: Implement** `biz.ts` and `bizMappers.ts`.
- [ ] **Step 5: Run** the mobile suite (the live file skips) → pass. **Controller:** `LIVE_CONTRACT=1 npm run test:live -w apps/mobile` and `npm run smoke:live -w apps/mobile` → pass.
- [ ] **Step 6: Commit** `feat(mobile): live business backend`.

### Task 7: App — business mode, registration, pending state

**Files:**
- Create: `src/state/mode.tsx`, `src/state/bizQueries.ts`, `src/app/(business)/_layout.tsx`, `calendar.tsx`, `clients.tsx`, `manage.tsx`, `more.tsx` (the calendar, clients and manage routes render placeholders until Tasks 8, 9 and 11), `src/app/biz/register.tsx`, `src/features/biz/register/Register.tsx`, `src/features/biz/register/presets.ts`, `src/features/biz/BizGate.tsx`, `src/features/biz/More.tsx`, tests beside each
- Modify: `src/features/profile/Profile.tsx` (business entry), `src/app/_layout.tsx` (`ModeProvider` inside `AppProviders`), `src/i18n/{ar,en}.ts`

**Interfaces:**
- Produces: `useMode(): { mode: 'customer' | 'business'; businessId: string | null; enterBusiness(id: string): Promise<void>; leaveBusiness(): Promise<void> }`. It is persisted under AsyncStorage key `mode` as `{ userId, businessId }`, ignored when `userId` differs from the session, and cleared on sign-out. `bizQueries.ts` exports `bqk` (query keys, all starting `['biz', businessId]`) and hooks `useMyBusinesses()`, `useBizSettings(id)`, `useBizServices(id)`, `useBizStaff(id)`, `useBizRooms(id)`, `useBizShifts(id)`, `useBizBookings(id, from, to, opts)`, plus mutations that invalidate `['biz', businessId]`. Later tasks add hooks here in the same style. `BizGate` resolves the current `MyBusiness` from `useMyBusinesses()`, sends the user back to customer mode if it is gone, and gives children `{ business: MyBusiness; isOwner: boolean }` through `useBiz()`.
- `presets.ts`: barber presets `[{ar:'قص شعر', en:'Haircut', min:30, price:30}, {ar:'تحديد اللحية', en:'Beard trim', min:20, price:20}, {ar:'قص شعر ولحية', en:'Haircut and beard', min:45, price:45}, {ar:'قص شعر أطفال', en:'Kids haircut', min:20, price:25}]`.

Behaviour:
- **Profile**, signed in and ready: `myBusinesses()` empty → "Register your business" (to `/biz/register`). One business → "Switch to business mode"; several → one row per business. Entering calls `enterBusiness(id)` and `router.replace('/calendar')`.
- **Business tabs:** owner sees Calendar, Clients, Manage, More. Staff sees Calendar and More. More has "Switch to customer mode" (`leaveBusiness`, `router.replace('/')`), the business name and role, and for staff "Leave this business" (confirm dialog, then `leaveStaff`).
- **Register form:** Arabic name (required, ≤ 80), English name (optional), category, city, serves (men / women / both, with the line "This cannot be changed later without contacting us"), CR (10 digits; `toLatinDigits`, spaces removed; error `bad_cr` shown under the field), district, address, phone (default the owner's own phone). For a barber, a checkbox "Add common barber services" (default on) creates the presets in the men's section after registration, with no staff assigned. Then it enters business mode. Errors are shown under the field they belong to; other errors are shown at the top.
- **Pending banner** (every business tab while `status = 'pending'`): "Waiting for approval. Customers can't see your business yet. You can set up services, staff and hours now." `rejected` / `suspended`: "Your business is not listed. Contact us." Walk-ins are hidden unless `approved`.
- The root layout's anchor stays `(tabs)`. A cold start in business mode opens `/calendar` (in `ModeProvider` after restore, `router.replace('/calendar')` when `mode = 'business'`).

- [ ] **Step 1: Write the failing tests:**
  - `mode.test.tsx`: enter, then reload over the same storage, and the mode is restored. A different signed-in user → customer mode. Sign out → customer mode and the storage key removed.
  - `Profile` shows "Register your business" with no businesses, and the business name with one.
  - `Register.test.tsx` (demo backend): fill in with CR `'١٠١٠ ١٢٣ ٤٥٦'`, submit → `mockRouter.replace('/calendar')`, and the demo business has the four barber services. CR `'123'` → the `bad_cr` message under the CR field. An empty Arabic name → `name_required` under the name field.
  - `BizGate`: staff role hides the Clients and Manage tabs; a pending business shows the banner.
- [ ] **Step 2: Run** → fails. **Step 3: Implement.** **Step 4: Run** the suite, `tsc`, lint → pass.
- [ ] **Step 5: Commit** `feat(mobile): business mode switch, registration and pending state`.

### Task 8: App — calendar, booking actions, walk-ins

**Files:**
- Create: `src/features/biz/calendar/{Calendar.tsx,DayList.tsx,WeekList.tsx,StaffFilter.tsx,BizBookingCard.tsx,BizBookingDetail.tsx,WalkIn.tsx,income.ts}` with tests; routes `(business)/calendar.tsx`, `biz/booking/[id].tsx`, `biz/walk-in.tsx`
- Modify: `src/state/bizQueries.ts`, `src/i18n/{ar,en}.ts`

**Interfaces:**
- Consumes: `useBiz()`, `useBizBookings`, `useBizServices`, `useBizStaff`, `backend.biz.addWalkIn`, `setStatus`, `dualDate`, `formatTime`, `formatSar`, `useClock`.
- Produces: `income(bookings: BizBooking[]): { completed: number; total: number }`, which sums `price` of `completed` only (used again in Task 11). Route params: `biz/booking/[id]` takes `?day=YYYY-MM-DD`; `biz/walk-in` takes nothing.

Behaviour:
- **Calendar:** a Day / Week segmented control, day chips (today −7 … +`maxDaysAhead`, using `dayChips` around today), a staff filter (All, then each active staff member; staff mode is fixed to their own `staffId` and has no filter), and a "Needs attention" chip that shows only `conflict` bookings across the next `maxDaysAhead` days.
- **Day view:** bookings for the Riyadh day, sorted by start. Each card shows time, service, staff, person (full name when given, else first name), source badge (walk-in), status badge, and a "Needs attention" badge when `conflict`. Owner only: a footer "Completed today: N · SAR X" from `income`.
- **Week view:** seven rows starting at the chosen day, each with the dual date, booking count and (owner only) income. Tapping a row opens that day in Day view.
- **Booking detail:** everything the card has, plus phone (tap to call, via `useOpenLink`) and notes, when present. Actions by state:
  - confirmed and started → "Completed" and "No-show";
  - confirmed → "Cancel booking" (confirm dialog: "The customer will see that you cancelled.");
  - completed or no-show within 7 days of start → "Change to no-show" or "Change to completed".
  - Each action disables the buttons while it runs; on success it invalidates the bookings and returns.
- **Walk-in:** a "+ Walk-in" button on the calendar (approved businesses only). The screen preselects the last service and staff used (AsyncStorage `walkin-last:<businessId>`), or else the first active service and the first staff member who can do it (staff mode: themselves). Start is "now", with "Now / +15 / +30 / +60" chips; name and phone are optional. "Add walk-in" in one tap → back to the calendar, today. The button is disabled while saving, so a double tap adds one walk-in. `staff_busy` shows "Busy then. Pick another time or staff member."

- [ ] **Step 1: Write the failing tests** (demo backend with a registered sample business, `TEST_NOW`):
  - Day view lists the four sample bookings in time order, and the footer shows the completed sample's price. Staff filter S2 → only S2's.
  - Week view shows today's row with count 4. Tapping it switches to Day.
  - Detail of an upcoming booking: "Cancel booking" → confirm → status `cancelled_by_business` in the backend, and the card is gone from the list.
  - Detail of the completed sample → "Change to no-show" works.
  - Walk-in: with defaults, one tap on "Add walk-in" creates one booking (call the press handler twice synchronously and assert one new booking). `staff_busy` (make one at the same minute first) shows the translated message.
  - Staff mode (sample staff linked): no staff filter, no income footer, only their bookings.
  - `income([...])` counts only completed.
- [ ] **Step 2: Run** → fails. **Step 3: Implement.** **Step 4: Run** suite, `tsc`, lint → pass.
- [ ] **Step 5: Commit** `feat(mobile): business calendar, booking actions and walk-ins`.

### Task 9: App — services, staff and rooms editors

**Files:**
- Create: `src/features/biz/editors/{Manage.tsx,ServiceEditor.tsx,StaffEditor.tsx,RoomEditor.tsx,numbers.ts}` with tests; routes `(business)/manage.tsx`, `biz/service/[id].tsx`, `biz/staff/[id].tsx`, `biz/room/[id].tsx`; `src/theme/Toggle.tsx`
- Modify: `src/state/bizQueries.ts`, `src/i18n/{ar,en}.ts`

**Interfaces:**
- Produces: `parseWhole(input: string, min: number, max: number): number | null` and `parsePrice(input: string): number | null` in `numbers.ts`. They run `toLatinDigits` and trim, accept `٣٠`, `30`, `30.5` (price only, 2 decimals) and refuse empty, negative, or out-of-range input. `Toggle({ label, value, onChange, disabled, hint })`.

Behaviour:
- **Manage** (owner): sections for Services, Staff, Rooms (spa or any business with a room; always shown for `both`), Hours (Task 10), Closures (Task 10), Settings (Task 10), Photos (Task 13). Each row shows name, an inactive badge, and a "+ Add" per list.
- **Service editor:** section (only when `serves = 'both'`), Arabic name (required), English name, duration (5–720), buffer (0–120), price, same-gender staff (locked on for spa, with hint "Always on for spa treatments"), may continue through prayer (default on when duration > 90 at creation, recomputed when duration changes until the owner touches the toggle), needs a room, and which staff can do it (staff in that section only). Save → back. Delete → confirm → `in_use` shows "This service has bookings. Deactivate it instead." with a "Deactivate" button.
- **Staff editor:** section (both only; gender follows the section, shown as text), name, title, phone (optional; Saudi mobile; `invalid_phone` under the field; line "If they sign in with this number they can link their account"), services (that section's), photo public. For a linked staff member, the photo toggle can only be turned off, with hint "Only {name} can make their photo public." A "Linked" badge appears when `linked`. Delete or deactivate as for services. After deactivating someone with upcoming bookings, show "{n} upcoming bookings need attention", which opens the calendar's "Needs attention" view.
- **Room editor:** section, name; delete or deactivate as above.

- [ ] **Step 1: Write the failing tests:** `parseWhole('٣٠', 5, 720) === 30`, `parseWhole('4', 5, 720) === null`, `parsePrice('٤٥٫٥')` (Arabic decimal separator) `=== 45.5`, `parsePrice('-1') === null`. Creating a service with duration `'١٢٠'` defaults "through prayer" to on. A spa business shows same-gender staff on and disabled. Deleting a booked service shows the deactivate offer, and pressing it sets `active = false`. A staff phone `'12'` shows `invalid_phone`. A linked staff member's photo toggle is disabled when off. Deactivating staff who have a sample booking upcoming shows the count line.
- [ ] **Step 2: Run** → fails. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `feat(mobile): service, staff and room editors`.

### Task 10: App — hours, Ramadan hours, special days, closures, business settings

**Files:**
- Create: `src/features/biz/hours/{HoursEditor.tsx,Closures.tsx,Settings.tsx,shiftRows.ts}` with tests; routes `biz/hours/[staffId].tsx`, `biz/closures.tsx`, `biz/settings.tsx`; `src/theme/TimeField.tsx`, `src/theme/DayField.tsx`
- Modify: `src/state/bizQueries.ts`, `src/i18n/{ar,en}.ts`

**Interfaces:**
- Produces: `parseTime(input: string): string | null`, accepting `9:30`, `09:30`, `٠٩:٣٠` → `'09:30'`, and refusing `24:00` and `9`. `overlapsOnDay(rows)`: the same rule as Task 1, so the editor can warn before saving. `affectedCount(bookings: BizBooking[]): number` counts upcoming `conflict` bookings. `TimeField({ label, value, onChange, error })` is a `Field` that shows `parseTime` errors. `DayField({ label, value, onChange, fromDay, days })` is horizontal day chips with dual dates.

Behaviour:
- **Hours editor (per staff member):** a Regular / Ramadan segmented control (Ramadan explained: "Used during Ramadan. If you leave it empty, regular hours apply."). For each weekday, Sunday first (the order `HoursTable` already uses), zero or more start–end rows, "+ Add shift", and remove. "Copy to all days" copies the selected day. "Apply to all staff" saves the same rows for every active staff member. A past-midnight row shows "until {end} the next day". Overlaps are flagged in the editor before saving, and the server's `shift_overlap` is shown too. After saving, show the `affectedCount` line as in Task 9.
- **Closures:** list upcoming time off and special hours.
  - "Close the business" takes a day range (`DayField` from/to, whole days in Riyadh) and a reason, and becomes one business-wide `time_off` from 00:00 of the first day to 24:00 of the last.
  - "Staff time off" takes a staff member, a start day and time, an end day and time, and a reason.
  - "Special hours on a day" takes a day, start and end, and staff (default all). It creates one override per selected staff member, and the hint says "For Eid or other special days. Replaces that day's regular hours."
  - Delete with confirm. After adding, show the `affectedCount` line.
- **Settings:** description, English name, district, address, phone, location ("Use my current location" is not in Expo Go without a permission flow, so plain latitude/longitude fields with a "How to find these" hint are acceptable; validate −90..90 / −180..180), closes for prayer (toggle), prayer minutes (10–60), Friday prayer minutes (30–120), slot interval (5, 10, 15, 20, 30, 60), minimum notice (minutes, ≥ 0), booking window (days, 1–365), free cancellation until (hours, ≥ 0), hide all staff photos. Name in Arabic, CR, category, city and sections are shown read-only with "Contact us to change". Save shows "Saved".

- [ ] **Step 1: Write the failing tests:** `parseTime('٠٩:٣٠') === '09:30'`, `parseTime('24:00') === null`. `overlapsOnDay([{weekday:1,start:'22:00',end:'02:00'},{weekday:1,start:'23:00',end:'23:30'}]) === true`; split 09–12 and 16–22 → false. Saving Sunday 09:00–12:00 and 16:00–02:00 calls `setShifts` with those rows. "Apply to all staff" calls it once per active staff member. A business closure for one day becomes `time_off` 00:00–24:00 Riyadh (assert the ISO strings `…T00:00:00+03:00` and next-day `T00:00:00+03:00`, compared as instants). Adding time off over a sample booking shows "1 upcoming booking needs attention". Settings: prayer minutes `'٥'` → field error; slot interval choice saves; read-only fields are not inputs.
- [ ] **Step 2: Run** → fails. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `feat(mobile): hours, Ramadan hours, closures, special days and business settings`.

### Task 11: App — client list, history and notes, income summary

**Files:**
- Create: `src/features/biz/clients/{Clients.tsx,ClientDetail.tsx}` with tests; routes `(business)/clients.tsx`, `biz/client/[phone].tsx`
- Modify: `src/state/bizQueries.ts` (`useBizClients`, `useClientHistory`, `useSetClientNote`), `src/features/biz/calendar/WeekList.tsx` (month total line), `src/i18n/{ar,en}.ts`

Behaviour:
- **Clients (owner):** a search field (debounced 400 ms, like Search's price), and a list of name, phone (Latin, left to right), visits, no-shows ("2 no-shows" in the warning colour when ≥ 2) and last visit (dual date). It loads 50 more at the end of the list. Empty: "Clients appear here after they book with a phone number."
- **Client detail:** call button, counts, note (multi-line, 1000 max with a counter, "Save note"; only you and your business can see it), and history (date, service, staff, status), newest first.
- **Income:** Week view adds a line under the rows, "This week: N completed · SAR X". The More tab (owner) shows "This month so far" from `bookings(firstOfMonth, now)` through `income`. A month is at most 31 days, inside the server limit.

- [ ] **Step 1: Write the failing tests:** sample clients listed with counts. Search by last four digits filters. A note round-trips and the counter shows `١٢/١٠٠٠` in Arabic. A client with 2 no-shows shows the warning style (assert the text). Staff mode has no Clients tab (already covered by Task 7) and the clients query is never called for staff (spy on the backend).
- [ ] **Step 2: Run** → fails. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `feat(mobile): client list, notes and income summary`.

### Task 12: App — staff accounts: invites, staff mode, photo consent

**Files:**
- Create: `src/features/biz/staffMode/{Invites.tsx,MyStaffCard.tsx}` with tests
- Modify: `src/features/profile/Profile.tsx` (invites at the top when any), `src/features/biz/More.tsx` (staff: "Show my photo to customers" toggle via `setMyPhotoVisible`, "Leave this business"), `src/state/bizQueries.ts` (`useMyInvites`, `useAnswerInvite`), `src/i18n/{ar,en}.ts`

Behaviour:
- **Profile** shows each invite: "{business} added you as {staff name}. Link your account to see your calendar there." with "Accept" and "Decline". Accept → `answerInvite(true)`, refresh `myBusinesses`, and offer "Open business mode". Decline → it disappears.
- **Staff More tab:** the photo toggle (on means customers see the photo, unless the business hides all photos, in which case the hint says so), and "Leave this business" with confirm (`leaveStaff`, then back to customer mode).
- Demo: invites exist only when the owner gives a staff member the demo user's own phone. Document this in the README in Task 14.

- [ ] **Step 1: Write the failing tests:** with a demo state where a sample staff row has the user's phone, Profile shows the invite; Accept → `myBusinesses` includes the staff role and the "Open business mode" button routes to `/calendar`. Decline removes it. Staff More: the toggle calls `setMyPhotoVisible` and Leave calls `leaveStaff` and `leaveBusiness`.
- [ ] **Step 2: Run** → fails. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `feat(mobile): staff invites, staff mode and photo consent`.

### Task 13: Photos — business photos and staff photos in private Storage

**Files:**
- Create: `supabase/migrations/0023_photos.sql`, `supabase/tests/21-photos.test.mjs`, `src/features/biz/photos/{Photos.tsx,pickImage.ts}` with tests, route `biz/photos.tsx`, `src/features/business/PhotoStrip.tsx`
- Modify: `supabase/tests/helpers.mjs` (storage stand-in), `supabase/tests/11-grants.test.mjs` (`business_photos`), `src/data/types.ts` (`BusinessDetail.photos: string[]`), `src/data/backend.ts` (`photoUrls(paths: string[]): Promise<Record<string, string>>`), both backends, `bizBackend.ts` (`listPhotos`, `addPhoto`, `deletePhoto`, `setStaffPhoto`), `src/features/business/BusinessPage.tsx` and `StaffList.tsx` (show photos), `src/features/biz/editors/StaffEditor.tsx` (photo picker)

**Interfaces:**
- DB: table `business_photos (id uuid primary key default gen_random_uuid(), business_id uuid not null references businesses on delete cascade, path text not null unique, sort_order int not null default 0, created_at timestamptz not null default now())`. RLS: read if `is_business_visible(business_id)`, write if `is_business_owner(business_id)`. Grants select to `anon, authenticated` and insert/delete to `authenticated`. More than 6 per business → `too_many_photos` (trigger). Bucket `photos`, private (`insert into storage.buckets (id, name, public) values ('photos', 'photos', false) on conflict do nothing`). `storage.objects` policies for bucket `photos`:
  - insert/update/delete by the owner for paths `business/<business_id>/…` and `staff/<staff_id>/…` of their business;
  - select for `business/<id>/…` when `is_business_visible(id)`;
  - select for `staff/<staff_id>/…` when that exact path is the `photo_path` of a row in `staff_public`, or the caller owns the business, or the caller is that staff member.
- Test harness: in `makeDb`, create schema `storage`, tables `storage.buckets (id text primary key, name text, public boolean)` and `storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid)` with RLS on and the same grants Supabase gives (`select, insert, update, delete` to `anon, authenticated`), and `storage.foldername(name text) returns text[]` (every path segment but the last). This lets the migration's policies apply and be tested.
- App: `pickImage(): Promise<string | null>` uses `expo-image-picker` (library, images only), then `expo-image-manipulator` to resize to at most 1600 px on the long side, JPEG 0.8, and returns a local uri. Live upload: `fetch(uri)` → `arrayBuffer()` → `storage.from('photos').upload(path, buf, { contentType: 'image/jpeg' })`, path `business/<id>/<uuid>.jpg` or `staff/<staffId>/<uuid>.jpg`. Then insert the `business_photos` row, or set `staff.photo_path`. Display: `photoUrls` → `createSignedUrls(paths, 3600)`. Demo stores the local uri as the path and `photoUrls` returns it unchanged.

Behaviour: Manage → Photos lets the owner add up to 6 business photos, delete them, and see a count "3 of 6". The staff editor can add, replace or remove a staff photo (the public toggle still decides if customers see it). On the customer side, the business page shows a horizontal photo strip above the name when there are photos, and the staff list shows the photo when `photoPath` is set (already filtered by `staff_public`).

- [ ] **Step 1: DB tests** in `21-photos.test.mjs`:
  - a 7th photo → `too_many_photos`;
  - anon can select `business_photos` of `BARBER` (approved) but not `PENDING_BIZ`;
  - storage: `OWNER` inserts an object at `business/<BARBER>/a.jpg` and is refused at `business/<SPA>/a.jpg`;
  - anon selects `business/<BARBER>/a.jpg`;
  - a staff photo object at `staff/<S1>/p.jpg` is invisible to anon while `show_photo` is false, and visible after `STAFF_USER` links and calls `set_my_photo_visible`. The path must equal `staff.photo_path`.
- [ ] **Step 2: App tests:** the Photos screen, with `pickImage` mocked to return a uri, adds a photo and shows "1 of 6", and the add button is disabled at 6. The business page renders the strip when `photos` is non-empty and nothing when empty. The staff editor sets and removes a photo.
- [ ] **Step 3: Run** → fails. **Step 4: Implement** (`npx expo install expo-image-picker expo-image-manipulator`; follow the SDK 58 docs for both).
- [ ] **Step 5: Run** everything → pass. **Controller, owner's yes:** push 0023 (dry run first), regenerate types, run the live tests.
- [ ] **Step 6: Commit** `feat: business and staff photos in private storage`.

### Task 14: Walk-through on the simulator, run guide, follow-ups

**Files:**
- Modify: `apps/mobile/README.md` (business mode: demo, live test owner `+966500000101`, how invites work in demo), `docs/superpowers/plans/2026-11-21-plan1-followups.md`

- [ ] **Step 1: Demo walk-through in Arabic and English** on the iPhone simulator (the iOS 27.2 runtime is installed). Register a barber → calendar with sample bookings → complete one, no-show one, then correct it → add a walk-in in two taps → add a service and a staff member → set split hours, one past midnight → close tomorrow and see "needs attention" → client list and a note → invite flow (give a staff member the demo phone, accept from Profile, staff mode) → switch back to customer mode. Take a screenshot of each screen in both languages and check right-to-left layout, mirrored arrows, Arabic digits and Latin phone numbers.
- [ ] **Step 2: Live walk-through:** sign in as `+966500000101`, enter business mode for "[DEMO] Test Barber", add a walk-in, complete it, cancel a customer booking made from the other test number, and check the rows with SQL (read-only). Add a business photo and see it on the customer side from the other account.
- [ ] **Step 3: Run everything:** `npm test`, `tsc`, lint, and the live tests.
- [ ] **Step 4: Update follow-ups.** Close the Plan 3 section (each item with the task that closed it) and move "re-review after approval" from Plan 4 to closed. Add under Plan 4: notify customers when a business cancels; the admin approval screen (pending businesses wait for it); Eid special prices; an audit log of status corrections; deleting the live owner change on "[DEMO] Test Barber" before the pilot.
- [ ] **Step 5: Commit** `docs(mobile): business mode run guide and follow-ups`.

---

## After this plan

Done means: an owner can register (pending in live, approved with sample data in demo), set up services, staff, rooms, hours, Ramadan hours, closures and prayer settings, run the calendar with walk-ins and status changes, keep client notes, invite staff who accept and see their own calendar, and add photos. All of this passes `npm test`, and it is checked on the simulator in both languages and against the live project.

Next is Plan 4: the admin panel (approving businesses, which pilot businesses need), notifications, Maestro tests, Sentry, and account deletion.
