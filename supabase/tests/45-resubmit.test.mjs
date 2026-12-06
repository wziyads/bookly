import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 25 (0049): the owner of a rejected business sends it back for review (resubmit_business), and nothing else
// changes status by itself; admin_reviews names the reviewed service.
const db = await makeDb();
const F = await seedFixture(db);
const BIZ = F.PENDING_BIZ; // owned by OWNER2
const setStatus = (status, note = '') =>
  db.query(`update businesses set status = $2, status_note = $3, status_changed_at = null where id = $1`, [BIZ, status, note]);
const resubmit = (uid, id = BIZ) => as(db, uid, 'select resubmit_business($1)', [id]);
const row = async () => (await db.query('select status, status_note, status_changed_at from businesses where id = $1', [BIZ])).rows[0];
const kinds = async () => (await db.query('select kind from notifications order by created_at, id')).rows.map(r => r.kind);

test('only the owner of a rejected business resubmits it', async () => {
  const sec = (await db.query('select id from sections where business_id = $1 limit 1', [BIZ])).rows[0].id;
  await db.query(`insert into staff (business_id, section_id, name, gender, profile_id, show_photo) values ($1, $2, 'S', 'male', $3, false)`,
    [BIZ, sec, F.STAFF_USER]);
  await setStatus('rejected', 'ناقص');
  await expectCode(resubmit(F.STAFF_USER), 'forbidden');
  await expectCode(resubmit(F.CUST_M), 'forbidden');
  await expectCode(resubmit(F.OWNER), 'forbidden');
  await expectVisitorRefused(resubmit(null));
  assert.equal((await row()).status, 'rejected');
});

test('the owner resubmits: pending, earlier note kept, change time set, the admin told (Plan 30)', async () => {
  await setStatus('rejected', 'ناقص');
  const before = await kinds();
  await resubmit(F.OWNER2);
  const r = await row();
  assert.equal(r.status, 'pending');
  assert.equal(r.status_note, 'ناقص'); // Plan 26: the admin keeps the earlier reason
  assert.ok(r.status_changed_at);
  // Plan 30 (0053): one business_pending push to the fixture's one admin; 49 covers the rest
  assert.deepEqual((await kinds()).slice(before.length), ['business_pending']);
  await expectCode(resubmit(F.OWNER2), 'invalid');
});

test('an approved or suspended business cannot be resubmitted', async () => {
  for (const s of ['approved', 'suspended']) {
    await setStatus(s, s === 'suspended' ? 'x' : '');
    await expectCode(resubmit(F.OWNER2), 'invalid');
    assert.equal((await row()).status, s);
  }
});

test('a direct status update by the owner stays forbidden, and the bypass does not outlive resubmit_business', async () => {
  await setStatus('rejected', 'ناقص');
  await expectCode(as(db, F.OWNER2, `update businesses set status = 'pending' where id = $1`, [BIZ]), 'forbidden');
  await expectCode(as(db, F.OWNER2, `update businesses set status = 'pending', status_note = '' where id = $1`, [BIZ]), 'forbidden');
  await resubmit(F.OWNER2);
  await setStatus('rejected', 'ناقص');
  await expectCode(as(db, F.OWNER2, `update businesses set status = 'pending', status_note = '' where id = $1`, [BIZ]), 'forbidden');
});

test('while rejected the owner still edits the name and the CR number', async () => {
  await setStatus('rejected', 'ناقص');
  await as(db, F.OWNER2, `update businesses set name_ar = 'اسم جديد', cr_number = '٢٠٢٠٢٠٢٠٢٠' where id = $1`, [BIZ]);
  const r = (await db.query('select name_ar, cr_number from businesses where id = $1', [BIZ])).rows[0];
  assert.deepEqual(r, { name_ar: 'اسم جديد', cr_number: '2020202020' });
});

test('the name and CR lock once approved and stay locked while suspended', async () => {
  for (const s of ['approved', 'suspended']) {
    await setStatus(s, s === 'suspended' ? 'x' : '');
    await expectCode(as(db, F.OWNER2, `update businesses set name_ar = 'اسم آخر' where id = $1`, [BIZ]), 'forbidden');
    await expectCode(as(db, F.OWNER2, `update businesses set cr_number = '3030303030' where id = $1`, [BIZ]), 'forbidden');
  }
});

test('admin_reviews names the service; there is one admin_reviews', async () => {
  const start = `now() - interval '2 days'`;
  const b = (await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
       source, starts_at, ends_at, busy_until, price, status)
     values ($1, $2, $3, $4, $5, true, 'Customer', '+966500000044', 'male', 'app', ${start}, ${start} + interval '30 minutes', ${start} + interval '30 minutes', 40, 'completed')
     returning id`, [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, F.CUST_M])).rows[0].id;
  await db.query(`insert into reviews (booking_id, business_id, author_id, rating, body) values ($1, $2, $3, 5, 'ok')`, [b, F.BARBER, F.CUST_M]);
  const r = (await as(db, F.ADMIN, 'select * from admin_reviews()')).rows.find(x => x.body === 'ok');
  assert.equal(r.service_name_ar, 'Haircut');
  assert.ok('service_name_en' in r);
  assert.equal((await db.query(`select count(*)::int n from pg_proc where proname = 'admin_reviews'`)).rows[0].n, 1);
  await expectCode(as(db, F.CUST_M, 'select * from admin_reviews()'), 'forbidden');
});
