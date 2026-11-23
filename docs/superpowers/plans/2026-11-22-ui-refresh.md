# UI Refresh (Warm and Premium) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the whole app (customer and business mode) the "warm and premium" look the owner chose (mockup A), and add search by business name and the earliest free time on business cards.

**Architecture:** The look comes from the shared theme (`src/theme/tokens.ts`, `src/theme/ui.tsx`) plus a few new building blocks (pattern header, icon tiles, cover image, search bar); every screen then adopts them, with Home, the business card, Search and the business page rebuilt. Name search and "earliest free time" are two database changes in one migration (`0025_discovery.sql`) with matching `Backend` methods in demo and live.

**Tech Stack:** As before (Expo SDK 58, Expo Router, React Query, i18next, Supabase, PGlite, Jest + RNTL). New Expo Go packages: `react-native-svg` (the gold pattern), `expo-linear-gradient` (header gradient). Add with `npx expo install`.

**Spec:** The owner's choices in conversation (2026-11-22), recorded here because they opted out of a written design: direction A from the mockups (deep green header with a subtle gold geometric pattern, floating search bar, icon tiles for categories, photo cards, gold accent, keep IBM Plex Sans Arabic and the green); applied to the **whole app**; plus **search by name** and **the earliest free time on each card** (option 3); **no sample photos** — businesses without photos get a green pattern cover with the category icon; **no star ratings** (reviews are wave 1b). Product rules from `docs/superpowers/specs/2026-11-21-bookly-design.md` still hold.

## Global Constraints

- Everything in Plan 2/3's Global Constraints still holds: Arabic first and right to left, `t()` for every string, logical layout only, Riyadh time, Arabic-Indic digits in Arabic, Latin phone numbers, Expo Go only, no new native build requirement.
- Colors only through theme tokens; every new token gets a dark-mode value.
- No star ratings or review counts anywhere.
- Tappable things stay at least 44 pt (`minTouch`).
- Existing behaviour and tests keep working: restyling must not change what a screen does. A test that breaks because text or roles moved is updated only if the behaviour it checks is unchanged.
- Never edit a committed migration. Pushing `0025` to the live project needs the owner's yes.
- Before each commit: `npm test` (root), `npx tsc --noEmit`, `npx expo lint`.

## Review Focus

1. **Arabic spelling variants in search** (`أ إ آ ا`, `ة ه`, `ى ي`, tatweel, diacritics): all match the same name. → Task 1 (SQL) and Task 2 (demo).
2. **No men/women chosen yet, or a business with no service for that section:** no earliest-time badge, nothing broken. → Tasks 1 and 4.
3. **Many businesses or a long window:** `next_free_slots` caps ids at 50 and days at 14, so Home cannot hang. → Task 1.
4. **Dark mode:** the new header, pattern, tiles and cards stay readable. → Task 3 (tokens test).
5. **No photo / photo not readable:** the cover falls back to the pattern with the category icon. → Task 3 (`Cover` test).

---

### Task 1: Database — name search, cover photo, earliest free time

**Files:** Create `supabase/migrations/0025_discovery.sql`, `supabase/tests/23-discovery.test.mjs`.

