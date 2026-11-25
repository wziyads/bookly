# Plan 35 — Guest SMS capped per booker; staff links saved all or nothing

> Lighter mode: one implementer, one review. From the repo audit (2026-11-25), items 2 and 3; owner chose "Fix 2 and 3".

## 1. Guest SMS cap (audit item 2)
**Problem:** booking for a guest queues an SMS to the guest's number right away plus 24 h / 2 h SMS reminders, with no
limit. One account made 3 guest bookings at one business with a stranger's number and queued 9 SMS; it can repeat at
every business, and cancel + rebook re-sends. Once Unifonic is live this is SMS spam under the "Bookly" sender.

**Fix (migration `0056_sms_cap_links.sql`):** in `_notify_booking` (latest: `0043_site_visits.sql`; grep to confirm),
before the guest branch queues SMS, count `guest_booked` notifications created in the last 24 hours for bookings with
the same `booked_by`. At **3 or more**, skip this booking's guest SMS: the `guest_booked` SMS and the guest's
`reminder_24h` / `reminder_2h` SMS (the `v_person` / `new.person_phone` rows). Pushes to the booker, the owner and staff
are unchanged; self, group and pet bookings are unchanged. Copy the function with only this change; keep its exception
guard, `security definer`, `search_path` and grants. Add `set lock_timeout = '5s'` like 0054/0055.

## 2. Staff links saved all or nothing (audit item 3)
**Problem:** `replaceLinks` in `apps/mobile/src/data/supabase/biz.ts` deletes all `staff_services` rows of a service (or
staff member), then inserts the new list in a second request. If the second fails, the service has no staff and
customers see no times. For a new service/staff member, tapping Save again after such a failure makes a duplicate.

**Fix:**
- Same migration: `set_service_staff(p_service_id uuid, p_staff_ids uuid[])` and
  `set_staff_services(p_staff_id uuid, p_service_ids uuid[])`, each one transaction: owner of that business only
  (`auth_required`, `forbidden`), every given id must belong to the same business (`invalid` otherwise), duplicates
  ignored, then delete the links not in the list and insert the missing ones. `security definer`, `set search_path =
  public`; revoke from public/anon/authenticated, grant execute to anon, authenticated (the repo's pattern).
  Respect whatever rules the table already enforces (read `staff_services` triggers/constraints and the site-visit
  rules in 0043 — e.g. a site-visit service's receivers are set only by `set_site_visits`; keep that refusal).
- App: `replaceLinks` calls the matching RPC (the business backend's untyped `rpc` helper); drop the `table` argument.
- Duplicates: in `saveService` / `saveStaff`, when the row was just inserted (`!input.id`) and the link save fails,
  delete that new row (best effort) before rethrowing, so a retry starts clean.
- Demo backend: the same rules for both functions (atomic is natural there).

## Tests
- DB `supabase/tests/52-sms-cap-links.test.mjs`: 3 guest bookings in 24 h by one booker queue guest SMS; the 4th queues
  no guest SMS (but still pushes); another booker unaffected; a self booking unaffected. Links: replace works; a
  foreign staff/service id → `invalid` and nothing changed; non-owner → `forbidden`; a site-visit service refused as
  today; grants/overloads.
- App: `replaceLinks` calls the RPC; a failed link save after a new insert deletes the new row.

## Doc
Follow-ups doc: a Plan 35 section (Built / Minors left / "Not live yet: push 0056 (owner's yes); regenerate types").
