# Follow-ups from Plan 1 (booking engine)

Plan 1 finished on 2026-11-21 at commit `062c4ea` (128 database tests, 7 date-library tests). Its final
whole-branch review left these items for later plans. Each later plan must pick up its section.

Migration files were renumbered at the end of Plan 1: `0001_reference` … `0012_search`, `0013_grants`,
`0014_slots_fix`; `0015_booking_limit` was added afterwards. The Plan 1 document still uses the older names.

## First deploy to a real Supabase project (Plan 2, first task) — mostly done
- Done: all migrations apply on the hosted project (`supabase migration list` showed 17/17 in sync on 2026-11-21,
  after `0016` and `0017` were pushed in Plan 2).
- Open: the `\dp` check of table privileges on the hosted project was not run. The grants are covered by
  `supabase/tests/11-grants.test.mjs` against PGlite only.
- Done: `supabase/seed/calendar.sql` was loaded before Plan 2 started (see the Plan 2 document's state note).
  Data ends 2028-12-31, so it must be extended before then.
- Done: the test harness ignores dotfiles (`supabase/tests/helpers.mjs`; `00-migrations.test.mjs` plants a
  `.DS_Store` to prove it).
- Open: a later `create extension` run by the migration role gets no default execute on its functions.
- Do not run `supabase config push` with `supabase/config.toml` as a whole; only the `auth.sms` values were
  pushed, by hand.

## Plan 2 — customer app — done, with the items below left over
- Done, `0016_booking_inputs` (tests `13-booking-inputs`): overlapping bookings for the same person are
  refused (`person_busy`); start times must lie on the slot grid (`off_grid`; walk-ins may be off-grid);
  `name_required`, 80-character names and 500-character notes (`too_long`); guest phone validated
  (`invalid_phone`). Earlier: the 3-booking cap, `0015_booking_limit`; the app now translates
  `booking_limit` (`apps/mobile/src/lib/errors.ts`).
- Done, `0017_customer_reads` (tests `14-customer-reads`): `slots_on_date` fixes the after-midnight case and
  search follows the calendar date; `my_bookings` resolves staff and service names after deactivation or
  suspension; `search_businesses` has paging and no longer lists a business with no active service.
- Done, tests owed (`15-owed`, `14-customer-reads`): `slot_end` assertions, cancel boundary cases, search with
  inactive staff or services, combined filters.
- Open: the two-connection race test for the booking lock and the exclusion-error mapping (needs a real
  Postgres with two connections; PGlite has one). Moved to Plan 4.

## Items for later plans (from the Plan 2 final review)
- `search_businesses` with a day is expensive: add an early-exit helper and a cache for "available today".
- ~~`my_bookings` is capped at 50 rows and the app has no paging.~~ Done in Plan 41.
- ~~A customer can change gender in Profile while upcoming bookings keep the old gender.~~ Decided (owner,
  2026-11-21): allowed, with a warning first when the customer has upcoming bookings for themself. Done.
- ~~Migration `0018_person_lock.sql` must be pushed to the live project.~~ Done: pushed 2026-11-21, 18/18 in sync.
  Still owed: a two-connection race test for the per-account lock.

## Plan 3 — business mode (done, 2026-11-22)
- ~~Photo consent~~: once linked, only the staff member may make their photo public; the owner may hide it
  (0019, Task 1). Storage bucket `photos` is private and served through the same rule (0023, Task 13).
- ~~Staff linking~~: needs `auth.users.phone_confirmed_at` and the person's yes (`my_staff_invites`,
  `answer_staff_invite`; `link_staff_account` dropped) (0020, Task 2).
- ~~`business_bookings` fields~~: names, `busy_until`, `price`, `late_cancel`, a `conflict` flag, a staff filter and
  hidden cancelled rows (0021/0022, Tasks 3–4).
- ~~Walk-ins without a phone; no correction of completed / no-show; raw errors on delete~~: walk-ins take an optional
  phone; completed ⇄ no-show for 7 days; deletes of booked rows raise `in_use` (0019/0021, Tasks 1 and 3).
- ~~Staff could read colleagues' time-off reasons~~ (0019, Task 1).
- ~~What happens to bookings when staff, time off or shifts change~~: decided, they stay and are flagged "needs
  attention", with a count after each edit (Tasks 3, 9, 10).
- ~~An approved owner can change the CR number, name and category with no re-review~~ (moved from Plan 4): locked
  after approval (0019, Task 1).
