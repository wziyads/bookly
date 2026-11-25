# Plan 30 — Admins hear about a business waiting for review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the Plan 25 minor "no push is sent on resubmission (the admin sees the business in the waiting list again)". The same gap exists for a brand-new registration: today an admin learns that a business is waiting only by opening the app.

**Architecture:**
- One migration, `0053_admin_review_push.sql`:
  - A new notification kind, `business_pending`.
  - A trigger that queues one push per admin when a business enters `pending`, either on insert or when moving rejected → pending through `resubmit_business`.
  - A `_notif_text` branch. The title is «منشأة بانتظار المراجعة» / "A business is waiting for review". The body names the business, and a resubmission says so. The tap opens `/admin/business/<id>`.
- The app's push tap must open the admin screen without entering business mode.

**Tech Stack:** Supabase Postgres (PGlite tests), pg_cron dispatch (unchanged), Expo Notifications, Jest.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` admin (Plan 4/4a) and notifications (Plan 4b).

## Builder's calls

- **Kind.** `alter type notification_kind add value if not exists 'business_pending';`, as 0031 and 0039 did.
  - An enum value added in a transaction can't be used in that same transaction. Read how 0031 and 0039 dealt with this, since both added a value and used it in the same migration file, and follow the same pattern. If they split it, split it too.
- **Who.** Every profile with `is_admin = true`, excluding the business's own owner in the odd case that an admin registers a business. Read the admin check, `is_admin()` and `profiles.is_admin` in 0026, to be sure of the column. Channel `push` only; there is no SMS for this.
- **When.** Business status becomes `pending`:
  - **New business:** `after insert` when `new.status = 'pending'`.
  - **Resubmission:** `after update of status` when `old.status is distinct from 'pending' and new.status = 'pending'`.
  - **Implementation:** a new trigger function `_notify_business_pending`, with the same "never undo the write" `exception when others then raise warning … return new` guard as `_notify_business_status` (0027 ~145-159). The existing `notify_business_status` trigger is left alone; it only handles approved, rejected and suspended.
  - Queue through `_queue(...)`, the existing helper. Pass `business_id = new.id` and `data = jsonb_build_object('resubmitted', old.status = 'rejected')`. Insert has no `old`, so `resubmitted` is false there.
  - **De-dup:** a registration queues nothing when the same owner already had a registration push (`resubmitted` false) in the last 10 minutes, so a burst of sign-ups from one account pushes the admins once. Resubmissions are not throttled (each needs an admin's rejection first) and do not count toward the throttle.
- **Text.** In the latest `_notif_text` (redefined in `0046_review_window.sql`; grep to confirm nothing later), add a branch for `business_pending`. Copy the function with only that branch added.
  - Title: ar «منشأة بانتظار المراجعة»; en "A business is waiting for review".
  - Body, new: ar «سُجّلت منشأة {biz} وتنتظر قرارك.»; en "{biz} registered and is waiting for your decision."
  - Body, resubmitted: ar «أعادت منشأة {biz} إرسال بياناتها للمراجعة.»; en "{biz} resubmitted its details for review."
  - `{biz}`: use the business's locked Arabic name, the same way the other business messages name it. Read how `biz` is computed there; Plan 18 decided no business-written text goes into SMS, but this is a push to an admin, so the name is fine. Follow the existing `biz` variable.
  - `open`: `/admin/business/<id>`.
- **No business mode.** The app's tap handler (`apps/mobile/src/state/PushProvider.tsx`) enters business mode whenever the push data carries `business`.
  - Find where the dispatcher builds push `data`: `supabase/functions` (notify-dispatch / _shared) and/or SQL.
  - Make sure a `business_pending` push carries no `business` key, so the tap goes straight to `/admin/business/<id>`.
  - Prefer the narrowest change: a kind check where `business` is added.
  - If the dispatcher is an edge function, the change ships with a function deploy. Say so; it is an owner step like a migration push.
- **App.** Nothing new to render: the admin detail route exists (`src/app/admin/business/[id].tsx`).
  - Check that a non-admin who somehow taps such a push lands safely. The admin layout should already redirect, so verify it.
  - The demo has no push; nothing to mirror.

## Global Constraints

- Arabic first, both languages.
- Every existing test stays green (`npm test` at the repo root, including `test:functions`); tsc and lint stay clean in `apps/mobile`.
- Hardening: fixed `search_path`; `security definer` trigger function like its sibling; grants/revokes like 0027; `_notif_text` copied with only the new branch.
- No live change without the owner's yes: migration push, and the edge function deploy if one is needed.

## Review Focus

1. Register a business → one `business_pending` notification per admin, none for non-admins, `resubmitted` false.
2. Reject → resubmit → one more per admin with `resubmitted` true. Approve, suspend and reinstate (suspended → approved) queue none of this kind.
3. A failing queue never blocks registration or resubmission.
4. The tap opens `/admin/business/<id>` without entering business mode.

---

### Task 1: Database (+ dispatcher if needed)

**Files:** `supabase/migrations/0053_admin_review_push.sql`; test `supabase/tests/49-admin-review-push.test.mjs` (reuse the registration and admin setup from the 48 test and the notifications tests: `grep -l _notif_text supabase/tests`); `supabase/functions/...` only if the `business` key is added there (+ its test under `test:functions`).

- [ ] **Step 1: failing tests.**
  - The Review Focus 1–3 cases.
  - `_notif_text` for both bodies, ar and en, and `open`.
  - The push payload for `business_pending` has no `business` key, tested wherever it is built.
- [ ] **Step 2:** run, see them fail.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** the new file, then `npm run test:db` and `npm run test:functions`; all green.
- [ ] **Step 5:** commit `feat(db): admins get a push when a business waits for review`.

### Task 2: App check + follow-ups doc

**Files:** `apps/mobile/src/state/PushProvider.tsx` (+ test) only if Task 1 could not keep `business` out of the payload; the admin layout guard test; `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

- [ ] **Step 1:** a test that a tapped push with `open: '/admin/business/<id>'` and no `business` routes there without calling `enterBusiness`, and a test that a non-admin landing on an admin route is sent away (if not already covered).
- [ ] **Step 2:** run them, then implement only what fails.
- [ ] **Step 3:** app suite, tsc and lint green.
- [ ] **Step 4:** follow-ups doc:
  - Plan 30 section: Built / Minors left / "Not live yet: push 0053 (owner's yes)" (plus a function deploy if any).
  - Strike Plan 25's "no push is sent on resubmission…" with "Done in Plan 30".
- [ ] **Step 5:** commit `docs: Plan 30 in the follow-ups` (and `fix(mobile): …` if code changed).
