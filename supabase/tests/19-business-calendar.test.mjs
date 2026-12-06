import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const day = [ry('2030-01-06 00:00'), ry('2030-01-07 00:00')];
const cal = (uid, opts = {}) => as(db, uid,
  'select * from business_bookings($1, $2, $3, $4, $5)',
  [F.BARBER, opts.from ?? day[0], opts.to ?? day[1], opts.staff ?? null, opts.cancelled ?? false]);
const book = async (start, staff, uid = F.CUST_M) =>
  (await as(db, uid, 'select create_booking($1, $2, $3) as id', [F.HAIRCUT, ry(start), staff])).rows[0].id;
const walkIn = async (start, staff, ...rest) => (await as(db, F.OWNER,
  `select create_walk_in($1, $2, $3${rest.map((_, i) => `, $${i + 4}`).join('')}) as id`,
  [F.HAIRCUT, staff, ry(start), ...rest])).rows[0].id;
const clear = () => db.query('delete from bookings');
const row = async (uid, id, opts) => (await cal(uid, opts)).rows.find(r => r.id === id);
// a booking that already happened, inserted directly so the "too early" rule does not apply
const pastBooking = async (status, daysAgo, bookedBy = null) => (await db.query(
  `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_gender,
                         source, starts_at, ends_at, busy_until, price, status)
   values ($1, $2, $3, $4, $5, $6, 'Past', 'male', 'app', now() - make_interval(days => $7) - interval '1 hour',
           now() - make_interval(days => $7) - interval '30 minutes', now() - make_interval(days => $7) - interval '30 minutes', 40, $8)
   returning id`,
  [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, bookedBy, bookedBy !== null, daysAgo, status])).rows[0].id;

test('the calendar returns names, price, end of busy time and source', async () => {
  try {
    const id = await book('2030-01-06 10:00', F.S1);
    const r = await row(F.OWNER, id);
    assert.equal(r.service_name_ar, 'Haircut');
    assert.equal(r.staff_name, 'S1');
    assert.equal(Number(r.price), 40);
    assert.equal(r.source, 'app');
    assert.equal(r.late_cancel, false);
    assert.equal(new Date(r.busy_until).toISOString(), new Date(ry('2030-01-06 10:30')).toISOString());
  } finally { await clear(); }
});

test('cancelled bookings are hidden unless asked for; a staff filter narrows the list', async () => {
  try {
    const a = await book('2030-01-06 10:00', F.S1);
    const b = await book('2030-01-06 17:00', F.S2);
    await as(db, F.CUST_M, `select set_booking_status($1, 'cancelled_by_customer')`, [a]);
    assert.deepEqual((await cal(F.OWNER)).rows.map(r => r.id), [b]);
    assert.deepEqual((await cal(F.OWNER, { cancelled: true })).rows.map(r => r.id), [a, b]);
    assert.deepEqual((await cal(F.OWNER, { staff: F.S1, cancelled: true })).rows.map(r => r.id), [a]);
  } finally { await clear(); }
});

test('a range longer than 31 days is refused', async () => {
  await expectCode(cal(F.OWNER, { from: ry('2030-01-01 00:00'), to: ry('2030-02-02 00:00') }), 'invalid');
  await expectCode(cal(F.OWNER, { from: day[1], to: day[0] }), 'invalid');
  assert.equal((await cal(F.OWNER, { from: ry('2030-01-01 00:00'), to: ry('2030-02-01 00:00') })).rows.length, 0);
});

test('linked staff see full details only on their own bookings', async () => {
  try {
    await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S2]);
    const mine = await book('2030-01-06 17:00', F.S2);
    const theirs = await book('2030-01-06 10:00', F.S1);
    await db.query(`update bookings set person_phone = '+966511111111', person_name = 'Ali Hassan'`);
    const own = await row(F.STAFF_USER, mine);
    const other = await row(F.STAFF_USER, theirs);
    assert.equal(own.person_phone, '+966511111111');
    assert.equal(own.person_name, 'Ali Hassan');
    assert.equal(other.person_phone, null);
    assert.equal(other.person_name, null);
    assert.equal(other.person_first_name, 'Ali');
  } finally {
    await db.query('update staff set profile_id = null where id = $1', [F.S2]);
    await clear();
  }
});

