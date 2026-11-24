# Plan 25 — A rejected business can fix its details and resubmit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix a dead end, confirmed in the code on 2026-11-25, and two leftovers.

1. **Rejected owners are stuck.** An owner whose registration is rejected sees the reason in `StatusBanner` (for example «السجل التجاري لا يطابق الاسم», "the CR doesn't match the name"), but:
   - Settings shows the Arabic name and the CR number as fixed, «تواصل معنا لتغييره» ("contact us to change it"), even though `_guard_business` (latest in `0037_pets.sql`) only locks them after approval.
   - Nothing lets the owner send the registration back for review. The guard forbids an owner from changing `status`.
   Spec §2 (verification) and §8.10 assume an owner can get approved; today a rejection is final unless they write to the app team.
2. **Leftover from Plan 24:** at a pet clinic, the confirm step's summary row still reads «الموظف» / «أي موظف متاح». The same text comes back from the booking-recovery path in `useSubmitBooking.ts`.
3. **Leftover from Plan 7:** admin review rows still lack the service name. `admin_reviews` doesn't return it.

**Architecture:**
- One migration, `0049_resubmit.sql`:
  - adds `resubmit_business(p_business_id uuid)`;
  - teaches `_guard_business`, copied from its latest text, to allow exactly that one transition;
  - replaces `admin_reviews` with a version that also returns the service names.
- The app makes the Arabic name and the CR number editable before approval and adds a resubmit button for a rejected owner. It also finishes the clinic wording and shows the service on admin review rows.

**Tech Stack:** Supabase Postgres (PGlite tests), Expo / React Native, React Query, Jest.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §2 (business verification: CR, licence), §8.8 (admins and reviews), §8.10. Follow-ups doc: Plan 4a minor "a rejected owner gets no next step"; Plan 7 minor "admin rows lack … service"; the Plan 24 ruling on the clinic confirm wording.

## Builder's calls

- **`resubmit_business(p_business_id uuid) returns void`.** Security definer, `search_path = public`.
  - The caller must be the business's owner. Anyone else, or no caller, raises `forbidden` (or `auth_required`, matching how sibling owner functions report a missing session; follow them).
  - The business must be `rejected`. Otherwise it raises `invalid`.
  - It sets `status = 'pending'`, `status_note = ''` and `status_changed_at = now()`.
  - Grant it to `authenticated` only, following the pattern of the latest owner-only function.
- **`_guard_business`.** Allow the owner's change from `rejected` to `pending` only when it comes from `resubmit_business`. Mark it with a transaction-local setting, e.g. `set_config('app.resubmit', p_business_id::text, true)` in the function, checked in the guard. A plain table update by the owner that changes `status` stays `forbidden`. Everything else in the guard is unchanged.
- **Notifications.** A trigger queues `business_<status>` pushes on status changes (`0027_notifications.sql` ~line 149). Verify that a change to `pending` does not try to cast to a `business_pending` kind, which does not exist. If it would, limit that path to approved, rejected and suspended in this migration. No notification is sent on resubmission; the admin sees the business in the waiting list again.
- **`admin_reviews`.** Same rows plus `service_name_ar text, service_name_en text` at the end, read through the booking's service. The return type changes, so drop and recreate it, re-applying the latest grants.
- **App settings.**
  - Fields that are editable while the business is not approved: the Arabic name and the CR number, with the same rules the server applies (CR is 10 digits, Arabic-Indic digits accepted).
  - Fields that stay fixed: category, city and serves.
  - After approval, all of them show as fixed, as today.
  - `SettingsPatch` gains `nameAr` and `crNumber`. Demo and live both write them; the server already validates them.
- **Resubmit button.**
  - For a rejected business, the owner's `StatusBanner` adds the hint «عدّل البيانات المطلوبة ثم أعد الإرسال للمراجعة.» / "Fix what's needed, then send it back for review." and a button «إعادة الإرسال للمراجعة» / "Send for review again".
  - On success the business shows «بانتظار المراجعة» (`biz.pending`) and its queries refresh.
  - Staff see no button. `StatusBanner` must know whether the viewer is the owner; pass it in.
- **Clinic confirm wording.**
  - At a pet clinic the summary row label reads «المختص» / "Specialist", and "any" reads «أي مختص متاح» (`booking.anyStaffClinic`, from Plan 24).
  - The `useSubmitBooking` recovery path uses the same clinic choice.
- **Admin review rows.** Show the service name under the business name, using `localName`, when it is not empty.

## Global Constraints

