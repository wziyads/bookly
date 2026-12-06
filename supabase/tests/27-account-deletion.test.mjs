import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
await db.query(`update profiles set phone = '+966500000044' where id = $1`, [F.CUST_M]);

async function book(start, { forSelf = true, name = 'Customer M', phone = '+966500000044', by = F.CUST_M, source = 'app', notes = '' } = {}) {
  return (await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
       source, starts_at, ends_at, busy_until, price, notes)
     values ($1, $2, $3, $4, $5, $6, $7, $8, 'male', $9, ${start}, ${start} + interval '30 minutes', ${start} + interval '30 minutes', 40, $10)
     returning id`, [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, by, forSelf, name, phone, source, notes])).rows[0].id;
}
const booking = async (id) => (await db.query('select status, person_name, person_phone, booked_by from bookings where id = $1', [id])).rows[0];
const notesOf = async (id) => (await db.query('select notes from bookings where id = $1', [id])).rows[0].notes;
const exists = async (sql, params) => (await db.query(sql, params)).rows.length > 0;

test('signed out, nothing is deleted', async () => {
  await expectVisitorRefused(as(db, null, 'select delete_my_account()'));
});

test('a business owner cannot delete the account', async () => {
  await expectCode(as(db, F.OWNER, 'select delete_my_account()'), 'owns_business');
  assert.ok(await exists('select 1 from profiles where id = $1', [F.OWNER]));
});

test("a customer's account goes; businesses keep anonymous past appointments; guests keep theirs", async () => {
  const upcoming = await book(`'2030-01-06T09:00:00+03:00'::timestamptz`);
  const past = await book(`now() - interval '3 days'`, { notes: 'عندي حساسية من العطور' });
  const walkIn = await book(`now() - interval '5 days'`, { by: null, source: 'walk_in', forSelf: false, name: 'محمد', notes: 'زبون دائم' });
  const byRelative = await book(`now() - interval '6 days'`, { by: F.CUST_F, forSelf: false, name: 'أخي محمد' });
  const upcomingByRelative = await book(`'2030-01-06T12:00:00+03:00'::timestamptz`, { by: F.CUST_F, forSelf: false, name: 'أخي محمد' });
  const guest = await book(`now() - interval '2 days'`, { forSelf: false, name: 'ضيف', phone: '+966500000077' });
  await db.query(`insert into client_notes (business_id, phone, note) values ($1, '+966500000044', 'يفضّل المقص')`, [F.BARBER]);
  await db.query(`insert into push_tokens (token, user_id, platform) values ('ExponentPushToken[delete-test-01]', $1, 'ios')`, [F.CUST_M]);

  await as(db, F.CUST_M, 'select delete_my_account()');

  assert.equal((await booking(upcoming)).status, 'cancelled_by_customer');
  assert.ok(await exists(`select 1 from notifications where booking_id = $1 and kind = 'cancelled_by_customer' and user_id = $2`, [upcoming, F.OWNER]));
  assert.deepEqual(await booking(past), { status: 'confirmed', person_name: 'عميل محذوف', person_phone: null, booked_by: null });
  assert.deepEqual(await booking(guest), { status: 'confirmed', person_name: 'ضيف', person_phone: '+966500000077', booked_by: null });
  assert.equal(await notesOf(past), '');
  // Past appointments that carry their number, whoever made them, lose the person too.
  assert.deepEqual(await booking(walkIn), { status: 'confirmed', person_name: 'عميل محذوف', person_phone: null, booked_by: null });
  assert.deepEqual(await booking(byRelative), { status: 'confirmed', person_name: 'عميل محذوف', person_phone: null, booked_by: F.CUST_F });
  // An upcoming booking someone else made for them is that person's appointment: it stands.
  assert.deepEqual(await booking(upcomingByRelative), { status: 'confirmed', person_name: 'أخي محمد', person_phone: '+966500000044', booked_by: F.CUST_F });
  assert.equal(await exists(`select 1 from client_notes where phone = '+966500000044'`), false);
  assert.equal(await exists('select 1 from push_tokens where user_id = $1', [F.CUST_M]), false);
  assert.equal(await exists('select 1 from notifications where user_id = $1', [F.CUST_M]), false);
  assert.equal(await exists('select 1 from profiles where id = $1', [F.CUST_M]), false);
  assert.equal(await exists('select 1 from auth.users where id = $1', [F.CUST_M]), false);
  assert.equal(await exists('select 1 from bookings where booked_by = $1', [F.CUST_M]), false);
});

test("a linked staff member's account goes; the business keeps the staff entry, unlinked, without photo or number", async () => {
  const photo = `staff/${F.S1}/a.jpg`;
  await db.query(`update staff set profile_id = $1, show_photo = true, photo_path = $3 where id = $2`, [F.STAFF_USER, F.S1, photo]);
  await db.query(`update staff set phone = '0500000001' where id = $1`, [F.TM]); // another business invited the same number
  await as(db, F.STAFF_USER, 'select delete_my_account()');
  assert.deepEqual((await db.query('select profile_id, show_photo, phone, photo_path from staff where id = $1', [F.S1])).rows[0],
    { profile_id: null, show_photo: false, phone: null, photo_path: null });
  assert.equal((await db.query('select phone from staff where id = $1', [F.TM])).rows[0].phone, null);
  assert.ok(await exists('select 1 from storage_cleanup where path = $1', [photo]));
  assert.equal(await exists('select 1 from auth.users where id = $1', [F.STAFF_USER]), false);
});

test('the role that runs migrations may delete sign-in accounts (as on Supabase)', async () => {
  assert.equal((await db.query(`select has_table_privilege(current_user, 'auth.users', 'DELETE') ok`)).rows[0].ok, true);
});

test('a registration still waiting or rejected, with no bookings, goes with the account; otherwise the team is needed', async () => {
  const owner = '00000000-0000-0000-0000-000000000099';
  await db.query(`insert into auth.users (id, phone) values ($1, null)`, [owner]);
  const pending = (await db.query(`insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves, status)
    values ($1, 'barber', 'قيد المراجعة', $2, '1010000099', 'men', 'pending') returning id`, [owner, F.BURAYDAH])).rows[0].id;
  const photo = `business/${pending}/1.jpg`;
  await db.query('insert into business_photos (business_id, path) values ($1, $2)', [pending, photo]);
  await as(db, owner, 'select delete_my_account()');
  assert.equal(await exists('select 1 from businesses where id = $1', [pending]), false);
  assert.ok(await exists('select 1 from storage_cleanup where path = $1', [photo]));
  assert.equal(await exists('select 1 from auth.users where id = $1', [owner]), false);

  // PENDING_BIZ belongs to OWNER2, who also owns approved businesses: still refused.
  await expectCode(as(db, F.OWNER2, 'select delete_my_account()'), 'owns_business');
  assert.ok(await exists('select 1 from businesses where id = $1', [F.PENDING_BIZ]));
});
