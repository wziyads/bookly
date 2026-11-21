# Bookly Wave 1a · Plan 2 of 4 · Customer App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A customer can open the mobile app in Arabic, sign in with a phone number, find an approved business, book a slot for themselves or someone else, and see or cancel their bookings, against the live Supabase project or in demo mode with no backend.

**Architecture:** An Expo app in `apps/mobile` talks to the data through one `Backend` interface with two implementations: `supabaseBackend` (the live project) and `demoBackend` (in memory, seeded). Screens never import Supabase; they use React Query hooks over the `Backend`. Every booking rule stays in Postgres: two new migrations close the customer-facing gaps Plan 1's review left, and the app only maps `APP:<code>` errors to translated messages.

**Tech Stack:** Expo SDK 58 · Expo Router (routes in `src/app`) · TypeScript · `@supabase/supabase-js` 2.x · `@tanstack/react-query` 5.x · `i18next` + `react-i18next` · `expo-localization` · AsyncStorage · Jest (`jest-expo`) + `@testing-library/react-native` · `@app/core` for Hijri dates · PGlite + `node --test` for database tests.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` (§7, §8.1, §8.3–8.5, §8.7, §10, §11 wave 1a, §13). Also read `docs/superpowers/plans/2026-11-21-plan1-followups.md` ("Plan 2" section). Reference prototype: `~/myproject` (BookAll, Expo 58); read its `AGENTS.md`, `src/lib/i18n.ts` and `src/lib/demo/` for patterns. Do not copy its screens or schema.

**State at the start of this plan (2026-11-21):** migrations `0001`–`0015` and `supabase/seed/calendar.sql` are applied to the live project `udnzvnonultkagzexzjo` (ap-south-1), and the repo is linked to it. The live database holds labelled demo rows (ids starting `de300000-0000-4000-8000-`): business `…0000000000b1`, staff `…0000000000c1`, service `…0000000000d1`, owner `…000000000001`, customer `…000000000002`. The publishable key is `sb_publishable_sOPXdiR9Keq5DTrny2w0IQ_kHRmmxpb`.

## Global Constraints

- The app name is on hold. "Bookly" may appear only as the display name in `apps/mobile/app.json` (`expo.name`). Everywhere else use neutral names: slug `mobile`, scheme `appmobile`, package `@app/mobile`, error prefix `APP:`.
- Arabic is the default language whatever the device language is. English is second. Layout is right-to-left in Arabic.
- Every string a user can read goes through `t()`. No literal text in JSX; `eslint-plugin-i18next` (`no-literal-string`) enforces it.
- Use logical layout only: `start`/`end`, `marginStart`, `paddingEnd`, `textAlign: 'auto'`. Never `left`/`right`.
- Every date and time is computed and shown in `Asia/Riyadh`, never in the device time zone. Days are ISO strings `YYYY-MM-DD` in Riyadh time.
- Dates are shown in Hijri and Gregorian together, in the order the customer chose (`profiles.hijri_first`, default Hijri first), using `formatDualDate` from `@app/core`.
- Prices are SAR, VAT-inclusive, and labelled as such.
- In Arabic, numbers the app formats (dates, times, prices, counts) use Arabic-Indic digits, matching `formatDualDate`; in English, Latin digits. Phone numbers are always shown in Latin digits, left to right.
- Screens never import `@supabase/supabase-js`. All data access goes through `Backend` (Task 5).
- Every failure a screen can receive is an `AppError` with a `code` from Task 4's list. No raw server text is shown to the user.
- Customer gender is self-declared; the gender checked for a booking is that of the person being served.
- No online payment in wave 1a: every booking is "pay at the business".
- Expo changes between SDK releases. Before using any Expo, Expo Router or React Native API, read the SDK 58 docs (`https://docs.expo.dev/versions/v58.0.0/`, index at `https://docs.expo.dev/llms.txt`). Add Expo packages with `npx expo install`, never `npm install`.
- The app must run in Expo Go: do not add a library that needs a custom native build.
- Never edit a committed migration; add a new one. Database tests must not depend on the real date (fixtures use 2030-01-06, a Sunday).
- Pushing migrations or auth settings to the live project changes a shared system: show the owner the dry-run output and get a yes before each push.
- Run `npm test` (root), and in `apps/mobile` `npx tsc --noEmit`, `npx expo lint` and `npm test`, before each commit. Commit messages end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Review Focus

1. **Arabic-Indic digits** (`٠٥٠١٢٣٤٥٦٧`, `١٢٣٤٥٦`) typed into the phone, code and guest-phone fields: accepted and treated as Latin digits. → tests in Tasks 4 and 7.
2. **A phone whose clock zone is not Riyadh** (a traveller, or a wrong setting): "today", the day chips and slot times still follow Riyadh. → every app test runs with `TZ=America/New_York` (Task 3 script, asserted in Task 4).
3. **The slot is taken while the customer is on the confirm step** (`staff_busy`, `no_room`): a translated message, the slot list reloads, and the service, staff, day and person choices are kept. → Task 10.
4. **A double tap or a retry on "Confirm"**: one booking, not two. The button is disabled while the call runs, and the database refuses a second overlapping booking for the same person (`person_busy`). → Tasks 1 and 10.
5. **The session expires mid-flow** (`auth_required` from a call): the app sends the customer to sign-in and brings them back to the confirm step with their choices intact. → Task 10.

Also pinned by tests: a shop open past midnight shows its remaining slots under the calendar date they fall on (Task 2), and the Hijri formatter works on the Hermes engine (Task 12, on a simulator).

---

## File Structure

```
package.json                                   workspaces: add "apps/*"
.gitignore                                     add "!.env.example"
supabase/
  config.toml                                  [auth.sms] test numbers (Task 6)
  migrations/0016_booking_inputs.sql           Task 1
  migrations/0017_customer_reads.sql           Task 2
  tests/13-booking-inputs.test.mjs             Task 1
  tests/14-customer-reads.test.mjs             Task 2
  tests/15-owed.test.mjs                       Task 2
apps/mobile/
  app.json  package.json  tsconfig.json  jest.config.js  eslint.config.js  AGENTS.md  .env.example
  scripts/smoke-live.mjs                       read-only check of the live API (Task 6)
  src/
    app/                                       routes only
      _layout.tsx                              providers + auth gate
      (auth)/sign-in.tsx  (auth)/verify.tsx  (auth)/onboarding.tsx
      (tabs)/_layout.tsx  (tabs)/index.tsx  (tabs)/bookings.tsx  (tabs)/profile.tsx
      search.tsx  business/[id].tsx  book/[serviceId].tsx  booking/[id].tsx
    i18n/index.ts  i18n/ar.ts  i18n/en.ts      Task 3
    theme/tokens.ts  theme/ui.tsx              Task 3
    lib/errors.ts  digits.ts  phone.ts  dates.ts  slots.ts  hours.ts  money.ts   Task 4 (pure, each with a .test.ts)
    data/types.ts  data/backend.ts  data/backend.contract.ts                     Task 5
    data/demo/seed.ts  data/demo/demoBackend.ts                                  Task 5
    data/supabase/client.ts  mappers.ts  supabaseBackend.ts  database.types.ts   Task 6
    state/BackendProvider.tsx  AuthProvider.tsx  queries.ts  draft.ts            Tasks 7–10
    features/auth/  discovery/  business/  booking/  bookings/  profile/         screen bodies + tests
    test/render.tsx                            renderWithProviders (Task 7)
```

Route files stay thin: each exports a component from `features/…`. Tests sit beside the code as `*.test.ts(x)`.

---

### Task 1: Database — booking input rules

**Files:**
- Create: `supabase/migrations/0016_booking_inputs.sql`
- Test: `supabase/tests/13-booking-inputs.test.mjs`

