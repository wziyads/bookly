# Plan 14 — Pet Records and Reminders (Wave 2b) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Vaccination records with the spec's access rules, and reminders when a vaccine or check-up is due (spec §7 pet clinics, §3 anti-goal 4, privacy: pet health records are sensitive, §11 wave 2).

**Architecture:** A `pet_records` table (vaccines and check-ups) closed to clients, read and written only through functions that apply the access rules; a daily job queues "due soon" reminders through the existing notifications outbox. The app adds a records list to the pet page (owner), a records panel on the clinic's booking detail, and an "add record" form for clinics.

**Spec rules (verbatim intent):**
- The clinic adds records after a visit. The owner can add older ones, labelled «أضافها المالك» / "added by owner".
- Reminders when a vaccine or check-up is due.
- A clinic can see a pet's records only after a booking with that clinic, and keeps access to records it created.
- The owner can see and delete all of their pet's data.

## Builder's calls

- Record: kind (`vaccine`, `checkup`, `treatment`), name (≤ 80, e.g. «داء الكلب»), given on (date, not in the future), next due (optional date after given on), note (≤ 300), created by (`clinic` with business id, or `owner`).
- A clinic may add a record for a pet only if it has a booking for that pet that is completed, or confirmed and started today or earlier (`no_visit`); only the owner or staff of that clinic; the record carries the clinic's name.
- A clinic sees all of a pet's records while it has any booking for the pet (past or upcoming, any status except cancelled before the visit) — "after a booking" read as "once a booking exists"; after that booking is gone (account deletion) it keeps only the records it created.
- The owner sees everything, adds owner records, edits/deletes owner records, and may delete any record of their pet (spec: delete all of their pet's data); clinics cannot edit another clinic's records; a clinic may correct its own record within 7 days.
- Reminders: at 09:00 Riyadh, a push (and SMS when available) for each record whose next due date is 7 days away and again on the day; text «موعد تطعيم {{pet}} ({{name}}) بعد ٧ أيام» etc.; opens the pet page. One per record per stage. Deleting the pet or record cancels pending reminders.
- Account deletion: records go with the pets (already deleted in Plan 13).

## Review Focus

1. A clinic with no booking for the pet reads nothing and cannot add.
2. A clinic whose booking was cancelled before the visit cannot add; reading follows the builder's call.
3. Another clinic's record cannot be edited or deleted by a clinic; the owner can delete it.
4. A reminder is queued once per stage, in Riyadh time, and not for deleted pets/records.
5. Owner-added records always show "added by owner" to clinics.

### Task 1: Database — `0038_pet_records.sql` (+ tests)
### Task 2: Data layer + owner screens (pet page records list, add/edit owner record)
### Task 3: Clinic screens (booking detail records panel, add record form) + reminder notification text and open target
### Task 4: Follow-ups and live (owner's yes)
