import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const rls = p => assert.rejects(p, e => /row-level security|permission denied/.test(e.message));
const addPhoto = (uid, biz, n) => as(db, uid, 'insert into business_photos (business_id, path) values ($1, $2) returning id',
  [biz, `business/${biz}/${n}.jpg`]);
const putObject = (uid, name) => as(db, uid, `insert into storage.objects (bucket_id, name) values ('photos', $1) returning id`, [name]);
const seeObject = async (uid, name) => (await as(db, uid, `select 1 from storage.objects where bucket_id = 'photos' and name = $1`, [name])).rows.length;

test('the photos bucket exists and is private', async () => {
  const r = await db.query(`select public from storage.buckets where id = 'photos'`);
  assert.deepEqual(r.rows, [{ public: false }]);
});

test('an owner may add six photos, not a seventh, and only for their own business', async () => {
  try {
    await rls(addPhoto(F.OWNER, F.SPA, 1));
    await rls(as(db, F.OWNER, 'insert into business_photos (business_id, path) values ($1, $2)', [F.BARBER, `business/${F.SPA}/x.jpg`]));
    for (let n = 1; n <= 6; n++) await addPhoto(F.OWNER, F.BARBER, n);
    await expectCode(addPhoto(F.OWNER, F.BARBER, 7), 'too_many_photos');
  } finally { await db.query('delete from business_photos'); }
});

test('anyone sees an approved business\'s photo list; a pending business\'s list is hidden', async () => {
  try {
    await addPhoto(F.OWNER, F.BARBER, 1);
    await db.query('insert into business_photos (business_id, path) values ($1, $2)', [F.PENDING_BIZ, `business/${F.PENDING_BIZ}/1.jpg`]);
    assert.equal((await as(db, null, 'select * from business_photos where business_id = $1', [F.BARBER])).rows.length, 1);
    assert.equal((await as(db, null, 'select * from business_photos where business_id = $1', [F.PENDING_BIZ])).rows.length, 0);
    assert.equal((await as(db, F.OWNER2, 'select * from business_photos where business_id = $1', [F.PENDING_BIZ])).rows.length, 1);
    await rls(as(db, F.OWNER2, 'delete from business_photos where business_id = $1 returning id', [F.BARBER]).then(r => { if (!r.rows.length) throw new Error('row-level security'); }));
  } finally { await db.query('delete from business_photos'); }
});

test('storage: owners write only under their own business or staff; anyone reads an approved business\'s photos', async () => {
  try {
    await putObject(F.OWNER, `business/${F.BARBER}/a.jpg`);
    await rls(putObject(F.OWNER, `business/${F.SPA}/a.jpg`));
    await rls(putObject(F.OWNER, `elsewhere/${F.BARBER}/a.jpg`));
    await rls(putObject(F.CUST_M, `business/${F.BARBER}/b.jpg`));
    await putObject(F.OWNER, `staff/${F.S1}/p.jpg`);
    await rls(putObject(F.OWNER, `staff/${F.TM}/p.jpg`));
    // since 0024 a business file is public only while a business_photos row points at it
    await db.query('insert into business_photos (business_id, path) values ($1, $2)', [F.BARBER, `business/${F.BARBER}/a.jpg`]);
    assert.equal(await seeObject(null, `business/${F.BARBER}/a.jpg`), 1);
    await db.query(`insert into storage.objects (bucket_id, name) values ('photos', $1)`, [`business/${F.PENDING_BIZ}/a.jpg`]);
    assert.equal(await seeObject(null, `business/${F.PENDING_BIZ}/a.jpg`), 0);
  } finally { await db.query('delete from business_photos'); await db.query('delete from storage.objects'); }
});

test('a staff photo is readable by customers only when it is that staff member\'s public photo', async () => {
  const path = `staff/${F.S1}/p.jpg`;
  try {
    await db.query(`insert into storage.objects (bucket_id, name) values ('photos', $1), ('photos', $2)`, [path, `staff/${F.S1}/other.jpg`]);
    await as(db, F.OWNER, 'update staff set photo_path = $2 where id = $1', [F.S1, path]);
    assert.equal(await seeObject(null, path), 0, 'not public yet');
    assert.equal(await seeObject(F.OWNER, path), 1, 'the owner sees it');
    await as(db, F.STAFF_USER, 'select answer_staff_invite($1, true)', [F.S1]);
    assert.equal(await seeObject(F.STAFF_USER, path), 1, 'the staff member sees it');
    await as(db, F.STAFF_USER, 'select set_my_photo_visible($1, true)', [F.S1]);
    assert.equal(await seeObject(null, path), 1, 'public once they agree');
    assert.equal(await seeObject(null, `staff/${F.S1}/other.jpg`), 0, 'only the current photo');
    await db.query('update businesses set hide_staff_photos = true where id = $1', [F.BARBER]);
    assert.equal(await seeObject(null, path), 0, 'hidden when the business hides all photos');
  } finally {
    await db.query('update businesses set hide_staff_photos = false where id = $1', [F.BARBER]);
    await db.query('update staff set profile_id = null, show_photo = false, photo_path = null where id = $1', [F.S1]);
    await db.query('delete from storage.objects');
  }
});

test('a staff photo path must be under that staff member', async () => {
  await expectCode(as(db, F.OWNER, 'update staff set photo_path = $2 where id = $1', [F.S1, `staff/${F.S2}/p.jpg`]), 'invalid');
  await expectCode(as(db, F.OWNER, 'update staff set photo_path = $2 where id = $1', [F.S1, `business/${F.BARBER}/p.jpg`]), 'invalid');
});