**Interfaces:**
- Consumes: `create_booking` from `0015_booking_limit.sql` (copy its body; it must keep the booking-limit rule), `_slot_check`, `_staff_shifts`, `_booking_end`, fixture ids from `supabase/tests/fixture.mjs`.
- Produces: `create_booking` with the same signature and grants, raising five new codes: `name_required`, `too_long`, `invalid_phone`, `off_grid`, `person_busy`. Column `profiles.consented_at timestamptz` (null until the customer consents). Internal `_on_grid(p_staff_id uuid, p_start timestamptz, p_interval_min int) returns boolean`.

Rules, in the order `create_booking` checks them (after `auth_required` and `unavailable`):
1. Name: for a self booking the profile's `full_name`, for a guest `p_person_name`; `btrim` it; empty → `name_required`; longer than 80 characters → `too_long`. A guest is any call where `p_person_name is not null`.
2. `p_notes` longer than 500 characters → `too_long`.
3. Guest phone is optional. When given, `normalize_phone` must produce `^\+9665\d{8}$`, else `invalid_phone`.
4. (existing) business row lock, then `booking_limit`.
5. Same person, overlapping time → `person_busy`: a booking with the same `booked_by`, the same `for_self`, the same `lower(btrim(person_name))`, status `pending_payment` or `confirmed`, at any business, whose `[starts_at, ends_at)` overlaps `[p_start, _booking_end(p_service_id, p_start))`. Skip this check when `_booking_end` returns null (the prayer rule reports it later).
6. Grid: a candidate staff member is usable only if `_on_grid` is true: `p_start` is at a whole multiple of the business's `slot_interval_min` after the start of one of that staff member's shifts for the Riyadh day of `p_start` or the day before, and inside that shift (`shift_start <= p_start < shift_end`). With a chosen staff member, off the grid → `off_grid`. With "anyone", an off-grid candidate adds `off_grid` to the collected codes and the loop continues.
7. (existing) `_slot_check`, room, insert.

`create_walk_in` is not changed: walk-ins may start off the grid.

Also in this migration: `alter function normalize_phone(text) set search_path = public;` and `alter table profiles add column consented_at timestamptz;`.

- [ ] **Step 1: Write the failing tests** in `13-booking-inputs.test.mjs`, in the style of `06-booking.test.mjs` (`makeDb`, `seedFixture`, `as`, `expectCode`, `ry`). `book(uid, …args)` below means `as(db, uid, 'select create_booking($1,$2,$3,$4,$5,$6,$7) as id', [...])`.

```js
// names
await expectCode(book(CUST_M, HAIRCUT, ry('2030-01-06 09:00'), null, '   ', null, 'male', ''), 'name_required');
await db.query(`update profiles set full_name = '' where id = $1`, [CUST_F]);
await expectCode(book(CUST_F, MASSAGE_F, ry('2030-01-06 10:00'), null, null, null, null, ''), 'name_required');
await expectCode(book(CUST_M, HAIRCUT, ry('2030-01-06 09:00'), null, 'x'.repeat(81), null, 'male', ''), 'too_long');
await expectCode(book(CUST_M, HAIRCUT, ry('2030-01-06 09:00'), null, null, null, null, 'n'.repeat(501)), 'too_long');
// guest phone
await expectCode(book(CUST_M, HAIRCUT, ry('2030-01-06 09:00'), null, 'Omar', '12345', 'male', ''), 'invalid_phone');
const g = await book(CUST_M, HAIRCUT, ry('2030-01-06 09:00'), null, 'x'.repeat(80), '050 123 4567', 'male', 'n'.repeat(500));
assert.equal((await db.query('select person_phone from bookings where id = $1', [g.rows[0].id])).rows[0].person_phone, '+966501234567');
// grid (HAIRCUT: 30-minute grid, S1 on shift 09:00–12:30)
await expectCode(book(CUST_M, HAIRCUT, ry('2030-01-06 09:40'), null, null, null, null, ''), 'off_grid');
await expectCode(book(CUST_M, HAIRCUT, ry('2030-01-06 09:40'), S1, null, null, null, ''), 'off_grid');
// same person, overlapping
const self = await book(CUST_M, HAIRCUT, ry('2030-01-06 10:00'), null, null, null, null, '');
await expectCode(book(CUST_M, MASSAGE_M, ry('2030-01-06 10:00'), null, null, null, null, ''), 'person_busy');
await book(CUST_M, MASSAGE_M, ry('2030-01-06 10:00'), null, 'Ali', null, 'male', '');          // another person: allowed
await expectCode(book(CUST_M, HAIRCUT, ry('2030-01-06 10:30'), null, ' ali ', null, 'male', ''), 'person_busy');
await as(db, CUST_M, `select set_booking_status($1, 'cancelled_by_customer')`, [self.rows[0].id]);
await book(CUST_M, HAIRCUT, ry('2030-01-06 10:00'), null, null, null, null, '');               // cancelled one no longer blocks
```

Further tests in the same file: the fourth upcoming booking at one business still raises `booking_limit`; `create_walk_in` at an off-grid minute still succeeds (call it the way the walk-in tests in `06-booking.test.mjs` do, with the start moved 10 minutes off the grid); `select proconfig from pg_proc where proname = 'normalize_phone'` contains `search_path=public`; `CUST_M` can run `update profiles set consented_at = now() where id = $1` on their own row and it is stored.

- [ ] **Step 2: Run `npm run test:db`** — expected: the new file fails (first failure: no `name_required` raised); files 00–12 pass.
- [ ] **Step 3: Write `0016_booking_inputs.sql`**: `_on_grid` (language sql, stable, `set search_path = public`, no client grants), then `create or replace function create_booking` with the rules above, then the two `alter` statements.
- [ ] **Step 4: Run `npm run test:db`** — expected: all files pass, including `00-migrations` (16 files) and `11-grants`.
- [ ] **Step 5: Commit** — `feat(db): booking input rules (names, phone, grid, one place at a time per person)`.

### Task 2: Database — customer read functions and owed tests

**Files:**
- Create: `supabase/migrations/0017_customer_reads.sql`
- Test: `supabase/tests/14-customer-reads.test.mjs`, `supabase/tests/15-owed.test.mjs`

**Interfaces:**
- Consumes: `available_slots(p_service_id, p_day, p_person_gender, p_staff_id)`, `search_businesses` from `0012_search.sql`, `bookings`, fixture ids.
- Produces (all `security definer set search_path = public`):
  - `slots_on_date(p_service_id uuid, p_date date, p_person_gender gender, p_staff_id uuid default null) returns table (slot_start timestamptz, slot_end timestamptz, staff_ids uuid[])` — the slots whose start falls on calendar date `p_date` in Riyadh: those of business day `p_date - 1` that start at or after midnight, then those of business day `p_date` that start before the next midnight, ordered by `slot_start`. Granted to `anon, authenticated`.
  - `search_businesses(p_category text default null, p_city_id uuid default null, p_person_gender gender default null, p_female_staff boolean default false, p_max_price numeric default null, p_day date default null, p_limit int default 20, p_offset int default 0)` — same columns as before. Changes: drop the old six-argument function first; a business with no active service is never listed; the `p_day` test uses `slots_on_date`; order by `name_ar, id`; `p_limit` is clamped to 1–50 and `p_offset` to ≥ 0. Granted to `anon, authenticated`.
  - `my_bookings(p_upcoming boolean default true, p_limit int default 50, p_offset int default 0) returns table (id uuid, business_id uuid, business_name_ar text, business_name_en text, business_phone text, district text, cancel_free_hours int, service_name_ar text, service_name_en text, staff_name text, starts_at timestamptz, ends_at timestamptz, price numeric, status booking_status, for_self boolean, person_name text, late_cancel boolean, notes text)` — the caller's own bookings (`booked_by = auth.uid()`), read without row-level security so names resolve after a staff member is deactivated or a business suspended. Upcoming = status `pending_payment` or `confirmed` and `ends_at > now()`, ordered by `starts_at`; otherwise everything else, newest first. No session → `APP:auth_required`. Granted to `anon, authenticated`, so a signed-out call gets `auth_required` rather than a permission error, as in `0010_security.sql`.

