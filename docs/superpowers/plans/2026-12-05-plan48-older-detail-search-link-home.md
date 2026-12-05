# Plan 48 — An old booking opens from a notification; a search link while Search is open; Home's two lists apart Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three open minors from `docs/superpowers/plans/2026-11-21-plan1-followups.md`, all app only:
1. **Plan 41:** "A booking older than the loaded pages, opened from a notification, still reads 'not found'." This applies to both an ordinary booking and a venue booking.
2. **Plan 44:** "A `q` that arrives while Search is already open … is not applied; only the first value is."
3. **Plan 44:** "Cities and categories share one error and one retry". A failed cities list also hides categories that did load, and the other way round.

**Architecture:**
- **Detail screens.** `BookingDetail` and `VenueBookingDetail` already read the past list as an infinite query with pages of 50.
  - While the id is not found and the past list has more pages, they fetch the next page and show `Loading`. They stop when the row is found, the pages run out, or a page fails.
  - A group also keeps fetching while it has fewer people loaded than its `groupSize` and more pages exist, so the detail never shows a group with people missing.
- **Search.** When the route's `q` changes to a new usable value while the screen stays mounted, the typed box and the searched name both take it.
- **Home.** `useReferenceData` reports cities and categories separately. Home hides the city chips only for a cities problem, and the categories section shows loading and error only for categories. `Filters` keeps its combined behaviour.

**Tech Stack:** Expo / React Native, Expo Router, React Query, Jest.

**Spec:** this document. The quoted items are in the follow-ups doc.

