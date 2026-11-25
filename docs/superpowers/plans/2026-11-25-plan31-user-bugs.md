# Plan 31 — Bugs users can hit today, and an honest follow-ups doc Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An audit of `docs/superpowers/plans/2026-11-21-plan1-followups.md` (2026-11-25) found:
- a handful of open items that users can hit today, and
- about 40 items that later plans fixed without striking them.

This plan fixes the user-facing bugs that need no product decision, and it brings the doc back in line with the code. It is app-only, with no migration.

**Out of scope:** these are product decisions, recorded as open.
- Whether site visitors belong in a venue's Clients tab (Plan 19).
- Whether linked staff should see the admin's rejection reason (Plan 4a).
- Limiting admin reads of home-visit locations.

**Architecture:** two tasks.
- Task 1 is app fixes in `apps/mobile`.
- Task 2 is the doc. It runs after Task 1, so the two never share the git index.

**Tech Stack:** Expo / React Native, React Query, Jest.

## Builder's calls

1. **Venue "earlier request" screen shows the wrong booking** (Plan 17 minor, a real bug). Files: `features/venue/VenueFlow.tsx` ~84-87, `VenueSummary.tsx` ~91-92.
   - **The problem.** After a dropped connection, the customer may retry with a different date or session, and the server answers that an earlier identical request was already booked. The done screen then says "you are booked at the original time shown below", but the card under it shows the new draft.
   - **The fix.** When `earlier` is true, show what was actually booked. If the submit result carries the earlier booking (id and fields), render the card from it. If it carries only an id, read that booking (the existing venue booking read used by "My bookings") and render from that, or show the notice with a button to that booking and no draft card.
   - Never show the draft under the "earlier" notice.
   - Read the submit hook and the backend result type to pick the narrowest change.
2. **A partly-ended group booking shows in both Upcoming and Past** (Plan 10 minor). File: `features/bookings/MyBookings.tsx` ~35-44.
   - `my_bookings` splits by each row's `ends_at`. In the app, treat a group as one unit: it is upcoming while any of its rows (same `groupId`) is upcoming, so all its rows go to Upcoming, and it moves to Past only when every row has ended.
   - Keep the existing grouping and rendering. Only the split changes.
   - If paging (`my_bookings` caps at 50) could split one group across pages, note it, but don't redesign paging.
3. **Walk-in phone "+966 05…" gives `invalid_phone`** (Plan 5 minor). File: `features/biz/calendar/WalkIn.tsx` ~75.
   - Run the same `normalizeSaPhone` (from `lib/phone.ts`) that the customer screens use before sending, and show the same validation message when it can't be normalised.
4. **Home-visit privacy line isn't true** (Plan 9 minor). Admins can read every booking's location for support and disputes (`bookings_read` … `or is_admin()`, mig 0038). Make the copy honest; don't change the access.
   - ar: «لا يرى موقعك وعنوانك إلا صاحب المنشأة والموظف الذي سيزورك، وفريق دعم Bookly عند الحاجة فقط.»
   - en: "Only the business owner, the team member visiting you and, when needed, Bookly's support team see your location and address."
   - Key `homePrivacy` in `i18n/ar.ts` ~228 and in `en.ts`. Update any test that pins the old text.
5. **`category=venue&today=1` holds today** (Plan 18 minor). Venues need a later day (`filterState.ts` ~39-41), so `Search.tsx` (~31) should not set today for a venue category. Drop the today flag for venues, or move it to the first allowed day if the code already has that notion. Say which you chose.
6. **Arabic counts and copy** (Plan 5 minors).
   - `lib/genderChange.ts`: pick the form with the shared rule in `i18n/count.ts` (the one `countText` uses), so 101–110 read "few" and 111+ read "many", as elsewhere. Keep the existing four keys.
   - The admin suspend notice (`admin.suspendBookings`, ar ~696; used in `AdminBusinessDetail.tsx` ~146) reads oddly for one booking. Give it count forms through the same rule. For example:
     - zero: no sentence, if the screen allows it;
     - one: «يبقى حجز قادم واحد قائمًا، ويراه العميل في حجوزاته.»
     - two: «يبقى حجزان قادمان قائمين، ويراهما العملاء في حجوزاتهم.»
     - few / many: «تبقى الحجوزات القادمة ({{n}}) قائمة، ويراها العملاء في حجوزاتهم.»
     - English: singular and plural.

## Global Constraints

- Arabic first, both languages; i18n parity stays green.
- Every existing test stays green (`npm test -w apps/mobile`); tsc and lint stay clean.
- No new dependencies.
- No migration.

## Review Focus

1. Earlier-request done screen never shows the draft.
2. A group with one row ended and one upcoming appears once, in Upcoming.
3. Walk-in with «+966 05XXXXXXXX» succeeds in the demo.

---

### Task 1: App fixes

**Files:** as listed in the Builder's calls, plus tests next to each (find the existing `VenueFlow`, `MyBookings`, `WalkIn`, `genderChange`, `AdminBusinessDetail` and `Search` tests).

- [ ] **Step 1: failing tests**, one per Builder's call 1–3, 5 and 6, and a text test for 4.
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** app suite, tsc and lint all green.
- [ ] **Step 5:** commit `fix(mobile): the earlier-request screen shows what was booked; a group sits in one list; walk-in phones like the customer's; honest privacy line; Arabic counts`.

### Task 2: Follow-ups doc brought in line with the code

**Files:** `docs/superpowers/plans/2026-11-21-plan1-followups.md` only.

