# Plan 7 — Reviews Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reviews (spec §8.8, wave 1b): one review per completed booking, a public reply from the business, admins hide abusive reviews, a review request after the visit, and the rating shown on business pages and cards.

**Architecture:** A `reviews` table closed to clients; every read and write goes through `SECURITY DEFINER` functions (the project's pattern). A `review_request` notification is queued two hours after a booking is marked completed. The app gets review methods on `Backend` (customer), `biz` (reply) and `admin` (hide), with demo and live implementations and contract tests.

**Tech Stack:** Supabase Postgres (PGlite tests), React Native, React Query, i18next.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §8.8 ("One review per completed booking. The business can reply publicly. Admins can hide abusive reviews."), §8.9 (review request), §8.6 (business page shows reviews), §5 (admin hides abusive reviews). The owner said "continue" with no further questions.

## Builder's calls

- A review is 1–5 stars and optional text (at most 500 characters), written by the person who booked, for a booking marked completed, within 30 days of its end; one per booking, not edited once sent.
- Shown with the author's first name only, and the service. Hidden reviews are not shown and not counted.
- The business owner may reply once per review and change the reply; linked staff only read.
- Deleting an account deletes that person's reviews.
- The rating filter in search is left for later (it changes the search function again).

## Global Constraints

- Arabic first; Arabic-Indic digits (the average as `٤٫٦`); every string in both languages; 44 pt targets; theme tokens.
- Clients cannot read or write the table directly; phone numbers never appear in review data.
- No live change without the owner's yes.

## Review Focus

1. **Reviewing something not yours, not completed, too old, or twice:** refused with a clear code. → Task 1.
2. **A hidden review:** gone from the business page, the average and the count, still visible to the owner and admins. → Task 1.
3. **Privacy:** no phone, full name or author id in public review data. → Task 1.
4. **Account deletion:** the person's reviews go. → Task 1.
5. **The average with few reviews and in Arabic:** `٤٫٦` with one decimal, count shown; no rating line at zero reviews. → Task 3.

---

### Task 1: Database — `0031_reviews.sql`

**Files:** Create `supabase/migrations/0031_reviews.sql`; Test `supabase/tests/28-reviews.test.mjs`.

- `reviews (id, booking_id unique → bookings, business_id → businesses on delete cascade, author_id → profiles on delete cascade, rating int 1–5, body text ≤ 500 default '', reply text ≤ 500, replied_at, hidden boolean default false, created_at)`; RLS on, all client privileges revoked.
- `submit_review(p_booking_id uuid, p_rating int, p_body text default '') returns uuid` — signed in; the booking was booked by the caller, is `completed`, and ended within the last 30 days, else `not_reviewable`; a second review → `already_reviewed`; rating outside 1–5 → `invalid`; body over 500 → `too_long`.
- `my_reviewable_bookings() returns setof uuid` — the caller's bookings that `submit_review` would accept.
- `business_reviews(p_business_id uuid, p_limit int default 20, p_offset int default 0)` → `review_id, rating, body, author, service_name_ar, service_name_en, created_at, reply, replied_at` for an approved business, visible reviews only, newest first; `author` is the first word of the author's name or `''`.
- `review_summaries(p_business_ids uuid[]) returns table (business_id uuid, average numeric, reviews int)` — visible reviews, average rounded to one decimal; first 50 ids; businesses without reviews are left out.
- `owner_reviews(p_business_id uuid, p_limit, p_offset)` — the owner or linked staff: every review including `hidden`; `reply_to_review(p_review_id uuid, p_reply text)` — the owner only (`forbidden`); trimmed non-empty (`invalid`), ≤ 500 (`too_long`).
- `admin_reviews(p_hidden boolean default null, p_limit, p_offset)` (adds business name) and `admin_set_review_hidden(p_review_id uuid, p_hidden boolean)` — admins only.
- Notification: enum value `review_request`; `_notify_booking` queues a `review_request` push to `booked_by` two hours after a status change to `completed` (app bookings); `_notif_text` renders it only while the booking is completed and unreviewed: `كيف كانت زيارتك لدى {biz}؟ شاركنا تقييمك.` / `How was your visit to {biz}? Share your rating.`, opening `/booking/<id>`. (Both functions redefined from their current text with only these additions.)

- [ ] **Step 1: Failing tests** for every rule above, including: another customer's booking, a confirmed booking and a 31-day-old completed booking → `not_reviewable`; second review → `already_reviewed`; rating 6 → `invalid`; hidden review excluded from `business_reviews` and `review_summaries` but present in `owner_reviews` and `admin_reviews`; public rows carry no phone or author id; `reply_to_review` by staff or another owner → `forbidden`; `delete_my_account` removes the author's reviews; completing a booking queues `review_request` two hours later and its text; a reviewed booking's request is skipped.
- [ ] **Step 2: Run** `npm run test:db` — Expected: fail.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** `npm run test:db` — Expected: pass.
- [ ] **Step 5: Commit** `feat(db): reviews, replies, moderation and the review request`.

### Task 2: Data layer

**Files:** `types.ts` (`Review`, `ReviewSummary`), `backend.ts` (`businessReviews(id, offset?)`, `reviewSummaries(ids)`, `reviewableBookings()`, `submitReview(bookingId, rating, body)`), `bizBackend.ts` (`reviews(businessId, offset?)`, `replyToReview(id, reply)`), `adminBackend.ts` (`listReviews(hidden?)`, `setReviewHidden(id, hidden)`); demo and live; mappers; contract cases; `errors.ts` (`not_reviewable`, `already_reviewed`); React Query hooks (summaries fetched once per list, like earliest times).

- [ ] **Step 1: Failing tests** (demo contract and mapper tests mirroring Task 1's rules).
- [ ] **Step 2–4:** implement; `npm test`, `tsc`, lint green.
- [ ] **Step 5: Commit** `feat(mobile): reviews data layer`.

### Task 3: Customer screens

- Booking detail: when reviewable, "قيّم زيارتك" with five star buttons (each labelled "١ من ٥" … for screen readers), an optional text field and Send; after sending, "شكرًا لتقييمك".
- Business page: a "التقييمات" section with `★ ٤٫٦ · ١٢ تقييمًا`, the latest reviews (stars, first name, service, date, text, the business's reply), "عرض المزيد".
- Business card: `★ ٤٫٦ (١٢)` when the business has reviews (summaries fetched once per list).

- [ ] Failing tests for each; implement; green; commit `feat(mobile): rate a visit and see reviews`.

### Task 4: Business and admin screens

- Business mode → More → "التقييمات": every review (hidden ones marked), with a reply field per review (owner only).
- Admin home → "التقييمات": newest reviews with Hide / Show.

- [ ] Failing tests; implement; green; commit `feat(mobile): reply to reviews and hide abusive ones`.

### Task 5: Check and follow-ups; live

- [ ] Simulator capture of the business page reviews and the rating form; follow-ups (rating filter in search, editing or deleting one's own review, a business reporting a review); commit `docs: reviews follow-ups`.
- [ ] Live (only with the owner's yes): push 0031, regenerate types, run the live tests.