- Arabic first, both languages, Arabic-Indic digits.
- Every existing test stays green (`npm test` at the repo root). tsc and lint clean in `apps/mobile`.
- Hardening: fixed `search_path`, grants re-applied, and the guard copied from its latest text with only the stated change.
- No live change without the owner's yes.

## Review Focus

1. **An owner updates the table directly to `status = 'pending'`:** still `forbidden` (Task 1 test).
2. **Resubmitting an approved, pending or suspended business:** `invalid`. A suspended business must not be able to unsuspend itself this way (Task 1 test).
3. **Staff of a rejected business:** no resubmit button, and the server refuses them (Tasks 1 and 2 tests).

---

### Task 1: Database — `0049_resubmit.sql`

**Files:**
- Create: `supabase/migrations/0049_resubmit.sql`.
- Test: `supabase/tests/45-resubmit.test.mjs`. Follow `27-admin` or the closest existing admin test for setting a business to rejected.

- [ ] **Tests:**
  - The owner resubmits a rejected business: the status is `pending`, the note is empty and `status_changed_at` is set.
  - A second resubmit, now pending, raises `invalid`.
  - Resubmitting an approved or a suspended business raises `invalid`.
  - A staff member of the business, or another user, raises `forbidden`.
  - Signed out raises `auth_required` (or the sibling functions' code).
  - The owner's direct `update businesses set status = 'pending'` raises `forbidden`.
  - While rejected, the owner can still update `name_ar` and `cr_number` directly. This is unchanged.
  - No notification row of an unknown kind appears, and nothing errors.
  - `admin_reviews` returns `service_name_ar` and `service_name_en` for a review.
  - Exactly one `admin_reviews` exists in `pg_proc`.
- [ ] **Migration:** copy `_guard_business` and `admin_reviews` from their latest text, change only what the calls say, and re-apply the grants.
- [ ] **Run:** `node --test supabase/tests/45-resubmit.test.mjs`, then `npm run test:db`.
- [ ] **Commit:** `feat(db): a rejected business can resubmit; admin reviews name the service`.

### Task 2: App

**Files:**
- `apps/mobile/src/data/bizTypes.ts` (`SettingsPatch`, `BizBackend.resubmit(businessId)`);
- the demo and live biz backends;
- `features/biz/hours/Settings.tsx`;
- `features/biz/StatusBanner.tsx` and its callers;
- the booking confirm summary (`BookingFlow.tsx` ~95) and `useSubmitBooking.ts` ~138;
- `features/reviews/AdminReviews.tsx`;
- `data/adminTypes.ts`, the admin mappers, the demo admin;
- i18n;
- tests next to each.

**Interfaces:**
- Produces `BizBackend.resubmit(businessId: string): Promise<void>`. On live it calls `resubmit_business` through the untyped client, because the business backend is untyped. On demo it sets the demo business to pending.
- Produces `AdminReview.serviceNameAr: string; serviceNameEn: string`. Use empty strings when absent.

- [ ] **Tests:**
  - **Settings:** before approval, the Arabic name and CR fields are editable and save through `updateSettings`; a CR like `٠١٢٣` shows the CR error. After approval they show as fixed.
  - **StatusBanner:** a rejected owner sees the hint and the button, and pressing it calls `resubmit` and then shows `biz.pending`. A rejected staff viewer sees no button. A pending business shows no button.
  - **Live backend:** with the fake client, `resubmit` calls the rpc `resubmit_business` with `{ p_business_id }`.
  - **Demo:** `resubmit` turns a rejected demo registration into pending; for a business that is not rejected it raises `invalid`.
  - **Clinic confirm:** at the demo pet clinic with "any" staff, the summary row shows «المختص» and «أي مختص متاح»; at the barber it shows «الموظف» and «أي موظف متاح».
  - **Admin reviews:** a row shows its service name; an empty service name shows nothing.
- [ ] **Implement.** Before 0049 is live, a live admin list read must not fail: map a missing service name to `''`.
- [ ] **Verify:** run the full suite, then tsc and lint.
- [ ] **Commit:** `feat(mobile): a rejected business fixes its name or CR and resubmits; clinic confirm wording; admin reviews show the service`.

### Task 3: Follow-ups and live

- [ ] **Follow-ups doc:**
  - Cross out the Plan 4a minor "a rejected owner gets no next step" and the remaining "service" part of the Plan 7 admin-rows minor.
  - Add a "Plan 25" section that ends "Not live yet: push 0049 (owner's yes)."
- [ ] **Live, owner's yes:** push 0049, regenerate the types, then run the live tests.
