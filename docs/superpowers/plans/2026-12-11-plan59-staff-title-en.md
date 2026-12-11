# Plan 59 — A team member's job title in English too Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner decided (2026-12-11 check-in) that a business can give each team member's job title in English too.
- **Today:** in English the app shows the title in the language the business typed it, for example «حلاق أول» under خالد العتيبي on the booking team step and the business page's team list. Seen while taking the English App Store pictures.
- **The fix:** add an optional English title that the business fills in, shown in English when present and falling back to the Arabic, as Plan 52 did for a business's district and description (`localName` in `src/lib/names.ts`).
- Staff names are people's names and stay as typed: only the title gets an English version.

**Architecture:**
- **Database.** Migration `0071_staff_title_en.sql`:
  - Column `staff.title_en text not null default ''`.
  - The view `staff_public` (latest definition in `0011_security_fix.sql`) is re-created with `s.title_en` appended as its **last** column. `create or replace view` only allows new columns at the end. Keep `with (security_barrier)`, the same columns in the same order, the same join and `where`. Grants survive `create or replace`; the test checks it.
  - Nothing else returns a staff title: grep confirms only `staff_public` (0010, 0011) selects `s.title`. Owners read and write `staff` directly (table grants from `0013_grants.sql` cover the new column), so no function changes.
  - `set lock_timeout = '5s'`, as recent migrations do.
- **App.**
  - Types and mappers carry `titleEn`.
  - The customer team step (`features/booking/StaffStep.tsx`), the business page's team list (`features/business/StaffList.tsx`) and the owner's team list (`features/biz/editors/Manage.tsx`) show `localName(title, titleEn, lang)`.
  - The staff editor (`features/biz/editors/StaffEditor.tsx`) gets an optional English title field right after the job title field, with the hint `bizSet.enTextHint` under it.
  - The demo seed gets English titles, so the demo shows them.
- **Live database:** the migration is pushed only after the owner says yes at a check-in. Until then nothing reads or writes `title_en` on the live backend: see Task 2's gate.

**Tech Stack:** Supabase Postgres (PGlite DB tests in `supabase/tests`), Expo / React Native, React Query v5, Jest.

