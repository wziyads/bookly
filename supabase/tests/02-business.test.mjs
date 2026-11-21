import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const count = async (sql, p) => (await db.query(sql, p)).rows[0].n;

test('new business is always pending', async () => {
  const r = await as(db, F.OWNER,
    `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves, status)
     values ($1, 'barber', 'x', $2, '1010123456', 'men', 'approved') returning status, owner_id`,
    [F.OWNER2, F.BURAYDAH]);
  assert.equal(r.rows[0].status, 'pending');
  assert.equal(r.rows[0].owner_id, F.OWNER);
});

test('sections follow serves', async () => {
  const n = id => count('select count(*)::int n from sections where business_id = $1', [id]);
  assert.equal(await n(F.BARBER), 1);
  assert.equal(await n(F.SPA), 2);
  assert.equal(await n(F.SALON), 1);
  const g = (await db.query('select gender from sections where id = $1', [F.SALON_SECTION])).rows[0].gender;
  assert.equal(g, 'female');
});

test('owner cannot approve own business', async () => {
  await expectCode(as(db, F.OWNER2, `update businesses set status = 'approved' where id = $1`, [F.PENDING_BIZ]), 'forbidden');
});

test('owner cannot change serves', async () => {
  await expectCode(as(db, F.OWNER, `update businesses set serves = 'both' where id = $1`, [F.BARBER]), 'forbidden');
});

test('staff gender must match section', async () => {
  await expectCode(db.query(
    `insert into staff (business_id, section_id, name, gender) values ($1, $2, 'F', 'female')`,
    [F.BARBER, F.BARBER_SECTION]), 'gender_section');
});

test('service and staff from different sections cannot be linked', async () => {
  await expectCode(db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [F.TM, F.MASSAGE_F]), 'invalid');
});

test('staff phone is normalised', async () => {
  const r = await db.query('select phone from staff where id = $1', [F.S1]);
  assert.equal(r.rows[0].phone, '+966500000001');
});

test('is_business_owner', async () => {
  assert.equal((await as(db, F.OWNER, 'select is_business_owner($1) v', [F.BARBER])).rows[0].v, true);
  assert.equal((await as(db, F.OWNER2, 'select is_business_owner($1) v', [F.BARBER])).rows[0].v, false);
});

test('is_business_staff requires an active linked staff row', async () => {
  assert.equal((await as(db, F.STAFF_USER, 'select is_business_staff($1) v', [F.BARBER])).rows[0].v, false);
  await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
  assert.equal((await as(db, F.STAFF_USER, 'select is_business_staff($1) v', [F.BARBER])).rows[0].v, true);
  await db.query('update staff set active = false where id = $1', [F.S1]);
  assert.equal((await as(db, F.STAFF_USER, 'select is_business_staff($1) v', [F.BARBER])).rows[0].v, false);
  await db.query('update staff set active = true, profile_id = null where id = $1', [F.S1]);
});
