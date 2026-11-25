# Plan 33 — Hall customers appear in a venue's Clients Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner decided this at the 2026-11-25 check-in ("list hall customers"). Today a venue's Clients tab reads only `bookings`, where a venue holds nothing but site visits. Customers who booked the hall itself (`venue_bookings`, 0041) never appear. A visitor who went on to book the hall is still tagged «زائر». This was recorded in the follow-ups doc under Plan 32's "Minors left".

**Architecture:**
- One migration, `0055_hall_clients.sql`:
  - `business_clients` (latest `0054`) counts a business's `venue_bookings` alongside its `bookings`, matched by phone, so a hall customer becomes a client.
  - A client with any hall booking is not a visitor.
  - `client_history` (latest `0037`) stays as it is. A new owner-only function, `client_venue_history(p_business_id, p_phone)`, returns that phone's hall bookings in the same columns as `business_venue_bookings` (0042).
- App:
  - The client detail screen also lists the client's hall bookings, using the existing venue booking row, and opens the venue booking detail on tap.
  - The visitor badge follows the server.

**Tech Stack:** Supabase Postgres (PGlite tests), Expo / React Native, React Query, Jest.

## Builder's calls

- **Which venue rows count.** All `venue_bookings` rows of the business with a non-null `person_phone`, every status. The ordinary rows already count every status; their cancelled rows are already counted too. How each counter takes them:
  - `visits`: completed hall bookings count.
  - `no_shows`: `status = 'no_show'` counts, if venue bookings can carry it; check the `booking_status` values that venue bookings use.
  - `upcoming`: `confirmed` (and `pending_payment` if it exists for venues) with `starts_at > now()` counts.
  - `last_visit`: the max over completed rows of both kinds.
  - `name`: the latest-starting row of either kind. Keep the existing pet-booker rule for ordinary rows. For venue rows use `person_name`.
- **Phone matching.** `venue_bookings.person_phone` is stored the same way `bookings.person_phone` is (both normalised by `_client_phone` or `normalize_phone`; verify in 0041's `create_venue_booking`). Group by the normalised phone, exactly as today.
- **`visitor`.** True only when the client has at least one ordinary row, every ordinary row is a site visit, and the client has no venue rows. Any hall booking makes it false.
- **Implementation shape.** In `business_clients`, union the two sources into one CTE of `(phone, name, starts_at, created_at, status, is_visit, is_venue)` before grouping. Keep the search, order, limit and offset exactly as they are. The return type is unchanged (still ends in `visitor`), so use `create or replace` and keep the grants. Copy it from 0054 with only that change.
- **`client_venue_history(p_business_id uuid, p_phone text)`.**
  - Owner-only, like `client_history`: `auth_required`, then `forbidden`.
  - Returns the same columns as `business_venue_bookings` (0042) for that business and `_client_phone(p_phone)`, every status, ordered `starts_at desc, id`.
  - Owner-only, so it returns `person_name`, `person_phone` and `notes` unmasked.
  - `security definer`, `set search_path = public`, `stable`. Grants like `client_history`.
- **App: backend.**
  - Add `clientVenueHistory(businessId, phone): Promise<BizVenueBooking[]>` to the biz backend contract. Live: an rpc mapped with the existing `BizVenueBooking` mapper used by `venueBookings`. Demo: filter its venue bookings by phone.
  - A pre-0055 server lacks the function (PGRST202 / `42883` → `not_supported`). Treat that as an empty list, so the screen keeps working before the push.
- **App: detail screen** (`features/biz/clients/ClientDetail.tsx`).
  - Load it only when the business is a venue (`category_slug === 'venue'`, the same check the venue screens use), with a new query key under `bqk` next to `history`.
  - Render the hall bookings in their own section above the ordinary history. Section title in the existing clients namespace: ar «حجوزات المكان», en "Venue bookings".
  - Use the existing venue booking card from `VenueCalendar` if it can be reused; otherwise a compact row with date, session name, guests and status.
  - Tap opens `/biz/venue-booking/[id]` with `day`, as `VenueCalendar.tsx` ~118 does.
  - Keep loading and error states consistent with the history query.
- **Demo parity.** The demo `clients()` counts venue bookings by phone with the same rules, and `visitor` follows. The demo venue already has sample hall bookings; make sure at least one shares a phone with a visitor, so tests can show the tag flip.

## Global Constraints

- Arabic first, both languages, with i18n parity.
- Every existing test stays green (`npm test` at the repo root). tsc and lint stay clean.
- Hardening: fixed `search_path`; grants copied exactly; each function copied from its latest definition with only the stated change.
- No live change without the owner's yes. Old builds keep working: `business_clients` keeps its signature and columns, and the new function is additive.

## Review Focus

1. A hall-only customer appears in Clients with the right counts, and is not tagged «زائر».
2. A visitor who later booked the hall loses the tag. Counts include both kinds.
3. A barber's clients are unchanged (no venue rows).
4. A linked staff member can't read `client_venue_history` (`forbidden`).
5. The detail screen shows the hall bookings for a venue client, and opens the booking on tap. A non-venue business makes no venue history call.

---

### Task 1: Database — `0055_hall_clients.sql`

**Files:** `supabase/migrations/0055_hall_clients.sql`. Tests in `supabase/tests/51-hall-clients.test.mjs`: reuse the venue, site-visit and venue-booking setup from `50-visitors-reason.test.mjs` and `47-visit-attention.test.mjs`.

- [ ] **Step 1: failing tests.** Review Focus 1–4, plus:
  - `client_venue_history` columns and order, owner-only, and `auth_required` for anon.
  - `business_clients` search still finds a hall-only customer by name and by digits.
  - The single overload and its grants are unchanged.
- [ ] **Step 2:** run, see them fail.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** the new file, then `npm run test:db`; all green.
- [ ] **Step 5:** commit `feat(db): hall customers are a venue's clients; their venue bookings are in their history`.

### Task 2: App — venue bookings in the client detail; demo parity; follow-ups doc

**Files:** the biz backend contract (`apps/mobile/src/data/bizBackend.ts`), the live biz backend (`apps/mobile/src/data/supabase/biz.ts`), the demo biz backend (`apps/mobile/src/data/demo/biz.ts`), `apps/mobile/src/state/bizQueries.ts`, `apps/mobile/src/features/biz/clients/ClientDetail.tsx`, i18n ar/en, tests next to each, and `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

- [ ] **Step 1: failing tests.**
  - The live backend maps the rpc, and `not_supported` becomes `[]`.
  - Demo: a hall-only customer is a client and not a visitor; a visitor with a hall booking loses the tag.
  - Detail: a venue client sees «حجوزات المكان» with their hall booking, and a tap opens `/biz/venue-booking/[id]`.
  - Detail: a barber client makes no venue history call.
- [ ] **Step 2:** run, see them fail.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** app suite, tsc and lint green.
- [ ] **Step 5: follow-ups doc.**
  - Add a Plan 33 section: Built / App / Minors left / "Not live yet: push 0055 (owner's yes); regenerate types (adds `client_venue_history`)".
  - In Plan 32's "Minors left", strike the venue-reality item with `~~…~~ Done in Plan 33`.
- [ ] **Step 6:** commit `feat(mobile): a venue client's hall bookings in their history`.
