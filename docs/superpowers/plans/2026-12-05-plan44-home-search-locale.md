# Plan 44 — Home keeps "available today" when lists fail, search by link, language sync per account Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three open items from `docs/superpowers/plans/2026-11-21-plan1-followups.md` (Customer app checks), all app only:
1. **Home.** "the reference-data gate also blocks 'available today'". Today, if cities or categories fail to load, Home shows only an error. The «متاح اليوم» list does not need either list, so it should still show.
2. **Search link.** "Search has no link parameter for a typed name (`/search?q=`)". Opening `/search?q=…` should start the search with that name typed.
3. **Language sync.** "the locale-sync flag is not reset on account switch". `useSyncLocale` sends the device language once per app start, so a second account signed in on the same run never gets its saved language fixed.

**Architecture:**
- **Home.** Home renders once the browse choice is `ready`. The failure or loading state of cities and categories stays inside the parts that need them: the city chips and the categories section. «متاح اليوم» renders whatever happens to them.
- **Search.** The name field's first value comes from the `q` route param, trimmed and capped at 100 characters. The first search uses it without waiting for the debounce.
- **Language sync.** The hook remembers which profile id it last sent for, not just "sent".

**Tech Stack:** Expo / React Native, Expo Router, React Query, Jest.

**Spec:** this document. The quoted items are in the follow-ups doc.

## Global Constraints

- Arabic first; no new copy is expected. If one is needed, add it to both `ar.ts` and `en.ts`.
- `npm test -w apps/mobile`, `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile` stay green. No new dependencies.
- Tests use `renderWithProviders` and `setMockParams` from `@/test/render`, and the demo backend, as the files' existing tests do.

## Review Focus

1. **Categories fail, cities load (and the other way round).** Expect «متاح اليوم» to show its list, the categories section to show the error with a retry, and the retry to bring the tiles back.
2. **Cities have not loaded.** Expect no half-empty city row that shows «كل المدن» unselected while a saved city is in effect. Hide the city chips until cities load.
3. **`/search?q=` with spaces only, an empty value, an array, or 300 characters.** Expect no name search for blank values (an array counts as absent), and at most 100 characters typed.
4. **Clear filters after opening with `q`.** Expect the name to be cleared too, as today.
5. **Signing out and into another account on the same run.** Expect one language save for the new account when its saved language differs, and none for an account already sent for.

---

### Task 1: Home shows «متاح اليوم» when cities or categories fail

**Files:**
- Modify: `apps/mobile/src/features/discovery/Home.tsx` (`Home` ~90-126).
- Test: `apps/mobile/src/features/discovery/Home.test.tsx` (update the test at ~57 and add one).

**Interfaces:**
- **Consumes:** `useReferenceData()` → `{ cities, categories, loading, error, retry }`, unchanged.
- **Produces:** `Home`, with no props, as today.

- [ ] **Step 1: failing tests.**
  - Update `a failure loading cities and categories shows the error, and retry recovers`. Keep its flow, which fails `listCategories` and then retries. Also assert that while the error shows, the «متاح اليوم» section heading (`ar.home.availableToday`) is on screen, and so is either its list or its "none today" or pick-gender text. Pick whichever the demo data gives for a signed-out customer.
  - Add `the city chips wait for the cities list`. Fail `listCities` with `network`. `ar.city.all` is not on screen, the error with retry is, and `ar.home.availableToday` is. After retry, `ar.city.all` shows.
- [ ] **Step 2:** run `npm test -w apps/mobile -- Home` and see them fail.
- [ ] **Step 3: implement.**
  - `Home`: return `<Loading />` only while `!ready`. Remove the `ref.loading` gate and the full-screen `ref.error` branch.
  - In the hero, render `<CityPicker … />` only when `!ref.loading && !ref.error`. The gender picker always renders.
  - In the categories section, render the body by state:
    - `ref.loading`: `<Loading />`;
    - `ref.error`: `<ErrorState code={ref.error} onRetry={ref.retry} />`;
    - otherwise: `<CategoryTiles … />`.
  - Leave the «متاح اليوم» section as it is.
  - Check that `ErrorState` and `Loading` look right inside a section, not only full screen. If `Loading`'s `flex: 1` and large padding misbehave inside the ScrollView, say so in the report rather than restyling the shared component.
