import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 38 (0059): an old staff photo or a deleted business photo is queued in storage_cleanup by the database, like
// pet photos (0037), so a failed best-effort removal by the app no longer leaves the folder full.
const db = await makeDb();
const F = await seedFixture(db);
const rows = async (sql, p = []) => (await db.query(sql, p)).rows;
const queued = async () => (await rows('select bucket, path from storage_cleanup order by path'));
const clear = () => db.query('delete from storage_cleanup');
const setPhoto = (staffId, path) => db.query('update staff set photo_path = $2 where id = $1', [staffId, path]);
const sp = (n, f) => `staff/${F.S1}/${f}`;

test('changing a staff photo queues the old path', async () => {
  await clear();
  await setPhoto(F.S1, sp(0, 'a.jpg'));
  assert.deepEqual(await queued(), [], 'a first photo queues nothing');
  await setPhoto(F.S1, sp(0, 'b.jpg'));
  assert.deepEqual(await queued(), [{ bucket: 'photos', path: sp(0, 'a.jpg') }]);
});

test('clearing a staff photo queues it', async () => {
  await clear();
  await setPhoto(F.S1, null);
  assert.deepEqual(await queued(), [{ bucket: 'photos', path: sp(0, 'b.jpg') }]);
});

test('the same path again, or an unrelated update, queues nothing', async () => {
  await clear();
  await setPhoto(F.S1, sp(0, 'c.jpg'));
  await clear();
  await setPhoto(F.S1, sp(0, 'c.jpg'));
  await db.query(`update staff set name = 'S1 renamed' where id = $1`, [F.S1]);
  assert.deepEqual(await queued(), []);
});

test('deleting a staff member with a photo queues it; without one, nothing', async () => {
  await clear();
  await db.query('delete from staff where id = $1', [F.S2]);
  assert.deepEqual(await queued(), [], 'S2 has no photo');
  await db.query('delete from staff where id = $1', [F.S1]);
  assert.deepEqual(await queued(), [{ bucket: 'photos', path: sp(0, 'c.jpg') }]);
});

test('deleting a business photo queues its path; a queue conflict is ignored', async () => {
  await clear();
  const p = `business/${F.BARBER}/x.jpg`;
  await db.query('insert into business_photos (business_id, path) values ($1, $2)', [F.BARBER, p]);
  assert.deepEqual(await queued(), []);
  await db.query(`insert into storage_cleanup (path) values ($1)`, [p]); // already queued
  await db.query('delete from business_photos where path = $1', [p]);
  assert.deepEqual(await queued(), [{ bucket: 'photos', path: p }]);
});

test('deleting a business queues its photos and staff photos', async () => {
  await clear();
  await db.query('insert into business_photos (business_id, path) values ($1, $2)', [F.SPA, `business/${F.SPA}/y.jpg`]);
  await setPhoto(F.TM, `staff/${F.TM}/t.jpg`);
  await db.query('delete from businesses where id = $1', [F.SPA]);
  assert.deepEqual((await queued()).map(r => r.path).sort(), [`business/${F.SPA}/y.jpg`, `staff/${F.TM}/t.jpg`].sort());
});

test('the trigger functions are not executable by clients', async () => {
  for (const fn of ['_queue_staff_photo()', '_queue_business_photo()']) {
    for (const role of ['public', 'anon', 'authenticated']) {
      assert.equal((await rows(`select has_function_privilege($1, $2::regprocedure, 'execute') ok`, [role, fn]))[0].ok, false, `${role} ${fn}`);
    }
    assert.equal((await rows(`select prosecdef, proconfig from pg_proc where oid = $1::regprocedure`, [fn]))[0].prosecdef, true);
  }
});
