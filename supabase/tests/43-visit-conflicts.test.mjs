import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 23 (0047): a site visit is a slot at the venue, so _slot_check refuses it (venue_busy) while the venue is booked
// for an event (pending_payment, confirmed or completed, any section) or closed (the whole venue, or one session's hours; every section closed counts); a closure of
// one section leaves the venue open. Ordinary services are never asked.
const db = await makeDb();
const F = await seedFixture(db);
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const V_OWNER = uid(95);
await db.query('insert into auth.users (id) values ($1)', [V_OWNER]);
await db.query(`update profiles set phone = '+966500000044' where id = $1`, [F.CUST_M]);

const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const call = (who, sql, p = []) => as(db, who, sql, p);
const V = (await one(
  `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status, venue_type,
     max_days_ahead, slot_interval_min, min_notice_min, closes_for_prayer, prayer_minutes, cancel_free_hours)
   values ($1, 'venue', 'قاعة الريان', 'Al Rayyan Hall', $2, '1010000095', 'both', 'approved', 'hall', 36500, 30, 0, true, 30, 48)
   returning id`, [V_OWNER, F.BURAYDAH])).id;
const sec = async g => (await one('select id from sections where business_id = $1 and gender = $2', [V, g])).id;
const MEN = await sec('male');
const WOMEN = await sec('female');
await call(V_OWNER, 'select save_venue_section($1, 300)', [MEN]);
await call(V_OWNER, 'select save_venue_section($1, 400)', [WOMEN]);
const session = async (ar, en, s, e) =>
  (await call(V_OWNER, 'select save_venue_session($1, $2, $3, $4, $5) as id', [V, ar, en, s, e])).rows[0].id;
const EVENING = await session('سهرة', 'Evening', '19:00', '02:00');
const NOON = await session('ظهر', 'Noon', '12:00', '16:00');
for (const s of [EVENING, NOON]) {
  await call(V_OWNER, 'select save_venue_prices($1, $2, $3, $4)', [s, MEN, 5000, 8000]);
  await call(V_OWNER, 'select save_venue_prices($1, $2, $3, $4)', [s, WOMEN, 6000, 9000]);
}
const sup = (await one(
  `insert into staff (business_id, section_id, name, gender) values ($1, $2, 'سعد', 'male') returning id`, [V, MEN])).id;