**Base:** branch `plan59-staff-title-en` from `main` (fe81671, which has #91 and #92).

## Global Constraints

- **Arabic first.** The Arabic title stays as it is today (optional). The English title is optional. An empty English title shows the Arabic one, and an empty Arabic one with an English one shows nothing in Arabic and the English in English (`localName` already does both: check it).
- **New copy** is one field label, in `ar.ts` and `en.ts`, next to `bizEd.staffTitle`:
  - «المسمى الوظيفي بالإنجليزية (اختياري)» / "Job title in English (optional)".
  - The hint reuses `bizSet.enTextHint` («اختياري. يظهر لمن يستخدم التطبيق بالإنجليزية.» / "Optional. Shown to people using the app in English."). Do not copy it into a new key.
- **Limits.** The same `maxLength` as the Arabic title (`NAME_MAX`). No new database length limit, matching `title`.
- **Checks.** `npm test` (root: DB, core, functions, scripts and mobile), `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile` stay green. `npm run -s scan:security` shows 0 findings. No new dependencies.
- **Live gate.** Until the migration is live, the live backend must not select or write `title_en`. Use a capability flag: see Task 2. Do NOT push the migration. Do NOT run anything against the live project.

## Review Focus

1. **The view is 0011's plus `title_en` at the end, nothing else.** Same columns and order, `security_barrier`, the photo `case`, the join, `status = 'approved' and s.active`. Anonymous and signed-in users can still select from it; nobody can write to it.
2. **No other place returns a staff title.** Grep the migrations for `s.title`, `st.title` and `staff.title` and any function returning staff rows.
3. **The fallback.** No screen shows an empty title where only the Arabic exists, and Arabic always shows the Arabic.
4. **The live gate.** With the flag off, the Supabase backend's selects (`staff_public` in `supabaseBackend.ts`, `STAFF_COLS`) and its staff save contain no `title_en`, and the editor hides the English field.
5. **Types.** `database.types.ts` is edited to match what `supabase gen types` would produce for the new column (the `staff` Row, Insert and Update, and the `staff_public` Row), so regenerating after the live push changes nothing.

---

### Task 1: Migration and DB tests

**Files:**
- Create: `supabase/migrations/0071_staff_title_en.sql`.
- Create: `supabase/tests/65-staff-title-en.test.mjs`, following the harness of the other numbered suites (`helpers.mjs`, `fixture.mjs`).
- Modify: `apps/mobile/src/data/supabase/database.types.ts` (by hand, matching the generator's shape).

- [ ] **Step 1: failing DB tests.**
  - `an owner can set title_en on their own team member` (insert and update), and it reads back.
  - `another business's owner cannot set it` (the existing `staff_write` policy).
  - `staff_public returns title_en` for an active member of an approved business, as anonymous and as a signed-in user. `''` by default.
  - `staff_public still hides inactive members and unapproved businesses, and still hides a photo without consent`.
  - `staff_public's columns are 0011's in the same order, then title_en` (read them from `information_schema.columns` ordered by `ordinal_position`).
  - `nobody can write to staff_public` (the grants are unchanged).
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3: the migration.** A short header in the style of 0063, the column, then `create or replace view staff_public with (security_barrier) as …` copied from 0011 with `, s.title_en` appended.
- [ ] **Step 4:** `npm run -s test:db` is green, as is the rest of `npm test`.
- [ ] **Step 5:** update `database.types.ts`: `staff` Row (`title_en: string`), Insert and Update (`title_en?: string`), and `staff_public` Row (`title_en: string | null`, as the generator types view columns).
- [ ] **Step 6:** commit `feat(db): team members have an English job title; staff_public returns it (0071)` (`git commit --only -- <paths>`; `git add -N` new files first).

### Task 2: The app shows and edits it; follow-ups doc

**Files:**
- **Data:** `src/data/types.ts` (`PublicStaff`), `bizTypes.ts` (`BizStaff`, `StaffInput`), `backend.ts` (capabilities), `backend.contract.ts`, `supabase/mappers.ts`, `supabase/bizMappers.ts`, `supabase/biz.ts`, `supabase/supabaseBackend.ts`.
- **Gate:** create `src/data/supabase/staffTitleEn.ts`, in the shape of `enText.ts`.
- **Demo:** `data/demo/seed.ts`, `bizSample.ts`, `demoBackend.ts`, `demo/biz.ts`.
- **Screens:** `features/booking/StaffStep.tsx`, `features/business/StaffList.tsx`, `features/biz/editors/Manage.tsx`, `features/biz/editors/StaffEditor.tsx`. Find every other place that renders a staff title with `grep -rnE "\.title\b" apps/mobile/src/features` and keep the ones that are a team member's.
- **i18n:** `src/i18n/ar.ts`, `en.ts`.
- **Tests:** the matching test files, and `backend.contract.ts` cases.
- **Docs:** `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

**Live gate:**
- Add `export const STAFF_TITLE_EN_LIVE = false;` in `src/data/supabase/staffTitleEn.ts`, with a comment like `enText.ts`'s: set it to true in the commit that follows the live push of 0071.
- `createSupabaseBackend`'s `opts` gets `staffTitleEn?: boolean`, defaulting to the constant, like the other five.
- With it false, the Supabase backend:
  - does not select `title_en` from `staff_public` or in `STAFF_COLS`;
  - does not send `title_en` when saving a team member;
  - maps `titleEn` to `''`.
- Mappers accept rows with or without it (`r.title_en ?? ''`).
- Add `staffTitleEn` to `backend.capabilities`: true for demo, the constant for Supabase. The editor shows the English field only when it is true.

- [ ] **Step 1: failing tests.**
  - `in English, the team step and the business page show the English title`. Demo team member with an English title, language `en`.
  - `in English with no English title, they show the Arabic`.
  - `in Arabic, the Arabic shows even when English exists`.
  - `the staff editor saves the English title` (demo backend), and `hides it when the backend cannot store it` (capability false).
  - `the owner's team list shows the title in the app's language`.
  - Supabase tests: with the gate off, the selects and the save carry no `title_en`; with it on (`{ staffTitleEn: true }`), they do; a row without `title_en` maps to `''`.
  - The capability: true in demo; for Supabase, the constant by default and the option when given.
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3: implement.**
  - Types, then mappers, then the demo seed. English titles for the seed: «حلاق أول» → "Senior barber", «حلاق» → "Barber", «أخصائي مساج» / «أخصائية مساج» → "Massage therapist", «خبيرة مكياج» → "Makeup artist", «طبيب بيطري» → "Veterinarian", «مختص تجميل حيوانات» → "Pet groomer", «مشرف القاعة» → "Hall supervisor". Same for `bizSample.ts`.
  - Then the screens, using `localName`.
- [ ] **Step 4:** `npm test`, tsc and lint are all green; `npm run -s scan:security` shows 0 findings.
- [ ] **Step 5: follow-ups doc.** Add a section at the end, "## Plan 59 (2026-12-11): a team member's job title in English too". It has three parts: Built, Minors left, and "Needs the 0071 live push (with the owner's yes), then `STAFF_TITLE_EN_LIVE = true` and regenerated types."
  - Minors, if true:
    - existing team members show the Arabic title until their owner adds English;
    - the admin cannot see or edit a team member's English title;
    - a staff member's own staff-mode screens (if they show their title) are unchanged.
- [ ] **Step 6:** commit `feat(mobile): a team member's job title in English where the business gives it; Plan 59 in the follow-ups doc` (`git commit --only -- <paths>`).

## Live

0071 is pushed live only with the owner's yes. Then, in one PR: `STAFF_TITLE_EN_LIVE = true`, the types regenerated from live, and the live contract test passes `{ staffTitleEn: true }` where it lists the other capabilities.
