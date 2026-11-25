# Plan 26 — The admin sees a resubmission and its earlier reason; names checked on the server Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two follow-ups left by Plan 25, both confirmed in the code on 2026-11-25:
1. **The admin cannot tell a resubmitted business from a first sign-up, and the earlier reason is lost.**
   - `resubmit_business` (in `0049_resubmit.sql`) clears `status_note`.
   - The admin list (`AdminHome.tsx`) and the detail screen (`AdminBusinessDetail.tsx`) show nothing that marks a resubmission.
   - `status_changed_at` is null for a first sign-up (the guard sets null on insert) and set on resubmission. `admin_businesses` already returns it, but the app does not use it.
2. **No Arabic-name check on the server.** The app checks the name, which must be non-empty and at most `NAME_MAX` = 80 (`lib/names.ts`). Neither `_guard_business` nor sign-up checks it on the server.

**Architecture:**
- One migration, `0050_resubmit_context.sql`, makes two changes:
  - It redefines `resubmit_business` to keep the rejection note.
  - It redefines `_guard_business`, copied from its latest text in 0049. The resubmit branch now requires the note to be unchanged instead of empty, and a name check is added.
- The app marks a pending business that has a `statusChangedAt` as resubmitted and labels its note as the earlier reason.

**Tech Stack:** Supabase Postgres (PGlite tests), Expo / React Native, Jest.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §2 (verification), the admin panel. Follow-ups doc, Plan 25 "minors left".

## Builder's calls

- **`resubmit_business`.** The only change is that it no longer clears `status_note`. It still sets `pending` and `status_changed_at = now()`.
- **`_guard_business`.**
  - **Resubmit bypass.** The resubmit bypass requires `new.status_note is not distinct from old.status_note` in place of `new.status_note = ''`. Everything else stays: rejected → pending, the setting must equal the row id, and owner and serves are unchanged.
  - **New name check.** It runs on insert, or when `name_ar` changes, for every writer (admins included):
    - `btrim(name_ar)` empty → `APP:name_required`;
    - `char_length(btrim(name_ar)) > 80` → `APP:too_long`;
    - the stored value is trimmed.
  - Nothing else changes. Copy the guard from 0049 and confirm by grep that it is the latest.
- **Admin approval or a new rejection.** Check how admin decisions set `status_note` (`0026_admin.sql`, or the latest admin status function; grep). If approving keeps the old note, approval must clear it, so an approved business never carries a stale reason. If that needs a change, make it in this migration by copying that function. If approval already clears or replaces the note, change nothing and record that.
- **App, admin side.**
  - `AdminBusiness` gains `statusChangedAt: string | null`, if it is not mapped yet.
  - A business is resubmitted when `status === 'pending' && statusChangedAt !== null`.
  - The admin list row and the detail screen show the tag «أُعيد إرساله للمراجعة» / "Resubmitted for review".
  - The note's label for a pending business reads «السبب السابق» / "Earlier reason". For rejected and suspended businesses the label stays `admin.noteLabel`.
  - The admin home row prefixes the note the same way.
- **App, owner side.** No change. The pending banner already hides the note.
- **Demo.** The demo resubmit keeps the note and sets `statusChangedAt`. The demo admin data maps it. The demo's update and registration paths apply the same name rules: they may already check; mirror the server.

## Global Constraints

- Arabic first, both languages.
- Every existing test stays green (`npm test` at the repo root). tsc and lint are clean in `apps/mobile`.
- Hardening: fixed `search_path`; grants re-applied as the latest migration did; the guard is copied with only the stated changes.
- No live change without the owner's yes.

## Review Focus

1. **An owner submits a whitespace-only name, or one of 81 characters, through Settings or sign-up:** `name_required` / `too_long` from the server (Task 1 test).
2. **Rejected again after a resubmission:** the new reason replaces the earlier one, and the owner's banner shows the new one (Task 1 test on the note).
3. **An approved business with an old note:** it must not show «السبب السابق», because the tag is only for pending (Task 2 test).

---

### Task 1: Database — `0050_resubmit_context.sql`

**Files:**
- Create `supabase/migrations/0050_resubmit_context.sql`.
- Test in `supabase/tests/46-resubmit-context.test.mjs`. Reuse the setup of `45-resubmit.test.mjs`.

- [ ] Tests:
  - After a resubmit, the business is `pending`, keeps the rejection note, and has `status_changed_at` set.
  - A new rejection replaces the note.
  - Approval leaves no stale note, whether approval clears it already or the migration makes it.
  - The owner's direct status update is still `forbidden`.
  - A resubmit that also changes the note is impossible through the bypass, so direct updates of the note stay `forbidden`.
  - An insert or update with a name of `'   '` raises `name_required`; one of 81 characters raises `too_long`; `'  صالون  '` is stored as `'صالون'`.
  - Existing tests in 45 that assert the note is cleared must be updated to the new rule. Record which ones changed.
- [ ] Write the migration.
- [ ] Run `node --test supabase/tests/46-resubmit-context.test.mjs supabase/tests/45-resubmit.test.mjs`, then `npm run test:db`.
- [ ] Commit `feat(db): a resubmitted business keeps its earlier reason; names checked on the server`.

### Task 2: App — the admin sees resubmissions; docs

**Files:**
- `apps/mobile/src/data/adminTypes.ts`;
- the admin mappers (live and demo);
- `features/admin/AdminHome.tsx`;
- `features/admin/AdminBusinessDetail.tsx`;
- i18n;
- the demo biz resubmit;
- tests next to each;
- `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

- [ ] Tests:
  - The admin home row of a resubmitted demo registration shows «أُعيد إرساله للمراجعة» and «السبب السابق: …».
  - A first sign-up shows neither.
  - A rejected business shows its reason with today's label.
  - The detail screen shows the same tag and label.
  - An approved business with a note shows no tag.
  - The demo resubmit keeps the note.
- [ ] Implement.
- [ ] Follow-ups doc:
  - Cross out the Plan 25 minors "the admin sees neither that a pending business was resubmitted nor its previous reason" and "no Arabic-name check on the live write path".
  - Add a Plan 26 section that ends "Not live yet: push 0050 (owner's yes)."
- [ ] Run the suite, tsc and lint.
- [ ] Commit `feat(mobile): the admin sees a resubmission and its earlier reason`.

### Task 3: Live (owner's yes)

- [ ] Push 0050, regenerate the types, and run the live tests.