// Sunday and Monday 16:00-22:00, plus Monday 00:00-03:00 (the small hours after Sunday's evening).
for (const [wd, a, b] of [[0, '16:00', '22:00'], [1, '16:00', '22:00'], [1, '00:00', '03:00'], [2, '22:00', '02:00']]) {
  await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, $2, $3, $4)`, [sup, wd, a, b]);
}
await call(V_OWNER, 'select set_site_visits($1, true, 30, $2::uuid[])', [V, [sup]]);
const VISIT = (await one(`select id from services where business_id = $1 and section_id = $2 and kind = 'site_visit'`, [V, MEN])).id;
const slots = async (svc, day) =>
  (await db.query(`select to_char(slot_start at time zone 'Asia/Riyadh', 'HH24:MI') t from slots_on_date($1, $2::date, null)`,
    [svc, day])).rows.map(r => r.t);
const SUN = '2030-01-06', MON = '2030-01-07';
const event = async (start, end, status = 'confirmed', section = null) => {
  const id = (await one(
    `insert into venue_bookings (business_id, session_id, event_date, starts_at, ends_at, status, person_name, guests, total, session_name_ar)
     values ($1, $2, $3::date, $4::timestamptz, $5::timestamptz, $6, 'x', 10, 0, 'سهرة') returning id`,
    [V, EVENING, SUN, `${start}+03:00`, `${end}+03:00`, status])).id;
  if (section) await db.query(
    `insert into venue_booking_sections (booking_id, section_id, business_id, status, starts_at, ends_at, price)
     values ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz, 0)`, [id, section, V, status, `${start}+03:00`, `${end}+03:00`]);
  return id;
};
const closure = (on, session = null, section = null, to = on) => db.query(
  `insert into venue_price_overrides (business_id, starts_on, ends_on, session_id, section_id, closed)
   values ($1, $2, $3, $4, $5, true)`, [V, on, to, session, section]);
const reset = () => db.exec('delete from notifications; delete from bookings; delete from venue_bookings; delete from venue_price_overrides;');
const before = ['16:00', '16:30', '17:00', '18:00', '18:30'];
const clock = t => t.slice(0, 5);

test('baseline: the visit has slots on Sunday', async () => {
  const s = await slots(VISIT, SUN);
  assert.ok(s.length >= 8 && s.includes('16:00') && s.includes('19:30'), s.join());
});

for (const st of ['confirmed', 'pending_payment']) {
  test(`a ${st} event 19:00-23:00 hides the overlapping visit slots, not the earlier ones`, async () => {
    await reset();
    await event(`${SUN}T19:00:00`, `${SUN}T23:00:00`, st);
    const s = await slots(VISIT, SUN);
    assert.deepEqual(s, before);
  });
}

test('a visit that ends as the event starts still fits; one that overlaps by a minute does not', async () => {
  await reset();
  await event(`${SUN}T18:45:00`, `${SUN}T23:00:00`);
  const s = await slots(VISIT, SUN);
  assert.ok(s.includes('18:00') && !s.includes('18:30'), s.join());
});

test('a cancelled event blocks nothing', async () => {
  await reset();
  await event(`${SUN}T19:00:00`, `${SUN}T23:00:00`, 'cancelled_by_business');
  assert.ok((await slots(VISIT, SUN)).includes('19:30'));
});

test('an event 19:00-02:00 blocks a visit at 01:00 the next day', async () => {
  await reset();
  assert.ok((await slots(VISIT, MON)).includes('01:00'));
  await event(`${SUN}T19:00:00`, `${MON}T02:00:00`);
  const s = await slots(VISIT, MON);
  assert.ok(!s.includes('01:00') && !s.includes('01:30') && s.includes('02:00') && s.includes('16:00'), s.join());
});

test('an event in the women\'s section blocks the visit (any section)', async () => {
  await reset();
  await event(`${SUN}T19:00:00`, `${SUN}T23:00:00`, 'confirmed', WOMEN); // held in the women's section only
  assert.deepEqual(await slots(VISIT, SUN), before);
});

test('a whole-venue closure on Sunday gives no slots; Monday is unaffected', async () => {
  await reset();
  await closure(SUN);
  assert.deepEqual(await slots(VISIT, SUN), []);
  assert.ok((await slots(VISIT, MON)).includes('16:00'));
});

test('a closure range covers each day in it', async () => {
  await reset();
  await closure(SUN, null, null, MON);
  assert.deepEqual(await slots(VISIT, SUN), []);
  assert.deepEqual(await slots(VISIT, MON), []);
});

test('a session closure blocks only that session\'s hours', async () => {
  await reset();
  await closure(SUN, NOON); // 12:00-16:00: no visit hours there
  assert.ok((await slots(VISIT, SUN)).includes('16:00'));
  await reset();
  await closure(SUN, EVENING); // 19:00-02:00 next day
  assert.deepEqual(await slots(VISIT, SUN), before);
  assert.ok(!(await slots(VISIT, MON)).includes('01:00'), 'the evening runs into Monday');
  assert.ok((await slots(VISIT, MON)).includes('16:00'));
});

test('a completed event still blocks the visit (the venue\'s own rules count completed as holding the time)', async () => {
  await reset();
  await event(`${SUN}T19:00:00`, `${MON}T02:00:00`, 'completed');
  const s = await slots(VISIT, SUN);
  assert.ok(!s.includes('20:00') && !s.includes('19:30') && s.includes('18:00'), s.join());
});

test('a venue whose every section is closed is closed', async () => {
  await reset();
  await closure(SUN, null, MEN);
  await closure(SUN, null, WOMEN);
  assert.deepEqual(await slots(VISIT, SUN), []);
  assert.ok((await slots(VISIT, MON)).includes('16:00'));
  await reset();
  await closure(SUN, null, MEN);
  assert.ok((await slots(VISIT, SUN)).includes('19:30'), 'one of two sections');
  // a venue with a single section that has a capacity: closing it closes the venue
  const SOLO_OWNER = uid(96);
  await db.query('insert into auth.users (id) values ($1)', [SOLO_OWNER]);
  const solo = (await one(
    `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status, venue_type,
       max_days_ahead, slot_interval_min, min_notice_min, closes_for_prayer, prayer_minutes, cancel_free_hours)
     values ($1, 'venue', 'قاعة النخيل', 'Palm Hall', $2, '1010000096', 'men', 'approved', 'hall', 36500, 30, 0, false, 30, 48)
     returning id`, [SOLO_OWNER, F.BURAYDAH])).id;
  const soloSec = (await one('select id from sections where business_id = $1 and gender = $2', [solo, 'male'])).id;
  await call(SOLO_OWNER, 'select save_venue_section($1, 200)', [soloSec]);
  const soloStaff = (await one(
    `insert into staff (business_id, section_id, name, gender) values ($1, $2, 'ناصر', 'male') returning id`, [solo, soloSec])).id;
  await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '16:00', '22:00')`, [soloStaff]);
  await call(SOLO_OWNER, 'select set_site_visits($1, true, 30, $2::uuid[])', [solo, [soloStaff]]);
  const soloVisit = (await one(`select id from services where business_id = $1 and kind = 'site_visit'`, [solo])).id;
  assert.ok((await slots(soloVisit, SUN)).includes('16:00'));
  await db.query(
    `insert into venue_price_overrides (business_id, starts_on, ends_on, section_id, closed) values ($1, $2, $2, $3, true)`,
    [solo, SUN, soloSec]);
  assert.deepEqual(await slots(soloVisit, SUN), []);
});

