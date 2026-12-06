# Plan 56 — Reporting a business Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let people report a business's page, and let the admins see it and decide. Plan 55 covers reviews and replies; Apple's guideline 1.2 covers everything users add.
- **Today:** an admin approves each business before it appears. Its photos, description, services and team can change afterwards, and nobody can report them.

**Tech Stack:** Supabase Postgres (PGlite DB tests in `supabase/tests`), Expo / React Native, React Query v5, Jest.

**Base:** branch `plan56-business-reports` from `store-ready` (#80, which contains #79).

## Design

**Migration `0068_business_reports.sql`.** Follow `0067_review_reports.sql` in shape, comments and grants. `set lock_timeout = '5s'`.

**Table `business_reports`** (closed to clients: revoke all from `anon, authenticated`, RLS on, no policy)
- `id`, `business_id` (cascade), `reporter_id` (profiles, `on delete set null`), `reason` (`photos`, `offensive`, `false_info`, `other`), `created_at`, `handled_at` (null while open).
- A unique index on `(business_id, reporter_id) where handled_at is null`. A business's page changes, so the same person may report it again once their earlier report was handled. That is the difference from reviews.
- An index on `(reporter_id, created_at)` for the daily count.

**`report_business(p_business_id uuid, p_reason text) returns void`** (signed in)
- `auth_required`; `invalid` for a reason not in the list; `not_found` unless the business is approved; `forbidden` for its owner and linked staff.
- Lock the business row `for share`, not `for update`: bookings and the owner's edits must not wait on a report. Two first reports at once must still tell the admins once, so take an advisory lock on the business (`business_report:<business id>`) and then one on the person, always in that order.
- An open report by the same person: does nothing and raises nothing. More than 20 by one person in 24 hours, handled ones included: `too_many_reports`.
- The first open report on a business queues one `business_reported` push per admin, the reporter left out. A failure to notify never undoes the report.

**The push.** New kind `business_reported`. `_notif_text` is 0067's with one branch added after `review_reported`, and nothing else changed.
- It renders only while the business is approved, still has an open report, and the recipient is still an admin.
- It opens the same kind of path as `business_pending` does. It names the business and never the reporter or the reason.

**Admin**
- `admin_business_reports() returns table (business_id uuid, name_ar text, name_en text, reports int, reasons text[])`: approved businesses with open reports, the oldest open report first. A separate function, so `admin_businesses` and old app builds stay as they are.
- `admin_keep_business(p_business_id uuid) returns void`: marks the open reports handled and changes nothing else. `not_found` when there is no such business.
- `admin_set_business_status`: 0066's, with one statement added at the end that marks the open reports handled. Any decision answers them.
- All of them: `auth_required`, then `forbidden` for a non-admin.

**Grants.** New client functions: revoke from `public, anon, authenticated`, grant to `authenticated` only. Update `40-function-grants.test.mjs`, the table matrix in `11-grants.test.mjs`, and the list of kinds that `58-notif-text-once.test.mjs` leaves out.

**Deleting an account** (`delete_my_account`) and **closing a business** (0066) need no change: the report loses its reporter, and a closed business is no longer approved, so its reports are not listed.

**App**
- **Gate.** `capabilities.businessReports`, from `BUSINESS_REPORTS_LIVE = false` in `src/data/supabase/businessReports.ts` (the shape of `reviewReports.ts`). The demo has it on. While it is off the live app calls none of the new functions and looks exactly as today.
- **One dialog for both.** Take the reasons dialog out of `ReportReview.tsx` into `src/features/reports/ReportButton.tsx`: the quiet button, the dialog, the error and the "sent" line, with the label, title, reasons and the send function as props. `ReportReview` uses it and behaves as before; its tests pass unchanged.
- **Report.** `ReportBusiness` at the very end of the business page, under the location, for a venue too. A signed-out customer goes to sign-in and comes back (`useRequireAuth`). It shows nothing to the owner or linked staff of that business, if the app already knows that without a new request; otherwise the server's `forbidden` is shown in words that fit.
- **Admin home.** Above the status tabs, only when there are open reports: a heading and one row per business with its name, the number of reports and the reasons. A row opens the business.
- **Admin business.** With open reports: a card with the number and the reasons, and the keep button. For an approved business, always: a button that opens its page as customers see it, because the admin's screen shows only how many photos there are. Suspending stays as it is and clears the card.
- A decision refreshes both admin lists and the reports (`useAdminAction` already invalidates `aqk.all`; put the new query under it).
- **Demo backend:** the same rules and error codes, covered by the shared contract tests. Seed one open report, of a sample business other than the one used in most tests.

## Copy

| Use | Arabic | English |
| --- | --- | --- |
| report button | الإبلاغ عن المنشأة | Report this business |
| dialog title | لماذا تبلّغ عن هذه المنشأة؟ | Why are you reporting this business? |
| photos | صور غير لائقة | Inappropriate photos |
| offensive, false_info, other | as for reviews | as for reviews |
| own business (`forbidden`) | لا يمكنك الإبلاغ عن منشأتك. | You can't report your own business. |
| admin heading | منشآت عليها بلاغات | Reported businesses |
| keep | إبقاء المنشأة | Keep the business |
| open its page | عرض صفحتها للعملاء | See its page as customers do |
| push title | بلاغ عن منشأة | A business was reported |
| push body | أُبلغ عن منشأة {{business}}. افتح التطبيق لمراجعتها. | {{business}} was reported. Open the app to look at it. |

- Send, sent, the reports line and `too_many_reports` already exist under `reviews` and `errors`: use them.

## Global Constraints

- **Checks:** `npm test` (root), `npx tsc --noEmit -p apps/mobile`, `npm run lint -w apps/mobile` and `npm run scan:security` stay green. No new dependencies.
- **Live:** do NOT push a migration or run anything against the live project. The owner approves live pushes.
- **Copied functions** keep `security definer`, `search_path` and their grants. Diff each against its source before committing: only the lines named here may differ.
- **Accessibility:** touch targets of at least 44 points, errors through `ErrorText`, a chosen reason marked for screen readers and not by colour alone. Rows wrap at large text sizes (see `useTextGrowth` and #79).

## Task 1 — Database

- [ ] Tests first, in `supabase/tests/62-business-reports.test.mjs`:
  - who may report: a customer, a visitor, the owner, linked staff, another business's owner; a pending, suspended, rejected and closed business; a wrong reason;
  - twice while open; again after it was handled; the 21st in a day;
  - the push: one per admin for the first open report, none for the second, again after handling and a new report; not rendered once handled, once suspended, or once the recipient is no longer an admin; the text in both languages;
  - admin: the list and its order, keep, suspend; a suspended and reinstated business has no open report left; a non-admin refused everywhere;
  - deleting a reporter's account keeps the report open.
- [ ] Write the migration. `npm run test:db` passes. Commit.

## Task 2 — App

- [ ] Types, both backends, the gate and the contract tests. Commit.
- [ ] The shared dialog, the business page, the admin screens. Component tests in Arabic, plus one in English. With the gate off, test that nothing new shows and nothing new is called. Commit.
- [ ] Docs: a "Plan 56" section at the end of the follow-ups doc (built, minors, "needs the 0068 live push after 0067, then `BUSINESS_REPORTS_LIVE = true`"), and in `docs/app-store-checklist.md` move the "report this business" item from section 3 to the ready table. Commit.

## Review Focus

1. **Nobody learns who reported:** no client function returns a reporter.
2. **The admins are told once per reported business,** and one person cannot flood them.
3. **A report never blocks a booking or an edit** for longer than its own short transaction, and takes its locks in one order.
4. **The copied functions** (`_notif_text`, `admin_set_business_status`) differ from their sources only as said.
5. **Old app builds and the live app are unchanged** while the gate is off, both before and after the migration is live.
