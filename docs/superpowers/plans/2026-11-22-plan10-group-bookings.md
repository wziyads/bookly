# Plan 10 — Group Bookings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Group bookings (spec §8.4 mode 3, wave 1b): for event services, one booker books several people, spread across staff together (in parallel) or one after another, with each person's gender checked. One booking, one payment (no payments yet: one booking means one card, one cancellation, one place in the booking limit).

**Architecture:** A `booking_groups` row ties together one ordinary booking row per person (`bookings.group_id`), so staff and room constraints, prayer rules, the calendar and every business screen keep working per person. Two new functions — `group_slots` (start times where every person fits) and `create_group_booking` (all or nothing) — reuse `_slot_check`. The app adds a "booking for a group" path from the business page, and groups appear as one card for the customer and as tagged bookings for the business.

**Tech Stack:** Supabase Postgres (PGlite tests), Expo, React Native, React Query, i18next.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §8.4 mode 3, §8.3 (gender, booking for others), §7.3 (prayer), §8.5 (lifecycle), §3 anti-goals, §12 (gender matching including guests). The owner said "keep going" / "don't stop".

## Builder's calls

- Only event services may offer group bookings (spec): business setting `group_bookings` (off by default; `invalid` for other categories), up to 6 people per group.
- The booker lists 2–6 people: each with a name (the booker may be one of them, "أنا"), a gender, and one service of that business (people may choose different services). Gender is checked per person exactly as for a single booking (service rule, business serves, staff gender rule).
- Arrangement, chosen by the booker: **together** (everyone starts at the same time, each with a different staff member) or **one after another** (the first starts at the chosen time; each next person starts when the previous person's staff time ends — end plus buffer — with any eligible staff, the same one allowed).
- The chosen start must be on the business's grid; later starts in "one after another" need not be. Prayer rules apply to each person's service as for a single booking. Rooms as for single bookings.
- One booking: created all or nothing; counts as one booking towards the three-upcoming limit; each named person must be free (person lock) — two people in one group may not share a name; cancelling cancels every upcoming person in the group; the free-cancel window counts from the first start.
- The business sees each person as a booking on the calendar with a «مجموعة · ٣» tag and the booker's phone; it can mark each person separately (completed, no-show) and cancel the whole group.
- Home visits are not offered for groups in this plan.

## Global Constraints

- Arabic first; both languages; Arabic counts via `countText`; Arabic-Indic digits.
- Personal data as today: names and phone only to the booker, the owner and the assigned staff (per person row).
- Every existing database and app test keeps passing; single bookings unchanged.
- No live change without the owner's yes.

## Review Focus

1. **All or nothing:** if any person cannot be placed at create time (taken meanwhile, gender, prayer), nothing is stored. → Task 1.
2. **Together means different staff:** two people "together" never get the same staff member; a business with one eligible staff member offers no "together" time for two. → Task 1.
3. **Gender per person:** a male guest for a women-only service, or a female guest with a male-only staff rule, is refused / gets no time. → Task 1.
4. **Limits:** a group counts once towards the three-booking limit; a person already booked at that time blocks the group (`person_busy`); duplicate names in one group are refused. → Task 1.
5. **Cancelling:** cancelling the group cancels every upcoming person and only them; the business sees all of them cancelled. → Tasks 1 and 3.

---

### Task 1: Database — `0034_group_bookings.sql`

**Files:** Create `supabase/migrations/0034_group_bookings.sql`; Test `supabase/tests/31-group-bookings.test.mjs`.

- `businesses.group_bookings boolean not null default false` with a guard (only `event_service`; `invalid`).
- `booking_groups (id uuid pk, business_id → businesses, booked_by → profiles, arrangement text check in ('together','sequence'), created_at)`; closed to clients (read through functions). `bookings.group_id uuid null → booking_groups on delete set null` with an index.
- `group_slots(p_business_id uuid, p_people jsonb, p_date date, p_arrangement text) returns table (start_at timestamptz)` — `p_people` is an array of `{service_id, gender}`; a start is returned when an assignment exists (together: a distinct eligible staff member per person, found by backtracking; sequence: each person placed in order). Same notice, days-ahead and grid rules as `slots_on_date`. Granted to `anon, authenticated`.
- `create_group_booking(p_business_id uuid, p_start timestamptz, p_arrangement text, p_people jsonb, p_notes text default null) returns uuid` (the group id) — `p_people` items `{service_id, name, gender, self boolean}`; at most one `self` (uses the profile's name and gender); 2–6 people (`invalid`); names required and ≤80 (`name_required`, `too_long`), unique within the group (`duplicate`); `group_unavailable` when the business does not offer groups; same locks, approved-business, booking-limit (counting the group once), person-lock and gender checks as `create_booking`; any person that cannot be placed raises that person's code (`staff_busy`, `gender_mismatch`, …) and stores nothing. Each person row: `source 'app'`, `for_self` per person, `person_phone` = booker's phone, `group_id`.
- `cancel_booking` (latest definition): cancelling a booking that has a `group_id` cancels every upcoming booking of the group (by the booker); the business's cancel likewise cancels the whole group. Redefine from the latest text with only that change.
- Reads: `my_bookings` and `business_bookings` add `group_id`, `group_size` (number of people in the group), `group_arrangement`. Redefine from the latest text (0033) with only that change.

- [ ] **Step 1: Failing tests** for each rule and Review Focus 1–5; the whole existing suite must stay green.
- [ ] **Step 2–4:** implement; `npm run test:db` green.
- [ ] **Step 5: Commit** `feat(db): group bookings`.

### Task 2: Data layer

Types: `BusinessDetail.groupBookings`, `BizSettings.groupBookings`, `GroupPerson { serviceId, name, gender, self }`, `GroupQuery { businessId, day, arrangement, people: { serviceId, gender }[] }`, `Backend.groupSlots(q)`, `Backend.createGroupBooking(input)` → group id, `MyBooking.groupId/groupSize/groupArrangement`, `BizBooking.groupId/groupSize`; demo and live; error codes `group_unavailable`, `duplicate` (if new); contract cases (live-safe: read-only checks only).

- [ ] Failing tests; implement; green; commit `feat(mobile): group bookings data layer`.

### Task 3: Screens

- Business page (event services with groups on): «حجز لمجموعة» button → a group flow: people (add up to 6: name, gender, service; "أنا" toggle for one), arrangement (معًا / واحدة تلو الأخرى), day and time (from `groupSlots`), confirm (each person, service, staff-free summary, total price). Errors shown on the step they belong to.
- My Bookings: a group shows as one card («مجموعة · ٣ أشخاص») with each person's service and time; cancel cancels the group (confirmation says so).
- Business: Settings toggle «حجوزات المجموعات» (event services only); calendar card tag «مجموعة · ٣».

- [ ] Failing tests; implement; green; commit `feat(mobile): book for a group`.

### Task 4: Follow-ups and live

- [ ] Follow-ups (home visits for groups; deposits for groups when payments arrive; editing a group); commit.
- [ ] Live (only with the owner's yes): push 0034, regenerate types, run the live tests.
