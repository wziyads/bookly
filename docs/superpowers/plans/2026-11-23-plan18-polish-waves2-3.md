# Plan 18 — Polish after waves 2–3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the deferred review items that matter now that pet records (0039) and venues (0041) are live, before real clinics and venues sign up. Sources: the follow-ups doc, sections Plan 14 and Plan 17 (`docs/superpowers/plans/2026-11-21-plan1-followups.md`), and the final reviews' minors.

**Architecture:** One migration `0042_polish.sql` that redefines functions from their LATEST text with only the stated change, plus app changes. Nothing else changes behaviour.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` (privacy, §7 pet clinics and venues, §8.9 notifications). The owner said "keep going".

## Builder's calls

1. **No business-written free text in SMS (all categories).** Plan 14 and Plan 17 closed this for clinic record names and venue session names. Ordinary booking SMS still carry the service name as the business wrote it, unreviewed and renameable at any time.
   - In `_notif_text` (latest: 0041), for `channel = 'sms'`, leave the service name out of every customer SMS: `booking_confirmed`, `guest_booked`, `reminder_24h`, `reminder_2h`, `cancelled_by_business`, and the group texts.
   - The business name stays. It is locked after approval (`_guard_business`) and reviewed by the admin.
   - Push texts are unchanged.
2. **Notification dates carry the year when it is not the current year** (venue bookings can be a year out). `_notif_when` (latest: 0027 or later; grep) appends the year, Gregorian in English and Hijri plus Gregorian in Arabic as the app shows dates, only when the date's year differs from now's year in Riyadh. Today, tomorrow and this year's texts stay exactly as they are.
3. **Venue bookings keep their session name.**
   - Add `venue_bookings.session_name_ar` and `session_name_en`, filled by `create_venue_booking` and backfilled from the current session for existing rows.
   - `my_venue_bookings` and `business_venue_bookings` return the stored names, so a rename no longer rewrites history.
   - The push still uses the stored name.
4. **No cancellation of a finished booking.** The business cannot cancel a venue booking after its end (`too_late`); the app hides the button then.
   - If `set_booking_status` lets a business cancel an ordinary booking after it ended, apply the same rule there. Record what you found.
5. **Venue search by date.**
   - The app's date filter needs no gender when the category is venues, as the server already allows.
   - For venues, offer dates up to the venue maximum (365 days) instead of 60.
   - Other categories are unchanged.
6. **Accepted terms stay readable.** The customer's venue booking detail opens the text of the accepted version, read from `venue_terms` by id. It is public while the venue is visible; if it is unreadable, show the version and date as now.
7. **Session editor save does not duplicate.** After the first successful save of a new session, keep its id, so a retry after a failed price save updates that session instead of creating another.
8. **Calendar tab offline.** The business Calendar tab no longer waits on the venue settings query for non-venue businesses. For a venue, show the error state with retry when settings fail.
9. **Pet record sections:**
   - Hide only when the record functions are missing (PostgREST "function not found", `PGRST202` / Postgres `42883`). Any other error shows the error state with retry.
   - A superseded record (the same kind and name given later) no longer shows «الموعد القادم» in the primary colour. It shows a muted «استُبدل بسجل أحدث» / "Replaced by a later record".
   - An overdue next-due date shows a muted «فات موعده» / "Overdue".
10. **Copy:**
    - Customer strings that say «القاعة» for any venue use the venue type: «القاعة» / «الاستراحة» / «الشاليه», or a neutral «مكان الحجز» where no type is known. Same in English (hall/istiraha/chalet).
    - `records.deleteClinicBody` becomes «أضاف هذا السجل: {{clinic}}».
    - The push «موعد {{record}} لـ{{pet}} …» becomes «موعد {{record}} للحيوان {{pet}} …» only if that reads better to an Arabic speaker; otherwise leave it and record why.

## Global Constraints
- Arabic first; Arabic-Indic digits; identical i18n keys in ar/en.
- Every existing test stays green; the hardening guards hold (every policy `(select auth.uid())`, every FK indexed).
- Each redefined function comes from its latest text with only the stated change. Grep all migrations.
- No live change without the owner's yes.

## Review Focus
1. No customer SMS carries a service name, session name or record name, in any language or kind; pushes are unchanged.
2. `_notif_when` output is byte-identical for this year's dates (today, tomorrow, weekday texts) and gains the year only for other years.
3. A renamed venue session leaves earlier bookings' names unchanged, in both reads.
4. Venue date search works without a gender and up to 365 days; the other categories' search is unchanged.
5. Pet record sections still hide while a function is missing, and show an error otherwise.

### Task 1: Database — `0042_polish.sql` (+ tests): calls 1–4
### Task 2: App — calls 5–10 (+ tests)
### Task 3: Follow-ups and live (owner's yes)
