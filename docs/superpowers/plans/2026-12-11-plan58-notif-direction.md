# Plan 58 — Push and SMS texts in the right order Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A push or SMS whose text holds a name in the other language reads in the right order (follow-ups, "A push is written by the database and starts with the client's name").
- **Today:** a phone takes a text's direction from its first letter. An English owner's "New booking" for سارة shows as "Haircut, today 9:00 AM. :سارة", and an Arabic owner's for John Smith puts the name at the left and the full stop at the right.
- Seen on the Android emulator (2026-12-11) with test notifications: one mark at the start puts both right. iOS takes the direction the same way.

**Tech Stack:** Supabase Postgres (PGlite DB tests in `supabase/tests`).

**Base:** branch `notif-direction` from `main` (2398f3c), which has 0069.

## Decisions

- **Only where needed.** A text gets a mark at its start only when its first letter is not of the reader's language: U+200E (left-to-right mark) for English, U+200F (right-to-left mark) for Arabic. A name or free text that has letters of the other language is wrapped in U+2068 … U+2069 (first-strong isolate … pop directional isolate), as the app does with `isolateOther` in `apps/mobile/src/lib/bidi.ts`. Everything in the reader's own language stays exactly as today.
- **SMS too.** The same rule. Phones have read these marks for over ten years; a mark is one character and an isolate two, and an SMS that has one already holds Arabic.
- **Nothing else changes.** With those four characters taken out, every text, and every case where no text is sent, is byte-identical to 0069's.
- **No app change.** Only phones show these texts.

## Design

**Migration `0070_notif_direction.sql`.** Follow 0069 in shape, comments and grants. `set lock_timeout = '5s'`.

**`_bidi_iso(p_text text, p_en boolean) returns text`** (internal, `immutable`, `language sql`)
- Null stays null.
- For English (`p_en`), a text with an Arabic letter is wrapped in `chr(8296) || p_text || chr(8297)`. For Arabic, a text with a Latin letter. Otherwise unchanged.
- The letters are the app's: Arabic U+0620–U+064A, U+066E–U+06D3, U+0750–U+077F, U+FB50–U+FDFF, U+FE70–U+FEFC; Latin A–Z, a–z, U+00C0–U+024F. Build the ranges with `chr()` so the file has no invisible characters.

**`_bidi_line(p_text text, p_en boolean) returns text`** (internal, `immutable`, `language sql`)
- Null stays null.
- The first letter of the text (Arabic or Latin, as above; marks and isolates are not letters and are passed over): if it is Arabic and `p_en`, returns `chr(8206) || p_text`; if it is Latin and not `p_en`, returns `chr(8207) || p_text`. Otherwise, and for a text with no letter, unchanged.
- It looks inside isolates on purpose: not every phone skips an isolate when it chooses a line's direction.

**`_notif_words(p_id uuid, p_now timestamptz) returns table (title text, body text, open text)`**
- 0069's `_notif_text`, the whole function, under this name, `security definer set search_path = public` as before. The only change: each value that comes from a row goes through `_bidi_iso(…, en)`:
  - `biz`, at its one assignment.
  - `svc`, at each assignment from a row: the venue session's name, the service's name, and `waiting_open`'s service name. Bookly's own words ("Site visit", "group of 3") stay as they are.
  - `pname`, at both assignments; and `k.person_name` where the later branches use it directly (`new_booking`, `cancelled_by_customer`).
  - `who` (`guest_booked`), `pt.name` and `pr.name` (pet texts, push and SMS), and `n.data ->> 'note'` (an admin's reason).
- `_notif_when` and `_notif_day` are Bookly's words in the reader's language: untouched.

**`_notif_text(p_id uuid, p_now timestamptz)`** is replaced by a thin `language sql stable security definer set search_path = public` function with the same signature and column names:
```sql
select _bidi_line(w.title, l.en), _bidi_line(w.body, l.en), w.open
  from _notif_words(p_id, p_now) w
 cross join (select coalesce((select p.locale from notifications n join profiles p on p.id = n.user_id where n.id = p_id), 'ar') = 'en' as en) l;
```
- The reader's language is worked out as `_notif_words` does (no profile, as for a guest: Arabic).
- The callers (the push sender, 0027; the SMS sender, 0035) call `_notif_text` as before.
- The header says: from now on a new text is added to `_notif_words` (copied whole, as `_notif_text` was until now), and `_notif_text` only sets the direction.

**Grants.** `revoke all on function _notif_words(uuid, timestamptz), _bidi_iso(text, boolean), _bidi_line(text, boolean) from public, anon, authenticated;` The replaced `_notif_text` keeps its grants. Update `40-function-grants.test.mjs`.

## Tests: `supabase/tests/64-notif-direction.test.mjs`

- [ ] **The two helpers.**
  - `_bidi_iso`: an Arabic name for English is wrapped; a Latin name for Arabic is wrapped; same-language names, digits only, and null are not.
  - `_bidi_line`: English text starting with an isolated Arabic name gets U+200E; Arabic starting with a Latin name gets U+200F; text starting in its own language, text with no letter, and null are unchanged.
- [ ] **Byte-identical apart from the marks.** Load 0069's `_notif_text` under the name `_notif_text_0069`, the way `58-notif-text-once.test.mjs` loads 0061's. Run both over a matrix of real rows:
  - both languages;
  - names in Arabic, in Latin, mixed, and digits only;
  - a business with and without an English name; services with and without one;
  - every kind 0069 renders: venue, group, site visit, guest, pet push and SMS, admin, waiting, and the cases that render nothing.
  - Then assert both of these:
    - The current output with U+200E, U+200F, U+2068 and U+2069 removed equals 0069's, every column, every row, and the same rows missing.
    - Where every value is in the reader's language, the output equals 0069's with nothing removed.
- [ ] **The cases from the follow-up, exactly:**
  - an English customer, a business without an English name, `cancelled_by_business`: the body starts `U+200E U+2068 <Arabic name> U+2069 cancelled your booking`;
  - an Arabic owner, `new_booking` for "John Smith": `U+200F U+2068 John Smith U+2069 :`;
  - an English owner, `cancelled_by_customer` for an Arabic name with an Arabic-only service: both isolated, so their order holds;
  - an SMS: the same rule.
- [ ] **Existing tests.** Some compare texts byte for byte (for example `58-notif-text-once.test.mjs` against 0061). Where one now differs only by these four characters, remove them from the current output before comparing, with a one-line comment. Loosen nothing else.
- [ ] `npm run -s test:db`, `test:core`, `test:functions`, `test:scripts` all pass; `npm run -s scan:security` shows 0 findings.

## Docs

- [ ] Follow-ups (`docs/superpowers/plans/2026-11-21-plan1-followups.md`): strike the minor about the push starting with the client's name, and add a "Plan 58" section: what changed, the emulator check, and that it needs its own live step (0070, after 0069) with the owner's yes.

## Live

0070 is pushed live only after 0069 is, and only with the owner's yes. It needs no app build and no gate: the texts change as soon as it is live.
