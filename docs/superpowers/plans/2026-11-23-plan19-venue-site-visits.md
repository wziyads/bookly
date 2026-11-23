# Plan 19 — Venue Site Visits (Wave 3b) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Customers can book a free site visit to see a hall, istiraha or chalet before booking a session. Spec §7 venues: "An optional site visit, booked as a slot, before the session booking." Spec §11 wave 3: "site visits".

**Architecture:** Reuse the ordinary slot-booking engine rather than building a second one. A site visit is a booking of a hidden, free service «زيارة معاينة» / "Site visit" that the venue switches on. It brings the existing rules with it:
- slots, the venue's hours, prayer blocking, Ramadan and Eid hours;
- min notice and max days;
- `booking_limit`, `person_busy`, cancellation;
- notifications, the business calendar and walk-in-free flows.

Only what differs from an ordinary service is new:
- how the visit service is created and owned;
- that it is free and always for the booker;
- where the customer and the owner see it.

**Spec:** `docs/superpowers/specs/2026-11-21-bookly-design.md` §7 venues, §8.3 slot rules, §8.4, §8.9. The owner said "keep going".

## Builder's calls

**Switching visits on**
- The owner turns site visits on or off in venue settings, and sets:
  - the visit length: 30, 45 or 60 minutes, default 30;
  - who receives visitors: one of the venue's staff ("supervisors"). The owner can be added as staff the way other categories do; reuse that path.
  - the visit hours: the business's weekly hours and split shifts, edited with the existing hours editor, shown for venues only for visits.
- Switching on creates or reactivates the hidden service, priced 0, in each section the venue has, with the chosen staff. Switching off deactivates it; existing visit bookings stay.

**The service stays hidden**
- The visit service never shows in the normal services list, in search's "from" price or in the business page's services.
- A server-side marker identifies it, for example `services.kind = 'site_visit'` with a default of `'service'`, or a boolean; your call, record it.
- Only the venue's owner can create it, through a function. A plain service insert cannot set the marker.

**Booking a visit**
- From the venue page: «احجز زيارة معاينة» opens a slot picker (date, then time) for the visit service.
- The visit is always for the booker. No guests, groups, home visits or packages.
- Gender: the customer may visit any section regardless of their gender, as for venue bookings. Visit staff gender does not need to match.
- At most one upcoming visit per venue per account (a new `booking_limit`-style check for visit services, code `visit_limit`), on top of the existing limits.
- Price 0; the summary says «زيارة مجانية».

**After booking**
- **Notifications:** the existing booking kinds, with texts that say «زيارة معاينة» in place of the service name. In SMS that is Bookly's own wording, so it is allowed (0042 removed business-written names from SMS).
- **Customer:** visits show in My bookings as a booking card titled «زيارة معاينة · {{venue}}», with cancel.
- **Owner and staff:**
  - visits show in the venue's Calendar tab next to venue bookings, sorted by time;
  - the visit detail is the ordinary booking detail;
  - completed / no-show / cancel work as for ordinary bookings. Since 0042 an app booking can't be cancelled after it ends.

**Other places**
- **Reviews:** no review request after a visit (it is free and not a service).
- **Admin:** nothing new.
- **Demo:** the demo venue «قاعة الريان للاحتفالات» has visits on (30 minutes, one supervisor, hours Saturday–Thursday 16:00–22:00 with prayer blocking).

## Global Constraints
- Arabic first; Arabic-Indic digits; Hijri + Gregorian dates; identical ar/en keys.
- Every existing test stays green; other categories unchanged; the hardening guards hold.
- Functions redefined from their LATEST text with only the stated change.
- No live change without the owner's yes.

## Review Focus
1. The visit service never appears where services are listed (business page, search price, service pickers, walk-ins) and cannot be created or marked by a plain insert.
2. Two customers cannot hold the same visit slot with the same staff member; one customer cannot hold two upcoming visits at one venue.
3. Visits respect the venue's hours, prayer blocking and min notice like any slot service.
4. No review request and no package use for a visit; the price is 0 everywhere.
5. Switching visits off keeps existing visit bookings and their notifications intact.

### Task 1: Database — `0043_site_visits.sql` (+ tests)
### Task 2: App — owner settings, venue page button and slot picker, My bookings card, Calendar tab (+ tests)
### Task 3: Follow-ups and live (owner's yes)
