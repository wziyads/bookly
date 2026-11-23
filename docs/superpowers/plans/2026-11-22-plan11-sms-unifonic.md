# Plan 11 — Real SMS through Unifonic Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sign-in codes and booking SMS are sent through Unifonic with the sender name "Bookly", ready for the owner's keys; until the keys are set, everything behaves exactly as today (codes only for test numbers, SMS rows `recorded`).

**Architecture:** Sign-in codes: Supabase Auth's **Send SMS hook** calls an Edge Function `send-sms` (Standard Webhooks signature), which posts to Unifonic and reports failures back to Auth. Booking SMS: the existing dispatcher (`dispatch_notifications`, 0027) sends its `sms` rows through pg_net to Unifonic when the Unifonic key is in Supabase Vault, and a collector reads the results like push results. Pure helpers (message text, request, response parsing) live in `supabase/functions/_shared/unifonic.ts` and are tested with Node's built-in runner.

**Tech Stack:** Supabase Edge Functions (Deno), pg_net, Supabase Vault, Node 22 test runner (type stripping), PGlite.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §8.9 (notifications), §13 (SMS provider and sender name). Owner's decisions 2026-11-22: provider **Unifonic**, sender name **"Bookly"**; the owner has a commercial registration.

**Unifonic (from its docs, to confirm against the account):** `POST https://el.cloud.unifonic.com/rest/SMS/messages`, form fields `AppSid`, `SenderID`, `Recipient` (international digits, no `+`/`00`), `Body` (Unicode allowed); JSON response with `success` true/false, `errorCode`, `message`, and `data.MessageID` on success. Docs: https://docs.unifonic.com/reference/sendmessage

## Builder's calls

- Sign-in text (Arabic, short — one Unicode segment): `رمز الدخول إلى Bookly: 123456` then a line `لا تشاركه مع أحد`.
- Secrets (set by the owner, never in commits or chat): Edge Function secrets `UNIFONIC_APP_SID`, `SEND_SMS_HOOK_SECRET`, optional `SMS_SENDER` (default `Bookly`); Vault secret `unifonic_app_sid` for the dispatcher (optional `sms_sender`).
- Booking SMS: without the Vault secret → `recorded` (today's behaviour); with it → sent; a refused send retries twice after 5 minutes, then `failed` with Unifonic's error code.
- Test numbers keep working: Auth never sends to them (Supabase docs).

## Global Constraints

- No secret in code, tests, commits, logs or chat; the function logs no phone numbers or codes.
- Existing tests stay green; with no secret configured, behaviour is unchanged.
- Live changes (deploying the function, pushing the migration, turning the hook on) only with the owner's yes; secrets and dashboard toggles are done by the owner.

## Review Focus

1. **No keys, no change:** without the Vault secret every SMS row is `recorded` exactly as today. → Task 1.
2. **Forged hook calls:** a request without a valid signature never sends an SMS. → Task 2.
3. **Unifonic refuses or is down:** sign-in returns an error to Auth (the app shows "try again"), booking SMS retry then fail; nothing is marked sent. → Tasks 1, 2.
4. **Phone format:** `+9665XXXXXXXX` becomes `9665XXXXXXXX`; anything else is refused before calling Unifonic. → Task 2.
5. **Privacy:** no phone number, code or key appears in logs or `last_error`. → Tasks 1, 2.

### Task 1: Database — `0035_sms_unifonic.sql`

- `_secret(p_name text) returns text` (reads `vault.decrypted_secrets`; null if absent or Vault unavailable; tests redefine it). `_sms_post(p_phone text, p_body text) returns bigint` (pg_net form POST; tests redefine it).
- `dispatch_notifications` (latest text) — the `sms` branch: no secret → `recorded` as before; otherwise `_sms_post`, store the request id (`notifications.sms_request bigint`), status stays `sending`.
- `collect_sms_results()` — like `collect_push_results`: `success` true → `sent`; otherwise retry (attempts < 3, 5 minutes) or `failed` with `last_error = 'unifonic:' || errorCode`. Scheduled with the existing collector job (redefine the job from 0028's text) or called from it.
- Tests `supabase/tests/32-sms.test.mjs`.

### Task 2: Edge Function — `supabase/functions/send-sms/`

- `supabase/functions/_shared/unifonic.ts`: `signInText(code)`, `toRecipient(phone)` (`invalid` unless `+9665` + 8 digits), `unifonicForm({ appSid, sender, recipient, body })`, `readUnifonic(json)` → `{ ok, messageId?, error? }`. Tests `unifonic.test.ts` (node --test).
- `supabase/functions/send-sms/index.ts`: verify the Standard Webhooks signature (`npm:standardwebhooks`), build the text, post, return `{}` or `{ error: { http_code, message } }` (generic message, no phone).
- `npm run test:functions` script; added to `npm test`.

### Task 3: Owner's setup guide — `docs/sms-setup.md`

Steps in Arabic and English: open the Unifonic account; register the sender name "Bookly" with the commercial registration; create an app → AppSid; tell Claude; set the secrets (`npx supabase secrets set …` and the Vault secret in the SQL editor); with the owner's yes Claude deploys the function and pushes 0035; the owner turns on Authentication → Hooks → Send SMS (HTTPS, the function URL, generate secret → set as `SEND_SMS_HOOK_SECRET`); sign in with a real number to check; then remove the test numbers before launch.

### Task 4: Follow-ups and live

- [ ] Follow-ups; live only with the owner's yes (deploy function, push 0035); hook switch-on and secrets by the owner.
