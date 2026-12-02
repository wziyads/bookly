# Plan 41 — Older bookings in My bookings' Past list Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A customer with more than 50 past bookings can see all of them, not only the latest 50. Two open items from the follow-ups doc are fixed:
- Plan 2: "`my_bookings` is capped at 50 rows and the app has no paging".
- Plan 10's note: a group cut by a page shows only the rows that page holds.

The signed-out pet screen also gets the sign-in prompt instead of a bare error (Plan 13 minor).

**Architecture:** App only, no migration.
- Server support already exists: `my_bookings` (latest `0043`) and `my_venue_bookings` (latest `0042`) take `p_limit` and `p_offset`. Past rows are ordered `starts_at desc, id`.
- The backend contract gains an `offset` argument on the two list reads.
- The Past tab reads both lists as infinite queries, with pages of 50 and a "show older bookings" button.
- A pure helper decides which loaded past rows may be shown. It holds back rows that a not-yet-loaded page could belong in front of, so nothing ever jumps up the list.
- The two detail screens look a booking up in every loaded past page.

**Tech Stack:** Expo / React Native, React Query (`useInfiniteQuery`), Jest.

**Spec:** this document. The items it closes are in `docs/superpowers/plans/2026-11-21-plan1-followups.md`: the Plan 2 list "`my_bookings` is capped at 50", Plan 10's group note (in `MyBookings.tsx` `splitGroups` docblock) and the Plan 13 "signed-out pet editor shows a bare error".

## Global Constraints

- Arabic first, both languages, with i18n parity.
- `npm test -w apps/mobile`, tsc and lint stay green. No new dependencies.
- The page size is 50, as `MY_BOOKINGS_PAGE = 50`, exported from `apps/mobile/src/data/backend.ts`. The server caps a page at 100, so 50 is safe.
- Existing callers that read the first page of upcoming bookings keep working unchanged: `useSubmitBooking`, `useSubmitGroup`, `useSubmitVenue`, `NameAndGender` and `AuthProvider.test`. The new argument defaults to `0`.
- Follow the existing infinite-query pattern in `state/bizQueries.ts` `useBizClients`:
  - `pageParam` is the offset;
  - `getNextPageParam` returns `last.length < 50 ? undefined : pages.length * 50`.
- Follow the existing "more" button pattern from `features/discovery/Search.tsx` ~119-121:
  - a page that failed shows an `ErrorState` with a retry;
  - otherwise a secondary `Button` shows `loading={isFetchingNextPage}`.

## Review Focus

1. **A booking ends between two page loads.** Every row shifts by one, so the next page repeats a row. Expect each booking once: rows are de-duplicated by id across pages.
2. **Ordinary and venue lists have different lengths.** Example: 120 ordinary past bookings and 3 old venue bookings. A venue booking from last year must not show above this month's ordinary bookings before their pages load. Expect strict newest-first order at every step.
3. **A group cut by a page boundary.** Expect it to show only once all its people are loaded, or once the ordinary list has no more pages.
4. **The venue list fails** (a project without venues). Expect the ordinary list and its "more" button to keep working, as today.
5. **Opening a booking from page 3 of Past.** Expect its detail screen to find it in the cache, not "not found".

---

### Task 1: Backend offset, past pages, the hold-back helper, the Past tab and detail lookups

**Files:**
- Modify: `apps/mobile/src/data/backend.ts:35,83`; `apps/mobile/src/data/supabase/supabaseBackend.ts:293-304,466-469`; `apps/mobile/src/data/demo/demoBackend.ts:388-395,653-659`.
- Modify: `apps/mobile/src/state/queries.ts` (keys ~26-41; new hooks next to `useMyBookings` ~135 and `useMyVenueBookings` ~304).
- Create: `apps/mobile/src/features/bookings/pastPages.ts` and `pastPages.test.ts`.
- Modify: `apps/mobile/src/features/bookings/MyBookings.tsx`; `BookingDetail.tsx:12-40`; `apps/mobile/src/features/venue/VenueBookingDetail.tsx:121-134`.
- Modify: `apps/mobile/src/i18n/ar.ts`, `en.ts` (`bookings` namespace).
- Tests: `data/supabase/*.test.ts` (whichever file covers `myBookings` / `myVenueBookings`), the demo backend test that covers `myBookings`, `MyBookings.test.tsx`, `BookingDetail.test.tsx`, and the venue booking detail test.

