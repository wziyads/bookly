# Plan 27 — Site visits overlapped later are flagged «تحتاج متابعة» Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the gap Plan 23 left open ("overlaps made the other way round are not flagged").

- Plan 23 stops customers from booking a site visit while the venue is booked or closed.
- It does nothing when the order is reversed: an event is booked, or a closure saved, after a visit is already booked. The owner gets no sign of the overlap.
- The app already has a "needs attention" mechanism for ordinary bookings left uncovered by staff, time-off or shift changes. It has three parts:
  - `_booking_conflict` (latest: `0022_clients.sql`) sets `conflict`, which `business_bookings` returns.
  - Cards and the detail screen show «تحتاج متابعة».
  - The calendar has a `?attention=1` filter, and editors show "N upcoming bookings need follow-up" (`features/biz/editors/AffectedNotice.tsx`, `features/biz/calendar/attention.ts`).
- Reuse it for venues.

**Architecture:**
- One migration, `0051_visit_attention.sql`, redefines `_booking_conflict`. It is copied from `0022`, keeps the same signature and adds one condition: the booking's time overlaps an event or closure that makes the venue unavailable. It uses `_venue_unavailable` from 0047.
- The app adds three things:
  - The venue calendar's visit cards show the flag.
  - The venue calendar learns the `attention` filter.
  - The venue closure editor shows the affected-bookings notice after saving a closure.

**Tech Stack:** Supabase Postgres (PGlite tests), Expo / React Native, React Query, Jest.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §7 venues (site visits), §8.10 (business dashboard). Follow-ups doc, Plan 23 minor "Overlaps made the other way round are not flagged".

## Builder's calls

- **`_booking_conflict`.** Keep the existing rule: `p_status = 'confirmed' and p_source = 'app'` and one of the three staff, time-off and shift conditions. Add a fourth alternative: `or _venue_unavailable(p_business_id, p_start, p_busy_until)`.
  - A venue's only slot bookings are site visits.
  - At a business that is not a venue, `_venue_unavailable` finds no venue bookings or closures, so nothing changes. Verify this in a test.
  - Same signature, so use `create or replace` and re-apply the revoke exactly as 0022 did.
- **No cancellation and no push.** A flagged visit stays booked, as other uncovered bookings do. The owner decides, and cancelling notifies the visitor as today.
- **Venue calendar** (`features/biz/venue/VenueCalendar.tsx`):
  - `VisitCard` shows the attention badge exactly as `BizBookingCard` does: a red border, and `Badge` icon `alert` with `bizCal.attention`.
  - The screen reads `?attention=1`, as `Calendar.tsx` does (around lines 64–80). When it is set, show only flagged upcoming visits across the booking window, using `bookingsAhead` and the same chip to turn the filter off. Venue bookings are never flagged, so they are hidden while the filter is on.
- **Venue closure editor** (`features/biz/venue/VenueOverrideEditor.tsx`): after saving an override with `closed`, compute `countAffected(backend, business.id, now)`.
  - If it is above 0, stay on the screen and show `AffectedNotice` (its button opens `/calendar?attention=1`).
  - Otherwise go back as today.
  - A price override, one without `closed`, always goes back as today.

## Global Constraints

- Arabic first, both languages.
- Every existing test stays green (`npm test` at the repo root). tsc and lint stay clean in `apps/mobile`.
- Hardening: fixed `search_path`; grants re-applied as the latest migration did; the function copied with only the stated change.
- No live change without the owner's yes.

## Review Focus

1. **Venue booking cancelled:** the visit is no longer flagged (Task 1 test).
2. **Barber with a "closure" row:** not possible, but a business that is not a venue is never flagged by the new clause (Task 1 test).
3. **Price override saved:** no notice, and the editor goes back (Task 2 test).

---

### Task 1: Database — `0051_visit_attention.sql`

**Files:**
- Create: `supabase/migrations/0051_visit_attention.sql`.
- Test: `supabase/tests/47-visit-attention.test.mjs`. Reuse venue, visit and closure setup from `43-visit-conflicts.test.mjs`.

- [ ] **Tests:**
  - A visit booked first, then a confirmed venue booking overlapping it: `business_bookings` returns the visit with `conflict = true`.
  - Cancel that venue booking: `conflict = false`.
  - A whole-venue closure saved after the visit flags it. Deleting the closure clears the flag.
  - A visit outside the event's time is not flagged.
  - The barber's ordinary booking is unaffected; the existing staff, time-off and shift flags behave as before.
  - The visit receiver's time off still flags the visit as before.
- [ ] **Migration:** write it, then run `node --test supabase/tests/47-visit-attention.test.mjs` and `npm run test:db`.
- [ ] **Commit:** `feat(db): a site visit overlapped by a later event or closure needs attention`.

### Task 2: App — venue calendar flag and filter; closure editor notice; docs

**Files:**
- `apps/mobile/src/features/biz/venue/VenueCalendar.tsx`
- `features/biz/venue/VenueOverrideEditor.tsx`
- the demo (see below)
- tests next to each
- `docs/superpowers/plans/2026-11-21-plan1-followups.md`

**Demo:** the demo's `biz.bookings` conflict computation has to mirror the server. Find where the demo sets `conflict`, and add the venue-unavailable check using the demo's venue calendar (`venueUnavailable`, from Plan 23's demo parity).

- [ ] **Tests:**
  - **Visit card:** a visit with `conflict: true` in the venue calendar shows `ar.bizCal.attention`; one without shows nothing.
  - **Attention filter:** with `?attention=1`, the venue calendar lists only flagged upcoming visits, and the chip turns the filter off.
  - **Closure notice:** saving a closure that leaves one visit uncovered shows the affected notice and stays on the screen; saving a closure that leaves none goes back.
  - **Price override:** saving a price override goes back, with no count.
  - **Demo:** a demo visit overlapping the demo's seeded venue event, or a saved demo closure, comes back with `conflict: true`.
- [ ] **Implement.**
- [ ] **Follow-ups doc:** cross out the Plan 23 minor "Overlaps made the other way round are not flagged …" and add a "Plan 27" section ending "Not live yet: push 0051 (owner's yes)."
- [ ] **Verify:** run the suite, tsc and lint.
- [ ] **Commit:** `feat(mobile): flagged site visits in the venue calendar; the closure editor counts what it uncovers`.

### Task 3: Live (owner's yes)

- [ ] Push 0051 (no type change expected), then run the live tests.
