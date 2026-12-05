# Plan 49 — The time step opens on the first day with a free time Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner decided (2026-12-05 check-in) that the time step should pick the first day that has a free time when it opens, instead of opening with no day and «اختر يومًا». Today this costs the customer a tap, or several when today is full or closed. It applies to the ordinary booking flow (`TimeStep`) and the group flow (`GroupTimeStep`). The venue flow has its own calendar and is out of scope.

**Architecture:** App only, no migration.
- **Day chips.** The step offers at most 14 day chips: `dayChips(now, maxDaysAhead)` caps the days ahead at 13.
- **Probing.** While no day is chosen, a hook asks for each chip's day in order, through React Query's `queryClient.fetchQuery` with the same query key and function the step already uses (`qk.slotsFor` / `qk.groupSlotsFor`). It stops at the first day with at least one start and selects it with the step's own `onDay`.
  - Usually this is one or two requests.
  - The results stay in the cache, so tapping a probed day afterwards is instant.
- **When nothing is selected.**
  - If no day has a free time, the step stays as it is today, with no day and «اختر يومًا».
  - If a probe fails, the step stays as it is today and the customer can pick a day.

**Tech Stack:** Expo / React Native, React Query v5, Jest.

**Spec:** this document.

**Base:** branch `plan49-first-free-day` from `plan48-older-detail` (PR #63), so the two follow-ups doc sections do not conflict. The PR's base is `plan48-older-detail`.

## Global Constraints

- Arabic first; no new copy. While probing, the step shows the existing `Loading` in place of «اختر يومًا».
- `npm test -w apps/mobile`, `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile` stay green. No new dependencies.
- Never override a day the customer chose. Never probe when the step opens with a day already set, for example when coming back from Confirm.

## Review Focus

1. **The customer taps a day while probing.** Their day stays. A probe that finishes later must not replace it.
2. **Leaving the step or unmounting while probing.**
   - Nothing is selected afterwards.
   - No state update happens after unmount.
   - The rest of the probes stop.
3. **Requests.**
   - Days are probed in order and each at most once per opening.
   - Probing stops at the first free day.
   - A fully booked business costs at most one request per chip (≤ 14).
   - A failed probe stops probing with no retry loop.
4. **The query inputs change while probing** (for example, the service, staff or home visit). The old probing must not select a day for the old inputs.
5. **The day goes stale and resets to null** (midnight, through the flows' existing `stale` logic). Probing again is fine, but there must be no loop.
6. **The group flow** with its query still null (people not ready). No probing until it is ready.

---

### Task 1: `useFirstFreeDay` and the ordinary time step

**Files:**
- Create: `apps/mobile/src/features/booking/useFirstFreeDay.ts`.
- Modify: `apps/mobile/src/features/booking/TimeStep.tsx`.
- Tests: create `apps/mobile/src/features/booking/useFirstFreeDay.test.tsx`; update `apps/mobile/src/features/booking/BookingFlow.test.tsx` where it expects «اختر يومًا» first, or counts `slotsOnDate` calls.

**Interfaces:**
- **Produces:**
  ```ts
  /**
   * While `day` is null and `enabled`, probes `days` in order with `probe` (resolves to the day's start count) and calls
   * `onFound(day)` for the first with at least one. `probing` is true until it finds one, runs out, fails, or `day` is set.
   */
  export function useFirstFreeDay(opts: {
    days: string[];
    day: string | null;
    enabled: boolean;
    /** Identity of the inputs: a change cancels the probing in progress and starts again (if `day` is still null). */
    key: string;
    probe: (day: string) => Promise<number>;
    onFound: (day: string) => void;
  }): { probing: boolean };
  ```
- **`TimeStep`:**
  - Builds `probe` with `useQueryClient().fetchQuery({ queryKey: qk.slotsFor(q), queryFn: () => run(() => backend.slotsOnDate(q)) })`. Reuse whatever `useSlots` uses, and export a small `slotsQuery(backend, q)` helper from `state/queries.ts` if that keeps the two in step.
  - `key` is `JSON.stringify` of the query without its day.
  - `days` is `dayChips(now, business.maxDaysAhead)`.
  - Shows `Loading` while `probing && day === null`.

- [ ] **Step 1: failing tests.**
  - **Hook tests** (`renderHook`, a fake `probe`):
    - `the first day with a start is chosen`. Counts are `[0, 0, 3]`. `onFound` is called once with the third day, and `probe` was called for days 1, 2 and 3 only.
    - `none free leaves nothing chosen`. All counts are 0. `onFound` is never called, `probing` ends false, and `probe` is called once per day.
    - `a failed probe stops`. Day 2 rejects. `onFound` is never called, `probing` ends false, and day 3 is never probed.
    - `a day set while probing wins`. Probe 1 is held. Re-render with `day` set, then release it with count 3. `onFound` is never called.
    - `a new key restarts`. Probe 1 is held with key A. Re-render with key B, then release A's probe with count 3. `onFound` is not called for A. B's probing runs and can call it.
    - `unmount stops`. Unmount while probe 1 is held, then release it. `onFound` is never called, and no other probes run.
    - `a day already set never probes`. `probe` is not called.
  - **Flow tests** (demo backend, as the file already does):
    - `the time step opens on today when today has a free time`. The date heading for today shows, with time chips, without pressing a day chip.
    - `the time step opens on tomorrow when today has none left`. Set the clock late in the evening (after the last slot of the day), or use a business closed today. Tomorrow's date heading shows.
    - `coming back from Confirm keeps the chosen day`. Choose a later day and a time, go to Confirm, then back. The same day is selected and it was not re-probed.
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3: implement.**
  - **The hook:**
    - An effect keyed on `enabled`, `day === null`, `key` and the `days` joined.
    - It runs an async loop with a local `cancelled` flag, set by the effect's cleanup.
    - Before calling `onFound`, it checks `cancelled`. Keep `onFound` in a ref so a new function identity does not restart the effect.
    - Set `probing` true at the start and false at the end, unless cancelled.
  - **`TimeStep`:** wire it up as above. Keep the existing `useSlots` for the chosen day; it reads from the cache the probe filled.
- [ ] **Step 4:** `npm test -w apps/mobile` is green; fix the older flow tests that assumed no day at first.
- [ ] **Step 5:** commit `feat(mobile): the time step opens on the first day with a free time` (`git commit --only -- <paths>`).

### Task 2: The group time step; follow-ups doc

**Files:**
- Modify: `apps/mobile/src/features/group/GroupTimeStep.tsx`. If needed, also `GroupFlow.tsx`; do not change its `onDay` rule.
- Tests: the existing group flow test file (find it, for example `features/group/*.test.tsx`).
- Modify: `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

- [ ] **Step 1: failing tests.**
  - `the group time step opens on the first day where everyone fits`. Use the demo backend with a group of two. The first day with group starts is selected without a tap.
  - `no probing while the people are not ready`. With `query` null, `groupSlots` is not called.
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3: implement.**
  - Use `useFirstFreeDay` with `enabled: query !== null`.
  - `probe` is `fetchQuery` on `qk.groupSlotsFor({ ...query, day })`; the count is the array length.
  - `key` is `JSON.stringify(query)`.
- [ ] **Step 4:** `npm test -w apps/mobile`, tsc and lint are all green.
- [ ] **Step 5: follow-ups doc.** Add a section at the end, "## Plan 49 (2026-12-05): the time step opens on the first day with a free time". It has three parts: Built, Minors left, and "App only; no migration." Minors to note if true:
  - the venue flow is unchanged;
  - the day chip row does not scroll to a selected chip that is off screen (the date heading under it names the day);
  - a fully booked business costs up to 14 requests per opening.
- [ ] **Step 6:** commit `feat(mobile): the group time step opens on the first day where everyone fits; Plan 49 in the follow-ups doc` (`git commit --only -- <paths>`).
