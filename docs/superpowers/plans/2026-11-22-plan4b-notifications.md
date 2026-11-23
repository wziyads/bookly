# Plan 4b — Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** SMS and push notifications for wave 1a (spec §8.9): customers get confirmation, reminders 24 h and 2 h before, and a message when a business cancels; a guest booked by someone else gets the confirmation and reminders by SMS; businesses get a push for each new booking and cancellation and a daily agenda; owners hear about an admin's decision.

**Architecture:** Everything runs in the database. Booking and business changes write rows to a `notifications` outbox (reminders with a future `send_after`). A dispatcher function, run every minute by `pg_cron`, renders each due message in the recipient's language from fresh booking data (skipping ones no longer true), sends push through the Expo push service with `pg_net`, and records SMS until a Saudi SMS provider exists. A collector reads Expo's replies, marks rows sent or failed (with retries), and removes dead device tokens. The HTTP calls go through two small wrapper functions so the whole flow is tested in PGlite with fakes. The app registers the device's Expo push token after sign-in and opens the right screen when a notification is tapped.

**Tech Stack:** Supabase Postgres (`pg_cron`, `pg_net` on the live project only), PGlite tests, Expo (`expo-notifications`, `expo-device`), React Query, i18next.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §8.9 (who gets what, "until WhatsApp is approved, SMS and push carry everything"), §10 (Push: Expo Notifications; SMS: a Saudi provider), §13 (SMS needs the commercial registration and sender name, which the owner does not have yet). Owner's choices in conversation (2026-11-22): build it now with the builder's picks; no further questions.

## Global Constraints

- Arabic first; message text in the recipient's profile language (guests: Arabic); Arabic-Indic digits in Arabic; times in Asia/Riyadh.
- No phone number or message text is readable by clients: `notifications` and `push_tokens` have RLS on and no client policies; writes only through `security definer` functions.
- SMS is recorded (`status = 'recorded'`, text kept) and never sent until a provider is configured; nothing in this plan calls an SMS service.
- No live database change, extension, scheduled job or Expo project link without the owner's explicit yes.
- Jest/RNTL v14: async `render`/`fireEvent`, awaited; mobile tests run in New York time.

## Review Focus

1. **A booking cancelled or moved before its reminder is due:** the reminder is not sent (skipped at send time), and nothing is sent twice if the dispatcher runs twice at once. → Task 1.
2. **A customer with no device token, or a token Expo says is dead:** push is skipped or the token removed; SMS is still recorded; nothing retries forever. → Task 1.
3. **A booking made less than 2 hours (or 24 hours) ahead:** no reminder in the past; walk-ins get no customer messages. → Task 1.
4. **Privacy:** a customer or owner cannot read anyone's notifications, tokens or phone numbers; a token can be registered only for the signed-in user. → Task 1.
5. **Arabic text:** day words (اليوم، غدًا، weekday), 12-hour time with ص/م and Arabic-Indic digits, and English for English profiles. → Task 1.

---

### Task 1: Database — outbox, triggers, text, dispatcher (`0027_notifications.sql`)

**Files:**
- Create: `supabase/migrations/0027_notifications.sql`
- Test: `supabase/tests/25-notifications.test.mjs`

**Interfaces (produces):**
- `push_tokens (token text primary key, user_id uuid not null references profiles on delete cascade, platform text not null check (platform in ('ios','android')), updated_at timestamptz not null default now())`.
- `register_push_token(p_token text, p_platform text) returns void` — signed in only (`auth_required`); token must look like `ExponentPushToken[…]` or `ExpoPushToken[…]` (`invalid`); upsert moves the token to the caller. `unregister_push_token(p_token text) returns void` — deletes the caller's row only.
- `notification_kind` enum: `booking_confirmed`, `guest_booked`, `reminder_24h`, `reminder_2h`, `cancelled_by_business`, `new_booking`, `cancelled_by_customer`, `daily_agenda`, `business_approved`, `business_rejected`, `business_suspended`.
- `notifications (id uuid pk, kind notification_kind, channel text check in ('push','sms'), user_id uuid null, phone text null, booking_id uuid null, business_id uuid null, data jsonb not null default '{}', send_after timestamptz not null default now(), status text not null default 'queued' check in ('queued','sending','sent','recorded','skipped','failed'), attempts int not null default 0, body text, last_error text, push_request bigint, created_at timestamptz default now(), sent_at timestamptz)`; index on `(status, send_after)`; unique `(kind, channel, coalesce(user_id::text, phone), booking_id)` for booking messages so a trigger firing twice queues once.
- Triggers on `bookings`:
  - insert with `source = 'app'` and `status = 'confirmed'`: for_self → `booking_confirmed` push to `booked_by` and SMS to the customer's phone; not for_self with a guest phone → `guest_booked` SMS to the guest, and `booking_confirmed` push to the booker; reminders `reminder_24h` (`starts_at − 24 h`) and `reminder_2h` (`starts_at − 2 h`) only when that moment is still in the future (same recipients as the confirmation: push to the booker, SMS to the person served); `new_booking` push to the owner and to the assigned staff member's linked profile (once if they are the same person).
  - status → `cancelled_by_business` on an app booking: `cancelled_by_business` push + SMS to the customer (SMS to the guest when not for_self).
  - status → `cancelled_by_customer`: `cancelled_by_customer` push to the owner and the assigned staff member.
  - Walk-ins (`source = 'walk_in'`) queue nothing.
