import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 52 (0063): a business's district and description in English too (businesses.district_en / description_en);
// the functions that return district also return district_en; the district filter still matches by the Arabic key.
const db = await makeDb();
const F = await seedFixture(db);
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const call = (who, sql, p = []) => as(db, who, sql, p);

// A barber with one active service, listed; the Arabic district and the English one are the arguments.
let n = 200;
const addBiz = async (district, districtEn = '', o = {}) => {
  const owner = uid(++n);
  await db.query('insert into auth.users (id) values ($1)', [owner]);
  const b = (await one(
    `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves, status, district, district_en,
       max_days_ahead)
     values ($1, 'barber', $2, $3, '1010000199', 'men', 'approved', $4, $5, 36500) returning id`,
    [owner, `محل ${n}`, F.BURAYDAH, district, districtEn])).id;
  const sec = (await one(`select id from sections where business_id = $1 and gender = 'male'`, [b])).id;
  await db.query(`insert into services (business_id, section_id, name_ar, duration_min, buffer_min, price)
                  values ($1, $2, 'قص', 30, 0, 50)`, [b, sec]);
  return { id: b, owner };
};
const unlist = ids => db.query(`update businesses set status = 'rejected' where id = any($1)`, [ids]);
const districts = async () =>
  (await call(null, 'select district, district_en from search_districts($1)', [F.BURAYDAH])).rows;
const search = async (args = {}) => {
  const keys = Object.keys(args);
  const sql = `select * from search_businesses(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`;
  return (await call(null, sql, keys.map(k => args[k]))).rows;
};

test('the columns default to empty text and are not null', async () => {
  const cols = (await db.query(
    `select column_name, data_type, is_nullable, column_default from information_schema.columns
      where table_name = 'businesses' and column_name in ('district_en', 'description_en') order by column_name`)).rows;
  assert.deepEqual(cols.map(c => [c.column_name, c.data_type, c.is_nullable, c.column_default]),
    [['description_en', 'text', 'NO', "''::text"], ['district_en', 'text', 'NO', "''::text"]]);
  assert.equal((await one('select district_en, description_en from businesses where id = $1', [F.BARBER])).district_en, '');
});

test('an owner can set district_en and description_en on an approved business', async () => {
  await call(F.OWNER, `update businesses set district_en = 'Al Safra', description_en = 'Fast service' where id = $1`, [F.BARBER]);
  assert.deepEqual(await one('select district_en, description_en from businesses where id = $1', [F.BARBER]),
    { district_en: 'Al Safra', description_en: 'Fast service' });
  // someone else's business stays out of reach
  await call(F.OWNER2, `update businesses set district_en = 'X' where id = $1`, [F.BARBER]);
  assert.equal((await one('select district_en from businesses where id = $1', [F.BARBER])).district_en, 'Al Safra');
  await db.query(`update businesses set district_en = '', description_en = '' where id = $1`, [F.BARBER]);
});

test('search_businesses returns district_en', async () => {
  const a = await addBiz('حي الصفراء', 'Al Safra');
  const b = await addBiz('حي النخيل');
  try {
    const rows = await search({ p_city_id: F.BURAYDAH });
    assert.equal(rows.find(r => r.business_id === a.id).district_en, 'Al Safra');
    assert.equal(rows.find(r => r.business_id === b.id).district_en, '');
    assert.equal(rows.find(r => r.business_id === a.id).district, 'حي الصفراء');
  } finally { await unlist([a.id, b.id]); }
});

test('my_bookings returns district_en', async () => {
  await db.query(`update businesses set district = 'حي الصفراء', district_en = 'Al Safra' where id = $1`, [F.BARBER]);
  try {
    await call(F.CUST_M, 'select create_booking($1, $2, $3)', [F.HAIRCUT, ry('2030-01-06 09:00'), F.S1]);
    const r = (await call(F.CUST_M, 'select district, district_en from my_bookings()')).rows;
    assert.deepEqual(r, [{ district: 'حي الصفراء', district_en: 'Al Safra' }]);
  } finally {
    await db.query('delete from bookings');
    await db.query(`update businesses set district = '', district_en = '' where id = $1`, [F.BARBER]);
  }
});

