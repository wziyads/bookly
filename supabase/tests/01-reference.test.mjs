import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const U = '00000000-0000-0000-0000-0000000000aa';

test('btree_gist works', async () => {
  await db.exec(`create table _g (a uuid, r tstzrange, exclude using gist (a with =, r with &&))`);
});

test('seeds', async () => {
  assert.equal((await db.query('select count(*)::int n from cities')).rows[0].n, 3);
  assert.equal((await db.query('select count(*)::int n from categories')).rows[0].n, 3);
});

test('profile is created with a normalised phone', async () => {
  await db.query(`insert into auth.users (id, phone) values ($1, '0500000001')`, [U]);
  const r = await db.query('select phone from profiles where id = $1', [U]);
  assert.equal(r.rows[0].phone, '+966500000001');
});

test('normalize_phone', async () => {
  for (const p of ['0500000001', '500000001', '966500000001', '+966 50 000 0001']) {
    const r = await db.query('select normalize_phone($1) p', [p]);
    assert.equal(r.rows[0].p, '+966500000001', p);
  }
  assert.equal((await db.query(`select normalize_phone(' abc ') p`)).rows[0].p, 'abc');
});

test('user cannot make themselves admin', async () => {
  await expectCode(as(db, U, 'update profiles set is_admin = true where id = $1', [U]), 'forbidden');
});

test('user cannot change own phone', async () => {
  await expectCode(as(db, U, `update profiles set phone = '+966500000009' where id = $1`, [U]), 'forbidden');
});

test('user can set own gender and locale', async () => {
  await as(db, U, `update profiles set gender = 'female', locale = 'en' where id = $1`, [U]);
  const r = await db.query('select gender, locale from profiles where id = $1', [U]);
  assert.deepEqual(r.rows[0], { gender: 'female', locale: 'en' });
});

test('seedFixture runs', async () => {
  const ids = await seedFixture(db);
  assert.equal((await db.query('select count(*)::int n from prayer_times')).rows[0].n, 2);
  assert.equal((await db.query('select is_admin from profiles where id=$1', [ids.ADMIN])).rows[0].is_admin, true);
});
