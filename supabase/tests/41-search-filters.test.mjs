import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 20 (0045): search by district (spellings share one key), home visits only, and a minimum rating.
const db = await makeDb();
const F = await seedFixture(db);
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const search = async (args = {}) => {
  const keys = Object.keys(args);
  const sql = `select * from search_businesses(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`;
  return (await as(db, null, sql, keys.map(k => args[k]))).rows;
};
const ids = rows => rows.map(r => r.business_id).sort();
const districts = async city => (await as(db, null, 'select * from search_districts($1)', [city])).rows.map(r => r.district);
const unlist = ids => db.query(`update businesses set status = 'rejected' where id = any($1)`, [ids]);

// A barber with one active service, listed unless the options say otherwise.
let n = 100;
const addBiz = async (district, o = {}) => {
  const owner = uid(++n);
  await db.query('insert into auth.users (id) values ($1)', [owner]);
  const b = (await one(
    `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves, status, district, max_days_ahead)
     values ($1, 'barber', $2, $3, '1010000099', 'men', $4, $5, 36500) returning id`,
    [owner, `محل ${n}`, o.city ?? F.BURAYDAH, o.status ?? 'approved', district])).id;
  const sec = (await one(`select id from sections where business_id = $1 and gender = 'male'`, [b])).id;
  if (o.service !== false) {
    await db.query(`insert into services (business_id, section_id, name_ar, duration_min, buffer_min, price)
                    values ($1, $2, 'قص', 30, 0, 50)`, [b, sec]);
  }
  return b;
};

const OTHER_CITY = (await one(`select id from cities where id <> $1 limit 1`, [F.BURAYDAH])).id;

test('district spellings share one key', async () => {
  const a = await addBiz('حي الصفراء');
  const b = await addBiz(' الصفراء ');
  const c = await addBiz('حى الصفراء');
  const d = await addBiz('حي النخيل');
  assert.deepEqual(await districts(F.BURAYDAH), ['حي الصفراء', 'حي النخيل']);
  assert.deepEqual(ids(await search({ p_city_id: F.BURAYDAH, p_district: 'الصفراء' })), [a, b, c].sort());
  assert.deepEqual(ids(await search({ p_city_id: F.BURAYDAH, p_district: 'حي النخيل' })), [d]);
  await unlist([a, b, c, d]);
});

test('search_districts lists only listed businesses of that city', async () => {
  const ok = await addBiz('حي الورود');
  const rest = [
    await addBiz('حي المعلق', { status: 'pending' }),
    await addBiz('حي بلا خدمة', { service: false }),
    await addBiz('حي بعيد', { city: OTHER_CITY }),
    await addBiz(''),
  ];
  assert.deepEqual(await districts(F.BURAYDAH), ['حي الورود']);
  assert.deepEqual(await districts(OTHER_CITY), ['حي بعيد']);
  await unlist([ok, ...rest]);
});

test('a blank district is no filter', async () => {
  const all = ids(await search({ p_city_id: F.BURAYDAH }));
  assert.ok(all.length >= 2);
  assert.deepEqual(ids(await search({ p_city_id: F.BURAYDAH, p_district: '  ' })), all);
  assert.deepEqual(ids(await search({ p_city_id: F.BURAYDAH, p_district: '' })), all);
});

const homeOn = async () => {
  await db.query(`update businesses set home_visits = true, lat = 26.3, lng = 43.9 where id = $1`, [F.BARBER]);
  await db.query('update services set home_visit = true where id = $1', [F.HAIRCUT]);
};
const homeOff = async () => {
  await db.query(`update businesses set home_visits = false, lat = null, lng = null where id = $1`, [F.BARBER]);
  await db.query('update services set home_visit = false where id = $1', [F.HAIRCUT]);
};

test('home visits only', async () => {
  const q = () => search({ p_home_visit: true }).then(ids);
  assert.deepEqual(await q(), []);
  await homeOn();
  assert.deepEqual(await q(), [F.BARBER]);
  assert.ok(ids(await search({ p_home_visit: false })).includes(F.SPA));
  await db.query('update businesses set home_visits = false where id = $1', [F.BARBER]);
  assert.deepEqual(await q(), []);
  await db.query('update businesses set home_visits = true, lat = null where id = $1', [F.BARBER]);
  assert.deepEqual(await q(), []);
  await db.query('update businesses set lat = 26.3 where id = $1', [F.BARBER]);
  assert.deepEqual(await q(), [F.BARBER]);
  await db.query('update services set home_visit = false where id = $1', [F.HAIRCUT]);
  assert.deepEqual(await q(), []);
  await homeOff();
});

