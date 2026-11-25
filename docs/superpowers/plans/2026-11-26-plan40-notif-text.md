# Plan 40 — Notification texts written once for venue and ordinary bookings

> Lighter mode: one implementer, one review. Repo audit (2026-11-25), last open item.

## Problem
`_notif_text` (latest `0061_owner_rules.sql`, ~280 lines, copied whole by every migration that touches it — 12+ copies)
has one block for venue bookings and one for ordinary bookings with nearly the same messages (confirmed, reminders,
cancelled by business/customer, new booking…). Every wording or SMS-safety change must be made twice; Plan 18 already
had to fix the SMS rule in both blocks. `_queue_venue` (`0041`) is a near copy of `_queue` (`0027`).

## Fix (migration `0062_notif_text_once.sql`)
- Restructure `_notif_text` so each source (venue booking vs ordinary booking) first works out its facts once — `biz`,
  service/session label (`svc`, incl. the group "group of N" / partial-cancel counts), time phrase (`w`), the current
  status to check against, the `open` link — and then **one shared set of texts** per kind renders them. Keep every other
  kind (business_*, review, pet, daily agenda, admin push…) exactly as is.
- Optional only if clearly safe: let `_queue` take an optional venue booking id and replace `_queue_venue`'s callers;
  otherwise leave `_queue_venue` and say so.
- Same signature and grants; `security definer`, `search_path = public`; `set lock_timeout = '5s'`.

## Equivalence is the whole point — test first
`supabase/tests/58-notif-text-once.test.mjs`: load 0061's `_notif_text` under another name and require **identical**
`(title, body, open)` — including nulls / no row — for every notification kind, for **both locales** (ar, en), for push
and SMS channels where they differ, for ordinary and venue bookings, single and group bookings (incl. the partial-cancel
case from Plan 39), home visits, site visits, pet bookings, every booking status (so "no longer true → no row" cases match),
this-year vs next-year dates, and a business without an English name. Build the fixtures by queueing real notifications
through the existing triggers where possible; reuse helpers from `25-notifications`, `31-group-bookings`, `41-*venue*`,
`57-owner-rules`. Assert the comparison covered every `notification_kind` value that can reach `_notif_text`.

## Doc
Follow-ups doc: Plan 40 section; strike the audit's `_notif_text` near-copy item. "Not live yet: push 0062 (owner's yes)."
