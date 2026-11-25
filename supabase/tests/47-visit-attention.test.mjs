import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 27 (0051): a site visit booked before an event or closure that overlaps it is flagged `conflict` by
// business_bookings (via _booking_conflict -> _venue_unavailable). The other flags behave as before.
const db = await makeDb();
const F = await seedFixture(db);
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const V_OWNER = uid(97);
await db.query('insert into auth.users (id) values ($1)', [V_OWNER]);
await db.query(`update profiles set phone = '+966500000047' where id = $1`, [F.CUST_M]);

const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const call = (who, sql, p = []) => as(db, who, sql, p);
const V = (await one(
  `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status, venue_type,
     max_days_ahead, slot_interval_min, min_notice_min, closes_for_prayer, prayer_minutes, cancel_free_hours)
   values ($1, 'venue', 'قاعة الياسمين', 'Jasmine Hall', $2, '1010000097', 'both', 'approved', 'hall', 36500, 30, 0, false, 30, 48)
   returning id`, [V_OWNER, F.BURAYDAH])).id;
const sec = async g => (await one('select id from sections where business_id = $1 and gender = $2', [V, g])).id;
const MEN = await sec('male');
const WOMEN = await sec('female');
await call(V_OWNER, 'select save_venue_section($1, 300)', [MEN]);
await call(V_OWNER, 'select save_venue_section($1, 400)', [WOMEN]);
const session = async (ar, en, s, e) =>
  (await call(V_OWNER, 'select save_venue_session($1, $2, $3, $4, $5) as id', [V, ar, en, s, e])).rows[0].id;
const EVENING = await session('سهرة', 'Evening', '19:00', '02:00');
for (const [s, m, w] of [[EVENING, 5000, 6000]]) {
  await call(V_OWNER, 'select save_venue_prices($1, $2, $3, $4)', [s, MEN, m, 8000]);
  await call(V_OWNER, 'select save_venue_prices($1, $2, $3, $4)', [s, WOMEN, w, 9000]);
}
const sup = (await one(
  `insert into staff (business_id, section_id, name, gender) values ($1, $2, 'سعد', 'male') returning id`, [V, MEN])).id;
await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '16:00', '22:00')`, [sup]);
await call(V_OWNER, 'select set_site_visits($1, true, 30, $2::uuid[])', [V, [sup]]);
const VISIT = (await one(`select id from services where business_id = $1 and section_id = $2 and kind = 'site_visit'`, [V, MEN])).id;
const SUN = '2030-01-06';
const event = async (start, end, status = 'confirmed') => (await one(
  `insert into venue_bookings (business_id, session_id, event_date, starts_at, ends_at, status, person_name, guests, total, session_name_ar)
   values ($1, $2, $3::date, $4::timestamptz, $5::timestamptz, $6, 'x', 10, 0, 'سهرة') returning id`,
  [V, EVENING, SUN, `${start}+03:00`, `${end}+03:00`, status])).id;
const closure = async (on, section = null) => (await one(
  `insert into venue_price_overrides (business_id, starts_on, ends_on, section_id, closed)
   values ($1, $2, $2, $3, true) returning id`, [V, on, section])).id;
const reset = () => db.exec('delete from notifications; delete from bookings; delete from venue_bookings; delete from venue_price_overrides; delete from time_off;');
const book = async (time = '19:30') => (await call(F.CUST_M,
  `select create_booking(p_service_id => $1, p_start => $2, p_staff_id => $3) as id`,
  [VISIT, `${SUN}T${time}:00+03:00`, sup])).rows[0].id;
const flag = async id => {
  const r = await call(V_OWNER,
    `select conflict from business_bookings($1, $2::timestamptz, $3::timestamptz) where id = $4`,
    [V, `${SUN}T00:00:00+03:00`, '2030-01-08T00:00:00+03:00', id]);
  assert.equal(r.rows.length, 1);
  return r.rows[0].conflict;
};

test('a visit booked first, then an overlapping event: flagged; cancelling the event clears it', async () => {
  await reset();
  const b = await book();
  assert.equal(await flag(b), false);
  const e = await event(`${SUN}T19:00:00`, `${SUN}T23:00:00`);
  assert.equal(await flag(b), true);
  await db.query(`update venue_bookings set status = 'cancelled_by_business' where id = $1`, [e]);
  assert.equal(await flag(b), false);
});

test('a visit outside the event is not flagged', async () => {
  await reset();
  const b = await book('17:00');
  await event(`${SUN}T19:00:00`, `${SUN}T23:00:00`);
  assert.equal(await flag(b), false);
});

test('a whole-venue closure flags the visit; deleting it clears the flag', async () => {
  await reset();
  const b = await book();
  const c = await closure(SUN);
  assert.equal(await flag(b), true);
  await db.query('delete from venue_price_overrides where id = $1', [c]);
  assert.equal(await flag(b), false);
});

test('a closure of one section does not flag the visit', async () => {
  await reset();
  const b = await book();
  await closure(SUN, MEN);
  assert.equal(await flag(b), false);
});

test('the visit receiver\'s time off still flags the visit', async () => {
  await reset();
  const b = await book();
  await db.query(`insert into time_off (business_id, staff_id, starts_at, ends_at) values ($1, $2, $3::timestamptz, $4::timestamptz)`,
    [V, sup, `${SUN}T19:00:00+03:00`, `${SUN}T21:00:00+03:00`]);
  assert.equal(await flag(b), true);
});

test('a shift change still flags; a barber\'s ordinary booking is unaffected by venue rows elsewhere', async () => {
  await reset();
  const b = await book();
  await db.query(`delete from shifts where staff_id = $1`, [sup]);
  assert.equal(await flag(b), true);
  await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '16:00', '22:00')`, [sup]);
  assert.equal(await flag(b), false);
  // the venue is booked and closed over the same 19:00-19:30: the venue's own window is unavailable, the barber's is not
  // (_venue_unavailable reads only the given business's rows)
  await event(`${SUN}T19:00:00`, `${SUN}T23:00:00`);
  await closure(SUN);
  await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '16:00', '22:00')`, [F.S1]);
  const conflict = async (business, staff) => (await db.query(
    `select _booking_conflict('confirmed', 'app', $1, $2, true, $3::timestamptz, $4::timestamptz) c`,
    [business, staff, `${SUN}T19:00:00+03:00`, `${SUN}T19:30:00+03:00`])).rows[0].c;
  assert.equal(await conflict(V, sup), true);
  assert.equal(await conflict(F.BARBER, F.S1), false);
});