**Interfaces — produces:**
- `_ar_norm(text) returns text` (immutable): lower-case, strip tatweel `ـ` and Arabic diacritics (U+064B–U+065F, U+0670), `[أإآ]→ا`, `ة→ه`, `ى→ي`, collapse spaces, trim.
- `search_businesses(p_category text default null, p_city_id uuid default null, p_person_gender gender default null, p_female_staff boolean default false, p_max_price numeric default null, p_day date default null, p_limit int default 20, p_offset int default 0, p_query text default null)` — drop the eight-argument version first; same rules plus: `p_query` (trimmed, non-empty) matches when `_ar_norm(name_ar)` or `_ar_norm(name_en)` contains `_ar_norm(p_query)`; returns the old columns plus `cover_path text` (the business's first `business_photos.path` by `sort_order, created_at`, else null). Granted to `anon, authenticated`.
- `next_free_slots(p_business_ids uuid[], p_person_gender gender, p_days int default 7) returns table (business_id uuid, slot_start timestamptz)`: for each approved business in the list (first 50 ids only), the earliest `slots_on_date` start over its active services in that gender's section, searching today (Riyadh) then each next day up to `least(greatest(p_days,1),14)` days, stopping at the first day with a slot. Businesses with no slot are left out. `p_person_gender` null → empty result. Granted to `anon, authenticated`.

- [ ] Step 1: tests — search `'اناقه'` finds a business named `'صالون الأناقة'`; `'Barber'` matches `name_en` case-insensitively; query plus category filter combine; empty or spaces-only query = no filter; `cover_path` is null without photos and the lowest `sort_order` path with two; `next_free_slots([SPA], 'male')` returns the first `slots_on_date(MASSAGE_M, day, 'male')` start of the first day from today (Riyadh) that has one, computed in the test by looping days (the spa does not close for prayer, so the fixture's 2030-only prayer data does not matter; it works on Sundays); a women-only business gives no row for `'male'`; null gender → no rows; 60 ids → at most 50 considered; `p_days` 99 is treated as 14.
- [ ] Step 2: run → fails. Step 3: write the migration. Step 4: `npm run test:db` → all pass. Step 5: commit `feat(db): search by name, cover photo and earliest free time`.

### Task 2: App data — query, cover, next free slots

**Files:** Modify `src/data/types.ts` (`SearchFilters.query?: string`, `BusinessSummary.coverPath: string | null`), `src/data/backend.ts` (`nextFreeSlots(businessIds: string[], gender: Gender): Promise<Record<string, string>>`, business id → ISO start), `src/data/demo/demoBackend.ts`, `src/data/demo/seed.ts` (no cover paths), `src/data/supabase/supabaseBackend.ts`, `mappers.ts`, `src/state/queries.ts` (`useNextFreeSlots(ids, gender)`; search key includes `query`); create `src/lib/arabicSearch.ts` (`normalizeArabic(s: string): string`, same rules as `_ar_norm`) with tests; extend `backend.contract.ts` (name search finds a known business; `nextFreeSlots([], 'male')` is `{}`).

- [ ] Steps: tests first (normalizeArabic variants; demo search by `'اناقه'`; demo `nextFreeSlots` gives the first slot of the earliest day within 7 days, nothing for the other gender; mapper `cover_path → coverPath`); implement; suites green; commit `feat(mobile): name search, cover photo and earliest free time in the data layer`. Controller step: push `0025` after the owner's yes, regenerate types, run the live tests.

### Task 3: Theme foundation and building blocks

**Files:** Modify `src/theme/tokens.ts` (add `primaryDeep`, `gold`, `onGold`, `tile` tints per category, `shadow` style helper; radius `xl: 24`), `src/theme/ui.tsx` (Button, Card, Chip, Field, Segmented, EmptyState restyled: rounder, soft shadow, gold focus); create `src/theme/Pattern.tsx` (`<Pattern color opacity />`, an SVG gold lattice that fills its parent), `src/theme/HeroHeader.tsx` (gradient green header with the pattern, safe-area aware, children inside), `src/theme/IconTile.tsx`, `src/theme/Cover.tsx` (`<Cover url? categorySlug height badge? />`: the photo when `url`, else gradient + pattern + category icon), `src/theme/SearchBar.tsx` (a pressable field look with the search icon); `src/theme/Icon.tsx` (add `cut`, `leaf`, `sparkles`); `src/lib/categoryLook.ts` (`categoryIcon(slug)`, `categoryTint(slug, colors)`).

- [ ] Steps: tests — every token in `light` exists in `dark`; `Cover` without url renders the pattern and the category icon and no image, with url renders an image; `SearchBar` press calls `onPress` and is a 44 pt button with its label; install packages; implement; all existing tests green; commit `feat(mobile): warm and premium theme and building blocks`.

### Task 4: Home, business card and Search

**Files:** Modify `src/features/discovery/Home.tsx`, `BusinessCard.tsx`, `Search.tsx`, `CityPicker.tsx`, `GenderPicker.tsx`; create `src/lib/nextSlot.ts` (`nextSlotLabel(iso: string, now: Date, lang: Lang): string` → "اليوم ٤:٠٠ م" / "غدًا ١٠:٠٠ ص" / "الخميس ٩:٠٠ ص", English "Today 4:00 PM" …) with tests.

Home: `HeroHeader` with greeting ("مساء الخير، {name}" by Riyadh hour: صباح الخير before 12:00, else مساء الخير; no name when signed out), the title, city and men/women chips inside the header, and the floating `SearchBar` overlapping its bottom edge (press → `/search?focus=1`); category `IconTile`s in one row; "متاح اليوم" with "عرض الكل" (→ `/search` with today) and up to 10 cards. BusinessCard: `Cover` (cover photo via `usePhotoUrls`, else pattern) with the earliest-time badge in the corner, then name, category · district, serves and female-staff chips, price. The badge text comes from `useNextFreeSlots(ids, browseGender)` fetched once per list; the card shows nothing while loading. Search: a real text field at the top (debounced 400 ms, autofocus when `focus=1`), its value passed as `query`; cards as above.

- [ ] Steps: tests — `nextSlotLabel` today / tomorrow / weekday in both languages; Home search bar routes to `/search?focus=1`; a category tile routes to `/search?category=spa`; typing in Search sends `query` to `searchBusinesses`; a card shows the badge text when `nextFreeSlots` returns a time and none when it returns nothing; existing Home/Search/BusinessCard tests updated only where text moved; commit `feat(mobile): new Home, cards and search by name`.

### Task 5: Business page, booking flow, my bookings, profile, sign-in

**Files:** Modify `src/features/business/BusinessPage.tsx` (cover hero: first photo or pattern with the name over a dark gradient, chips under it; services as cards), `ServiceList.tsx`, `StaffList.tsx`, `HoursTable.tsx`; `src/features/booking/*` (step header with the green progress bar and gold current step, summary card), `src/features/bookings/*` (rows as cards with a date block), `src/features/profile/*`, `src/features/auth/*` (HeroHeader on sign-in and verify).

- [ ] Steps: existing tests stay green (update only moved text); one new test — the business page shows the pattern hero when the business has no photos; commit `feat(mobile): new look for the business page, booking, bookings, profile and sign-in`.

### Task 6: Business mode screens

**Files:** `src/features/biz/**` — Calendar (HeroHeader with the business name and the day/week switch inside), booking cards, Manage rows, editors, hours, closures, clients, settings, More: adopt the new Card/Chip/Field styles and section headers.

- [ ] Steps: business tests stay green; commit `feat(mobile): new look for business mode`.

### Task 7: Check on the simulator, follow-ups

- [ ] Steps: run in demo mode on the iPhone simulator (Arabic, right to left forced for Expo Go), capture Home, Search with a name typed, a business page, the time step, my bookings, profile, calendar, Manage; fix what looks wrong; note anything left in `docs/superpowers/plans/2026-11-21-plan1-followups.md`; commit `docs: ui refresh follow-ups`.
