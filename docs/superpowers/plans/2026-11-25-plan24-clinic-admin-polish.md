# Plan 24 — Clinic walk-ins priced by size; admin review context Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three items from the follow-ups doc, each confirmed in the code on 2026-11-25:
1. *Plan 13:* "a walk-in on a size-priced service records the lowest price". `create_walk_in` (latest in `0043_site_visits.sql`) stores `sv.price`, and the walk-in form (`features/biz/calendar/WalkIn.tsx`) has no size choice. A large dog's grooming walk-in is therefore recorded at the small price, and the day's income understates it.
2. *Plan 13:* «اختر الموظف» at a clinic. The booking step title reads "choose the staff member" at a pet clinic as well.
3. *Plan 7:* "admin rows lack the date, service and reply". `AdminReview` already carries `createdAt` and `reply`, but `AdminReviews.tsx` shows neither.

**Architecture:** One migration, `0048_walk_in_size.sql`, replaces `create_walk_in` with a trailing `p_size text default null` parameter. A call without a size behaves exactly as before, so older app builds keep working. The app adds a size choice to the walk-in form for size-priced services, a clinic wording for the staff step, and the date and reply on admin review rows. The business backend is untyped by design, so the live call sends `p_size` only when a size is chosen (the key is left out when unset, so a server without 0048 still accepts walk-ins on services without size prices).

**Tech Stack:** Supabase Postgres (PGlite tests), Expo / React Native, React Query, Jest.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §7 pet clinics ("Grooming is a normal slot service with prices by pet size"), §8.10 (walk-ins, income summary), §8.8 (admins hide abusive reviews). Follow-ups doc: Plan 13 and Plan 7 minors.

## Builder's calls

- **Walk-in size:**
  - `create_walk_in(p_service_id, p_staff_id, p_start, p_person_name, p_person_phone, p_size text default null)`.
  - When the service has `size_prices` and `p_size` is `small`, `medium` or `large`, the booking's `price` is that size's price.
  - When `p_size` is null, the price stays `sv.price` (unchanged behaviour).
  - Any other `p_size` value, or a size on a service without `size_prices`, raises `APP:invalid`.
  - Nothing else changes. Walk-ins still carry no pet.
  - Drop the old 5-argument signature and recreate the function, re-applying exactly the revoke and grant pattern the latest migration used for `create_walk_in`.
- **Walk-in form:**
  - For a service with size prices, show three chips with the pet size names the app already uses (find the pet size i18n keys) and each size's price (`formatSar`).
  - A size must be chosen before Save is enabled.
  - Other services show no chips and send no size.
- **Clinic wording:**
  - The booking flow's staff step title at a pet clinic reads «اختر المختص» / "Choose a specialist".
  - Every other category keeps «اختر الموظف».
  - Use the same category check the flow already uses for pet clinics (`isPetClinic`).
- **Admin review rows:**
  - Under the stars, show the review date as the app's dual date (`dualDate` with the admin's Hijri-first preference, as other admin screens do).
  - Show the business's reply when there is one, labelled `reviews.reply` «رد المنشأة».
  - The service name needs a server change. It is left out of this plan and recorded in follow-ups.

## Global Constraints

- Arabic first, both languages. Arabic-Indic digits.
- Every existing test stays green (`npm test` at the repo root). tsc and lint clean in `apps/mobile`.
- Hardening: fixed `search_path`, grants re-applied.
- No live change without the owner's yes.

## Review Focus

1. **An old app build without `p_size`:** a walk-in on a size-priced service still succeeds, at the lowest price (Task 1 test).
2. **The owner switches the service after picking a size:** a stale size must not be sent for a service without size prices (Task 2 test).
3. **A review without a reply:** no empty reply label is shown (Task 2 test).

---

### Task 1: Database — `0048_walk_in_size.sql`

**Files:**
- Create `supabase/migrations/0048_walk_in_size.sql`.
- Test in `supabase/tests/44-walk-in-size.test.mjs`. Use the pet clinic setup from `34-pets.test.mjs`, which has a size-priced grooming service.

- [ ] **Tests:**
  - A walk-in with `p_size => 'large'` stores the large price.
  - With `'medium'`, it stores the medium price.
  - Without `p_size`, it stores `sv.price`, as before.
  - `p_size => 'huge'` raises `invalid`.
  - A size on a service without size prices raises `invalid`.
  - Calling with only the old named parameters still works.
  - `pg_proc` has exactly one `create_walk_in`.
- [ ] **Migration:** copy `create_walk_in` from its latest text and change only the price. Drop the old signature first, then re-apply the grants.
- [ ] **Run:** `node --test supabase/tests/44-walk-in-size.test.mjs`, then `npm run test:db`.
- [ ] **Commit:** `fix(db): a walk-in on a size-priced service records the size's price`.

### Task 2: App — walk-in size, clinic wording, admin review rows

**Files:**
- `apps/mobile/src/data/bizTypes.ts` (`WalkInInput.size?: PetSize`, reusing the existing pet size type).
- `data/bizBackend.ts`, demo biz backend, live biz backend (`data/supabase/biz.ts`).
- `features/biz/calendar/WalkIn.tsx`.
- The booking flow's staff step: find where `steps.staff` is used.
- `features/reviews/AdminReviews.tsx`.
- i18n `ar.ts` / `en.ts`.
- Tests next to each.

- [ ] **Tests:**
  - **Demo walk-in:** the demo `addWalkIn` with `size: 'large'` on the demo clinic's grooming service records the large price.
  - **Live walk-in:** with the fake client, a walk-in with a size sends `p_size`, and one without sends no `p_size` key.
  - **Walk-in form:**
    - On a size-priced service, Save is disabled until a size chip is pressed, and the chips show each size's price.
    - Switching to a service without size prices hides the chips and sends no size (Review Focus 2).
  - **Staff step:** at the demo pet clinic the staff step shows «اختر المختص»; at the barber it shows «اختر الموظف».
  - **Admin review rows:**
    - A review with `reply: 'شكرًا'` shows `ar.reviews.reply` and the reply.
    - A review without a reply shows neither.
    - The date shows.
- [ ] **Implement:** copy `steps.staffClinic`: «اختر المختص» / "Choose a specialist".
- [ ] **Verify:** run the suite, tsc and lint.
- [ ] **Commit:** `fix(mobile): walk-ins priced by pet size; «اختر المختص» at clinics; admin review rows show date and reply`.

### Task 3: Follow-ups and live

- [ ] **Follow-ups doc:**
  - Cross out the Plan 13 minors "a walk-in on a size-priced service records the lowest price" and "«اختر الموظف» at a clinic".
  - In the Plan 7 minor "admin rows lack the date, service and reply", mark the date and reply as done and leave the service open.
  - Add a "Plan 24" section ending with "Not live yet: push 0048 (owner's yes)."
- [ ] **Live, only with the owner's yes:** push 0048 (after 0047 or together with it, before any build reaches the live backend), check `pg_proc` has exactly one six-argument `create_walk_in`, and run the live tests. Nothing in the app changes.