- Trigger on `businesses` status change to approved/rejected/suspended (not on insert): the matching `business_*` push to the owner, with the note in `data`.
- `enqueue_daily_agenda(p_day date) returns int` — one `daily_agenda` push per person (owner, or linked staff) with at least one confirmed booking that Riyadh day at an approved business; `data = {count, business_id}`; returns rows queued; idempotent per day (unique on kind/user/business/day key in `data`).
- `_notif_when(p_at timestamptz, p_locale text, p_now timestamptz) returns text` — `اليوم ٤:٠٠ م` / `غدًا ١٠:٠٠ ص` / `الخميس ٩:٠٠ ص`; English `Today 4:00 PM` / `Tomorrow 10:00 AM` / `Thursday 9:00 AM`.
- `_notif_text(p_id uuid, p_now timestamptz) returns table (title text, body text, open text)` — `null` row means "no longer true, skip" (booking not confirmed for reminders/confirmation, or reminder for a booking that started). `open` is the in-app path (`/booking/<id>` for customers, `/biz/booking/<id>` for business people, `/calendar` for agenda, `/profile` for business decisions). Exact text in the test.
- `_http_post(p_url text, p_body jsonb) returns bigint` and `_http_response(p_id bigint) returns table (status_code int, body jsonb)` — wrap `net.http_post` / `net._http_response`; tests replace them.
- `dispatch_notifications(p_limit int default 100) returns int` — claims due `queued` rows (`for update skip locked`, sets `sending`, `attempts + 1`), renders text (`skipped` when null), push: the recipient's tokens (none → `skipped`, `last_error = 'no_token'`), one Expo message per token `{to, title, body, sound: 'default', data: {open}}`, all due push rows in one `_http_post` to `https://exp.host/--/api/v2/push/send` with `push_request` set; SMS: `recorded` with `body`. Returns rows handled.
- `collect_push_results() returns int` — for `sending` rows with a `push_request` whose response exists: HTTP 200 → ticket per token; any `ok` → `sent`; all errors → `failed`, with `DeviceNotRegistered` deleting that token; non-200 or no response after 10 minutes → back to `queued` with `send_after = now() + 5 min` while `attempts < 3`, else `failed`.
- All client-callable functions: revoke from public; grant to anon, authenticated (auth check first). Internal ones: revoke from public, anon, authenticated.

- [ ] **Step 1: Write the failing tests** in `25-notifications.test.mjs`, replacing `_http_post`/`_http_response` with fakes that record bodies and return canned Expo replies:
  - a customer's own app booking queues: confirmation push + SMS, both reminders with `send_after` 24 h / 2 h before, and `new_booking` push to the owner (and once to a staff member who is also the owner);
  - a booking 90 minutes ahead queues no reminders; a booking 5 hours ahead queues only the 2-hour one; a walk-in queues nothing;
  - a guest booking with a phone queues `guest_booked` SMS to the guest and confirmation push to the booker;
  - the business cancelling queues push + SMS to the customer; the customer cancelling queues push to owner and staff; a reminder for a cancelled booking is `skipped` when dispatched;
  - `dispatch_notifications` sends one Expo request with one message per token and the Arabic text `تم تأكيد حجزك: Haircut لدى Barber، الأحد ٩:٠٠ ص.`; English profile gets `Booking confirmed: Haircut at Barber, Sunday 9:00 AM.`; SMS rows end `recorded` with the body;
  - two dispatches in a row send each row once; no token → `skipped` `no_token`;
  - `collect_push_results`: ok ticket → `sent`; `DeviceNotRegistered` → token deleted and row `failed`; HTTP 500 → re-queued, then `failed` after the third attempt;
  - `_notif_when` gives `اليوم ٤:٠٠ م`, `غدًا ١٠:٠٠ ص`, `الخميس ٩:٠٠ ص` and the English forms;
  - business approved/rejected (note in the text) queue a push to the owner;
  - `enqueue_daily_agenda` queues one row per person with bookings that day, and a second call queues nothing;
  - privacy: as a customer and as an owner, `select` from `notifications` and `push_tokens` returns no rows; `register_push_token` as anon → `auth_required`, with a malformed token → `invalid`; a token registered by A and then by B belongs to B; `unregister_push_token` by A cannot delete B's token.
