# Plan 60 — The older pet, venue and size-price calls are checked when the app is built

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** At the 2026-12-11 check-in the owner chose "remaining follow-ups". #96 moved the calls added by 0067 to 0069 to the typed client. The calls written before the generated types had their tables still go through the untyped client `raw` in `apps/mobile/src/data/supabase/supabaseBackend.ts`:
- pets (0037): the `pets` table, its storage bucket, and `create_booking`'s `p_pet_id`;
- pet records (0039): `my_pet_records`, `save_pet_record`, `delete_pet_record`;
- venues (0041): the `sections`, `venue_sessions`, `venue_prices`, `venue_addons` and `venue_terms` reads, and `venue_availability`, `create_venue_booking`, `my_venue_bookings`, `set_venue_booking_status`;
- the business page's `services.size_prices` and `businesses.venue_type, amenities` reads, and the site-visit services read (`services.kind`).

The generated types (`database.types.ts`, regenerated from live) have all of these now. Moving them makes a renamed or dropped table, column or argument fail the build instead of failing for users.

**Architecture:**
- Every `raw.from(...)` and `raw.rpc(...)` above becomes `db.from(...)` / `db.rpc(...)` on the typed client (`db` and `raw` are the same object at runtime).
- **rpc arguments** say `satisfies Args<'fn'>` (the type alias #96 added), because the typed client infers a call's arguments and lets an unknown or misspelled key through. A null the generated types cannot express goes through `orNull` (`rpcArgs.ts`).
- **Insert and update values** say `satisfies TablesInsert<'pets'>` / `TablesUpdate<'pets'>` (exported by `database.types.ts`), for the same reason.
- **Rows** are still read as the hand-written row types (`PetRow`, `VenueSectionRow` and so on), which say which columns can be null. Keep `okPg` where it is used today: its error mapping (a check failure is `invalid`) differs from `ok`'s, and changing it would change what users see.
- **Storage** (`raw.storage.from('pets')`) is not typed by the database types; use `db.storage` so `raw` can go.
- When nothing uses `raw` any more, remove it and its `SupabaseClient` import if unused; update the comments that say these calls are untyped (`raw`'s, `okPg`'s, `venueRows.ts` line 8).

**Tech Stack:** Expo / React Native, supabase-js 2.119 (postgrest-js typed client), Jest.

**Base:** branch `typed-pet-venue-calls` from `main` (f303214, which has #94, #95 and #96).

## Global Constraints

- **Types only.** Every request must be byte-for-byte what it is today: the same table or function, select string, filters and their order, order/limit, body keys and their order and values, storage paths and options. No change to error handling (`ok` vs `okPg`), retries, or what is returned.
- **No database changes, no new dependencies.** Do not run anything against the live project; do not copy any `.env` file.
- **Checks:** `npm test` (root), `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile` stay green; `npm run -s scan:security` shows 0 findings.
- Out of scope: `biz.ts` (the business backend) and the three admin table reads in `admin.ts`.

## Review Focus

1. **Runtime equivalence.** Capture every request these methods make through a fake client on `main` and on the branch (every option: a pet with and without a photo, a booking with and without a pet, a venue with terms and without), and compare byte for byte.
2. **The checks bite.** For each moved call, a misspelled table, column (in `select`, `eq`, `order`), insert/update key or rpc argument fails `tsc`. List any that still compile, and say why if it cannot be helped (for example a select string built by concatenation is typed as `string`).
3. **Error mapping unchanged.** `okPg` stays wherever it was.
4. **Comments and the follow-ups doc** say exactly what is and is not checked.

---

### Task 1: Pets and pet records

**Files:** `apps/mobile/src/data/supabase/supabaseBackend.ts`; tests in `pets.test.ts`, `petRecords.test.ts`, `backend.test.ts` if needed.

- [ ] **Step 1:** Move the pets table calls (list, save insert/update, delete, photo update), the storage calls, `create_booking` with `p_pet_id`, and the three pet-record functions to `db`. Add `satisfies` on rpc arguments and insert/update values.
- [ ] **Step 2:** `npx tsc --noEmit -p apps/mobile` is clean. Plant one mistake per call (table name, a column in `eq`/`select`, an insert key, an rpc argument) and confirm each fails; restore.
- [ ] **Step 3:** The existing fake-client tests pass unchanged (they assert the requests). If a call has no test asserting its exact request, add one that asserts it (on `main` it must pass too: the request is unchanged).
- [ ] **Step 4:** Commit `refactor(mobile): pet and pet-record calls are checked when the app is built` (`git commit --only -- <paths>`).

### Task 2: Venues, size prices, venue type, site visits

**Files:** `supabaseBackend.ts`, `venueRows.ts` (comment), tests in `venues.test.ts`, `siteVisits.test.ts` if needed.

- [ ] **Step 1:** Move the five venue table reads, the venue terms read by id, the four venue functions, the size-prices and venue-type reads in `getBusiness`, and the site-visit services read to `db`, with `satisfies` on rpc arguments.
- [ ] **Step 2:** tsc clean; planted mistakes fail; restore.
- [ ] **Step 3:** Tests as in Task 1.
- [ ] **Step 4:** Commit `refactor(mobile): venue and business-page calls are checked when the app is built`.

### Task 3: Remove `raw`; comments; follow-ups doc

- [ ] **Step 1:** If nothing uses `raw`, remove it (and an unused `SupabaseClient` import). Update `okPg`'s comment (it is the reply helper whose check failures read as `invalid`) and `venueRows.ts`'s header comment.
- [ ] **Step 2:** Follow-ups doc: under "## After the live switch-on (2026-12-11)", add a struck item for this work, saying what is now checked and what stays untyped (`biz.ts`, the admin table reads), and anything planted that still compiles.
- [ ] **Step 3:** `npm test`, tsc, lint, `scan:security` green.
- [ ] **Step 4:** Commit `refactor(mobile): no untyped client left in the customer backend; Plan 60 in the follow-ups doc`.

## Live

No database step. The controller runs the live tests (`npm run test:live`) once before the PR; the implementer does not.
