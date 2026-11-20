# Follow-ups from Plan 1 (booking engine)

Plan 1 finished on 2026-11-21 at commit `062c4ea` (128 database tests, 7 date-library tests). Its final
whole-branch review left these items for later plans. Each later plan must pick up its section.

Migration files were renumbered at the end of Plan 1: `0001_reference` … `0012_search`, `0013_grants`,
`0014_slots_fix`; `0015_booking_limit` was added afterwards. The Plan 1 document still uses the older names.

## First deploy to a real Supabase project (Plan 2, first task)
- Run `supabase migration list` and confirm all 15 migrations apply. Check table privileges with `\dp` and
  that default privileges behave as in tests (functions get no default execute; tables need explicit grants).
- Load `supabase/seed/calendar.sql` as a deploy step: without it, every business that closes for prayer
  shows no slots. Data ends 2028-12-31.
- The test harness fails on any stray file in `supabase/migrations` (for example `.DS_Store`). Make it
  ignore dotfiles.
- A later `create extension` run by the migration role gets no default execute on its functions.

## Plan 2 — customer app
- **Calendar flooding:** the owner chose a cap of 3 upcoming bookings per account per business. Done in
  `0015_booking_limit` (`APP:booking_limit`; the app needs a translated message for it). Still to do:
  reject overlapping bookings for the same person, and require booking start times to lie on the slot grid.
- **After midnight:** slots after 00:00 belong to the previous business day, so "today" at 00:15 shows
  nothing for a shop still open. Query the previous day as well, or extend `available_slots`.
- **My bookings:** a customer cannot resolve staff or service names once the staff member is deactivated or
  the business suspended. Add a `my_bookings` function.
- Require a non-empty name for self and guest bookings (`name_required`); bound `notes` and name lengths;
  validate guest phone numbers.
- Tests still owed: a two-connection race test for the booking lock and the exclusion-error mapping;
  `slot_end` assertions; cancel boundary cases; search with inactive staff/services and combined filters.
- `search_businesses` has no paging and lists an approved business with no services when no gender is given.

## Plan 3 — business mode
- **Photo consent:** the owner can currently switch a staff member's photo to public. Once a staff row is
  linked, only that staff member may turn `show_photo` on (the owner may always turn it off). Keep the
  Storage bucket private and serve paths through the same rule.
- **Staff linking:** require `auth.users.phone_confirmed_at` in `link_staff_account`, and add a confirmation
  step so a user is not silently attached to every business that typed their number.
- `business_bookings` should return `busy_until`, `price`, `late_cancel`, and let the caller hide cancelled rows.
- Walk-ins take no phone number; correcting a mis-tapped completed / no-show is impossible; deleting staff
  or services that have bookings raises a raw database error (deactivate instead).
- Linked staff can read the `reason` of colleagues' time off.
- Decide what happens to existing bookings when staff are deactivated, time off is added, or shifts change.

## Plan 4 — admin panel and notifications
- Re-running the calendar generator overwrites admin edits to period end dates and duplicates periods whose
  start date was adjusted. Fix before admin date adjustment ships. Shifting Ramadan must also move the
  120-minute Isha rule. A city added by an admin has no prayer data.
- An approved owner can change the CR number, name, and category with no re-review.
- Changing `serves` as an admin does not create the missing section.
- PDPL account deletion needs an anonymising function (deleting a user currently fails on foreign keys).
- Add indexes used by the row-level-security checks (`staff(business_id)`, `staff(profile_id)`,
  `staff(phone)`, `services(business_id)`, `businesses(owner_id)`, `businesses(status, city_id)`).
