# Plan 20 — Search filters: district, home visit, rating Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Search gets the three filters spec §8.7 lists that are still missing, district, home visit and rating, and the business page marks which services can be booked at home.

**Architecture:** One migration `0045_search_filters.sql` replaces `search_businesses` (latest text: `0041_venues.sql`) with three new defaulted parameters and adds `search_districts`. The app adds the three filters to the filter sheet. The live backend sends the new parameters only when a filter is set, so an unset search sends exactly the same request as before, and the app keeps working against a live database without 0045.

**Tech Stack:** Supabase Postgres (PGlite tests in `supabase/tests`), Expo / React Native, React Query, i18next, Jest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §8.7 ("Filters: category, city or district, men / women, female staff, home visit, price, rating, date"). Follow-ups doc (`docs/superpowers/plans/2026-11-21-plan1-followups.md`): Plan 4 "Add a district filter to search", Plan 7 "The rating filter in search", Plan 9 "The search filter for home visits; marking home-visit services on the business page". The owner said "keep going" / "just dive in".

## Builder's calls

**District**
- A business's district is free text typed at sign-up («حي الصفراء», «الصفراء», «حى الصفراء»). They match through a key: `_district_key(p text)` = `_ar_norm(p)` with one leading «حي» word removed (`regexp_replace(_ar_norm(p), '^حي\s+', '')`; `_ar_norm` already turns «حى» into «حي»). An empty key means "no district".
- `search_districts(p_city_id uuid)` lists the districts of the city's *listed* businesses, one row per key. Listed means what `search_businesses` lists with no filters: approved, with an active service, or for a venue a price on an active session in a section with capacity. The label is the most common trimmed spelling of that key, with ties going to the alphabetically first. At most 100 rows, ordered by label.
- The sheet shows district chips only once a city is chosen: «كل الأحياء» first, then the city's districts. The chosen district is cleared when the city changes. With no districts, or if the call fails (for example before 0045 is live), the group is hidden.
- `search_businesses(p_district)` keeps the businesses whose district key equals the key of `p_district`. An empty or blank `p_district` means no filter.

**Home visit**
- A switch «زيارة منزلية فقط» / "Home visits only", shown only when the category is all, barber or event service. Those are the categories that may turn home visits on (`_guard_home_visits`). The switch is turned off when another category is chosen.
- `p_home_visit = true` keeps businesses with `home_visits` on, a location (`lat` and `lng` not null, otherwise booking fails `no_location`), and an active service with `home_visit = true` offered to the chosen gender (section gender = `p_person_gender` when one is given).
- With `p_home_visit`, the card's "from" price (`min_price`) and `p_max_price` count home-visit services only. With `p_day`, a business is available when a home-visit service has a slot from `slots_on_date(sv.id, p_day, p_person_gender, null, true)`. The travel fee is not added; the booking flow shows it.
- Business page: a service gets the tag «متاحة كزيارة منزلية» / "Available as a home visit" when the business has home visits on and the service is marked for them.

**Rating**
- Chips «أي تقييم» / «٤ فأكثر» / «٤٫٥ فأكثر» ("Any rating", "4+", "4.5+"). The values are 4 and 4.5.
- `p_min_rating` keeps businesses whose visible (not hidden) reviews average at least that much, rounded to one decimal exactly as `review_summaries` rounds it, so a card that shows ★ ٤٫٥ passes "4.5+". Businesses with no visible review drop out while a minimum is set. Allowed values: null, or 1–5; anything else raises `APP:invalid`.

**Compatibility**
- `drop function search_businesses(text, uuid, gender, boolean, numeric, date, int, int, text)`, then create it with the three new parameters last, each defaulting to null or false. Existing callers that use named parameters keep working. Revoke from public, anon, authenticated, then grant execute to anon, authenticated, as 0025 does. Do the same for `search_districts(uuid)`. Revoke all on `_district_key(text)`.
- Until 0045 is live and the types are regenerated (Task 4), the live backend sends the new parameters, and calls `search_districts`, through the untyped client (`raw`, as `getBusiness` does for size prices).
- Move the duplicated `HOME_CATEGORIES` (`features/biz/hours/Settings.tsx:27`, `data/demo/biz.ts:27`) to `data/types.ts` as `HOME_VISIT_CATEGORIES` and import it in both places and in the filter.

