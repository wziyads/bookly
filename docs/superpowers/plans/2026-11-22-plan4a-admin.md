# Plan 4a — Admin Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A basic admin panel inside the app, for admin accounts only: approve, reject, suspend and reinstate businesses; shift Ramadan and Eid dates; add and rename cities; rename categories. It closes the "business sign-up and admin approval · basic admin panel" items of wave 1a.

**Architecture:** Admin writes go through `SECURITY DEFINER` functions that check `is_admin()` and raise `APP:` codes (the project's pattern). The app gets an `admin` part on the `Backend` interface with demo and live implementations and a shared contract test, React Query hooks in `src/state/adminQueries.ts`, and stack screens under `/admin`, reached from Profile when `profile.isAdmin`. Isha in Ramadan is derived from the (admin-editable) Ramadan period instead of the pre-computed column, and the calendar generator stops overwriting admin edits.

**Tech Stack:** Supabase Postgres (PGlite tests), Expo Router, React Query v5, i18next, `@app/core` (`prayerTimesFor`, `calendarPeriods`).

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` (§5 roles: platform admin approves businesses and manages cities and categories; §6 Ramadan/Eid dates adjustable by an admin; §11 wave 1a). Owner's choices in conversation (2026-11-22): the admin panel lives **inside the app** for the pilot, not a Next.js site (a site can come with wave 1b); admin first, notifications in Plan 4b; the owner opted out of further questions.

## Global Constraints

- Arabic first, right to left, Arabic-Indic digits in Arabic; dates and times in Asia/Riyadh; every string in `src/i18n/ar.ts` and `en.ts`.
- Colours only through theme tokens; touch targets at least 44 pt; the new look's `Banner`, `Card`, `Segmented`, `Button`.
- Database errors are `APP:<code>`; every new code is added to the app's error codes and to `errors.*` in both languages.
- No live database change, and no change to a live profile, without the owner's explicit yes.
- No secrets in commits or chat; never commit `.claude/`.
- Jest/RNTL v14: `render`, `rerender` and `fireEvent` are async and awaited; mobile tests run in New York time.

## Review Focus

1. **A non-admin calling an admin function directly** (signed in or anonymous): refused with `forbidden`, nothing changed. → Task 1.
2. **Rejecting or suspending with no reason, or a very long one:** refused with a clear message; approving clears the reason. → Tasks 1 and 3.
3. **Ramadan moved by a day:** the Ramadan schedule and the 120-minute Isha follow the new dates, and re-running the calendar generator keeps the move and creates no duplicate. → Task 1.
4. **Suspending a business with upcoming bookings:** it disappears from search and cannot be booked; the admin sees how many upcoming bookings it has before confirming; customers still see their existing bookings. → Tasks 1 and 3.
5. **A new city with coordinates outside Saudi Arabia, or a slug already used:** refused; a city that is accepted has prayer times, so a business there can be booked. → Tasks 1 and 4.

---

### Task 1: Database — `0026_admin.sql`

**Files:**
- Create: `supabase/migrations/0026_admin.sql`
- Modify: `packages/core/scripts/generate-calendar.ts`, regenerate `supabase/seed/calendar.sql`
- Test: `supabase/tests/24-admin.test.mjs`

**Interfaces:**
- Produces:
  - `businesses.status_note text not null default ''` (≤ 300 chars), `businesses.status_changed_at timestamptz`; owners cannot change either (extend `_guard_business`).
  - `admin_businesses(p_status business_status default null) returns table (business_id uuid, name_ar text, name_en text, category_slug text, city_id uuid, district text, serves serves, status business_status, status_note text, cr_number text, phone text, owner_name text, owner_phone text, services int, staff int, photos int, upcoming int, created_at timestamptz, status_changed_at timestamptz)` — pending first (oldest first), then by `name_ar`. `services`/`staff` count active rows; `upcoming` counts confirmed bookings starting from now.
  - `admin_set_business_status(p_business_id uuid, p_status business_status, p_note text default '') returns void`.
  - `calendar_periods.hijri_year int not null` (backfilled `extract(year from starts_on) - 579` for the seeded 2027–2029 rows), `unique (kind, hijri_year)`, `calendar_periods.adjusted boolean not null default false`.
  - `admin_set_period(p_id uuid, p_starts_on date, p_ends_on date) returns void`.
  - `admin_save_city(p_id uuid, p_slug text, p_name_ar text, p_name_en text, p_lat double precision, p_lng double precision, p_prayer jsonb default null) returns uuid` — `p_prayer` is an array of `{day, fajr, dhuhr, asr, maghrib, isha}` (ISO strings), upserted into `prayer_times`.
  - `admin_save_category(p_slug text, p_name_ar text, p_name_en text) returns void`.
  - All `admin_*`: `security definer`, `set search_path = public`, `revoke all … from public, anon`, `grant execute … to authenticated`; non-admin → `APP:forbidden`.

Rules (exact):
- `admin_set_business_status`: missing business → `not_found`; `p_status = 'pending'` → `invalid`; same as current → `invalid_transition`; `rejected`/`suspended` with an empty trimmed note → `note_required`; note over 300 chars → `too_long`; `approved` stores `''`; always sets `status_changed_at = now()`.
- `admin_set_period`: missing → `not_found`; `ends < starts` → `invalid`; either date moved more than 3 days from its current value → `invalid`; Ramadan not 29 or 30 days, or an Eid not 1–5 days → `invalid`; overlapping another period → `period_overlap`; sets `adjusted = true`.
- `_prayer_windows`: Isha is `maghrib + 120 min` on days inside a Ramadan period, else `maghrib + 90 min` (Umm al-Qura); the `isha` column is no longer read.
- `admin_save_city`: names required (trimmed) → `name_required`; slug `^[a-z0-9-]{2,40}$` → `invalid`; lat 16–33 and lng 34–56 → `invalid`; slug used by another city → `duplicate`; a new city, or changed coordinates, without prayer rows → `invalid`; returns the city id.
- `admin_save_category`: missing slug → `not_found`; names required → `name_required` (no new categories: the app's rules depend on the three slugs).
- Generator: periods are written `insert … on conflict (kind, hijri_year) do nothing` with the Hijri year, and the `delete` is removed.

- [ ] **Step 1: Write the failing tests** in `24-admin.test.mjs` (fixture has `ADMIN`, `OWNER2`, `CUST_M`, `PENDING_BIZ`):
  - every `admin_*` called as `CUST_M`, as `OWNER2` and anonymously → `forbidden`;
  - `admin_businesses()` as admin lists `PENDING_BIZ` first with its owner's phone and counts; `p_status => 'approved'` excludes it;
  - approve `PENDING_BIZ` → it appears in `search_businesses`; suspend it with note → gone from search, `create_booking` on its service → `unavailable`; reinstate → back;
  - reject/suspend with `''` or `'   '` → `note_required`; 301 chars → `too_long`; `p_status => 'pending'` → `invalid`; approving an approved business → `invalid_transition`; approving clears the note;
  - the owner cannot update `status_note` or `status` → `forbidden`; the owner reads `status_note` of their business;
  - `upcoming` counts a confirmed future booking and not a cancelled one;
  - Ramadan shifted one day later: a day that is now Ramadan uses the Ramadan schedule and an Isha window starting `maghrib + 120 min`; the day before (no longer Ramadan) uses `maghrib + 90 min`;
  - `admin_set_period` rejects: end before start, a 4-day move, a 31-day Ramadan, overlap with Eid al-Fitr;
  - applying `supabase/seed/calendar.sql` again after the shift keeps one Ramadan row per Hijri year and keeps the shifted dates;
  - `admin_save_city` with lat 40 → `invalid`; with slug `buraydah` → `duplicate`; a new city without prayer rows → `invalid`; a new city with 3 days of rows → the rows exist and `_prayer_data_ok` is true for a business moved there on those days;
  - `admin_save_category('spa', …)` renames; `'nope'` → `not_found`; empty Arabic name → `name_required`.
- [ ] **Step 2: Run** `npm run test:db` — Expected: the new file fails (functions missing).
- [ ] **Step 3: Write `0026_admin.sql`** and update the generator; regenerate the seed with the same range as its header (`--from 2026-11-01 --to 2028-12-31`).
- [ ] **Step 4: Run** `npm run test:db` — Expected: all pass (211 + the new ones).
- [ ] **Step 5: Commit** `feat(db): admin functions, adjustable Ramadan Isha, generator keeps admin edits`.

### Task 2: Data layer — `Backend.admin`

**Files:**
- Create: `apps/mobile/src/data/adminBackend.ts`, `apps/mobile/src/data/adminTypes.ts`, `apps/mobile/src/data/admin.contract.ts`, `apps/mobile/src/data/demo/admin.ts`, `apps/mobile/src/data/supabase/admin.ts`, `apps/mobile/src/lib/cityPrayer.ts` (+ tests), `apps/mobile/src/state/adminQueries.ts`
- Modify: `backend.ts` (`readonly admin: AdminBackend`), `types.ts` (`Profile.isAdmin: boolean`), `bizTypes.ts` (`MyBusiness.statusNote: string`), demo and live backends and mappers, `lib/errors.ts` (`note_required`, `period_overlap`, `duplicate` if missing), demo seed (one pending business)

**Interfaces:**
- Consumes: Task 1 functions; `prayerTimesFor(coords, isoDay)` and `calendarPeriods(hijriYear)` from `@app/core`.
- Produces:
  ```ts
  type AdminStatus = 'approved' | 'rejected' | 'suspended';
  interface AdminBusiness { id: string; nameAr: string; nameEn: string; categorySlug: string; cityId: string; district: string; serves: Serves;
    status: BusinessStatus; statusNote: string; crNumber: string; phone: string | null; ownerName: string; ownerPhone: string | null;
    services: number; staff: number; photos: number; upcoming: number; createdAt: string }
  interface AdminPeriod { id: string; kind: 'ramadan' | 'eid_fitr' | 'eid_adha'; hijriYear: number; startsOn: string; endsOn: string; adjusted: boolean }
  interface AdminCity { id: string; slug: string; nameAr: string; nameEn: string; lat: number; lng: number }
  interface CityInput { id?: string; slug: string; nameAr: string; nameEn: string; lat: number; lng: number }
  interface AdminBackend {
    listBusinesses(status?: BusinessStatus): Promise<AdminBusiness[]>;
    setBusinessStatus(id: string, status: AdminStatus, note?: string): Promise<void>;
    listPeriods(): Promise<AdminPeriod[]>;           // ordered by startsOn
    setPeriod(id: string, startsOn: string, endsOn: string): Promise<void>;
    listCities(): Promise<AdminCity[]>;
    saveCity(input: CityInput): Promise<string>;     // live: computes prayer rows when new or moved
    saveCategory(slug: string, nameAr: string, nameEn: string): Promise<void>;
  }
  // src/lib/cityPrayer.ts
  function prayerRows(coords: { lat: number; lng: number }, fromDay: string, days: number): { day: string; fajr: string; dhuhr: string; asr: string; maghrib: string; isha: string }[];
  const CITY_PRAYER_DAYS = 760; // about two years from today
  // src/state/adminQueries.ts
  aqk = { all: ['admin'], businesses: (s) => ['admin', 'businesses', s ?? 'all'], periods: ['admin', 'periods'], cities: ['admin', 'cities'] }
  useAdminBusinesses(status?), useAdminPeriods(), useAdminCities(), useAdminAction(fn) // invalidates ['admin'], qk.searchAll, cities and categories
  ```
- Demo: the signed-in demo user is an admin. `listBusinesses` covers the seed businesses (approved unless changed), businesses registered in demo, and one pending sample (`صالون الريادة`, Buraydah, barber, men, owner `عبدالله القحطاني`, `+966500000150`). Status changes persist in demo state, and a seed business that is not approved is left out of demo search and `getBusiness` (`not_found`). Periods start from `calendarPeriods(1448..1450)` with the same validation as SQL. Added cities and renamed categories show in `listCities`/`listCategories`.
- Live: `isAdmin` from `profiles.is_admin`; `statusNote` from `businesses.status_note`.

- [ ] **Step 1: Write failing tests:** `cityPrayer.test.ts` (3 rows for 3 days, ISO strings, Ramadan-free day has Isha 90 min after Maghrib); `admin.contract.ts` run against demo in `src/data/demo/admin.test.ts` (non-admin session → `forbidden`; pending first; approve → appears in `searchBusinesses`; suspend without note → `note_required`; period move of 4 days → `invalid`; city outside Saudi → `invalid`; rename category → `listCategories` shows it); mapper tests for `isAdmin` and `statusNote`; `adminQueries` invalidation test (an action refreshes `['admin']` and `qk.searchAll`).
- [ ] **Step 2: Run** `npm test` in `apps/mobile` — Expected: new tests fail.
- [ ] **Step 3: Implement** types, demo and live `admin`, mappers, error codes (with `errors.*` strings), queries.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npx expo lint` — Expected: green.
- [ ] **Step 5: Commit** `feat(mobile): admin data layer (demo and live)`.

### Task 3: Admin home and business review

**Files:**
- Create: `apps/mobile/src/features/admin/AdminGate.tsx`, `AdminHome.tsx`, `AdminBusinessDetail.tsx` (+ tests); routes `apps/mobile/src/app/admin/_layout.tsx`, `admin/index.tsx`, `admin/business/[id].tsx`
- Modify: `apps/mobile/src/features/profile/Profile.tsx` (admin entry), `src/i18n/{ar,en}.ts` (`admin.*`)

**Interfaces:**
- Consumes: Task 2 hooks and types.
- Produces: routes `/admin`, `/admin/business/[id]`, and (for Task 4) `/admin/calendar`, `/admin/cities`, `/admin/city/[id]`, `/admin/categories` linked from `AdminHome`.

Behaviour:
- Profile shows a "لوحة الإدارة" button only when `profile.isAdmin`; it opens `/admin`.
- `AdminGate`: not signed in or not admin → `Redirect` to `/`.
- `AdminHome`: `Banner` "لوحة الإدارة" with a line "{n} بانتظار الموافقة" when there are pending businesses; a `Segmented` (بانتظار الموافقة / معتمدة / موقوفة / مرفوضة, pending first) over raised cards (name, category · city, owner name, created date in Riyadh, status note if any); links to Calendar, Cities, Categories.
- `AdminBusinessDetail`: every `AdminBusiness` fact (owner name and phone in LTR, CR number, serves in words, counts, upcoming bookings); actions by status — pending: اعتماد / رفض; approved: إيقاف مؤقت; suspended: إعادة التفعيل / رفض; rejected: اعتماد. Reject and suspend open a `ConfirmDialog` with a required reason `Field` (max 300); suspend's dialog says how many upcoming bookings stay booked. Errors shown with `errorText`.

- [ ] **Step 1: Write failing tests:** Profile shows the entry only for admins; `AdminGate` redirects a non-admin; AdminHome lists the pending sample first and filters by status; approving from the detail screen moves it to "معتمدة" and it then appears in customer search; reject with an empty reason shows `errors.note_required` and does not call the backend; suspend's dialog shows the upcoming count.
- [ ] **Step 2: Run** the new tests — Expected: fail.
- [ ] **Step 3: Implement** screens, routes (regenerate typed routes), strings.
- [ ] **Step 4: Run** `npm test`, `tsc`, lint — Expected: green.
- [ ] **Step 5: Commit** `feat(mobile): admin home and business review`.

### Task 4: Calendar, cities and categories

**Files:**
- Create: `apps/mobile/src/features/admin/AdminCalendar.tsx`, `AdminCities.tsx`, `CityEditor.tsx`, `AdminCategories.tsx` (+ tests); routes `admin/calendar.tsx`, `admin/cities.tsx`, `admin/city/[id].tsx`, `admin/categories.tsx`

Behaviour:
- Calendar: periods grouped by Hijri year (Arabic name of the kind, dual date start → end, "عُدّل يدويًا" when `adjusted`); per period, start and end each have "يوم أبكر" / "يوم أبعد" buttons and a Save; a hint says the Ramadan schedule and Isha follow the dates.
- Cities: list (name, slug); "إضافة مدينة" → `CityEditor` (`/admin/city/new`), tap a city to edit. Editor: Arabic and English names, slug (new only), latitude and longitude (Latin digits accepted, Arabic-Indic converted); Save shows "جارٍ حساب أوقات الصلاة…" while it runs.
- Categories: the three categories with Arabic and English name fields and Save each.

- [ ] **Step 1: Write failing tests:** moving Ramadan's start a day later and saving calls `setPeriod` with the new dates and shows "عُدّل يدويًا"; a 4-day move shows the `invalid` error; adding a city with lat `٢٦٫٣` and lng `٤٣٫٩` saves and lists it; lat 40 shows the error; renaming "سبا" to "سبا ومساج" shows on the customer Home tiles.
- [ ] **Step 2: Run** — Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `tsc`, lint — Expected: green.
- [ ] **Step 5: Commit** `feat(mobile): admin calendar, cities and categories`.

### Task 5: The owner sees the decision

**Files:**
- Modify: `apps/mobile/src/features/biz/StatusBanner.tsx` (+ test), callers passing `statusNote`, `src/i18n/{ar,en}.ts`

Behaviour: pending — unchanged; rejected — "لم تُعتمد المنشأة" plus the reason; suspended — "أُوقفت المنشأة مؤقتًا ولا تظهر للعملاء" plus the reason; approved — nothing.

- [ ] **Step 1: Write failing tests** for the rejected and suspended texts with a reason.
- [ ] **Step 2: Run** — Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `tsc`, lint — Expected: green.
- [ ] **Step 5: Commit** `feat(mobile): owners see why a business is not listed`.

### Task 6: Check on the simulator, follow-ups

- [ ] Steps: demo mode on the iPhone simulator (Arabic): Profile → Admin, the pending list, a business detail, the reject dialog, Calendar, Cities editor, Categories, and the owner's banner after a rejection; fix what looks wrong; note leftovers (admin website for wave 1b, extending prayer data past 2028, making the owner's real account an admin before the pilot) in `docs/superpowers/plans/2026-11-21-plan1-followups.md`; commit `docs: admin mode follow-ups`.
- [ ] Live (only with the owner's yes): push 0026, regenerate types, make the `+966500000101` test account an admin, run the live tests.