test('my_venue_bookings returns district_en', async () => {
  const owner = uid(250);
  const cust = F.CUST_F;
  await db.query('insert into auth.users (id) values ($1)', [owner]);
  const v = (await one(
    `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves, status, venue_type, district,
       district_en, max_days_ahead)
     values ($1, 'venue', 'قاعة', $2, '1010000250', 'both', 'approved', 'hall', 'حي الورود', 'Al Wurood', 36500) returning id`,
    [owner, F.BURAYDAH])).id;
  const sess = (await call(owner, 'select save_venue_session($1, $2, $3, $4, $5) as id', [v, 'سهرة', 'Evening', '19:00', '23:00'])).rows[0].id;
  await db.query(
    `insert into venue_bookings (business_id, session_id, booked_by, event_date, starts_at, ends_at, status, person_name,
       person_phone, guests, total, session_name_ar, session_name_en)
     values ($1, $2, $3, '2030-01-09', $4, $5, 'confirmed', 'نورة', '+966500000055', 10, 0, 'سهرة', 'Evening')`,
    [v, sess, cust, ry('2030-01-09 19:00'), ry('2030-01-09 23:00')]);
  try {
    const r = (await call(cust, 'select district, district_en from my_venue_bookings()')).rows;
    assert.deepEqual(r, [{ district: 'حي الورود', district_en: 'Al Wurood' }]);
  } finally { await db.query('delete from venue_bookings where business_id = $1', [v]); await unlist([v]); }
});

test('admin_businesses returns district_en', async () => {
  await db.query(`update businesses set district = 'حي الصفراء', district_en = 'Al Safra' where id = $1`, [F.BARBER]);
  try {
    const rows = (await call(F.ADMIN, 'select business_id, district, district_en from admin_businesses()')).rows;
    assert.deepEqual(rows.find(r => r.business_id === F.BARBER), { business_id: F.BARBER, district: 'حي الصفراء', district_en: 'Al Safra' });
    assert.equal(rows.find(r => r.business_id === F.SALON).district_en, '');
  } finally { await db.query(`update businesses set district = '', district_en = '' where id = $1`, [F.BARBER]); }
});

test('search_districts returns the English label with the Arabic one', async () => {
  // two spellings of one key, one with English text; a district with none; a district whose group disagrees
  const a = await addBiz('حي الصفراء', 'Al Safra');
  const b = await addBiz(' الصفراء ');
  const c = await addBiz('حي النخيل');
  const d = await addBiz('حي الورود', 'Al Wurood');
  const e = await addBiz('حى الورود', 'Wurood');
  const f = await addBiz('حي الورود', 'Al Wurood');
  const g = await addBiz('حي الزهور', '   ');
  const h = await addBiz('حي الصفراء'); // the commonest Arabic spelling, and no English of its own
  try {
    assert.deepEqual(await districts(), [
      { district: 'حي الزهور', district_en: '' },
      { district: 'حي الصفراء', district_en: 'Al Safra' },
      { district: 'حي النخيل', district_en: '' },
      { district: 'حي الورود', district_en: 'Al Wurood' }, // the most common English label of the group
    ]);
  } finally { await unlist([a, b, c, d, e, f, g, h].map(x => x.id)); }
});

test('filtering by a district still matches by the Arabic key', async () => {
  const a = await addBiz('حي الصفراء', 'Al Safra');
  const b = await addBiz('الصفراء');
  const c = await addBiz('حي النخيل', 'Palms');
  const ids = rows => rows.map(r => r.business_id).sort();
  try {
    assert.deepEqual(ids(await search({ p_city_id: F.BURAYDAH, p_district: 'حي الصفراء' })), [a.id, b.id].sort());
    assert.deepEqual(ids(await search({ p_city_id: F.BURAYDAH, p_district: 'الصفراء' })), [a.id, b.id].sort());
    assert.deepEqual(ids(await search({ p_city_id: F.BURAYDAH, p_district: 'حي النخيل' })), [c.id]);
    // the English label is not a key
    assert.deepEqual(await search({ p_city_id: F.BURAYDAH, p_district: 'Al Safra' }), []);
  } finally { await unlist([a, b, c].map(x => x.id)); }
});
