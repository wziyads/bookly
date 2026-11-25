# Plan 36 — The earliest free time stops at the first free slot

> Lighter mode: one implementer, one review. Repo audit item 1 (and the part of item 4 it touches). Owner said "start".

## Problem
`next_free_slots` (latest `0043_site_visits.sql` ~L407) shows the earliest free time on each Home/Search card; the app
refreshes it every 60 s (needed: a passed time must leave the card). For each business and day it runs
`slots_on_date` for **every** active service — which builds every candidate slot of the day (and of the previous day, for
shifts past midnight) and runs `_slot_check` (~15 queries) on each — then takes `min()`. Local PGlite: 10 modest
businesses 8.6 s, 20 → 17 s; Supabase cuts anonymous queries at 3 s. Live today (1 business, 1 service, 1 staff): 81 ms.

## Fix (migration `0057_fast_next_free.sql`, app unchanged)
- New internal helper `_first_free_slot(p_business_id uuid, p_day date, p_person_gender gender) returns timestamptz`:
  build the business's candidate `(service, staff, start)` rows for that day **without** checking them — the exact same
  candidates `slots_on_date`/`available_slots` would produce for every active non-site-visit service of that business in
  the right section (same step, same shifts incl. the previous day's after-midnight part, same section/gender and pet
  clinic rules) — ordered by `start`, then loop and return the first whose `_slot_check(...) = 'ok'`. Read
  `slots_on_date` and `available_slots` (latest `0033_home_visits.sql`) and reuse their candidate expressions exactly.
- `next_free_slots`: same signature, same result; replace the per-day `min()` over `slots_on_date` with
  `_first_free_slot`. Keep the 50-id cap, the 14-day cap, the approved/gender checks and the site-visit exclusion.
- `_first_free_slot` is internal: revoke from public/anon/authenticated; `stable`, `set search_path = public`.
  `next_free_slots` keeps its grants; copy it from 0043 with only this change. `set lock_timeout = '5s'`.
- Leave `slots_on_date` / `available_slots` themselves alone (the time step's lists keep using them).

## Tests — equivalence is the point
`supabase/tests/53-fast-next-free.test.mjs`:
- **Equivalence:** load 0043's `next_free_slots` text under another name (as `51-hall-clients` did for 0054) and compare
  with the new one on many fixtures: several businesses; services with different durations/steps/buffers; staff with
  split shifts and a shift past midnight; time off; existing bookings filling the first slots; prayer closures; min notice;
  same-gender-staff services; a pet clinic (no gender); a business with nothing free for days; a venue (site visit only →
  no time); a suspended business (no row). Results must be identical.
- **Speed sanity:** with ~10 businesses × 8 services × 3 staff and free slots, the new call is much faster than the old
  one on PGlite (assert new < old / 3, or < 1 s), so a regression to "build everything" is caught.
- Grants: `_first_free_slot` not executable by anon/authenticated; `next_free_slots` unchanged.

## Doc
Follow-ups doc: Plan 36 section; in the "Repo audit (2026-11-25)" section mark the slow-earliest-time item done (keep the
previous-day item open unless also fixed). "Not live yet: push 0057 (owner's yes)."
