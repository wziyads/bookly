import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
await db.query(`update profiles set phone = '+966500000044' where id = $1`, [F.CUST_M]);

async function book(start, { forSelf = true, name = 'Customer M', phone = '+966500000044' } = {}) {
  return (await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
       source, starts_at, ends_at, busy_until, price)
     values ($1, $2, $3, $4, $5, $6, $7, $8, 'male', 'app', ${start}, ${start} + interval '30 minutes', ${start} + interval '30 minutes', 40)
     returning id`, [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, F.CUST_M, forSelf, name, phone])).rows[0].id;
}
const booking = async (id) => (await db.query('select status, person_name, person_phone, booked_by from bookings where id = $1', [id])).rows[0];
const exists = async (sql, params) => (await db.query(sql, params)).rows.length > 0;

test('signed out, nothing is deleted', async () => {
  await expectCode(as(db, null, 'select delete_my_account()'), 'auth_required');
});

test('a business owner cannot delete the account', async () => {
  await expectCode(as(db, F.OWNER, 'select delete_my_account()'), 'owns_business');
  assert.ok(await exists('select 1 from profiles where id = $1', [F.OWNER]));
});

test("a customer's account goes; businesses keep anonymous past appointments; guests keep theirs", async () => {
  const upcoming = await book(`'2030-01-06T09:00:00+03:00'::timestamptz`);
  const past = await book(`now() - interval '3 days'`);
  const guest = await book(`now() - interval '2 days'`, { forSelf: false, name: 'ضيف', phone: '+966500000077' });
  await db.query(`insert into client_notes (business_id, phone, note) values ($1, '+966500000044', 'يفضّل المقص')`, [F.BARBER]);
  await db.query(`insert into push_tokens (token, user_id, platform) values ('ExponentPushToken[delete-test-01]', $1, 'ios')`, [F.CUST_M]);

  await as(db, F.CUST_M, 'select delete_my_account()');

  assert.equal((await booking(upcoming)).status, 'cancelled_by_customer');
  assert.ok(await exists(`select 1 from notifications where booking_id = $1 and kind = 'cancelled_by_customer' and user_id = $2`, [upcoming, F.OWNER]));
  assert.deepEqual(await booking(past), { status: 'confirmed', person_name: 'عميل محذوف', person_phone: null, booked_by: null });
  assert.deepEqual(await booking(guest), { status: 'confirmed', person_name: 'ضيف', person_phone: '+966500000077', booked_by: null });
  assert.equal(await exists(`select 1 from client_notes where phone = '+966500000044'`), false);
  assert.equal(await exists('select 1 from push_tokens where user_id = $1', [F.CUST_M]), false);
  assert.equal(await exists('select 1 from notifications where user_id = $1', [F.CUST_M]), false);
  assert.equal(await exists('select 1 from profiles where id = $1', [F.CUST_M]), false);
  assert.equal(await exists('select 1 from auth.users where id = $1', [F.CUST_M]), false);
  assert.equal(await exists('select 1 from bookings where booked_by = $1', [F.CUST_M]), false);
});

test("a linked staff member's account goes; the business keeps the staff entry, unlinked, photo hidden", async () => {
  await db.query('update staff set profile_id = $1, show_photo = true where id = $2', [F.STAFF_USER, F.S1]);
  await as(db, F.STAFF_USER, 'select delete_my_account()');
  assert.deepEqual((await db.query('select profile_id, show_photo from staff where id = $1', [F.S1])).rows[0], { profile_id: null, show_photo: false });
  assert.equal(await exists('select 1 from auth.users where id = $1', [F.STAFF_USER]), false);
});

test('the role that runs migrations may delete sign-in accounts (as on Supabase)', async () => {
  assert.equal((await db.query(`select has_table_privilege(current_user, 'auth.users', 'DELETE') ok`)).rows[0].ok, true);
});