- [ ] **Step 4:** `npm test -w apps/mobile -- Home` is green.
- [ ] **Step 5:** commit `fix(mobile): Home keeps «متاح اليوم» when cities or categories fail` (`git commit --only -- <paths>`).

### Task 2: `/search?q=` starts with the name typed; language sync per account; follow-ups doc

**Files:**
- Modify: `apps/mobile/src/features/discovery/Search.tsx` (params ~26, `typed`/`name` state ~38-43).
- Modify: `apps/mobile/src/state/useSyncLocale.ts`.
- Tests: `apps/mobile/src/features/discovery/Search.test.tsx` and `apps/mobile/src/state/useSyncLocale.test.tsx`.
- Modify: `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

**Interfaces:**
- **Produces:**
  - `Search` reads an optional `q` route param.
  - `useSyncLocale()`, with the same signature.

- [ ] **Step 1: failing tests.**
  - **Search:**
    - `a q link opens with the name typed and searched`. `setMockParams({ q: '  صالون  ' })`. The name field's value is `صالون`, and the first search call (spy on `backend.search` or the paged search the screen uses) has `query: 'صالون'` without advancing timers past the debounce.
    - `a blank q is ignored`. With `q: '   '`, the field is empty and the call has no `query`.
    - `a long q is cut to 100 characters`. With `q` set to 300 × `'ب'`, the field value has length 100.
    - `clear filters also clears a name from the link`. With `q: 'صالون'`, open the state where the clear button shows (see how the existing clear test reaches it), press it, and the field is empty.
  - **Locale sync:** `a second account on the same run gets its language sent too`. Sign in as account A with a saved locale that differs from the device: one call. Switch the auth state to account B (a different `id`), also differing: a second call, for B. A re-render for B sends nothing more. Follow how the existing tests in the file drive `useAuth`. If they cannot switch accounts, add the smallest helper the file needs.
- [ ] **Step 2:** run `npm test -w apps/mobile -- Search useSyncLocale` and see them fail.
- [ ] **Step 3: implement.**
  - **`Search`:**
    - Add `q?: string | string[]` to the params type.
    - Compute `const linkName = typeof params.q === 'string' ? params.q.trim().slice(0, 100) : ''` once, as an initial value.
    - Start both `typed` and `name` with it: `useState(linkName)` for each, with a lazy initialiser if needed. Then the first query carries it with no debounce wait.
    - `clear` already resets both.
  - **`useSyncLocale`:**
    - Replace `sent = useRef(false)` with `sentFor = useRef<string | null>(null)`.
    - Skip when `sentFor.current === profile.id`. Otherwise, when the locale differs, set `sentFor.current = profile.id` and send.
    - Update the docblock to "once per account per app start".
- [ ] **Step 4:** run `npm test -w apps/mobile`, `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile`, and confirm all are green.
- [ ] **Step 5: follow-ups doc.**
  - Strike with `~~…~~ Done in Plan 44`:
    - in "Home", `the reference-data gate also blocks "available today"`;
    - in "Profile", `the locale-sync flag is not reset on account switch`;
    - `Search has no link parameter for a typed name (/search?q=)`.
  - Add a section at the end, "## Plan 44 (2026-12-05): Home keeps «متاح اليوم», search by link, language sync per account". It has three parts: Built, Minors left, and "App only; no migration."
- [ ] **Step 6:** commit `fix(mobile): /search?q= opens with the name typed; language sync per account; Plan 44 in the follow-ups doc` (`git commit --only -- <paths>`).
