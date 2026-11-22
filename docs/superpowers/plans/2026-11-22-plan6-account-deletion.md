# Plan 6 — Account Deletion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A customer (or linked staff member) can delete their account from Profile. Their personal data goes; businesses keep anonymous records of past appointments. Required by the App Store (in-app account deletion) and the PDPL (spec §13 follow-up "account deletion needs an anonymising function").

**Architecture:** One `SECURITY DEFINER` function `delete_my_account()` does everything in one transaction, then deletes the `auth.users` row (the profile, device tokens and the person's notifications go with it by cascade). The app adds `Backend.deleteAccount()` (demo and live) and a "حذف الحساب" button with a confirmation on Profile.

**Tech Stack:** Supabase Postgres (PGlite tests), React Native, i18next.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` (privacy rules, §13 PDPL); follow-ups "PDPL account deletion needs an anonymising function (deleting a user currently fails on foreign keys)". Owner said "yes" to doing account deletion next, with no further questions; the builder's calls are listed below.

## Builder's calls (owner may revise)

- Upcoming bookings (confirmed or awaiting payment, starting later) are cancelled as by the customer; the business is told (existing trigger).
- Past bookings made for themselves keep the appointment but lose the person: name becomes "عميل محذوف", phone removed. Bookings made for a guest keep the guest's details (the guest's data, and the business's appointment record). `booked_by` becomes empty on all.
- Businesses' private notes about the person's phone number are deleted.
- A linked staff entry stays with the business, unlinked, with its photo hidden (showing it was the person's consent).
- Someone who owns a business cannot delete the account (`owns_business`); the app tells them to contact the team first. A business cannot be left without an owner.

## Global Constraints

- Arabic first; every string in both languages; Arabic-Indic digits.
- Destructive: one clear confirmation dialog stating what is deleted and that it cannot be undone.
- No live database change without the owner's explicit yes; live tests never delete a test account.

## Review Focus

1. **Anything left pointing at the deleted person** (bookings, staff, notes, tokens, notifications, auth) — nothing, and the deletion does not fail on a foreign key. → Task 1.
2. **Business owner** — refused, nothing changed. → Task 1.
3. **Guest data** — untouched apart from `booked_by`. → Task 1.
4. **Signed out / repeated call** — `auth_required`; nothing else deleted. → Task 1.
5. **After deletion the app** — is signed out and back on the sign-in prompt; an error leaves the person signed in with a message. → Task 2.

---

### Task 1: Database — `0030_account_deletion.sql`

**Files:** Create `supabase/migrations/0030_account_deletion.sql`; Test `supabase/tests/27-account-deletion.test.mjs`.

`delete_my_account() returns void` — `security definer`; signed out → `auth_required`; owns any business → `owns_business`; otherwise, in order: cancel upcoming bookings (`status = 'cancelled_by_customer'`, `cancelled_at = now()`), anonymise own past bookings (`person_name = 'عميل محذوف'`, `person_phone = null`), `booked_by = null` on all their bookings, delete `client_notes` for their phone, unlink staff (`profile_id = null`, `show_photo = false`), delete the `auth.users` row. Grant to anon and authenticated (anon only to receive `auth_required`).

- [ ] **Step 1: Failing tests:** owner → `owns_business` and their profile still there; anon → `auth_required`; a customer with an upcoming self booking, a past self booking and a guest booking: afterwards the upcoming one is `cancelled_by_customer`, the business has a `cancelled_by_customer` notification, the past one reads "عميل محذوف" with no phone and no `booked_by`, the guest booking keeps the guest's name and phone; their client notes are gone; their push tokens, notifications, profile and `auth.users` row are gone; a linked staff member's deletion unlinks the staff row and hides its photo; the role running migrations can delete from `auth.users` (privilege check, as on Supabase).
- [ ] **Step 2: Run** `npm run test:db` — Expected: fail.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** `npm run test:db` — Expected: pass.
- [ ] **Step 5: Commit** `feat(db): delete my account, anonymising what businesses keep`.

### Task 2: The app — delete account on Profile

**Files:** `backend.ts` (`deleteAccount(): Promise<void>`), demo and live backends, `lib/errors.ts` (`owns_business`), i18n `profile.delete*` and `errors.owns_business`, `src/features/profile/DeleteAccount.tsx` (+ test), Profile.

Behaviour: a "حذف الحساب" button at the bottom of Profile (signed in only) opens a destructive confirmation listing what happens; confirming calls `deleteAccount()`; success signs the person out (they see the sign-in prompt); `owns_business` or any error shows its message and keeps them signed in. Demo: refuses when the demo user owns a business registered in demo; otherwise clears the demo customer data and signs out. Live: `delete_my_account` then a local sign-out.

- [ ] **Step 1: Failing tests:** demo: `deleteAccount()` signed out → `auth_required`; after a demo registration → `owns_business`; otherwise the session is gone and `myBookings` needs sign-in; Profile: the button opens the dialog, confirming signs out; an `owns_business` failure shows `errors.owns_business` and stays signed in.
- [ ] **Step 2: Run** — Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `tsc`, lint — Expected: green.
- [ ] **Step 5: Commit** `feat(mobile): delete my account on Profile`.

### Task 3: Follow-ups and live

- [ ] Note in `docs/superpowers/plans/2026-11-21-plan1-followups.md`: closing or transferring a business so its owner can delete the account; the privacy text must describe deletion (lawyer review).
- [ ] Live (only with the owner's yes): push 0030, run the live tests (no test account is deleted).
