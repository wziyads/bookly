# Plan 53 — Close signed-in-only functions to visitors Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On 2026-12-06 the owner sent a "3 rules before production" checklist, and the security check against it found this.
- **Advisor findings:** Supabase's security advisor lists 72 `SECURITY DEFINER` functions that the `anon` role (a visitor who is not signed in) may execute.
- **Today it is safe.** Every function that writes data or shows private data checks `auth.uid()`, or calls a guard that does (`_venue_for_owner`, `_guard_business`, `is_admin()`), and raises for a visitor. This was checked on the live database on 2026-12-06.
- **The extra layer this plan adds:** functions meant only for signed-in users are closed to `anon` at the door. A visitor gets `permission denied` before the function runs. A mistake inside one function then cannot expose anything to visitors.

**Architecture:**
- **Migration `0064_signed_in_only.sql`:** `revoke execute on function <name>(<args>) from anon;` for each function in the "close" list below. Copy the argument lists exactly from each function's latest definition. Nothing else changes: same bodies, same `authenticated` grants.
- **DB test `supabase/tests/40-function-grants.test.mjs`:** an exact matrix of which public functions `anon` and `authenticated` may execute, like the table matrix in `11-grants.test.mjs`. A new function that is not in the matrix fails the test, so later migrations must decide its grants on purpose.
- **App:** no change expected. Task 2 checks that the app never calls a closed function without a session.

**Tech Stack:** Supabase Postgres (PGlite DB tests in `supabase/tests`), Expo / React Native, Jest.

**Base:** branch `plan53-signed-in-only` from `origin/main`.

## The lists

**Keep open to visitors (`anon`).**
- **Browsing:** `search_businesses`, `search_districts`, `available_slots`, `slots_on_date`, `next_free_slots`, `group_slots`, `venue_availability`, `business_reviews`, `review_summaries`.
- **Helpers used inside row-level-security or storage policies that a visitor's query can reach:** `is_admin`, `is_business_owner`, `is_business_staff`, `is_business_visible`, `staff_business_id`, `photo_readable`, `photo_insertable`, `photo_writable`, `pet_photo_writable`. A policy evaluated for `anon` needs `EXECUTE` on every function it calls, so closing these would break public reads.
  - Close a helper only if you prove that no policy reachable by `anon` calls it. If in doubt, keep it.

**Close to visitors.** Each needs a signed-in user and already raises without one.
- **Changed while building:** `unregister_push_token` (listed under Customer below) stays OPEN to visitors. A session that expired before sign-out must still let the device remove its own token (0027). So 53 functions are closed, not 54.
- **Admin:** `admin_businesses`, `admin_reviews`, `admin_save_category`, `admin_save_city`, `admin_set_business_status`, `admin_set_period`, `admin_set_review_hidden`.
- **Customer:** `create_booking`, `create_group_booking`, `create_venue_booking`, `delete_my_account`, `my_bookings`, `my_venue_bookings`, `my_packages`, `my_pet_records`, `save_pet_record`, `delete_pet_record`, `my_reviewable_bookings`, `submit_review`, `register_push_token`, `unregister_push_token`, `set_my_photo_visible`.
- **Staff:** `my_staff_invites`, `answer_staff_invite`, `leave_staff`.
- **Business owner:** `my_businesses`, `resubmit_business`, `business_bookings`, `business_venue_bookings`, `business_clients`, `business_packages`, `client_history`, `client_venue_history`, `clinic_pet_records`, `save_clinic_record`, `close_package`, `save_package`, `create_walk_in`, `set_booking_status`, `set_venue_booking_status`, `set_client_note`, `set_service_staff`, `set_staff_services`, `set_staff_shifts`, `owner_reviews`, `reply_to_review`, `publish_venue_terms`, `save_venue_addon`, `save_venue_override`, `delete_venue_override`, `save_venue_prices`, `save_venue_section`, `save_venue_session`, `set_site_visits`.

Internal functions (names starting with `_`, the cron and notification workers) are already closed to both roles. Keep them closed.

## Global Constraints

- **Checks:** `npm test` (root: DB, core, functions, scripts and mobile), `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile` stay green. No new dependencies.
- **Error wording:** existing DB tests that call a closed function as `anon` and expect its own error (for example `not_authenticated`) now get `permission denied`. Update those tests to accept the new error and keep what they check.
- **Live:** do NOT push the migration. Do NOT run anything against the live project. Pushing needs the owner's yes.
- **Keep the existing grants:** `authenticated` keeps `EXECUTE` on everything it has today.

## Task 1 — Migration and DB tests

- [ ] Write `40-function-grants.test.mjs` first. Its matrix is today's state, with `anon` removed from the "close" list. Run it and see it fail on the "close" functions.
- [ ] Write `0064_signed_in_only.sql` with the revokes, and add a header comment saying why (this plan).
- [ ] Add one behaviour test: as `anon`, `my_bookings` and `admin_businesses` are refused with `permission denied`; as a signed-in customer `my_bookings` still works.
- [ ] Fix the existing tests that expected a function's own error for `anon` (see Global Constraints).
- [ ] `npm run test:db` passes. Commit.

## Task 2 — Confirm the app never calls a closed function without a session

- [ ] In `apps/mobile/src/data/supabase/`, find every `.rpc('<name>'` for a closed function. Confirm each call runs only with a session: a screen behind sign-in, or a guard such as `if (!session)`.
- [ ] Look closely at these:
  - **Sign out:** is `unregister_push_token` called before the session ends? It must be.
  - **App start:** is anything (`my_businesses`, `my_staff_invites`) called before the session is restored?
  - **Account deletion.**
- [ ] In `apps/mobile/scripts/` (the `test:live` and `smoke:live` checks), confirm no check expects a closed function's own error for a visitor. If one does, update it to accept `permission denied`.
- [ ] Fix an app call only if it truly runs without a session, and add a test for that fix. Otherwise there is no app change.
- [ ] Add a "Plan 53" section to `docs/superpowers/plans/2026-11-21-plan1-followups.md` listing what was built. Add these minors:
  - **`staff_public` view:** the advisor flags it as `SECURITY DEFINER`. That is deliberate: it is the public face of `staff`, showing only name, title, gender and an allowed photo, for approved businesses and active staff.
  - **Extensions in public:** `btree_gist` and `pg_net` are installed in the `public` schema (advisor warning). Moving them means dropping and re-creating them, which is low value for the risk.
  - **Leaked-password protection** (advisor warning) does not apply: sign-in is by phone code only.
- [ ] Commit.

## Review Focus

1. **The revoke list matches the "close" list exactly.** Each argument list matches the function's latest definition, so no revoke silently targets an old overload.
2. **No public read breaks.** A visitor can still search, view a business, its staff, photos, reviews and free times. Run the DB tests that read as `anon` (`09-search`, `21-photos`, `23-discovery`, `28-reviews`, `38-venues`).
3. **Every app call to a closed function has a session.**
4. **The matrix test catches a new function with no decided grants.**
