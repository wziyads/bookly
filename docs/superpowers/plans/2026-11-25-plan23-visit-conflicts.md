# Plan 23 — Site visits respect the venue's own calendar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two Plan 19 minors, confirmed against the code on 2026-11-25:
1. A site visit can be booked while the hall is booked for an event, or on a day the venue marked closed. `_slot_check` (latest: `0043_site_visits.sql`) never looks at `venue_bookings` or `venue_price_overrides`.
2. The visit-hours hint always says prayer times are blocked («وتُحجب أوقات الصلاة تلقائيًا»), even when the venue turned prayer blocking off.

**Architecture:** One migration, `0047_visit_conflicts.sql`, redefines `_slot_check` from its latest text. It adds a site-visit-only check that returns a new code, `venue_busy`. Every path that uses `_slot_check` follows: `available_slots`, `slots_on_date`, `next_free_slots` and `create_booking`. So such slots are no longer offered, and booking one in a race is refused. The app translates `venue_busy` and makes the hint follow the prayer setting.

**Tech Stack:** Supabase Postgres (PGlite tests), Expo / React Native, Jest.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §7 venues ("An optional site visit, booked as a slot, before the session booking"), §8.3. Follow-ups doc, section "Plan 19 — venue site visits", minors.

## Builder's calls

- **A visit slot is `venue_busy` when its time `[start, end)` overlaps either of these:**
  1. A booking of the same venue in `venue_bookings` whose status is `pending_payment` or `confirmed`. The section doesn't matter: visitors tour the venue while an event runs, which is not acceptable.
  2. A closure of the whole venue in `venue_price_overrides` with `closed`, covering the visit's Riyadh date, and `section_id is null`:
     - With `session_id is null`, the venue is closed all of that day, 00:00–24:00 Riyadh.
     - With `session_id` set, the closure covers that session's time on each date in the range. A session may end the next day; use the same "end ≤ start means the next day" rule as the venue code in 0041.
- **Closures that don't block:** a closure of one section only (`section_id` set) leaves the venue open, so visits stay possible.
- **Ordinary services:** nothing changes for them; the check runs only for `kind = 'site_visit'`.
- **Copy:** `errors.venue_busy` reads «المكان محجوز أو مغلق في هذا الوقت. اختر وقتًا آخر.» / "The venue is booked or closed at this time. Choose another time." The app's translator lives in `src/lib/errors.ts`; see how other codes are mapped.
- **Visit-hours hint (`bizVisit.hoursHint`):** keep the prayer clause only when the business closes for prayer. Add `bizVisit.hoursHintNoPrayer`, «تُحجز الزيارات في أوقات من يستقبل الزوار.» / "Visits are booked in the hours of the staff who receive visitors.", and pick between the two keys by the business's `closesForPrayer`.
- **Also in this PR:** the follow-ups doc records 0046 as live. Replace the Plan 22 section's line "Not live yet: push `0046` (owner's yes)." with "Live (2026-11-25, owner's yes): `0046_review_window.sql` pushed after PR #30 merged; no type changes; live tests 32 passed, 1 skipped; smoke ok."

## Global Constraints

- Arabic first, both languages.
- Every existing test stays green (`npm test` at the repo root). tsc and lint clean in `apps/mobile`.
- Hardening: fixed `search_path`; grants re-applied exactly as the latest migration did for `_slot_check` (revoked from public, anon and authenticated in 0043).
- Performance: the check runs once per candidate slot. Use indexed lookups (`venue_bookings` by business and time, overrides by business). State the indexes you rely on, and add one only if a lookup would scan the whole table.
- No live change without the owner's yes.

## Review Focus

1. **A session that runs past midnight:** an evening event 19:00–02:00 blocks a visit at 01:00 the next morning (Task 1 test).
2. **Cancelled bookings:** a cancelled event booking does not block visits (Task 1 test).
3. **One closed section:** a closure of one section only leaves visits open (Task 1 test).

---

### Task 1: Database — `0047_visit_conflicts.sql`

**Files:** Create `supabase/migrations/0047_visit_conflicts.sql`. Test in `supabase/tests/43-visit-conflicts.test.mjs`, following `40-site-visits.test.mjs` for venue and visit setup.

- [ ] Tests:
  - A confirmed venue booking 19:00–23:00 on day D. The visit slots on D that overlap it are missing from `slots_on_date`. Slots before it remain.
  - The same with `pending_payment`.
  - A cancelled booking blocks nothing.
  - An event 19:00–02:00 blocks a visit at 01:00 on D+1.
  - A whole-venue closure (`session_id` and `section_id` both null, `closed`) on D gives no visit slots on D. D+1 is unaffected.
  - A session closure (`session_id` set, `section_id` null) blocks only that session's hours on D.
  - A closure of one section only blocks nothing.
  - `create_booking` for a visit at a busy time raises `venue_busy`.
  - An ordinary service at a venue-category business is unaffected. If no such fixture exists, assert the code path by `kind`.
- [ ] Write the migration: copy `_slot_check` from its latest text, change only the site-visit branch, and re-apply the grants.
- [ ] Run `node --test supabase/tests/43-visit-conflicts.test.mjs`, then `npm run test:db`.
- [ ] Commit `fix(db): site visits are not offered while the venue is booked or closed`.

### Task 2: App, docs

**Files:** `apps/mobile/src/lib/errors.ts`, `src/i18n/ar.ts`, `src/i18n/en.ts`, `src/features/biz/venue/SiteVisitSettings.tsx`, plus their tests, and `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

- [ ] Tests:
  - `errorText` of `venue_busy` gives the copy above.
  - The settings screen shows `hoursHint` when `closesForPrayer` is true, and `hoursHintNoPrayer` when it is false.
- [ ] Implement.
- [ ] Follow-ups doc:
  - Cross out, marked "Done in Plan 23", the two Plan 19 minors: "the visit-hours hint promises prayer blocking even when the venue turned it off" and "venue closed days and session bookings do not block visit slots".
  - Add a short "Plan 23" section that ends "Not live yet: push 0047 (owner's yes)."
  - Make the 0046 live replacement from the Builder's calls.
- [ ] Run the suite, tsc and lint.
- [ ] Commit `fix(mobile): venue_busy in words; the visit-hours hint follows the prayer setting`.

### Task 3: Live (owner's yes)

- [ ] Push 0047 and run the live tests.
