# Plan 46 — Confirm says when free cancellation is already over; the done screen starts at the top Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two problems found on the iPhone simulator in demo mode (2026-12-05), booking a 10:00 pm haircut at 9:25 pm at a business with 2 free-cancel hours:
1. **Free cancellation is promised after it has ended.** The Confirm step and the done screen both say «إلغاء مجاني حتى ساعتين قبل الموعد», but that window closed at 8:00 pm. If the customer then cancels, the app records a late cancellation (`bookings.lateCancelWarning`). The customer should know before pressing «تأكيد الحجز».
2. **The done screen opens scrolled.** It renders in the same `<Screen scroll>` position as the Confirm step, so React keeps the `ScrollView` and its offset. The check mark and «تم تأكيد حجزك» sit cut off under the status bar. The same can happen between steps.

**Architecture:**
- **Summaries** (ordinary, group, venue): when the free-cancel moment has already passed, show a late note in the accent colour in place of the rule line. Otherwise show the rule line as today. The free-cancel moment is the start minus `business.cancelFreeHours`, the same rule as `freeCancelUntil` in `features/bookings/CancelBooking.tsx`. Use the current time from `useClock()`.
- **Flows:** the done view and each step get their own React `key` on `<Screen scroll>`, so each mounts a fresh `ScrollView` at the top.

**Tech Stack:** Expo / React Native, Jest.

**Spec:** this document.

## Global Constraints

- Arabic first; new copy goes in both `ar.ts` and `en.ts`, exactly as below.
- `npm test -w apps/mobile`, `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile` stay green. No new dependencies.
- Reuse `freeCancelUntil` (export it from where it is, or move it to a small shared module if importing `features/bookings` from `features/booking` creates a cycle). Do not duplicate the arithmetic.
- No server change. The server allows booking inside the window, and that stays.

### New copy

| Key | ar | en |
|---|---|---|
| `booking.lateOnBooking` | `يبدأ الموعد بعد أقل من {{hours}}، فإن ألغيته فسيُسجَّل إلغاءً متأخرًا.` | `This appointment starts in less than {{hours}}, so cancelling it would count as a late cancellation.` |
| `booking.lateOnBookingHome` | `يخرج الموظف إليك بعد أقل من {{hours}}، فإن ألغيته فسيُسجَّل إلغاءً متأخرًا.` | `The staff member sets out to you in less than {{hours}}, so cancelling would count as a late cancellation.` |
| `venue.lateOnBooking` | `تبدأ الجلسة بعد أقل من {{hours}}، فإن ألغيت فهو إلغاء متأخر وقد تُطبَّق عليه شروط {{place}}.` | `The session starts in less than {{hours}}, so cancelling would be a late cancellation and the terms of {{place}} may apply.` |

`{{hours}}` is `hoursPhrase(business.cancelFreeHours, lang)`, as the rule lines use today. `{{place}}` comes from `placeVars(venueType)`, as in `venue.lateCancel`.

## Review Focus

1. **Exactly at the free-cancel moment.** Expect late, matching `FreeCancelLine`, which hides at `now >= until`.
2. **`cancelFreeHours` is 0.** Expect no late note, since nothing is ever free. Keep whatever the rule line shows today for 0 unchanged.
3. **A home visit.** The client does not know the travel time before booking, so the check uses the slot's start. That can only miss a late case near the edge; it never warns wrongly. Note it as a minor. The home copy is still true: if the start is less than `hours` away, departure is too.
4. **A free site visit at a venue** (`data.visit` in `Summary`). Expect no rule line and no late note, as today.
5. **The done screen after the clock moves on.** The note reflects the time it renders. That is acceptable.
6. **Moving between steps.** Expect each step to open at the top, and Back to land at the top of the earlier step, not at the old offset.

---

### Task 1: The late note on Confirm and done (ordinary, group, venue)

**Files:**
- Modify: `apps/mobile/src/features/booking/Summary.tsx` (~83-88).
- Modify: `apps/mobile/src/features/group/GroupSummary.tsx` (~62).
- Modify: `apps/mobile/src/features/venue/VenueSummary.tsx` (~57).
- Modify: `apps/mobile/src/features/bookings/CancelBooking.tsx`, only to share `freeCancelUntil` if needed.
- Modify: `apps/mobile/src/i18n/ar.ts`, `apps/mobile/src/i18n/en.ts`.
- Tests: the existing test files of these three summaries or of their flows. Find them; there are `Summary`/`ConfirmStep`/`BookingFlow`, group and venue tests. If a summary has no test of its own, add one.