- [ ] **Step 1: Write the failing tests.**

`14-customer-reads.test.mjs`:
```js
// S1 works Sunday 16:00–01:00 and has no Monday shift.
const mon = await as(db, null, `select slot_start from slots_on_date($1, '2030-01-07', 'male')`, [HAIRCUT]);
assert.deepEqual(mon.rows.map(r => r.slot_start.toISOString()),
  [new Date(ry('2030-01-07 00:00')).toISOString(), new Date(ry('2030-01-07 00:30')).toISOString()]);
const sun = await as(db, null, `select slot_start from slots_on_date($1, '2030-01-06', 'male')`, [HAIRCUT]);
assert.equal(sun.rows[0].slot_start.toISOString(), new Date(ry('2030-01-06 09:00')).toISOString());
assert.ok(sun.rows.every(r => r.slot_start < new Date(ry('2030-01-07 00:00'))));
// search follows the calendar date too
const s = await as(db, null, `select business_id from search_businesses(p_person_gender => 'male', p_day => '2030-01-07')`);
assert.ok(s.rows.some(r => r.business_id === BARBER));
```
More cases in this file: after `update services set active = false where id = BRIDAL`, `search_businesses()` does not list `SALON`; `search_businesses(p_limit => 1)` returns 1 row and `p_limit => 1, p_offset => 1` returns a different business; `p_limit => 1000` returns at most 50 rows and `p_limit => 0` returns 1; with `S1` and `S2` set inactive, `search_businesses(p_person_gender => 'male', p_day => '2030-01-06')` does not list `BARBER`; `search_businesses('spa', BURAYDAH, 'female', true, 200, '2030-01-06')` lists exactly `SPA` and the same call with `199` lists nothing. `my_bookings`: `CUST_M` books `HAIRCUT` at `ry('2030-01-06 09:00')`; then as superuser deactivate `S1` and set `BARBER` to `suspended`; `my_bookings()` as `CUST_M` returns one row with `staff_name = 'S1'`, `service_name_ar = 'Haircut'`, `business_name_ar = 'Barber'`, `cancel_free_hours = 2`; as `CUST_F` it returns no rows; after `CUST_M` cancels, the row is in `my_bookings(false)` and not in `my_bookings(true)`; as anon it raises `auth_required`.

