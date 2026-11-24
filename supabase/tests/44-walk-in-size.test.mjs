import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 24 (0048): a walk-in at a size-priced service records that size's price; an unknown size, or a size on a service
// without size prices, is invalid; without a size nothing changes.
const db = await makeDb();
const F = await seedFixture(db);
const VET_OWNER = '00000000-0000-0000-0000-000000000050';
await db.query('insert into auth.users (id, phone) values ($1, null)', [VET_OWNER]);
await db.query(`update profiles set full_name = 'Vet Owner' where id = $1`, [VET_OWNER]);

const CLINIC = (await db.query(
  `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, vet_licence, serves, status,
     closes_for_prayer, slot_interval_min, min_notice_min, max_days_ahead)
   values ($1, 'pet_clinic', 'Clinic', $2, '1010000050', 'VET-5', 'men', 'approved', false, 30, 0, 36500) returning id`,
  [VET_OWNER, F.BURAYDAH])).rows[0].id;
const SEC_M = (await db.query(`select id from sections where business_id = $1 and gender = 'male'`, [CLINIC])).rows[0].id;
const VET = (await db.query(
  `insert into staff (business_id, section_id, name, gender, show_photo) values ($1, $2, 'V', 'male', false) returning id`,
  [CLINIC, SEC_M])).rows[0].id;
const service = async (name, price) => (await db.query(
  `insert into services (business_id, section_id, name_ar, duration_min, price) values ($1, $2, $3, 30, $4) returning id`,
  [CLINIC, SEC_M, name, price])).rows[0].id;
const CHECKUP = await service('Check-up', 100);
const GROOM = await service('Grooming', 50);
await db.query(`update services set size_prices = '{"small": 50, "medium": 70, "large": 90}' where id = $1`, [GROOM]);
for (const s of [CHECKUP, GROOM]) await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [VET, s]);
await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '09:00', '18:00')`, [VET]);

let hour = 9;
const walk = async (svc, extra = '', params = []) => (await as(db, VET_OWNER,
  `select create_walk_in($1, $2, $3, 'Bella'${extra}) as id`, [svc, VET, ry(`2030-01-06 ${String(hour++).padStart(2, '0')}:00`), ...params])).rows[0].id;
const price = async id => Number((await db.query('select price from bookings where id = $1', [id])).rows[0].price);

test('a walk-in with a size records that size\'s price', async () => {
  assert.equal(await price(await walk(GROOM, ', p_size => $4', ['large'])), 90);
  assert.equal(await price(await walk(GROOM, ', p_size => $4', ['medium'])), 70);
  assert.equal(await price(await walk(GROOM, ', p_size => $4', ['small'])), 50);
});

test('without a size the walk-in records the service price, as before', async () => {
  assert.equal(await price(await walk(GROOM)), 50);
  assert.equal(await price(await walk(CHECKUP)), 100);
  const named = (await as(db, VET_OWNER,
    'select create_walk_in(p_service_id => $1, p_staff_id => $2, p_start => $3, p_person_name => $4, p_person_phone => $5) as id',
    [GROOM, VET, ry(`2030-01-06 ${hour++}:00`), 'Max', null])).rows[0].id;
  assert.equal(await price(named), 50);
});

test('an unknown size, or a size on a service without size prices, is invalid', async () => {
  await expectCode(walk(GROOM, ', p_size => $4', ['huge']), 'invalid');
  await expectCode(walk(CHECKUP, ', p_size => $4', ['large']), 'invalid');
});

test('there is exactly one create_walk_in', async () => {
  const r = await db.query(`select proname from pg_proc where proname = 'create_walk_in'`);
  assert.equal(r.rows.length, 1);
});
