# Plan 52 — A business's district and description in English too Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner decided (2026-12-05 check-in) to make a business's district and description bilingual.
- **Today:** in English the app shows them in Arabic, for example «حي الصفراء» on the search card, the business page and booking details, and «صالون حلاقة رجالي بخدمة سريعة وأسعار مناسبة.» on the business page.
- **The known follow-up:** "A business's district and description exist in one language only".
- **The fix:** add English versions that the business fills in, and show them in English when present, falling back to Arabic as names already do (`localName` in `src/lib/names.ts`).

**Architecture:**
- **Database.** Migration `0063_business_en_text.sql`:
  - Columns `businesses.district_en` and `businesses.description_en`, both `text not null default ''`.
  - Every function that returns `district` also returns `district_en`. Because their return types change, each is dropped and re-created from its latest definition, with the same grants.
  - The district filter's options carry both labels. Its matching key stays the Arabic district (`_district_key`).
  - The owner-edit guard (`0049_resubmit.sql`) does not lock either column, so owners can edit both.
- **App.**
  - Types and mappers carry `districtEn` / `descriptionEn`.
  - Customer screens show `localName(district, districtEn, lang)` and `localName(description, descriptionEn, lang)`.
  - The business settings form gets two optional English fields. Admin's business detail shows both languages.
  - The demo seed gets English text for its businesses, so the demo shows it.
- **Live database:** the migration is pushed only after the owner says yes at a check-in. Until then nothing calls the new columns on the live backend: see Task 2's gate.

**Tech Stack:** Supabase Postgres (PGlite DB tests in `supabase/tests`), Expo / React Native, React Query v5, Jest.

**Base:** branch `plan52-bilingual-district` from the latest branch in the stack (`plan51-language-switch-crash` if it exists, else `plan50-refresh-on-return`), so the follow-ups doc sections do not conflict.

## Global Constraints

- **Arabic first.** Arabic stays required where it is today. English is optional, and an empty English value shows the Arabic.
- **New copy** is limited to two field labels and their hints, in `ar.ts` and `en.ts`:
  - «الحي بالإنجليزية» / "District in English";
  - «الوصف بالإنجليزية» / "Description in English";
  - hint «اختياري. يظهر لمن يستخدم التطبيق بالإنجليزية.» / "Optional. Shown to people using the app in English."
- **Limits.** Use the same `maxLength` as the Arabic fields. No new database length limits, matching the Arabic columns.
- **Checks.** `npm test` (root: DB, core, functions, scripts and mobile), `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile` stay green. No new dependencies.
- **Live gate.** Until the migration is live, the live backend must not select or write the new columns. Use a capability flag: see Task 2. Do NOT push the migration. Do NOT run anything against the live project.

## Review Focus

1. **Every re-created function is its latest definition plus `district_en` only.**
   - Diff each against its last migration: `search_businesses` and `search_districts` in `0045_search_filters.sql`, `my_bookings` in `0043`, `my_venue_bookings` in `0042`, `admin_businesses` in `0041`, and any later redefinition.
   - Also find any other function whose body selects `b.district` or `description` and returns it.
   - Grants and `security definer` / `search_path` are restored exactly. The revokes from `public, anon` stay.
2. **The district filter.**
   - The chosen district still matches by the Arabic key, in both languages.
   - The English label shows when every business in the group with that key that has English text agrees. Otherwise use the most common English label (as the Arabic label does).
   - A district with no English label shows the Arabic.
3. **The fallback.** No screen shows an empty district or description when only the Arabic exists.
4. **The live gate.** With the flag off, the Supabase backend's selects and updates contain no `district_en` / `description_en`, and the settings form hides the English fields.
5. **Types.** `database.types.ts` is edited to match what `supabase gen types` would produce for the new columns and return types, so regenerating after the live push changes nothing.

---

### Task 1: Migration and DB tests

