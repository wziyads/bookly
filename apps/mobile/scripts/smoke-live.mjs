// Live check against the real project. Uses only test number +966500000101, touches only that user's
// own profile and bookings, books only the demo service, and always cancels what it books.
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')
    .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)).filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]),
);
const db = createClient(env.EXPO_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_KEY || env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

const PHONE = '+966500000101';
const CODE = '123456';
const BUSINESS = 'de300000-0000-4000-8000-0000000000b1';
const SERVICE = 'de300000-0000-4000-8000-0000000000d1';

const ok = (msg) => console.log(`ok  ${msg}`);
const fail = (msg) => { throw new Error(msg); };
const must = ({ data, error }, what) => { if (error) fail(`${what}: ${error.message}`); return data; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const riyadhDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(d);
const tomorrow = riyadhDay(new Date(Date.now() + 86_400_000));

async function main() {
  const cities = must(await db.from('cities').select('id'), 'cities');
  if (cities.length !== 3) fail(`expected 3 cities, got ${cities.length}`);
  ok('lists 3 cities');

  const found = must(await db.rpc('search_businesses', { p_category: 'barber', p_person_gender: 'male' }), 'search_businesses');
  if (!found.some((b) => b.business_id === BUSINESS)) fail('demo barber not in search results');
  ok('search_businesses finds the demo barber');

  const slots = must(await db.rpc('slots_on_date', { p_service_id: SERVICE, p_date: tomorrow, p_person_gender: 'male' }), 'slots_on_date');
  if (slots.length < 1) fail(`no slots on ${tomorrow}`);
  ok(`slots_on_date returns ${slots.length} slots for ${tomorrow}`);

  const anon = await db.rpc('create_booking', { p_service_id: SERVICE, p_start: slots[0].slot_start });
  // Plan 53: a visitor is refused at the door (permission denied); the function's own APP:auth_required is the second line.
  // The printed message says which one answered: "permission denied" once 0064 is live.
  const refused = (e) => !!e && /permission denied|APP:auth_required/.test(e.message);
  if (!refused(anon.error)) fail(`signed-out create_booking: ${anon.error?.message ?? 'no error'}`);
  ok(`signed-out create_booking is refused (${anon.error.message})`);

  const anonBiz = await db.rpc('my_businesses');
  if (!refused(anonBiz.error)) fail(`signed-out my_businesses: ${anonBiz.error?.message ?? 'no error'}`);
  ok(`signed-out my_businesses is refused (${anonBiz.error.message})`);

  let sent = await db.auth.signInWithOtp({ phone: PHONE });
  if (sent.error) { await sleep(2000); sent = await db.auth.signInWithOtp({ phone: PHONE }); }
  if (sent.error) fail(`signInWithOtp: ${sent.error.message}`);
  const verified = await db.auth.verifyOtp({ phone: PHONE, token: CODE, type: 'sms' });
  if (verified.error) fail(`verifyOtp: ${verified.error.message}`);
  const uid = verified.data.user.id;
  ok('signs in as the test number');

  let bookingId = null;
  let cancelFailure = null;
  try {
    must(await db.from('profiles').update({ full_name: 'Smoke Test', gender: 'male' }).eq('id', uid), 'profile update');
    const profile = must(await db.from('profiles').select('full_name, gender').eq('id', uid).single(), 'profile read');
    if (profile.full_name !== 'Smoke Test' || profile.gender !== 'male') fail('profile did not update');
    ok('profile set to Smoke Test, male');

    const old = must(await db.rpc('my_bookings', { p_upcoming: true }), 'my_bookings (before)');
    for (const b of old) {
      must(await db.rpc('set_booking_status', { p_booking_id: b.id, p_status: 'cancelled_by_customer' }), 'cancel leftover');
      ok(`cancelled a leftover upcoming booking ${b.id}`);
    }

    bookingId = must(await db.rpc('create_booking', { p_service_id: SERVICE, p_start: slots[0].slot_start }), 'create_booking');
    ok(`booked the first slot (${slots[0].slot_start})`);

    const mine = must(await db.rpc('my_bookings', { p_upcoming: true }), 'my_bookings');
    const row = mine.find((b) => b.id === bookingId);
    if (!row) fail('booking not in my_bookings');
    if (row.status !== 'confirmed' && row.status !== 'pending_payment') fail(`unexpected status ${row.status}`);
    ok(`my_bookings returns it (${row.status})`);
  } finally {
    if (bookingId) {
      const r = await db.rpc('set_booking_status', { p_booking_id: bookingId, p_status: 'cancelled_by_customer' });
      if (r.error) cancelFailure = `FAILED to cancel ${bookingId}: ${r.error.message}`;
      else {
        const past = await db.rpc('my_bookings', { p_upcoming: false });
        const row = past.data?.find((b) => b.id === bookingId);
        if (row?.status === 'cancelled_by_customer') ok('cancelled the booking and read back cancelled_by_customer');
        else cancelFailure = `booking ${bookingId} is not cancelled_by_customer afterwards (${row?.status ?? 'not found'})`;
      }
    }
    if (cancelFailure) console.error(cancelFailure);
    await db.auth.signOut({ scope: 'local' });
  }
  if (cancelFailure) fail(cancelFailure);
  ok('signed out');
}

main().then(() => console.log('smoke: all checks passed'), (e) => { console.error(`FAIL ${e.message}`); process.exit(1); });
