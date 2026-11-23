# Plan 8 — Package Tracking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Track packages sold in the shop (spec §7 spas: "packages (for example four sessions) … sold in the shop and the app only tracks the sessions left"; decision 14; wave 1b "spa package tracking").

**Architecture:** Two tables closed to clients (`packages`, `package_uses`), `SECURITY DEFINER` functions for the owner, staff and customer, and a trigger on bookings that uses a session when a visit is marked completed and gives it back when that is corrected. The app adds a packages section to the business's client page and a "باقاتي" card on the customer's Profile.

**Tech Stack:** Supabase Postgres (PGlite tests), React Native, React Query, i18next.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` (spas, decision 14, §11 wave 1b). The owner chose "keep building" with the builder's choices.

## Builder's calls

- The owner records a package on a client's page: the client's number, one service, 1–50 sessions, an optional expiry date, a note (≤ 200). Any category may use it (barbers sell bundles too).
- A booking for that client (same business, same number, same service) marked completed uses one session from the oldest open package with sessions left that has not expired by the visit's day; correcting it away from completed gives the session back. One booking uses at most one session.
- The owner may close a package (no more sessions used); staff can read packages, not change them.
- The customer sees their open packages (business, service, sessions left of total, expiry) on Profile.
- Deleting an account removes the person's name and number from packages (the business keeps its sales record).

## Global Constraints

- Arabic first; Arabic counts via `countText`; Arabic-Indic digits; both languages.
- Tables closed to clients; phone numbers only to the owner and staff of that business, and to the customer for their own packages.
- No live change without the owner's yes.

## Review Focus

1. **Completing, correcting, completing again:** exactly one session used in the end; never below 0 or above the total. → Task 1.
2. **Another service, another business, an expired or closed package, no sessions left:** nothing used. → Task 1.
3. **Privacy:** a customer sees only packages for their own number; staff cannot create or close. → Task 1.
4. **Two open packages for the same service:** the oldest is used first. → Task 1.
5. **Arabic:** "جلسة واحدة متبقية من ٤", "٣ جلسات متبقية". → Task 3.

---

### Task 1: Database — `0032_packages.sql`

**Files:** Create `supabase/migrations/0032_packages.sql`; Test `supabase/tests/29-packages.test.mjs`.

- `packages (id, business_id → businesses on delete cascade, phone text, person_name text, service_id → services, sessions_total int 1–50, sessions_used int ≥ 0 ≤ total, expires_on date, note text ≤ 200, created_at, closed_at)`; `package_uses (id, package_id → packages on delete cascade, booking_id unique → bookings, used_at)`; both closed to clients.
- `save_package(p_business_id, p_phone, p_name, p_service_id, p_sessions, p_expires_on default null, p_note default '') returns uuid` — owner only (`forbidden`); phone normalised (`invalid_phone`); service of that business (`invalid`); sessions 1–50 (`invalid`); expiry not before today in Riyadh (`invalid`); note ≤ 200 (`too_long`).
- `close_package(p_id)` — owner only; `business_packages(p_business_id, p_phone default null)` — owner or linked staff: packages with service names, sessions left, expiry, closed flag, newest first.
- `my_packages()` — the signed-in person's open packages by their profile phone, with business and service names.
- Trigger `_use_package` on `bookings` status changes: to `completed` → use a session as in the builder's calls (recording `package_uses`); from `completed` to anything else → delete that booking's use and give the session back.
- `delete_my_account()` redefined from 0030 with one addition: packages for the person's phone get `phone = null`, `person_name = 'عميل محذوف'`.

- [ ] **Step 1: Failing tests** for each rule and Review Focus 1–4.
- [ ] **Step 2: Run** `npm run test:db` — Expected: fail.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** `npm run test:db` — Expected: pass.
- [ ] **Step 5: Commit** `feat(db): package tracking`.

### Task 2: Data layer

**Files:** types (`ClientPackage`, `MyPackage`), `Backend.myPackages()`, `biz.packages(businessId, phone?)`, `biz.savePackage(businessId, input)`, `biz.closePackage(id)`; demo and live; contract cases; hooks.

- [ ] Failing tests (demo: save → list; completing a demo booking uses a session where demo can mark completed; customer list by phone); implement; green; commit `feat(mobile): packages data layer`.

### Task 3: Screens

- Business client page: "الباقات" with each package (service, `٣ جلسات متبقية من ٤`, expiry, closed tag), "إنهاء الباقة" (owner, with confirmation), and "إضافة باقة" (service chips, number of sessions, optional expiry, note).
- Customer Profile: "باقاتي" card when there are open packages.

- [ ] Failing tests; implement; green; commit `feat(mobile): packages on the client page and Profile`.

### Task 4: Follow-ups and live

- [ ] Follow-ups (selling packages online is "later" in the spec; adding sessions to a package; showing remaining sessions on the business's booking detail); commit `docs: packages follow-ups`.
- [ ] Live (only with the owner's yes): push 0032, regenerate types, run the live tests.
