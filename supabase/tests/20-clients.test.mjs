import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
const PHONE = '+966512345678';
const GUEST = '+966551234567';

const clients = (uid, search = null) => as(db, uid, 'select * from business_clients($1, $2)', [F.BARBER, search]);
const past = (status, name, daysAgo) => db.query(
  `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone,
                         person_gender, source, starts_at, ends_at, busy_until, price, status)
   values ($1, $2, $3, $4, $5, true, $6, $7, 'male', 'app', now() - make_interval(days => $8),
           now() - make_interval(days => $8) + interval '30 minutes', now() - make_interval(days => $8) + interval '30 minutes', 40, $9)`,
  [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, F.CUST_M, name, PHONE, daysAgo, status]);

before(async () => {
  await db.query('update profiles set phone = $2 where id = $1', [F.CUST_M, PHONE]);
  const book = (start, staff, guest = []) => as(db, F.CUST_M,
    'select create_booking($1, $2, $3, $4, $5, $6)', [F.HAIRCUT, ry(start), staff, ...(guest.length ? guest : [null, null, null])]);
  await book('2030-01-06 10:00', F.S1);
  await book('2030-01-06 17:00', F.S2);
  await book('2030-01-06 18:00', F.S2, ['Omar', '0551234567', 'male']);
  await past('completed', 'Old Name', 3);
  await past('no_show', 'Old Name', 10);
  await as(db, F.OWNER, 'select create_walk_in($1, $2, $3, $4)', [F.HAIRCUT, F.S1, ry('2030-01-06 11:00'), 'Walker']);
});

test('clients are grouped by phone with visit counts; people without a phone are not listed', async () => {
  const rows = (await clients(F.OWNER)).rows;
  assert.equal(rows.length, 2);
  const [me, guest] = rows;
  assert.equal(me.phone, PHONE);
  assert.equal(me.name, 'Customer M', 'the latest booking names the client');
  assert.deepEqual([me.visits, me.no_shows, me.upcoming], [1, 1, 2]);
  assert.ok(me.last_visit !== null);
  assert.equal(guest.phone, GUEST);
  assert.equal(guest.name, 'Omar');
  assert.deepEqual([guest.visits, guest.no_shows, guest.upcoming, guest.last_visit], [0, 0, 1, null]);
  assert.equal(me.note, '');
});

test('search matches the name or the phone digits, Arabic digits included', async () => {
  assert.deepEqual((await clients(F.OWNER, 'cust')).rows.map(r => r.phone), [PHONE]);
  assert.deepEqual((await clients(F.OWNER, '5678')).rows.map(r => r.phone), [PHONE]);
  assert.deepEqual((await clients(F.OWNER, '٥٥١٢')).rows.map(r => r.phone), [GUEST]);
  assert.deepEqual((await clients(F.OWNER, 'nobody')).rows, []);
});

test('only the owner sees the client list', async () => {
  await expectCode(clients(F.OWNER2), 'forbidden');
  await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
  try {
    await expectCode(clients(F.STAFF_USER), 'forbidden');
    await expectCode(as(db, F.STAFF_USER, 'select set_client_note($1, $2, $3)', [F.BARBER, PHONE, 'x']), 'forbidden');
    await expectCode(as(db, F.STAFF_USER, 'select * from client_history($1, $2)', [F.BARBER, PHONE]), 'forbidden');
  } finally { await db.query('update staff set profile_id = null where id = $1', [F.S1]); }
  await expectVisitorRefused(clients(null));
});

test('notes are private to the business and kept per phone', async () => {
  await as(db, F.OWNER, 'select set_client_note($1, $2, $3)', [F.BARBER, '0512345678', 'Prefers S1']);
  assert.equal((await clients(F.OWNER, 'cust')).rows[0].note, 'Prefers S1');
  await as(db, F.OWNER, 'select set_client_note($1, $2, $3)', [F.BARBER, PHONE, 'VIP']);
  assert.equal((await clients(F.OWNER, 'cust')).rows[0].note, 'VIP');
  await expectCode(as(db, F.OWNER, 'select set_client_note($1, $2, $3)', [F.BARBER, '+966599999999', 'x']), 'not_found');
  await expectCode(as(db, F.OWNER, 'select set_client_note($1, $2, $3)', [F.BARBER, PHONE, 'n'.repeat(1001)]), 'too_long');
  await expectCode(as(db, F.OWNER2, 'select set_client_note($1, $2, $3)', [F.BARBER, PHONE, 'x']), 'forbidden');
  await assert.rejects(as(db, F.OWNER, 'select * from client_notes'), e => /permission denied/.test(e.message));
});

test('history lists every booking for the phone, newest first, cancelled included', async () => {
  const rows = (await as(db, F.OWNER, 'select * from client_history($1, $2)', [F.BARBER, PHONE])).rows;
  assert.equal(rows.length, 4);
  const starts = rows.map(r => new Date(r.starts_at).getTime());
  assert.deepEqual(starts, [...starts].sort((a, b) => b - a));
  assert.equal(rows[0].service_name_ar, 'Haircut');
  assert.equal(rows[0].person_phone, PHONE);
  await as(db, F.CUST_M, `select set_booking_status($1, 'cancelled_by_customer')`, [rows[0].id]);
  assert.equal((await as(db, F.OWNER, 'select * from client_history($1, $2)', [F.BARBER, PHONE])).rows.length, 4);
});
