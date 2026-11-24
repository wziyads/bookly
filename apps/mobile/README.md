# Customer app (apps/mobile)

The customer app for the booking marketplace: Expo SDK 58, React Native, Arabic first (right to left) with English.
It finds a business, books for the customer or a guest, and lists and cancels bookings.

## Run it

From the repo root, install once:

```
npm install
```

Then, in `apps/mobile`:

```
npx expo start
```

Open the app in Expo Go (scan the QR code), or press `i` for the iOS simulator or `a` for an Android emulator.

### Demo mode (no account, no setup)

Demo mode runs on in-memory seeded data. Nothing is saved after a restart. It is on when
`apps/mobile/.env.local` does not exist, or when its two `EXPO_PUBLIC_SUPABASE_*` values are empty.

- Sign in with any Saudi mobile number (for example `0500000101`).
- The code is always `123456`.

### Live mode (the hosted Supabase project)

1. Copy `.env.example` to `.env.local` (git-ignored).
2. Set `EXPO_PUBLIC_SUPABASE_URL` to the project URL.
3. Set `EXPO_PUBLIC_SUPABASE_KEY` to the publishable key. Find it in the Supabase dashboard under
   Project Settings -> API Keys. Do not commit it.
4. Restart with `npx expo start --clear`. Expo reads these values when the bundle is built.

With both values set, the app uses the live project. If either is empty, it falls back to demo mode.

Sign-in on the live project:

- Phone sign-in is on, with a placeholder SMS provider. No SMS is sent. Only two test numbers can sign in,
  both with code `123456`: `+966500000101` and `+966500000102`.
- Any other number fails until a real Saudi SMS provider is configured.
- Do not run `supabase config push` with `supabase/config.toml` as a whole. It would change unrelated
  settings on the hosted project (see the comment in that file).

The live database holds labelled demo rows: ids starting `de300000-0000-4000-8000-` and names prefixed `[DEMO]`
(for example "[DEMO] Test Barber"), plus the two test accounts.

## Business mode

Business owners and their staff use the same app. Profile has a "Your business" card:

- **Register your business** (no business yet): Arabic name, category, city, who you serve (men, women, or both in
  separate sections; this cannot be changed later), the 10-digit commercial registration number, and contact details.
  A barber can start with the common barber services.
- **Switch to business mode** (one business) or one button per business. The app then shows the business tabs:
  Calendar, Clients, Manage and More for owners; Calendar and More for staff. More switches back to customer mode.

What an owner can do: day and week calendar with a staff filter and a "needs attention" view; walk-ins in two taps;
completed, no-show and cancel (a completed / no-show mix-up can be corrected for 7 days); services, staff and rooms;
regular and Ramadan hours per staff member (split shifts, shifts past midnight); closures, staff time off and special
hours for a day (Eid); prayer and booking settings; a client list with visit history and private notes; up to six
business photos and a photo per staff member. Staff see only their own bookings and choose whether customers see their photo.

Edits never move or cancel existing bookings. A booking that hours, time off or a deactivation leave uncovered is
marked "needs attention", and the editor says how many there are.

### In demo mode

- Registering creates the business **already approved**, filled with sample services, two staff members, hours and a
  few bookings around now, so everything can be tried at once. In live mode a new business waits for approval.
- Invitations: give a staff member your own demo number (for example `0500000101`) and the invite shows in Profile.
  Accepting links that staff row, but demo mode has one user who is also the owner, so the owner view stays; staff mode
  cannot be tried alone in demo.

### In live mode

- The test number `+966500000101` owns "[DEMO] Test Barber" (approved). Sign in with it and switch to business mode.
- A new business you register stays **pending** until an admin approves it (the admin panel is Plan 4). While pending
  you can set up services, staff and hours; walk-ins wait for approval.
- Photos go to the private `photos` storage bucket. Customers can open a staff photo only while that staff member has
  agreed to show it and the business does not hide staff photos.

## Commands

From the repo root:

| Command | What it runs |
|---|---|
| `npm test` | database, core, functions, scripts and mobile suites |
| `npm run test:db` | database tests (PGlite, no account needed) |
| `npm run test:core` | date and phone library tests |
| `npm run test:scripts` | tests for the Node scripts in `apps/mobile/scripts` |
| `npm run test:mobile` | app tests (demo backend, time zone fixed to New York) |

In `apps/mobile`:

| Command | What it does |
|---|---|
| `npx expo start` | start the dev server |
| `npx tsc --noEmit` (or `npm run typecheck`) | type check |
| `npx expo lint` (or `npm run lint`) | lint, including the no-hard-coded-string rule |
| `npx expo export --platform ios` | confirm the app bundles |

Also from the repo root, the live scripts:

| Command | What it does |
|---|---|
| `npm run smoke:live -w apps/mobile` | live smoke check as `+966500000101` |
| `npm run test:live -w apps/mobile` | live contract test as `+966500000102` |

The two live scripts need `.env.local`. They write only the test user's own profile and bookings on the demo
business, and they cancel what they book. They are not part of `npm test`.