**Base:** branch `plan48-older-detail` from `plan46-confirm-late-cancel` (PR #61). The PR's base is `plan46-confirm-late-cancel`, because Search and Home were last changed in Plan 44.

## Global Constraints

- Arabic first; no new copy.
- `npm test -w apps/mobile`, `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile` stay green. No new dependencies.
- No backend or migration changes. `myBookings` and `myVenueBookings` with `offset` already exist.

## Review Focus

1. **Fetch loops.**
   - A failed next page stops fetching and shows the error with a retry. It does not retry in a loop.
   - A list with no more pages ends on "not found".
   - Each page is requested once: no second `fetchNextPage` while one is in flight.
2. **A found booking renders at once.** Expect no extra fetches when the booking is in upcoming or the first past page.
3. **Groups.**
   - A group whose people straddle a page boundary shows all of them.
   - A group with a null `groupSize` (not expected, but typed nullable) does not fetch forever. Treat it as complete.
4. **Search link.**
   - The first render keeps today's behaviour.
   - The same `q` again, a blank `q` or a non-text `q` changes nothing. The customer's own typing is not overwritten on re-renders.
   - Clear filters still clears the name.
5. **Home.**
   - A categories failure leaves the city chips showing.
   - A cities failure leaves categories showing.
   - Each retry refetches only its own list (or both; say which).
   - `Filters` behaves exactly as before.

---

### Task 1: Booking details fetch older pages until the booking is found

**Files:**
- Modify: `apps/mobile/src/features/bookings/BookingDetail.tsx` (`Lookup`).
- Modify: `apps/mobile/src/features/venue/VenueBookingDetail.tsx` (`Lookup` ~121-135).
- Tests: `apps/mobile/src/features/bookings/BookingDetail.test.tsx`, `apps/mobile/src/features/venue/VenueCustomer.test.tsx` (or the test file that already covers `VenueBookingDetail`; find it).

**Interfaces:**
- **Consumes:**
  - `useMyPastBookings()` and `useMyPastVenueBookings()` (infinite queries in `state/queries.ts`), with `hasNextPage`, `isFetchingNextPage`, `fetchNextPage`, `isFetchNextPageError` / `isError`;
  - `MY_BOOKINGS_PAGE`.
- **Produces:** the same screens and props.

- [ ] **Step 1: failing tests.** Use the existing test setup; stub the backend's `myBookings` / `myVenueBookings` to page by `offset`.
  - `an ordinary booking on the third past page opens`. Past pages 1 and 2 hold 50 other rows each. The id is on page 3, which has fewer than 50 rows. The detail shows the booking. `myBookings(false, …)` was called with offsets 0, 50 and 100, each once.
  - `a booking on no page reads not found`. Two pages, the second short, and no match. "Not found" shows, and no call goes past offset 50.
  - `a failed older page shows the error with a retry, not a loop`. Page 2 rejects with `network`. The error state shows. `myBookings` was called exactly twice for the past list. Pressing retry fetches page 2 again, and when the row is there it shows.
  - `a group across a page boundary shows every person`. `groupSize` is 3. Two people are the last rows of page 1 and the third is the first row of page 2. The group body lists 3 people.
  - `a booking in upcoming or on the first page fetches nothing more`. Past `myBookings` is called once (offset 0).
  - The same first three cases for a venue booking, with `myVenueBookings`.
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3: implement.**
  - In each `Lookup`, add an effect:
    ```
    if (!complete && past.hasNextPage && !past.isFetchingNextPage && !past.isError) void past.fetchNextPage();
    ```
    - In `BookingDetail`, `complete` means the booking is found and either it has no group, or its loaded people (deduplicated across upcoming and past) number at least `groupSize`, or `groupSize` is null.
    - In `VenueBookingDetail`, `complete` means the booking is found.
  - While the effect would fetch, or while `isFetchingNextPage`, render `Loading` rather than "not found" or a partial group.
  - The error branch shows `ErrorState`. Its retry calls `past.fetchNextPage()` when the failure was a next page, and refetches as today otherwise.
  - Check how React Query v5 reports a failed next page here (`isFetchNextPageError`, with `isError` true and the earlier pages kept), and write the branch to match.
  - Update the docblocks.
- [ ] **Step 4:** `npm test -w apps/mobile` is green.
- [ ] **Step 5:** commit `fix(mobile): a booking older than the loaded pages opens from a notification` (`git commit --only -- <paths>`).

### Task 2: Search takes a new link while open; Home keeps cities and categories apart; follow-ups doc

**Files:**
- Modify: `apps/mobile/src/features/discovery/Search.tsx` (~26-45).
- Modify: `apps/mobile/src/features/discovery/useReferenceData.ts`.
- Modify: `apps/mobile/src/features/discovery/Home.tsx` (~93-110).
- Tests: `Search.test.tsx`, `Home.test.tsx`, and `Filters.test.tsx` (it should still pass untouched).
- Modify: `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

**Interfaces:**
- **Produces:** `useReferenceData()` keeps every field it returns today (`cities`, `categories`, `loading`, `error`, `retry`), so `Filters` is untouched. It adds:
  - `citiesLoading`, `citiesError`, `retryCities`;
  - `categoriesLoading`, `categoriesError`, `retryCategories`.

- [ ] **Step 1: failing tests.**
  - **Search:**
    - `a new q while Search is open searches it`. Render with `q=قص`, then re-render the route with `q=صبغة`. The box reads «صبغة» and the search runs with that name.
    - `the same q again keeps the customer's typing`. Render with `q=قص`, type «قصة», then re-render with `q=قص`. The box still reads «قصة».
    - `a blank q changes nothing`. Re-render with `q=' '`; the box keeps its text.
  - **Home:**
    - `a categories failure keeps the city chips`. Cities resolve and categories reject. The city chips show, and the categories section shows the error with a retry.
    - `a cities failure keeps the categories`. Cities reject and categories resolve. The tiles show and the city chips are hidden.
    - `each retry refetches its own list`. Pressing the categories retry calls `categories` again and not `cities`.
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3: implement.**
  - **`Search`:**
    - Keep the first-render initial state as it is.
    - Add an effect on the parsed `q`: trim it and cut it to 100 characters. When the value is non-empty and differs from the last link value applied (a ref seeded with `linkName`), set both `typed` and `name` to it and remember it.
    - Do not depend on `typed`, so the customer's own typing is never overwritten by a re-render with the same link.
  - **`useReferenceData`:** compute the per-list fields from each query, and keep the combined ones derived as today.
  - **`Home`:**
    - The city chips render when `!citiesLoading && !citiesError`.
    - The categories section uses `categoriesLoading`, `categoriesError` and `retryCategories`.
- [ ] **Step 4:** `npm test -w apps/mobile`, tsc and lint are all green.
- [ ] **Step 5: follow-ups doc.**
  - Strike these with `~~…~~ Done in Plan 48`:
    - Plan 41's "A booking older than the loaded pages…";
    - Plan 44's "Cities and categories share one error…";
    - Plan 44's "A `q` that arrives while Search is already open…".
  - Add a section at the end, "## Plan 48 (2026-12-05): an old booking opens from a notification; a search link while Search is open; Home's two lists apart". It has three parts: Built, Minors left, and "App only; no migration."
- [ ] **Step 6:** commit `fix(mobile): Search takes a new link while open; Home keeps cities and categories apart; Plan 48 in the follow-ups doc` (`git commit --only -- <paths>`).
