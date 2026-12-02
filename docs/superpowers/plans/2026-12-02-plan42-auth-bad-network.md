# Plan 42 — Signing out and staying signed in on a bad network Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the open auth items in `docs/superpowers/plans/2026-11-21-plan1-followups.md` ("Offline sign-out fails" and "Auth edge cases", Customer app checks ~93-97) that a customer can hit:
1. Signing out with no network shows an error, although the device is already signed out.
2. A dead stored session reaches screens as `unknown` instead of `auth_required`, so the app never drops to signed out.
3. When the profile fails to load after a sign-in, the whole navigation stack unmounts, so a retry lands on Home instead of where the customer was (for example, the booking Confirm step).

**Architecture:** App only, no migration.
- **Facts checked in the installed `@supabase/auth-js` 2.119.2**, with `GoTrueClient.js` line numbers (re-check before relying on them):
  - `_signOut({ scope: 'local' })` removes the local session before it calls the server (~3476-3487). A failed server call is still returned as `error`.
  - A refresh failure on a 5xx is an `AuthRetryableFetchError` and keeps the session. Our `getSession` already maps it to `network`.
  - A 429 or other API error removes the session when the access token has expired (~4361-4380).
- So the "`getSession` returns null for 5xx and 429" item is already settled, and needs only a doc note.

**Tech Stack:** Expo / React Native, supabase-js, Jest.

**Spec:** this document. The items are quoted from the follow-ups doc's "Customer app checks" list.

## Global Constraints

- Arabic first, both languages; no new copy is expected. If one is needed, add it to both `ar.ts` and `en.ts`.
- `npm test -w apps/mobile`, tsc and lint stay green. No new dependencies.
- Only `supabaseBackend.ts`, `AuthGate.tsx`, their tests and the follow-ups doc change, unless a test helper needs a line.

## Review Focus

1. **Sign-out answered with a network error while the local session is gone.** Expect it to resolve, with no error shown on Profile.
2. **Sign-out fails while the session is still stored** (a storage error, not the network). Expect it to throw as today.
3. **`userId()` with a network failure.** Expect `network` to stay `network`, not become `auth_required`, which would sign the customer out.
4. **The profile fails on a fresh sign-in, then the retry works.** Expect the customer to be back on the screen they were on, and screen readers not to reach the hidden stack while the failure view shows.
5. **The profile fails at a cold start.** Expect the same retry and sign-out view as today.

---

### Task 1: Backend — sign-out that has already happened locally; dead sessions are `auth_required`

**Files:**
- Modify: `apps/mobile/src/data/supabase/supabaseBackend.ts` (`userId` ~97-102, `signOut` ~145-153).
- Test: `apps/mobile/src/data/supabase/supabaseBackend.test.ts`.

**Interfaces:**
- **Produces:**
  - `signOut()` resolves whenever no session is stored after the attempt. It rejects only while a session is still stored.
  - `userId()` throws `AppError('network')` for a retryable fetch failure, and `AppError('auth_required')` for any other auth error or a missing session.

- [ ] **Step 1: failing tests**, using the file's existing fake client:
  - `signOut resolves when the server call fails but the local session is gone`. `auth.signOut` resolves `{ error: { name: 'AuthRetryableFetchError', status: 0, message: 'Network request failed' } }`. `auth.getSession` then resolves `{ data: { session: null }, error: null }`. `await api.signOut()` resolves.
  - `signOut still fails while a session is stored`. Use the same error, but `getSession` returns a session. It rejects, and `toAppError(e).code` is `network`.
  - `a dead stored session is auth_required`. `auth.getSession` resolves `{ data: { session: null }, error: { name: 'AuthApiError', status: 400, code: 'refresh_token_not_found', message: 'Invalid Refresh Token' } }`. Any `userId()`-backed call (for example `getProfile()`) rejects with code `auth_required`.
  - `a network failure reading the session stays network`. With `{ name: 'AuthRetryableFetchError', status: 0 }`, the same call rejects with `network`.
- [ ] **Step 2:** run `npm test -w apps/mobile -- supabaseBackend` and see the new tests fail.
- [ ] **Step 3: implement.**
  - `signOut`: on `error`, read `db.auth.getSession()`. If it has no session (and no error, or only a session-missing error), return. Otherwise throw the original `error`.
  - Keep the push-token unregister before it, as it is.
  - `userId`: `if (error) { const e = authError(error); throw e.code === 'network' ? e : new AppError('auth_required'); }`.
- [ ] **Step 4:** `npm test -w apps/mobile -- supabaseBackend` is green.
- [ ] **Step 5:** commit `fix(mobile): signing out offline succeeds once this device is signed out; a dead session is auth_required` (`git commit --only -- <paths>`).

### Task 2: AuthGate keeps the stack while the profile is retried; follow-ups doc

**Files:**
- Modify: `apps/mobile/src/features/auth/AuthGate.tsx`.
- Test: create `apps/mobile/src/features/auth/AuthGate.test.tsx`, following `ProfileLoadFailed.test.tsx` for the auth setup.
- Modify: `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

**Interfaces:**
- **Consumes:** `useAuth().profileError` and `ProfileLoadFailed`, as today.
- **Produces:** `AuthGate` with the same props.

- [ ] **Step 1: failing tests.**
  - `the app stays mounted under the retry view`. Render `AuthGate` around a child holding a `useState` counter, bump it, and make the profile fail. The retry view shows (`common.retry`). Then make `refreshProfile` succeed and press retry. The child's counter keeps its bumped value, so it was not remounted.
  - `the hidden app is out of reach for screen readers`. While the failure view shows, the child's wrapper has `accessibilityElementsHidden` true and `importantForAccessibility` `'no-hide-descendants'`.
  - `no failure, no overlay`. Without a profile error, the retry view is absent.
- [ ] **Step 2:** run them and see them fail.
- [ ] **Step 3: implement.**
  - Always render `children` inside a `<View style={{ flex: 1 }}>`. While `profileError` is set, give that wrapper `accessibilityElementsHidden`, `importantForAccessibility="no-hide-descendants"` and `pointerEvents="none"`.
  - In that state, also render `ProfileLoadFailed` inside a `<View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]}>`. Use the theme's background colour via `useTheme()`, with the token name the theme already uses for screens.
  - Update the docblock.
- [ ] **Step 4:** `npm test -w apps/mobile`, `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile` are all green.
- [ ] **Step 5: follow-ups doc.** Edit the "Customer app checks" items:
  - "Offline sign-out fails…": `~~…~~ Done in Plan 42`.
  - "Auth edge cases":
    - strike "`getSession` returns null for any non-network error including 5xx and 429" with "Settled: auth-js 2.119 treats 5xx as retryable (kept, `network`) and itself drops the session on a 429 once the access token has expired";
    - strike "a stale session in `userId()` maps to `unknown`" (Done in Plan 42);
    - strike "the AppState listener is never removed" with "By design: one client per app run (`data/supabase/client.ts`)";
    - strike "`AuthGate` unmounts the stack…" (Done in Plan 42).
  - "Booking flow: … a failed sign-out after `auth_required` leaves the customer on Confirm with a message only": append "(partly: Plan 42 — an offline sign-out now succeeds)".
  - Add a section at the end, "## Plan 42 (2026-12-02): signing out and staying signed in on a bad network". It has three parts: Built, Minors left, and "App only; no migration."
- [ ] **Step 6:** commit `fix(mobile): the app stays put under the profile retry view; Plan 42 in the follow-ups doc` (`git commit --only -- <paths>`).
