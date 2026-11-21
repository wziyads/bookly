import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const s1 = async () => (await db.query('select profile_id, show_photo, photo_path, invite_declined_at from staff where id = $1', [F.S1])).rows[0];
const reset = () => db.query('update staff set profile_id = null, show_photo = false, photo_path = null, invite_declined_at = null where id = $1', [F.S1]);
const link = () => as(db, F.STAFF_USER, 'select answer_staff_invite($1, true)', [F.S1]);
const PATH = `staff/${F.S1}/p.jpg`;

test('leaving clears the photo and its public flag', async () => {
  try {
    await as(db, F.OWNER, 'update staff set photo_path = $2 where id = $1', [F.S1, PATH]);
    await link();
    await as(db, F.STAFF_USER, 'select set_my_photo_visible($1, true)', [F.S1]);
    await as(db, F.STAFF_USER, 'select leave_staff($1)', [F.S1]);
    const r = await s1();
    assert.equal(r.show_photo, false);
    assert.equal(r.photo_path, null);
  } finally { await reset(); }
});

test('an owner replacing a linked person\'s photo makes it private again', async () => {
  try {
    await as(db, F.OWNER, 'update staff set photo_path = $2 where id = $1', [F.S1, PATH]);
    await link();
    await as(db, F.STAFF_USER, 'select set_my_photo_visible($1, true)', [F.S1]);
    await as(db, F.OWNER, 'update staff set photo_path = $2 where id = $1', [F.S1, `staff/${F.S1}/other.jpg`]);
    assert.equal((await s1()).show_photo, false);
  } finally { await reset(); }
});

test('linking resets a flag the owner set before; unlinking clears the photo', async () => {
  try {
    await as(db, F.OWNER, 'update staff set photo_path = $2, show_photo = true where id = $1', [F.S1, PATH]);
    await link();
    assert.equal((await s1()).show_photo, false, 'the person decides after linking');
    await as(db, F.STAFF_USER, 'select set_my_photo_visible($1, true)', [F.S1]);
    await as(db, F.OWNER, 'update staff set profile_id = null where id = $1', [F.S1]);
    const r = await s1();
    assert.equal(r.show_photo, false);
    assert.equal(r.photo_path, null);
  } finally { await reset(); }
});

test('invites come only from approved businesses', async () => {
  const pending = (await db.query(`insert into staff (business_id, section_id, name, gender, phone)
    select $1, id, 'Ad text', 'male', '0500000001' from sections where business_id = $1 returning id`, [F.PENDING_BIZ])).rows[0].id;
  try {
    const ids = (await as(db, F.STAFF_USER, 'select staff_id from my_staff_invites()')).rows.map((r) => r.staff_id);
    assert.deepEqual(ids, [F.S1]);
    await expectCode(as(db, F.STAFF_USER, 'select answer_staff_invite($1, true)', [pending]), 'not_found');
  } finally { await db.query('delete from staff where id = $1', [pending]); }
});

test('an owner cannot clear a declined invite directly', async () => {
  try {
    await as(db, F.STAFF_USER, 'select answer_staff_invite($1, false)', [F.S1]);
    await as(db, F.OWNER, 'update staff set invite_declined_at = null where id = $1', [F.S1]);
    assert.notEqual((await s1()).invite_declined_at, null);
    assert.equal((await as(db, F.STAFF_USER, 'select * from my_staff_invites()')).rows.length, 0);
  } finally { await reset(); }
});

test('the photos bucket limits size and type', async () => {
  const r = (await db.query(`select file_size_limit, allowed_mime_types from storage.buckets where id = 'photos'`)).rows[0];
  assert.equal(Number(r.file_size_limit), 5 * 1024 * 1024);
  assert.deepEqual([...r.allowed_mime_types].sort(), ['image/jpeg', 'image/png', 'image/webp']);
});

test('a folder holds at most 12 files', async () => {
  try {
    for (let i = 1; i <= 12; i++) await as(db, F.OWNER, `insert into storage.objects (bucket_id, name) values ('photos', $1)`, [`business/${F.BARBER}/${i}.jpg`]);
    await assert.rejects(as(db, F.OWNER, `insert into storage.objects (bucket_id, name) values ('photos', $1)`, [`business/${F.BARBER}/13.jpg`]),
      (e) => /row-level security/.test(e.message));
  } finally { await db.query('delete from storage.objects'); }
});

test('a business photo is public only while a photo row points at it', async () => {
  const path = `business/${F.BARBER}/a.jpg`;
  const see = async (uid) => (await as(db, uid, `select 1 from storage.objects where name = $1`, [path])).rows.length;
  try {
    await db.query(`insert into storage.objects (bucket_id, name) values ('photos', $1)`, [path]);
    assert.equal(await see(null), 0);
    assert.equal(await see(F.OWNER), 1, 'the owner still sees their own files');
    await db.query('insert into business_photos (business_id, path) values ($1, $2)', [F.BARBER, path]);
    assert.equal(await see(null), 1);
  } finally {
    await db.query('delete from business_photos');
    await db.query('delete from storage.objects');
  }
});

test('a no-show frees the time for a walk-in, and cannot then be turned back into completed', async () => {
  const id = (await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, person_name, person_gender, source, starts_at, ends_at, busy_until, price, status)
     values ($1, $2, $3, $4, 'Late', 'male', 'app', now() - interval '10 minutes', now() + interval '20 minutes', now() + interval '20 minutes', 40, 'confirmed') returning id`,
    [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1])).rows[0].id;
  try {
    await as(db, F.OWNER, `select set_booking_status($1, 'no_show')`, [id]);
    await as(db, F.OWNER, 'select create_walk_in($1, $2, now(), $3)', [F.HAIRCUT, F.S1, 'Walker']);
    await expectCode(as(db, F.OWNER, `select set_booking_status($1, 'completed')`, [id]), 'staff_busy');
  } finally { await db.query('delete from bookings'); }
});
