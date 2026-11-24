# Plan 22 — Review fixes from the follow-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix four review bugs left in the follow-ups doc (section "Plan 7 — reviews"), each checked against the code on 2026-11-25:
1. Two quick taps on «إرسال» give an unknown error instead of "already reviewed".
2. A review request still goes out for a visit marked completed more than 30 days after it ended, when it can no longer be reviewed, and for a suspended business.
3. A business page says «لا توجد تقييمات بعد» while its reviews are still loading.
4. The owner's reply box starts empty when a reply exists, so editing means retyping it.

**Architecture:** One migration, `0046_review_window.sql`, redefines `submit_review` and `_notif_text` from their latest text (both in `0043_site_visits.sql`, so grep for the latest), changing only what each fix needs. The app changes `ReviewsSection` and `BizReviews`.

**Tech Stack:** Supabase Postgres (PGlite tests), Expo / React Native, React Query, Jest.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §8.8 ("One review per completed booking. The business can reply publicly."). The follow-ups doc's Plan 7 minors.

## Builder's calls

1. **Duplicate submit.**
   - In `submit_review`, catch `unique_violation` on the insert and raise `APP:already_reviewed`. The app already translates that code.
   - Nothing else in the function changes.
2. **Review request rules.** The request is still queued when a visit is marked completed. When it comes to send, `_notif_text`'s `review_request` branch renders nothing, as it already does for a reviewed booking, in two more cases:
   - the visit ended more than 30 days before the send time, which is the review window, `ends_at < p_now - interval '30 days'`;
   - the business is not `approved`.
   Rendering nothing is the existing "skip" path.
3. **Reviews section while loading.**
   - Show «لا توجد تقييمات بعد» only after both the summary query and the reviews query have loaded with nothing.
   - While either is pending, show nothing in that section; the page already shows its own loading state.
   - On an error, keep today's behaviour.
4. **Editing a reply.**
   - When a review already has a reply, the owner's field starts with that reply.
   - The button reads «تحديث الرد» / "Update reply" instead of «نشر الرد» / "Post reply".
   - After saving, the field keeps the saved text.
   - With no reply, nothing changes.

## Global Constraints

- Arabic first, both languages.
- Every existing test stays green (`npm test` at the repo root); tsc and lint clean in `apps/mobile`.
- The hardening guards hold: fixed `search_path`, and grants re-applied as the latest migration did for each function.
- No live change without the owner's yes.

## Review Focus

1. **A booking reviewed in a group:** the duplicate path must still name `already_reviewed`. The group rule lives in the same function (Task 1 test).
2. **A review request queued before 0046 for an old visit:** it is skipped at send time, because the rule sits in the renderer, not the trigger (Task 1 test).
3. **The owner clears the prefilled reply:** the button is disabled for blank text, as it is today (Task 2 test).

---

### Task 1: Database — `0046_review_window.sql`

**Files:** Create `supabase/migrations/0046_review_window.sql`. Test in `supabase/tests/42-review-fixes.test.mjs` (style of `39-polish.test.mjs`).

- [ ] Tests:
  - `a second insert for the same booking says already_reviewed`. Simulate the race by inserting the review row directly after `submit_review`'s own checks would pass: insert a `reviews` row for the booking, then call `submit_review` again → `already_reviewed`. Also cover the real duplicate path: put a review row in place and call `submit_review`, expecting `already_reviewed`; that is the existing check, so the new catch must not change it. Use whatever setup makes the `unique_violation` path itself run: call the function with the existence check bypassed, or insert concurrently in one transaction with a deferred trigger. Record which approach you used.
  - `a review request for a visit that ended over 30 days ago renders nothing`: `_notif_text(id, now)` returns no row.
  - `a review request for a suspended business renders nothing`.
  - `a review request inside the window renders as before`: same title and body as today.
- [ ] Write the migration. Copy each function's latest text and change only the call above. Re-apply the grants exactly as the latest migration did for these two functions.
- [ ] Run `node --test supabase/tests/42-review-fixes.test.mjs`, then `npm run test:db`.
- [ ] Commit `fix(db): duplicate review says already reviewed; no review request after the window or for a suspended business`.

### Task 2: App — reviews section and reply editing

**Files:** `apps/mobile/src/features/reviews/ReviewsSection.tsx`, `BizReviews.tsx`, `i18n/ar.ts`, `i18n/en.ts`, tests `BizReviews.test.tsx` and a `ReviewsSection` test (in `BusinessPage.test.tsx` or a new file).

- [ ] Tests:
  - With the reviews query held pending (a never-resolving spy on the demo backend), the business page does not show `ar.reviews.none`. After it resolves empty, it shows it.
  - An owner review with `reply: 'شكرًا'` → the field's value is 'شكرًا' and the button shows `ar.reviews.replyUpdate`.
  - Clearing the field disables the button.
  - A review without a reply → an empty field and `ar.reviews.replySend`, as today.
- [ ] Implement. Copy: `reviews.replyUpdate` «تحديث الرد» / "Update reply".
- [ ] Run the suite, tsc and lint, then commit `fix(mobile): no "no reviews yet" while loading; the owner edits the reply they wrote`.

### Task 3: Follow-ups and live (owner's yes)

- [ ] Follow-ups doc: cross out the four Plan 7 minors this plan closes, and add a short "Plan 22" section.
- [ ] Only with the owner's yes: push 0046 and run the live tests.
