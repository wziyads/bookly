# Plan 37 — The time step stops building the whole previous day

> Lighter mode: one implementer, one review. Repo audit item 4.

## Problem
`slots_on_date` (latest `0033_home_visits.sql`) lists a service's slots for a Riyadh calendar date. To include shifts that
run past midnight it calls `available_slots(..., p_date - 1, ...)`, which runs `_slot_check` (~15 queries) on **every**
candidate of the previous day, then keeps only those starting on `p_date`. It also checks today's candidates that start
after the next midnight and drops them afterwards. Measured locally: one day 103 ms, `slots_on_date` 193 ms — about twice
the work for the time step, day search (`search_businesses` with a day) and anything else that lists slots.

## Fix (migration `0058_slots_prev_day.sql`, app unchanged)
`create or replace function slots_on_date` with the **same signature, result and grants**: inline the candidate step of
`available_slots` for each of the two days and apply the date window to the candidates **before** `_slot_check`
(previous day: `t >= p_date 00:00 Riyadh`; the day itself: `t < p_date + 1 00:00 Riyadh`). Keep the two days as two
separate grouped branches combined with `union all` and the same final `order by`, exactly as today, so a time present in
both days' candidates still comes out as two rows, as before (do not merge them). Copy the candidate, check, grouping and
`_booking_end` expressions from `available_slots` unchanged. `available_slots` itself stays as is. `security definer`,
`set search_path = public`, `stable`; `set lock_timeout = '5s'`.

## Tests — equivalence first
`supabase/tests/54-slots-prev-day.test.mjs`: load 0033's `slots_on_date` under another name and require identical rows
(same order, same `staff_ids`) for many fixtures — reuse the business fixtures and helpers from
`53-fast-next-free.test.mjs` (split shifts, shifts past midnight incl. a shift ending exactly at midnight, overrides past
midnight, bookings, time off, prayer, notice/horizon, same-gender staff, pet clinic with null gender, home visits with
travel time (`p_at_home`), a chosen `p_staff_id`, inactive service/staff), across several dates (yesterday … +7) and
both genders. Speed sanity: on a date whose previous day is full of free slots, the new call is clearly faster than the
old (assert new < old × 0.75, or a fixed bound). Grants unchanged.

## Doc
Follow-ups doc: Plan 37 section; strike the "Every slot list also builds the previous day" audit item with
`~~…~~ Done in Plan 37`. "Not live yet: push 0058 (owner's yes)."
