# Plan 45 — Error messages screen readers announce Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the Plan 43 minor "Fields on other screens that show an error outside `Field` (a bare `Txt`) are still not linked to their input" (`docs/superpowers/plans/2026-11-21-plan1-followups.md`, Plan 43 section).
- About 67 places in 44 screens show an error as a plain red `<Txt color={colors.danger}>`. Examples: a save that failed, a walk-in that could not be added, a cancellation refused.
- VoiceOver and TalkBack never read these out when they appear, so a blind customer or owner presses "save" and hears nothing.

**Architecture:**
- **One shared component, `ErrorText`, in `theme/ui.tsx`.** It shows the text in the danger colour and announces it when it appears or changes. This is the same approach the booking flow's `Notice` already uses (`features/booking/parts.tsx` ~40-57):
  - Android: a polite live region.
  - iOS (no live regions): `AccessibilityInfo.announceForAccessibility`.
- **Screens:** each error line that appears in response to something (a failed save or load, a refused action, a validation message) switches from a bare danger `Txt` to `ErrorText`.
- **Guard:** a source-scan test stops new bare danger `Txt` lines from coming back, with a short allowlist for the ones that are not errors.

**Tech Stack:** Expo / React Native, Jest.

**Spec:** this document.

## Global Constraints

- No new copy, no visual change: same colour, same text variant, same place on screen.
- `npm test -w apps/mobile`, `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile` stay green. No new dependencies.
- Do not change `Notice` (`features/booking/parts.tsx`), `NameAndGender.tsx`'s alert view or `Field`. They already announce.
- Badges with a danger colour (`<Badge … color={colors.danger}>`) are not text lines. Leave them.

## Review Focus

1. **A screen opens with no error.** Expect nothing announced and nothing extra in the accessibility tree.
2. **The same error shows twice in a row** (the owner presses save again and it fails the same way). The text does not change, so expect no second announcement. That is acceptable, and the same as `Notice`. Do not force one.
3. **An error that is always on screen from the first render**, as a standing state rather than a reaction (for example a hint shown while two fields are empty). Expect it to stay a plain `Txt`, listed in the guard's allowlist with a one-line reason. Announcing it on every screen open would be noise.
4. **Existing tests** find these texts with `getByText`. Expect them to pass untouched: the text is still a `Text` node.
5. **Light and dark themes.** Expect the colour to come from `useTheme().colors.danger`, as today.

---

### Task 1: `ErrorText` in `theme/ui.tsx`

**Files:**
- Modify: `apps/mobile/src/theme/ui.tsx` (add next to `Txt`, ~48).
- Test: `apps/mobile/src/theme/ui.test.tsx` (exists, from Plan 43; add to it).

**Interfaces:**
- **Produces:**
  ```ts
  export function ErrorText({ text, variant = 'body', style }: { text: string; variant?: 'body' | 'small'; style?: StyleProp<TextStyle> }): JSX.Element
  ```
  - It renders a `View` with `accessible`, `accessibilityRole="alert"` and `accessibilityLiveRegion="polite"`. Inside is a `Txt` with that `variant`, the colour `colors.danger` and the `style`.
  - An effect on `[text]` calls `AccessibilityInfo.announceForAccessibility(text)` when `Platform.OS === 'ios'`.
  - Use the variant names `Txt` already accepts. If `Txt`'s variant type is a named type, reuse it instead of the literal union.

- [ ] **Step 1: failing tests.**
  - `ErrorText shows the text as an alert with a polite live region`. Render `<ErrorText text="تعذّر الحفظ" />`. The text is on screen, and its wrapper (find it by `accessibilityRole` `alert`) has `accessibilityLiveRegion` `'polite'`.
  - `ErrorText announces on iOS when it appears and when the text changes`. Spy on `AccessibilityInfo.announceForAccessibility`. Check how the test environment sets `Platform.OS`; jest-expo's default preset is iOS. If it is not iOS, set it for this test and restore it afterwards. Mount: one call with the text. Re-render with the same text: still one. Re-render with a new text: a second call with the new text.
  - `ErrorText keeps the small variant`. With `variant="small"`, the inner text's style has the same `fontSize` as `<Txt variant="small">`.
