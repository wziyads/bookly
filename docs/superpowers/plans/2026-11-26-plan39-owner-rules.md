# Plan 39 — Three small rules the owner decided (2026-11-26)

> Lighter mode: one implementer, one review. From the repo audit's smaller items; the owner chose each rule.

## 1. A staff member cancels only their own people in a group
**Today:** a linked staff member who cancels a group booking cancels the whole group, including people booked with
colleagues. **Rule:** a staff member (not the owner) cancelling a group booking cancels only the group's rows whose
`staff_id` is that staff member; the owner still cancels the whole group. Find the business-side cancel path (latest
`set_booking_status` and any group cascade, e.g. 0034 / 0043; grep `cancelled_by_business` and `group_id`). Keep every
other check and the notifications as they are (a partial cancel notifies as a single-row cancel does today — read how).

## 2. A no-show's time is bookable in the app too
**Today:** a booking marked `no_show` frees its time for walk-ins but stays blocked for app bookings. **Rule:** same for
both — a `no_show` booking no longer blocks a new app booking or appears busy in the app's slots. Find where app slots
and `create_booking` treat `no_show` as busy (`_slot_check`, latest `0047`; the staff/room exclusion constraints on
`bookings`; anything else listing busy statuses) and where walk-ins already don't, and make them agree. Make sure the
exclusion constraints cannot still refuse the insert (`staff_busy` / `no_room`); if a constraint must change, change it
safely in this migration.

## 3. A never-approved business's owner can delete their account with a recorded package
**Today:** `delete_my_account` refuses when a package exists for the owner's business even if the business was never
approved. **Rule:** packages of a business that is not `approved` (pending/rejected) don't block deletion. Keep the rule
for approved/suspended businesses. Find the check in the latest `delete_my_account` (grep).

## Migration `0061_owner_rules.sql`
Copy each changed function from its latest definition with only the stated change; keep `security definer`,
`search_path`, guards and grants. `set lock_timeout = '5s'`.

## Tests `supabase/tests/57-owner-rules.test.mjs`
1: staff cancels a group of two (one theirs, one a colleague's) → only theirs cancelled; owner cancels → all.
2: mark a booking no_show → an app booking at the same staff/time succeeds and the slot appears in `slots_on_date`;
walk-ins unchanged; a `confirmed`/`completed` booking still blocks. 3: pending business with a package → owner deletes
account; approved business with an active package → still refused as today.
Existing tests that assert the old behaviour: update them and say which.

## App
Check the app for code that assumes the old rules (e.g. a staff "cancel group" dialog wording, demo backend parity in
`apps/mobile/src/data/demo/`); mirror the rules in the demo backend; keep app tests green.

## Doc
Follow-ups doc: Plan 39 section; strike the three smaller audit items. "Not live yet: push 0061 (owner's yes)."
