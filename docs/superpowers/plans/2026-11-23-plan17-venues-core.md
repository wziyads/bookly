# Plan 17 — Venues Core (Wave 3a) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Venues (spec §1 "event venues: session on a date", §7 venues, §8.4 mode 4 session booking, §3 anti-goal 3 "two customers hold the same venue session", the "halls booked as nights" anti-pattern): wedding halls, istirahas and chalets list their sections with capacity, named sessions with real start and end times priced per date (weekday, weekend, special dates such as Eid and peak), add-ons and terms; customers book date → session → section(s) → guest count → add-ons → accept the terms. Online deposits, payment and refund schedules, site visits and Tabby/Tamara come in a later plan (they need the payment gateway).

**Architecture:** A `venue` category with `businesses.venue_type`; capacity per section; `venue_sessions` (name, start/end time, may end after midnight); `venue_prices` (base weekday and weekend price per session and section, plus dated overrides); `venue_addons`; `venue_terms` (versioned text). Bookings live in `venue_bookings` with `venue_booking_sections` (one row per section) protected by an exclusion constraint on `(section_id, tstzrange(starts_at, ends_at))` — no double booking even with a code bug. All writes through SECURITY DEFINER functions; reads through functions that respect privacy (customer names/phones to the owner only).

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §1, §3 (anti-goal 3), the comparison table ("Named sessions with real start and end times, per section"), §7 venues, §8.2, §8.4 mode 4, §8.5 lifecycle (venues: pay at the venue for now — `confirmed` at once), §11 wave 3. The owner said "keep going".

## Builder's calls

- Category `venue` «قاعات واستراحات» / "Halls & istirahas", sort 5; `venue_type` `hall | istiraha | chalet`. Sections are the existing men's/women's sections (a venue may have one or both); each section gets `capacity` (1–5000 guests).
- Amenities: a fixed list of tags (parking, kitchen, pool, play area, prayer room, stage, sound system, wifi, private entrance) stored as `text[]`.
- Sessions: name (≤ 40), start time, end time (end ≤ start means it ends the next day; at most 24 hours), active flag; prices per session per section: weekday price and weekend price (Thursday–Saturday by Riyadh custom: Thursday and Friday nights — builder's call: Thursday, Friday, Saturday start dates), each 0–1,000,000 SAR; dated overrides (from–to date, a session or all sessions, a price or "closed"), which also cover Eid and peak.
- Booking: one date, one session, one or more sections of that venue, guest count ≤ the sum of the chosen sections' capacity, optional add-ons (name, price, per booking or per guest), must accept the current terms (stored: terms version id + timestamp). Price = sum over sections of that date's price + add-ons; stored with a line breakdown. Gender: a customer may book sections of either gender (they book for their event); no gender checks. Max days ahead 365 (venue setting), min notice 1 day.
- Exclusivity: a section cannot have two confirmed or pending bookings with overlapping times (exclusion constraint) — sessions that overlap (e.g. "Evening" and "Full day") block each other per section.
- Lifecycle: `confirmed` at once (no online payment yet; the venue arranges payment directly); customer cancels (free-cancel hours from the venue's settings), business cancels, marks completed / no-show; the same statuses as bookings.
- Notifications: booking confirmed / cancelled / a reminder the day before, through the existing outbox (new kinds or the same kinds with venue texts).
- Discovery: venues appear in search by city/category; the business page shows sections, capacity, amenities, sessions with "from" prices; "available on a date" filter for venues counts a session with at least one free section.
- Demo: one venue (قاعة الريان للاحتفالات, Buraydah) with two sections, two sessions, weekend prices, an Eid override, two add-ons and terms.

## Global Constraints

- Arabic first; Arabic-Indic digits; SAR with VAT label; Hijri + Gregorian dates.
- Every existing test stays green; other categories unchanged; the hardening guards (every policy `(select auth.uid())`, every FK indexed) hold.
- No live change without the owner's yes.

## Review Focus

1. **Double booking:** two customers booking the same section for overlapping sessions — exactly one succeeds, even concurrently (constraint).
2. **Overnight sessions:** "7 pm – 2 am" on 10 Dhu al-Hijjah ends on the next date and blocks a "Full day" session that starts the next morning only if they overlap.
3. **Price for the date:** weekday vs weekend vs a dated override vs "closed"; the stored price equals what was shown.
4. **Capacity:** guests above the chosen sections' total are refused.
5. **Terms:** booking without accepting the current terms version is refused; changing the terms does not change accepted bookings.

### Task 1: Database — `0041_venues.sql` (+ tests)
### Task 2: Data layer + customer screens (venue page, session booking flow, my bookings card/detail)
### Task 3: Business screens (venue settings: type, capacity, amenities; sessions and prices; overrides; add-ons; terms; venue bookings list/detail with actions) + admin (venue type in the list)
### Task 4: Follow-ups and live (owner's yes)