**Interfaces:**
- **Consumes:**
  - `freeCancelUntil(from: string, hours: number): number`;
  - `useClock()`;
  - `hoursPhrase`;
  - `placeVars`.
- **Produces:** the same components with the same props.

- [ ] **Step 1: failing tests**, each with a fixed clock through the providers, as the existing tests do:
  - **Ordinary in the shop.** The slot starts 35 minutes after now and `cancelFreeHours` is 2. The summary shows `booking.lateOnBooking` (with `hours` filled) and not `booking.cancelRule`. With the slot 3 hours ahead, it shows `booking.cancelRule` and no late note.
  - **Ordinary at home.** The same 35-minute case with `home` set shows `booking.lateOnBookingHome`.
  - **At the exact moment** (start − 2 h == now): late.
  - **`cancelFreeHours` 0:** no late note.
  - **Group:** the first start is inside the window, so the group summary shows `booking.lateOnBooking`.
  - **Venue:** the session start is inside the window, so the summary shows `venue.lateOnBooking` with the place. Build the start the way `VenueSummary`'s data builder does (`day` + `startTime`, or the booking's ISO start if one is at hand). Look at how `VenueSummaryData` is filled (~31) and use the ISO start where available rather than rebuilding it from wall time.
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3: implement.**
  - In each summary, compute `late = hours > 0 && now >= freeCancelUntil(startIso, hours)`.
  - If late, render the late key in `colors.accent` (`variant="small"`) in place of the rule line. Otherwise render the rule line unchanged.
  - The venue summary needs the session's ISO start. If `VenueSummaryData` lacks it, add a `start: string` field filled where the data is built, and update its builders.
- [ ] **Step 4:** run `npm test -w apps/mobile`, `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile`, and confirm all are green.
- [ ] **Step 5:** commit `fix(mobile): Confirm says when free cancellation is already over` (`git commit --only -- <paths>`).

### Task 2: The done view and each step start at the top; follow-ups doc

**Files:**
- Modify: `apps/mobile/src/features/booking/BookingFlow.tsx` (~135 done, ~142 steps).
- Modify: `apps/mobile/src/features/group/GroupFlow.tsx` (~111, ~118).
- Modify: `apps/mobile/src/features/venue/VenueFlow.tsx` (~117, ~190).
- Tests: the flows' existing test files.
- Modify: `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

- [ ] **Step 1: failing test** in `BookingFlow`'s test file: `the done view mounts a fresh scroll view`.
  - Get the `ScrollView` instance on the Confirm step, for example with `UNSAFE_getByType(ScrollView)`. Book (the existing tests show how to reach Done).
  - The `ScrollView` on the done view is a different instance (`not.toBe`).
  - Also add `each step mounts a fresh scroll view`, comparing step 1 with step 2 in the same way.
  - If instance identity proves unreliable in this test setup, say so in the report and test the `key` some other honest way. Do not drop the test silently.
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3: implement.**
  - Give the done `<Screen scroll>` `key="done"`, and the steps' `<Screen scroll>` a key from the current step (for example `key={`step-${step}`}`, using the flow's own step variable).
  - Do the same in `GroupFlow` and `VenueFlow`.
  - Check that nothing that must survive a step change lives inside the keyed subtree as local state. The drafts live in the flow component above `Screen`, as far as the files show. If something would reset, key a narrower element or report it.
- [ ] **Step 4:** run `npm test -w apps/mobile`, `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile`, and confirm all are green.
- [ ] **Step 5: follow-ups doc.** Add a section at the end, "## Plan 46 (2026-12-05): Confirm says when free cancellation is already over; the done screen starts at the top". It has three parts:
  - Built: both problems, found on the simulator;
  - Minors left: a home visit is checked against the start, not the departure, which the client does not know before booking;
  - "App only; no migration."
- [ ] **Step 6:** commit `fix(mobile): the done screen and each booking step start at the top; Plan 46 in the follow-ups doc` (`git commit --only -- <paths>`).
