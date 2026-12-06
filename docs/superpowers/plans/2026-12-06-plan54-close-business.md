# Plan 54 — An owner can close their business, then delete their account Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Everyone can delete their account inside the app, business owners included.
- **Today:** the owner of an approved business, or of one with any booking, gets `owns_business`: "contact the app team to close it or hand it over". Apple's account-deletion rule expects deletion to be possible in the app.
- **Owner's decision (2026-12-06 check-in), "Cancel and notify":** the owner sees how many upcoming bookings there are and confirms. Bookly cancels them all and tells each customer. The business disappears from search. Closing is permanent.
- **After closing,** "Delete account" in Profile works.

**Tech Stack:** Supabase Postgres (PGlite DB tests in `supabase/tests`), Expo / React Native, React Query v5, Jest.

**Base:** branch `plan54-close-business` from `origin/main`.

## Design

**A new business status, `closed`.** Every visitor path already asks for `status = 'approved'`, so a closed business leaves search, its public page and booking without touching those functions.

**Two migrations,** because Postgres cannot use a new enum value in the transaction that adds it:
- `0065_business_closed_status.sql`: `alter type business_status add value if not exists 'closed';` and nothing else.
- `0066_close_business.sql`: everything below.

**`closing_summary(p_business_id uuid) returns table (upcoming int, packages int)`** (owner only)
- `upcoming`: bookings and venue bookings in `confirmed` or `pending_payment` with `starts_at > now()`. A group counts once.
- `packages`: packages with sessions left, not closed, not expired (the same test as `my_packages`).

**`close_business(p_business_id uuid) returns int`** (owner only; returns how many bookings it cancelled, counted as above)
- `auth_required` with no user, `forbidden` for anyone but the owner, `invalid_transition` when already closed. Any other status may close, a suspended business included: an owner must always have a way out.
- Locks the business row `for update` first, as the booking functions do, so a booking being made lands before the cancellations or is refused after.
- Sets `status = 'closed'`, `status_note = ''`, `status_changed_at = now()`.
- Sets those upcoming bookings and venue bookings to `cancelled_by_business` with `cancelled_at = now()`. The existing triggers send the customer's push and SMS. No new notification kind.
- A booking that has already started stays as it is.
- Packages stay as they are: the customer keeps seeing what they paid for.

**`_guard_business`** (copy the latest definition)
- The owner's own closing goes through a transaction-local setting, `app.close`, like `app.resubmit` does. A direct `update businesses set status = 'closed'` by the owner stays `forbidden`.
- An owner cannot edit a closed business: `forbidden`.

**`admin_set_business_status`** (copy the latest definition)
- A closed business cannot be changed: `invalid_transition`. `p_status = 'closed'` is `invalid`. Closing is the owner's act and is permanent.

**`create_walk_in`** (copy the latest definition) checks `status = 'approved'` before it takes the business lock. Check it again after the lock. Look at `create_booking` too: confirm that its status check runs after its lock, and fix it the same way only if it does not.

**`delete_my_account`** (copy the latest definition)
- `owns_business` is now only for a business that is not closed and (as today) is approved or suspended, or has bookings.
- For each closed business with any booking:
  - It stays, so its customers keep their own history, with no owner: `businesses.owner_id` becomes nullable and is set to null.
  - `phone`, `lat` and `lng` become null.
  - Its photo rows go, and the files are queued in `storage_cleanup`. Staff photos are queued too. Staff rows lose `profile_id`, `phone`, `photo_path` and `show_photo`.
  - Its `client_notes` are deleted.
  - Its bookings and venue bookings lose `person_phone` and `notes`, and bookings lose the home address and location. `person_name` stays, because the customer's own list shows it.
- A closed business with no booking at all goes with the account, as an unbooked registration does today.
- A null `owner_id` must be safe everywhere. Search every use of `owner_id` on `businesses` in the latest definitions and check each one (`<>` against null, inner joins to `profiles`, notifications to a null owner).

**Grants.** `close_business` and `closing_summary`: revoke from `public, anon, authenticated`, grant to `authenticated` only. Add both to the signed-in-only list in `supabase/tests/40-function-grants.test.mjs`.

**App**
- **Gate.** `capabilities.closeBusiness`, from `CLOSE_BUSINESS_LIVE = false` in `src/data/supabase/closeBusiness.ts` (copy the shape of `enText.ts`). The demo has it on. While it is off, the live app shows no button and keeps today's `owns_business` text.
- **Where.** Business mode → More, for the owner, last on the screen: a `danger` button. It is hidden once the business is closed. `bizClose.closeBusiness` («إغلاق المنشأة») already means closing for some days, so this one always says "permanently".
- **Dialog.** `ConfirmDialog` (destructive), opened after `closing_summary` loads. It shows the body, the upcoming count when it is above 0, and the packages count when it is above 0. If the summary fails to load, show the error and do not open the dialog.
- **After.** More shows the closed banner and, for the owner, a line saying the account can now be deleted from Profile. Invalidate the customer-side queries too (search, the business page, my bookings).
- **`StatusBanner`.** A `closed` headline. Today an unknown status falls through to the suspended text.
- **Delete account.** With the gate on, `owns_business` shows the new "close it first" text.
- **Admin.** A `closed` tab; a closed business's detail shows its status and no action buttons. Check that five tabs fit in Arabic and English.
- **Demo backend.** The same rules, with the same error codes, covered by the shared contract tests.

