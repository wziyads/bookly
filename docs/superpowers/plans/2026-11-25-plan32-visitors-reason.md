# Plan 32 — Site visitors tagged «زائر» in Clients; the admin's reason is for the owner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build two owner decisions made at the 2026-11-25 check-in. They are recorded in the follow-ups doc's Plan 31 section.

1. **Site visitors stay in a venue's Clients tab, tagged «زائر».** This was a Plan 19 minor: "visitors count as clients in the Clients tab".
2. **Linked staff see that the business is rejected or suspended, but not the admin's reason**, which is meant for the owner. This was a Plan 4a minor: "linked staff see the reason".

**Architecture:**
- **One migration, `0054_visitors_reason.sql`:**
  - `business_clients` (latest `0037_pets.sql`) returns a new `visitor boolean` column. It is true when every booking that counts for this client at this business is a site visit. A change to the return type means the function must be dropped and created again.
  - `my_businesses` (latest `0026_admin.sql`) returns `status_note = ''` on staff rows.
  - Check every other path a linked staff member could use to read `businesses.status_note`, and close it.
- **App:**
  - Client rows show a «زائر» badge.
  - `StatusBanner` hides the reason from anyone who is not the owner. This is defence in depth: the server already sends it empty.

**Tech Stack:** Supabase Postgres (PGlite tests), Expo / React Native, React Query, Jest.

## Builder's calls

- **`visitor`.** Compute it in the existing `g` CTE as `bool_and(s.kind = 'site_visit')` over the same rows that are already counted.
  - That needs a join to `services s on s.id = k.service_id`. Read how 0043 identifies site-visit services (`services.kind = 'site_visit'`).
  - Keep every existing column, filter and order exactly as they are, and add `visitor` as the last output column.
  - Drop and recreate the function. Re-apply the grants exactly as the latest migration did; read `0037`, and check `0010`'s grant loop and anything later.
  - Nothing else may change.
  - **`client_history`:** if the clients detail screen reads a per-client header from another function, decide whether it needs `visitor` too. Only add it if the screen would otherwise not know. Say what you found.
- **Search.** Not affected. A visitor whose only bookings are site visits also gets `visits` as the count of completed visits. That is fine; no change.
- **`my_businesses`.** Use `''::text` for the staff branch's note. Copy the function from 0026 with only that change. The return type is unchanged, so `create or replace` works.
- **Other read paths for `status_note`.** Find out whether a linked staff member can select `businesses.status_note` directly, through RLS and column privileges (read the business policies in 0038 and any column grants), or through any other RPC (grep for `status_note` across the migrations).
  - If staff can read it, close that path in the narrowest way that doesn't break owners or admins, for example a column-level revoke plus an owner-and-admin RPC, or a view. If closing it needs a wider change, stop and report back before building it.
  - At minimum, the RPC the app uses must not send it to staff.
- **App: Clients.**
  - Map `visitor` in the business backend mapper. A live read made before 0054 lacks the column, so map a missing value to `false`.
  - In the clients list row, show a small «زائر» / "Visitor" badge, using the existing `Badge` style (see how other badges look).
  - The demo computes `visitor` the same way from its bookings: every counted booking at that business is a site visit.
  - Keys: ar `bizClients.visitor` «زائر», en "Visitor". Use the existing namespace of the clients screen.
- **App: banner.** `features/biz/StatusBanner.tsx` shows `biz.reason` only when `isOwner`. The demo's `my_businesses` equivalent also sends an empty note to staff.

## Global Constraints

- Arabic first, both languages, with i18n parity.
- Every existing test stays green: `npm test` at the repo root, with tsc and lint clean.
- Hardening: fixed `search_path`; grants re-applied exactly; each function copied from its latest definition with only the stated change.
- No live change without the owner's yes. Old builds must keep working against 0054: an extra output column is ignored by the old mapper. Verify this.

## Review Focus

1. A venue client with only site visits gets `visitor = true`. A client with any ordinary booking at that business gets `false`.
2. A staff member never receives the reason, whether from `my_businesses`, a direct table read, or the app banner. The owner and admins still do.
3. An old build reading `business_clients` after 0054 still works.

---

### Task 1: Database — `0054_visitors_reason.sql`

**Files:** `supabase/migrations/0054_visitors_reason.sql`; tests in `supabase/tests/50-visitors-reason.test.mjs`. Reuse the venue and site-visit setup from `43-visit-conflicts.test.mjs` or `47-visit-attention.test.mjs`, and the clients setup (`grep -l business_clients supabase/tests`).

- [ ] **Step 1: failing tests.**
  - Review Focus 1 and 2 on the server.
  - The grants and the single overload of `business_clients`, with its new column list.
  - `my_businesses` returns the owner's note to the owner and `''` to staff.
  - Any direct read path found is closed for staff and still open for the owner and admins.
- [ ] **Step 2:** run the tests and see them fail.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** run the new file, then `npm run test:db`; all green.
- [ ] **Step 5:** commit `feat(db): clients know a site visitor; staff never receive the admin's reason`.

### Task 2: App — «زائر» badge, owner-only reason, demo parity, follow-ups doc

**Files:** the business backend mapper for clients (find `business_clients` in `apps/mobile/src/data/supabase/`), `bizTypes`, the demo clients function, the clients list row component, `features/biz/StatusBanner.tsx`, i18n ar/en, tests next to each, and `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

- [ ] **Step 1: failing tests.**
  - The mapper: `visitor` is read, and a missing value gives `false`.
  - The demo: a visitor-only client is `true`, a mixed client is `false`.
  - The row shows the badge only for visitors.
  - The banner: a staff member sees the headline without the reason, and the owner sees both.
- [ ] **Step 2:** run the tests and see them fail.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** the app suite, tsc and lint all green.
- [ ] **Step 5: follow-ups doc.**
  - Add a Plan 32 section (Built / Minors left / "Not live yet: push 0054 (owner's yes); regenerate types").
  - Strike Plan 19's "visitors count as clients in the Clients tab" and Plan 4a's "linked staff see the reason" with `~~…~~ Done in Plan 32`.
  - In the Plan 31 section's owner-decisions paragraph, change "(to build)" to "(built in Plan 32)".
- [ ] **Step 6:** commit `feat(mobile): site visitors tagged «زائر» in Clients; the reason banner is the owner's`.
