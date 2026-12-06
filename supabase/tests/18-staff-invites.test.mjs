import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const invites = async uid => (await as(db, uid, 'select * from my_staff_invites()')).rows;
const answer = (uid, staff, yes) => as(db, uid, 'select answer_staff_invite($1, $2)', [staff, yes]);
const linkOf = async staff => (await db.query('select profile_id from staff where id = $1', [staff])).rows[0].profile_id;
const reset = () => db.query(
  `update staff set profile_id = null, invite_declined_at = null, show_photo = false, active = true where id = $1`, [F.S1]);

test('a user with a verified phone sees the matching staff row and can accept it', async () => {
  try {
    const rows = await invites(F.STAFF_USER);
    assert.deepEqual(rows, [{ staff_id: F.S1, business_id: F.BARBER, business_name_ar: 'Barber', business_name_en: '', staff_name: 'S1' }]);
    await answer(F.STAFF_USER, F.S1, true);
    assert.equal(await linkOf(F.S1), F.STAFF_USER);
    assert.deepEqual(await invites(F.STAFF_USER), []);
  } finally { await reset(); }
});

test('an unverified phone gets no invites and cannot accept', async () => {
  await db.query('update auth.users set phone_confirmed_at = null where id = $1', [F.STAFF_USER]);
  try {
    assert.deepEqual(await invites(F.STAFF_USER), []);
    await expectCode(answer(F.STAFF_USER, F.S1, true), 'not_found');
    assert.equal(await linkOf(F.S1), null);
  } finally {
    await db.query('update auth.users set phone_confirmed_at = now() where id = $1', [F.STAFF_USER]);
  }
});

test('declining hides the invite until the owner changes the phone', async () => {
  try {
    await answer(F.STAFF_USER, F.S1, false);
    assert.deepEqual(await invites(F.STAFF_USER), []);
    assert.equal(await linkOf(F.S1), null);
    // saving the same number again (as typed by the owner) keeps it declined
    await as(db, F.OWNER, `update staff set phone = '0500000001' where id = $1`, [F.S1]);
    assert.deepEqual(await invites(F.STAFF_USER), []);
    await as(db, F.OWNER, `update staff set phone = '0500000009' where id = $1`, [F.S1]);
    await as(db, F.OWNER, `update staff set phone = '0500000001' where id = $1`, [F.S1]);
    assert.equal((await invites(F.STAFF_USER)).length, 1);
  } finally { await reset(); }
});

test('nobody else can accept, and inactive rows are not offered', async () => {
  try {
    await expectCode(answer(F.CUST_M, F.S1, true), 'not_found');
    await db.query('update staff set active = false where id = $1', [F.S1]);
    assert.deepEqual(await invites(F.STAFF_USER), []);
    await expectCode(answer(F.STAFF_USER, F.S1, true), 'not_found');
    await expectVisitorRefused(answer(null, F.S1, true));
    assert.equal(await linkOf(F.S1), null);
  } finally { await reset(); }
});

test('a linked staff member controls their own photo', async () => {
  try {
    await answer(F.STAFF_USER, F.S1, true);
    await as(db, F.STAFF_USER, 'select set_my_photo_visible($1, true)', [F.S1]);
    assert.equal((await db.query('select show_photo from staff where id = $1', [F.S1])).rows[0].show_photo, true);
    await expectCode(as(db, F.CUST_M, 'select set_my_photo_visible($1, false)', [F.S1]), 'not_found');
    await expectCode(as(db, F.OWNER, 'select set_my_photo_visible($1, false)', [F.S1]), 'not_found');
  } finally { await reset(); }
});

test('leaving unlinks and does not re-offer the same row', async () => {
  try {
    await answer(F.STAFF_USER, F.S1, true);
    await as(db, F.STAFF_USER, 'select leave_staff($1)', [F.S1]);
    assert.equal(await linkOf(F.S1), null);
    assert.deepEqual(await invites(F.STAFF_USER), []);
    await expectCode(as(db, F.STAFF_USER, 'select leave_staff($1)', [F.S1]), 'not_found');
  } finally { await reset(); }
});

test('link_staff_account is gone', async () => {
  assert.equal((await db.query(`select to_regprocedure('link_staff_account()') is null as gone`)).rows[0].gone, true);
});