### Publishing the demo link

The shareable demo link (Expo Go, sample data only) is an EAS update on the `demo` branch. Publish it only with:

```bash
npm run publish:demo -w apps/mobile -- "What changed"
npm run publish:demo -w apps/mobile -- --check-only   # export and check, publish nothing
```

The EAS environments (development, preview, production) hold the live Supabase URL and key, and a plain
`eas update` bundles them, so never use it for the demo. The script ignores `.env` files, removes the Supabase
variables, clears the Metro cache and exports to `apps/mobile/dist/demo`. Before uploading, it checks the bundles
for a Supabase project address, a publishable or JWT key, and the exact values in your shell and `.env` files. If
any is found, it publishes nothing. It adds the two update settings to `app.json` while it runs. `eas update`
installs `expo-updates` when it is missing, so afterwards the script puts back `app.json`, `package.json` and the
root `package-lock.json`, and warns if `git status` still differs. It refuses to run if an `app.config.*` file
exists, because EAS evaluates the app config with the live values and uploads it with the update. After
publishing, open the update in the EAS dashboard and use **Preview** for the `https://expo.dev/preview/...` link.

## Checks still to do (not yet run)

These need a simulator or emulator. None has been run yet. Record the result next to each item when done.

### 1. Hermes date check (iOS simulator and Android emulator)

Hermes may format dates differently from Node, which the unit tests use. Temporarily add a line to the Profile
screen that shows `dualDate('2026-11-22', 'ar', true)` and `dualDate('2026-11-22', 'en', false)` (import
`dualDate` from `@/lib/dates`). It must show exactly:

- `١٢ جمادى الآخرة ١٤٤٨ هـ · ٢٢ نوفمبر ٢٠٢٦`
- `22 November 2026 · 12 Jumada II 1448 AH`

If either platform differs (wrong calendar, Gregorian shown twice, or a crash in `formatToParts`), stop. The fix
is a table-based Umm al-Qura conversion in `@app/core` behind the same two functions, keeping the existing
`hijri.test.ts` values, as its own commit. Remove the temporary line afterwards.

### 2. Demo-mode walk-through (no `.env.local`)

- In Arabic, right to left: home -> women -> spa -> women's massage -> book for me as a woman -> confirm ->
  my bookings -> cancel.
- Switch to English and repeat for a guest at the barber.
- Screenshot each screen in both languages. Check: no clipped or left-aligned Arabic text, no untranslated
  string, back arrows and chevrons mirrored, numbers and times readable.
- Check that switching language to or from Arabic restarts the app in the right direction in Expo Go
  (forced right-to-left plus reload is unverified there).
- Check that the maps and call links on a business page open the right apps.
- Check that the icons (Ionicons font) show in Expo Go.

### 3. Live walk-through (with `.env.local`)

- Sign in as `+966500000102` with `123456` and finish onboarding as a man.
- Find "[DEMO] Test Barber", book tomorrow at the first offered time, check it shows in My bookings, then
  cancel it.
- In the Supabase dashboard, confirm the booking row is `cancelled_by_customer`.
- Set the simulator's time zone to New York. Today's chip and the slot times must not change.

## Layout

- `src/app` - screens (Expo Router).
- `src/features` - booking, search, bookings list, profile.
- `src/data` - the `Backend` interface, the demo backend, and the Supabase backend (`src/data/supabase`).
- `src/lib`, `src/state`, `src/i18n` - helpers, auth and query state, Arabic and English strings.

The database lives in `supabase/migrations` (`0001` to `0017`). Migrations `0016_booking_inputs` and
`0017_customer_reads` were added for this app. Open items for later plans are in
`docs/superpowers/plans/2026-11-21-plan1-followups.md`.

## Checked on a device (iPhone simulator, iOS 27.2, Expo Go)

Business mode (Plan 3), 2026-11-22: demo registration, calendar (day, week, earlier days), booking detail with
completed / no-show / correction, walk-in, Manage, service editor, hours editor, closures, clients and settings, in
Arabic (right to left) and English; live: sign-in as the test owner, business mode for "[DEMO] Test Barber", a walk-in
marked completed (checked in the database), and the photo storage rules (upload, a visitor's link to a business photo,
a hidden staff photo refused, no upload under another business). The native photo picker itself was not driven.


- Dual dates on the phone's engine: `١٢ جمادى الآخرة ١٤٤٨ هـ · ٢٢ نوفمبر ٢٠٢٦` and `22 November 2026 · 12 Jumada II 1448 AH`.
- Demo mode in Arabic and English, and live mode with a test number: search, book, view, cancel.

Expo Go notes:

- Expo Go takes the layout direction from `app.json`, not from the app's language choice. To see Arabic
  right to left in Expo Go, set `forcesRTL` to `true` in the `expo-localization` plugin entry while you test,
  and do not commit it. A real build switches direction itself when the language changes.
- A link that cold-starts the app in Expo Go opens Home, not the linked screen. Links work once the app is open.
