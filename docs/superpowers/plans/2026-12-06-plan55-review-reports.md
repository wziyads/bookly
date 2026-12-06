# Plan 55 — Reporting reviews, and a say over one's own Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Meet Apple's guideline 1.2 (user-generated content) for reviews and the businesses' replies, and close two open items from Plan 7.
- **What the guideline asks for:** a filter on what can be posted, a way to report offensive content and a timely answer, a way to block abusive users, and published contact details.
- **Today:** an admin can hide a review (`admin_set_review_hidden`). Nobody can report one, an author cannot remove their own, nobody can be stopped from writing more, and the app says «تواصل معنا» without saying how.

**Tech Stack:** Supabase Postgres (PGlite DB tests in `supabase/tests`), Expo / React Native, React Query v5, Jest.

**Base:** branch `plan55-review-reports` from `origin/main`.

## Design

**Migration `0067_review_reports.sql`.** Find the latest definition of every function you replace, and change only what is said here.

**Tables** (closed to clients: revoke all from `anon, authenticated`, RLS on, no policy, as `reviews` is)
- `review_reports`: `id`, `review_id` (cascade), `reporter_id` (profiles, `on delete set null`), `reason` (`offensive`, `false_info`, `private_info`, `other`), `created_at`, `handled_at` (null while open). Unique on `(review_id, reporter_id)`. An index for the open ones.
- `review_blocks`: `profile_id` primary key (cascade), `created_at`.
- `review_words`: `word` primary key, stored already normalised by `_ar_norm`.

**`report_review(p_review_id uuid, p_reason text) returns void`** (signed in)
- `auth_required`; `invalid` for a reason not in the list; `not_found` when the caller cannot see the review. A customer sees a review that is not hidden, of an approved business. The business's owner and linked staff see every review of theirs.
- `forbidden` for one's own review.
- Reporting the same review twice does nothing and raises nothing, also after it was handled.
- More than 20 reports by one person in 24 hours: `too_many_reports` (new error code).

**The admins hear about it.** A new notification kind, `review_reported`, following `business_pending` in `0053_admin_review_push.sql`.
- One push per admin when a review goes from no open report to one. The reporter is left out if they are an admin.
- A failure to notify never undoes the report.
- `_notif_text` renders it only while the review still has an open report and the recipient is still an admin. It opens `/admin/reviews`. It names the business the way `business_pending` does and never quotes the review.

**`my_review(p_booking_id uuid)`** (signed in) returns the caller's own review of that booking, or no row: `review_id, rating, body, created_at, reply, replied_at, hidden`.

**`delete_my_review(p_review_id uuid) returns void`** (signed in)
- Only the author; `not_found` for anyone else, so it says nothing about other people's reviews.
- A hidden review cannot be deleted (`forbidden`): deleting it and writing it again would undo the admin's decision.
- The visit can be reviewed again while its 30 days last. That is also how an author edits a review; there is no separate edit.

**The filter.** `_review_text_ok(p text) returns boolean`, used by `submit_review` and `reply_to_review`: when the text holds a word from `review_words`, raise `bad_words` (new error code), and nothing is saved.
- Compare whole words after `_ar_norm`, also with «و», «ال», «يا» or «وال» attached in front. A word inside another word never matches.
- Seed a short list (about 30) of plain insults and obscenities in Arabic and English. Leave out any word with an ordinary use in a salon, a vet clinic or a hall: «كلب», «حمار» and other animals, body parts, and «وسخ» or "dirty", which an honest review may need.
- The list is data: changing it later is one SQL statement. No admin screen for it.

**Admin**
- `admin_reviews`: drop and create it, because its result grows. New last argument `p_reported boolean default false` (only reviews with an open report, the oldest open report first). New last columns `reports int` (open ones), `reasons text[]` (distinct, open), `author_blocked boolean`. Old app builds call it with the old arguments and must keep working. Put the grants back: signed-in only, as 0064 left it.
- `admin_set_review_hidden`: hiding or showing a review also marks its open reports handled.
- `admin_keep_review(p_review_id uuid)`: marks the open reports handled and changes nothing else.
- `admin_remove_reply(p_review_id uuid)`: clears `reply` and `replied_at` and marks the open reports handled. A business's insult should not cost the customer their review.
- `admin_set_reviewer_blocked(p_review_id uuid, p_blocked boolean)`: blocks or unblocks the review's author. Blocking also hides every review they wrote and marks the open reports on those handled. Unblocking shows nothing again by itself. It takes the review, not the person, so the app never holds an author's id.
- All of them: `auth_required`, `forbidden` for a non-admin, `not_found`.