`15-owed.test.mjs` (tests Plan 1's review asked for; no migration expected):
- `slot_end`: the `HAIRCUT` slot at `ry('2030-01-06 09:00')` has `slot_end = ry('2030-01-06 09:30')`; the `BRIDAL` slot (180 minutes, may continue through prayer) at `ry('2030-01-06 13:00')` has `slot_end = ry('2030-01-06 16:30')` (the 30-minute Asr window at 15:00 is added).
- Cancel boundaries, with bookings inserted directly as superuser for `CUST_M` at `BARBER` with `S1`: `starts_at = now() + interval '2 hours 1 minute'` → cancel succeeds with `late_cancel = false`; `now() + interval '1 hour 59 minutes'` → succeeds with `late_cancel = true`; `starts_at = now() - interval '1 minute'` → `too_late`.

- [ ] **Step 2: Run `npm run test:db`** — expected: `14` fails with "function slots_on_date does not exist". The `15` tests are expected to pass already. If one fails, stop and check it against spec §7.3 and §8.5 to decide whether the test or the engine is wrong; an engine bug is fixed in a separate migration `0018_…` with its own commit before continuing.
- [ ] **Step 3: Write `0017_customer_reads.sql`.**
- [ ] **Step 4: Run `npm run test:db`** — expected: all pass. Update `09-search.test.mjs` only where it calls `search_businesses` positionally and the result order changed.
- [ ] **Step 5: Commit** — `feat(db): slots by calendar date, paged search, my_bookings; owed tests`.

### Task 3: App scaffold, languages, right-to-left, theme

**Files:**
- Create: `apps/mobile/` (project files listed in File Structure), `src/i18n/*`, `src/theme/*`, `src/app/_layout.tsx`, `src/app/(tabs)/index.tsx` (placeholder), tests `src/i18n/i18n.test.ts`, `src/theme/ui.test.tsx`
- Modify: root `package.json` (`"workspaces": ["packages/*", "apps/*"]`, script `"test:mobile": "npm test -w apps/mobile"`, and `test` runs all three), `.gitignore` (add `!.env.example`)

**Interfaces:**
- Produces:
  - `src/i18n/index.ts`: `type Lang = 'ar' | 'en'`; `initI18n(): Promise<Lang>` (reads the saved language from AsyncStorage key `lang`, default `'ar'`); `setLanguage(lang: Lang): Promise<void>` (saves it, switches i18next, sets `I18nManager.allowRTL/forceRTL(lang === 'ar')` and reloads the app when the direction changed); `currentLang(): Lang`. `ar.ts` and `en.ts` each export one nested object of strings with identical keys.
  - `src/theme/tokens.ts`: `colors` (light and dark sets with the same keys), `space` (`xs 4, sm 8, md 12, lg 16, xl 24, xxl 32`), `radius` (`sm 8, md 12, lg 20`), `type` (`title 24/700, heading 18/600, body 16/400, small 13/400`), `useTheme()`.
  - `src/theme/ui.tsx`: `Screen`, `Txt`, `Button` (`label`, `onPress`, `loading?`, `disabled?`, `variant?: 'primary' | 'secondary' | 'danger'`), `Field` (`label`, `value`, `onChangeText`, `error?`, plus `TextInput` props), `Chip` (`label`, `selected`, `onPress`), `Card`, `Segmented<T>` (`options: {value: T; label: string}[]`, `value`, `onChange`), `EmptyState` (`title`, `hint?`), `ErrorState` (`code: AppErrorCode`, `onRetry?`), `Loading`.

Decisions:
- Create the project with `npx create-expo-app@latest apps/mobile` (SDK 58, default template), then delete the template's example screens, tabs and assets it no longer references. Copy `~/myproject/AGENTS.md` to `apps/mobile/AGENTS.md`.
- `app.json`: `name` "Bookly", `slug` "mobile", `scheme` "appmobile", `userInterfaceStyle` "automatic", `experiments.typedRoutes` true, and whatever SDK 58 needs to allow right-to-left (check the `expo-localization` docs for the config-plugin options).
- `package.json` name `@app/mobile`; dependency `"@app/core": "*"`. Scripts: `test` → `TZ=America/New_York jest` (every app test runs in a non-Riyadh zone on purpose), `typecheck` → `tsc --noEmit`, `lint` → `expo lint`.
- Font: IBM Plex Sans Arabic (weights 400, 600, 700) through `@expo-google-fonts/ibm-plex-sans-arabic`, used for both languages.
- Colours (light / dark): `bg #FAF7F2 / #14130F`, `surface #FFFFFF / #1E1C17`, `text #1C1B19 / #F3EFE7`, `muted #6B665C / #A39D90`, `primary #0F6B5C / #4FB5A2`, `onPrimary #FFFFFF / #08231D`, `accent #B8742A / #E0A45C`, `danger #B3261E / #F2B8B5`, `border #E4DDD0 / #35322A`. Minimum touch target 44 points. Use the frontend-design skill when building the primitives.
- The `.env.example` holds `EXPO_PUBLIC_SUPABASE_URL=` and `EXPO_PUBLIC_SUPABASE_KEY=` with a comment that leaving them empty starts demo mode.

- [ ] **Step 1: Scaffold the project and tooling; run `npx expo-doctor` in `apps/mobile`** — expected: no failed checks.
- [ ] **Step 2: Write the failing tests.**

```ts
// i18n.test.ts
const keys = (o: object, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]);
test('ar and en have the same keys', () => expect(keys(ar).sort()).toEqual(keys(en).sort()));
test('no empty strings', () => { for (const d of [ar, en]) expect(JSON.stringify(d)).not.toMatch(/:""/); });
test('default language is Arabic', async () => expect(await initI18n()).toBe('ar'));
test('the choice is remembered', async () => { await setLanguage('en'); expect(await initI18n()).toBe('en'); });
```
```tsx
// ui.test.tsx
test('a loading button cannot be pressed', () => {
  const onPress = jest.fn();
  render(<Button label="x" onPress={onPress} loading />);
  fireEvent.press(screen.getByRole('button'));
  expect(onPress).not.toHaveBeenCalled();
});
test('ErrorState shows the translated message for its code', () => {
  render(<ErrorState code="network" />);
  expect(screen.getByText(ar.errors.network)).toBeTruthy();
});
```
- [ ] **Step 3: Run `npm test -w apps/mobile`** — expected: fails (modules missing).
- [ ] **Step 4: Implement i18n, tokens and primitives.** The root layout loads the font, calls `initI18n()`, and shows a placeholder home with `t('home.title')`.
- [ ] **Step 5: Run `npm test -w apps/mobile`, `npx tsc --noEmit`, `npx expo lint`** — expected: all pass; lint reports no literal strings.
- [ ] **Step 6: Run `npx expo start --ios` and take a screenshot** — expected: the placeholder home in Arabic, laid out right to left, in the Plex font.
- [ ] **Step 7: Commit** — `feat(mobile): Expo app with Arabic-first i18n, RTL and theme`.

### Task 4: Pure logic library

**Files:**
- Create: `apps/mobile/src/lib/{errors,digits,phone,dates,slots,hours,money}.ts`, each with `*.test.ts`
- Modify: `apps/mobile/src/i18n/ar.ts`, `en.ts` (the `errors.*` messages)

**Interfaces (produced):**
```ts
// errors.ts
export const APP_ERROR_CODES = ['auth_required','booking_limit','forbidden','gender_required','gender_section',
  'gender_staff','invalid','invalid_phone','invalid_transition','name_required','no_room','not_found',
  'not_on_shift','off_grid','person_busy','prayer','staff_busy','staff_cannot','time_off','too_early',
  'too_far','too_late','too_long','too_soon','unavailable','bad_code','rate_limited','network','unknown'] as const;
export type AppErrorCode = typeof APP_ERROR_CODES[number];
export class AppError extends Error { constructor(public code: AppErrorCode) }
export function toAppError(e: unknown): AppError;   // finds "APP:<code>" in e.message; fetch/TypeError → 'network'; else 'unknown'
export function isSlotGone(code: AppErrorCode): boolean;  // staff_busy, no_room, not_on_shift, time_off, too_soon, unavailable, prayer
// digits.ts
export function toLatinDigits(s: string): string;   // ٠-٩ and ۰-۹ → 0-9
// phone.ts
export function normalizeSaPhone(input: string): string | null;  // "+9665XXXXXXXX" or null
// dates.ts
export const RIYADH = 'Asia/Riyadh';
export function riyadhDay(at: Date): string;                       // "YYYY-MM-DD"
export function addDays(isoDay: string, n: number): string;
export function dayChips(now: Date, maxDaysAhead: number): string[]; // today … today + min(maxDaysAhead, 13)
export function formatTime(iso: string, lang: Lang): string;       // Riyadh, 12-hour: "٥:٣٠ م" / "5:30 PM"
export function dualDate(isoDay: string, lang: Lang, hijriFirst: boolean): string;  // wraps formatDualDate
export function relativeDayKey(isoDay: string, now: Date): 'today' | 'tomorrow' | null;
// slots.ts
export type DayPart = 'night' | 'morning' | 'afternoon' | 'evening';
export function groupSlots(slots: Slot[]): { part: DayPart; slots: Slot[] }[];
//   by Riyadh hour: night 00–03, morning 04–11, afternoon 12–16, evening 17–23; empty groups omitted; this order
// hours.ts
export function weeklyHours(shifts: { weekday: number; start: string; end: string }[]): Record<number, { start: string; end: string }[]>;
//   per weekday 0–6: the union of all staff shifts, overlapping ranges merged, sorted by start
// money.ts
export function formatSar(amount: number, lang: Lang): string;     // "٤٠ ر.س" / "SAR 40"; two decimals only when not whole
```
`Slot` comes from Task 5's `data/types.ts`; define it there first if this task runs before it (`{ start: string; end: string; staffIds: string[] }`).

- [ ] **Step 1: Write the failing tests** (one file per module). Required assertions:

```ts
expect(toAppError(new Error('APP:staff_busy')).code).toBe('staff_busy');
expect(toAppError({ message: 'P0001: APP:prayer', code: 'P0001' }).code).toBe('prayer');
expect(toAppError(new TypeError('Network request failed')).code).toBe('network');
expect(toAppError(new Error('APP:not_a_code')).code).toBe('unknown');
for (const c of APP_ERROR_CODES) { expect(ar.errors[c]).toBeTruthy(); expect(en.errors[c]).toBeTruthy(); }

expect(toLatinDigits('٠٥٠١٢٣٤٥٦٧')).toBe('0501234567');
expect(normalizeSaPhone('٠٥٠ ١٢٣ ٤٥٦٧')).toBe('+966501234567');
expect(normalizeSaPhone('+966 50 123 4567')).toBe('+966501234567');
expect(normalizeSaPhone('966501234567')).toBe('+966501234567');
expect(normalizeSaPhone('501234567')).toBe('+966501234567');
expect(normalizeSaPhone('0412345678')).toBeNull();
expect(normalizeSaPhone('05012345')).toBeNull();

// the test script sets TZ=America/New_York; assert it so the guard cannot be lost
expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('America/New_York');
expect(riyadhDay(new Date('2026-11-21T21:30:00Z'))).toBe('2026-11-22');
expect(dayChips(new Date('2026-11-21T21:30:00Z'), 60)).toHaveLength(14);
expect(dayChips(new Date('2026-11-21T21:30:00Z'), 2)).toEqual(['2026-11-22', '2026-11-23', '2026-11-24']);
expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
expect(formatTime('2026-11-22T14:30:00Z', 'en')).toBe('5:30 PM');
expect(formatTime('2026-11-22T14:30:00Z', 'ar')).toBe('٥:٣٠ م');
expect(dualDate('2026-11-22', 'en', false)).toBe('22 November 2026 · 12 Jumada II 1448 AH');
expect(dualDate('2026-11-22', 'ar', true)).toBe('١٢ جمادى الآخرة ١٤٤٨ هـ · ٢٢ نوفمبر ٢٠٢٦');
expect(relativeDayKey('2026-11-22', new Date('2026-11-21T21:30:00Z'))).toBe('today');

const at = (h: string) => ({ start: `2026-11-22T${h}:00+03:00`, end: `2026-11-22T${h}:00+03:00`, staffIds: [] });
expect(groupSlots([at('00:30'), at('09:00'), at('12:00'), at('16:30'), at('17:00')]).map(g => [g.part, g.slots.length]))
  .toEqual([['night', 1], ['morning', 1], ['afternoon', 2], ['evening', 1]]);

expect(weeklyHours([{ weekday: 0, start: '09:00', end: '12:30' }, { weekday: 0, start: '12:00', end: '14:00' },
                    { weekday: 0, start: '16:00', end: '01:00' }]))
  .toMatchObject({ 0: [{ start: '09:00', end: '14:00' }, { start: '16:00', end: '01:00' }] });

expect(formatSar(40, 'en')).toBe('SAR 40'); expect(formatSar(40, 'ar')).toBe('٤٠ ر.س'); expect(formatSar(37.5, 'en')).toBe('SAR 37.50');
```
- [ ] **Step 2: Run `npm test -w apps/mobile`** — expected: fails (modules missing).
- [ ] **Step 3: Implement the seven modules and add an Arabic and an English message for every code** under `errors.*`. Messages tell the customer what to do next, for example `staff_busy`: «هذا الموعد حُجز للتو. اختر وقتًا آخر.» / "That time was just taken. Please choose another."; `booking_limit`: «لديك ثلاثة حجوزات قادمة عند هذا النشاط. ألغِ أحدها أو انتظر حتى ينتهي.» / "You already have three upcoming bookings here. Cancel one or wait until one has passed."
- [ ] **Step 4: Run `npm test -w apps/mobile`** — expected: pass.
- [ ] **Step 5: Commit** — `feat(mobile): error codes, phone, date, slot and price helpers`.

### Task 5: Backend interface and demo backend

**Files:**
- Create: `apps/mobile/src/data/types.ts`, `backend.ts`, `backend.contract.ts`, `demo/seed.ts`, `demo/demoBackend.ts`, `demo/demoBackend.test.ts`

**Interfaces (produced):**
```ts
// types.ts
export type Gender = 'male' | 'female';
export type Serves = 'men' | 'women' | 'both';
export type BookingStatus = 'pending_payment' | 'confirmed' | 'completed' | 'no_show' | 'cancelled_by_customer' | 'cancelled_by_business';
export interface Session { userId: string; phone: string }
export interface Profile { id: string; fullName: string; phone: string | null; gender: Gender | null; locale: Lang; hijriFirst: boolean; consentedAt: string | null }
export type ProfilePatch = Partial<Pick<Profile, 'fullName' | 'gender' | 'locale' | 'hijriFirst' | 'consentedAt'>>;
export interface City { id: string; slug: string; nameAr: string; nameEn: string }
export interface Category { slug: string; nameAr: string; nameEn: string }
export interface SearchFilters { category?: string; cityId?: string; gender?: Gender; femaleStaff?: boolean; maxPrice?: number; day?: string; limit?: number; offset?: number }
export interface BusinessSummary { id: string; nameAr: string; nameEn: string; categorySlug: string; cityId: string; district: string; serves: Serves; minPrice: number | null; hasFemaleStaff: boolean }
export interface Service { id: string; sectionId: string; gender: Gender; nameAr: string; nameEn: string; durationMin: number; price: number; sameGenderStaff: boolean }
export interface PublicStaff { id: string; sectionId: string; name: string; title: string; gender: Gender; photoPath: string | null; serviceIds: string[] }
export interface BusinessDetail extends BusinessSummary { description: string; address: string; phone: string | null; lat: number | null; lng: number | null; closesForPrayer: boolean; prayerMinutes: number; maxDaysAhead: number; cancelFreeHours: number; services: Service[]; staff: PublicStaff[]; shifts: { weekday: number; start: string; end: string; schedule: 'regular' | 'ramadan' }[] }
export interface Slot { start: string; end: string; staffIds: string[] }
export interface SlotQuery { serviceId: string; day: string; gender: Gender; staffId?: string }
export interface BookingInput { serviceId: string; start: string; staffId?: string; guest?: { name: string; gender: Gender; phone?: string }; notes?: string }
export interface MyBooking { id: string; businessId: string; businessNameAr: string; businessNameEn: string; businessPhone: string | null; district: string; cancelFreeHours: number; serviceNameAr: string; serviceNameEn: string; staffName: string; start: string; end: string; price: number; status: BookingStatus; forSelf: boolean; personName: string; lateCancel: boolean; notes: string }

// backend.ts — every method rejects with AppError only
export interface Backend {
  readonly mode: 'demo' | 'live';
  getSession(): Promise<Session | null>;
  onAuthChange(cb: (s: Session | null) => void): () => void;
  requestCode(phone: string): Promise<void>;            // phone already normalised
  verifyCode(phone: string, code: string): Promise<Session>;   // wrong code → 'bad_code'
  signOut(): Promise<void>;
  getProfile(): Promise<Profile>;
  updateProfile(patch: ProfilePatch): Promise<Profile>;
  listCities(): Promise<City[]>;
  listCategories(): Promise<Category[]>;
  searchBusinesses(f: SearchFilters): Promise<BusinessSummary[]>;
  getBusiness(id: string): Promise<BusinessDetail>;     // missing or not approved → 'not_found'
  slotsOnDate(q: SlotQuery): Promise<Slot[]>;
  createBooking(input: BookingInput): Promise<string>;  // booking id
  myBookings(upcoming: boolean): Promise<MyBooking[]>;
  cancelBooking(id: string): Promise<void>;
}
// backend.contract.ts
export function backendContract(name: string, make: () => Promise<{ backend: Backend; signIn(): Promise<void>; maleService: string; day: string }>): void;
// demo/demoBackend.ts
export function createDemoBackend(opts?: { now?: () => Date; storage?: { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void> } }): Backend;
```

Demo rules: any normalised phone works and the code is `123456` (anything else → `bad_code`). The seed has the three cities and categories from `0001_reference.sql` and three approved businesses in Buraydah with Arabic and English names: a men's barber (two staff, three services at 30, 45 and 60 SAR), a spa serving both (one man and one woman, one room-based massage per section at 200 SAR, same-gender staff on), and a women's event service (bridal makeup, 180 minutes, 1500 SAR). Every staff member works every day 09:00–23:00 Riyadh time, 30-minute grid. Demo slot rule: grid times in the shift that fit the duration, start at least 30 minutes from `now()`, and do not overlap a demo booking of that staff member; no prayer logic. `createBooking` applies the same checks the database does for `auth_required`, `gender_required`, `gender_section`, `gender_staff`, `name_required`, `invalid_phone`, `staff_busy`, `person_busy` and `booking_limit` (3). Bookings and the profile persist through `storage` under key `demo-state`.

- [ ] **Step 1: Write the failing tests.** `backendContract` holds the shared cases; `demoBackend.test.ts` calls it with `now` fixed at `2026-11-22T06:00:00Z` (09:00 in Riyadh), `day: '2026-11-22'`.

Contract cases: signed out, `searchBusinesses({})` returns at least one business and `myBookings(true)` rejects with `auth_required`; `searchBusinesses({ gender: 'female' })` contains no business with `serves: 'men'`; `getBusiness('00000000-0000-0000-0000-000000000000')` rejects with `not_found`; `slotsOnDate` for `maleService` returns slots sorted by `start`, all on `day` in Riyadh, each with at least one staff id; signed out, `createBooking` rejects with `auth_required`; signed in with no profile gender, a self booking rejects with `gender_required`; after `updateProfile({ fullName: 'Test', gender: 'male' })`, booking the first slot resolves with an id, that slot is no longer in `slotsOnDate`, and `myBookings(true)` has one row with `status: 'confirmed'` and `forSelf: true`; booking the same start again rejects with `person_busy`; a guest `{ name: 'Sara', gender: 'female' }` on `maleService` rejects with `gender_section`; `cancelBooking(id)` resolves, the slot is offered again, and the row moves to `myBookings(false)` with `status: 'cancelled_by_customer'`.

Demo-only cases: `verifyCode(phone, '000000')` rejects with `bad_code`; a fourth upcoming booking at one business rejects with `booking_limit`; a second backend created over the same `storage` still returns the booking.

- [ ] **Step 2: Run `npm test -w apps/mobile`** — expected: fails (modules missing).
- [ ] **Step 3: Implement the types, the seed and `createDemoBackend`.**
- [ ] **Step 4: Run `npm test -w apps/mobile`** — expected: pass.
- [ ] **Step 5: Commit** — `feat(mobile): Backend interface with a seeded demo implementation`.

### Task 6: Live backend (Supabase), phone sign-in settings, deploy

**Files:**
- Create: `apps/mobile/src/data/supabase/client.ts`, `mappers.ts`, `mappers.test.ts`, `supabaseBackend.ts`, `database.types.ts` (generated), `apps/mobile/scripts/smoke-live.mjs`, `apps/mobile/.env.local` (not committed)
- Modify: `supabase/config.toml` (`[auth.sms]`), `apps/mobile/package.json` (script `smoke:live`)

**Interfaces:**
- Consumes: `Backend`, the types, `AppError`/`toAppError`; database functions `search_businesses`, `slots_on_date`, `create_booking`, `my_bookings`, `set_booking_status`; tables `cities`, `categories`, `businesses`, `sections`, `services`, `staff_services`, `shifts`, `profiles`; view `staff_public`.
- Produces: `createSupabaseBackend(url: string, key: string): Backend` (`mode: 'live'`); `mappers.ts` with one pure function per row shape (`toBusinessSummary`, `toBusinessDetail`, `toSlot`, `toMyBooking`, `toProfile`, `toProfileRow`) and `authError(e: unknown): AppError` (invalid or expired code → `bad_code`, HTTP 429 → `rate_limited`).

Decisions:
- The session is stored with AsyncStorage (`auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false }`), following the Supabase guide for Expo; look it up with the Supabase docs search before writing `client.ts`.
- `getBusiness` runs its reads in parallel and returns `not_found` when the business row is absent. `Service.gender` comes from the service's section.
- `createBooking` passes `p_person_name: null` for a self booking, so the database uses the profile.
- Test sign-in numbers, in `supabase/config.toml` under `[auth.sms.test_otp]`: `966500000101 = "123456"` and `966500000102 = "123456"`, with `[auth.sms] enabled = true`. Read the Supabase docs on phone login and test numbers first: if the hosted project needs an SMS provider block to be enabled before test numbers work, enable the one the docs name with placeholder credentials taken from environment variables, never real ones.

- [ ] **Step 1: Write the failing mapper tests**: one fixture row per mapper, taken from the column lists in `0017_customer_reads.sql` and `0002_business.sql`, asserting the full mapped object (snake_case → camelCase, `numeric` strings → numbers, `min_price: null` kept as `null`); `authError({ status: 429 }).code === 'rate_limited'`; `authError({ message: 'Token has expired or is invalid' }).code === 'bad_code'`.
- [ ] **Step 2: Run `npm test -w apps/mobile`** — expected: fails.
- [ ] **Step 3: Deploy the database changes.** Run `npx supabase db push --remote --dry-run` from the repo root; it must list exactly `0016_booking_inputs.sql` and `0017_customer_reads.sql`. Show the owner and, on a yes, run `npx supabase db push --remote`. Then `npx supabase migration list --remote` shows 17 rows with local = remote.
- [ ] **Step 4: Turn on phone sign-in with the test numbers.** Edit `config.toml`, run `npx supabase config push`, and read the diff it prints. It must change only `auth.sms` settings; if it shows anything else, answer no and ask the owner. On a yes from the owner, confirm the push.
- [ ] **Step 5: Generate types** — `npx supabase gen types typescript --linked > apps/mobile/src/data/supabase/database.types.ts`; write `.env.local` with the project URL `https://udnzvnonultkagzexzjo.supabase.co` and the publishable key.
- [ ] **Step 6: Implement `client.ts`, `mappers.ts`, `supabaseBackend.ts`.**
- [ ] **Step 7: Write and run `npm run smoke:live -w apps/mobile`** (`scripts/smoke-live.mjs`, plain Node with `@supabase/supabase-js`, reads `.env.local`). It makes no lasting change: signed out, it lists 3 cities, finds business `de300000-0000-4000-8000-0000000000b1` through `search_businesses({ p_category: 'barber', p_person_gender: 'male' })`, gets at least one slot from `slots_on_date` for service `de300000-0000-4000-8000-0000000000d1` tomorrow (Riyadh), and gets `APP:auth_required` from `create_booking`. Then it signs in as `+966500000101` with code `123456`, sets the profile name "Smoke Test" and gender male, books the first slot, reads it back from `my_bookings`, cancels it, and signs out. Expected output: one `ok` line per check and exit code 0.
- [ ] **Step 8: Run `npm test -w apps/mobile` and `npx tsc --noEmit`** — expected: pass.
- [ ] **Step 9: Commit** — `feat(mobile): Supabase backend, phone sign-in test numbers, live smoke check`.

### Task 7: Providers, sign-in, onboarding

**Files:**
- Create: `apps/mobile/src/state/BackendProvider.tsx`, `AuthProvider.tsx`, `queries.ts`, `src/test/render.tsx`, `src/features/auth/{SignIn,Verify,Onboarding}.tsx` with tests, routes `src/app/(auth)/{sign-in,verify,onboarding}.tsx`, `src/app/(tabs)/_layout.tsx`
- Modify: `src/app/_layout.tsx`

**Interfaces (produced):**
- `BackendProvider` (`backend?: Backend` prop for tests; otherwise live when both `EXPO_PUBLIC_SUPABASE_*` values are set, else demo) and `useBackend(): Backend`.
- `useAuth(): { status: 'loading' | 'signedOut' | 'needsProfile' | 'ready'; session: Session | null; profile: Profile | null; refreshProfile(): Promise<void>; signOut(): Promise<void> }` — `needsProfile` while `fullName` is empty, `gender` is null or `consentedAt` is null.
- `queries.ts`: React Query hooks `useCities()`, `useCategories()`, `useSearch(filters)`, `useBusiness(id)`, `useSlots(query | null)`, `useMyBookings(upcoming)`, `useCreateBooking()`, `useCancelBooking()`; query keys exported as `qk`. Mutations invalidate `qk.slots` and `qk.myBookings`. When any hook receives `auth_required`, `AuthProvider` drops the session and its status becomes `signedOut`.
- `useRequireAuth(): (returnTo: string) => boolean`: the returned function, when the status is not `ready`, navigates to `/(auth)/sign-in?returnTo=…` (or onboarding) and returns false. After onboarding the app replaces to `returnTo`, default `/`.
- `renderWithProviders(ui, opts?: { backend?: Backend; signedIn?: boolean; profile?: ProfilePatch; lang?: Lang })` — uses a demo backend with fixed `now` `2026-11-22T06:00:00Z` unless one is given.

Screens:
- **Sign-in:** one phone field (number pad, shown left-to-right, `+966` prefix shown), a "Send code" button, and a line saying demo mode is on when `backend.mode === 'demo'` (with the code `123456`). Invalid number → inline `invalid_phone` message and no call.
- **Verify:** six-digit code field with one-time-code autofill hints, "Confirm", and "Resend" enabled after 30 seconds. `bad_code` → inline message and the field is cleared.
- **Onboarding:** full name, gender (`Segmented`, no default), a required consent checkbox with a link to the privacy text screen (placeholder text keyed `legal.privacyDraft`; the lawyer-checked policy is a wave 1b item), then "Continue" → `updateProfile({ fullName, gender, consentedAt: now, locale: currentLang() })`.
- Browsing needs no account. The tabs are Home, My bookings, Profile; My bookings shows a sign-in prompt when signed out.

- [ ] **Step 1: Write the failing tests.**
```tsx
test('Arabic-Indic digits are accepted for the phone number', async () => {
  const backend = createDemoBackend(); const spy = jest.spyOn(backend, 'requestCode');
  renderWithProviders(<SignIn />, { backend });
  fireEvent.changeText(screen.getByLabelText(ar.auth.phone), '٠٥٠١٢٣٤٥٦٧');
  fireEvent.press(screen.getByText(ar.auth.sendCode));
  await waitFor(() => expect(spy).toHaveBeenCalledWith('+966501234567'));
});
test('a bad number is refused without calling the backend', …);   // '12345' → shows ar.errors.invalid_phone, requestCode not called
test('Arabic-Indic digits are accepted for the code', …);          // '١٢٣٤٥٦' → verifyCode('+966501234567', '123456')
test('a wrong code shows the message and clears the field', …);    // '000000' → ar.errors.bad_code, field value ''
test('onboarding cannot continue without name, gender and consent', …);  // button disabled until all three are set
test('onboarding saves the profile and marks the customer ready', …);    // updateProfile called with fullName 'سارة', gender 'female', consentedAt set
```
- [ ] **Step 2: Run `npm test -w apps/mobile`** — expected: fails.
- [ ] **Step 3: Implement the providers, hooks, screens and routes.**
- [ ] **Step 4: Run tests, typecheck and lint** — expected: pass.
- [ ] **Step 5: Commit** — `feat(mobile): providers, phone sign-in and onboarding`.

### Task 8: Discovery — home, search and filters

**Files:**
- Create: `apps/mobile/src/features/discovery/{Home,Search,Filters,BusinessCard,ServesBadge}.tsx` with tests, `src/state/browse.ts`, route `src/app/search.tsx`
- Modify: `src/app/(tabs)/index.tsx`

**Interfaces:**
- Consumes: `useCities`, `useCategories`, `useSearch`, `useAuth`, primitives, `formatSar`, `riyadhDay`.
- Produces: `useBrowse(): { cityId: string | null; gender: Gender | null; setCity(id): void; setGender(g): void }` (saved in AsyncStorage key `browse`; `gender` starts from the profile's gender when there is one); `BusinessCard` (`business: BusinessSummary`, `onPress`); `ServesBadge` (`serves: Serves`) with text "رجال" / "نساء" / "رجال ونساء" and never colour alone.

Screens:
- **Home:** a city picker (three cities, "all" allowed), a men/women `Segmented` bound to `useBrowse().gender`, the three categories as large cards (→ `/search?category=…`), and an "Available today" list from `useSearch({ cityId, gender, day: riyadhDay(now), limit: 10 })`. Without a gender chosen, that section asks the customer to pick men or women and makes no call (the database requires a gender with a day).
- **Search:** results as `BusinessCard`s, with a filter sheet: category, city, men / women, "female staff" switch, maximum price (digits only, Arabic-Indic accepted), and a day from `dayChips(now, 60)`. Picking a day with no gender set shows the men/women choice as required. "Load more" appends the next page of 20. Empty results → `EmptyState` with "clear filters".
- Each card shows the name in the current language (the Arabic name when the English one is empty), category, district, `ServesBadge`, "from {price}" with the VAT-inclusive label, and a "female staff" tag when `hasFemaleStaff`.

- [ ] **Step 1: Write the failing tests**: choosing "نساء" on Home calls `searchBusinesses` with `gender: 'female'` and `day: '2026-11-22'` and lists no men-only business; with no gender, the available-today section shows the prompt and `searchBusinesses` is not called with a `day`; in Search, typing `٢٠٠` as maximum price calls `searchBusinesses` with `maxPrice: 200`; "Load more" calls it with `offset: 20` and appends rather than replaces; a backend rejecting with `network` shows `ErrorState` and its retry calls again; a card for a business with `nameEn: ''` in English shows `nameAr`.
- [ ] **Step 2: Run tests** — expected: fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run tests, typecheck and lint** — expected: pass.
- [ ] **Step 5: Commit** — `feat(mobile): home, search and filters`.

### Task 9: Business page

**Files:**
- Create: `apps/mobile/src/features/business/{BusinessPage,ServiceList,StaffList,HoursTable}.tsx` with tests, route `src/app/business/[id].tsx`

**Interfaces:**
- Consumes: `useBusiness(id)`, `weeklyHours`, `formatSar`, `formatTime`, `ServesBadge`, `useBrowse`.
- Produces: navigation to `/book/[serviceId]?businessId=…`.

Content, top to bottom: name, category, district and city, `ServesBadge`; description; services; staff; hours; address, an "Open in maps" button when `lat` and `lng` are set (the device's maps app, through a maps URL), and a "Call" button when the business has a phone.
- **Services:** for a business serving both, a men's / women's `Segmented` (starting from `useBrowse().gender`), listing only that section's services. Each row: name, duration in minutes, price with "شامل الضريبة", a "same-gender staff" note when `sameGenderStaff`, and a "Book" button.
- **Staff:** name, title, and the photo only when `photoPath` is not null; otherwise initials. Staff of the section in view only.
- **Hours:** seven rows from `weeklyHours` over the `regular` shifts, today's row marked, "closed" for a day with no shifts, ranges that end after midnight shown as such; a note "يغلق للصلاة {n} دقيقة" when `closesForPrayer`, and a Ramadan-hours note when any shift has `schedule: 'ramadan'`.
- `not_found` → an `EmptyState` saying the business is no longer available, with a button back to Home.

- [ ] **Step 1: Write the failing tests**: for the demo spa with the women's section selected, no men's service or male staff member is on screen, and switching to men's shows them; a staff member with `photoPath: null` renders no image; the prayer note shows `٣٠` for `prayerMinutes: 30` and is absent when `closesForPrayer` is false; a day without shifts shows `ar.business.closed`; pressing "Book" on a service navigates to `/book/<that service id>`; an unknown id shows the not-available state.
- [ ] **Step 2: Run tests** — expected: fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run tests, typecheck and lint** — expected: pass.
- [ ] **Step 5: Commit** — `feat(mobile): business page`.

### Task 10: Booking flow

**Files:**
- Create: `apps/mobile/src/state/draft.ts`, `src/features/booking/{BookingFlow,StaffStep,TimeStep,PersonStep,ConfirmStep,Done}.tsx` with tests, route `src/app/book/[serviceId].tsx`

**Interfaces:**
- Consumes: `useBusiness`, `useSlots`, `useCreateBooking`, `useAuth`, `useRequireAuth`, `dayChips`, `groupSlots`, `formatTime`, `dualDate`, `isSlotGone`, `normalizeSaPhone`.
- Produces: `useDraft(serviceId)` — the in-progress choices `{ staffId: string | 'any'; day: string | null; slot: Slot | null; who: 'me' | 'guest'; guest: { name: string; gender: Gender | null; phone: string }; notes: string }`, kept in a module-level store keyed by service id so they survive the trip to sign-in and back; `clearDraft(serviceId)`.

One screen with four steps and a progress header; "back" goes to the previous step.
1. **Who** — "لي" / "لشخص آخر". For someone else: name (required, at most 80 characters), gender (required), phone (optional; when filled it must pass `normalizeSaPhone`). The person's gender is the profile's gender for "me". If it differs from the service's section gender, the step shows the `gender_section` message and cannot continue. A signed-out customer may go through this step choosing "me"; the gender check then happens after sign-in.
2. **Staff** — "أي موظف متاح" (default) or one of the staff who do this service.
3. **Time** — day chips from `dayChips(now, business.maxDaysAhead)`, each with "اليوم" / "غدًا" or the weekday, and the dual date of the selected day below. Slots from `useSlots({ serviceId, day, gender, staffId })`, grouped by `groupSlots` under headings (late night, morning, afternoon, evening), times by `formatTime`. No slots → `EmptyState` suggesting another day.
4. **Confirm** — business, service, person, staff (or "any"), dual date and time range, price with "شامل الضريبة", "الدفع عند النشاط", the cancellation rule ("إلغاء مجاني حتى {n} ساعة قبل الموعد"), an optional notes field (at most 500 characters, counter shown), and "تأكيد الحجز".

Confirm behaviour:
- Not `ready` → the `useRequireAuth` function with `'/book/<serviceId>?businessId=…&step=confirm'`; on return the draft is intact and the flow opens on Confirm.
- The button shows loading and ignores presses while the call runs.
- Success → `clearDraft`, replace with the Done view (summary plus "عرض حجوزاتي" → `/booking/<id>`).
- `isSlotGone(code)` → show the message, clear only `slot`, refetch slots, go to the Time step.
- `auth_required` → as the first bullet. `person_busy`, `booking_limit`, `gender_*`, `name_required`, `invalid_phone`, `too_long` → message on the Confirm step, nothing cleared. `network` → message with "retry"; before retrying, refetch `myBookings(true)` and, if a booking for this service and start now exists, treat it as success.

- [ ] **Step 1: Write the failing tests** (demo backend, signed in as a male customer unless stated):
```tsx
test('books a slot for myself', …);          // who: me → any staff → first chip → first slot → confirm; createBooking called once with { serviceId, start: slot.start }; Done view shown
test('a double tap creates one booking', …); // two presses on confirm in the same tick → createBooking called once
test('a taken slot sends me back to pick a time with my choices kept', …);
  // createBooking rejects AppError('staff_busy') → ar.errors.staff_busy visible, Time step shown, the day chip still selected, staff choice unchanged, slotsOnDate called again
test('an expired session returns me to confirm after sign-in', …);
  // createBooking rejects AppError('auth_required') → navigated to sign-in with returnTo; useDraft(serviceId) still holds day and slot
test('booking for a woman on a men\'s service is stopped at the first step', …);  // guest gender female → ar.errors.gender_section, continue disabled
test('a guest phone in Arabic-Indic digits is sent normalised', …);  // '٠٥٠١٢٣٤٥٦٧' → createBooking guest.phone '+966501234567'
test('a bad guest phone blocks the step', …);                       // '123' → ar.errors.invalid_phone
test('after a network error, an existing booking counts as success', …);
  // createBooking rejects 'network' but myBookings(true) then contains the booking → Done view, createBooking not called again
test('a signed-out customer reaches confirm and is sent to sign in', …);
test('day chips stop at the business limit', …);                    // maxDaysAhead: 2 → 3 chips
```
- [ ] **Step 2: Run tests** — expected: fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run tests, typecheck and lint** — expected: pass.
- [ ] **Step 5: Commit** — `feat(mobile): booking flow for self and guests`.

### Task 11: My bookings, cancel, profile

**Files:**
- Create: `apps/mobile/src/features/bookings/{MyBookings,BookingDetail,BookingRow,StatusBadge}.tsx`, `src/features/profile/Profile.tsx` with tests, route `src/app/booking/[id].tsx`
- Modify: `src/app/(tabs)/bookings.tsx`, `src/app/(tabs)/profile.tsx`

**Interfaces:**
- Consumes: `useMyBookings`, `useCancelBooking`, `useAuth`, `setLanguage`, `dualDate`, `formatTime`, `formatSar`.

Screens:
- **My bookings:** "القادمة" / "السابقة" `Segmented`; rows show business, service, person (when not for self: "لـ {name}"), dual date, time, `StatusBadge`; pull to refresh; each state has an `EmptyState`. Signed out → a sign-in prompt.
- **Booking detail** (found by id in the two lists): everything on the row plus staff name, price, notes, "Call the business" when it has a phone, and "Book again" (→ the business page). A confirmed booking that has not started shows "إلغاء الحجز". Pressing it opens a confirmation; when the start is less than `cancelFreeHours` away the confirmation carries the late-cancellation warning (`ar.bookings.lateCancelWarning`: the cancellation is recorded as late). Confirming calls `cancelBooking`; `too_late` and `invalid_transition` show their messages and refetch.
- **Profile:** name and gender (editable), phone (read only), language (Arabic / English → `setLanguage` and `updateProfile({ locale })`), date order (Hijri first / Gregorian first → `updateProfile({ hijriFirst })`), a "demo mode" label when `backend.mode === 'demo'`, and sign out. Signed out → a sign-in button and the language choice only.
- `StatusBadge` text for all six statuses in both languages, with an icon as well as colour.

- [ ] **Step 1: Write the failing tests**: an upcoming booking appears under "القادمة" and, once cancelled, under "السابقة" with the cancelled badge; a booking 1 hour away at a business with `cancelFreeHours: 2` shows the late warning in the dialog and one 3 hours away does not; a completed booking shows no cancel button; `cancelBooking` rejecting with `too_late` shows `ar.errors.too_late`; switching date order to Gregorian first calls `updateProfile({ hijriFirst: false })` and the row for `2026-11-22` then reads `٢٢ نوفمبر ٢٠٢٦ · ١٢ جمادى الآخرة ١٤٤٨ هـ`; switching language to English calls `setLanguage('en')` and `updateProfile({ locale: 'en' })`; signed out, the bookings tab shows the sign-in prompt and `myBookings` is not called.
- [ ] **Step 2: Run tests** — expected: fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run tests, typecheck and lint** — expected: pass.
- [ ] **Step 5: Commit** — `feat(mobile): my bookings, cancellation and profile`.

### Task 12: Walk-through on a simulator, Hermes date check, hand-over notes

**Files:**
- Create: `apps/mobile/README.md` (how to run in demo and live mode, the test numbers, the checks below)
- Modify: `docs/superpowers/plans/2026-11-21-plan1-followups.md`; `packages/core/src/hijri.ts` only if the Hermes check fails

**Interfaces:** none new.

- [ ] **Step 1: Hermes date check.** Add a development-only line on the Profile screen showing `dualDate('2026-11-22', 'ar', true)` and `dualDate('2026-11-22', 'en', false)`. Run the app in the iOS simulator and an Android emulator. Expected, exactly: `١٢ جمادى الآخرة ١٤٤٨ هـ · ٢٢ نوفمبر ٢٠٢٦` and `22 November 2026 · 12 Jumada II 1448 AH`. If either platform differs (wrong calendar, Gregorian shown twice, or a crash in `formatToParts`), stop and report: the fix is a table-based Umm al-Qura conversion in `@app/core` behind the same two functions, with the existing `hijri.test.ts` values kept, as its own commit. Remove the development line afterwards.
- [ ] **Step 2: Demo-mode walk-through** (no `.env.local`): in Arabic, right to left — home → women → spa → women's massage → book for me as a woman → confirm → my bookings → cancel. Then switch to English and repeat for a guest at the barber. Take a screenshot of each screen in both languages and check: no clipped or left-aligned Arabic text, no untranslated string, back arrows and chevrons mirrored, numbers and times readable.
- [ ] **Step 3: Live walk-through** (with `.env.local`): sign in as `+966500000102` with `123456`, complete onboarding as a man, find "[DEMO] Test Barber", book tomorrow at the first offered time, confirm it appears in My bookings, then cancel it. Confirm in the Supabase dashboard that the booking row is `cancelled_by_customer`. Set the simulator's time zone to New York and check that today's chip and the slot times are unchanged.
- [ ] **Step 4: Run everything** — `npm test` at the root, then `npx tsc --noEmit` and `npx expo lint` in `apps/mobile`. Expected: all pass.
- [ ] **Step 5: Update the follow-ups file.** Mark the "First deploy" section and the Plan 2 items done, each with the migration or task that closed it. Add under Plan 4: the two-connection race test for the booking lock (it needs a real Postgres with two connections; PGlite has one); a district filter for search; the lawyer-checked privacy text to replace `legal.privacyDraft`; and deleting the `[DEMO]` rows (ids starting `de300000`) and the test sign-in numbers from the live project before the pilot.
- [ ] **Step 6: Commit** — `docs(mobile): run guide and follow-ups from plan 2`.

---

## After this plan

Done means: `npm test` passes from a clean clone with no account; the app runs in Expo Go in demo mode with no configuration; and with `.env.local` it completes sign-in, search, booking and cancellation against the live project using a test number.

Not in this plan (by the spec's wave split or Plan 1's outline): business mode, walk-ins, and business photos and portfolios, which need Storage and the owner's editors (Plan 3); notifications, the admin panel, Maestro end-to-end tests, Sentry and account deletion (Plan 4); deposits, reviews, home visits and group bookings (wave 1b). Real SMS sign-in waits on the owner's commercial registration and SMS sender name (spec §13).
