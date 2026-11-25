# Plan 29 — Locked fields look locked; faster attention counts; no stale district; demo review order Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close app-only minors from `docs/superpowers/plans/2026-11-21-plan1-followups.md`. There is no migration, so nothing goes live beyond a merge.

- Plan 27: "the closure editor's locked fields look editable (no dimming); `DateInput`'s `disabled` does not reach quick-choice children; `bookingsAhead` fetches its pages one after another".
- Plan 20: "a city change sends one search with the old district (hidden by placeholderData)".
- Plan 28: "the demo checks `already_reviewed` before the business's status".
- Plan 18: "`venue.loadFailed` has no caller".

**Architecture:** two tasks, both in `apps/mobile`.
- Task 1 gives the shared inputs a visible disabled look.
- Task 2 covers the data and search fixes and the demo order.

**Tech Stack:** Expo / React Native, React Query, Jest.

## Builder's calls

- **Disabled look.**
  - When disabled, `RadioList` (`features/biz/venue/parts.tsx`), `Segmented` (`theme/ui.tsx`) and `DateInput` (`features/pets/records/DateInput.tsx`) render at `opacity: 0.5`.
  - `Field` (`theme/ui.tsx`) does the same when `editable === false`.
  - Use one shared constant, e.g. `DISABLED_OPACITY = 0.5`, in `theme/ui.tsx`, matching whatever `Button` already uses for disabled if it has one (read `Button` first; reuse its value if present).
  - `accessibilityState.disabled` stays as it is.
  - Callers that pass `editable={false}` today will now dim: `VenueOverrideEditor`, `DateInput`, `CityEditor` and `BizReviews` (reply while saving). That is the intent. Check each one still reads right, especially `CityEditor`: if it uses `editable={false}` for a value that is permanently fixed rather than temporarily locked, keep it undimmed with an opt-out prop (`dimWhenLocked={false}`) or show it as plain text instead. Say which you chose.
- **`DateInput` children.** When `disabled`, wrap the quick-choice `children` in a `View` with `pointerEvents="none"` and the same opacity. Their taps are then blocked too, matching the doc comment, which should be updated to say so.
- **`bookingsAhead` in parallel** (`features/biz/calendar/attention.ts`).
  - Fetch the 31-day pieces with at most 4 requests in flight, using a tiny local pool with no new dependency.
  - Keep the result order by piece, then by the server's order within each piece, and keep the de-duplication by id. Callers see the same array as before.
  - If any piece fails, the whole call rejects, as today.
- **No stale district** (`features/discovery/Search.tsx`).
  - Today an effect clears `filters.district` after a city change, so one search goes out with the old district. Store the city a district was chosen for, e.g. `filters.districtCity`, and pass `district` to the search only when `filters.districtCity === cityId`.
  - Keep the effect, or replace it, so the sheet also shows "all districts" after a city change.
  - Keep the first-render behaviour: a district restored with its city stays.
  - Whatever shape is chosen, the query key must not include a stale district either.
- **Demo review order** (`data/demo/demoBackend.ts` `submitReview`): check `not_reviewable` (`canReview` with the hidden set, i.e. the business is not approved, plus the other `canReview` rules) before `already_reviewed`, as the server does (0052 `submit_review`: the lookup fails first). Keep `invalid` and `too_long` first, as today.
- **`venue.loadFailed`.** Grep for dynamic uses as well, such as `t(\`venue.${…}\`)`. If the key is truly unused, remove it from both `ar.ts` and `en.ts`; the parity test must stay green. If it is used dynamically, leave it and say where.

## Global Constraints

- Arabic first, both languages.
- Every existing test stays green: `npm test` at the repo root (app via `npm test -w apps/mobile`). tsc and lint stay clean in `apps/mobile`.
- No new dependencies. No `ios/` or `android/` edits.

## Review Focus

1. Closure editor after the notice: the fields are dimmed and can't be tapped, including `DateInput` quick choices.
2. `bookingsAhead` with 13 pieces: same array as the sequential version, at most 4 in flight, and it rejects if one piece fails.
3. City A with district D, then switch to city B: no request is ever sent with `district = D` and city B.

---

### Task 1: Disabled look on shared inputs

**Files:** `apps/mobile/src/theme/ui.tsx`, `apps/mobile/src/features/biz/venue/parts.tsx`, `apps/mobile/src/features/pets/records/DateInput.tsx`, possibly `apps/mobile/src/features/admin/CityEditor.tsx`. Tests sit next to them (find the existing `ui`, `parts`, `DateInput` and `VenueBiz` tests).

- [ ] **Step 1: failing tests.**
  - Each component, when disabled (or `editable={false}` for `Field`), has opacity 0.5 in its flattened style; when enabled, it doesn't.
  - Quick-choice children of a disabled `DateInput` don't fire `onPress`.
  - The closure editor's fields are dimmed after the notice (extend the existing `VenueBiz` test).
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** app suite, tsc and lint all green.
- [ ] **Step 5:** commit `fix(mobile): locked fields look locked; DateInput's quick choices lock with it`.

### Task 2: Faster attention counts, no stale district, demo review order, unused key, follow-ups doc

**Files:** `apps/mobile/src/features/biz/calendar/attention.ts` (+ test), `apps/mobile/src/features/discovery/Search.tsx` (+ test), `apps/mobile/src/data/demo/demoBackend.ts` (+ demo review test), `apps/mobile/src/i18n/ar.ts` + `en.ts`, `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

- [ ] **Step 1: failing tests.**
  - `bookingsAhead` over 365 days: a fake backend records concurrency, and the peak is ≤ 4 and > 1. The result equals the sequential order with duplicates across pieces removed. One rejecting piece rejects the call.
  - `Search`: choose city A and district D, then switch to city B. The backend search spy never receives `district: D` with city B.
  - Demo: a reviewed visit at a suspended business gives `not_reviewable`.
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3:** implement, and remove `venue.loadFailed` if it is unused.
- [ ] **Step 4:** app suite, tsc and lint all green.
- [ ] **Step 5: follow-ups doc.**
  - Add a "## Plan 29 — app polish (2026-11-25)" section at the end: Built / Minors left / "App only; no migration."
  - Strike the closed minors (`~~…~~ Done in Plan 29`): the Plan 27 three, the Plan 20 stale district, the Plan 28 demo order and the Plan 18 `venue.loadFailed`.
- [ ] **Step 6:** commit `fix(mobile): attention counts fetch in parallel; no search with a stale district; the demo checks reviewability first`.