test('a closure of one section only blocks nothing', async () => {
  await reset();
  await closure(SUN, null, MEN);
  await closure(SUN, NOON, WOMEN); // the women's noon hours: at 19:30 the women's section is open, so the venue is
  assert.ok((await slots(VISIT, SUN)).includes('19:30'));
});

test('create_booking for a busy visit raises venue_busy; a free one books', async () => {
  await reset();
  await event(`${SUN}T19:00:00`, `${SUN}T23:00:00`);
  const book = start => call(F.CUST_M, `select create_booking(p_service_id => $1, p_start => $2, p_staff_id => $3) as id`,
    [VISIT, start, sup]);
  await expectCode(book(`${SUN}T19:30:00+03:00`), 'venue_busy');
  await book(`${SUN}T18:00:00+03:00`);
  await reset();
  await closure(SUN);
  await expectCode(book(`${SUN}T16:00:00+03:00`), 'venue_busy');
});

test('an ordinary service is not asked', async () => {
  await reset();
  await closure(SUN);
  // an ordinary service in the venue's men's section, done by the visit supervisor
  const ord = (await one(
    `insert into services (business_id, section_id, name_ar, name_en, duration_min, price, kind)
     values ($1, $2, 'تنظيم', 'Tidy', 30, 10, 'service') returning id`, [V, MEN])).id;
  await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [sup, ord]);
  const at = `${SUN}T17:00:00+03:00`; // inside the closure and inside the supervisor's shift
  const o = await db.query(`select _slot_check($1, $2, $3::timestamptz, 'male', false) c`, [ord, sup, at]);
  assert.equal(o.rows[0].c, null);
  const v = await db.query(`select _slot_check($1, $2, $3::timestamptz, null, false) c`, [VISIT, sup, at]);
  assert.equal(v.rows[0].c, 'venue_busy');
});

test('a visit that starts on an open day and runs into a closed one is refused', async () => {
  await reset();
  await db.query('update businesses set closes_for_prayer = false where id = $1', [V]); // no prayer times seeded that week
  try {
  const check = start => db.query(`select _slot_check($1, $2, $3::timestamptz, null, false) c`, [VISIT, sup, start]).then(r => r.rows[0].c);
  const LATE = '2030-01-08T23:45:00+03:00'; // Tuesday 23:45-00:15, the shift runs to 02:00
  assert.equal(await check(LATE), null);
  await closure('2030-01-09'); // Wednesday, the whole venue
  assert.equal(await check(LATE), 'venue_busy');
  assert.equal(await check('2030-01-08T23:00:00+03:00'), null, 'ends at midnight, before the closure');
  // a session closure on the next day: the evening session starts 19:00, so only the 2 a.m. spill matters, not 00:15
  await reset();
  await closure('2030-01-09', NOON);
  assert.equal(await check(LATE), null);
  } finally {
    await db.query('update businesses set closes_for_prayer = true where id = $1', [V]);
  }
});
