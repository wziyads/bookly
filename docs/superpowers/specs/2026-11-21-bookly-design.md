# Bookly — Booking App for Qassim — Design

*Draft 2 for owner approval · 2026-11-21*

Every decision in this document is marked in the decision log (§15) as one of:
**Owner** (the owner decided it), **Builder** (the builder's call, the owner may override), or
**Proposed** (waiting for the owner's answer; the builder's recommendation is used until then).

---

## 1. What we are building

Bookly is a booking marketplace for **Qassim province** (Buraydah, Unaizah, Ar Rass, and nearby
towns). Customers find a local business, see real availability, and book in a few taps. Businesses
run their calendar, staff, clients, and deposits from the same app.

It covers five kinds of business:

| Category | Books by | Wave |
|---|---|---|
| Barbers | time slot | 1 |
| Spas | time slot | 1 |
| Event services (makeup, henna, photography) | time slot | 1 |
| Pet clinics and grooming | time slot, for a pet | 2 |
| Event venues (wedding halls, istirahas, chalets) | session on a date | 3 |

## 2. Why

Booksy and similar apps assume Western habits. In Qassim, booking still runs on phone calls and
WhatsApp, and people expect things those apps don't offer: separate spaces for men and women,
privacy for women staff, schedules that respect prayer, Ramadan and Eid, Hijri dates, mada / Apple
Pay / STC Pay, and Arabic first. Bookly should feel like it was made here, not translated.

## 3. Goals, non-goals, anti-goals

**Goals**
- A customer in Qassim can book any of the five categories without phoning anyone.
- A business can run its day from the app: calendar, staff, walk-ins, deposits, no-shows.
- The cultural rules in §7 are part of the booking engine, not optional extras.
- Each wave is used by real businesses in a pilot before the next wave starts.

**Non-goals (for now)**
- Restaurants, sports courts, ticketed events, and regions outside Qassim.
- A customer website. Customers use the mobile app.
- Point-of-sale, accounting, or payroll for businesses.
- VAT invoices issued on behalf of businesses (§9).

**Anti-goals: these are failures even if the app "works"**
1. A woman is booked with a male therapist or stylist, or lands in a mixed space she didn't choose.
2. A woman staff member's face is shown publicly without her consent.
3. Two customers hold the same staff slot, room, or venue session.
4. Customer phone numbers or pet medical records are visible to someone who shouldn't see them.
5. The app feels English-first: stiff Arabic, broken right-to-left layout, Gregorian-only dates.
6. Money is left in limbo: a deposit is taken but the booking fails, or a refund can't be traced.

## 4. Constraints

- **Locale:** timezone `Asia/Riyadh`, currency SAR, Friday–Saturday weekend. Arabic is the default
  language, with wording natural to Saudi readers and full right-to-left layout. English is second.
- **Hijri dates** follow the Umm al-Qura calendar. Ramadan and Eid can start a day off the
  calculated date because of moon sighting, so an admin must be able to adjust those dates.
- **Saudi PDPL:** explicit consent, an Arabic privacy policy, data minimisation, and account
  deletion. Gender, phone numbers, and pet health records are treated as sensitive.
- **VAT 15%:** all prices are shown VAT-inclusive. Bookly's own invoices to businesses must follow
  ZATCA e-invoicing (Fatoora) rules.
- **Messaging:** SMS needs a sender name registered through a Saudi provider. WhatsApp needs Meta
  business verification and pre-approved templates. Both take weeks and need a commercial registration.
- **Payments:** a SAMA-licensed gateway supporting mada, Apple Pay, STC Pay, and cards.
- **Business verification:** every business gives a Commercial Registration (CR) number. Pet
  clinics also give their veterinary licence. An admin approves each business before it is listed.
- **App stores:** an Apple Developer account and a Google Play account in the owner's name.

## 5. Approaches considered

| Question | Options | Decision |
|---|---|---|
| Scope at launch | All five categories at once · **three waves** · separate apps per category | **Three waves** (Owner). All-at-once delays feedback by months; separate apps mean 5× the upkeep and no cross-booking. |
| Where to launch | All of Saudi Arabia · **one region** | **Qassim** (Owner). A marketplace needs density; one region done well beats a thin national spread. |
| Codebase | Build on BookAll (`~/myproject`) · **fresh codebase, BookAll as reference** | **Fresh** (Owner). Slower start, but a clean model for these five categories. |

## 6. Lessons from BookAll

BookAll is an earlier prototype at `~/myproject` (Expo + Supabase). Its type check and its 31
database tests pass. It is a reference only; no code is copied without review.

**Keep**
- Booking rules live in the database. One function is the only way to create a booking; it locks
  what it needs, and row-level security blocks direct inserts.
- Booking-rule tests run on an in-process Postgres (PGlite) with a stand-in for Supabase auth, so
  they need no account and run in seconds.
- Arabic by default, every UI string wrapped in `t()`.
- A demo mode with seeded businesses, so the app can be tried with no backend.

**Change**
| BookAll | Bookly |
|---|---|
| One open–close range per weekday | Several shifts per day, per staff member, plus breaks and dated exceptions |
| "Anyone" bookings have no staff member, so availability needs complex counting | Every booking is assigned a specific staff member at booking time, chosen automatically if the customer picks "anyone" |
| Locking only | Locking **and** database exclusion constraints, so a code bug cannot create a double booking |
| Halls booked as "nights", checked at noon | Named sessions with real start and end times, per section |
| Email and password | Phone number and SMS code |
| Defaults `UTC` and `USD` | `Asia/Riyadh` and `SAR` |
| No gender, prayer, deposit, or payment concepts | All four are core |

---

## 7. Cultural rules

These apply to every category and are enforced by the booking engine.

### 7.1 Gender
- A business serves **men**, **women**, or **both**. "Both" means a men's section and a women's
  section, each with its own staff and rooms. The badge is shown everywhere the business appears.
- **Staff gender** is recorded. A service can require staff of the same gender as the person being
  served. This is always on for spa treatments and off by default for services where it doesn't apply.
- **Customer gender** is self-declared at sign-up. When booking for someone else, the booker states
  that person's gender. The rule checks the person *receiving* the service.
- A person can only be booked into the section that matches their gender.
- Search has filters for "women only", "men only", and "female staff".

### 7.2 Privacy
- Each staff member chooses whether their face photo is public. If not, only work samples show.
  A business can hide all staff photos with one setting.
- The **owner** and the **assigned staff member** see a customer's name and phone number. Other staff
  see the first name and the service only.
- A customer's gender is visible only to businesses they book with.

### 7.3 Prayer
- Each business chooses whether it closes for prayer and for how many minutes. When on, those
  windows are blocked on every day's calendar, calculated for the business's city. Friday Jumu'ah
  uses a longer window that the business sets.
- Each service has a setting, **"may continue through prayer"**:
  - Off (default for short services): a slot that would overlap a prayer window is not offered.
  - On (default for services over 90 minutes, such as bridal makeup): the booking may span a prayer
    window, and the window's length is added to the booking as a pause.
- Home visits follow the same setting.

### 7.4 Ramadan and Eid
- A business sets its Ramadan hours once. They switch on and off with the Hijri calendar.
- Eid days can be closed or given special hours and prices.
- An admin can shift Ramadan and Eid dates by a day when the official announcement differs.

### 7.5 Dates and language
- Dates show in Hijri and Gregorian together. The customer picks which comes first.
- All notifications use the customer's chosen language.

---

## 8. Product design

### 8.1 Roles
| Role | Can do |
|---|---|
| Customer | Book for themselves, for other people (mother, child, guests), and for their pets |
| Business owner | Everything for their business: profile, services, staff, hours, policies, bookings, income |
| Staff member | See and manage their own calendar. An owner can add staff who never install the app; a staff member can link an account later by phone number |
| Platform admin | Approve businesses, handle disputes and refunds, hide abusive reviews, manage cities and categories (web panel) |

It is **one app** with a customer mode and a business mode.

### 8.2 Core concepts
- **Business** → sections (for "both") → **staff**, **rooms**, **services**.
- **Service:** name, duration, buffer after, price, gender rule, prayer setting, deposit rule,
  which staff can do it, whether it needs a room, whether it is offered as a home visit.
- **Schedule:** shifts per staff member per weekday, breaks, dated exceptions (leave, Eid), a
  Ramadan schedule, and the business's prayer windows.
- **Booking:** who booked, who is served (and their gender), service, assigned staff, room if
  needed, start and end, price, deposit, status.
- **Venue** (wave 3) → sections → **sessions** on dates. **Pet** (wave 2) → vaccination records.

### 8.3 When a slot is offered
A time is offered for a service only if all of these hold:
1. A staff member who can do the service is on shift for the whole duration plus buffer.
2. That staff member has no break, exception, or other booking in that time.
3. The gender rule (§7.1) is met.
4. If the service needs a room, a room in the right section is free.
5. The prayer rule (§7.3) is met.
6. The time respects the business's minimum notice and maximum days ahead.

Unpaid holds (§8.5) count as taken until they expire. The same checks run again inside the
booking function at the moment of booking, backed by exclusion constraints on staff time and
room time.

### 8.4 Booking modes
1. **Slot booking:** service → staff member or "anyone" → date → time.
2. **Home visit** (barbers and event services, if the business enables it): the customer's location
   is checked against the business's service radius, a travel fee is added, and travel time is
   blocked on the staff member's calendar before and after.
3. **Group booking** (event services): one booker, several people, spread across staff in parallel
   or back to back, with each person's gender checked. One booking, one payment.
4. **Session booking** (venues, wave 3): date → session → section(s) → guest count → add-ons.
   A section can have only one booking for any overlapping time.

### 8.5 Booking lifecycle
`pending_payment` → `confirmed` → `completed` · `no_show` · `cancelled_by_customer` · `cancelled_by_business`

- No deposit required: the booking is `confirmed` at once.
- Deposit required: the booking is held as `pending_payment` for 15 minutes (slots) or 24 hours
  (venues) and released automatically if unpaid.
- Each business sets a cancellation policy: free until X hours before, after which the deposit is
  kept. Venues set a refund schedule by days before the event.
- If the business cancels, the customer is refunded in full.
- A business can require a deposit from a customer with repeated no-shows.
- **Walk-ins:** staff add one in two taps so the calendar stays accurate.

### 8.6 Category details

**Barbers (wave 1)** — split shifts, a walk-in queue next to bookings, and common services
pre-filled at sign-up.

**Spas (wave 1)** — gender matching always enforced, rooms as a bookable resource, and packages
(for example four sessions). In wave 1 packages are sold in the shop and the app only tracks the
sessions left.

**Event services (wave 1)** — a portfolio gallery, bridal packages (a trial session plus the event
day), deposits, group bookings, and home visits.

**Pet clinics (wave 2)**
- Pet profiles: name, species, breed, birth date, sex, weight, photo.
- Vaccination records. The clinic adds them after a visit. The owner can add older ones, which are
  labelled "added by owner".
- Reminders when a vaccine or check-up is due.
- A clinic can see a pet's records only after a booking with that clinic, and keeps access to
  records it created. The owner can see and delete all of their pet's data.
- Grooming is a normal slot service with prices by pet size.

**Venues (wave 3)**
- Profile: type, capacity per section, men's and women's sections, amenities, photos.
- Sessions (for example "Evening 7pm–2am" or "Full day") priced per date, with weekend, Eid, and
  peak pricing.
- An optional site visit, booked as a slot, before the session booking.
- A payment schedule (for example 30% on booking and the rest by a set date) and a refund schedule.
- The venue's terms, which the customer must accept. The acceptance is stored with a timestamp.
- Add-ons such as catering or a sound system.

### 8.7 Discovery
- Home: categories, a city picker, and "available today".
- Filters: category, city or district, men / women, female staff, home visit, price, rating, date.
- Business page: photos, services with VAT-inclusive prices, staff, hours with prayer and Ramadan
  notes, location, reviews.
- Only approved businesses appear.

### 8.8 Reviews
One review per completed booking. The business can reply publicly. Admins can hide abusive reviews.

### 8.9 Notifications
| To | When | Channel |
|---|---|---|
| Customer | Confirmation, 24-hour and 2-hour reminders, changes, cancellation, deposit receipt, review request, vaccine due | WhatsApp, then SMS if WhatsApp fails, plus push |
| Guest booked by someone else | Confirmation and reminders | WhatsApp or SMS |
| Business | New booking, cancellation, deposit received, daily agenda | Push, with WhatsApp for the daily agenda |

Until WhatsApp is approved, SMS and push carry everything.

### 8.10 Business dashboard
Calendar by day, week, and staff member · add walk-ins · mark completed or no-show · client list
with visit history and notes · editors for services, staff, hours, Ramadan hours, prayer settings ·
deposit and cancellation policy · income summary.

---

## 9. Money

- **Customers pay no booking fee.**
- **Default: pay at the business**, in cash or on the business's own card machine.
- **Online payment** is used for deposits, and optionally for full prepayment, through the gateway
  with mada, Apple Pay, STC Pay, and cards.
- **Bookly does not hold businesses' money.** Each business is set up as its own sub-merchant
  through the gateway's marketplace or split-payment product. The money goes to the business and
  Bookly's fee is split off automatically. This must be confirmed with the gateway before payment
  work starts. If it is not possible, online deposits move out of wave 1.
- Every payment, refund, and fee is written to a ledger that can be reconciled against the gateway.
  Payment webhooks are idempotent.
- **Receipts and invoices:** the business is the seller. The app gives the customer a receipt.
  Businesses issue their own VAT invoices. Bookly issues ZATCA-compliant invoices to businesses for
  its fees.
- **Business model (Owner):** free for businesses during the pilot, with a small fee on online
  deposits only, then a monthly subscription once businesses rely on the app. See §15.

---

## 10. How it gets made

| Part | Choice | Note |
|---|---|---|
| Mobile app | Expo (React Native), Expo Router, TypeScript | One app, iOS and Android |
| Backend | Supabase: Postgres, phone OTP login, row-level security, Edge Functions, Storage, Realtime | Booking rules in the database, as in §6 |
| Admin panel | Next.js | Web only |
| Payments | Moyasar first, behind an interface | Swappable for HyperPay or Tap if the sub-merchant model needs it |
| WhatsApp | Meta WhatsApp Cloud API | Templates approved in Arabic and English |
| SMS | A Saudi provider (Unifonic or Taqnyat) | Also sends login codes |
| Push | Expo Notifications | |
| Prayer times | Calculated with the Umm al-Qura method from city coordinates (the `adhan` library) | Includes the longer Isha interval in Ramadan; no external service |
| Hijri dates | Umm al-Qura via `Intl` | Verify support on the Hermes engine; use a library if it is missing |
| Maps | Native device maps | |
| Crash reporting | Sentry | |

---

## 11. Waves

The earlier estimate of about two months for wave 1 was too tight for everything listed, and some
steps depend on outside approvals. Wave 1 is therefore split so a pilot can start early.

**Wave 1a — pilot core (barbers, spas, event services)**
Phone login · Arabic and English, right-to-left · customer and business modes · business sign-up
and admin approval · services, staff, rooms, split shifts, exceptions · slot booking with every
rule in §8.3 · gender and privacy rules · prayer blocking, Ramadan and Eid hours, Hijri dates ·
discovery and filters · pay at the business · cancellation policy · walk-ins · SMS and push
notifications · business dashboard · basic admin panel · demo mode.
*Ends with a pilot with a handful of businesses in Buraydah.*

**Wave 1b — public launch**
Online deposits and the ledger · WhatsApp notifications · reviews · home visits · group bookings ·
spa package tracking · disputes and refunds in the admin panel · app store release.
*If time is short, cut in this order: group bookings, home visits, online deposits.*

**Wave 2 — pet clinics**
Pet profiles · vaccination records and access rules · vaccine reminders · licence check · grooming
with size pricing.

**Wave 3 — venues**
Venue profiles and sections · sessions and peak pricing · site visits · payment and refund
schedules · terms acceptance · add-ons · optional Tabby / Tamara.

**Later**
Loyalty points · gift vouchers by WhatsApp · waitlist · shareable business web pages · online
package sales · VAT invoices for businesses · more regions.

## 12. Quality

- **Database tests** for every rule in §7 and §8.3–8.5: no double booking of staff, rooms, or
  sections; gender matching, including guests; prayer windows and the "continue through prayer"
  pause; split shifts and exceptions; expiring holds; cancellation and deposit rules; and row-level
  security for each role. Each anti-goal in §3 has at least one test that tries to break it.
- **Unit tests** for date logic: prayer times, Ramadan switching and the admin override, Hijri
  display, and time zones.
- **End-to-end tests** (Maestro) for the main flows: book, pay a deposit, cancel, mark completed.
- **Payment tests** against the gateway's sandbox, including repeated and out-of-order webhooks.
- **Arabic review** by a native Saudi reader before each release.
- **Pilot** with real businesses before each wave goes public.

## 13. What the owner needs to arrange

These are outside the code and several take weeks, so they should start alongside development.

| Item | Needed for | Blocks |
|---|---|---|
| Commercial registration (CR) | Everything below | Wave 1b |
| VAT registration | Gateway contract, fee invoices | Wave 1b |
| Payment gateway contract, with the sub-merchant model confirmed | Online deposits | Wave 1b |
| SMS provider account and registered sender name | Login codes, SMS | Wave 1a pilot |
| Meta business verification and WhatsApp templates | WhatsApp messages | Wave 1b |
| Apple Developer and Google Play accounts | Test builds and store release | Wave 1a pilot (test builds) |
| Privacy policy and terms, checked by a Saudi lawyer | Store release, PDPL | Wave 1b |
| Supabase and Expo accounts | Development | Start |

**Starting point (2026-11-21):** the owner has none of these yet, and the team is the owner and
Claude only. Consequences for the plan:

- Wave 1a is **built and tested without any of them**: login uses Supabase test phone numbers with
  fixed codes, plus demo mode, and the app runs in Expo Go and the simulators.
- The **pilot with real businesses cannot start until real SMS login works**, which needs the SMS
  sender name, which needs the CR. The CR is therefore the first thing the owner should start.
- An Apple Developer account can be opened as an individual without a CR, which is enough for
  test builds. It can be moved to the company later.
- Supabase and Expo accounts are free and needed on day one.

## 14. Left to the builder

Visual design and component library · folder structure · the exact database schema within the
rules above · choice of SMS provider · analytics tool · exact reminder timings and hold lengths
(the values above are starting points) · how "anyone" picks a staff member (for example the least
busy).

## 15. Decision log

| # | Decision | Status |
|---|---|---|
| 1 | Launch region: Qassim | Owner |
| 2 | Categories: barbers, spas, event services, pet clinics, venues | Owner |
| 3 | "Events" means both venues and event service providers | Owner |
| 4 | Three waves (Option B) | Owner |
| 5 | Fresh codebase, BookAll as reference | Owner |
| 6 | App name: **on hold**. "Bookly" is a working title only; code uses neutral names so it can change freely | Owner |
| 7 | Expo + Supabase + Next.js admin; Moyasar first | Builder |
| 8 | One app with customer and business modes | Builder |
| 9 | Gender self-declared at sign-up and per person served; section must match | Builder |
| 10 | Only the owner and the assigned staff member see a customer's phone number | Builder |
| 11 | "May continue through prayer" setting per service | Builder |
| 12 | Every booking gets a specific staff member | Builder |
| 13 | Staff can exist without accounts | Builder |
| 14 | Spa packages tracked only, sold in the shop | Builder |
| 15 | Bookly never holds business funds (sub-merchant model) | Builder — to confirm with the gateway |
| 16 | Receipts only; businesses issue their own VAT invoices | Builder |
| 17 | Wave 1 split into 1a (pilot) and 1b (public launch), with a cut order | Builder |
| 18 | Business model: free pilot with a fee on online deposits, then subscription | Owner |
| 19 | Team: the owner and Claude only. The owner has none of the items in §13 yet | Owner |
