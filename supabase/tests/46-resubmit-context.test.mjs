import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 26 (0050): a resubmission keeps the earlier reason for the admin; the guard's resubmit branch needs the note
// unchanged; the server checks the Arabic business name.
const db = await makeDb();
const F = await seedFixture(db);
const BIZ = F.PENDING_BIZ; // owned by OWNER2
const setStatus = (status, note = '') =>
  db.query(`update businesses set status = $2, status_note = $3, status_changed_at = null where id = $1`, [BIZ, status, note]);
const row = async () => (await db.query('select status, status_note, status_changed_at from businesses where id = $1', [BIZ])).rows[0];
const admin = (status, note = '') => as(db, F.ADMIN, 'select admin_set_business_status($1, $2, $3)', [BIZ, status, note]);

test('a resubmission is pending, keeps the earlier reason and has its change time set', async () => {
  await setStatus('rejected', 'ناقص');
  await as(db, F.OWNER2, 'select resubmit_business($1)', [BIZ]);
  const r = await row();
  assert.equal(r.status, 'pending');
  assert.equal(r.status_note, 'ناقص');
  assert.ok(r.status_changed_at);
});

test('a new rejection replaces the note; approval leaves no stale note', async () => {
  await admin('rejected', 'سبب جديد');
  assert.equal((await row()).status_note, 'سبب جديد');
  await as(db, F.OWNER2, 'select resubmit_business($1)', [BIZ]);
  assert.equal((await row()).status_note, 'سبب جديد');
  await admin('approved');
  const r = await row();
  assert.equal(r.status, 'approved');
  assert.equal(r.status_note, '');
});

test('the owner cannot change the status or the note directly, and cannot slip a new note into a resubmission (also with the setting forged)', async () => {
  await setStatus('rejected', 'ناقص');
  await expectCode(as(db, F.OWNER2, `update businesses set status = 'pending' where id = $1`, [BIZ]), 'forbidden');
  await expectCode(as(db, F.OWNER2, `update businesses set status_note = 'x' where id = $1`, [BIZ]), 'forbidden');
  await expectCode(as(db, F.OWNER2, `update businesses set status = 'pending', status_note = '' where id = $1`, [BIZ]), 'forbidden');
  await expectCode(as(db, F.OWNER2, `update businesses set status = 'pending', status_note = 'ناقص' where id = $1`, [BIZ]), 'forbidden');
  assert.equal((await row()).status, 'rejected');
  // The guard's note clause alone: with app.resubmit forged, a changed note is still refused; a plain status change passes.
  await db.exec(`select set_config('app.resubmit', '${BIZ}', false)`);
  try {
    await expectCode(as(db, F.OWNER2, `update businesses set status = 'pending', status_note = '' where id = $1`, [BIZ]), 'forbidden');
    assert.equal((await row()).status, 'rejected');
    await as(db, F.OWNER2, `update businesses set status = 'pending' where id = $1`, [BIZ]);
    const r = await row();
    assert.equal(r.status, 'pending');
    assert.equal(r.status_note, 'ناقص');
  } finally {
    await db.exec(`select set_config('app.resubmit', '', false)`);
    await setStatus('rejected', 'ناقص');
  }
});

const insert = (name) => db.query(
  `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves)
   select owner_id, category_slug, $1, city_id, cr_number, serves from businesses where id = $2 returning name_ar`, [name, BIZ]);

test('the Arabic name is required, at most 80 characters, and trimmed (insert and update)', async () => {
  await expectCode(insert('   '), 'name_required');
  await expectCode(insert('ا'.repeat(81)), 'too_long');
  assert.equal((await insert('  صالون  ')).rows[0].name_ar, 'صالون');
  assert.equal((await insert('ا'.repeat(80))).rows[0].name_ar.length, 80);
  for (const w of ['\t', '\n', '\u00A0', '\u3000', ' \t\n\u00A0\u3000 ']) await expectCode(insert(w), 'name_required');
  assert.equal((await insert(' \u00A0\u3000صالون\u3000\t ')).rows[0].name_ar, 'صالون');
  assert.equal((await insert('ا'.repeat(80) + '\u3000')).rows[0].name_ar.length, 80);
  await setStatus('rejected', 'ناقص');
  await expectCode(as(db, F.OWNER2, `update businesses set name_ar = '   ' where id = $1`, [BIZ]), 'name_required');
  await expectCode(as(db, F.OWNER2, `update businesses set name_ar = $2 where id = $1`, [BIZ, 'ا'.repeat(81)]), 'too_long');
  await expectCode(as(db, F.OWNER2, `update businesses set name_ar = $2 where id = $1`, [BIZ, '\u3000\u00A0\t']), 'name_required');
  await as(db, F.OWNER2, `update businesses set name_ar = '  صالون  ' where id = $1`, [BIZ]);
  assert.equal((await db.query('select name_ar from businesses where id = $1', [BIZ])).rows[0].name_ar, 'صالون');
  // no policy lets an admin update a business directly, so this runs as the service role: the same guard applies
  await expectCode(db.query(`update businesses set name_ar = '' where id = $1`, [BIZ]), 'name_required');
});
