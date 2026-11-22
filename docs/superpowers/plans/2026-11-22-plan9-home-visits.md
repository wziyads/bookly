# Plan 9 — Home Visits Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Home visits (spec §8.4 mode 2, wave 1b): for barbers and event services that enable it, the customer's location is checked against the business's service radius, a travel fee is added, and travel time is blocked on the staff member's calendar before and after.

**Architecture:** Bookings get `busy_from` (the start for visits in the shop, start minus travel for home visits) next to the existing `busy_until`; every overlap check and both exclusion constraints move from `starts_at` to `busy_from`. Slot functions and `create_booking` take an "at home" option and the customer's location. The app adds a "where" choice to the booking flow, home-visit settings for the business, a per-service switch, and the address on the business's calendar.

**Tech Stack:** Supabase Postgres (PGlite tests), Expo (`expo-location`), React Native, React Query, i18next.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §8.4 (home visit), §8.2 (service: "whether it is offered as a home visit"), §7.3 ("Home visits follow the same [prayer] setting"), §8.6 filter "home visit". The owner said "keep going".

## Builder's calls

- Only barbers and event services may turn on home visits (spec). Business settings: on/off, radius 1–50 km (default 10), travel fee 0–500 SAR (default 0), travel time 0–120 minutes each way (default 30). Each service has "offered as a home visit".
- The booking flow asks "where" only when the business has home visits on and the service offers it. At home: the device location (with permission) or nothing; the distance from the business (straight line) must be within the radius (`out_of_area`); the business must have its location set. An address line (≤ 300 characters) is required.
- Price shown and stored: the service price; the travel fee is stored separately and shown as "رسوم الانتقال" and in the total.
- The staff member is busy from `start − travel` to `end + buffer + travel`; the whole busy time must lie within one shift; prayer rules apply to the service time as in the shop. Home visits never take a room.
- The business sees "زيارة منزلية", the address and a map link on the booking; the customer sees "في منزلك" and the fee.
- The search filter for home visits is left for later.

## Global Constraints

- Arabic first; both languages; Arabic-Indic digits; SAR with VAT label as elsewhere.
- Location is personal data: stored only on the booking, shown only to the owner and the assigned staff member (like the phone), removed by account deletion (anonymise `home_lat`, `home_lng`, `home_address` with the person).
- Every existing database test keeps passing (the engine change must not alter shop visits).
- No live change without the owner's yes.

## Review Focus

1. **Shop visits unchanged:** with home visits off, slots, bookings, walk-ins, rooms and the "needs attention" list behave exactly as before. → Task 1.
2. **Travel blocks the calendar:** a home visit at 16:00 with 30 minutes' travel makes 15:30–16:00 and the time after the service unavailable for that staff member, and a shop booking cannot squeeze into it. → Task 1.
3. **Out of area or no business location:** refused with a clear code; nothing stored. → Task 1.
4. **Privacy:** location and address visible only to the owner and assigned staff; removed on account deletion. → Task 1.
5. **Prayer and shift edges:** travel before the shift start, or the busy time crossing a shift end, makes the slot unavailable. → Task 1.

---

### Task 1: Database — `0033_home_visits.sql`

**Files:** Create `supabase/migrations/0033_home_visits.sql`; Test `supabase/tests/30-home-visits.test.mjs`.

- Columns: `businesses.home_visits boolean default false`, `home_radius_km int default 10 check 1–50`, `home_fee numeric(10,2) default 0 check 0–500`, `home_travel_min int default 30 check 0–120`; a guard so only `barber` and `event_service` can turn `home_visits` on (`invalid`). `services.home_visit boolean default false`. `bookings.busy_from timestamptz not null` (backfilled to `starts_at`; defaulted to `starts_at` for inserts that do not set it), `at_home boolean default false`, `home_lat`, `home_lng double precision`, `home_address text` (≤ 300), `travel_fee numeric(10,2) default 0`.
- Both exclusion constraints (staff, room) recreated on `tstzrange(busy_from, busy_until)`; every function that compares a candidate time with existing bookings (slot check, free room, walk-in, booking conflict/attention, business calendar) compares with `busy_from` instead of `starts_at` — each redefined from its current text with only that change.
- `available_slots`, `slots_on_date` and `create_booking` gain `p_at_home boolean default false` (and `create_booking` also `p_home_lat`, `p_home_lng`, `p_home_address`); with `p_at_home` they apply the builder's calls (`home_unavailable` when the business or service does not offer it, `out_of_area`, `address_required`, `no_location` when the business has no coordinates). Old calls without the new arguments behave exactly as before.
- Customer reads (`my_bookings`) and business reads return `at_home`, `travel_fee` (customer and business) and `home_address`, `home_lat`, `home_lng` (owner and assigned staff only; `null` to others).
- `delete_my_account` (from 0032's text) also clears `home_lat`, `home_lng`, `home_address` on the person's bookings.

- [ ] **Step 1: Failing tests** for Review Focus 1–5 and each code; the whole existing suite must stay green.
- [ ] **Step 2–4:** implement; `npm run test:db` green.
- [ ] **Step 5: Commit** `feat(db): home visits with travel time on the staff calendar`.

### Task 2: Data layer

`BizSettings` (`homeVisits`, `homeRadiusKm`, `homeFee`, `homeTravelMin`), `BizService.homeVisit`, `ServiceInput.homeVisit`, `BusinessDetail.homeVisits` + `homeFee`, `Service.homeVisit`, `SlotQuery.atHome`, `BookingInput.home?: { lat, lng, address }`, `MyBooking.atHome/travelFee`, `BizBooking.atHome/homeAddress/homeLat/homeLng/travelFee`; demo and live; new error codes; contract cases.

- [ ] Failing tests; implement; green; commit `feat(mobile): home visits data layer`.

### Task 3: Customer booking flow

A "أين تريد الخدمة؟" step (في المنشأة / في منزلي) when offered; at home: "استخدم موقعي الحالي" (expo-location, permission asked on tap), an address field, the travel fee and the total on the confirmation; `out_of_area` shown clearly. Booking detail shows "في منزلك" and the fee.

- [ ] Failing tests; implement; green; commit `feat(mobile): book a home visit`.

### Task 4: Business screens

Settings: "الزيارات المنزلية" (on/off, radius, fee, travel time; shown only for barbers and event services). Service editor: "متاحة كزيارة منزلية" (when home visits are on). Calendar booking card and detail: "زيارة منزلية", the address and "فتح الخريطة".

- [ ] Failing tests; implement; green; commit `feat(mobile): home visits for businesses`.

### Task 5: Follow-ups and live

- [ ] Follow-ups (search filter; driving distance instead of a straight line; per-staff home-visit availability); commit.
- [ ] Live (only with the owner's yes): push 0033, regenerate types, run the live tests.