test('home visit prices count home-visit services only', async () => {
  await homeOn();
  await db.query('update services set home_visit = false where id = $1', [F.HAIRCUT]);
  const cut = (await one(
    `insert into services (business_id, section_id, name_ar, name_en, duration_min, buffer_min, price, home_visit)
     values ($1, $2, 'قص منزلي', 'Home cut', 30, 0, 60, true) returning id`, [F.BARBER, F.BARBER_SECTION])).id;
  const barber = rows => rows.find(r => r.business_id === F.BARBER);
  assert.equal(Number(barber(await search({ p_home_visit: true })).min_price), 60);
  assert.equal(barber(await search({ p_home_visit: true, p_max_price: 50 })), undefined);
  assert.equal(Number(barber(await search({ p_max_price: 50 })).min_price), 40);
  await db.query('update services set active = false, home_visit = false where id = $1', [cut]);
  await homeOff();
});

test('home visit by day uses at-home slots', async () => {
  await homeOn();
  const args = { p_home_visit: true, p_day: '2030-01-06', p_person_gender: 'male' };
  assert.deepEqual(ids(await search(args)), [F.BARBER]);
  await db.query('update services set active = false where id = $1', [F.HAIRCUT]);
  assert.deepEqual(ids(await search(args)), []);
  await db.query('update services set active = true where id = $1', [F.HAIRCUT]);
  await homeOff();
});

// In-shop slots exist that day but at-home ones do not: a 120 minute drive each way (_slot_check, 0033) needs a 270 minute
// window, and only the 09:00-12:30 shift (210 minutes) is left once the evening is off. The home filter must ask for at-home
// slots; a search that asked for in-shop slots would keep this barber.
test('home visit by day drops a barber with in-shop slots only', async () => {
  await homeOn();
  await db.query('update businesses set home_travel_min = 120 where id = $1', [F.BARBER]);
  const off = (await one(
    `insert into time_off (business_id, starts_at, ends_at) values ($1, '2030-01-06 12:30+03', '2030-01-07 03:00+03') returning id`,
    [F.BARBER])).id;
  const day = { p_day: '2030-01-06', p_person_gender: 'male' };
  assert.ok(ids(await search(day)).includes(F.BARBER), 'in-shop slots exist');
  assert.ok(!ids(await search({ ...day, p_home_visit: true })).includes(F.BARBER), 'no at-home slot');
  await db.query('delete from time_off where id = $1', [off]);
  await db.query('update businesses set home_travel_min = 30 where id = $1', [F.BARBER]);
  assert.ok(ids(await search({ ...day, p_home_visit: true })).includes(F.BARBER));
  await homeOff();
});

let seq = 0;
const review = async (rating, hidden = false) => {
  const start = `now() - interval '${++seq + 2} days'`;
  const bk = (await one(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone,
       person_gender, source, starts_at, ends_at, busy_until, price, status)
     values ($1, $2, $3, $4, $5, true, 'Customer', '+966500000044', 'male', 'app', ${start}, ${start} + interval '30 minutes',
       ${start} + interval '30 minutes', 40, 'completed') returning id`,
    [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, F.CUST_M])).id;
  await db.query(`insert into reviews (booking_id, business_id, author_id, rating, hidden) values ($1, $2, $3, $4, $5)`,
    [bk, F.BARBER, F.CUST_M, rating, hidden]);
};

test('minimum rating', async () => {
  await review(5);
  await review(4);
  assert.deepEqual(ids(await search({ p_min_rating: 4.5 })), [F.BARBER]);
  await review(3);
  assert.deepEqual(ids(await search({ p_min_rating: 4.5 })), []);
  assert.deepEqual(ids(await search({ p_min_rating: 4 })), [F.BARBER]);
  assert.ok(!ids(await search({ p_min_rating: 1 })).includes(F.SPA));
  assert.ok(ids(await search({})).includes(F.SPA));
});

test('hidden reviews do not count', async () => {
  await db.query('delete from reviews where business_id = $1', [F.BARBER]);
  await review(3);
  await review(5, true);
  await review(5, true);
  assert.deepEqual(ids(await search({ p_min_rating: 4 })), []);
  assert.deepEqual(ids(await search({ p_min_rating: 3 })), [F.BARBER]);
});

test('a rating outside 1-5 is refused', async () => {
  await expectCode(search({ p_min_rating: 0 }), 'invalid');
  await expectCode(search({ p_min_rating: 5.5 }), 'invalid');
});

test('old callers still work; anon may call both', async () => {
  const r = await as(db, null, `select * from search_businesses(
    p_category => null, p_city_id => $1, p_person_gender => null, p_female_staff => false, p_max_price => null,
    p_day => null, p_limit => 20, p_offset => 0, p_query => null)`, [F.BURAYDAH]);
  assert.ok(r.rows.length >= 2);
  await as(db, null, 'select * from search_districts($1)', [F.BURAYDAH]);
  assert.equal((await one(`select count(*)::int n from pg_proc where proname = 'search_businesses'`)).n, 1);
});
