import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
await db.query(`update profiles set phone = '+966500000044', full_name = 'Customer M' where id = $1`, [F.CUST_M]);
const BEARD = (await db.query(`insert into services (business_id, section_id, name_ar, duration_min, price) values ($1, $2, 'Beard', 15, 20) returning id`,
  [F.BARBER, F.BARBER_SECTION])).rows[0].id;
await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [F.S1, BEARD]);

let minute = 0;
async function visit({ service = F.HAIRCUT, phone = '+966500000044', daysAgo, by = F.CUST_M } = {}) {
  minute += 40; // distinct times, so the staff member is never double-booked
  // By default on or after the day the package was recorded (a visit before it never uses it).
  const start = daysAgo === undefined ? `now() + interval '${minute} minutes'` : `now() - interval '${daysAgo} days' + interval '${minute} minutes'`;
  return (await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
       source, starts_at, ends_at, busy_until, price)
     values ($1, $2, $3, $4, $5, true, 'Customer M', $6, 'male', 'app', ${start}, ${start} + interval '15 minutes', ${start} + interval '15 minutes', 40)
     returning id`, [F.BARBER, F.BARBER_SECTION, service, F.S1, by, phone])).rows[0].id;
}
const setStatus = (id, status) => db.query('update bookings set status = $2 where id = $1', [id, status]);
const save = (uid, args = {}) => as(db, uid, 'select save_package($1, $2, $3, $4, $5, $6, $7) as id',
  [args.business ?? F.BARBER, args.phone ?? '0500000044', args.name ?? 'Customer M', args.service ?? F.HAIRCUT, args.sessions ?? 4,
    args.expires ?? null, args.note ?? '']);
const used = async (id) => (await db.query('select sessions_used from packages where id = $1', [id])).rows[0].sessions_used;

test('only the owner records a package, with valid values', async () => {
  await expectCode(save(F.CUST_M), 'forbidden');
  await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S2]);
  await expectCode(save(F.STAFF_USER), 'forbidden');
  await expectCode(save(F.OWNER, { phone: '123' }), 'invalid_phone');
  await expectCode(save(F.OWNER, { service: F.MASSAGE_M }), 'invalid');
  await expectCode(save(F.OWNER, { sessions: 0 }), 'invalid');
  await expectCode(save(F.OWNER, { sessions: 51 }), 'invalid');
  await expectCode(save(F.OWNER, { expires: '2020-01-01' }), 'invalid');
  await expectCode(save(F.OWNER, { note: 'x'.repeat(201) }), 'too_long');
  const id = (await save(F.OWNER)).rows[0].id;
  const rows = (await as(db, F.OWNER, 'select * from business_packages($1)', [F.BARBER])).rows;
  assert.ok(rows.some((r) => r.package_id === id && r.phone === '+966500000044' && r.sessions_left === 4 && r.service_name_ar === 'Haircut'));
  // Only the owner sees clients' names and numbers (spec decision 10); linked staff do not.
  await expectCode(as(db, F.STAFF_USER, 'select * from business_packages($1)', [F.BARBER]), 'forbidden');
  await expectCode(as(db, F.CUST_M, 'select * from business_packages($1)', [F.BARBER]), 'forbidden');
  await db.query('update staff set profile_id = null where id = $1', [F.S2]);
  await db.query('delete from packages');
});

test('completing a visit uses one session; correcting it gives it back; completing again uses it again', async () => {
  const pkg = (await save(F.OWNER)).rows[0].id;
  const v = await visit();
  await setStatus(v, 'completed');
  assert.equal(await used(pkg), 1);
  await setStatus(v, 'no_show');
  assert.equal(await used(pkg), 0);
  await setStatus(v, 'completed');
  assert.equal(await used(pkg), 1);
  await setStatus(v, 'completed'); // no change, no second use
  assert.equal(await used(pkg), 1);
  await db.exec('delete from package_uses; delete from packages');
});

test('nothing is used for another service, another number, an expired, closed or used-up package', async () => {
  const pkg = (await save(F.OWNER, { sessions: 1, expires: null })).rows[0].id;
  await setStatus(await visit({ service: BEARD }), 'completed');
  await setStatus(await visit({ phone: '+966500000099' }), 'completed');
  assert.equal(await used(pkg), 0);
  await setStatus(await visit(), 'completed');
  assert.equal(await used(pkg), 1);
  await setStatus(await visit(), 'completed'); // used up
  assert.equal(await used(pkg), 1);

  const expiring = (await save(F.OWNER, { sessions: 4, expires: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) })).rows[0].id;
  await db.query(`update packages set expires_on = (now() at time zone 'Asia/Riyadh')::date - 1 where id = $1`, [expiring]);
  await setStatus(await visit(), 'completed'); // a visit after the expiry day
  assert.equal(await used(expiring), 0);

  const closed = (await save(F.OWNER)).rows[0].id;
  await as(db, F.OWNER, 'select close_package($1)', [closed]);
  await expectCode(as(db, F.STAFF_USER, 'select close_package($1)', [closed]), 'forbidden');
  await setStatus(await visit(), 'completed');
  assert.equal(await used(closed), 0);
  await db.exec('delete from package_uses; delete from packages');
});

test('with two open packages for the service, the oldest is used first', async () => {
  const first = (await save(F.OWNER, { sessions: 2 })).rows[0].id;
  await db.query(`update packages set created_at = now() - interval '10 days' where id = $1`, [first]);
  const second = (await save(F.OWNER, { sessions: 2 })).rows[0].id;
  await setStatus(await visit(), 'completed');
  assert.equal(await used(first), 1);
  assert.equal(await used(second), 0);
  await db.exec('delete from package_uses; delete from packages');
});

test('a customer sees their own open packages only; deleting the account removes their name and number', async () => {
  const mine = (await save(F.OWNER)).rows[0].id;
  await save(F.OWNER, { phone: '0500000099', name: 'Other' });
  const rows = (await as(db, F.CUST_M, 'select * from my_packages()')).rows;
  assert.deepEqual(rows.map((r) => r.package_id), [mine]);
  assert.equal(rows[0].business_name_ar, 'Barber');
  assert.equal(rows[0].sessions_left, 4);
  await expectVisitorRefused(as(db, null, 'select * from my_packages()'));
  for (const uid of [null, F.CUST_M, F.OWNER]) await assert.rejects(as(db, uid, 'select * from packages'), /permission denied/);
  await as(db, F.CUST_M, 'select delete_my_account()');
  assert.deepEqual((await db.query('select phone, person_name from packages where id = $1', [mine])).rows[0], { phone: null, person_name: 'عميل محذوف' });
});

test('a visit from before the package was sold uses nothing', async () => {
  const pkg = (await save(F.OWNER)).rows[0].id;
  await setStatus(await visit({ daysAgo: 6, by: F.CUST_F }), 'completed'); // booked for the same number
  assert.equal(await used(pkg), 0);
  await db.exec('delete from package_uses; delete from packages');
});

test('a service with a package cannot be deleted (deactivate it instead)', async () => {
  const extra = (await db.query(`insert into services (business_id, section_id, name_ar, duration_min, price) values ($1, $2, 'Extra', 15, 20) returning id`,
    [F.BARBER, F.BARBER_SECTION])).rows[0].id;
  await save(F.OWNER, { service: extra });
  await expectCode(as(db, F.OWNER, 'delete from services where id = $1', [extra]), 'in_use');
  await db.exec('delete from package_uses; delete from packages');
});