- [ ] **Step 2: Run** `npm run test:db` — Expected: the new file fails.
- [ ] **Step 3: Write `0027_notifications.sql`.**
- [ ] **Step 4: Run** `npm run test:db` — Expected: all pass.
- [ ] **Step 5: Commit** `feat(db): notification outbox, texts and push dispatcher`.

### Task 2: Scheduling on the live project (`0028_notification_jobs.sql`)

**Files:** Create `supabase/migrations/0028_notification_jobs.sql`; Test: extend `supabase/tests/00-migrations.test.mjs` or `25-notifications.test.mjs`.

Behaviour: when the `pg_cron` and `pg_net` extensions are available (the live project), create them and schedule `notify-dispatch` every minute (`select dispatch_notifications(); select collect_push_results();`) and `notify-agenda` daily at 04:00 UTC (07:00 Riyadh, `select enqueue_daily_agenda((now() at time zone 'Asia/Riyadh')::date)`); re-running replaces the jobs. Where they are not available (PGlite), the migration does nothing.

- [ ] **Step 1: Failing test:** applying all migrations in PGlite succeeds and `0028` leaves no `cron` schema.
- [ ] **Step 2: Run** `npm run test:db` — Expected: fail (file missing).
- [ ] **Step 3: Write the migration** with a `do $$ … $$` block guarded by `pg_available_extensions`.
- [ ] **Step 4: Run** `npm run test:db` — Expected: pass.
- [ ] **Step 5: Commit** `feat(db): schedule notification jobs where pg_cron exists`.

### Task 3: The app — device token, permission, tapping a notification

**Files:**
- Install: `expo-notifications`, `expo-device` (`npx expo install`); `app.json` plugin entry for `expo-notifications`.
- Create: `apps/mobile/src/lib/push.ts` (+ test), `apps/mobile/src/state/PushProvider.tsx` (+ test), `apps/mobile/src/features/profile/NotificationsCard.tsx` (+ test)
- Modify: `backend.ts` (`registerPushToken(token, platform)`, `unregisterPushToken(token)`), demo (kept in demo state, no sending), live (RPCs), contract test; root layout mounts `PushProvider`; Profile shows the card; i18n `notify.*`.

**Interfaces:**
- `getPushToken(): Promise<{ token: string; platform: 'ios' | 'android' } | { problem: 'no_device' | 'denied' | 'not_configured' }>` — physical device only (`Device.isDevice`), asks permission, needs `Constants.expoConfig?.extra?.eas?.projectId` (`not_configured` without it).
- `PushProvider`: when signed in and permission is already granted, registers the token once per session; on sign-out unregisters it; sets a foreground handler that shows banners; a tapped notification with `data.open` navigates there (`router.push`).
- `NotificationsCard` on Profile: "الإشعارات" with "تفعيل الإشعارات" (asks permission and registers) or "مفعّلة"; messages for `denied` ("فعّلها من إعدادات الجهاز"), `no_device` ("تعمل على الجوال فقط") and `not_configured` ("غير مهيأة بعد").

- [ ] **Step 1: Failing tests** (with `expo-notifications`, `expo-device` and `expo-constants` mocked): no project id → `not_configured`; simulator → `no_device`; denied → `denied`; granted → token and platform; the card registers on press and shows "مفعّلة"; a tapped notification with `data.open = '/booking/abc'` pushes that route; signing out unregisters the token; demo and live backends pass the contract (register, re-register, unregister).
- [ ] **Step 2: Run** — Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `tsc`, lint — Expected: green.
- [ ] **Step 5: Commit** `feat(mobile): push notifications on the device`.

### Task 4: Check and follow-ups

- [ ] Steps: simulator (demo, Arabic): Profile shows the notifications card with the "works on a phone only" message; note leftovers in `docs/superpowers/plans/2026-11-21-plan1-followups.md` (link the Expo project with `eas init` — the owner signs in; test on a phone with Expo Go; SMS provider and sender name; Expo push receipts; cleaning old outbox rows; notification preferences); commit `docs: notifications follow-ups`.
- [ ] Live (only with the owner's yes): push 0027 and 0028 (enables `pg_cron` and `pg_net`), regenerate types, run the live tests.
