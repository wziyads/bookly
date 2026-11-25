# Plan 34 — Free-cancel deadline and home-visit departure shown as a clock time

> For agentic workers: one implementer, then one combined review (lighter mode, 2026-11-25).

**Goal:** close the Plan 12 minor "the customer never sees the departure time or the free-cancel deadline as a time".
Today the customer only learns about the free-cancel window from the cancel dialog's late warning ("less than N hours").
App only; no migration (every value is already on `MyBooking` / the venue booking: `start`, `busyFrom`, `atHome`,
`cancelFreeHours`, `siteVisit`).

## Builder's calls (smallest complete change)
- **Deadline** = `cancelFrom(b)` (already in `features/bookings/CancelBooking.tsx`: `busyFrom` for a home visit,
  `start` otherwise) minus `cancelFreeHours` hours. Put one helper `freeCancelUntil(b)` next to `cancelFrom`; reuse it
  in `CancelBooking`'s `late` check so the rule lives in one place.
- **Booking detail** (`features/bookings/BookingBody.tsx`), only while the booking is confirmed, cancellable and not a
  site visit (site visits are never late, as `CancelBooking` says):
  - before the deadline: ar «الإلغاء المجاني حتى {{when}}», en "Free cancellation until {{when}}";
  - after it (still cancellable): ar «الإلغاء الآن يُسجَّل إلغاءً متأخرًا», en "Cancelling now counts as a late cancellation".
  - `cancelFreeHours` of 0: show nothing.
- **Home visit** (same screen): while confirmed and before `busyFrom`, ar «يخرج الموظف إليك {{when}}»,
  en "The team member leaves for you {{when}}".
- **Group** (`GroupBookingBody.tsx`): same free-cancel line from the group's first start, as `CancelBooking` counts.
- **Venue booking** (`features/venue/VenueBookingDetail.tsx`): same free-cancel line from `start` and its
  `cancelFreeHours`, replacing nothing else.
- **`{{when}}`**: reuse what the app already has for a time with its day (look in `lib/dates.ts` for a today/tomorrow
  helper; `formatTime` + `dualDate` as in `useBookingWhen` otherwise). Riyadh time, Arabic-Indic digits in Arabic.
- No change to the dialog, the server, or notifications.

## Tests
Before/after the deadline, `cancelFreeHours` 0, site visit (no line), home visit departure line, a group, a venue booking;
the shared helper; the existing `CancelBooking` late tests stay green.

## Doc
Follow-ups doc: a short Plan 34 section ("App only; no migration") and strike the Plan 12 minor with `~~…~~ Done in Plan 34`.
