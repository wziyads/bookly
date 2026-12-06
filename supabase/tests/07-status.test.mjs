import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const book = async (uid, start, staff = F.S1) =>
  (await as(db, uid, 'select create_booking($1,$2,$3) as id', [F.HAIRCUT, ry(start), staff])).rows[0].id;
const setStatus = (uid, id, st) => as(db, uid, 'select set_booking_status($1,$2)', [id, st]);
const row = async id => (await db.query('select * from bookings where id = $1', [id])).rows[0];
const free = async () => (await db.query(
  `select count(*)::int n from available_slots($1,'2030-01-06','male',$2)`, [F.HAIRCUT, F.S1])).rows[0].n;
const clear = () => db.query('delete from bookings');

test('customer cancels own booking and the slot frees up', async () => {
  try {
    const before = await free();
    const id = await book(F.CUST_M, '2030-01-06 09:00');
    assert.equal(await free(), before - 1);
    await setStatus(F.CUST_M, id, 'cancelled_by_customer');
    const b = await row(id);
    assert.equal(b.status, 'cancelled_by_customer');
    assert.ok(b.cancelled_at);
    assert.equal(b.late_cancel, false);
    assert.equal(await free(), before);
    assert.equal(before, 22);
  } finally { await clear(); }
});

test('another customer cannot cancel; anon and unknown id', async () => {
  try {
    const id = await book(F.CUST_M, '2030-01-06 09:00');
    await expectCode(setStatus(F.CUST_F, id, 'cancelled_by_customer'), 'forbidden');
    await expectCode(setStatus(F.CUST_F, id, 'completed'), 'forbidden');
    await expectVisitorRefused(setStatus(null, id, 'cancelled_by_customer'));
    await expectCode(setStatus(F.CUST_M, '00000000-0000-0000-0000-000000000000', 'cancelled_by_customer'), 'not_found');
    assert.equal((await row(id)).status, 'confirmed');
  } finally { await clear(); }
});

test('customer cannot complete or business-cancel own booking', async () => {
  try {
    const id = await book(F.CUST_M, '2030-01-06 09:00');
    await expectCode(setStatus(F.CUST_M, id, 'cancelled_by_business'), 'forbidden');
    await expectCode(setStatus(F.CUST_M, id, 'completed'), 'forbidden');
    await expectCode(setStatus(F.CUST_M, id, 'no_show'), 'forbidden');
  } finally { await clear(); }
});

test('late cancel inside the free window', async () => {
  try {
    await db.query('update businesses set cancel_free_hours = 100000 where id = $1', [F.BARBER]);
    const id = await book(F.CUST_M, '2030-01-06 09:00');
    await setStatus(F.CUST_M, id, 'cancelled_by_customer');
    assert.equal((await row(id)).late_cancel, true);
  } finally { await clear(); await db.query('update businesses set cancel_free_hours = 2 where id = $1', [F.BARBER]); }
});

test('customer cannot cancel after start', async () => {
  try {
    const id = await book(F.CUST_M, '2030-01-06 09:00');
    await db.query(`update bookings set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour',
      busy_until = now() - interval '1 hour' where id = $1`, [id]);
    await expectCode(setStatus(F.CUST_M, id, 'cancelled_by_customer'), 'too_late');
  } finally { await clear(); }
});

test('owner cannot complete a future booking', async () => {
  try {
    const id = await book(F.CUST_M, '2030-01-06 09:00');
    await expectCode(setStatus(F.OWNER, id, 'completed'), 'too_early');
    await expectCode(setStatus(F.OWNER, id, 'no_show'), 'too_early');
    await expectCode(setStatus(F.OWNER, id, 'confirmed'), 'invalid_transition');
  } finally { await clear(); }
});

test('owner completes a past walk-in; completed cannot be cancelled', async () => {
  try {
    const r = await as(db, F.OWNER, `select create_walk_in($1,$2,now() - interval '1 hour','Walker') as id`, [F.HAIRCUT, F.S1]);
    const id = r.rows[0].id;
    await expectCode(setStatus(F.OWNER, id, 'cancelled_by_customer'), 'forbidden');
    await setStatus(F.OWNER, id, 'completed');
    assert.equal((await row(id)).status, 'completed');
    await expectCode(setStatus(F.OWNER, id, 'cancelled_by_business'), 'invalid_transition');
    // since 0021 a mis-tap may be corrected (completed <-> no_show, see 19-business-calendar); repeating a status may not
    await expectCode(setStatus(F.OWNER, id, 'completed'), 'invalid_transition');
  } finally { await clear(); }
});

test('business cancels a future booking', async () => {
  try {
    const id = await book(F.CUST_M, '2030-01-06 09:00');
    await expectCode(setStatus(F.OWNER2, id, 'cancelled_by_business'), 'forbidden');
    await setStatus(F.OWNER, id, 'cancelled_by_business');
    const b = await row(id);
    assert.equal(b.status, 'cancelled_by_business');
    assert.ok(b.cancelled_at);
    assert.equal(b.late_cancel, false);
  } finally { await clear(); }
});

test('linked staff completes own booking but not a colleague\'s', async () => {
  try {
    await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
    const mine = await as(db, F.OWNER, `select create_walk_in($1,$2,now() - interval '1 hour') as id`, [F.HAIRCUT, F.S1]);
    const theirs = await as(db, F.OWNER, `select create_walk_in($1,$2,now() - interval '1 hour') as id`, [F.HAIRCUT, F.S2]);
    await expectCode(setStatus(F.STAFF_USER, theirs.rows[0].id, 'completed'), 'forbidden');
    await setStatus(F.STAFF_USER, mine.rows[0].id, 'completed');
    assert.equal((await row(mine.rows[0].id)).status, 'completed');
    // inactive staff lose the right
    const cb = await book(F.CUST_M, '2030-01-06 09:00');
    await db.query('update staff set active = false where id = $1', [F.S1]);
    await expectCode(setStatus(F.STAFF_USER, cb, 'cancelled_by_business'), 'forbidden');
  } finally {
    await clear();
    await db.query('update staff set profile_id = null, active = true where id = $1', [F.S1]);
  }
});
