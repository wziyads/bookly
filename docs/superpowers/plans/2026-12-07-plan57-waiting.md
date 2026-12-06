# Plan 57 — Waiting for a full day Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A customer who finds a day full can ask to be told when a time opens on it (spec §11, "Later": waitlist).
- **Today:** the time step says "No times are available on this day" and the customer has to keep coming back to look.

**Tech Stack:** Supabase Postgres (PGlite DB tests in `supabase/tests`), Expo / React Native, React Query v5, Jest.

**Base:** branch `plan57-waiting` from `plan56-business-reports` (#82), because `_notif_text` is copied from 0068.

## Decisions

- **First come, first served.** Everyone waiting for that day is told at the same time and the time goes to whoever books it first. Nothing is held for anyone. The app says so.
- **Told once.** One push for each request. If the time was taken meanwhile, the day is full again and the customer can ask again.
- **Push only, no SMS:** an SMS costs money each time and the time may be gone already. My bookings shows it as well, for a phone without notifications.
- **Only a full day, not a closed one.** Asking makes sense only where bookings are what stands in the way. A day off, a holiday or a day whose working hours are over offers nothing.
- **Not in this plan:** groups, hall bookings, a wait for "any day", and telling the business how many are waiting.

## Design

**Migration `0069_waiting.sql`.** Follow 0068 in shape, comments and grants. `set lock_timeout = '5s'`.

**Table `waiting_days`** (closed to clients: revoke all from `anon, authenticated`, RLS on, no policy)
- `id`; `user_id` (profiles, cascade); `service_id` (cascade); `staff_id` (staff, cascade, null for anyone); `day date`; `person_gender gender`; `at_home boolean`; `for_self boolean`; `created_at`; `checked_at` (null until the job first looks); `told_at` (null while waiting).
- One open request per person and choice: a unique index on `(user_id, service_id, coalesce(staff_id, '00000000-0000-0000-0000-000000000000'), day, person_gender, at_home, for_self) where told_at is null`.
- An index for the job on `(checked_at nulls first) where told_at is null`, and the indexes the foreign keys need (`service_id`, `staff_id`).

**`_day_state(p_service_id uuid, p_day date, p_person_gender gender, p_staff_id uuid, p_at_home boolean) returns text`** (internal, stable)
- The same candidates as `slots_on_date` (0058): the staff of the service, their shifts of the day and of the day before, the business's step, only starts inside the day in Riyadh. For each, `_slot_check`.
- `open` at the first candidate that is free (stop there). Otherwise `full` when at least one answered `staff_busy` or `no_room`: `_slot_check` asks about bookings last, so those two mean that only a booking is in the way. Otherwise `closed`.

**Client functions**
- `day_is_full(p_service_id uuid, p_day date, p_person_gender gender, p_staff_id uuid default null, p_at_home boolean default false) returns boolean`: `_day_state = 'full'`. For visitors too (`anon, authenticated`), like `slots_on_date`: it says no more than the empty list does.
- `wait_for_day(p_service_id uuid, p_day date, p_person_gender gender, p_staff_id uuid, p_at_home boolean, p_for_self boolean) returns uuid` (signed in)
  - `auth_required`; `invalid` for a null service, day or gender, or a staff member who does not offer the service.
  - An advisory lock on the person. The same open request: returns its id.
  - `times_open` when the state is `open` (the app then loads the times again), `not_full` when it is `closed`.
  - Ten open requests for days from today on: `too_many_waiting`.
  - Removes the person's told rows for the same choice, then inserts.
- `stop_waiting(p_id uuid) returns void` (signed in): deletes the person's own row; someone else's or a missing one does nothing.
- `my_waiting()` (signed in): the person's rows from today on, the soonest day first, where the business is approved, the service and the chosen staff member are active, and the person has no confirmed booking of that service on that Riyadh day with the same `for_self`. Returns `id, business_id, business_name_ar, business_name_en, service_id, service_name_ar, service_name_en, staff_id, staff_name, day, person_gender, at_home, for_self, told`.

**The job: `tell_waiting(p_limit int default 40) returns int`** (internal)
- `pg_try_advisory_xact_lock`: a second run at the same time does nothing.
- Deletes rows of days before today in Riyadh, told or not.
- Takes the `p_limit` distinct choices (service, staff, day, gender, at home) that were looked at longest ago, and sets `checked_at`. For each: when `_day_state` is `open`, everyone waiting for it gets one `waiting_open` push and `told_at`. Someone who has booked that service on that day meanwhile (as in `my_waiting`) has the row deleted and gets nothing.
- One choice that fails warns and does not stop the others. Returns the number of people told.
- On the live project: every 5 minutes from 08:00 to 23:55 Riyadh (`*/5 5-20 * * *` UTC), so that nobody is woken. Same guarded `cron` block as 0039.

**The push.** New kind `waiting_open`, `business_id` set, `data = {"waiting": id}`. `_notif_text` is 0068's with one branch added after `business_reported`, and nothing else changed.
- It renders only while the row exists (stopping also stops the push), belongs to the recipient, its day is not over and the business is approved.
- It opens `/waiting/<id>`. The app follows only plain paths from a push, so the day cannot be in a query.
- The day's words: take the day part of `_notif_when` (0042) into `_notif_day(p_day date, p_locale text, p_now timestamptz)`. `_notif_when` itself stays untouched; a test holds that for the same day `_notif_when` starts with `_notif_day`.

**Grants.** Update `40-function-grants.test.mjs`, the table matrix in `11-grants.test.mjs`, and the list of kinds that `58-notif-text-once.test.mjs` leaves out. `delete_my_account` needs no change (cascade); test it.

**App**
- **Gate.** `capabilities.waiting`, from `WAITING_LIVE = false` in `src/data/supabase/waiting.ts` (the shape of `businessReports.ts`). The demo has it on. While it is off the live app calls none of the new functions and looks exactly as today.
- **Backend:** `dayIsFull(q: SlotQuery)`, `waitForDay(q: SlotQuery & { forSelf: boolean })`, `stopWaiting(id)`, `myWaiting()`.
- **Time step.** Under the "no times" message, `WaitForDay`:
  - Not full, still loading, or failed: nothing. It is an extra, so its failure shows no error.
  - Full: the button, and the line that the time goes to whoever books first. Signed out: sign-in and back (`useRequireAuth`), with the draft kept as for booking.
  - After the tap: the "we'll tell you" line and a stop button, also when the customer comes back to that day.
  - Notifications off on this phone: the app asks for them after the request was saved (`usePush().enable()`, from the customer's own tap). If they stay off, a line says where to look instead, and for `denied` a button that opens the settings.
  - `times_open`: loads the times again and shows them. Other errors through `ErrorText`.
  - Not shown in the group flow, which does not use `TimeStep`.
- **My bookings**, upcoming: above the list, only when there are any, a heading and one card for each request: business, service, staff member when chosen, the day (`dualDate`), and "waiting" or "a time opened". The card opens the day; a stop button removes it. They show also when there is no booking at all. The list never waits for them or fails with them.
- **`/waiting/[id]`**: finds the request in `my_waiting`, fills the service's draft with its day, staff, place and who (keeping a draft's guest details, pet and address when there are some), clears the slot, and replaces itself with `/book/<service>?businessId=…&step=confirm`, which opens on the first step still missing. Not found (the day is over, stopped, or booked): a short page with a button to My bookings. Signed out: the sign-in prompt.
- **Booking** a time refreshes the requests along with My bookings. Signing out clears them like every other query.
- **Demo backend:** the same rules and codes, held by the shared contract tests. It has no job, so `myWaiting` works out `told` itself: a day that has a free time counts as opened, once and for good.

## Copy

| Use | Arabic | English |
| --- | --- | --- |
| button | أبلغني إذا توفّر موعد | Tell me if a time opens |
| under it | نرسل لك إشعارًا، والموعد لمن يحجزه أولًا. | We'll send a notification. The time goes to whoever books it first. |
| asked | سنبلغك إذا توفّر موعد في هذا اليوم. | We'll tell you if a time opens on this day. |
| stop | إيقاف التنبيه | Stop telling me |
| notifications stay off | الإشعارات متوقفة على هذا الجهاز. تجد المواعيد التي تتوفّر في صفحة حجوزاتي. | Notifications are off on this phone. My bookings shows when a time opens. |
| My bookings heading | أيام تنتظر فيها موعدًا | Days you are waiting for |
| waiting | بانتظار موعد | Waiting |
| opened | توفّر موعد | A time opened |
| not found | لم يعد هذا الطلب قائمًا | This request is over |
| `too_many_waiting` | يمكنك انتظار ١٠ أيام على الأكثر. أوقف أحد التنبيهات أولًا. | You can wait for up to 10 days. Stop one of them first. |
| `times_open` | توفّرت مواعيد في هذا اليوم. | Times are open on this day. |
| `not_full` | لا مواعيد عمل في هذا اليوم. | There are no working hours on this day. |
| push title | توفّر موعد | A time opened |
| push body | توفّر موعد لدى {{business}}: {{service}}، {{day}}. الموعد لمن يحجزه أولًا. | A time opened at {{business}}: {{service}}, {{day}}. It goes to whoever books first. |

- Check the name of the bookings tab in `ar.ts` and `en.ts`, and use exactly that name. "Open settings" exists as `notify.openSettings`.

## Global Constraints

- **Checks:** `npm test` (root), `npx tsc --noEmit -p apps/mobile`, `npm run lint -w apps/mobile` and `npm run scan:security` stay green. No new dependencies.
- **Live:** do NOT push a migration or run anything against the live project. The owner approves live pushes.
- **Copied functions** keep `security definer`, `search_path` and their grants. Diff each against its source before committing: only the lines named here may differ.
- **Accessibility:** touch targets of at least 44 points, errors through `ErrorText`, "waiting" and "opened" told apart in words and not by colour alone. Rows wrap at large text sizes (see `useTextGrowth` and #79).

## Task 1 — Database

- [ ] Tests first, in `supabase/tests/63-waiting.test.mjs`:
  - `_day_state`: open, full by a booking, full by rooms, a day off, a holiday, hours over for today, too far ahead, the wrong section, a suspended business; a shift past midnight. Over a fortnight of the fixture, `open` exactly when `slots_on_date` returns a row;
  - `wait_for_day`: a visitor, each error, the same request twice, the eleventh, again after being told;
  - the job: nothing while full; after a cancellation each person waiting is told once and a second run tells nobody; a chosen staff member; someone who booked meanwhile; days that are over are removed; the limit takes turns; a choice that fails does not stop the next;
  - the push: text in both languages, the path, and not rendered once stopped, over, or suspended;
  - `my_waiting` and `stop_waiting`: only one's own; a booked one is gone from the list; deleting the account removes the rows.
- [ ] Write the migration. `npm run test:db` passes. Commit.

## Task 2 — App

- [ ] Types, both backends, the gate and the contract tests. Commit.
- [ ] The time step, My bookings and `/waiting/[id]`. Component tests in Arabic, plus one in English. With the gate off, test that nothing new shows and nothing new is called. Commit.
- [ ] Docs: a "Plan 57" section at the end of the follow-ups doc (built, minors, "needs the 0069 live push after 0068, then `WAITING_LIVE = true`"), and one line in `docs/privacy-policy-draft.md`, both languages: the days a person asked to be told about, kept until the day is over. Commit.

## Review Focus

1. **Told once, and never for nothing:** a request is told only when `_day_state` is open, and two runs at once cannot tell twice.
2. **`open` agrees with `slots_on_date`:** the push must lead to a day that has times.
3. **The job's cost:** how long one run of 40 full days takes on the fixture, and that a slow run cannot pile up.
4. **Nobody sees who else is waiting:** no client function returns another person's row or a count.
5. **`_notif_text`** differs from 0068's only by its branch.
6. **Old app builds and the live app are unchanged** while the gate is off, both before and after the migration is live.
