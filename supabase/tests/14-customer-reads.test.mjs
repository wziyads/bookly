import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const iso = s => new Date(s).toISOString();
const search = async (sql, params = []) => (await as(db, null, sql, params)).rows;
const ids = rows => rows.map(r => r.business_id);
const clear = () => db.query('delete from bookings');

test('slots_on_date: the after-midnight tail belongs to the next calendar date', async () => {
  // S1 works Sunday 16:00-01:00 and has no Monday shift.
  const mon = await as(db, null, `select slot_start from slots_on_date($1, '2030-01-07', 'male')`, [F.HAIRCUT]);
  assert.deepEqual(mon.rows.map(r => r.slot_start.toISOString()),
    [iso(ry('2030-01-07 00:00')), iso(ry('2030-01-07 00:30'))]);
  const sun = await as(db, null, `select slot_start from slots_on_date($1, '2030-01-06', 'male')`, [F.HAIRCUT]);
  assert.equal(sun.rows[0].slot_start.toISOString(), iso(ry('2030-01-06 09:00')));
  assert.ok(sun.rows.every(r => r.slot_start < new Date(ry('2030-01-07 00:00'))));
  const starts = sun.rows.map(r => r.slot_start.getTime());
  assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
});

test('search follows the calendar date', async () => {
  const s = await search(`select business_id from search_businesses(p_person_gender => 'male', p_day => '2030-01-07')`);
  assert.ok(s.some(r => r.business_id === F.BARBER));
  assert.ok(!ids(s).includes(F.SPA));
});

test('a business with no active service is not listed', async () => {
  await db.query('update services set active = false where id = $1', [F.BRIDAL]);
  try {
    assert.ok(!ids(await search('select * from search_businesses()')).includes(F.SALON));
  } finally { await db.query('update services set active = true where id = $1', [F.BRIDAL]); }
  assert.ok(ids(await search('select * from search_businesses()')).includes(F.SALON));
});

test('paging and clamping', async () => {
  const one = await search('select * from search_businesses(p_limit => 1)');
  assert.equal(one.length, 1);
  const two = await search('select * from search_businesses(p_limit => 1, p_offset => 1)');
  assert.equal(two.length, 1);
  assert.notEqual(one[0].business_id, two[0].business_id);
  assert.ok((await search('select * from search_businesses(p_limit => 1000)')).length <= 50);
  assert.equal((await search('select * from search_businesses(p_limit => 0)')).length, 1);
  assert.equal((await search('select * from search_businesses(p_offset => -5)')).length, 3);
});

test('day filter ignores businesses whose staff are all inactive', async () => {
  await db.query('update staff set active = false where id in ($1, $2)', [F.S1, F.S2]);
  try {
    const r = await search(`select business_id from search_businesses(p_person_gender => 'male', p_day => '2030-01-06')`);
    assert.ok(!ids(r).includes(F.BARBER));
  } finally { await db.query('update staff set active = true where id in ($1, $2)', [F.S1, F.S2]); }
});

test('combined filters', async () => {
  const hit = await search(`select business_id from search_businesses('spa', $1, 'female', true, 200, '2030-01-06')`, [F.BURAYDAH]);
  assert.deepEqual(ids(hit), [F.SPA]);
  const miss = await search(`select business_id from search_businesses('spa', $1, 'female', true, 199, '2030-01-06')`, [F.BURAYDAH]);
  assert.deepEqual(miss, []);
});

test('my_bookings: names survive deactivation and suspension; own rows only', async () => {
  try {
    const id = (await as(db, F.CUST_M, 'select create_booking($1,$2,$3) as id',
      [F.HAIRCUT, ry('2030-01-06 09:00'), F.S1])).rows[0].id;
    await db.query('update staff set active = false where id = $1', [F.S1]);
    await db.query(`update businesses set status = 'suspended' where id = $1`, [F.BARBER]);
    try {
      const r = (await as(db, F.CUST_M, 'select * from my_bookings()')).rows;
      assert.equal(r.length, 1);
      assert.equal(r[0].id, id);
      assert.equal(r[0].staff_name, 'S1');
      assert.equal(r[0].service_name_ar, 'Haircut');
      assert.equal(r[0].business_name_ar, 'Barber');
      assert.equal(r[0].cancel_free_hours, 2);
      assert.equal((await as(db, F.CUST_F, 'select * from my_bookings()')).rows.length, 0);
    } finally {
      await db.query('update staff set active = true where id = $1', [F.S1]);
      await db.query(`update businesses set status = 'approved' where id = $1`, [F.BARBER]);
    }
    await as(db, F.CUST_M, 'select set_booking_status($1, $2)', [id, 'cancelled_by_customer']);
    assert.equal((await as(db, F.CUST_M, 'select * from my_bookings(true)')).rows.length, 0);
    const past = (await as(db, F.CUST_M, 'select * from my_bookings(false)')).rows;
    assert.deepEqual(past.map(r => r.id), [id]);
    assert.equal(past[0].status, 'cancelled_by_customer');
  } finally { await clear(); }
});

test('my_bookings: signed-out call gets auth_required', async () => {
  await expectVisitorRefused(as(db, null, 'select * from my_bookings()'));
});