**Interfaces:**
- **Produces:**
  - `Backend.myBookings(upcoming: boolean, offset?: number): Promise<MyBooking[]>` and `Backend.myVenueBookings(upcoming: boolean, offset?: number): Promise<VenueBooking[]>`. Both default `offset = 0` and return at most `MY_BOOKINGS_PAGE` rows.
  - `useMyPastBookings()` and `useMyPastVenueBookings(enabled = true)` in `state/queries.ts`. They return `useInfiniteQuery` results with `InfiniteData<T[], number>`.
  - Keys `qk.myPastBookings = ['myBookings', 'pastPages']` and `qk.myPastVenueBookings = ['myBookings', 'venue', 'pastPages']`. Both sit under the `['myBookings']` prefix, so every existing `invalidateQueries({ queryKey: qk.myBookings })` also refreshes them.
  - `holdPast(...)` in `pastPages.ts` (signature below).

- [ ] **Step 1: failing tests.**
  - **Live backend:**
    - `myBookings(false, 100)` calls `rpc('my_bookings', { p_upcoming: false, p_limit: 50, p_offset: 100 })`.
    - `myBookings(true)` sends `p_offset: 0`.
    - The same two checks for `myVenueBookings` and `my_venue_bookings`.
  - **Demo backend:** with 120 past bookings for the demo customer:
    - `myBookings(false, 0)` returns 50 rows, newest first;
    - `myBookings(false, 100)` returns 20 rows;
    - the three pages together hold 120 distinct ids.
    - Seed the rows in the test through the demo store, as the existing demo tests do.
  - **`pastPages.test.ts`:**
    - `holdPast` with both lists done (`more: false`) returns everything.
    - **Venue held back:** the ordinary list has more pages and its last row starts on 2026-10-01; a venue row starts on 2026-03-01. The venue row is held back. `fetch.ordinary` is true and `fetch.venue` is false.
    - **Ordinary held back:** the venue list has more pages with its last row on 2026-09-01. An ordinary row on 2026-08-01 is held back; one on 2026-09-15 is shown.
    - **Group:** a group with `groupSize: 3` and 2 loaded rows is held back while the ordinary list has more pages. It is shown once `more` is false.
    - **Duplicates:** the same id on two pages comes out once.
  - **`MyBookings.test.tsx` (demo, 60 past ordinary bookings):**
    - Past shows the button «عرض حجوزات أقدم».
    - Pressing it shows the 60th booking.
    - With exactly 50 past bookings, the second request returns 0 rows and the button then disappears. Or, if the hook already knows the last page was short, the button never shows. Pin whichever the code does.
    - When the venue past read fails (make the demo backend's `myVenueBookings` reject), Past still lists the ordinary bookings and still offers the button.
  - **`BookingDetail.test.tsx`:** a booking that is only on the second past page opens its detail, not «not found», once the second page is in the cache. Prefill the cache, or load the page through the list first.
  - **Pet editor (signed out):** the screen shows `bookings.signIn`'s button and no `ErrorState`.
- [ ] **Step 2:** run the new tests (`npm test -w apps/mobile -- pastPages MyBookings BookingDetail PetEditor`) and see them fail.
- [ ] **Step 3: implement.**
  - **Backend:**
    - Live passes `p_limit: MY_BOOKINGS_PAGE, p_offset: offset`.
    - Demo applies `.slice(offset, offset + MY_BOOKINGS_PAGE)` after its existing filter and sort.
    - Live `myBookings` keeps its one category read, now per page.
  - **Hooks:**
    - `useMyPastBookings` calls `b.myBookings(false, pageParam)`, and `useMyPastVenueBookings` calls `b.myVenueBookings(false, pageParam)`.
    - Both use `initialPageParam: 0` and the `getNextPageParam` from Global Constraints.
    - Keep `useMyBookings` and `useMyVenueBookings` for the upcoming list and their other callers.
  - **`pastPages.ts`:**

    ```ts
    export interface PastInput<T> { rows: T[]; more: boolean }
    export function holdPast(
      ordinary: PastInput<MyBooking>,
      venue: PastInput<VenueBooking>,
    ): { rows: MyBooking[]; venue: VenueBooking[]; fetch: { ordinary: boolean; venue: boolean } };
    ```

    The algorithm (the tests don't fully pin it):
    1. De-duplicate each list by `id`, keeping the first time each id appears.
    2. Each list that has `more` gets a cutoff: the start (ms) of its last row. If its rows are empty, it has no cutoff.
    3. The frontier is the largest cutoff, or `-Infinity` when neither list has more.
    4. Show a row only if its start is at or after the frontier.
    5. Also hold back every row of a group whose loaded rows number fewer than its `groupSize` while `ordinary.more` is true.
    6. `fetch.X` is true for each list with `more` whose cutoff equals the frontier, so pressing "more" moves the frontier down. When the cutoffs are equal, both lists fetch.

    Rows come in newest first and keep that order.
  - **`MyBookings.tsx`:**
    - The upcoming side stays as it is.
    - Past calls `useMyPastBookings()` and `useMyPastVenueBookings()`. It flattens `data.pages`.
    - The flattened ordinary past rows go through the existing `splitGroups(up, pastRows)`. The past half of that result goes to `holdPast({ rows, more: past.hasNextPage }, { rows: venueRows, more: venuePast.hasNextPage })`. If the venue past query failed, pass `{ rows: [], more: false }`. Then the result goes through `byGroup` and `merge`, as today.
    - A `ListFooterComponent`, on the Past tab only:
      - when either list's next page failed, show `ErrorState` with a retry that refetches the failed list's next page;
      - otherwise, when `fetch.ordinary || fetch.venue`, show the secondary `Button` `t('bookings.more')`. It is loading while either list is fetching its next page, and on press it calls `fetchNextPage()` on each list whose `fetch` flag is set.
    - Pull-to-refresh refetches the infinite queries too.
    - Update the `splitGroups` docblock: the page-cut note no longer holds.
  - **`BookingDetail.tsx` and `VenueBookingDetail.tsx`:**
    - Swap the `useMyBookings(false)` / `useMyVenueBookings(false)` lookup for the past-pages hook, searching `data.pages.flat()`. The pending, error and retry logic stays the same.
    - The group branch in `BookingDetail` gathers rows from upcoming plus every loaded past page.
  - **`PetEditor.tsx`:**
    - Replace `if (status !== 'ready') return <ErrorState code="auth_required" />;` with `<SignInPrompt returnTo={`/pet/${id}`} title={t('pets.mine')} prompt={t('pets.signInPrompt')} />`. `SignInPrompt` is in `features/bookings/SignInPrompt.tsx`.
    - Put back `id` and `forService` in `returnTo` if they are present. Keep `/pet/new` when the id is `new`.
  - **i18n:**
    - `bookings.more`: ar «عرض حجوزات أقدم», en "Show older bookings".
    - `pets.signInPrompt`: ar «سجّل الدخول لعرض حيواناتك وسجلاتها الصحية.», en "Sign in to see your pets and their health records."
- [ ] **Step 4:** `npm test -w apps/mobile`, `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile` are all green. On a timing flake, rerun that file alone.
- [ ] **Step 5:** commit `feat(mobile): older bookings load in Past; a group shows whole; signed-out pet screen asks to sign in` with `git commit --only -- <the paths above>`.

### Task 2: Follow-ups doc

**Files:** `docs/superpowers/plans/2026-11-21-plan1-followups.md` only.

- [ ] **Step 1:** strike these items, in the doc's style (`~~…~~ Done in Plan 41`):
  - the Plan 2 line "`my_bookings` is capped at 50 rows and the app has no paging";
  - in Plan 13's minors, "the signed-out pet editor shows a bare error".
- [ ] **Step 2:** in Plan 13's minors, also strike "photo path always `.jpg`" with "~~…~~ Not a bug: every picked photo is re-encoded as JPEG (`features/biz/photos/pickImage.ts`, `SaveFormat.JPEG`)". Check that `PetEditor` uses `pickImage` before writing that.
- [ ] **Step 3:** add a section at the end, "## Plan 41 (2026-12-02): older bookings in Past; the signed-out pet screen". It has three parts:
  - Built;
  - Minors left, which records two items:
    - upcoming bookings still read one page of 50; the per-business limit of 3 keeps that far off;
    - a booking older than the loaded pages, opened from a notification, still reads "not found".
  - "App only; no migration."
- [ ] **Step 4:** commit `docs: Plan 41 in the follow-ups doc` with `git commit --only -- docs/superpowers/plans/2026-11-21-plan1-followups.md`.
