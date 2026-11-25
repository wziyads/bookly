# Plan 28 — Approval pins what the admin reviewed; no reviews of a business that is not approved Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close three minors left open in the follow-ups doc (`docs/superpowers/plans/2026-11-21-plan1-followups.md`):

- Plan 25: "a pending owner can change the name or CR while the admin is reviewing (approval does not pin the version reviewed)".
- Plan 22: "`submit_review` still accepts reviews for a suspended business (pre-existing)".
- Plan 22: "an unchanged 'Update reply' re-saves and bumps `replied_at`".

**Architecture:**
- One migration, `0052_review_approval_integrity.sql`:
  - `admin_set_business_status` gains three optional arguments: the Arabic name, CR and vet licence the admin saw. When approving, a row that no longer matches them is refused with `details_changed`. Old builds send no expected values and keep today's behaviour.
  - `submit_review` (latest `0046`) and `my_reviewable_bookings` (latest `0043`) also require the business to be `approved`.
- The app's approve button sends what the detail screen shows; `details_changed` reads as a fresh message and refreshes the list. The owner's reply button stays off while the text equals the saved reply.

**Tech Stack:** Supabase Postgres (PGlite tests), Expo / React Native, React Query, Jest.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` admin review (Plan 4/4a), reviews (Plan 7).

## Builder's calls

- **Which fields are pinned.** `name_ar`, `cr_number`, `vet_licence`: the identity fields the detail screen shows and a pending owner can edit in Settings (`features/biz/hours/Settings.tsx` ~lines 112-150). Category and city are display-only there, so they are not pinned.
- **Signature change.** New arguments with defaults change the signature, so `drop function admin_set_business_status(uuid, business_status, text)` and create the new one in the same migration; re-apply `revoke all … from public, anon, authenticated` and `grant execute … to anon, authenticated` as 0026/0010 did (read both; copy the exact grants). Nothing else depends on the function (verify with grep: no view, policy or `begin atomic` body names it).
- **Null means "not sent".** `p_name_ar`, `p_cr_number`, `p_vet_licence` default `null`; each is compared only when not null. Compare `vet_licence` as `coalesce(vet_licence, '') <> p_vet_licence`, so the app sends `''` for "no licence shown".
  - Compare the stored, normalised values: the app shows the row's own `name_ar` / `cr_number`, so a plain `<>` is right.
  - Only on `p_status = 'approved'`. A rejection or suspension is about the business, not one version of it; expected values are ignored there.
- **Serialise with the owner's edit.** Read the row `for update` before the comparison, so an owner's update in flight either lands first (and is caught) or waits until after the approval (and then the approved-locks guard refuses it, as today).
- **Error code.** `APP:details_changed`. The app maps it to `admin.detailsChanged`:
  - ar: «عدّل صاحب النشاط بياناته أثناء مراجعتك. راجع البيانات الجديدة ثم قرّر.»
  - en: "The owner changed the business details while you were reviewing. Check the new details, then decide."
  - On this code the screen also refetches the admin list so the new details show at once.
- **Reviews.** `submit_review`: add `and exists (select 1 from businesses b where b.id = bookings.business_id and b.status = 'approved')` to the lookup, so a suspended, rejected or pending business is `not_reviewable`. `my_reviewable_bookings`: the same condition, so the app's «قيّم زيارتك» card (`RateVisit.tsx`, `GroupBookingBody.tsx`) disappears with no app change. A reinstated business is reviewable again inside the 30-day window. Copy both functions from their latest definitions with only that change; keep 0046's `already_reviewed` handling.
- **Unchanged reply.** In `features/reviews/BizReviews.tsx` `Reply`, the button is `disabled` when `!text.trim() || text.trim() === (review.reply ?? '').trim()`. App only; the server keeps accepting an identical reply (an old build may still send one; harmless).
- **Demo parity.** The demo admin `setBusinessStatus` takes the same optional expected values and throws `details_changed` on approve when they differ; the demo `submitReview` / `reviewableBookings` skip businesses whose status is not `approved`.

## Global Constraints

- Arabic first, both languages; i18n key parity tests stay green.
- Every existing test stays green (`npm test` at the repo root). tsc and lint stay clean in `apps/mobile`.
- Hardening: fixed `search_path`; grants re-applied exactly; each function copied from its latest definition with only the stated change.
- Migration number: `0052` follows Plan 27's `0051_visit_attention.sql` (on branch `plan27-visit-attention`, merged first). This branch starts from main without 0051; that is fine, the functions touched here are unrelated.
- No live change without the owner's yes. Old app builds keep working against 0052 (named 3-argument call still resolves).

## Review Focus

1. **Owner edits name between list load and approve:** approval refused with `details_changed`; status stays pending (Task 1 test, Task 2 test).
2. **Old 3-argument call:** still approves (Task 1 test using named args `p_business_id, p_status, p_note`).
3. **Suspended business:** completed booking not in `my_reviewable_bookings`; `submit_review` → `not_reviewable`; reinstated → reviewable again (Task 1 test).
4. **Rejection with stale expected values:** still rejects (expected values ignored).

---

### Task 1: Database — `0052_review_approval_integrity.sql`

**Files:**
- Create: `supabase/migrations/0052_review_approval_integrity.sql`.
- Test: `supabase/tests/48-review-approval-integrity.test.mjs`. Reuse admin setup from the Plan 25/26 tests (`grep -l resubmit_business supabase/tests`) and review setup from the reviews tests (`grep -l submit_review supabase/tests`).

- [ ] **Step 1: failing tests.**
  - Approve with matching expected name/CR/licence → approved.
  - Approve after the owner changed `name_ar` (expected = old name) → `details_changed`; status still pending. Same for `cr_number`, and for `vet_licence` (a pet clinic, `''` expected vs a set licence).
  - Approve with no expected values (named 3-arg call) → approved.
  - Reject with stale expected values → rejected.
  - A completed booking at a suspended business: not in `my_reviewable_bookings`; `submit_review` → `not_reviewable`. Reinstate → listed and reviewable.
  - Pending/rejected business likewise not reviewable (one case is enough).
  - `pg_proc` has exactly one `admin_set_business_status`, with six arguments; execute granted to `anon` and `authenticated` as 0026 did (anon then hears `auth_required`), none to `public`.
- [ ] **Step 2:** run, see them fail.
- [ ] **Step 3:** write the migration as above.
- [ ] **Step 4:** run the new file, then the whole DB suite (`npm run test:db` or the repo's equivalent); all green.
- [ ] **Step 5:** commit `feat(db): approval pins the details reviewed; no reviews of a business that is not approved`.

### Task 2: App — approve sends what it shows; unchanged reply stays off; follow-ups doc

**Files:**
- Modify: `apps/mobile/src/data/backend.contract.ts` (`AdminBackend.setBusinessStatus(id, status, note?, seen?)` where `seen?: { nameAr: string; crNumber: string; vetLicence: string }`), `apps/mobile/src/data/supabase/admin.ts` (send `p_name_ar`, `p_cr_number`, `p_vet_licence` only when `seen` is given), the demo admin backend (same rule), `apps/mobile/src/features/admin/AdminBusinessDetail.tsx` (approve passes `{ nameAr: b.nameAr, crNumber: b.crNumber, vetLicence: b.vetLicence ?? '' }`; `message()` maps `details_changed` → `admin.detailsChanged` and the approve path calls `list.refetch()` on it), `apps/mobile/src/lib/errors.ts` if codes are enumerated there, `apps/mobile/src/i18n/ar.ts` + `en.ts`, `apps/mobile/src/features/reviews/BizReviews.tsx`, demo review functions, `docs/superpowers/plans/2026-11-21-plan1-followups.md`.
- Tests: `AdminBusinessDetail.test.tsx`, the BizReviews test, the demo admin/review tests.

- [ ] **Step 1: failing tests.**
  - Approve sends the shown name/CR/licence (spy on the backend).
  - Backend rejects with `details_changed` → the new message shows and the list refetches.
  - Demo: approve with a stale `seen` → `details_changed`; status unchanged.
  - Demo: completed booking at a suspended demo business is not reviewable.
  - Reply: with a saved reply, the update button is disabled until the text changes; whitespace-only differences stay disabled.
- [ ] **Step 2:** run, see them fail.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** app suite, tsc, lint — all green.
- [ ] **Step 5:** follow-ups doc: a Plan 28 section (built, "Not live yet: push 0052 (owner's yes)"), and strike the three minors with "Done in Plan 28" as earlier plans did.
- [ ] **Step 6:** commit `feat(mobile): approval sends the details reviewed; the reply button waits for a change`.