- [ ] **Step 2:** run `npm test -w apps/mobile -- ui.test` and see them fail.
- [ ] **Step 3:** implement as in Interfaces.
- [ ] **Step 4:** `npm test -w apps/mobile -- ui.test` is green.
- [ ] **Step 5:** commit `feat(mobile): ErrorText — an error line screen readers announce` (`git commit --only -- <paths>`).

### Task 2: Screens use `ErrorText`; guard test; follow-ups doc

**Files:**
- Modify: the screens that render `<Txt … color={colors.danger}>` for an error. Find them with:
  ```bash
  grep -rn -E "<Txt[^>]*color=\{colors\.danger\}" apps/mobile/src | grep -v '\.test\.' | grep -v 'theme/ui.tsx'
  ```
  At the time of writing this lists 67 lines in 44 files under `features/` (admin, auth, biz, booking, bookings, business, discovery, group, packages, pets, profile, reviews, venue). Some `Txt` elements span lines, so also check `color={colors.danger}` lines whose `<Txt` sits on the line above.
- Create: `apps/mobile/src/theme/errorText.guard.test.ts`.
- Modify: `docs/superpowers/plans/2026-11-21-plan1-followups.md`.

**Interfaces:**
- **Consumes:** `ErrorText` from Task 1.

- [ ] **Step 1: the guard test, failing.**
  - `errorText.guard.test.ts` walks `apps/mobile/src` with `readdirSync`/`readFileSync`, the way `src/appConfig.test.ts` reads files. It skips `*.test.*` files and `theme/ui.tsx`.
  - It fails for every `.tsx` file holding a `<Txt` element whose props include `color={colors.danger}`. Match on the text between `<Txt` and the next `>`, so props spread over several lines are caught.
  - A small `ALLOWED` map of `'relative/path.tsx': 'reason'` holds the deliberate exceptions. Start it empty, run it and see it list every current site.
- [ ] **Step 2: convert.** Go file by file:
  - **An error that appears in response to something** (most are `{error ? <Txt color={colors.danger}>{error}</Txt> : null}`): use `<ErrorText text={error} />`. Keep `variant="small"` where the `Txt` had it, and pass through any `style`.
  - **When the child is not a plain string** (for example a `countText(...)` call or a `t(...)` key): pass that expression as `text`.
  - **When the child mixes text and elements**, or the line is a standing hint shown from the first render (Review Focus 3): leave it a `Txt`. Add the file to `ALLOWED` with a one-line reason.
  - Remove imports left unused (`useTheme`/`colors` may still be needed for other uses in the file). Lint must stay clean.
- [ ] **Step 3:** run `npm test -w apps/mobile`, `npx tsc --noEmit -p apps/mobile` and `npm run lint -w apps/mobile`, and confirm all are green. The guard passes, and every existing screen test passes untouched. If an existing test breaks, it is because it read the `Txt`'s exact parent or props. Fix the test only when the change in structure is the cause, and say so in the report.
- [ ] **Step 4: follow-ups doc.**
  - In the Plan 43 section's "Minors left", strike `Fields on other screens that show an error outside Field (a bare Txt) are still not linked to their input` with `~~…~~ Done in Plan 45 (announced as they appear; see ALLOWED in theme/errorText.guard.test.ts for the few left as plain text)`.
  - Add a section at the end, "## Plan 45 (2026-12-05): error messages screen readers announce". It has three parts:
    - Built: the component, the count of sites converted and the guard;
    - Minors left: the allowlisted sites, and the same error repeated is not re-announced;
    - "App only; no migration."
- [ ] **Step 5:** commit `fix(mobile): error messages on every screen are announced to screen readers; a guard keeps them that way; Plan 45 in the follow-ups doc` (`git commit --only -- <paths>`).
