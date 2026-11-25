# Plan 38 — Old staff and business photos are queued for clean-up by the database

> Lighter mode: one implementer, one review. Repo audit (2026-11-25) item 6.

## Problem
Storage allows at most 3 files in a staff photo folder (12 for a business; `0024_review_fixes.sql`). The app removes an
old file "best effort" (`apps/mobile/src/data/supabase/biz.ts` `setStaffPhoto`, `deletePhoto`), but Storage's `remove()`
reports failure in its reply instead of throwing, so a failed removal goes unnoticed. After two, the staff member's folder
is full and every new photo is refused, with no way to clean it from the app.

## Fix (migration `0059_photo_cleanup.sql`)
Mirror pets (`_queue_pet_photo`, `0037_pets.sql` ~L121): triggers that insert the old path into `storage_cleanup`
(`bucket = 'photos'`, `on conflict (path) do nothing`):
- `staff`: after update of `photo_path` when it changes (old not null), and after delete (old not null).
- `business_photos`: after delete.
Trigger functions `security definer`, `set search_path = public`, revoked from public/anon/authenticated, like
`_queue_pet_photo`. Read `storage_cleanup` and the clean-up job (`0040_storage_cleanup.sql`, `supabase/functions/storage-cleanup`)
to confirm a path already removed by the app is handled (no error, row cleared). Keep the app's immediate best-effort
removes. `set lock_timeout = '5s'`.

Note: the clean-up job itself still needs the owner's secret (`docs/storage-cleanup.md`); queuing is correct either way.

## Tests
`supabase/tests/55-photo-cleanup.test.mjs`: changing a staff photo queues the old path; clearing it queues it; same path
again queues nothing; deleting a staff member with a photo queues it; deleting a business photo queues its path; a queue
insert conflict is ignored; trigger functions not executable by clients.

## Doc
Follow-ups doc: Plan 38 section; strike the audit's photo-folder item with `~~…~~ Done in Plan 38`. "Not live yet: push 0059
(owner's yes)."