## Global Constraints

- Arabic first, both languages; Arabic-Indic digits in Arabic (`localDigits`); a number next to «·» uses «،» (PR #24); RTL-safe layout (`flexDirection: 'row'` follows the app's direction).
- Every existing test stays green: database, core, functions, scripts and app (`npm test` at the repo root). Run `npx tsc --noEmit` and `npx expo lint` in `apps/mobile`.
- The hardening guards hold: every policy uses `(select auth.uid())`, every foreign key is indexed, and new functions have a fixed `search_path`.
- Nothing changes on the live project without the owner's yes.

## Review Focus

1. **A district typed several ways is one district:** «حي الصفراء», « الصفراء » and «حى الصفراء» give one chip, and choosing it finds all three businesses (Task 1 test `district spellings share one key`).
2. **Changing city clears the district:** choosing Unaizah after a Buraydah district must not leave a hidden district filter that empties the results (Task 3 test `changing the city clears the district`).
3. **Home visit + spa:** choosing the spa category after turning on "home visits only" must not leave a filter no spa can pass (Task 3 test `a category without home visits turns the switch off`).
4. **Home visit + max price:** a barber whose cheapest service is 30 but whose only home-visit service is 60 must not pass "home visits, at most 40" (Task 1 test `home visit prices count home-visit services only`).
5. **A hidden review never lifts a business over the bar** (Task 1 test `hidden reviews do not count`).

---

### Task 1: Database — `0045_search_filters.sql`

**Files:**
- Create: `supabase/migrations/0045_search_filters.sql`
- Test: `supabase/tests/41-search-filters.test.mjs` (style of `39-polish.test.mjs`: `makeDb`, `seedFixture`, `as`, `expectCode`)

**Interfaces:**
- Produces: `search_businesses(p_category text, p_city_id uuid, p_person_gender gender, p_female_staff boolean, p_max_price numeric, p_day date, p_limit int, p_offset int, p_query text, p_district text default null, p_home_visit boolean default false, p_min_rating numeric default null)`. It returns the same table as now.
- Produces: `search_districts(p_city_id uuid) returns table (district text)`, stable, security definer, `search_path = public`.
- Produces: `_district_key(p text) returns text`, immutable.

- [ ] **Step 1: Write the failing tests** in `41-search-filters.test.mjs`. The fixture has BARBER (men) and SPA (both) in one city. Add businesses directly with `insert` as other tests do, and set districts with `update businesses set district = …`.
  - `district spellings share one key`: three listed businesses in the city with districts «حي الصفراء», « الصفراء », «حى الصفراء», and one with «حي النخيل». `search_districts(city)` returns 2 rows, labelled «حي الصفراء» (most common) and «حي النخيل». `search_businesses(p_city_id => city, p_district => 'الصفراء')` returns exactly the three.
  - `search_districts lists only listed businesses of that city`: a pending business, an approved business with no active service, and a business in another city each have their own district. None of those districts appear. An empty district gives no row.
  - `a blank district is no filter`: `p_district => '  '` returns what no `p_district` returns.
  - `home visits only`: give the barber a location, turn `home_visits` on, and mark HAIRCUT `home_visit = true`. The barber is returned and the spa is not. Turning `home_visits` off, clearing `lat`, or unmarking the service each drops the barber.
  - `home visit prices count home-visit services only`: HAIRCUT 40 is not at home, and a new active service "Home cut" at 60 is. With `p_home_visit => true`, `min_price = 60`. `p_max_price => 50` drops the barber, and `p_max_price => 50` without `p_home_visit` keeps it with `min_price = 40`.
  - `home visit by day uses at-home slots`: on the next working day with `p_person_gender => 'male'`, the barber is returned. With the only home-visit service deactivated, it is not.
  - `minimum rating`: give the barber visible reviews 5 and 4, so its average is 4.5. `p_min_rating => 4.5` returns it. Add a visible 3, so its average is 4.0: `4.5` drops it and `4` keeps it. The spa has no reviews and is dropped by `p_min_rating => 1`.
  - `hidden reviews do not count`: visible 3 plus hidden 5 and 5: `p_min_rating => 4` drops the barber.
  - `a rating outside 1–5 is refused`: `0` and `5.5` both give `invalid` (`expectCode`).
  - `old callers still work; anon may call both`: as `anon`, call `search_businesses` with only the old named parameters and call `search_districts`; both succeed. `select count(*) from pg_proc where proname = 'search_businesses'` is 1.
- [ ] **Step 2: Run them and see them fail.** Run: `node --test supabase/tests/41-search-filters.test.mjs`. Expected: FAIL (the function has no parameter `p_district`).
- [ ] **Step 3: Write the migration.** Copy `search_businesses` from `0041_venues.sql` and change only what the builder's calls say. Put `_district_key` first, `search_districts` next, then the grants block. Start the file with a header comment in the style of 0042 that names Plan 20 and spec §8.7.
- [ ] **Step 4: Run the new file and the whole database suite.** Run: `node --test supabase/tests/41-search-filters.test.mjs`, then `npm run test:db`. Expected: all pass, including `00-migrations` and `35-hardening`.
- [ ] **Step 5: Commit.** `git add supabase/migrations/0045_search_filters.sql supabase/tests/41-search-filters.test.mjs && git commit -m "feat(db): search by district, home visit and minimum rating"`

### Task 2: Data layer — types, demo, live, contract

**Files:**
- Modify: `apps/mobile/src/data/types.ts` (`SearchFilters`, `HOME_VISIT_CATEGORIES`)
- Modify: `apps/mobile/src/data/backend.ts` (`searchDistricts`)
- Modify: `apps/mobile/src/data/demo/demoBackend.ts`, `apps/mobile/src/data/demo/biz.ts` (import the moved constant)
- Modify: `apps/mobile/src/features/biz/hours/Settings.tsx` (import the moved constant)
- Modify: `apps/mobile/src/data/supabase/supabaseBackend.ts`
- Modify: `apps/mobile/src/data/backend.contract.ts`, and its callers (demo test and `data/supabase/live.contract.test.ts`): new flag `filters`
- Create: `apps/mobile/src/lib/district.ts`, `apps/mobile/src/lib/district.test.ts`
- Test: `apps/mobile/src/data/demo/searchFilters.test.ts`, `apps/mobile/src/data/supabase/supabaseBackend.test.ts`

**Interfaces:**
- Consumes: Task 1's SQL names.
- Produces: `SearchFilters` gains `district?: string; homeVisit?: boolean; minRating?: number`.
- Produces: `export const HOME_VISIT_CATEGORIES: readonly string[] = ['barber', 'event_service']` in `data/types.ts`.
- Produces: `Backend.searchDistricts(cityId: string): Promise<string[]>`, labels in server order.
- Produces: `districtKey(s: string): string` in `lib/district.ts`, the same rule as `_district_key` (`normalizeArabic` from `lib/arabicSearch.ts`, then drop one leading `حي `).

- [ ] **Step 1: Write the failing tests.**
  - `lib/district.test.ts`: `districtKey('حي الصفراء') === districtKey(' الصفراء ') === districtKey('حى الصفراء') === 'الصفراء'`. `districtKey('حي') === 'حي'`: a lone word is kept, matching the SQL, whose `\s+` needs a following space. `districtKey('') === ''`.
  - `demo/searchFilters.test.ts`, against `createDemoBackend()` and the seed:
    - `searchDistricts(SEED.ids.buraydah)` contains «حي الصفراء» and «حي الخليج», and has no duplicate keys.
    - `searchBusinesses({ district: 'الصفراء' })` returns only the barber (seed district «حي الصفراء»).
    - `searchBusinesses({ homeVisit: true })` returns the barber and the events business (both have `homeVisits: true` and a `homeVisit: true` service) and not the spa. The barber's `minPrice` is 60 there, the price of its home-visit service.
    - `searchBusinesses({ minRating: 4.5 })` returns exactly the businesses whose `reviewSummaries` average is at least 4.5.
    - `searchBusinesses({ minRating: 6 })` rejects with code `invalid`.
  - `supabaseBackend.test.ts`:
    - `an unset search sends the old parameters only`: `rpc` is called with `'search_businesses'` and no key among `p_district`, `p_home_visit`, `p_min_rating`.
    - `set filters are sent`: `{ district: 'الصفراء', homeVisit: true, minRating: 4 }` sends `p_district: 'الصفراء', p_home_visit: true, p_min_rating: 4`.
    - `searchDistricts maps rows to labels`: rpc `'search_districts'` with `{ p_city_id }`, and rows `[{ district: 'حي الصفراء' }]` give `['حي الصفراء']`.
  - `backend.contract.ts`, behind the flag `filters` (read-only, safe on live once 0045 is there):
    - `searchDistricts(cityId)` returns strings. Use the city of the first search result.
    - When that list is not empty, every result of `searchBusinesses({ cityId, district: list[0] })` has `districtKey(b.district) === districtKey(list[0])`.
    - Every result of `searchBusinesses({ homeVisit: true, limit: 5 })` has a detail with `homeVisits` true and at least one service with `homeVisit` true.
    - Every result of `searchBusinesses({ minRating: 4, limit: 5 })` has a `reviewSummaries` average of at least 4.
- [ ] **Step 2: Run them and see them fail.** Run: `npx jest src/lib/district.test.ts src/data/demo/searchFilters.test.ts src/data/supabase/supabaseBackend.test.ts` (in `apps/mobile`). Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Demo: filter with `districtKey`. For `homeVisit`, use the business's `homeVisits` and a service with `homeVisit` offered to the gender, and for the day check use `slotsFor` with `atHome: true` (see `slotsOnDate`). Recompute `minPrice` from home-visit services. For `minRating`, use `summaries` from `demo/reviews.ts`. For `searchDistricts`, take the listed seed businesses of the city that `hiddenSeedIds` does not hide, one label per key, chosen the same way as the server.
  - Live: build the base parameters exactly as now. When any of the three filters is set, add only those that are set and call through `raw.rpc`. Otherwise keep the typed call.
  - Turn on `filters: true` in the demo contract run. In the live runner, keep it off until Task 4.
- [ ] **Step 4: Run the app suite, typecheck and lint.** Run: `npm test` (in `apps/mobile`), `npx tsc --noEmit`, `npx expo lint`. Expected: all pass, clean.
- [ ] **Step 5: Commit.** `git commit -m "feat(mobile): district, home-visit and rating filters in the data layer"`

### Task 3: Screens — filter sheet, search, business page

**Files:**
- Modify: `apps/mobile/src/features/discovery/filterState.ts` (+ `filterState.test.ts`)
- Modify: `apps/mobile/src/features/discovery/Filters.tsx`
- Modify: `apps/mobile/src/features/discovery/Search.tsx` (+ `Search.test.tsx`)
- Modify: `apps/mobile/src/state/queries.ts` (`useDistricts`, query key)
- Modify: `apps/mobile/src/features/business/ServiceList.tsx`, `BusinessPage.tsx` (+ `BusinessPage.test.tsx`)
- Modify: `apps/mobile/src/i18n/ar.ts`, `apps/mobile/src/i18n/en.ts`

**Interfaces:**
- Consumes: Task 2's `SearchFilters` fields, `Backend.searchDistricts`, `HOME_VISIT_CATEGORIES`.
- Produces: `FilterState` gains `district: string | null; homeVisit: boolean; minRating: number | null`, all empty in `emptyFilters`.
- Produces: `homeVisitOffered(category: string | null): boolean` (null or in `HOME_VISIT_CATEGORIES`), `RATING_CHOICES = [4, 4.5] as const`.
- Produces: `useDistricts(cityId: string | null)`, a `useQuery` with key `['districts', cityId]`, enabled only with a city.
- Produces: `ServiceList` gains the prop `homeVisits: boolean`.
- Copy (ar / en): `search.district` «الحي» / "District"; `search.allDistricts` «كل الأحياء» / "All districts"; `search.homeVisit` «زيارة منزلية فقط» / "Home visits only"; `search.rating` «التقييم» / "Rating"; `search.anyRating` «أي تقييم» / "Any rating"; `search.ratingAtLeast` «{{rating}} فأكثر» / "{{rating}}+" (rating via `localDigits`, with the Arabic decimal separator «٫»); `business.homeVisitTag` «متاحة كزيارة منزلية» / "Available as a home visit".

- [ ] **Step 1: Write the failing tests.**
  - `filterState.test.ts`: `emptyFilters('spa')` has `district: null, homeVisit: false, minRating: null`. `homeVisitOffered(null)`, `('barber')` and `('event_service')` are true; `('spa')`, `('pet_clinic')` and `('venue')` are false.
  - `Search.test.tsx` (demo backend, with a `searchBusinesses` spy as the existing tests use):
    - `the rating chip searches with a minimum`: open filters and press «٤٫٥ فأكثر». The spy is called with `minRating: 4.5`.
    - `home visits only searches with homeVisit`: press the switch labelled `ar.search.homeVisit`. The spy is called with `homeVisit: true`.
    - `a category without home visits turns the switch off`: switch on, then choose «سبا». The switch is gone and the last call has no `homeVisit: true`.
    - `district chips appear once a city is chosen`: before a city, there is no `ar.search.allDistricts`. After choosing بريدة, «حي الصفراء» shows, and pressing it calls the spy with `district: 'حي الصفراء'`.
    - `changing the city clears the district`: choose a Buraydah district, then another city. The last call has no `district`.
    - `clear resets the new filters`: set all three and press `ar.search.clear`. The last call has none of them.
  - `BusinessPage.test.tsx`: the demo barber (`homeVisits: true`) shows `ar.business.homeVisitTag` once, on «قص شعر وحلاقة لحية» only. The spa shows none.
- [ ] **Step 2: Run them and see them fail.** Run: `npx jest src/features/discovery src/features/business`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Sheet order: category, city, district (only with a city and at least one district), for whom, female staff, home visits only (only when `homeVisitOffered`), rating, max price, day. The district and rating groups are horizontal chip rows like the category row, and the home-visit switch matches the female-staff row.
  - In `Filters`, `setCategory` also sends `homeVisit: false` when the new category is not offered, as it already does for the day.
  - In `Search`, clear `district` in an effect when `cityId` changes, skipping the first render. Pass `district ?? undefined`, `homeVisit || undefined`, `minRating ?? undefined` in the query, and reset the three in `clear`.
  - Business page: pass `homeVisits={business.homeVisits}` to `ServiceList`, and show the tag as a small accent-colored `Txt`, like `sameGender`.
- [ ] **Step 4: Run the app suite, typecheck and lint.** Run: `npm test` (in `apps/mobile`), `npx tsc --noEmit`, `npx expo lint`. Expected: all pass, clean.
- [ ] **Step 5: Look at it.** In demo mode on the iOS simulator, in Arabic, open Search → التصفية. Choose بريدة and check that the district chips run right to left. Check the home-visit switch, and that the rating chips show «٤٫٥ فأكثر». Open the barber page and check the tag. (Demo-mode safety: `.env.local` moved aside in the checkout that serves the app; see the README.)
- [ ] **Step 6: Commit.** `git commit -m "feat(mobile): filter search by district, home visit and rating; mark home-visit services"`

### Task 4: Follow-ups and live (owner's yes)

- [ ] Add a "Plan 20" section to the follow-ups doc: what was built, minors from the final review, and cross out the three follow-ups this plan closes (Plan 4 district, Plan 7 rating, Plan 9 home-visit filter and marking).
- [ ] Only with the owner's yes: `supabase db push` for 0045, then regenerate `database.types.ts`, move the live calls to the typed client, turn on `filters` in the live contract runner, and run the live tests.
