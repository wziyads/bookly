# Plan 15 — Database Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clear the live project's Supabase advisor warnings that matter as traffic grows, without changing behaviour (advisor run 2026-11-22 18:08 UTC).

## Findings and calls

- **Security — mutable search_path** on `_ar_appointments` and `_first_name`: `alter function … set search_path = public` (or redefine with it).
- **Performance — auth RLS initplan (8 policies):** `profiles_read`, `profiles_update`, `businesses_read`, `businesses_insert`, `businesses_update`, `staff_read`, `bookings_read`, `time_off_read` — rewrite `auth.uid()` as `(select auth.uid())` (and any `auth.jwt()`), same logic; each policy recreated from its latest definition.
- **Performance — unindexed foreign keys (17):** add indexes for the ones on hot paths: `bookings (section_id, business_id)`, `notifications (user_id)`, `notifications (business_id)`, `package_uses (package_id)`, `packages (service_id)`, `push_messages (notification_id)`, `reviews (author_id)`, `staff_services (service_id)`, `time_off (staff_id)`, `booking_groups (business_id)`, `booking_groups (booked_by)`, `services (section_id, business_id)`, `staff (section_id, business_id)`, `rooms (business_id)`, `rooms (section_id, business_id)`; skip `businesses (category_slug)` and `businesses (city_id)` if `businesses_status_city_idx` covers the lookups (record).
- **Left as designed (record in the follow-ups):** RLS enabled with no policy on closed tables (by design); `staff_public` is a definer view exposing only public staff columns of approved businesses; security-definer functions executable by anon/authenticated check the caller themselves; `btree_gist`/`pg_net` in `public` (moving `pg_net` is unsupported); leaked-password protection (no passwords); multiple permissive SELECT policies (admin + read) and unused indexes (little traffic yet) — revisit with real traffic.

## Review Focus

1. Every recreated policy allows and denies exactly what it did (existing RLS tests stay green; add a test per policy where none exists).
2. Index names do not clash; migrations run on the live schema (create index if not exists).

### Task 1: `0039_hardening.sql` + tests; whole suite green
### Task 2: Live (owner's yes): push, re-run advisors, compare
