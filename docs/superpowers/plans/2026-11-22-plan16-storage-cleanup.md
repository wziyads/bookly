# Plan 16 — Storage Clean-up Job Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Files queued in `storage_cleanup` (business and staff photos since earlier plans, pet photos since Plan 13, account deletion) are actually removed from Storage, so deleted people's photos do not linger (spec privacy section, PDPL; review finding I3 of Plan 13).

**Architecture:** An Edge Function `storage-cleanup` uses the service role (Supabase injects `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` into functions) to call the Storage API `remove` for a batch of queued `(bucket, path)` rows and deletes the rows it removed. A cron job calls it every 15 minutes through pg_net with a shared secret header; the secret lives in Vault (`storage_cleanup_secret`) and in the function's secrets (`STORAGE_CLEANUP_SECRET`). Without the secret nothing runs (same "ready for keys" approach as SMS). Pure helpers (batching, result reading) in `supabase/functions/_shared/cleanup.ts`, tested with the Node runner.

## Builder's calls

- Batch of up to 100 rows per call, oldest first, grouped by bucket; a row whose file is already gone counts as removed; a failed batch stays queued with `attempts + 1` and `last_error` (no paths in logs); after 5 attempts it stays for an admin to see.
- The function refuses calls without the right secret (401), logs only counts.
- `storage_cleanup` gains `attempts int`, `last_error text`, `created_at` if missing.
- Owner's steps: set the two secrets (guide section in `docs/sms-setup.md`'s style, or a short `docs/storage-cleanup.md`), Claude deploys and pushes with the owner's yes.

## Review Focus

1. A forged call removes nothing.
2. Rows are deleted only after Storage confirms removal (or the file is already gone).
3. One bad path does not block the rest.
4. No file path or person data in logs or `last_error`.
5. Without the secret the job does nothing and the queue is kept.

### Task 1: Database — `0040_storage_cleanup.sql` (+ tests): columns, `_cleanup_post()` (pg_net to the function with the Vault secret; tests stub it), cron job every 15 minutes.
### Task 2: Edge Function `supabase/functions/storage-cleanup/` + `_shared/cleanup.ts` + tests; owner guide.
### Task 3: Live (owner's yes): push, deploy, owner sets secrets; check the queue drains.
