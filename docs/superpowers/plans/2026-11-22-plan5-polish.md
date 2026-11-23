# Plan 5 — Pre-pilot polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the deferred review findings and follow-ups that a pilot user would notice, or that a real build needs, and that need nothing from the owner: notification tidy-ups, database indexes and clean-up, correct Arabic counts, small UX gaps, and the iOS permission text.

**Architecture:** One database migration (`0029_polish.sql`) for notification rules, clean-up and indexes; small, separate app changes, each with a test. No new features.

**Tech Stack:** Supabase Postgres (PGlite tests), Expo, i18next (Arabic plural forms), React Native.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` (§8.9 notifications, §12 quality, Arabic first). Items come from `docs/superpowers/plans/2026-11-21-plan1-followups.md` and the final reviews of Plans 4a and 4b. The owner said "continue" after wave 1a's code was done, with no further questions.

## Global Constraints

- Arabic first; Arabic-Indic digits in Arabic; every string in `ar.ts` and `en.ts`.
- No behaviour change beyond the listed items; existing tests stay green (text-only test updates are rulings).
- No live database change without the owner's explicit yes.

## Review Focus

1. **Arabic counts:** 1, 2, 3–10, 11–99 and 100 read correctly (موعد واحد / موعدان / ٣ مواعيد / ١١ موعدًا / ١٠٠ موعد) in every changed string, with Arabic-Indic digits. → Task 2.
2. **A booking made 25 hours ahead:** one confirmation now and the 2-hour reminder later, not a 24-hour reminder minutes after the confirmation. → Task 1.
3. **A guest SMS:** the booker's name cannot carry a link or a long message. → Task 1.
4. **Clean-up:** only old rows go; nothing queued or recent is deleted. → Task 1.
5. **"+966 05…" typed by a customer:** accepted as the same number. → Task 3.

---

### Task 1: Database — `0029_polish.sql`

**Files:** Create `supabase/migrations/0029_polish.sql`; Test `supabase/tests/26-polish.test.mjs`.

Behaviour:
- `_notify_booking`: queue `reminder_24h` only when the booking starts more than 30 hours after it is made (the 2-hour reminder rule is unchanged).
- `_notif_text`: `daily_agenda` is skipped unless `data.day` is today in Riyadh; in `guest_booked` the booker's name keeps letters and spaces only (no digits, no `:/.@`), at most 30 characters, and falls back to the anonymous form when nothing is left.
- `cleanup_notifications() returns int` — deletes `notifications` older than 90 days that are not `queued` or `sending` (their `push_messages` go with them); server-only. `0029` schedules `notify-cleanup` monthly (`0 3 1 * *`) and `cron-history-cleanup` daily, deleting `cron.job_run_details` older than 7 days — both only where `pg_cron` exists.
- Indexes for row-level-security checks and lookups: `staff(business_id)`, `staff(profile_id)`, `staff(phone)`, `services(business_id)`, `businesses(owner_id)`, `businesses(status, city_id)` (`if not exists`).

- [ ] **Step 1: Failing tests:** a booking 25 h ahead queues no `reminder_24h`, one 31 h ahead does; a `daily_agenda` row for yesterday is `skipped` on dispatch; a guest booked by "Win a prize http://evil.example 0500000000" gets `حجز لك Win a prize httpevilexample موعدًا…` with no digits or `:/.`; a name of only digits gives `حُجز لك موعد: …`; `cleanup_notifications()` deletes a 100-day-old `sent` row and keeps a 100-day-old `queued` row and a 10-day-old `sent` row; the six indexes exist; a customer cannot call `cleanup_notifications()`.
- [ ] **Step 2: Run** `npm run test:db` — Expected: new file fails.
- [ ] **Step 3: Write `0029_polish.sql`.**
- [ ] **Step 4: Run** `npm run test:db` — Expected: pass.
- [ ] **Step 5: Commit** `feat(db): notification tidy-ups, clean-up jobs and indexes`.

### Task 2: Arabic counts and digits

**Files:** Modify `apps/mobile/src/i18n/{ar,en}.ts`, the screens using the changed keys, `src/features/auth/SignIn.tsx`, `src/features/discovery/BusinessCard.tsx`; Test: `src/i18n/plurals.test.ts` plus updates.

Behaviour:
- Count strings use i18next plural forms (`_zero`/`_one`/`_two`/`_few`/`_many`/`_other` in Arabic, `_one`/`_other` in English), selected by a numeric `count`, with the displayed number in `{{num}}` (Arabic-Indic in Arabic): `admin.counts` (split into `admin.services`, `admin.staff`, `admin.photos`), `admin.suspendBookings`, `bizCal.bookingsCount`, `bizClients.visits`, `bizClients.noShows`, `bizEd.affectedMany`.
- The demo-code hint on sign-in shows `١٢٣٤٥٦` in Arabic.
- A business card's accessibility label says `أقرب موعد: اليوم ٤:٠٠ م` instead of the bare time.

- [ ] **Step 1: Failing tests:** for counts 1, 2, 3, 11, 100 the Arabic strings read `خدمة واحدة / خدمتان / ٣ خدمات / ١١ خدمة / ١٠٠ خدمة` (and the matching forms for each changed key); English `1 service / 2 services`; the sign-in hint shows `١٢٣٤٥٦`; the card label contains `أقرب موعد`.
- [ ] **Step 2: Run** — Expected: fail.
- [ ] **Step 3: Implement** (check i18next resolves Arabic plural categories in Jest; if `Intl.PluralRules` is missing on a target, the strings must still read correctly for 1 and the default).
- [ ] **Step 4: Run** `npm test`, `tsc`, lint — Expected: green.
- [ ] **Step 5: Commit** `fix(mobile): Arabic counts and digits`.

### Task 3: Small UX gaps

**Files:** `src/lib/phone.ts`, `src/theme/ui.tsx`, `src/features/discovery/Search.tsx`, `src/features/auth/SignIn.tsx`, `src/features/profile/NotificationsCard.tsx`, `src/lib/push.ts` (+ tests).

Behaviour:
- `normalizeSaPhone('+966 0501234567')` and `'00966 0501234567'` → `+966501234567`.
- The danger button's text uses the theme's text-on-danger colour (`onPrimary`-style contrast), not the background colour.
- Search and sign-in show a visible back button ("رجوع") when there is a screen to go back to.
- Notifications card: when refused, a button "فتح الإعدادات" opens the device settings (`Linking.openSettings`); for `no_device` and `not_configured` the turn-on button is hidden.
- Android: the notification channel is created before the permission request and is named "الحجوزات" / "Bookings".

- [ ] **Step 1: Failing tests** for each line above.
- [ ] **Step 2: Run** — Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `tsc`, lint — Expected: green.
- [ ] **Step 5: Commit** `fix(mobile): small UX gaps before the pilot`.

### Task 4: iOS permission text, check, follow-ups

- [ ] `app.json`: the `expo-image-picker` plugin's `photosPermission` text, and `expo.locales` with `ar` and `en` JSON files carrying `NSPhotoLibraryUsageDescription` (Arabic and English); a test reads `app.json` and both files.
- [ ] Update `docs/superpowers/plans/2026-11-21-plan1-followups.md` (mark the items done; leave the rest).
- [ ] Commit `chore(mobile): iOS permission text in Arabic and English` and `docs: polish follow-ups`.
- [ ] Live (only with the owner's yes): push 0029, run the live tests.