**A blocked author:** `my_reviewable_bookings` returns nothing, so the app never offers the form, `submit_review` raises `not_reviewable`, and `_notif_text` renders no `review_request`.

**Deleting an account** already removes the author's reviews. Check that `delete_my_account` still works for someone who reported, was reported or is blocked.

**Grants.** New client functions: revoke from `public, anon, authenticated`, grant to `authenticated` only. Internal ones: no grant. Update `supabase/tests/40-function-grants.test.mjs` and the table matrix in `11-grants.test.mjs`.

**App**
- **Gate.** `capabilities.reviewReports`, from `REVIEW_REPORTS_LIVE = false` in `src/data/supabase/reviewReports.ts` (copy the shape of `closeBusiness.ts`). The demo has it on. While it is off, the live app calls none of the new functions, sends no `p_reported`, and looks exactly as today.
- **Report.** In `ReviewItem`, on the business page and in the owner's reviews: a quiet text button, at least 44 points high, with a label that names the author for screen readers. A signed-out customer goes to sign-in and comes back (`useRequireAuth`). It opens a small dialog: the four reasons, one to choose, then send. After sending, the button gives way to the "sent" line.
- **One's own review.** On the booking (`BookingBody`, and the group's own-visit row in `GroupBookingBody`), where `RateVisit` sits: the stars, the text and the business's reply, with the delete button behind a `ConfirmDialog`. A hidden review shows the hidden line and no button. After deleting, the rating form shows again when the visit can still be rated. Refresh the reviewable list, the business's reviews and the summaries.
- **The rule** stands under the comment field of the rating form.
- **Admin reviews.** Two tabs, reported (first, and the default) and all. A reported row shows the number of reports and the reasons. The buttons are keep (only with open reports), hide or show, remove the reply (only with a reply), and block or allow the author. Remove and block ask first.
- **Contact.** `src/lib/contact.ts` holds `CONTACT = { email: '', whatsapp: '' }`, empty until the owner decides. Profile shows a «تواصل معنا» button for each value that is set, signed in or not; with both empty it shows nothing. Do not invent an address.
- **Demo backend:** the same rules and error codes, covered by the shared contract tests. Seed one open report, so that the admin's tab has something to show.

**Added after the review** (no critical findings)
- A reply the admins removed cannot be written again: `reviews.reply_locked`, and `reply_to_review` raises `reply_locked`. Before this the owner could post another insult at once, with no open report left to tell anyone.
- The author can report their own review once the business has replied to it, because the reply may be the insult. «تقييمك» shows «الإبلاغ عن رد المنشأة».
- The word list gains plurals, feminine forms and pairs of words («كس امك»), and the filter reads the Persian ی and ک as ي and ك.
- An admin's action that the server refuses says so on the row. `ConfirmDialog` scrolls when its content is taller than the screen, with the buttons always in reach. The contact buttons say when nothing can open the link.

## Copy