**Files:**
- Create: `supabase/migrations/0063_business_en_text.sql`.
- Tests: the PGlite suites in `supabase/tests/`. Find the ones covering search, `search_districts`, `my_bookings`, venue bookings and `admin_businesses`, and add to them. Or create `supabase/tests/business_en_text.test.mjs`, following the existing harness.
- Modify: `apps/mobile/src/data/supabase/database.types.ts` (by hand, matching the generator's shape).

- [ ] **Step 1: failing DB tests.**
  - `an owner can set district_en and description_en on an approved business` (the guard allows it).
  - `search_businesses returns district_en`.
  - `my_bookings and my_venue_bookings return district_en`.
  - `admin_businesses returns district_en`.
  - `search_districts returns the English label with the Arabic one`. Two businesses share a district key, one with English text: the option has both labels. A district with no English: `district_en` is ''.
  - `filtering by a district still matches by the Arabic key`.
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3: the migration.**
  - Add the two columns.
  - For each function, `drop function … (exact args)` and then `create function` from its latest body. Add `b.district_en` next to `b.district` in the select and `district_en text` next to `district text` in the return table.
  - `search_districts` returns `(district text, district_en text)`. Group as today by `_district_key(b.district)`, and pick the most common non-empty `district_en` in the group.
  - Re-issue the same `revoke` / `grant` lines.
- [ ] **Step 4:** `npm run test:db` is green, as is the rest of `npm test`.
- [ ] **Step 5:** update `database.types.ts`: the `businesses` Row, Insert and Update types, and each changed function's `Returns`.
- [ ] **Step 6:** commit `feat(db): businesses have an English district and description; functions return district_en` (`git commit --only -- <paths>`; `git add -N` new files first).

### Task 2: The app shows and edits them; follow-ups doc

**Files:**
- **Data:** `src/data/types.ts`, `bizTypes.ts`, `adminTypes.ts`, `backend.contract.ts`, `supabase/mappers.ts`, `supabase/bizMappers.ts`, `supabase/supabaseBackend.ts`, `supabase/venueRows.ts`, `supabase/admin.ts`.
- **Demo:** `data/demo/seed.ts`, `demoBackend.ts`, `biz.ts`, `admin.ts`.
- **Screens:** `features/discovery/BusinessCard.tsx`, `Filters.tsx`, `filterState.ts`, `features/business/BusinessPage.tsx`, the booking and venue booking detail screens, `features/booking/WhereStep.tsx`, `features/biz/hours/Settings.tsx`, `features/admin/AdminBusinessDetail.tsx`. Find every other place that renders `district` or `description` with `grep -rnE "\.district\b|\.description\b" apps/mobile/src`.
- **i18n:** `src/i18n/ar.ts`, `en.ts`.
- **Tests:** the matching test files, and `backend.contract.ts` cases.
- **Docs:** `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

**Live gate:**
- Add a constant `EN_TEXT_LIVE = false` in `src/data/supabase/` with a comment: set it to true in the commit that follows the live push.
- With it false, the Supabase backend:
  - does not select the new columns (`BUSINESS_COLS`, `SETTINGS_COLS`);
  - does not send them in updates;
  - maps `districtEn` / `descriptionEn` to `''`.
- Functions already return `district_en` once the migration is live, and mappers must accept rows with or without it (`r.district_en ?? ''`).
- Expose `backend.capabilities.enText: boolean`, true for demo and `EN_TEXT_LIVE` for Supabase. Or follow whatever capability pattern `backend.contract.ts` already has; grep for `capabilities`. The settings form shows the English fields only when it is true.

- [ ] **Step 1: failing tests.**
  - `in English, the search card and business page show the English district and description`. Demo business with English text, language `en`.
  - `in English with no English text, they show the Arabic`.
  - `in Arabic, the Arabic shows even when English exists`.
  - `the district filter shows English labels in English and filters by the Arabic key`.
  - `the settings form saves the English district and description` (demo backend), and `hides them when the backend cannot store them` (capability false).
  - `admin business detail shows both`.
  - `booking detail shows the English district in English`.
  - Supabase mapper tests: a row without `district_en` maps to `''`; a row with it maps through.
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3: implement.**
  - Types, then mappers, then the demo seed. Give the seed businesses English text, for example «حي الصفراء» → "Al Safra", and a short English description for each.
  - Then the screens, using `localName`.
  - The settings fields go right after the Arabic district and description fields, with the hint under each.
- [ ] **Step 4:** `npm test`, tsc and lint are all green.
- [ ] **Step 5: follow-ups doc.**
  - Strike "A business's district and description exist in one language only" with "Done in Plan 52 (live after the 0063 push)".
  - Add a section at the end, "## Plan 52 (2026-12-05): a business's district and description in English too". It has three parts: Built, Minors left, and "Needs the 0063 live push, then `EN_TEXT_LIVE = true` and regenerated types."
  - Minors, if true:
    - registration asks only for the Arabic district;
    - existing businesses show Arabic until their owner adds English;
    - the admin cannot edit a business's English text.
- [ ] **Step 6:** commit `feat(mobile): district and description in English where the business gives them; Plan 52 in the follow-ups doc` (`git commit --only -- <paths>`).
