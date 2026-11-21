import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const search = async (args = {}, uid = null) => {
  const a = { c: null, city: null, g: null, f: false, p: null, d: null, ...args };
  const r = await as(db, uid, 'select * from search_businesses($1,$2,$3,$4,$5,$6)',
    [a.c, a.city, a.g, a.f, a.p, a.d]);
  return r.rows;
};
const ids = rows => rows.map(r => r.business_id).sort();
const want = (...x) => x.sort();

test('no filters: approved only, anon', async () => {
  const rows = await search();
  assert.deepEqual(ids(rows), want(F.BARBER, F.SPA, F.SALON));
  assert.ok(!ids(rows).includes(F.PENDING_BIZ));
});

test('signed-in customer can search; ordered by name_ar', async () => {
  const rows = await search({}, F.CUST_M);
  assert.equal(rows.length, 3);
  const names = rows.map(r => r.name_ar);
  assert.deepEqual(names, [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
});

test('category and city filters', async () => {
  assert.deepEqual(ids(await search({ c: 'spa' })), want(F.SPA));
  assert.deepEqual(ids(await search({ city: F.BURAYDAH })), want(F.BARBER, F.SPA, F.SALON));
  assert.deepEqual(ids(await search({ city: '00000000-0000-0000-0000-000000000000' })), []);
});

test('person gender and female staff', async () => {
  assert.deepEqual(ids(await search({ g: 'female' })), want(F.SPA, F.SALON));
  assert.deepEqual(ids(await search({ g: 'male' })), want(F.BARBER, F.SPA));
  assert.deepEqual(ids(await search({ f: true })), want(F.SPA, F.SALON));
});

test('max price and min_price', async () => {
  assert.deepEqual(ids(await search({ p: 100 })), want(F.BARBER));
  const rows = await search();
  const by = id => rows.find(r => r.business_id === id);
  assert.equal(Number(by(F.BARBER).min_price), 40);
  assert.equal(by(F.BARBER).has_female_staff, false);
  assert.equal(by(F.SPA).has_female_staff, true);
  assert.equal(Number((await search({ g: 'female' })).find(r => r.business_id === F.SPA).min_price), 200);
});

test('day filter', async () => {
  assert.deepEqual(ids(await search({ g: 'male', d: '2030-01-06' })), want(F.BARBER, F.SPA));
  // Barber's Sunday shift runs to 01:00, so Monday 00:00-00:30 slots exist (calendar date, not business day).
  assert.deepEqual(ids(await search({ g: 'male', d: '2030-01-07' })), want(F.BARBER));
  assert.deepEqual(ids(await search({ g: 'male', d: '2030-01-08' })), []);
  await expectCode(search({ d: '2030-01-06' }), 'gender_required');
});

test('suspended business disappears', async () => {
  await db.query(`update businesses set status = 'suspended' where id = $1`, [F.BARBER]);
  try {
    assert.deepEqual(ids(await search()), want(F.SPA, F.SALON));
  } finally {
    await db.query(`update businesses set status = 'approved' where id = $1`, [F.BARBER]);
  }
  assert.equal((await search()).length, 3);
});