| Use | Arabic | English |
| --- | --- | --- |
| report button | الإبلاغ عن التقييم | Report this review |
| its screen-reader label | الإبلاغ عن تقييم {{author}} | Report {{author}}'s review |
| dialog title | لماذا تبلّغ عن هذا التقييم؟ | Why are you reporting this review? |
| offensive | كلام مسيء | Offensive language |
| false_info | معلومات غير صحيحة | False information |
| private_info | معلومات خاصة بشخص | Someone's private information |
| other | سبب آخر | Another reason |
| send | إرسال البلاغ | Send the report |
| sent | وصلنا بلاغك، وسنراجعه قريبًا. | We received your report and will look at it soon. |
| rule under the form | لا تكتب كلامًا مسيئًا أو معلومات خاصة بأحد. نخفي التقييمات المخالفة. | Leave out offensive words and private details. Reviews that break this are hidden. |
| own review title | تقييمك | Your review |
| delete own | حذف تقييمي | Delete my review |
| confirm title | حذف تقييمك؟ | Delete your review? |
| confirm body | يختفي التقييم ورد المنشأة عليه. | The review and the business's reply to it are removed. |
| confirm body, addition while the visit can still be rated | يمكنك كتابة تقييم جديد خلال ٣٠ يومًا من الزيارة. | You can write a new one within 30 days of the visit. |
| keep own | إبقاء التقييم | Keep it |
| hidden, to its author | أخفى فريق التطبيق هذا التقييم لأنه يخالف القواعد. | The app team hid this review because it breaks the rules. |
| admin tabs | المُبلَّغ عنها / الكل | Reported / All |
| no open reports | لا توجد بلاغات جديدة. | No new reports. |
| reports line | البلاغات: {{count}} | Reports: {{count}} |
| keep | إبقاء التقييم | Keep the review |
| remove reply | حذف رد المنشأة | Remove the business's reply |
| remove reply, confirm | يبقى تقييم العميل ظاهرًا، ولا تستطيع المنشأة الرد عليه مرة أخرى. | The customer's review stays, and the business cannot reply to it again. |
| block | إيقاف صاحبه عن التقييم | Stop this person from reviewing |
| block, confirm | لن يستطيع كتابة تقييمات جديدة، وتُخفى كل تقييماته السابقة. | They can write no new reviews, and all their earlier ones are hidden. |
| allow | السماح له بالتقييم | Let this person review again |
| `bad_words` | في النص كلمة غير لائقة. عدّلها ثم أرسل. | The text has an offensive word. Change it, then send. |
| `too_many_reports` | أرسلت بلاغات كثيرة اليوم. حاول غدًا. | You have sent many reports today. Try again tomorrow. |
| push title | بلاغ عن تقييم | A review was reported |
| push body | أُبلغ عن تقييم في {{business}}. افتح التطبيق لمراجعته. | A review of {{business}} was reported. Open the app to look at it. |
| contact | تواصل معنا بالبريد / تواصل معنا بواتساب | Contact us by email / Contact us on WhatsApp |

- Numbers go through the app's own digit helper. Use the fitting existing key where one already says the same.

## Global Constraints

- **Checks:** `npm test` (root), `npx tsc --noEmit -p apps/mobile`, `npm run lint -w apps/mobile` and `npm run scan:security` stay green. No new dependencies.
- **Live:** do NOT push a migration or run anything against the live project. The owner approves live pushes.
- **Copied functions** keep `security definer`, `search_path` and their grants. `create or replace` keeps grants; a drop and create does not.
- **Accessibility:** touch targets of at least 44 points, errors through `ErrorText`, a chosen reason marked for screen readers and not by colour alone.

## Task 1 — Database

- [ ] Tests first, in `supabase/tests/61-review-reports.test.mjs`:
  - who may report what: a customer, a visitor, the author, the business's owner and staff, another business's owner; a hidden review; a review of a business that is not approved; a wrong reason; twice; the 21st in a day;
  - the push: one per admin for the first open report, none for the second, again after the first was handled and another person reports; not rendered once handled or once the recipient is no longer an admin; the text in both languages;
  - the author's own review: read, deleted, written again; someone else's; a hidden one;
  - the filter: each seeded form, with prefixes and diacritics; a word inside another word and ordinary reviews pass; a reply too;
  - admin: the reported list and its order, keep, hide, show, remove the reply, block and unblock; a non-admin refused everywhere; the old call of `admin_reviews` still works;
  - a blocked author: no reviewable bookings, `not_reviewable`, no review request;
  - deleting the account of a reporter, of a reported author and of a blocked one.
- [ ] Write the migration. `npm run test:db` passes. Commit.

## Task 2 — App

- [ ] Types, both backends, the gate and the contract tests. Commit.
- [ ] Report button and dialog, own review, the rule, the admin screen, contact. Component tests in Arabic, plus one in English. With the gate off, test that nothing new shows. Commit.
- [ ] Follow-ups doc: strike the Plan 7 item "Editing or deleting one's own review; a business reporting a review to the admins", and add a "Plan 55" section at the end of the file (built, minors, "needs the 0067 live push, then `REVIEW_REPORTS_LIVE = true`", "the owner decides which contact to publish"). Commit.

## Review Focus

1. **Nobody learns who reported or who wrote:** no client function returns a reporter or an author's id.
2. **An author cannot undo an admin's decision** by deleting and writing again.
3. **The admins are told once per reported review,** and one person cannot flood them.
4. **The filter refuses insults and never an honest review.**
5. **Old app builds and the live app are unchanged** while the gate is off, both before and after the migration is live.