**Added after the review** (no critical findings)
- A closed business takes on nothing new: a trigger refuses new `packages`, `staff` and `services` rows; the app hides those buttons, the hours and the settings.
- An admin who owns a closed business cannot reopen it, or close it without `close_business`.
- Account deletion also clears `packages.note`, `time_off`, and the business's address and description. `packages.phone` stays: `my_packages` finds a customer's packages by it.
- An owner whose businesses are all closed can register a new one.

## Copy

| Key (choose the fitting namespace) | Arabic | English |
| --- | --- | --- |
| button | إغلاق المنشأة نهائيًا | Close business permanently |
| title | إغلاق المنشأة نهائيًا؟ | Close this business permanently? |
| body | تختفي المنشأة من البحث ولا تستقبل حجوزات جديدة، ولا يمكن إعادة فتحها. تبقى سجلاتها ظاهرة لك حتى تحذف حسابك. | It leaves search and takes no new bookings, and it cannot be reopened. You can still see its records until you delete your account. |
| upcoming count | تُلغى حجوزاتها القادمة ({{count}}) ويُبلَّغ أصحابها. | Its upcoming bookings ({{count}}) are cancelled and the customers are told. |
| packages count | باقات لم تنتهِ جلساتها: {{count}}. اتفق مع أصحابها قبل الإغلاق. | Packages with sessions left: {{count}}. Settle them with your customers before closing. |
| confirm | نعم، أغلقها نهائيًا | Yes, close permanently |
| keep | إبقاء المنشأة | Keep the business |
| banner | هذه المنشأة مغلقة نهائيًا، ولا يراها العملاء. | This business is permanently closed. Customers cannot see it. |
| owner's line after | يمكنك الآن حذف حسابك من «حسابي». | You can now delete your account from Profile. |
| close first | لديك منشأة لم تُغلق. أغلقها أولًا من وضع المنشأة: المزيد، ثم «إغلاق المنشأة نهائيًا»، وبعدها احذف حسابك. | You have a business that is still open. Close it first in business mode: More, then "Close business permanently". Then delete your account. |
| admin tab | مغلقة | Closed |

- Numbers go through the app's own digit helper. The count sits in brackets or after a colon, so no plural forms are needed.
- Check every quoted screen name against the real labels in `ar.ts` and `en.ts`, and use the real ones.
- Add one sentence to the delete-account dialog, for the owner of a closed business only (changed after seeing it on the simulator): «تُحذف بيانات منشأتك المغلقة، ويبقى اسمها في سجلات عملائها.» / "Your closed business's details are deleted. Its name stays in its customers' records."

## Global Constraints

- **Checks:** `npm test` (root), `npx tsc --noEmit -p apps/mobile`, `npm run lint -w apps/mobile` and `npm run scan:security` stay green. No new dependencies.
- **Live:** do NOT push a migration or run anything against the live project. The owner approves live pushes.
- **Copied functions** start from their latest definition and change only what this plan says. Keep `security definer`, `search_path` and the grants, remembering that 0064 took `anon` off `create_walk_in`, `admin_set_business_status` and `delete_my_account`. `create or replace` keeps grants; a drop and create does not.
- **Accessibility:** touch targets of at least 44 points, errors through `ErrorText`.

## Task 1 — Database

- [ ] Tests first, in `supabase/tests/53-close-business.test.mjs` (or the next free number):
  - who may close, and from which status;
  - what is cancelled and what is not: a past booking, one in progress, a walk-in, a group, a venue booking, another business's booking;
  - one push and one SMS per customer, with the text still built correctly for a closed business;
  - visitors no longer find it; new bookings, walk-ins and venue bookings are refused;
  - an owner's direct update, an owner's edit after closing, and an admin's change are refused;
  - `closing_summary` counts, with a group counted once and expired and used-up packages left out;
  - deleting the account: refused while the business is open, allowed once closed; what stays and what is cleared, checked field by field; a customer's `my_bookings` still lists the visit with the business's name;
  - two businesses, one closed and one open: still refused;
  - the admin list and the daily jobs (`enqueue_daily_agenda`, `dispatch_notifications`) work with an ownerless business.
- [ ] Write the two migrations. `npm run test:db` passes. Commit.

## Task 2 — App

- [ ] Types, both backends, the gate and the contract tests. Commit.
- [ ] More screen, dialog, banner, delete account, admin. Component tests in Arabic, plus one in English. Commit.
- [ ] Follow-ups doc: strike the Plan 6 item, add a "Plan 54" section (built, minors, "needs the 0065 and 0066 live push, then `CLOSE_BUSINESS_LIVE = true`"). Commit.

## Review Focus

1. **Nothing is cancelled that should not be,** and every customer with an upcoming booking is told exactly once.
2. **Nobody but the owner can close a business,** and no path reopens one.
3. **Deleting the account leaves no personal data of the owner,** and no customer's phone number, notes or address, in a closed business.
4. **An ownerless business breaks nothing:** each use of `owner_id` was checked.
5. **The live app is unchanged** while the gate is off and the migrations are not live.
