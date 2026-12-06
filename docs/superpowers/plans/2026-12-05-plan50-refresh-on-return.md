# Plan 50 — Data refreshes when the app comes back to the foreground Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Plan 48 minor in `docs/superpowers/plans/2026-11-21-plan1-followups.md` reads: "React Query's focus manager is not wired to `AppState`, so no query refetches when the app returns to the foreground."
- Today, a customer who leaves the app and comes back sees whatever was loaded before. That includes a booking still «بانتظار التأكيد» after the business confirmed it, a time that has since been taken, and a business's list of bookings from an hour ago.
- React Query's documented React Native recipe fixes this: tell `focusManager` when the app becomes active. Stale queries that are on screen then refetch on return.

The plan also records, in the follow-ups doc, two on-device checks confirmed today in a native iOS Release build (demo mode):
- the Ionicons tab and category icons render;
- Hijri dates format (for example «٢٦ جمادى الآخرة ١٤٤٨ هـ» on the time step).

**Architecture:** App only, no migration.
- `AppProviders` subscribes to `AppState` and calls `focusManager.setFocused(state === 'active')`. It removes the subscription on unmount, and does nothing on web, where React Query uses `visibilitychange` itself.
- Queries keep React Query's defaults: `refetchOnWindowFocus: true` and `staleTime: 0`.
- The global client is used in every app run (`makeClient`). Tests that pass their own `queryClient` still get the subscription, but nothing changes for them unless a test changes the AppState.

**Tech Stack:** Expo / React Native, React Query v5, Jest.

## Global Constraints

- No new dependencies (no NetInfo: refetch on reconnect is not part of this plan). No new copy.
- `npm test -w apps/mobile`, `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile` stay green.

## Review Focus

1. **Unsaved edits.** A form whose local state is seeded from query data must not lose the owner's or customer's typing when a refetch on return brings new data.
   - Find every screen that copies query data into `useState` / `useEffect`. Grep for `useEffect` that calls a setter from `*.data`, and for `useState(() => …data…)`.
   - Say for each whether a refetch can reset it. Structural sharing keeps the same reference when the data is unchanged, so only changed data matters.
   - Fix any that can reset typed input: seed once, or only while the form is untouched.
2. **The booking flows.** Expect these and nothing worse:
   - On the time step, a refetch that drops the chosen slot leads to the existing `onSlotStale` path, with the `staff_busy` notice and the slot cleared.
   - The Confirm step's draft is unaffected.
3. **Paged lists.** A refetch on return of the infinite Past list (Plan 41) refetches every loaded page in order; that is React Query's behaviour. Check that `holdPast` and the "show older" button stay correct. Note the request cost in the follow-ups doc.
4. **Unmount and web.** The listener is removed on unmount, and web does not subscribe.
5. **Tests that rely on no refetch.** Tests that render `AppProviders` and fire an AppState change, or mock AppState globally (`state/clock.test.tsx` does), must still pass. The clock and the focus manager share AppState.

---

### Task 1: `focusManager` follows `AppState`; follow-ups doc

**Files:**
- Modify: `apps/mobile/src/state/AppProviders.tsx`.
- Test: create `apps/mobile/src/state/AppProviders.test.tsx`, or add to an existing test of `AppProviders` if there is one.
- Modify any screen found under Review Focus 1, with its test.
- Modify: `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

**Interfaces:**
- **Produces:** `AppProviders` with the same props.

- [ ] **Step 1: failing tests.** Mock `AppState.addEventListener` and capture the handler, the way `state/clock.test.tsx` does.
  - `coming back to the foreground refetches what is on screen`.
    - Render `AppProviders` around a component using `useQuery` with a `jest.fn` query function.
    - Wait for the first call. Fire the handler with `'background'`, then `'active'`.
    - The query function was called a second time.
  - `unmount removes the AppState listener`. The subscription's `remove` was called.
  - `going to the background alone does not refetch`. Fire `'background'` only. The query function was still called once.
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3: implement.**
  - In `AppProviders`, add a `useEffect` that returns early on `Platform.OS === 'web'`.
  - Otherwise it subscribes:
    ```ts
    const sub = AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));
    ```
    and returns `() => sub.remove()`.
  - Check whether `focusManager.setFocused(undefined)` should be called on unmount to hand control back, and do what the React Query docs say for v5.
- [ ] **Step 4: Review Focus 1.** Audit the screens that seed state from query data, and fix any that a changed refetch could reset, with a test each. List what you checked in your report.
- [ ] **Step 5:** `npm test -w apps/mobile`, tsc and lint are all green.
- [ ] **Step 6: follow-ups doc.**
  - Strike the Plan 48 minor "React Query's focus manager is not wired…" with `~~…~~ Done in Plan 50`.
  - In "Customer app — checks and clean-up before release":
    - On the "Verify the Ionicons font in a native (non-Expo-Go) build" item, append: "Checked 2026-12-05: a native iOS Release build (simulator, demo mode) shows the tab and category icons; Android still unchecked."
    - On the "On-device checks not yet run" item, append: "(iOS, 2026-12-05: Hijri and Arabic dates format correctly in a native Release build on the simulator.)"
  - Add a section at the end, "## Plan 50 (2026-12-05): data refreshes when the app comes back". It has three parts: Built, Minors left, and "App only; no migration." Note in it the request cost of refetching on return, including loaded past pages, and the absence of a refetch on reconnect (no NetInfo).
- [ ] **Step 7:** commit `fix(mobile): data on screen refreshes when the app comes back to the foreground; Plan 50 in the follow-ups doc` (`git commit --only -- <paths>`).