test('conflict marks bookings that time off, a deactivation or a shift change left uncovered', async () => {
  try {
    const id = await book('2030-01-06 10:00', F.S1);
    assert.equal((await row(F.OWNER, id)).conflict, false);

    await db.query('insert into time_off (business_id, staff_id, starts_at, ends_at) values ($1, $2, $3, $4)',
      [F.BARBER, F.S1, ry('2030-01-06 09:30'), ry('2030-01-06 10:30')]);
    assert.equal((await row(F.OWNER, id)).conflict, true);
    await db.query('delete from time_off');
    await db.query('insert into time_off (business_id, starts_at, ends_at) values ($1, $2, $3)',
      [F.BARBER, ry('2030-01-06 00:00'), ry('2030-01-07 00:00')]);
    assert.equal((await row(F.OWNER, id)).conflict, true, 'a business-wide closure counts');
    await db.query('delete from time_off');

    await db.query('update staff set active = false where id = $1', [F.S1]);
    assert.equal((await row(F.OWNER, id)).conflict, true);
    await db.query('update staff set active = true where id = $1', [F.S1]);

    await as(db, F.OWNER, 'select set_staff_shifts($1, $2, $3::jsonb)',
      [F.S1, 'regular', JSON.stringify([{ weekday: 0, start: '16:00', end: '22:00' }])]);
    assert.equal((await row(F.OWNER, id)).conflict, true);

    const w = await walkIn('2030-01-06 13:00', F.S1);
    assert.equal((await row(F.OWNER, w)).conflict, false, 'walk-ins are where the staff member is');
  } finally {
    await db.query('delete from time_off');
    await db.query(`delete from shifts where staff_id = $1`, [F.S1]);
    await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values
      ($1, 0, '09:00', '12:30'), ($1, 0, '16:00', '01:00'), ($1, 5, '09:00', '14:00')`, [F.S1]);
    await db.query('update staff set active = true where id = $1', [F.S1]);
    await clear();
  }
});

test('walk-ins take an optional phone (Arabic digits accepted) and a name of at most 80 characters', async () => {
  try {
    const id = await walkIn('2030-01-06 11:00', F.S1, 'Omar', '٠٥٥ ١٢٣ ٤٥٦٧');
    const r = (await db.query('select person_name, person_phone from bookings where id = $1', [id])).rows[0];
    assert.deepEqual(r, { person_name: 'Omar', person_phone: '+966551234567' });
    const old = await walkIn('2030-01-06 09:00', F.S2, 'No phone');
    assert.equal((await db.query('select person_phone from bookings where id = $1', [old])).rows[0].person_phone, null);
    await expectCode(walkIn('2030-01-06 18:00', F.S1, 'Omar', '12345'), 'invalid_phone');
    await expectCode(walkIn('2030-01-06 18:00', F.S1, 'x'.repeat(81)), 'too_long');
  } finally { await clear(); }
});

test('completed and no-show can be swapped by the business for 7 days', async () => {
  try {
    const recent = await pastBooking('confirmed', 0);
    await as(db, F.OWNER, `select set_booking_status($1, 'completed')`, [recent]);
    await as(db, F.OWNER, `select set_booking_status($1, 'no_show')`, [recent]);
    await as(db, F.OWNER, `select set_booking_status($1, 'completed')`, [recent]);
    assert.equal((await db.query('select status from bookings where id = $1', [recent])).rows[0].status, 'completed');
    await expectCode(as(db, F.OWNER, `select set_booking_status($1, 'cancelled_by_business')`, [recent]), 'invalid_transition');

    const old = await pastBooking('completed', 8);
    await expectCode(as(db, F.OWNER, `select set_booking_status($1, 'no_show')`, [old]), 'too_late');

    const customers = await pastBooking('completed', 1, F.CUST_M);
    await expectCode(as(db, F.CUST_M, `select set_booking_status($1, 'no_show')`, [customers]), 'forbidden');
    await expectCode(as(db, F.OWNER2, `select set_booking_status($1, 'no_show')`, [customers]), 'forbidden');
  } finally { await clear(); }
});

test('my_businesses lists owned businesses, then linked staff rows', async () => {
  try {
    const owned = (await as(db, F.OWNER2, 'select * from my_businesses()')).rows;
    assert.deepEqual(owned.map(r => [r.name_ar, r.role, r.staff_id]),
      [['Pending', 'owner', null], ['Salon', 'owner', null], ['Spa', 'owner', null]]);
    assert.equal(owned[0].status, 'pending');
    await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
    const linked = (await as(db, F.STAFF_USER, 'select * from my_businesses()')).rows;
    assert.deepEqual(linked.map(r => [r.business_id, r.role, r.staff_id]), [[F.BARBER, 'staff', F.S1]]);
    await db.query('update staff set active = false where id = $1', [F.S1]);
    assert.equal((await as(db, F.STAFF_USER, 'select * from my_businesses()')).rows.length, 0);
    await expectVisitorRefused(as(db, null, 'select * from my_businesses()'));
  } finally {
    await db.query('update staff set profile_id = null, active = true where id = $1', [F.S1]);
  }
});