- Not done in Plan 3: special Eid prices (no schema yet; partly: venues have dated overrides since Plan 17, ordinary
  services don't), ~~packages~~ (Done in Plan 8, 0032), staff uploading their own photo.

## Plan 4 — admin panel and notifications
- ~~Re-running the calendar generator overwrites admin edits to period end dates and duplicates periods whose
  start date was adjusted. Fix before admin date adjustment ships. Shifting Ramadan must also move the
  120-minute Isha rule. A city added by an admin has no prayer data.~~ Done in Plan 4a (0026).
- Changing `serves` as an admin does not create the missing section.
- ~~PDPL account deletion needs an anonymising function (deleting a user currently fails on foreign keys).~~ Done in
  Plan 6 (0030).
- Add the two-connection race test for the booking lock and the exclusion-error mapping (real Postgres).
- ~~Add a district filter to search.~~ Done in Plan 20.
- Replace the draft privacy text (`legal.privacyDraft`) with lawyer-checked text. A full draft for the lawyer is in `docs/privacy-policy-draft.md` (2026-12-07).
- Before the pilot: delete the `[DEMO]` rows (ids starting `de300000`) and the test sign-in numbers
  (`+966500000101`, `+966500000102`, code `123456`) from the live project, and replace the placeholder SMS
  provider with a real Saudi one (waits on the commercial registration and SMS sender name, spec §13).
  Until then only the test numbers can sign in. Owner decision (2026-11-21): the two test sign-in numbers stay
  on until the pilot.
- From Plan 3: ~~an admin approval screen (new businesses stay pending until then; admins have no update policy on
  `businesses` yet)~~ Done in Plan 4a (0026); ~~notify the customer when a business cancels~~ Done in Plan 4b (0027); an
  audit log of completed / no-show corrections; Eid special prices; ~~an Arabic photo-permission text in `app.json`
  (`expo-image-picker` plugin)~~ Done in Plan 5 (`locales/ar.json`); undo the live owner change on "[DEMO] Test Barber"
  (now owned by the `+966500000101` test account) before the pilot, with the other `[DEMO]` rows. Live test runs leave
  inactive `[DEMO] contract …` services on that business.
- Demo mode cannot show staff mode alone (one user who is also the owner); consider a sample linked staff member.

## Customer app — checks and clean-up before release (from Plan 2)
- On-device checks not yet run (list in `apps/mobile/README.md`): Hermes Intl and Hijri formatting on iOS and
  Android; right-to-left switch and reload in Expo Go; maps and call links; screenshots of every screen in
  both languages; live walk-through including a New York simulator time zone.
  (iOS, 2026-12-05: Hijri and Arabic dates format correctly in a native Release build on the simulator.)
- Verify the Ionicons font in a native (non-Expo-Go) build. The icon package's config plugin was removed from
  `app.json`, so check this before any store build.
  Checked 2026-12-05: a native iOS Release build (simulator, demo mode) shows the tab and category icons; Android still unchecked.
- A native Saudi reader must review the Arabic wording before release (spec §12), especially `errors.*` and
  the late-cancellation text. Known weak spots: `too_far` is awkward;
  `person_busy` says "you" but may be about a guest.
- ~~Offline sign-out fails: supabase-js keeps the local session on a network error (partly: auth-js now clears the
  local session first, but `supabaseBackend.ts:151-152` still throws).~~ Done in Plan 42.
- Auth edge cases: ~~`getSession` returns null for any non-network error including 5xx and 429~~ Settled: auth-js 2.119
  treats 5xx as retryable (the session is kept, `network`) and itself drops the session on a 429 once the access token has
  expired; ~~a stale session in `userId()` maps to `unknown` instead of `auth_required`~~ Done in Plan 42; ~~the AppState
  listener is never removed~~ By design: one client per app run (`data/supabase/client.ts`); ~~`AuthGate` unmounts the
  stack while the profile is in error, so navigation restarts after a retry~~ Done in Plan 42.
- Phone input: ~~"+966 05…" (trunk 0 after the country code) is rejected by `normalizeSaPhone`~~ Done in Plan 5;
  ~~weekly hours with start equal to end read as 24 hours~~ Done (`0003` refuses start = end, and so does the hours
  editor).
- Booking flow: the in-flight guard is per screen instance (the server's `person_busy` covers it); ~~two
  same-named guests at one start match the first row~~ Moot (`0016` refuses one name twice at overlapping times:
  `person_busy`); a failed sign-out after `auth_required` leaves the customer on Confirm with a message only (partly: Plan 42 — an offline sign-out now succeeds); ~~"today"
  does not roll over at midnight while a screen stays open~~ Done in Plan 43.
- Demo backend: it changes memory before the save succeeds; stored state is only shallowly validated.
- Profile: ~~the locale-sync flag is not reset on
  account switch~~ Done in Plan 44; ~~no test that a changed gender writes the browse gender~~ Done (`Profile.test.tsx`).
- Home: ~~the reference-data gate also blocks "available today"~~ Done in Plan 44; ~~the browse choice is not cleared on sign-out.~~ Done (privacy-signout-cleanup).
- Accessibility and theme: ~~the template splash and adaptive-icon colours clash with the theme~~ Done (2026-12-05: a plain
  «بوكلي» wordmark icon and splash in the app's green, cream and gold; swap in the owner's logo when there is one); ~~the danger
  button uses the background colour as its text colour~~ Done in Plan 5 (checked: the contrast passes); ~~field errors
  are not linked to inputs for screen readers~~ Done in Plan 43.
- The Plan 2 document (`docs/superpowers/plans/2026-11-21-bookly-wave1a-plan2-customer-app.md`) contains the
  project's publishable key in its state note. The key is public by design, but rotate it or remove the line
  if the repo is ever made public.

## From the device walk-through (2026-11-21)

Fixed on the branch: the app opened on the code screen instead of Home; Arabic dates had extra commas on the
iPhone engine; screens kept the old language when it changed without a reload; "1 results".

Still open:

- Not checked on a device: Android (no emulator), a development build (right-to-left switching and cold-start
  links can only be confirmed there, Expo Go overrides both), and the New York time-zone check (needs the Mac's
  own time zone changed; the test suite already runs in New York time).
- ~~A business's district and description exist in one language only, so English shows them in Arabic.~~ Done in Plan 52 (live after the 0063 push).

## UI refresh (warm and premium look, 2026-11-22)

Checked on the iPhone simulator in demo mode, Arabic, light and dark: Home, Search with a name typed (the spelling
لمسه finds لمسة), a business page, the "who" and time steps, my bookings, profile, the calendar and Manage.
Fixed on the branch: the inactive tabs could not be seen in dark mode (customer and business tab bars).

Still open:

- Migration `0025_discovery.sql` is live (pushed 2026-11-22; live contract tests 12/12, smoke ok). Measure
  `next_free_slots` on real businesses once there are some (it checks up to 7 days for up to 20 businesses per call).
- Expo Go's own gear button sits over the top corner where the business page's round back button and the screen
  titles are; check the corner in a development build, where the gear is not shown.
- Not seen on the simulator: a booking card in my bookings (the demo customer has none, and tapping through a
  booking needs screen control), and typing in the name field (the screenshots used a link; the tests cover typing).
- ~~Idea: the time step opens with no day chosen; it could open on the day of the earliest free time the card showed.~~
  Done in Plan 49 (it opens on the first day with a free time).
- ~~Search has no link parameter for a typed name (`/search?q=`)~~ Done in Plan 44.

## Plan 4a — admin mode inside the app (2026-11-22)

Checked on the iPhone simulator in demo mode (Arabic): the admin home with the waiting business, a business review,
Ramadan and Eid dates, the new-city form and category names. Fixed on the branch: the "waiting" tab label wrapped.

Still open:

- A web admin panel (Next.js, spec §10) for wave 1b, when disputes and refunds need a bigger screen.
- Migration `0026_admin.sql` is live (pushed 2026-11-22; live tests 18/18 including the admin contract, smoke ok).
  The `+966500000101` test account is an admin on the live project (owner's yes, 2026-11-22).
- Before the pilot, make the owner's own account an admin (`update profiles set is_admin = true where phone = …`)
  once real SMS sign-in works, and take admin away from the `+966500000101` test account with the other test data.
- Prayer data for the three seeded cities ends on 2028-12-31; a city added in the app gets about two years from the
  day it is added. Before then, re-run `generate-calendar.ts` with a later `--to` and save added cities again.
- `prayer_times.isha` is no longer read (Isha is derived from Maghrib and the Ramadan period). Keep it until the
  Ramadan periods cover every year that has prayer rows (a Ramadan without a period would get the 90-minute Isha).
- Check the reject/suspend reason box with the on-screen keyboard on a device (it now moves up with the keyboard).
- From the final review (minor): repeated period saves can drift past three days; the generator's "do nothing" also
  blocks corrections to rows nobody adjusted; SQL allows status moves the screens do not offer; ~~linked staff see the
  reason~~ Done in Plan 32 (owner 2026-11-25: the reason is for the owner only; done in `my_businesses` and the banner, the direct
  table read is a recorded gap); ~~a rejected owner gets no next step~~ Done in Plan 25; ~~Arabic plurals for a count of one ("١
  حجوزات")~~ Done in Plan 5; the live admin test suspends a real listed business for a moment (use a dedicated test
  business before the pilot).
- ~~The owner hears about approval or rejection only by opening the app; a message comes with Plan 4b
  (notifications).~~ Done in Plan 4b (0027).
- Not seen on the simulator (no screen control): the Profile entry, the reject dialog, and the owner's banner after
  a decision. The tests cover each.

## Plan 4b — notifications (2026-11-22)

Built: an outbox in the database with texts in the recipient's language, reminders 24 h and 2 h before, business
pushes, the daily agenda at 07:00 Riyadh, admin decisions to owners, push through the Expo push service every
minute (`pg_cron` + `pg_net`), and the device side (Profile → الإشعارات, tapping a notification opens its screen,
sign-out removes the device). Checked on the simulator: the app starts with the notification module in Expo Go and
Profile shows the card (push itself cannot reach a simulator).

Still open:

- The app is linked to the Expo project `@wziyas/mobile` (2026-11-22, `eas-cli init`; project id in `app.json`).
- Migrations `0027_notifications.sql` and `0028_notification_jobs.sql` are live (pushed 2026-11-22, owner's yes):
  `pg_cron` and `pg_net` are on, `notify-dispatch` runs every minute and `notify-agenda` daily at 04:00 UTC; live
  tests 19/19, smoke ok; the first runs skipped the live tests' cancelled bookings as expected.
- **Try it on a phone:** iPhone with Expo Go receives push once the project is linked; Android needs a development
  build (Expo Go dropped Android push in SDK 53).
- **SMS:** ~~messages are written to the outbox as `recorded` and never sent. Sending needs a Saudi provider
  (Unifonic or Taqnyat) and a registered sender name, which need the commercial registration (spec §13).~~ Done in
  Plan 11 (0035, in code; live sending waits on the owner's steps in `docs/sms-setup.md`).
- Expo push receipts (a second check minutes later) are not read yet; only the immediate tickets are, which already
  catch dead tokens.
- ~~Old outbox rows are never cleaned up; add a monthly job that deletes rows older than 90 days.~~ Done in Plan 5 (0029).
- No per-person notification preferences yet (all or nothing per device); WhatsApp comes in wave 1b.
- A booking's reminders are fixed at booking time; if bookings can be moved later, re-queue them on a move.
- From the final review (minor): ~~a late daily agenda still says "today"~~ Done in Plan 5 (0029); ~~the guest SMS
  carries the booker's own wording for their name (limit it before an SMS provider is wired)~~ Done in Plan 5 (0029); a
  pending-payment booking that becomes confirmed queues nothing (payments plan); ~~a booking made just over 24 h ahead
  gets its 24 h reminder minutes after the confirmation~~ Done in Plan 5 (0029); ~~clean up `push_messages` and
  `cron.job_run_details` too~~ Done in Plan 5 (0029); check on a phone that tapping a notification that starts the app
  opens the right screen; ~~create the Android channel before asking permission and give it an Arabic name~~ Done in
  Plan 5; ~~the card could open the device settings when notifications are refused~~ Done in Plan 5.

## Plan 5 — pre-pilot polish (2026-11-22)

Fixed: no 24-hour reminder minutes after a booking made just over a day ahead; a late daily agenda is skipped; the
booker's name in a guest SMS is letters only (at most 30); monthly clean-up of old notifications and daily clean-up
of the scheduler's history; the indexes for the row-level-security checks; Arabic counts (one, two, 3–10, 11+) in
the client list, calendar, affected-bookings notice and admin screens; Arabic digits in the demo-code hint; "أقرب
موعد" in the business card's screen-reader label; visible back buttons on Search and sign-in; "+966 05…" accepted;
the notifications card opens the device settings when refused and hides the button when it cannot help; the
Android channel is created before the permission prompt and named "الحجوزات"; the photo-library permission is
explained in Arabic and English, and the image picker no longer asks for the camera or microphone.
Checked and left: the danger button's text contrast (about 6:1 light, 11:1 dark) already passes.
Migration `0029_polish.sql` is live (pushed 2026-11-22, owner's yes; live tests 19/19, smoke ok; jobs `notify-cleanup` and
`cron-history-cleanup` active).
From the Plan 5 review (minor, left): the agenda's Arabic count and the gender-change notice use the 11+ form for 100+
(partly: since Plan 31 the gender-change notice takes the shared count rule, so 103–110 and 111+ read right; 100–102 and
200–202 still read the 11+ form); ~~the walk-in phone still rejects "+966 05…"~~ Done in Plan 31; the guest-name filter
drops accented Latin letters and joins words split by a line break; clean-up keys on `created_at`; check on the first
native build that the Arabic photo text appears (Expo may need `CFBundleAllowMixedLocalizations`); ~~the suspend notice
reads awkwardly for one booking~~ Done in Plan 31.

## Plan 6 — account deletion (2026-11-22)

Built: Profile → "حذف الحساب" with one confirmation; the database cancels upcoming bookings (the business is told),
removes the person's name and number from past appointments, deletes businesses' notes about them, unlinks a staff
entry (photo hidden), and deletes the sign-in account with its profile, device tokens and messages.

Still open:

- ~~An owner of an approved business, or of one with bookings, cannot delete the account; there is no way yet to close a
  business or hand it over, and the message says "contact the app team" with no address.~~ Done in Plan 54: the owner
  closes the business for good in the app, then deletes the account. (A registration never approved or booked goes with the
  account, as before. Handing a business over is still not possible.)
- ~~Photo files of deleted staff links and deleted registrations are listed in `storage_cleanup`; a service-role job
  (an Edge Function or a script) must remove them from Storage.~~ Done in Plan 16 (0040, `storage-cleanup`; the owner's
  secrets are still to be set).
- From the Plan 6 review (minor): ~~booking drafts in memory are not cleared by deletion;~~ Done (privacy-signout-cleanup); `late_cancel` is not set when
  deletion cancels a booking minutes before it starts; no delete button while the profile is incomplete; a booking
  made in another session during deletion fails it with an unknown error (retry works).
- Migration `0030_account_deletion.sql` is live (pushed 2026-11-22, owner's yes; the live `postgres` role may delete
  sign-in accounts; live tests 19/19, smoke ok).
- The privacy text must describe deletion and what businesses keep (part of the lawyer review).
- Deletion is final and immediate; no grace period or export of one's data yet.

## Plan 7 — reviews (2026-11-22)

Built: rating a completed visit (1–5 stars, optional text, within 30 days, once) from the booking screen; the
business page's reviews (average, count, latest reviews and the business's replies); `★ ٤٫٦ (١٢)` on cards; the
owner's reviews screen with public replies (More → التقييمات); the admin's reviews screen with Hide / Show; a review
request push two hours after a visit is marked completed; deleting an account deletes its reviews.

Still open:

- Migration `0031_reviews.sql` is live (pushed 2026-11-22, owner's yes; live tests 20/20, smoke ok).
- ~~The rating filter in search (spec §8.6) — needs another change to `search_businesses`.~~ Done in Plan 20.
- ~~Editing or deleting one's own review; a business reporting a review to the admins.~~ Done in Plan 55.
- Not seen on a device: the reviews section and the rating form (no screen control in this session).
- From the Plan 7 review (minor): ~~two simultaneous submits give "unknown"~~ Done in Plan 22; ~~the reviews section
  shows "no reviews yet" while loading~~ Done in Plan 22; ~~a review request still goes out when a visit is marked
  completed after 30 days or the business is suspended~~ Done in Plan 22; admin rows lack the ~~date~~, ~~service~~ and ~~reply~~ (date and reply done in Plan 24; the service in Plan 25);
  ~~the reply field starts empty when a reply exists~~ Done in Plan 22.

## Plan 8 — package tracking (2026-11-22)

Built: the owner records a package on a client's page (service, sessions, optional expiry, note) and can end it;
completing a visit for that number and service uses a session of the oldest open package, and correcting the visit
gives it back; the customer sees "باقاتي" on Profile; deleting an account removes the person from packages.

Still open:

- Migration `0032_packages.sql` is live (pushed 2026-11-22, owner's yes; live tests 21/21, smoke ok). The live contract run
  is close to the sign-in service's limit on code requests: new live cases should reuse an existing sign-in.
- Selling packages in the app (spec: "later"); adding sessions to an existing package; showing the remaining sessions
  on the business's booking screen; a package covering several services.
- Not seen on a device (no screen control in this session).
- From the Plan 8 review (minor): ~~an expired package shows no tag and "منتهية" (ended) reads like "expired"; a
  used-up package still offers "إنهاء"; the close dialog closes silently on failure; expiry presets are 30/90/180 days
  rather than calendar months; the customer's packages on Profile refresh only when the screen remounts.~~ Done in
  Plan 12.

## Plan 9 — home visits (2026-11-22)

Built: barbers and event services turn on home visits in Settings (radius, travel fee, travel time) and mark services
"متاحة كزيارة منزلية"; customers choose «في منزلي», share their location and an address; the radius is checked, the
fee added, and travel time blocks the staff member's calendar before and after; the business sees «زيارة منزلية»,
the address and a map link (owner and assigned staff only); account deletion clears the location.

Still open:

- Migration `0033_home_visits.sql` is live (pushed 2026-11-22, owner's yes; live tests 23/23, smoke ok). Any app build
  from this branch onwards needs it (it reads the new columns).
- ~~The search filter for home visits; marking home-visit services on the business page.~~ Done in Plan 20.
- Distance is a straight line, not driving distance; no per-staff home-visit availability.
- ~~The day's income ignores travel fees.~~ Done in Plan 12.
- Not seen on a device (no screen control in this session), including the location permission prompt.
- From the Plan 9 review (minor): ~~out of area is found only at Confirm; the business calendar does not draw travel
  time (a walk-in just before a home visit is refused while the slot looks free); a home visit can be cancelled until
  its start, after the staff member has left; the business detail has no total with the fee; reading the location has
  no timeout~~ Done in Plan 12; ~~the privacy line does not mention admins~~ Done in Plan 31 (copy made honest; admin
  reads kept).

## Plan 10 — group bookings (2026-11-22)

Built: event services turn on «حجوزات المجموعات»; a customer books 2–6 people (each with a name, gender and service;
«أنا» for one) together (a different staff member each) or one after another; all or nothing; one booking for the
three-booking limit, one cancellation, one set of customer messages, one review, and a guest never uses the booker's
package. My Bookings shows one card; the business calendar tags each person «مجموعة · N».

Still open:

- Done: migration `0034_group_bookings.sql` is live (pushed 2026-11-22, owner's yes). `group_bookings` is read with the
  business and settings rows (the separate read and `groupColumn.ts` are gone), the database types are regenerated, the
  group calls use the typed client, and the `groups` contract flag is on for the live runners (their group cases only
  read, book signed out, and check that the test barber is refused). Any app build from now on needs 0034.
- Home visits for groups; deposits for groups when payments arrive; editing a group (adding or removing a person).
- In "one after another" the same staff member may take everyone even when another is free; the confirm step does not
  show each person's time (the app does not know buffers).
- ~~A group that has partly ended can show in both upcoming and past.~~ Done in Plan 31.
- Not seen on a device.

## Plan 11 — real SMS through Unifonic (2026-11-22)

Built: booking SMS go through Unifonic (sender "Bookly") once the owner's key is in Vault; sign-in codes go through the
`send-sms` Edge Function via Supabase's Send SMS hook. Without the key nothing changes. Messages queued before the key
and the reserved test range `+96650000XXXX` are never sent. Owner's guide: `docs/sms-setup.md`.

Live (2026-11-22, owner's yes): `0035_sms_unifonic.sql` pushed and `send-sms` deployed (`--no-verify-jwt`); an unsigned
call is refused (`sms_failed`, nothing sent); `notify-dispatch` now also runs `collect_sms_results()`.

Still open (the owner's steps, in the guide): open the Unifonic account, register the sender name "Bookly" with the
commercial registration, set the secrets, turn on the Send SMS hook, sign in with a real number (step 8 is also the
first check that Unifonic accepts the booking-SMS request form), then remove the test numbers before launch.

From the Plan 11 review (minor): a pg_net timeout after Unifonic accepted a message can resend it up to twice; a
non-JSON 502 waits 10 minutes before the retry; permanent refusals are retried three times; the key, number and text
sit briefly in pg_net's request queue and Unifonic's reply in `net._http_response` (not client-readable).

## Plan 12 — wave 1b polish (2026-11-22)

Fixed from the Plan 8–10 minors: a home visit's free-cancel window and "too late" count from departure (the customer
sees «حان وقت خروج الموظف إليك» after it); out of area is shown as soon as the location is known; location reading gives
up after 15 seconds with a retry; the calendar shows «المغادرة …» and the detail the total with the travel fee; the day's
income counts travel fees; packages show Expired vs Ended, offer no "end" when used up or expired, keep the end dialog
open with the reason on failure, use calendar months for expiry, and refresh on Profile focus; a client's history leaves
out group guests.

Live (2026-11-22, owner's yes): `0036_polish.sql` pushed, types regenerated.

Still open (minor): ~~the customer never sees the departure time or the free-cancel deadline as a time~~ Done in Plan 34; if home visits
for groups ever ship, three places still count from the start; the expired tag uses the device clock.

## Plan 13 — pet clinics core (2026-11-22)

Built: the pet clinic category with a veterinary licence (checked, locked after approval, shown to the admin); pets on
Profile; booking for a pet; grooming priced by size; the clinic sees the pet only through its own bookings; at a clinic
the booker's gender is ignored and one section is used (staff keep their own gender).

Live (2026-11-22, owner's yes): `0037_pets.sql` pushed with `0038_hardening.sql`; live tests 29/29 (pets checks create
and delete a test pet).

Still open: ~~deleted photos are only queued (`storage_cleanup`) until the clean-up job (Plan 16) is live~~ Done in
Plan 16 (0040; removal waits on the owner's secrets); ~~vaccination records and reminders (Plan 14)~~ Done in Plan 14
(0039); minors from the review — ~~a walk-in on a size-priced service records the lowest price~~ Done in Plan 24 (new builds; older builds still record the lowest price); a
clinic changed to another category keeps size prices; the clinic reads pet details through cancelled bookings; the
owner's chosen size sets the price; ~~«اختر الموظف» at a clinic~~ Done in Plan 24; ~~the signed-out pet editor shows a bare error~~ Done in Plan 41; ~~photo path
always `.jpg`~~ Not a bug: every picked photo is re-encoded as JPEG (`features/biz/photos/pickImage.ts`, `SaveFormat.JPEG`). Approve the first real clinic only with this app build or later.

## Plan 15 — database hardening (2026-11-22)

Live (owner's yes, with 0037): `0038_hardening.sql` — eight RLS policies use `(select auth.uid())`, two functions have a
fixed `search_path`, 15 foreign-key indexes. Advisor after the push: auth RLS initplan 8 → 0, unindexed foreign keys
17 → 2 (`businesses.category_slug`, `businesses.city_id`, skipped on purpose).

Left as designed: RLS with no policy on closed tables; the `staff_public` definer view; security-definer functions that
check the caller; extensions in `public`; leaked-password protection (no passwords). Revisit with real traffic:
multiple permissive SELECT policies (admin + read) and unused indexes. Minors: `alter policy` instead of drop/create
next time; a `lock_timeout` for future migrations that touch hot tables (partly: only 0042 and 0043 use it).

## Plan 14 — pet records and reminders (2026-11-23)

Built: vaccines, check-ups and treatments in a closed table read and written only through functions; the owner sees,
adds (labelled «أضافها المالك»), edits their own and deletes any record; a clinic reads a pet's records once it has a
booking for the pet (not cancelled before the visit) and always its own, adds after a visit, corrects its own within 7
days; reminders at 09:00 Riyadh 7 days before and on the day (push, and SMS when the number is on the profile).

Live (2026-11-23, owner's yes): `0039_pet_records.sql` pushed; the `pet-reminders` job is scheduled at 06:00 UTC;
live tests 32/32 (record checks on).

Review fixes (before live): the reminder SMS names only the kind and the pet («موعد تطعيم لولو بعد ٧ أيام»), never the
record's free text; names and notes refuse control and direction-override characters; at most 200 records per pet; at
most 10 reminder pushes and 3 reminder SMS per owner a day (the day's own reminders first).

Owner decisions (as built until told otherwise): a clinic's read access starts with any booking that was not cancelled
before the visit — a no-show, an upcoming or an unpaid (`pending_payment`) booking counts — and does not end; it sees
other clinics' names on their records; any active staff member reads (a groomer too); a suspended clinic keeps reading
and adding, as suspended businesses keep managing their bookings everywhere else; no time limit after a visit for
adding a record.

Minors from the review: no date sanity on the server beyond "not in the future" (the app floors years at 1900); the
rendered reminder text is kept in `notifications.body` up to 90 days (deleted with the record or pet); no catch-up for a
missed day or a record added after 09:00 for that day's stage; walk-ins carry no pet, so no records from them; ~~record
sections hide on any error but a dropped connection — narrow to "function missing" now 0039 is live~~ Done in Plan 18;
~~a superseded record still shows «الموعد القادم» and overdue dates are not marked~~ Done in Plan 18;
~~`records.deleteClinicBody` assumes a feminine clinic name («أضاف هذا السجل: …» is safer)~~ Done (it now reads
«أضاف هذا السجل: …»); «لـ» before a Latin or «ال» pet name reads awkwardly; the plan names `0038_pet_records.sql` (the
file is 0039).

## Plan 16 — storage clean-up job (2026-11-23)

Built: an Edge Function `storage-cleanup` removes queued files (`storage_cleanup`: business and staff photos of deleted
accounts, photos of deleted pets) through the Storage API, 100 per run, oldest first; a job calls it every 15 minutes
through pg_net with a shared secret; rows are deleted only after Storage confirms removal or that the file is gone;
failed rows keep a code (never a path) and stop after 5 attempts; outages use no attempt. The business photo insert
policy now requires exactly `business/<business>/<file>`.

Live (2026-11-23, owner's yes): `0040_storage_cleanup.sql` pushed, `storage-cleanup` deployed (a call without the
secret is refused with 503), job `storage-cleanup` every 15 minutes; live tests 32/32. Queue empty at the push.

Owner steps still open (`docs/storage-cleanup.md`): set `STORAGE_CLEANUP_SECRET` in the function's secrets and the
Vault secrets `storage_cleanup_secret` and `project_url`; until then nothing is removed and the queue is kept. After
the first runs: check the queue drains and that the first run's `gone` count is not large (large means stop and ask).

Minors from the review: the single-file NoSuchKey branch is probably dead; the per-file fallback can exceed the
function's wall clock when Storage is failing (rows are retried); service_role can call the helpers over RPC (already
fully trusted); a path that always gets a 5xx is retried every run without using attempts; JSON array → text[] over the
live API and storage-js's network-error type are unverified until the first live run.

## Plan 17 — venues core (2026-11-23)

Built: the `venue` category (halls, istirahas, chalets) with sections' capacity, amenities, named sessions (may end the
next day), weekday/weekend prices per session and section, dated overrides (a price or closed; a closure always wins),
add-ons and versioned terms; customers book date → session → section(s) → guests → add-ons → terms, confirmed at once
and paid at the venue for now; an exclusion constraint keeps one section from two overlapping bookings; the owner's
settings and bookings list; the venue type in the admin list.

Live (2026-11-23, owner's yes): `0041_venues.sql` pushed; types regenerated; live venue checks on (with no venue listed
yet they check the functions' codes; the full walk-through runs once a venue is approved); live tests 35/35.

Review fixes (before live): a closure wins over any price on its days; venue SMS leave the owner's session name out;
a customer may add the other section to their own night.

Owner decisions (as built until told otherwise): a venue without terms takes bookings with nothing to accept; at most 3
upcoming bookings per venue per account; weekend = Thursday, Friday, Saturday dates; min notice = after today; only the
owner cancels for the venue (staff complete / no-show); no 2-hour reminder.

Next for venues (later plans): online deposits and payment/refund schedules, ~~site visits~~ Done in Plan 19,
Tabby/Tamara (need the payment gateway). ~~Pre-existing, all categories: service and business names reach booking SMS as
written — filter or leave them out of SMS like the venue session name.~~ Done in Plan 18 (0042).

Minors from the review: ~~the app's date search needs a gender and offers 60 days (venues need neither and book months
ahead)~~ Done in Plan 18; ~~the session editor saves session then prices separately (a failure can leave a duplicate
session)~~ Done in Plan 18; ~~the owner can cancel after the event ended (the customer gets a cancellation message)~~
Done in Plan 18 (0042); ~~session names are not frozen on bookings~~ Done in Plan 18 (0042); ~~the accepted terms text
is not viewable once a newer version is published~~ Done in Plan 18; ~~notification dates have no year or Hijri date~~
Done in Plan 18 (0042); ~~"earlier request was booked" can show the current draft~~ Done in Plan 31; ~~the Calendar tab
waits on settings for every business~~ Done in Plan 18; ~~«القاعة» is used for istirahas and chalets too~~ Done in
Plan 18; terms cannot be withdrawn; `venue_bookings.booked_by` has no delete action (as `bookings.booked_by`).

## Plan 18 — polish after waves 2–3 (2026-11-23)

Live (2026-11-23, owner's yes): `0042_polish.sql` pushed; types regenerated; live tests 35/35.

Built (`0042_polish.sql`): no business-written text in any customer SMS (service, session and record names
left out; the business named by its locked Arabic name, also in English SMS); notification dates carry the year (and in
Arabic the Umm al-Qura date) when it is not this year; venue bookings keep their session name; a business cannot cancel
an app booking after its end (walk-ins stay removable); the migration waits at most 5 seconds for a lock. App: venue
date search without gender up to 365 days; accepted terms readable from the booking; the session editor retry no longer
duplicates; the Calendar tab no longer waits on settings; pet record sections hide only when the functions are missing,
replaced and overdue records marked; venue copy by type (hall / istiraha / chalet).

Minors from the review: no truthful status for an app booking the business failed to host (owner's call); the year +
Hijri suffix makes some next-year SMS two segments; `42883` also covers server bugs (PGRST202 alone is "missing RPC");
the session editor retry after a lost price reply; a second query for the business category; Gregorian first in
notifications vs Hijri first in the app; stiff English place copy; the venue filter reuses the picker footer;
~~`venue.loadFailed` has no caller~~ Done in Plan 29; ~~`category=venue&today=1` holds today~~ Done in Plan 31.

## Plan 19 — venue site visits (2026-11-23)

Live (2026-11-23, owner's yes): `0043_site_visits.sql` pushed; types regenerated; live visit checks on; live tests
37/37 (the customer live suite now backs off up to four times when the auth service refuses a burst of code requests).

Built (`0043_site_visits.sql`): a venue's owner switches free site visits on (30/45/60 minutes, the staff
who receive visitors, their hours with the existing hours editor); customers book a visit from the venue page through the
ordinary slot flow («زيارة مجانية»; any section, any gender; one upcoming visit per venue); visits appear in My bookings
and the venue's Calendar tab, keep the ordinary reminders, are never reviewable and never late to cancel; the visit
service never shows where services are listed and only `set_site_visits` changes it; a visit stops being offered when
its last receiver is deactivated or removed.

Owner decisions (as built): visits bookable 14 days ahead like any slot (sessions 365); admin counts include visits.

Minors from the review: staff see colleagues' visits in the venue calendar but open only their own; ~~the visit-hours
hint promises prayer blocking even when the venue turned it off~~ (Done in Plan 23); ~~venue closed days and session
bookings do not block visit slots~~ (Done in Plan 23); ~~visitors count as clients in the Clients tab~~ Done in Plan 32
(owner 2026-11-25: keep them, tagged «زائر»); an ordinary service can still be inserted at a venue (no customer effect).

## Plan 20 — search filters (2026-11-25)

Built (`0045_search_filters.sql`): `search_businesses` takes a district (spellings such as «حي الصفراء», «الصفراء» and
«حى الصفراء» share one key), home visits only (businesses with home visits on, a location and an active home-visit
service for the chosen gender; the price and the day then count home-visit services and at-home slots) and a minimum
rating; `search_districts(city)` lists a city's districts. The app's filter sheet gains a district row (once a city is
chosen), rating chips and a home-visit switch, the business page tags home-visit services (only where the booking flow
offers a home visit), and the result count uses the Arabic count forms.

Live (2026-11-25, owner's yes): `0045_search_filters.sql` pushed after PR #27 merged; types regenerated; the live calls use the typed client; the live `filters` case is on and passed; live tests 32 passed, 1 skipped; smoke ok.

Minors from the review: the demo's day + home-visit check is stricter than the SQL when rooms block in-shop slots only;
the demo checks the rating range after `gender_required`; a shared decimal helper (`localDecimal` in
`features/pets/petText.ts` could move to `lib`; `ratingText` uses `toFixed(1)`); ~~a city change sends one search with the
old district (hidden by placeholderData)~~ Done in Plan 29; ~~district chips sort by label, so a label without «حي» sorts first~~ Done in Plan 43; demo
`priceOf` computed twice.

## Plan 21 — category colors on bookings and venue screens (2026-11-25)

Built (app only, no migration): each card in حجوزاتي draws its date tile in its business's category colors (`theme/DayTile.tsx`,
`categoryPalette`); venue bookings always in violet; the venue date picker's weekends in the venue tint. `MyBooking.categorySlug` comes from
the business in the demo and from one extra `businesses (id, category_slug)` read on live (RLS shows only what the customer could already
read; a suspended business or a failed read keeps the brand tile and never fails the list). Checked on the simulator in light and dark.

Minors from the review: My bookings now makes one more sequential request (cache the business → category map for the session if it ever
matters); the demo category test sits in `homeVisits.test.ts`; no near-midnight weekday test (checked by hand); venue labels keep the gold
accent next to the violet tile.

## Plan 22 — review fixes (2026-11-25)

Built (`0046_review_window.sql`): a duplicate review submit says `already_reviewed`; review requests are skipped at send
time after the 30-day window or for a business that is not approved, which also retires requests queued earlier. App: no
"no reviews yet" while loading; the owner's reply field starts with the reply, the button reads «تحديث الرد», the field
keeps the saved text, follows a reply changed elsewhere unless the owner is mid-edit, and is locked while saving.

Live (2026-11-25, owner's yes): `0046_review_window.sql` pushed after PR #30 merged; no type changes; live tests 32 passed, 1 skipped; smoke ok.

Minors left: ~~an unchanged "Update reply" re-saves and bumps `replied_at` (not shown anywhere)~~ Done in Plan 28; a suspended-then-reinstated
business never gets the skipped request back (the customer can still review from the booking screen); ~~`submit_review`
still accepts reviews for a suspended business (pre-existing)~~ Done in Plan 28.

## Plan 23 — site visits respect the venue's calendar (2026-11-25)

Built (`0047`): a site-visit slot is refused with `venue_busy` when the venue is booked for an event (a pending-payment,
confirmed or completed booking, any section) or closed (a whole-venue closure, by day or by a session's time, or every
section with a capacity closed at that time); a closure of some sections alone does not block visits; ordinary services are
unchanged. App: `venue_busy` reads «المكان محجوز أو مغلق في هذا الوقت. اختر وقتًا آخر.» and sends the customer back to the time
step like the other slot-gone codes; the visit-hours hint drops its prayer clause (`hoursHintNoPrayer`) when the venue does
not close for prayer; the demo venue applies the same rule to its visits.

Live (2026-11-25, owner's yes): `0047_visit_conflicts.sql` pushed after PR #31 merged, together with 0048 in order; types regenerated (adds `_venue_unavailable`). A read-only check found no upcoming site visit overlapping an event or closure.

Minors left: ~~overlaps made the other way round are not flagged: an event booked or a closure saved after a visit was booked
leaves the visit in place (the owner sees both in the Calendar tab and can cancel the visit, which notifies the visitor).
Candidate plan: warn or notify the owner when a venue booking or closure overlaps an upcoming visit.~~ Done in Plan 27.

## Plan 24 — clinic and admin polish (2026-11-25)

Built (`0048`): `create_walk_in` takes an optional `p_size`; on a size-priced service the walk-in records that size's price
(an unknown size, or a size on a service without size prices, is `invalid`). App: the walk-in form asks for a size
(chips with each size's price) on a size-priced service and keeps Save disabled until one is chosen; the booking flow's
staff step reads «اختر المختص» at pet clinics; admin review rows show the date and the business's reply. The business
backend is untyped by design, so the live call sends `p_size` (only when a size is chosen) without a types refresh.

Minors left: ~~admin review rows still lack the service name~~ Done in Plan 25; walk-ins still
carry no pet.

Live (2026-11-25, owner's yes): `0048_walk_in_size.sql` pushed right after 0047; types regenerated; `pg_proc` has exactly one `create_walk_in`, with six arguments. Builds from this branch onward send `p_size` for size-priced walk-ins.

## Plan 25 — a rejected business can resubmit (2026-11-25)

Built (`0049`): `resubmit_business(p_business_id)` moves a rejected business back to pending for its owner (anyone else is
`forbidden`, a business that is not rejected is `invalid`) and clears the reason; `admin_reviews` also returns
`service_name_ar` and `service_name_en`. App: while the business is pending or rejected the owner edits the Arabic name and CR (fixed once approved, and while suspended; the licence likewise) in Settings (the CR
is checked as at sign-up, Arabic-Indic digits accepted); a rejected business's owner
sees «عدّل البيانات المطلوبة ثم أعد الإرسال للمراجعة.» and «إعادة الإرسال للمراجعة» in the status banner (staff see no button),
and the business then shows as waiting for review; the booking confirm summary says «المختص» / «أي مختص متاح» at pet clinics;
admin review rows show the service name. A live admin list read before 0049 maps the missing service name to empty.

Minors left: ~~no push is sent on resubmission (the admin sees the business in the waiting list again)~~ Done in Plan 30;
~~the admin sees neither that a pending business was resubmitted nor its previous reason~~ Done in Plan 26; ~~a pending owner can change the name or CR while the admin is reviewing (approval does not pin the version reviewed)~~ Done in Plan 28; ~~no Arabic-name check on the live write path~~ Done in Plan 26 (`0050`).

Live (2026-11-25, owner's yes): `0049_resubmit.sql` pushed before PR #33 merged; types regenerated (adds `resubmit_business` and the service names in `admin_reviews`).

## Plan 26 — the admin sees a resubmission and its earlier reason (2026-11-25)

Built (`0050`): `resubmit_business` keeps the rejection note (it still sets pending and `status_changed_at`); the business guard lets
the resubmit through only while the note is unchanged, and checks the Arabic name for every writer: not empty, at most 80
characters, stored trimmed (`name_required`, `too_long`). Approval already clears the note, so an approved business never carries a stale reason.
App: the admin list row and the detail screen show «أُعيد إرساله للمراجعة» on a pending business with a `status_changed_at`, and its
note reads «السبب السابق» (rejected and suspended keep «سبب القرار»); `AdminBusiness` maps `statusChangedAt` (null before the
column is read). The demo resubmit keeps the note and stamps the time; its name rules already matched the server. The owner's pending banner still hides the note.

Live (2026-11-25, owner's yes): `0050_resubmit_context.sql` pushed before PR #34 merged; no type changes; live tests pass; smoke ok.

## Plan 27 — a site visit overlapped by a later event or closure needs attention (2026-11-25)

Built (`0051`): `_booking_conflict` gains a fourth alternative, `_venue_unavailable`, so a site visit comes back from
`business_bookings` with `conflict = true` while a venue booking or a whole-venue closure overlaps it, made before or after the visit.
At a business that is not a venue nothing changes. A flagged visit stays booked (no cancellation, no push): the owner decides.
App: the venue calendar's visit card shows «تحتاج متابعة» (red border and badge, as the ordinary booking card); the venue calendar reads
`?attention=1` and its chip lists only flagged upcoming visits across the booking window; after saving a closure the venue closure
editor counts every flagged upcoming booking in the window, like the other editors (not only those the closure uncovered), and shows
the "N upcoming bookings need follow-up" notice (a price override goes back as before).
The demo mirrors the server through the same `venueUnavailable` check against the venue's bookings and closures.
Accepted: the check is not limited to site visits, so an ordinary (non-visit) booking at a venue that an event or closure overlaps is flagged the same way.
Review fixes: the closure editor holds Save while it counts (one save, one back; a failed count goes back without an error), locks its
fields from Save on, and the venue calendar's attention view has its own hint and hides the range controls.

Minors left: ~~the closure editor's locked fields look editable (no dimming)~~ Done in Plan 29; ~~`DateInput`'s `disabled` does not
reach quick-choice children (no caller combines them yet)~~ Done in Plan 29; ~~`bookingsAhead` fetches its pages one after another
(`Promise.all` would cut the wait)~~ Done in Plan 29.

Live (2026-11-25, owner's yes): `0051_visit_attention.sql` pushed after PR #35 merged; no type changes.

## Plan 28 — approval pins the details reviewed; no reviews of a business that is not approved (2026-11-25)

Built (`0052`): `admin_set_business_status` takes the Arabic name, CR and vet licence the admin saw (`p_name_ar`,
`p_cr_number`, `p_vet_licence`, each optional); on approval the row is read for update and a sent value that no longer
matches is refused with `details_changed` (the licence compared as `''` when there is none); a rejection or suspension
ignores them, and the old three-argument call still approves as before. `submit_review` and `my_reviewable_bookings` need
the business to be approved, so a visit at a suspended, rejected or pending business is `not_reviewable` and drops off
«قيّم زيارتك» (reviewable again once reinstated, inside the 30 days).
App: approve and reinstate send the name, CR and licence the detail screen shows (`''` for no licence); in English, with an
English name in the banner, the screen also shows the Arabic name («الاسم بالعربية» / "Arabic name") the approval pins;
`details_changed` reads «عدّل صاحب النشاط بياناته أثناء مراجعتك. راجع البيانات الجديدة ثم قرّر.» and refreshes every admin
list (the detail screen and the home tabs) so the new details show at once; the owner's «تحديث الرد» stays off while the
text is empty or still the saved reply (spaces aside). The live call
sends the three values only when given, through the untyped rpc helper, so no types refresh. The demo admin refuses a
stale approval the same way, and the demo skips visits at a business that is not approved.

Minors left: a pending owner can still change the category through the API (not the app); category and city are not
pinned, nor the business phone and district the screen also shows; ~~after `details_changed` only the detail screen's list
refetches, so the admin home tabs show the old name until their next fetch~~ Done in Plan 28 (every admin list refreshes); builds before this one still approve without
pinning; ~~the demo checks `already_reviewed` before the business's status, so a reviewed visit at a suspended demo business
says «قيّمت هذه الزيارة من قبل» where live says `not_reviewable`~~ Done in Plan 29; an approval sends what the screen shows when pressed, so an
owner's edit that a refetch (opening and cancelling a reject or suspend dialog) already put on screen is approved without a prompt.

Live (2026-11-25, owner's yes): `0051` pushed after PR #35 merged, then `0052_review_approval_integrity.sql` before PR #36
merged; types regenerated (adds `p_name_ar`, `p_cr_number`, `p_vet_licence`); `pg_proc` has one `admin_set_business_status`,
with six arguments and four defaults. Builds from this branch onward send the details on approve and reinstate.

## Plan 29 — app polish (2026-11-25)

Built: the shared inputs look locked. When disabled, `Segmented` dims as a whole, `RadioList` dims its choices, and a `Field`
with `editable={false}` dims its box and prefix; labels are unchanged and nothing dims twice. One `DISABLED_OPACITY` in
`theme/ui.tsx`, which `Button` also uses; `accessibilityState.disabled` is as before. The venue closure editor's fields and
choices now look locked from Save on (they were already locked since Plan 27), and the `BizReviews` reply box dims while a
reply sends. A disabled `DateInput` dims its fields (through `Field`) and its quick choices, which take no taps and are hidden
from screen readers (no caller combines them yet). `CityEditor` shows an existing city's short English name as plain text, and
its hint only for a new city. `bookingsAhead` asks for its 31-day pieces at most four at a time (a small local pool, no new
dependency) and returns the same array as before: piece order, the server's order within a piece, each booking once; one
failing piece still fails the call. The search sends a district only with the city it was chosen in (`districtCity` in the
filter state), so a city change never searches the new city with the old district, and the sheet shows «كل الأحياء» from that
render on. The demo's `submitReview` refuses a booking that cannot be reviewed (a business that is not approved included)
before `already_reviewed`, as `0052` does; `invalid` and `too_long` still come first. `venue.loadFailed` had no caller (none
dynamic either) and is gone from both languages.

Minors left: after one piece fails, the pieces already in flight still finish (their answers are dropped; no new piece starts).

App only; no migration.

## Plan 30 — admins hear about a business waiting for review (2026-11-25)

Built (`0053`): a notification kind, `business_pending`. `_notify_business_pending` (after insert, or after update of status) queues one
push per admin, leaving out the business's own owner, when a business enters pending: on registration (`resubmitted: false`) or on
resubmission (`resubmitted: true`). A failure never undoes the write. A registration queues nothing when the same owner already had a
registration push (`resubmitted: false`) in the last 10 minutes, so a burst of sign-ups from one account pushes the admins once;
resubmissions are never held back (each needs an admin's rejection first) and never hold back another business's registration.
`_notif_text` (0046's, with only this branch added) reads «منشأة بانتظار المراجعة» / "A business is waiting for review", with
«سُجّلت منشأة {biz} وتنتظر قرارك.» / "{biz} registered and is waiting for your decision." or
«أعادت منشأة {biz} إرسال بياناتها للمراجعة.» / "{biz} resubmitted its details for review.", and opens `/admin/business/<id>`; it renders
nothing once the business is no longer pending or the recipient is no longer an admin. Dispatch is unchanged: `dispatch_notifications`
adds a `business` key only for `new_booking`, `cancelled_by_customer` and `daily_agenda`, so this push carries none. 45's resubmit test now
expects the admin's push in place of none.
App: no code. A tap opens `/admin/business/<id>` without entering business mode (`PushProvider` test); `AdminGate` already sends a
non-admin away.

Minors left: any move into pending other than from rejected is worded "registered"; a rejection and a resubmission within one
dispatch minute give two pushes; the business name in the push is its current Arabic name (English when set), which is not locked
while pending; the throttle's lookup has no index of its own (a partial index on `notifications (business_id, created_at) where kind =
'business_pending'` needs a later migration, since the enum value is new in 0053).

Live (2026-11-25, owner's yes): `0053_admin_review_push.sql` pushed before PR #38 merged; types regenerated (adds
`business_pending` to `notification_kind`); no function deploy.

## Plan 31 — bugs users can hit today; the doc brought in line (2026-11-25)

Built: a venue request found in My Bookings after a lost answer fills the done screen from the booking actually found
(`bookedSummary`: its date, session, sections, guests, price lines and terms version), never from the draft, so under
"an earlier request was booked" the card shows what was booked. My Bookings treats a group as one unit: it stays in
Upcoming while any of its rows is upcoming (its ended rows join it there, by start) and moves to Past only when every
row has ended. The walk-in form normalises the phone as the customer screens do (`normalizeSaPhone`: «+966 05…», «05…»
and Arabic digits all become +9665…); a number it cannot read shows `errors.invalid_phone` and is not sent. The
home-visit privacy line (`homePrivacy`) now names Bookly's support team, when needed, beside the owner and the visiting
staff member; admins still read every booking's location (support and disputes). `category=venue&today=1` searches
without a day: today is kept only where the filter offers it (`dayOffered`), and venues are booked from tomorrow.
`countForm` in `i18n/count.ts` is now the shared Arabic count rule: the gender-change notice picks its form with it
(103–110 read the 3–10 form and 111+ the 11+ form, as elsewhere), and the admin suspend notice (`admin.suspendBookings`)
has count forms of its own (one and two read naturally; English singular and plural); `admin.upcomingN` is gone (it had
no other caller). In the review's fix round: a lost venue request matches a booking only when it holds exactly the
sections asked for; the earlier notice also shows when the sections, guests or add-ons differ from the draft, in the
venue's own wording (`venue.earlierBooked`: the new choice, not the new time, was not booked); a group counts as "time
passed" from its last start, on its row and in its detail; and each bookings list waits for the other, so rows never
jump between them. The doc above now strikes 49 items that later plans had fixed or that no longer hold, and six of the
seven fixed here; four partly done items carry a "(partly: …)" note, the gender-change notice among them.

Minors left: a group cut by `my_bookings`' 50-row page shows only the rows on that page; the gender-change notice reads
100–102 (and 200–202…) with the "many" (11+) form, because its sentence has no fifth key for the form without tanween.
Owner's decisions (2026-11-25, check-in): site visitors stay in a venue's Clients tab, tagged «زائر» (Plan 19 minor;
built in Plan 32); linked staff see that the business is rejected or suspended but not the admin's reason, which is for
the owner (Plan 4a minor; built in Plan 32 in `my_businesses` and the banner); admins keep reading home-visit locations for support and
disputes, and the privacy line says so (done here).

App only; no migration.

## Plan 32 — site visitors tagged «زائر»; the admin's reason is for the owner (2026-11-25)

Built (`0054_visitors_reason.sql`): `business_clients` returns `visitor boolean` as its last column, true when every booking
counted for the client at that business (the rows the list already counts, cancelled ones included) is a site visit
(`services.kind = 'site_visit'`). Every other column, filter and order is as before; the function was dropped and created
again with 0022's grants. `my_businesses` sends `''` as the note on a linked staff member's rows, so staff see that the
business is rejected or suspended but not why; the owner's rows are unchanged. An old build ignores the extra column.
App: the Clients list tags a site visitor with a «زائر» / "Visitor" badge (the shared `Badge`), which a screen reader hears
after the name; the client detail header shows the same badge, since it reads the same `business_clients` row. The mapper
reads `visitor`, and a row without it (a live read before 0054) is not a visitor. `StatusBanner` shows the admin's reason
only to the owner; staff see the headline alone. The demo computes `visitor` the same way from its bookings and sends staff
an empty note.

Minors left: a linked staff member can still read `businesses.status_note` directly through the API (0013's table-wide
select and `businesses_read`, 0038); the app never reads it there. Closing it needs the note in its own table. A column-level
revoke was rejected: PostgREST's `RETURNING` on writes under column privileges could not be verified (a write that returns
the row could fail), and a per-column grant must name every other column, so each later column would need its own grant.
`50-visitors-reason` records the gap as a test to flip.
~~At a venue the tag marks nearly everyone: `business_clients` and `client_history` read `bookings` only, never
`venue_bookings` (0041), and a venue's customers can book nothing there but a site visit, so a customer who only booked a
hall is not in Clients at all, and a site visitor who went on to book the hall is still tagged «زائر» (the hall booking is
not counted). True since 0041 and unchanged here; listing hall customers in Clients is for the owner to decide.~~ Done in
Plan 33.

Live (2026-11-25, owner's yes): `0054_visitors_reason.sql` pushed before PR #40 merged; types regenerated (adds
`visitor` to `business_clients`); `pg_proc` has one `business_clients`, ending in `visitor boolean`.

## Plan 33 — hall customers appear in a venue's Clients (2026-11-25)

The owner's decision at the 2026-11-25 check-in ("list hall customers"). The plan file is not in the repo: the owner
asked for it to be removed, and the plan was followed from outside the repo.

Built (`0055_hall_clients.sql`): `business_clients` counts the business's `venue_bookings` (0041) with its `bookings`,
grouped by the number as stored, so a customer who only booked the hall is a client. Every hall booking with a number counts,
whatever its status: completed ones are visits (and the last visit), no-shows are no-shows, confirmed ones ahead are
upcoming, and the latest-starting row of either kind names the client (a hall booking by its `person_name`; the pet-booker
rule stays for ordinary rows). `visitor` is true only when the client has an ordinary booking, every one a site visit, and
no hall booking: any hall booking, even a cancelled one, ends the tag. Search, order, pages, columns and grants are as in
0054 (replaced in place). A new owner-only `client_venue_history(p_business_id, p_phone)` (`auth_required`, then
`forbidden`) returns one number's hall bookings in `business_venue_bookings`' (0042) columns, unmasked, every status, latest
first, with `client_history`'s grants. `set_client_note` (0022) also accepts a number that only has hall bookings there,
so a hall-only client can be given a note. `client_history` is unchanged.
App: the business backend has `clientVenueHistory`. Live, it calls the function and maps its rows with `venueBookings`'
mapper; since 0055 is live, a missing function is an error, not an empty list (the pre-push fallback was removed after review).
The client detail, at a venue only and for the owner, loads the client's hall bookings. It reads the category as the
calendar does: from the business list, else from the settings, waiting for them while the list has none. It loads them
(`bqk.venueHistory`, `useClientVenueHistory`) and lists them under «حجوزات المكان» / "Venue bookings" above the other
bookings. It reuses the venue calendar's card (exported as `VenueBookingCard`), and a tap opens `/biz/venue-booking/[id]`
with its day. The section waits and fails together with the history, and is left out when there are no hall bookings. A
hall-only client gets no empty «الزيارات والحجوزات» heading. Any other business never asks. At a venue, «زيارة» means the
site visit (the «زائر» tag), so the Clients rows and the detail header count completed bookings there: «حجز مكتمل واحد» / "1
completed booking" (`bizClients.doneN`) and «آخر حجز مكتمل» / "Last completed" (`bizClients.lastDone`). Every other business
keeps «زيارة» / "visit". The demo counts its hall bookings the same way in `clients()`, saves a note for a hall-only client
and filters its hall bookings by number in `clientVenueHistory`. In a venue registered in demo business mode, last night's
hall booking now belongs to the site visitor who comes tomorrow (خالد الشمري), so the sample shows one visitor tagged «زائر»
and one who lost the tag. Plan 32's demo visitor test now expects the hall customers in the list.

Minors left: old app builds show a hall-only client in Clients, and their detail shows the counts above an empty history,
until this build ships (nothing crashes, and notes save). In the detail, each hall booking card repeats the client's name
from the header (the card is the calendar's, reused as is). If neither the business list nor the settings can give the
category, the detail leaves the hall bookings out rather than show an error.

Live (2026-11-25, owner's yes): `0055_hall_clients.sql` pushed before PR #41 merged; types regenerated (adds
`client_venue_history`); `pg_proc` has one each of `business_clients`, `client_venue_history` and `set_client_note`.
## Plan 34 — the free-cancel deadline and a home visit's departure as a time (2026-11-25)

App only; no migration. A confirmed, cancellable booking (not a site visit) shows «الإلغاء المجاني حتى {{when}}» while the
deadline (`cancelFrom` minus the free hours; a group counts from its first start; a hall booking from its start) is ahead,
on the booking, group and hall screens; a home visit also shows «يخرج الموظف إليك {{when}}» until it leaves. `{{when}}` is
the day chip label (today / tomorrow / weekday and day) and the Riyadh time. After the deadline, or with 0 free hours,
nothing is shown: the cancel dialog already warns.

## Plan 35 — guest SMS capped per booker; staff links saved all or nothing (2026-11-26)

Built (`0056_sms_cap_links.sql`): `_notify_booking` (0043's text) counts the booker's `guest_booked` notifications of the last
24 hours before a booking for a guest queues its SMS; at 3 or more that booking's guest SMS is skipped (`guest_booked` and
the guest's `reminder_24h` / `reminder_2h` SMS). Pushes, self, group and pet bookings are unchanged; a cancelled booking
still counts, and a skipped SMS queues no row, so the cap is on SMS actually queued. `set_service_staff` and
`set_staff_services` (owner only: `auth_required`, `forbidden`; foreign or null ids `invalid`; duplicates ignored) replace
the links in one transaction; `check_staff_service` still runs (same section, else `invalid`). Because the functions run as
the database owner, 0043's link guard does not see them, so they keep its rule: `set_service_staff` for a site visit is
`forbidden`, and `set_staff_services` never adds or drops a visit's link (a visit among the ids is ignored). The app's
`replaceLinks` calls them through the business backend's `rpc`; a failed link save for a row just inserted deletes that row
(best effort) before rethrowing, so Save again makes no duplicate. The demo backend already validated before changing
anything and kept visit links; one test now pins that.

Minors left: two simultaneous guest bookings by one booker can both see a count of 2 and queue 4 SMS in all (bookings of
one person are rare to race). A client that does not send a null or foreign id never sees `invalid` from these functions.

Live (2026-11-26, owner's yes): `0056_sms_cap_links.sql` pushed before PR #45 merged; types regenerated (adds
`set_service_staff`, `set_staff_services`).
## Plan 36 (2026-11-26): the earliest free time stops at the first free slot

`next_free_slots` (Home/Search card) ran `slots_on_date` for every active service per business and day, building and
checking every slot only to take `min()`: on PGlite 10 businesses x 8 services x 3 staff took about 3.7 s (Supabase cuts
anonymous queries at 3 s). `0057_fast_next_free.sql` adds the internal `_first_free_slot(business, day, gender)`: it builds
the same unchecked candidates `slots_on_date` / `available_slots` build (same staff links, step, shifts of the day and the
previous day's after-midnight part, section/gender and pet-clinic rules, active non-site-visit services), orders them by
start and returns the first `_slot_check` accepts. One pure pruning: candidates before now + minimum notice or beyond
`max_days_ahead` are skipped (`_slot_check` would refuse them). `next_free_slots` is 0043's text with only that call
changed (same signature, 50-id and 14-day caps, grants). `slots_on_date` / `available_slots` are untouched. The same
benchmark now takes about 24 ms.

`53-fast-next-free.test.mjs` loads 0043's function as `next_free_slots_0043` and compares both inside one transaction
(one `now()`) over about 20 fixtures x genders x horizons, bookings filling the first slots one by one, cancellations and
time off, plus a speed check and the grants. No "Repo audit (2026-11-25)" section exists on this branch (it is in an
unmerged PR), so the slow-earliest-time item is not marked there; mark it done when that PR lands. The previous-day item
stays open.

Live (2026-11-26, owner's yes): `0057_fast_next_free.sql` pushed before PR #49 merged; types regenerated (adds the
internal `_first_free_slot`, which clients cannot execute). Live timing for its one business: 81 ms before, 70 ms after.

## Repo audit (2026-11-25) — open items

A whole-repo audit (read-only) confirmed every client-callable function checks its caller and has a fixed search path,
internal helpers are closed to clients, and no secrets are in the code. Items 2 (guest SMS cap) and 3 (staff links in one
transaction) were fixed in Plan 35. Still open, most important first:

- ~~**Earliest free time is slow** (`next_free_slots`, latest `0043`; the app refreshes it every 60 s on Home and Search,
  which is needed so a passed time leaves the card). It builds every slot of every service for the day and checks each
  before taking the earliest. Local PGlite: 10 businesses with 8 services and 3 staff took 8.6 s, 20 took 17 s. Live
  (2026-11-26, one approved business with one service and one staff member): 81 ms. A realistic business is likely a few
  hundred ms live, so a 20-card Search page nears the 3 s anonymous timeout once a city has real businesses. Fix: check
  candidate times in time order across services and stop at the first free one, instead of `min()` over every slot.~~ Done in Plan 36 (`0057`: stops at the first free slot; local 3.7 s → 24 ms).
- ~~**Every slot list also builds the previous day** (`slots_on_date`, `0033`): to catch shifts past midnight it builds
  the whole day before, then keeps only the after-midnight slots — about twice the work for the time step and day search.
  Fix: limit the previous day to the after-midnight window before checking slots.~~ Done in Plan 37 (`0058`: the date window is applied to the candidates before `_slot_check`).
- ~~Late cancellations are stored (`late_cancel`) but the business booking detail never shows them (the venue screen does);
  `MyBooking.lateCancel` is unused and the demo derives it from the clock.~~ Done (PR #48: the business booking detail shows the late-cancel badge).
- ~~A staff photo folder can fill up (3 files) after silent failed removals, blocking new photos; queue old paths in
  `storage_cleanup` from the database as pet photos do.~~ Done in Plan 38 (`0059`).
- ~~`_notif_text` has near-copy blocks for venue and ordinary bookings~~ (done in Plan 40, `0062`); `_queue_venue` still copies
  `_queue` (left as is: separate trigger paths, nothing changes it).
- ~~Dead code: `BizPlaceholder` and `biz.placeholder`, `categoryTint` (only its own test), `iconNames`.~~ Done (PR #47).
- ~~Smaller ones noted by the audit: a no-show frees its time for walk-ins but not app bookings; a pending owner with an
  API-recorded package cannot delete their account; a staff member who cancels a group also cancels colleagues' people.~~
  Done in Plan 39 (`0061`); `profiles.full_name` had no length limit: ~~done~~ (`0060`: at most 80, as the app's NAME_MAX; live 2026-11-26, owner's yes).

## Plan 37 (2026-11-26): the time step stops building the whole previous day

`slots_on_date` (`0033`) called `available_slots` for the previous day and for the day itself, running `_slot_check`
(about 15 queries) on every candidate of both and dropping rows afterwards. `0058` inlines available_slots' candidate,
check, grouping and `_booking_end` text for the two days as two grouped branches joined by `union all`, with the date
window moved onto the candidates before `_slot_check` (previous day: start at or after the date's 00:00 Riyadh; the day
itself: before the next 00:00). Same signature, result, grants and order; a start time present in both days' candidates
still comes out as two rows, ordered previous-day branch first (the old order for such ties was unspecified; it is now
fixed to what the old plan produced). Test 54 compares the new function with 0033's text row for row over the fixtures
of test 53 plus home visits, chosen staff and shifts ending or starting at midnight. Local: one date 340 ms → 160 ms.
**Live (2026-11-26, owner's yes): `0058_slots_prev_day.sql` pushed before PR #50 merged; same signature, no type changes;
the live service lists its slots as before (53 over three days).

## Plan 38 (2026-11-26): old staff and business photos are queued for clean-up

Storage allows 3 files in a staff folder (12 for a business), and the app's best-effort removal of an old file can fail
unnoticed (`remove()` reports failure in its reply), so a staff folder could fill up and refuse new photos. `0059` mirrors
pets (`_queue_pet_photo`): `staff` queues the old `photo_path` (bucket `photos`, `on conflict do nothing`) after an update
that changes it (old not null) and after delete; `business_photos` queues its path after delete. Trigger functions are
`security definer`, fixed search path, closed to clients. A path the app already removed is handled by the job: Storage
lists only files it removed now, the rest count as gone and their rows are settled as done. The app's immediate removes
stay. Test 55. The job itself still needs the owner's secret (`docs/storage-cleanup.md`); queuing is correct either way.
Live (2026-11-26, owner's yes): `0059_photo_cleanup.sql` pushed before PR #51 merged; no type changes; the three
triggers are present and their functions closed to clients.

## Plan 39 (2026-11-26): three small rules the owner decided

1. A staff member (not the owner) who cancels a group booking cancels only the group's people booked with them
   (`set_booking_status`, from 0043); the owner still cancels everyone still to come. The booker is told once per cancel action
   (rows told in the same transaction count once), and a partial cancel reads "part of your booking (n of total)".
   The staff dialog says so (`bizCal.cancelGroupStaffBody`); the demo backend does the same.
2. A `no_show` no longer blocks an app booking or its slot: `_slot_check` (from 0047) drops it from both busy lists, as
   walk-ins (0048) already did. The `bookings` exclusion constraints (0033) never covered `no_show`, so none changed; two
   live bookings still cannot overlap, and a no-show turned back into completed fails `staff_busy` / `no_room`.
3. Packages of a never-approved business no longer block deleting the owner's account: the refusal came from the
   services' in-use guard (0032) during the cascade, not from a check in `delete_my_account`; the function (from 0041)
   now deletes the owner's businesses' packages first. Approved or suspended businesses are still refused (`owns_business`).

Test 57; `31-group-bookings` updated (a staff member's cancel no longer reaches the colleague's person).
Live (2026-11-26, owner's yes): `0061_owner_rules.sql` pushed before PR #53 merged; no type changes.
## Plan 40 (2026-11-26): notification texts written once

`_notif_text` (`0062`) now works out each booking's facts once (venue or ordinary: the status the text must still be true of,
start, person name, link, business, session/service label, time phrase), and one shared set of texts renders
booking_confirmed, the reminders, cancelled_by_business (incl. the partial-cancel text), new_booking and
cancelled_by_customer for both. Guest, review, agenda, business and pet kinds are untouched. Pure refactor: test 58 loads
0061's function under another name and requires identical `(title, body, open)`, no-row cases included, over every
notification kind. `_queue_venue` was not merged.
Live (2026-11-26, owner's yes): `0062_notif_text_once.sql` pushed before PR #54 merged; no type changes; live notices
render as before (cancellations and approvals with text; notices of since-cancelled bookings none).

## Plan 41 (2026-12-02): older bookings in Past; the signed-out pet screen

Built:
- `myBookings` and `myVenueBookings` take an `offset`; pages are `MY_BOOKINGS_PAGE = 50` rows (`p_limit`, `p_offset`).
- The Past tab reads both lists as infinite queries with a "show older bookings" button (and an error with a retry for a failed page).
- `holdPast` (`features/bookings/pastPages.ts`) shows a loaded row only when no unloaded page could belong in front of it,
  de-duplicates by id, and keeps a group back until all its people are loaded; a failed venue list never hides the others.
- `BookingDetail` and `VenueBookingDetail` look a booking up in every loaded past page.
- The signed-out pet screen shows the sign-in prompt (returning to the pet) instead of a bare error.

Minors left:
- Upcoming bookings still read one page of 50; the per-business limit of 3 keeps that far off.
- ~~A booking older than the loaded pages, opened from a notification, still reads "not found".~~ Done in Plan 48.

App only; no migration.

## Plan 42 (2026-12-02): signing out and staying signed in on a bad network

Built:
- `signOut` resolves when the server call fails but no session is stored any more (auth-js removes the local session
  first); it still throws while a session is stored.
- `userId()` maps a network failure to `network` and any other auth error (a dead stored session) to `auth_required`, so the
  app drops to signed out instead of showing `unknown`.
- `AuthGate` keeps the app mounted under the profile retry view (hidden from screen readers and touch), so a retry that works
  returns the customer to the screen they were on, for example the booking Confirm step.

Minors left:
- A sign-out that fails while a session is still stored (a storage error) still shows an error on Profile.
- The retry view covers the app with the theme background; the app's own header and tabs sit hidden underneath.

App only; no migration.

## Plan 43 (2026-12-02): midnight rollover, form errors for screen readers, district order

Built:
- The real clock hands out a new `now` once per Riyadh day: a timer set for just past Riyadh midnight, and a check when the
  app returns to the foreground (timers pause in the background). Open screens re-render, so a time step left open over
  midnight stops offering yesterday as «اليوم». A fixed test clock sets no timer and no listener.
- `Field` gives its input the error as the accessibility hint (a caller's own hint shows while there is no error) and the
  error line is a polite live region, so VoiceOver and TalkBack read the error.
- The filter sheet sorts districts by name with a leading «حي» / «حى» ignored (`districtSortKey`); the value sent is still
  the chip's full label.

Minors left:
- ~~Fields on other screens that show an error outside `Field` (a bare `Txt`) are still not linked to their input~~ Done in Plan 45 (announced as they appear; see ALLOWED in theme/errorText.guard.test.ts for the few left as plain text).
- Districts still compare as Arabic text only; a name written in Latin letters sorts by the `ar` collation rules.

App only; no migration.

## Plan 44 (2026-12-05): Home keeps «متاح اليوم», search by link, language sync per account

Built:
- Home renders as soon as the browse choice is ready. A failed or loading cities or categories list stays inside the parts
  that need it: the city chips are hidden until cities load, and the categories section shows the loading or the error with
  a retry. «متاح اليوم» shows whatever happens to them.
- `/search?q=` opens Search with that name typed and searched from the first render (trimmed, at most 100 characters; a
  blank or non-text value counts as absent). Clear filters clears it too.
- `useSyncLocale` remembers the profile id it last sent for, so a second account signed in on the same run gets its saved
  language fixed once, and an account already sent for gets nothing more.

Minors left:
- ~~`Loading` inside the categories section keeps its large padding; it is not restyled for the section.~~ Done in the small
  fixes of 2026-12-06 (`Loading compact`).
- ~~Cities and categories share one error and one retry, so a cities failure also hides categories that did load (and
  the other way round for the city chips).~~ Done in Plan 48.
- ~~A `q` that arrives while Search is already open (a link opened on the same screen) is not applied; only the first value is.~~ Done in Plan 48.

App only; no migration.

## Plan 45 (2026-12-05): error messages screen readers announce

Built:
- `ErrorText` in `theme/ui.tsx`: the danger-coloured text in an alert live region (Android reads it), plus an
  `announceForAccessibility` call on iOS when it appears or its text changes. Same colour, variant and place as before.
- 63 error lines in 43 screens switched from a bare danger `Txt` to `ErrorText` (failed saves and loads, refused actions,
  validation messages, the venue "nothing free" lines, the affected-bookings notice).
- `theme/errorText.guard.test.ts` fails when a `<Txt … color={colors.danger}>` appears in a screen outside a short
  allowlist, so new bare danger lines do not come back.

Minors left:
- Four files stay plain `Txt` in the allowlist: the home-visit "needs a location" hint in Settings and the Search
  "gender required" state (both standing states shown from the first render), the "remove" button label in the group
  PeopleStep (not an error), and the admin business "not found" state.
- The same error repeated (a second failed save with the same text) is not announced again; the text does not change.

App only; no migration.

## Plan 46 (2026-12-05): Confirm says when free cancellation is already over; the done screen starts at the top

Built (both found on the iPhone simulator in demo mode):
- Booking a slot that starts inside the business's free-cancel hours no longer promises free cancellation. The ordinary,
  group and venue summaries (Confirm and done) show a late note in the accent colour in place of the rule line
  (`booking.lateOnBooking`, `booking.lateOnBookingHome`, `venue.lateOnBooking`). The moment is `freeCancelUntil`
  (exported from `CancelBooking.tsx`, not duplicated) against `useClock()`; at exactly that moment it counts as late, and
  with 0 free hours there is no note. `VenueSummaryData` gained `start` (the session's ISO start), filled by `VenueFlow`
  and `bookedSummary`.
- The done view and each step of the booking, group and venue flows now key their `<Screen scroll>`, so each mounts a
  fresh `ScrollView` at the top (the check mark was cut off under the status bar, and a step opened at the last one's offset).

Minors left:
- A home visit is checked against the slot's start, not the departure, which the client does not know before booking.
  It can only miss a late case near the edge; it never warns wrongly.
- The note reflects the time the screen renders, so a done screen left open can change its line as the clock moves on.

App only; no migration.

## Plan 48 (2026-12-05): an old booking opens from a notification; a search link while Search is open; Home's two lists apart

Built:
- `BookingDetail` and `VenueBookingDetail` fetch older past pages, one at a time, until the booking is found. An ordinary
  group also keeps going until all `groupSize` people are loaded (a null `groupSize` counts as complete). `Loading` shows
  meanwhile. A failed page sets `isError`, which stops the fetching: the screen shows the error, and its retry asks for
  that same page again (`isFetchNextPageError`). When the pages run out, the screen reads "not found" (or shows the people
  there are). A booking in upcoming or on the first page fetches nothing more.
- `Search` applies a new `q` while mounted: the typed box and the searched name both take it. The same link again, a blank
  one or a non-text one changes nothing, so the customer's typing is kept.
- `useReferenceData` adds `citiesLoading`/`citiesError`/`retryCities` and `categoriesLoading`/`categoriesError`/
  `retryCategories`, and keeps the combined fields, so `Filters` is untouched. Home hides the city chips only for a cities
  problem, and the categories section shows loading, error and retry for categories only. A failed cities list shows the
  error and a retry chip in the hero in place of the chips (found in review: React Query has no focus refetch wired in
  this app, so without it the chips could stay missing all session). Each retry refetches only its own list.

Minors left:
- ~~React Query's focus manager is not wired to `AppState`, so no query refetches when the app returns to the foreground.~~ Done in Plan 50
  Wiring it would refetch every stale query on each return, so it needs its own look.
- A group in which the pages run out with people still missing shows the people loaded. The server cannot produce
  this: `group_size` counts every row of the group, and every row is in exactly one of the upcoming and past lists.
- A link that repeats the `q` already applied (after the customer changed the box) is not applied again; params alone
  cannot tell it from a re-render.

App only; no migration.

## Plan 49 (2026-12-05): the time step opens on the first day with a free time

Built:
- `useFirstFreeDay` (booking) probes the day chips in order while no day is chosen, through React Query `fetchQuery` with
  the same keys and functions as `useSlots` / `useGroupSlots` (shared `slotsQuery` / `groupSlotsQuery` in `state/queries.ts`),
  and selects the first day with at least one start through the step's own `onDay`. `TimeStep` and `GroupTimeStep` use it
  and show `Loading` in place of «اختر يومًا» while it runs. The group step waits for its query (people ready).
- A day the customer picks, or one already set (coming back from Confirm), is never probed or replaced. Unmount, a change
  of the query inputs (service, staff, home visit; the group's people) and a failed probe stop the probing, with no
  retry. Each day is probed once per run; probing stops at the first free day. If no day is free, or a probe fails, the
  step stays as before: no day and «اختر يومًا».

Minors left:
- The venue flow has its own calendar and is unchanged.
- ~~The day chip row does not scroll to a selected chip that is off screen; the date heading under it names the day.~~
  Done in the small fixes of 2026-12-06.
- A fully booked business costs up to 14 requests per opening.
- The found day is requested twice: once by the probe, then again by `useSlots` on mount, because the default
  `staleTime` is 0. No visible effect; a longer `staleTime` on the probe would risk a stale "has slots" answer.
- If the day resets to null with the same inputs after a probe found one, «اختر يومًا» shows instead of `Loading` until
  the new probe ends. No current flow does this: the midnight reset also changes the day chips, which starts a fresh run.
- Checked on the iPhone simulator in demo mode at 22:29 Riyadh: today had no free time left, so the step opened on «غدًا»
  with its times; tapping «اليوم» then kept today and showed its empty state.

App only; no migration.

## Plan 50 (2026-12-05): data refreshes when the app comes back

Built:
- `AppProviders` subscribes to `AppState` and tells React Query's `focusManager` when the app is active
  (`setFocused(state === 'active')`). Stale queries that are on screen refetch on return: a booking the business
  confirmed meanwhile, a time that was taken, a business's list of bookings. The listener is removed on unmount,
  and `focusManager.setFocused(undefined)` hands control back to React Query's default check. Web is not subscribed
  (React Query uses `visibilitychange` there).
- Audit of screens that copy query data into local state: every form seeds its fields once with `useState(existing?.x)`
  and is keyed by a stable id (`existing?.id`, `business.id`, `member.id`, `phone`, category slug) and gated on
  `isPending` (true only before the first data), so a refetch with changed data never resets typing. A test on
  the city editor covers this. The `Onboarding` prefill is a one-time ref. The booking flows drop an unavailable
  slot through the existing stale path.

Minors left:
- Every query that is on screen refetches on return, so a long absence costs one request per active query. The infinite
  Past list refetches every loaded page in order, so a customer who has loaded many pages pays for all of them.
- ~~There is no refetch on reconnect (no NetInfo): a phone that comes back online while the app stays open keeps its old data
  until the next foreground or pull.~~ Done 2026-12-06 with `expo-network` (the owner's yes): `AppProviders` feeds React Query's
  `onlineManager`. Requests are never paused while offline (`networkMode: 'always'`): a screen shows its error and a tapped booking
  fails at once, instead of loading for good or being sent later.
  - Left: on Android "back" means Android has confirmed the internet works. On a network where that check is blocked, nothing
    refetches by itself, as before.
  - It is a native module, so an app built before it needs a new build, not only an update.
- A form whose record is deleted elsewhere shows the not-found state on return, taking its unsaved text with it.
- Checked on iOS (native Release build, simulator, demo mode): icons and Hijri dates, see above.

- iOS reports `inactive` for system alerts, permission prompts and Control Center, so each inactive-to-active pair
  refetches the stale queries that are on screen.
- Retries and `refetchInterval` now pause while the app is in the background (React Query treats it as unfocused).
- A failed background refetch now leaves the old data on screen with no error shown. Screens show `ErrorState` only
  when nothing has loaded yet (`isLoadingError`), so typing and the booking steps survive a failed refetch on return.
  Inline errors next to data (retry buttons on pets and records, a failed next page) already kept their content.
- `BookingDetail` and `VenueBookingDetail` no longer get stuck on Loading when a refetch is in flight while they ask for
  an older page (`fetchNextPage({ cancelRefetch: false })` joins the refetch); the effect now waits on `isFetching`.
  No test for this one: it needs a controlled in-flight refetch.

App only; no migration.

## Plan 51 (2026-12-05): switching language restarts the app instead of crashing it

Built:
- Switching between Arabic and English in a native build (not Expo Go) sometimes crashed in `jsi::Value::~Value`
  on Hermes' background queue while `reloadAppAsync()` tore the JS runtime down. Cause: in react-native-worklets 0.13.0
  the main runtime leaves `WorkletRuntimeRegistry` only when Hermes finalizes its `WorkletRuntimeCollector`, on the same
  queue as the finalizers that ask whether it is still alive (upstream software-mansion/react-native-reanimated#11018,
  fixed in worklets 0.14).
- `patches/react-native-worklets+0.13.0.patch`, applied by `patch-package` from the root `postinstall`:
  `WorkletRuntimeRegistry::markRuntimeDead`, called from `WorkletsModule.invalidate`
  on iOS and `invalidateCpp` on Android. React Native invalidates every TurboModule, and waits for all of them, before it
  destroys the runtime, so cached values are freed without running their destructor, as in 0.14.
- No JavaScript change. Expo Go uses its own native worklets, so the demo is unaffected.

Minors left:
- Remove the patch (and `patch-package`, and the `postinstall` script) when Expo's SDK moves to worklets 0.14 or later;
  `patch-package` fails the install if the patch no longer applies, and its file name carries the version.
- Android is patched the same way but has not been run on a device.
- EAS Build should apply the patch too (`npm ci` at the workspace root runs the root `postinstall` before prebuild and
  `pod install`), but the repo has no `eas.json` yet: on the first EAS build, check that its install log shows
  `react-native-worklets@0.13.0 ✔`.
- The race cannot be shown absent, only not reproduced. Checked 2026-12-05 in a Release demo build on the iOS simulator:
  8 switches, alternating Arabic and English with browsing (Home → a category → a business → back) between each; every
  switch reloaded into the new language in the same process, and no new crash report appeared.

App only; no migration.

## The empty strip above the tabs (2026-12-06)

Built:
- `AboveTabs` (`src/theme/ui.tsx`), set by the customer and business tab layouts: a `Screen` over a tab bar no longer leaves room
  for the phone's bottom bar, which the tab bar already does. It was counted twice, so Profile, Management and the other tab
  screens stopped 34 points above the tabs and their content was cut off there. Screens without tabs are as before.

## Changing the number on the code screen; level switches (2026-12-06)

Built:
- The code screen has «تغيير رقم الجوال» ("Change the mobile number"). A mistyped number had no way back except the phone's own gesture.
  The number screen keeps what was typed.
- `Toggle` centres its switch beside the label (React Native puts every switch at the top of its row). The search filters use `Toggle`
  too, instead of their own copy of it.

## Plan 52 (2026-12-05): a business's district and description in English too

Built:
- Migration `0063_business_en_text.sql`: `businesses.district_en` and `description_en` (`text not null default ''`). Owners edit
  both (the `_guard_business` lock of 0049 covers neither). `search_businesses` and `search_districts` (0045), `my_bookings`
  (0043), `my_venue_bookings` (0042) and `admin_businesses` (0041) are dropped and created again, each its latest text plus
  `district_en`, with the same `security definer`, `search_path` and grants. `search_districts` returns both labels per
  district key (the English one is the most common non-empty spelling, else ''); the filter still matches by the Arabic key.
- App: `districtEn` / `descriptionEn` through types, mappers and the demo seed; the search card, business page, booking
  "where" step and filter chips use `localName` (English when given, else Arabic). The settings form has two optional
  English fields with a hint; the admin business detail shows the English district next to the Arabic one.
- Live gate: `EN_TEXT_LIVE = false` in `src/data/supabase/enText.ts`. While false the live backend neither selects nor
  writes the new columns and `capabilities.enText` is false, so the settings form hides the English fields. The demo has it on.

Minors left:
- Registration asks only for the Arabic district.
- Existing businesses show Arabic until their owner adds English.
- The admin cannot edit a business's English text, and `admin_businesses` returns no description, so the admin detail shows
  the English district only.
- The booking detail screens show no district today, so only the booking flow's "where" step changed there.
- In English the district chips sort by the label shown, so districts with no English text (shown in Arabic) come last.

Needs the 0063 live push, then `EN_TEXT_LIVE = true` and regenerated types.

Live (2026-12-11, owner's yes): 0063 to 0070 pushed in one step, in order; types regenerated; `EN_TEXT_LIVE = true`.

## Arabic letters cut at the edge of a text (2026-12-06)

Built:
- `letterRoom` (`src/theme/tokens.ts`), on every `Txt` and on the status badge's line: 6 points of vertical padding and
  the same negative margin. A text cuts off whatever leaves its box, and IBM Plex Sans Arabic's letters use more than the
  height the font declares, so the dots under a final «ي» («الملف الشخصي», «العتيبي») and the damma of «أُلغي» were cut. Raising
  the line heights enough would have made every text 15 to 25% taller; this moves nothing.
- Text typed into a field was never cut.
- Checked on the iPhone simulator by comparing Home and Profile before and after, pixel by pixel: only the cut dots changed, and
  the line under «متاح اليوم» on Home is 6 points higher. That heading is the only row that lines a text up with a button by
  their baselines; the layout engine made it about 7 points too tall, and now it makes it about 1.

Minors left:
- ~~With the phone's largest accessibility text sizes (more than about twice the normal size) the dots can be cut again.~~ Text now stops growing before that ("Large text" below).

## Small fixes (2026-12-06)

Built:
- Home's English greeting says "Good afternoon" from noon to 17:00 Riyadh (it said "Good evening" from noon); Arabic keeps
  «مساء الخير» from noon. Lost from `keep-going-1127` (7ec589e), ported again.
- `DayChips` scrolls a day chosen for the customer (the first free day of Plan 49, or one kept when coming back from a
  later step) to the middle of the row, kept within the row's ends. A chip the customer taps is already in view, so the
  row does not move under the finger. Right to left uses the layout's x as it is: on iOS the layout and `scrollTo` count
  from the same edge. Checked on the iPhone simulator in Arabic (Release demo build): a first try that turned the offset
  around for right to left scrolled to the row's far end, so it was taken out.
- `Loading compact` (a smaller vertical padding, no stretching) for a spinner inside a section; Home's categories and
  «متاح اليوم» use it. Screens keep the full-screen one.
- The clock and battery are light again over Home's header and a business's cover on iPhone (they were black on green). On iOS
  react-native-screens answers for the status bar and does not ask `StatusBar`, so `LightStatusBar` also sets the root stack's
  `statusBarStyle`. Checked on the iPhone simulator (Release demo build).
- A card's rating number is in the ordinary text colour (gold on white was 2:1), with the gold star before it in Arabic too.

Minors left:
- ~~Android right to left is not run on a device (no emulator).~~ Run on the Android 16 emulator (2026-12-10): fine.
- In Expo Go on iPhone the status bar stays black on the green headers: Expo Go's own settings do not let an app change it.

## Plan 53 (2026-12-06): signed-in-only functions closed to visitors

Built:
- Migration `0064_signed_in_only.sql`: `revoke execute ... from anon` on 53 functions that already raise for a visitor (admin,
  customer, staff and business-owner functions). A visitor now gets `permission denied` (PostgREST answers 401 to the `anon`
  role) before a function runs, so a mistake inside one cannot expose anything. Bodies and `authenticated` grants unchanged.
- Kept open to `anon`: browsing (`search_businesses`, `search_districts`, `available_slots`, `slots_on_date`, `next_free_slots`,
  `group_slots`, `venue_availability`, `business_reviews`, `review_summaries`) and the helpers that row-level-security and
  storage policies call (`is_admin`, `is_business_owner`, `is_business_staff`, `is_business_visible`, `staff_business_id`,
  `photo_readable`, `photo_insertable`, `photo_writable`, `pet_photo_writable`), plus `normalize_phone` (a pure helper).
- One difference from the plan: `unregister_push_token` stays open to `anon`. 0027 deliberately lets a signed-out device remove
  its own token (a session that expired before sign-out), so the device stops receiving the previous person's notifications;
  closing it would break that. It deletes only the row holding the exact token the caller sends.
- DB test `40-function-grants.test.mjs`: an exact matrix of which public functions `anon` and `authenticated` may execute (functions
  installed by an extension are skipped). A function added later and not in the matrix fails the test. Existing tests that
  expected a visitor to hear `auth_required` from a closed function now expect `permission denied` (`expectVisitorRefused` in
  `helpers.mjs`); the grant assertions in 08, 31, 33, 34, 36, 38, 39, 40, 48, 50, 51 and 52 follow.
- App check (Task 2): no screen calls a closed function without a session. Business and admin calls go through `userId()` first;
  customer screens are behind `SignInPrompt` or `status === 'ready'` (My bookings, booking detail, venue booking detail, profile,
  packages, pets, reviews); `useMyBusinesses` and `useMyInvites` run only when `status === 'ready'`, so nothing waits on app start
  for a session. Sign-out removes the push token before it ends the session (and works signed out, as above); account deletion
  checks the session, then deletes. `createBooking`, `createGroupBooking`, `myBookings` and `cancelBooking` do not check the
  session first, so a visitor who got there would reach the server and be refused with 401, which `ok()` maps to
  `auth_required` as before (unit test added). `smoke-live.mjs` now accepts `permission denied` for the signed-out checks.

Minors left:
- `staff_public` is flagged by the advisor as `SECURITY DEFINER`. That is deliberate: it is the public face of `staff`, showing
  only name, title, gender and an allowed photo, for approved businesses and active staff.
- `btree_gist` and `pg_net` are installed in the `public` schema (advisor warning). Moving them means dropping and re-creating
  them, which is low value for the risk. The `btree_gist` support functions are also executable by `anon` on the live database
  (the matrix test skips extension functions); they are operator internals, not data.
- Leaked-password protection (advisor warning) does not apply: sign-in is by phone code only.

Needs the 0064 live push (the owner's yes).

Live (2026-12-11, owner's yes): 0063 to 0070 pushed in one step, in order; the smoke check's signed-out calls now answer `permission denied`.

## Plan 54 (2026-12-06): an owner can close their business, then delete their account

Built:
- Migration `0065_business_closed_status.sql`: the `closed` business status (alone, because Postgres cannot use a new enum value
  in the transaction that adds it). `0066_close_business.sql`: `businesses.owner_id` nullable; `closing_summary(business)` (owner
  only: upcoming bookings and hall bookings, a group once; packages with sessions left); `close_business(business)` (owner only,
  from any status, `invalid_transition` once closed): locks the business row, sets it closed, cancels the upcoming `confirmed` and
  `pending_payment` bookings and hall bookings as `cancelled_by_business`, so the existing triggers tell each customer once (push
  and SMS); past and started bookings and all packages stay. `_guard_business` (copied from 0050) lets only `close_business`
  set `closed` (through `app.close`) and nothing take it away, for an admin who owns the business too; it refuses every owner edit
  of a closed business, and lets `delete_my_account` clear its row (through `app.close_clear`). `_refuse_when_closed` (a trigger on
  `packages`, `staff` and `services`): a closed business sells no package and adds no service or team member (`forbidden`). `admin_set_business_status` (0052) refuses a closed business
  (`invalid_transition`) and the value `closed` (`invalid`). `create_walk_in` (0048, not 0043) checks the status again under the
  lock; `create_booking`, `create_group_booking` and `create_venue_booking` already check it after theirs.
- `delete_my_account` (0061): `owns_business` now only for a business that is not closed and is approved or suspended or has a
  booking. A closed business with a booking, hall booking or package stays by name only: no owner, phone, address, location,
  description, photos (files queued), staff link, number, photo or time off, no client notes or package notes, and no phone, notes
  or home address on its bookings; a closed business with none of those goes with the account.
- App: `capabilities.closeBusiness` from `CLOSE_BUSINESS_LIVE = false` (`src/data/supabase/closeBusiness.ts`). More has the
  owner's last button, «إغلاق المنشأة نهائيًا», which reads `closingSummary` and then opens the dialog (body, upcoming count,
  packages count); after closing, the closed banner, the owner's line, and the customer-side queries refreshed. `StatusBanner`
  has a `closed` headline; the Manage tab of a closed business has nothing to add and no hours or settings, and its client pages
  no new package; Profile offers «سجّل منشأتك» again once every business is closed. Delete account shows "close it first" with the
  gate on, above the button (below it the text was past the screen's edge), and tells the owner of a closed business that its name
  stays in its customers' records; the admin has a `closed` tab (five tabs, labels shrink to fit on one line) and a closed business's detail has no
  decision buttons. The demo backend has the same rules and codes; `biz.contract.ts` has a `closing` case (demo only: a live case
  registers a business that can never be deleted).
- Every use of `businesses.owner_id` was checked for a null owner (see the header of 0066).

Minors left:
- The owner of a closed business can still change or remove its existing services, team, photos, packages and client notes until
  the account goes; only the business row is locked and nothing new is added. Marking an ended visit completed or no-show works.
- A closed business keeps its names, district, CR number and veterinary licence (the CR is the owner's company registration
  number). Clearing them is a decision for the owner.
- A customer's own notes on a booking at a closed business go with the owner's account (the notes column is cleared for the
  whole business, as the plan says).
- From the review, left as they are: the count in the dialog includes walk-ins, who cannot be told; a customer with several
  upcoming bookings gets one notice for each (a group one in all); «Book again» on an old visit to a closed business leads to "not
  found"; open packages at a closed business stay in «باقاتي»; closing at the same moment as another change to the same bookings
  may fail once, and a second try works.
- A staff member of a closed business still sees it in business mode (with the closed banner); once the owner's account is gone
  the staff link is cleared and it leaves their list.
- The live contract case for closing is not run (see above); after the push, close one throwaway business once by hand.
- The five admin tabs were measured, not seen on a device: IBM Plex Sans Arabic 16pt puts «Suspended» at 81pt and «Approved»
  at 70pt against about 68pt a tab on a 390pt-wide phone, so the labels shrink (down to 75%). Seen on the Android emulator (2026-12-10/11): in Arabic
  they fit; in English they shrink as measured and stay readable; at the largest text they wrap to two rows.

Needs the 0065 and 0066 live push, then `CLOSE_BUSINESS_LIVE = true` and regenerated types.

Live (2026-12-11, owner's yes): 0063 to 0070 pushed in one step, in order; types regenerated; `CLOSE_BUSINESS_LIVE = true`. The live `closing` case stays off (a live registration cannot be deleted): close one throwaway business by hand once, with the owner's yes.

## Plan 55 — reporting reviews, and a say over one's own (2026-12-06)

Built:
- Database (`0067_review_reports.sql`, tests in `61-review-reports.test.mjs`): `report_review` (customers, the business's owner and staff; on
  one's own review only the business's reply; the same report twice does nothing; 20 a day, then `too_many_reports`), one `review_reported` push per admin when a review
  gets its first open report (`_notif_text` renders it only while a report is open and the recipient is an admin), `my_review`,
  `delete_my_review` (not a hidden one, so an author cannot undo an admin's decision), the word filter `_review_text_ok` on `submit_review`
  and `reply_to_review` (`bad_words`; the seeded words in `review_words`, whole words or a pair after `_ar_norm`, with و، ال، يا، وال in front), and for the
  admins `admin_reviews(.., p_reported)` with `reports`, `reasons`, `author_blocked`, `admin_keep_review`, `admin_remove_reply` (the business cannot
  reply to that review again: `reply_locked`), `admin_set_reviewer_blocked`; hiding or showing also handles the open reports. A blocked author has no reviewable bookings, gets
  `not_reviewable` and no review request.
- App: `capabilities.reviewReports` from `REVIEW_REPORTS_LIVE = false` (`src/data/supabase/reviewReports.ts`). A quiet report button on
  every review (business page and the owner's reviews) with a reason dialog; «تقييمك» on the booking (and the group's booking) with
  delete behind a confirmation; the rule under the rating form; the admin's reviews screen with the reported and all tabs, the report
  count and reasons on a row, and keep, hide or show, remove the reply, block or allow the author; `src/lib/contact.ts` and Profile's contact
  buttons. The demo backend has the same rules and codes (one open report is seeded), covered by the shared contract tests.

Minors left:
- Nobody can tell which review is one's own on the client (no function returns an author's id), so the report button also shows on
  one's own review; the server refuses it (`forbidden`) and the dialog shows the generic error.
- The delete dialog's "you can write a new one" line goes by the visit's age (30 days), as the server does; it does not know a
  visit to a business that is no longer approved can no longer be rated.
- The report dialog has no copy for "choose a reason", so the send button stays off until one is chosen.
- The word list is data (`review_words`); changing it is one SQL statement, and the demo list in `reviewWords.ts` is a copy to keep in step.
- The live contract cases for reports and the admin tools only read and try what the server refuses; they run once the gate is on.
  (On since #91; the admin ones run only with `LIVE_ADMIN=1`, which needs a live admin test number.)
- ~~Seen on the simulator with the largest text sizes: Home's category names are cut («خدما / ت ال…») and «عرض الكل» touches its section's title.~~ Fixed ("Large text" below).

Needs the 0067 live push, then `REVIEW_REPORTS_LIVE = true`; the owner decides which contact to publish (`CONTACT` in `src/lib/contact.ts`).

Live (2026-12-11, owner's yes): 0063 to 0070 pushed in one step, in order; types regenerated; `REVIEW_REPORTS_LIVE = true`; the live review-report cases are on. `CONTACT` is still empty: the store review asks for published contact details.

## Large text (2026-12-06)

The owner's choice at the 2026-12-06 check-in: go through the main screens with the phone's largest text sizes.

Built:
- `maxGrowth` (tokens): how far each text grows with the phone's setting. Titles 2 times, headings 2.2, body 2.5, small 2.75. React Native
  grew everything by the same factor, up to 3.1, so Home's headline filled the first screen, a word per line. `Txt` and `Field` apply it;
  a text can pass its own `maxFontSizeMultiplier` where a column is narrow (the venue calendar's weekdays, the date tile).
- `useTextGrowth(variant)`: how large that text is now, for layouts that change with it. Home's categories go from three to a row to two,
  then one. `Segmented` gives each choice the width of its words and wraps. A cover's icon steps aside for the text on it.
- The business page's cover grows with the name, which slid under the clock and the back button.
- Rows with a title and a button, or a label and an amount, wrap instead of running off the screen.
- Buttons, chips and switches keep a little room above and below their letters.
- Jest's window has double-size text; `jest.setupAfterEnv.js` sets the normal size, and `src/theme/largeText.test.tsx` covers the large one.

Checked on the iPhone simulator in Arabic and English, customer, business and admin screens, at five sizes. At the normal size ten screens were
compared with the version before, pixel by pixel: only the words in the two-way switches moved, by less than a point.

Minors left:
- The tab bar's labels do not grow. The iPhone's own tab bars do not either: they show a large version while a tab is held.
- A field's hint text is shrunk by iOS to fit one line, so it is smaller than the text typed into it. Android cuts it with «…» instead
  (the search box in English at the largest text: «Type a salon, spa or busin…»). The field's label above it says what to type.
- ~~Not looked at on Android, whose largest setting is 2 times.~~ Looked at on the emulator (2026-12-11): see "Android, before the first run".

## Android, before the first run (2026-12-07)

Read through without an Android tool on the Mac:
- The steps of a booking, a group booking and a hall booking are one page to the router, so Android's back button would have left the whole booking. It now goes one
  step back, like the link on the page (`StepHeader` in `src/features/booking/parts.tsx`). Covered by tests only.
- Already handled: the notification channel, `geo:` links, live regions, dialogs that close with back, dates without the Hijri calendar.

First run (2026-12-10), the demo build without live keys (`assembleRelease`, arm64) on an Android 16 emulator, in Arabic:
- The build refused the permission texts in `locales/*.json`: they are Info.plist keys, and Android's lint stops at translations with no default. They now sit
  under `"ios"`, which Expo writes only to the iPhone (checked with its own `getResolvedLocalesAsync`: the iPhone gets the same texts, Android none).
- `android.blockedPermissions` leaves out drawing over other apps and the storage access; `android.allowBackup: false` keeps the stored sign-in out of phone backups.
  The badge permissions in the build come from `expo-notifications`.
- Phone numbers showed as "966500000101+": `writingDirection` is read on iOS only. `Txt` has `ltr`, which on Android wraps the text in an LTR isolate; used
  wherever a phone number or a city's code is shown.
- The keyboard covered the field being typed in, on a page (the booking's notes) and in a dialog (the reason for a rejection): Android 15 and later draw the app
  under the system bars, and the window no longer shrinks for the keyboard. `Screen` and `ConfirmDialog` make room for it themselves on Android
  (`KeyboardAvoidingView` with `padding`). Seen fixed on the emulator.
- A label sized to its own text could lose its last word: the pet type chip «حيوان آخر» showed «حيوان», the booking's button «تغيير إلى: لم يحضر» showed
  «تغيير إلى: لم». Android's default line breaking ('highQuality') moved the last word to a second line the label had no room for, when the width was just
  enough. `Txt` (and the status badge) use `textBreakStrategy="simple"`, which iOS ignores. Seen fixed, and long paragraphs still wrap as before.
- Also fine: choosing a photo (Android's own picker; the app sees only the picture chosen), registering a business, and business mode's calendar, clients,
  manage, more and a booking's details.
- Fine as they were: right to left, the font, the home screen, a business, a hall, the pet clinic, search, sign-in and the profile form, a whole booking,
  my bookings, the profile, the admin panel with its five tabs, and the back button inside a booking (step 2 to step 1, then out).

Large text (2026-12-11), the emulator at its largest setting (2 times; Android 14 and later grow big letters less than small ones, so body text is about 1.76 times):
- Labels sized to their own text still lost their end: «ذكر» showed «ذك», «حيوان آخر» showed «حيوان». The cause under the line breaking above: apps that
  target Android 15 or later get TextViews that size text by the ink of its letters (`useBoundsForWidth`), while React Native measures each Text by the
  letters' spacing. A final «ر» has a tail that reaches past its spacing, so the drawn text did not fit the measured width and its end moved to a hidden line.
  React Native 0.88 does not set it either way (`TextLayoutManager` has the method but never calls it). The app's config plugin
  `plugins/withAndroidTextBounds.js` gives the theme a text style with `android:useBoundsForWidth` false, so drawing uses the same widths as measuring;
  Android 14 and older ignore it. Measured on the emulator: the same widths before and after, now with every letter; the tails are not clipped.
- The tab names ran into the phone's gesture bar: Android grows them with the text size (iOS keeps them one size and shows them magnified on a
  long press), but React Navigation keeps the bar 49 points tall. `useTabBarStyle` (`src/theme/tabBar.ts`) grows both tab bars with the names on Android.
- An amount could break across lines, «٣٠» at the end of one and «ر.س» on the next: `formatSar` joins them with a no-break space.
- Also fine at that size: home, a business, a booking's first step, my bookings, the profile, search, a new pet, the admin panel and its categories,
  registering a business, and business mode's calendar, clients, manage, more, walk-in, settings, closures, reviews and photos. At the normal size
  nothing changed. The customer screens in English at that size were fine too.

Names for TalkBack (2026-12-11): on 24 screens (customer, admin and business, with a booking's, a client's and a service's details) every element
that can be pressed has a name, its own or its text's (read from the screen's accessibility tree with uiautomator).

Left for the first real phone: notifications, maps and call links, and the keyboard on Android 14 or older (the review's one open question:
if the system still shrinks the window there, the room made for the keyboard could be doubled).
Minors: ~~a text field's own direction on Android (a business phone typed with "+" in the settings) still follows the page; `TextInput` has no `writingDirection` there.~~
Tried 2026-12-11 on the emulator: «+966500000101» typed into the business phone shows in order, focused or not. React Native's Android `TextInput` indeed reads
no `writingDirection`, but Android lays the field out right; nothing to fix. Check it again on the first real phone.

## App Store check (2026-12-07)

Built:
- `docs/app-store-checklist.md`: what Apple asks for, what is ready, what the owner arranges, and drafts of the privacy answers, the reviewer's notes
  and the store listing. `docs/privacy-policy-draft.md`: the policy in Arabic and English, from what the code does, with questions for the lawyer.
- Profile links to the privacy policy, signed in or not; before, only the sign-up form did. The policy page has a back button (it had none).
- Permission texts: photos are also for a pet, and the visiting team uses the location to find the customer. `app.json` and `locales/en.json` are kept equal by a
  test. The exact-location upgrade, which the app never asks for, is off (`locationFullAccuracyPermission`), and the encryption question is answered.
- The signed-out Bookings and Profile pages scroll, so the sign-in button can be reached in large text.

Minors left:
- Nothing reports a business's photos or description, only reviews. Businesses are approved before they appear, but photos can change afterwards (guideline 1.2).
- The app has no notice for a changed privacy policy; `profiles.consented_at` records when someone agreed, not to which version.
- The live database is in Mumbai (`ap-south-1`): the lawyer decides whether it may stay. Moving means a new Supabase project in another region.
- ~~Google Play's rules are not checked yet.~~ Done the same night: `docs/google-play-checklist.md`.

## Small fixes: links, pop-ups, names (2026-12-07)

Built:
- An unknown link opens a page in the app's own words (`src/app/+not-found.tsx`), not the router's English "Unmatched Route".
- A pop-up (`ConfirmDialog`, the search filters) shows only while its page is in front, so a page opened by a notification is not covered.
- Initials of an Arabic name have a space between them: «م ح», where the two letters joined before. Chip rows no longer cut their shadows (`ChipRow`).
- Dark mode: the filters have a border and dim the page behind; the back arrow on a business's cover is dark green in both themes.
- A name in the other direction no longer moves the numbers beside it (`src/lib/bidi.ts`, used by `t()` for the values put into a string and by `joinList`):
  in English «ريم · 26 Jumada al-Akhirah» was drawn as "Jumada al-Akhirah 26 · ريم". Seen on the reviews in the simulator, and checked there.
- Lists take the comma of the app's language (`listText`): a hall's sections were "Men's section، Women's section" in English.
- Booking a hall: an unbooked section says "Available" in English (it said "Free" beside its price), each section has two fixed lines in the session step,
  and the calendar's title has a line for each calendar (one line broke inside a month's name). Walked through in the simulator up to the summary in English, and to the session step in Arabic.
- A date in both calendars breaks between them, not inside one (`dualDate`): it was "… 1448 AH · 7 / December 2026" on the English time step, and the year stood
  alone on booking cards. Only up to 1.5 times the normal text size: in larger text a whole date can be wider than its card.

Minors left:
- ~~A push is written by the database and starts with the client's name for a new booking. In English with an Arabic name iOS may draw it in the wrong order
  (`_notif_text`, `new_booking`). Not looked at on a real phone.~~ Done in Plan 58 (0070).

## A business's location (2026-12-07)

Built:
- Business settings: «أنا في المنشأة: استخدم موقعي» fills the latitude and longitude from the owner's phone (`src/state/useDeviceLocation.ts`, taken out of the
  home-visit step), and a button shows the place in the maps app. Before, an owner had to copy two numbers from a maps app (Plan 3 left it out because
  Expo Go had no permission for it). A reading 200 metres off or more is refused, for example when the phone shares only an approximate location. It is saved
  with the rest of the page.
- Both numbers pasted into one field fill both, here and in the admin's city editor (`src/lib/coords.ts`; "26.335, 43.98", and "26.335° N, 43.98° E" as Apple Maps has it).
- The permission text, the privacy draft and both store checklists say that an owner's phone can be asked too. The text is part of the app's build, so it
  changes with the next build.
- Working hours: the fields say «من» and «إلى»; before, each repeated the day and the number of the shift. A screen reader still hears all of it.
- Group booking: for a customer whose gender has no services there (a man at a women's salon), nobody starts as «أنا». Before, person 1 did, with
  "no services for this gender" under it. The customer can still turn it on (`forOthers` in `GroupFlow.tsx`).
- Admin, categories: the card names the category once, and the fields say only which language they are for. Before, each field repeated it, in Arabic also in English.

Tried in the simulator in Arabic: the button, the phone's question, the filled numbers and the pin in Apple Maps. Not tried on a real phone.

Minors left:
- A short link from Google Maps (maps.app.goo.gl) cannot be pasted; it holds no numbers.

## Plan 56 — reporting a business (2026-12-07)

Built:
- Database (`0068_business_reports.sql`, tests in `62-business-reports.test.mjs`): the table `business_reports` (closed to clients; one open report
  per person and business, and a person may report again once theirs was handled), `report_business` (not the owner or linked staff, only an
  approved business, 20 a day, `too_many_reports`; the business row is locked `for share`, then an advisory lock on the business, then one on the
  person), one `business_reported` push per admin for a business's first open report (`_notif_text` is 0067's plus one branch: it renders only while
  the business is approved, has an open report and the recipient is an admin), and for the admins `admin_business_reports`, `admin_keep_business`;
  `admin_set_business_status` (0066's plus one statement) marks the open reports handled, so any decision answers them. No function returns a reporter.
- App: `capabilities.businessReports` from `BUSINESS_REPORTS_LIVE = false` (`src/data/supabase/businessReports.ts`). The reasons dialog is now
  `features/reports/ReportButton.tsx`, used by `ReportReview` (unchanged tests) and by `ReportBusiness` at the end of the business page. Admin home: the reported
  businesses above the status tabs; admin business: the card with the keep button, and «عرض صفحتها للعملاء» for an approved business. The demo
  backend has the same rules and codes (one open report is seeded, on the spa), covered by the shared contract tests.

Minors left:
- The app hides the report button from an owner or linked staff only when their businesses were already loaded for business mode (no new request);
  otherwise the server's `forbidden` is shown as «لا يمكنك الإبلاغ عن منشأتك.».
- The admin's «عرض صفحتها للعملاء» button is shown only while the gate is on, so the live app looks as today until 0068 is live.
- The live contract cases for business reports only read and try what the server refuses; they run once the gate is on (switched on in `live.contract.test.ts` and `admin.live.test.ts` in #91; the admin ones run only with `LIVE_ADMIN=1`).
- A report has no text of its own (four reasons), so the admins judge from the page; there is no way to ask the reporter anything.

Needs the 0068 live push after 0067, then `BUSINESS_REPORTS_LIVE = true` (and the two live contract cases switched on).

Live (2026-12-11, owner's yes): 0063 to 0070 pushed in one step, in order; types regenerated; `BUSINESS_REPORTS_LIVE = true`; the two live contract cases are on.

## Plan 57 — waiting for a full day (2026-12-07)

Built:
- Database (`0069_waiting.sql`, tests in `63-waiting.test.mjs`): the table `waiting_days` (closed to clients; one open request per person and choice),
  `day_is_full` (visitors too), `wait_for_day` (`times_open`, `not_full`, `too_many_waiting` at ten), `stop_waiting`, `my_waiting`, and the job
  `tell_waiting(40)`, every five minutes from 08:00 to 23:55 Riyadh. It looks at the choices looked at longest ago, works out all their days first and
  changes rows after, so that a customer's "stop" never waits for the whole run, and sends one `waiting_open` push to each person. A request that was told
  stays until the day is over. `_notif_text` is 0068's plus one branch. Forty full days took about 1.2 s on the test database.
- App: `capabilities.waiting` from `WAITING_LIVE = false` (`src/data/supabase/waiting.ts`). The button under the empty time list (`WaitForDay`), the cards at
  the top of My bookings (`WaitingDays`), and the page `/waiting/<id>` that a push opens, which fills the booking and goes on to the times. The demo backend
  has the same rules and codes, covered by the shared contract tests. Walked through in the simulator: asking, cancelling a booking on that day, the card that
  says a time opened, and booking it.

Minors left:
- The push says a time opened, not which one; another person may take it first.
- A person with notifications off still has the request; the app says so and does not tell them by other means.
- The group flow and halls have no waiting.
- ~~The live contract cases for waiting are not switched on in `live.contract.test.ts` yet.~~ On since #91, and they pass.

Needs the 0069 live push after 0068, then `WAITING_LIVE = true`.

Live (2026-12-11, owner's yes): 0063 to 0070 pushed in one step, in order; `WAITING_LIVE = true`; the live waiting case is on.

## Plan 58 — push and SMS texts in the right order (2026-12-11)

Built:
- Database (`0070_notif_direction.sql`, tests in `64-notif-direction.test.mjs`): a phone takes a text's direction from its first letter, so an English
  owner's "New booking" for سارة was drawn as "Haircut, today 9:00 AM. :سارة", and an Arabic owner's for John Smith put the name at the left and the full
  stop at the right. Now a name or free text with letters of the other language (a business, service or session name, a person's, booker's, pet's or
  record's name, an admin's reason) is wrapped in U+2068 ... U+2069, and a text whose first letter is not the reader's language gets U+200E (English
  reader) or U+200F (Arabic reader) first. SMS follow the same rule. A text in the reader's own language is exactly as before; with those four characters
  taken out, every text and every case with no text is the same as 0069's (the test runs both over about 160,000 cases, every kind). `_notif_text` is
  now thin (0069's function is `_notif_words`, with the wraps; `_bidi_iso` and `_bidi_line` are the helpers); a new text is added to `_notif_words`.
- Checked on the Android emulator (2026-12-11) with test notifications: one mark at the start puts both cases right; iOS takes the direction the same way.
- No app change: only phones show these texts.

Minors left:
- Not looked at on a real iPhone.
- The marks are invisible: a log or a support screen that shows a text shows them as nothing, and copying a text copies them.

Needs the 0070 live push after 0069, with the owner's yes (own live step). It needs no app build and no gate: the texts change as soon as it is live.

Live (2026-12-11, owner's yes): 0063 to 0070 pushed in one step, in order; the texts changed with it. Still not seen on a real phone.

## After the live switch-on (2026-12-11)

- ~~Minor: the calls added by 0065 to 0069 (`report_review`, `report_business`, `my_review`, `delete_my_review`, `day_is_full`, `wait_for_day`,
  `stop_waiting`, `my_waiting`, the admin ones in `admin.ts`) still go through the untyped client, and their comments in `supabaseBackend.ts`
  still say the types lack them. The types have them now: moving them to the typed client would catch a future change of arguments at build time.~~
  Done: the eight go through the typed client, and the seven with arguments say `satisfies Args<...>` (the typed client alone lets an unknown
  or misspelled key through), and the admin helper is typed by function name, so every admin function call's name and arguments are checked at build time
  (arguments added only sometimes say `satisfies Partial<...>`). A null argument the generated types cannot express ("any team member", a
  new city) goes through `orNull` in `rpcArgs.ts`, so what is sent is unchanged. Rows are still read as the hand-written row types, which say
  which columns can be null; a column a function stopped returning would not fail the build (as before).
  Still untyped, as before and out of this item: the business backend (`biz.ts`, including 0066's `close_business` and `closing_summary`),
  the three admin table reads (`calendar_periods`, `cities`), and the pets, pet records and venue calls in `supabaseBackend.ts`.
- ~~Minor: after a booking, «عرض حجوزاتي» / "View my bookings" opens that booking's page, not the list~~: it opens My bookings, as its
  words say (#92).
- Minor (found while taking the English store pictures): a team member's job title exists in one language only, so English users see
  «حلاق أول». Owner's yes to an English title (2026-12-11): Plan 59.
- ~~Minor: the pets (0037), pet records (0039), venue (0041) and site-visit (0043) calls in `supabaseBackend.ts`, with the business page's
  size-price and venue-type reads, still go through the untyped client `raw`.~~ Done (Plan 60): they go through the typed client and `raw` is
  gone, so in these calls a renamed or dropped table, column or function argument fails the build. Function arguments say
  `satisfies Args<...>` (a venue booking's null terms, a record's next due day and a new record's id go through `orNull`); the pets insert and
  update values say `satisfies TablesInsert<'pets'>` / `TablesUpdate<'pets'>`; order columns say `satisfies Col<...>` (`order()` also takes any
  string). Rows are still read as the hand-written row types and `okPg` stays where it was, but it now checks that a reply's rows fit the row
  type they are read as (as `ok` does), so a misspelled select column, or a column a function stopped returning, fails the build too (an
  optional one such as `district_en` excepted). The typed client takes a query's rows from where its reply goes when the select ends the query
  or is followed by `single()`/`maybeSingle()`: a select that ends the query names its columns as its type argument, a query before
  `single()`/`maybeSingle()` says `satisfies Selected<...>`, and the pets insert (both) has both.
  Over 100 planted mistakes (a table; a select, `eq` or `order` column, in the call or in a `*_COLS` constant; an insert or update key or value;
  a function name, argument or value; a column or argument dropped from the generated types) each failed the build. No request the app can
  make changed: new tests (`requestLog.ts`) log every request these methods make, bodies as JSON, and pass unchanged on main; a review
  recorded 531 runs (every reply also replaced by four kinds of error) on main and on the branch, identical but for a venue booking with
  `termsId` left undefined, which its type does not allow and no caller does (now `null`, before left out).
  Not checked: the `pets` storage bucket, its paths and options (the database types do not describe storage); the site-visit read only
  through its `as { id: string }[]` cast (a select of unrelated columns fails, a wider one builds); a filter value on a text column (such as
  `kind = 'site_visit'`: values on enum and boolean columns are checked).
  Still untyped, as before: the business backend (`biz.ts`) and the three admin table reads in `admin.ts`.
- Minor (found in Plan 60): the older typed calls in `supabaseBackend.ts` (before 0037) are checked less than Plan 60's, and these still build
  (each tried):
  - a misspelled select column, as their rows are read through casts (`as ProfileRow`, `as Reply<...>`): `PROFILE_COLS`, the photos read;
  - a misspelled `order()` column: cities `name_en`, categories `sort_order`, services `price` (no `satisfies Col<...>`);
  - an unknown or renamed optional function argument, as they have no `satisfies Args<...>`: `my_bookings`, `slots_on_date`, `group_slots`,
    `create_group_booking`, `search_businesses`, `set_booking_status`, `submit_review` and others (`my_bookings` with an extra key, or its
    `p_offset` renamed in the generated types, builds).
  Plan 60's pattern (no cast; a select type argument or `satisfies Selected<...>`; `satisfies Col<...>` and `Args<...>`) would catch them.

## Plan 59 (2026-12-11): a team member's job title in English too

Built:
- Database (`0071_staff_title_en.sql`, tests in `65-staff-title-en.test.mjs`): `staff.title_en text not null default ''` and `staff_public` is 0011's view plus
  `title_en` as its last column (`security_barrier`, the photo rule, the join and the `where` unchanged; grants kept). Owners write it like `title`; nothing
  else returns a staff title. `08-security` lists the view's columns, so `title_en` was added there.
- App: `titleEn` on `PublicStaff`, `BizStaff` and `StaffInput`; the team step, the business page's team list and the owner's team list show
  `localName(title, titleEn, lang)` (English when there is one, otherwise the Arabic). The staff editor has an optional English title right after the
  Arabic one, with `bizSet.enTextHint` under it. The demo seed and the sample businesses have English titles.
- Gate: `STAFF_TITLE_EN_LIVE = false` (`staffTitleEn.ts`), `opts.staffTitleEn` and `capabilities.staffTitleEn`. While it is false, the Supabase backend neither
  selects nor writes `title_en`, maps `titleEn` to `''`, and the editor hides the field. `database.types.ts` is edited by hand to match what the generator makes.

Minors left:
- Existing team members show the Arabic title until their owner adds English.
- The admin cannot see or edit a team member's English title.
- A staff member's own staff-mode screens do not show their title, so they are unchanged.
- The sample business's «أخصائية» (no English title in the plan's list) has "Specialist".

Needs the 0071 live push (with the owner's yes), then `STAFF_TITLE_EN_LIVE = true`, the types regenerated from live, and the live contract test passing `{ staffTitleEn: true }`.

Live (2026-12-11, owner's yes): `0071_staff_title_en.sql` pushed after PR #93 merged; `STAFF_TITLE_EN_LIVE = true`; the types regenerated from live
(no change: the hand edit matched); the live contract passes `{ staffTitleEn: true }` and its job-title case passed; live tests 36 passed, 2 skipped.
A first run had its first 7 cases fail on the live server (an unknown error from search, then 120 s timeouts) and the rest pass; the database
answered normally right after, and the rerun passed in full.
