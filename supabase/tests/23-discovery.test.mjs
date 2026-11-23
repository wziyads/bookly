import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const search = async (args) => (await as(db, null, `select * from search_businesses(${Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(', ')})`, Object.values(args))).rows;
const next = async (ids, gender, days) => (await as(db, null,
  `select * from next_free_slots($1::uuid[], $2::gender${days === undefined ? '' : ', $3'})`, days === undefined ? [ids, gender] : [ids, gender, days])).rows;
const randomIds = (n) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(900000000000 + i)}`);

before(async () => {
  // The fixture's men's spa therapist works Sundays only, so on a Sunday after the last slot the next one is a week
  // away; a shift on every other day keeps "a slot within the next days" true whatever day the tests run.
  for (const wd of [1, 2, 3, 4, 5, 6]) {
    await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, $2, '10:00', '18:00')`, [F.TM, wd]);
  }
  await db.query(`update businesses set name_ar = 'صالون الأناقة', name_en = 'Elegance Barber' where id = $1`, [F.BARBER]);
  await db.query(`update businesses set name_en = 'Oasis Spa' where id = $1`, [F.SPA]);
});

test('Arabic spelling variants are normalised the same way', async () => {
  const norm = async (s) => (await db.query('select _ar_norm($1) as n', [s])).rows[0].n;
  assert.equal(await norm('أَلْأناقـة'), 'الاناقه');
  assert.equal(await norm('إسراء'), 'اسراء');
  assert.equal(await norm('مستشفى'), 'مستشفي');
  assert.equal(await norm('  صالون   الأناقة '), 'صالون الاناقه');
  assert.equal(await norm('BARBER'), 'barber');
});

test('search by name matches Arabic and English names, whatever the spelling', async () => {
  assert.deepEqual((await search({ p_query: 'اناقه' })).map((r) => r.business_id), [F.BARBER]);
  assert.deepEqual((await search({ p_query: 'الأناقة' })).map((r) => r.business_id), [F.BARBER]);
  assert.deepEqual((await search({ p_query: 'barber' })).map((r) => r.business_id), [F.BARBER]);
  assert.deepEqual((await search({ p_query: 'oasis' })).map((r) => r.business_id), [F.SPA]);
  assert.equal((await search({ p_query: 'nothing-like-this' })).length, 0);
});

test('a name query combines with the other filters; an empty query filters nothing', async () => {
  assert.equal((await search({ p_query: 'اناقه', p_category: 'spa' })).length, 0);
  assert.deepEqual((await search({ p_query: 'اناقه', p_category: 'barber' })).map((r) => r.business_id), [F.BARBER]);
  const all = (await search({})).length;
  assert.equal((await search({ p_query: '   ' })).length, all);
  assert.equal((await search({ p_query: null })).length, all);
});

test('search returns the first business photo as the cover', async () => {
  try {
    assert.equal((await search({ p_query: 'oasis' }))[0].cover_path, null);
    await db.query('insert into business_photos (business_id, path, sort_order) values ($1, $2, 1), ($1, $3, 0)',
      [F.SPA, `business/${F.SPA}/second.jpg`, `business/${F.SPA}/first.jpg`]);
    assert.equal((await search({ p_query: 'oasis' }))[0].cover_path, `business/${F.SPA}/first.jpg`);
  } finally { await db.query('delete from business_photos'); }
});

test('the earliest free time is the first slot of the first day that has one', async () => {
  let expected = null;
  for (let d = 0; d <= 7 && !expected; d++) {
    const r = await db.query(`select min(slot_start) as s from slots_on_date($1, (now() at time zone 'Asia/Riyadh')::date + $2::int, 'male')`, [F.MASSAGE_M, d]);
    expected = r.rows[0].s;
  }
  assert.ok(expected, 'the spa has a men\'s slot within a week (Sundays)');
  const rows = await next([F.SPA], 'male');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].business_id, F.SPA);
  assert.equal(new Date(rows[0].slot_start).getTime(), new Date(expected).getTime());
});

test('no row for a business without a service in that section, or without a gender', async () => {
  assert.deepEqual(await next([F.SALON], 'male'), []);
  assert.deepEqual(await next([F.SPA], null), []);
  assert.deepEqual(await next([], 'male'), []);
});

test('only the first 50 businesses are considered, and the window is capped at 14 days', async () => {
  assert.equal((await next([...randomIds(50), F.SPA], 'male')).length, 0);
  assert.equal((await next([F.SPA, ...randomIds(59)], 'male')).length, 1);
  assert.deepEqual(await next([F.SPA], 'male', 99), await next([F.SPA], 'male', 14));
  assert.equal((await next([F.SPA], 'male', 0)).length <= 1, true);
});
