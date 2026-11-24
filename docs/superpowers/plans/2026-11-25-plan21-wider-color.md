# Plan 21 — Category colors on bookings and venue screens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Carry the category colors from the 2026-11-24 refresh (PR #25) to the screens that still paint every item with one fixed color: the date tile of each card in حجوزاتي (My bookings), and the venue screens, which borrow the events tint.

**Architecture:** One shared `DayTile` component draws the date tile from a category's palette (`categoryPalette(slug, isDark)` in `lib/categoryLook.ts`: `bg` tint and `fg` accent, already tested at 4.5:1). `MyBooking` gains `categorySlug`. The demo fills it from the business. The live backend fills it with one extra read of `businesses (id, category_slug)` for the listed bookings. A failed or missing read leaves it null, and null keeps today's brand look. No migration.

**Tech Stack:** Expo / React Native, React Query, Jest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §14 leaves visual design to the builder. The owner asked for "more color" and a livelier app (2026-11-24), and the PR #25 commit message records the palette. This finishes the round's dropped item ("wider color"; handoff `.remember/remember.md`).

## Builder's calls

- **Date tile:**
  - Background is `palette.bg` and both text lines are `palette.fg`.
  - A passed booking keeps today's look: `colors.border` background and `colors.primary` text.
  - With no category (`null`), it keeps today's look as well: `colors.tileBarber` and `colors.primary`.
- **Venue bookings:** the tile always uses the `venue` palette. A site visit is an ordinary booking whose business is a venue, so it gets violet through its `categorySlug`.
- **Venue date picker:** weekend days use `colors.tileVenue` instead of `colors.tileEvent`.
- **Unchanged:** buttons, the tab bar and status badges keep the brand green. Category color marks *what* a thing is, never an action.
- **Live read of categories:**
  - Read `db.from('businesses').select('id, category_slug').in('id', uniqueBusinessIds)` after `my_bookings`, only when the list is not empty.
  - Businesses the customer can no longer read (suspended) get null.
  - A failed read gives null for all and never fails the list.

## Global Constraints

- RTL-safe; light and dark both readable (palette values are already contrast-tested in `theme/look.test.tsx`).
- Every existing test stays green (`npm test` at the repo root); `npx tsc --noEmit` and `npx expo lint` clean in `apps/mobile`.
- No live change.

## Review Focus

1. **A suspended business in the list:** the card still shows, with the brand-color tile (Task 1 test `a business the customer cannot read keeps the brand tile`).
2. **The category read fails:** My bookings still lists everything (Task 1 test `a failed category read never fails the list`).
3. **Dark mode:** the tile uses the dark palette (Task 2 test `dark scheme uses the dark palette`).

---

### Task 1: `MyBooking.categorySlug` (types, demo, live)

**Files:** `apps/mobile/src/data/types.ts`, `data/demo/demoBackend.ts`, `data/supabase/supabaseBackend.ts`, tests in `data/demo/demoBackend.test.ts` (or a new `data/demo/myBookingsCategory.test.ts`), `data/supabase/supabaseBackend.test.ts`.

**Interfaces:** Produces `MyBooking.categorySlug: string | null`.

- [ ] Tests:
  - The demo: a booking at the demo barber has `categorySlug: 'barber'`.
  - The live backend with the fake client:
    - `my_bookings` rows for businesses A and B, and the category read returns only A → A `'barber'`, B `null`.
    - `a failed category read never fails the list`: the read errors → every `categorySlug` is null and the list is returned.
    - An empty `my_bookings` makes no category read.
- [ ] Implement; run focused tests, then `npm test` (apps/mobile), tsc, lint; commit `feat(mobile): bookings know their category`.

### Task 2: `DayTile` and the screens

**Files:** Create `apps/mobile/src/theme/DayTile.tsx` (+ `DayTile.test.tsx`). Modify `features/bookings/BookingRow.tsx`, `features/venue/VenueBookingRow.tsx`, `features/venue/VenueDatePicker.tsx`.

**Interfaces:** `DayTile({ day, categorySlug, passed }: { day: string /* YYYY-MM-DD, Riyadh */; categorySlug: string | null; passed: boolean })`. It draws the weekday and the day number as both rows draw them today, with the same `width: 64` and spacing.

- [ ] Tests (`DayTile.test.tsx`):
  - For `'spa'`, the tile's background is `categoryPalette('spa', false).bg` and the text color is its `fg`.
  - `passed` gives `colors.border`.
  - `null` gives `colors.tileBarber`.
  - `dark scheme uses the dark palette`: render under the dark theme (as `theme/look.test.tsx` does) and expect `categoryPalette('spa', true).bg`.
  - `VenueBookingRow` uses the venue palette.
- [ ] Implement:
  - `BookingRow` passes `b.categorySlug`.
  - `VenueBookingRow` passes `'venue'`.
  - The weekend days in `VenueDatePicker` use `tileVenue`.
- [ ] Run the suite, tsc and lint.
- [ ] Look at حجوزاتي in demo mode on the simulator in light and dark: the controller does this.
- [ ] Commit `feat(mobile): booking date tiles in their category's color; venues in violet`.