- [ ] **Step 1:** strike every item the audit found DONE, in the doc's style: `~~…~~ Done in Plan N` (or "Done (0029)" where the audit names a migration). The list is in the appendix below. Before striking each item, check its evidence (file:line) still holds. If one doesn't, leave it and say so.
  - For PARTLY items, don't strike. Append a short "(partly: …)" note only where the audit says what remains.
- [ ] **Step 2:** strike the Task 1 items:
  - Plan 17 "earlier request was booked" can show the current draft;
  - Plan 10 partly-ended group in both lists;
  - Plan 5 walk-in phone;
  - Plan 9 privacy line (say: copy made honest; admin reads kept);
  - Plan 18 `category=venue&today=1`;
  - Plan 5 gender-change count;
  - Plan 5 suspend notice for one booking.
- [ ] **Step 3:** add a "## Plan 31 — bugs users can hit today; the doc brought in line (2026-11-25)" section at the end: Built / Minors left / "App only; no migration." Under "Minors left", record the three product decisions from "Out of scope" as open questions for the owner.
- [ ] **Step 4:** commit `docs: the follow-ups doc strikes what later plans fixed; Plan 31`.

## Appendix: audit DONE list (verify each before striking)

| Section | Item (short) | Done by | Evidence |
|---|---|---|---|
| Plan 3 | Packages | Plan 8 | `supabase/migrations/0032_packages.sql` |
| Plan 4 | Generator overwrites admin edits / duplicates periods | Plan 4a | `packages/core/scripts/generate-calendar.ts:51,59`; `0026:124-125` |
| Plan 4 | Moving Ramadan must move the 120-min Isha | Plan 4a (0026) | `0026:150-151` |
| Plan 4 | City added by an admin has no prayer data | Plan 4a (0026) | `0026:178-214` |
| Plan 4 | PDPL anonymising delete | Plan 6 | `0030_account_deletion.sql` |
| Plan 4 | Admin approval screen | Plan 4a | `0026` (pinning in 0052) |
| Plan 4 | Notify the customer when a business cancels | Plan 4b | `0027:128-130` |
| Plan 4 | Arabic photo-permission text | Plan 5 | `apps/mobile/locales/ar.json:2` |
| Customer app checks | "+966 05…" rejected | Plan 5 | `apps/mobile/src/lib/phone.ts:8` |
| Customer app checks | Weekly hours with start = end read as 24 h | — | `0003_schedule.sql:8,18`; `HoursEditor.tsx:82` |
| Customer app checks | Two same-named guests match the first row | moot | `0016:79-80` |
| Customer app checks | No test that a gender change writes the browse gender | — | `features/profile/Profile.test.tsx:92` |
| Customer app checks | Danger button text colour | Plan 5 | contrast checked |
| Plan 4a | Arabic plural for a count of one | Plan 5 | `i18n/count.ts:10-14` |
| Plan 4a | Owner hears about approval only by opening the app | Plan 4b | `0027:14-15` |
| Plan 4b | Outbox clean-up | Plan 5 (0029) | `0029:159-176` |
| Plan 4b | Late daily agenda says "today" | Plan 5 (0029) | `0029:134-135` |
| Plan 4b | Guest SMS carries the booker's wording | Plan 5 (0029) | `0029:93-95` |
| Plan 4b | 24 h reminder minutes after the confirmation | Plan 5 (0029) | `0029:3,26` |
| Plan 4b | Clean up `push_messages` and `cron.job_run_details` | Plan 5 (0029) | `0029:159,178` |
| Plan 4b | Android channel / open settings when refused | Plan 5 | `lib/push.ts:28`; `profile/NotificationsCard.tsx:27` |
| Plan 4b | SMS only recorded | Plan 11 (in code; live use is the owner's) | `0035` |
| Plan 6 | Storage clean-up job | Plan 16 (owner secrets still pending) | `0040`; `supabase/functions/storage-cleanup` |
| Plan 8 | Minors (tag, end button, dialog, months, refresh) | Plan 12 | `packages/PackagesSection.tsx:21-22,44-59` |
| Plan 9 | Income ignores travel fees | Plan 12 | `biz/calendar/income.ts:6` |
| Plan 9 | Minors (out of area, timeout, travel drawing, total, cancel from departure) | Plan 12 | `booking/WhereStep.tsx:20`; `bookings/CancelBooking.tsx:19` |
| Plan 13 | Storage queue | Plan 16 (+ owner) | `0040` |
| Plan 13 | Records and reminders | Plan 14 | `0039` |
| Plan 14 | Record sections hide on any error | Plan 18 | `data/supabase/bizMappers.ts:21-34` |
| Plan 14 | Superseded and overdue records | Plan 18 | `pets/records/RecordItem.tsx:20-30` |
| Plan 14 | `deleteClinicBody` feminine | — | `i18n/ar.ts:868` |
| Plan 17 | Business text in SMS; session names frozen; cancel after the event; notification year + Hijri | Plan 18 (0042) | `0042:18,35-40` |
| Plan 17 | Venue date search (gender, 60 days); editor duplicate; terms viewable; Calendar waits on settings; «القاعة» | Plan 18 | `discovery/filterState.ts:33,47` |

PARTLY (note, don't strike):
- Plan 3 Eid special prices: venues have dated overrides; ordinary services don't.
- Customer app checks, offline sign-out: auth-js now clears the local session first, but `supabaseBackend.ts:151-152` still throws.
- Plan 15 `lock_timeout` habit: only 0042 and 0043 use it.
