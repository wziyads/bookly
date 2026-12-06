import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 28 (0052): approval pins the Arabic name, CR and vet licence the admin reviewed (details_changed when the row no
// longer matches them); no reviews of a business that is not approved.
const db = await makeDb();
const F = await seedFixture(db);
const NEW_OWNER = '00000000-0000-0000-0000-000000000048';
await db.query('insert into auth.users (id) values ($1)', [NEW_OWNER]);
await db.query(`update profiles set phone = '+966500000044' where id = $1`, [F.CUST_M]);
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];

// A pending registration of the new owner's (the guard makes it pending).
const signUp = async (cat, licence = null, serves = 'men', name = 'نشاط جديد', cr = '1010123456') => (await as(db, NEW_OWNER,
  `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves, vet_licence)
   values ($1, $2, $3, $4, $5, $6, $7) returning id`, [NEW_OWNER, cat, name, F.BURAYDAH, cr, serves, licence])).rows[0].id;
const edit = (id, set, params = []) => as(db, NEW_OWNER, `update businesses set ${set} where id = $1`, [id, ...params]);
const status = async id => (await one('select status::text s from businesses where id = $1', [id])).s;
// The app's call: the expected values the detail screen showed (null = not sent).
const decide = (id, st, note = '', seen = {}) => as(db, F.ADMIN,
  'select admin_set_business_status(p_business_id => $1, p_status => $2::business_status, p_note => $3, p_name_ar => $4, p_cr_number => $5, p_vet_licence => $6)',
  [id, st, note, seen.nameAr ?? null, seen.crNumber ?? null, seen.vetLicence ?? null]);

test('approve with the name, CR and licence the admin saw: approved', async () => {
  const id = await signUp('barber');
  await decide(id, 'approved', '', { nameAr: 'نشاط جديد', crNumber: '1010123456', vetLicence: '' });
  assert.equal(await status(id), 'approved');
  // a pet clinic with the licence shown
  const clinic = await signUp('pet_clinic', 'VET-48', 'both');
  await decide(clinic, 'approved', '', { nameAr: 'نشاط جديد', crNumber: '1010123456', vetLicence: 'VET-48' });
  assert.equal(await status(clinic), 'approved');
});

test('the owner changed the Arabic name while the admin was reviewing: details_changed, still pending', async () => {
  const id = await signUp('barber');
  await edit(id, `name_ar = 'اسم آخر'`);
  await expectCode(decide(id, 'approved', '', { nameAr: 'نشاط جديد', crNumber: '1010123456', vetLicence: '' }), 'details_changed');
  assert.equal(await status(id), 'pending');
  // the new details, once seen, approve
  await decide(id, 'approved', '', { nameAr: 'اسم آخر', crNumber: '1010123456', vetLicence: '' });
  assert.equal(await status(id), 'approved');
});

test('the owner changed the CR: details_changed, still pending (a value not sent is not compared)', async () => {
  const id = await signUp('barber');
  await edit(id, `cr_number = '1010999999'`);
  await expectCode(decide(id, 'approved', '', { nameAr: 'نشاط جديد', crNumber: '1010123456', vetLicence: '' }), 'details_changed');
  await expectCode(decide(id, 'approved', '', { crNumber: '1010123456' }), 'details_changed');
  assert.equal(await status(id), 'pending');
  await decide(id, 'approved', '', { nameAr: 'نشاط جديد' }); // the CR not sent: not compared
  assert.equal(await status(id), 'approved');
});

test('the vet licence: no licence shown and one set since, or a changed licence: details_changed, still pending', async () => {
  // A registration for everyone, shown with no licence ('' expected), then turned into a pet clinic with a licence.
  const spa = await signUp('spa', null, 'both');
  await edit(spa, `category_slug = 'pet_clinic', vet_licence = 'VET-5'`);
  await expectCode(decide(spa, 'approved', '', { nameAr: 'نشاط جديد', crNumber: '1010123456', vetLicence: '' }), 'details_changed');
  assert.equal(await status(spa), 'pending');
  // A pet clinic whose licence changed after the admin saw it.
  const clinic = await signUp('pet_clinic', 'VET-6', 'both');
  await edit(clinic, `vet_licence = 'VET-7'`);
  await expectCode(decide(clinic, 'approved', '', { nameAr: 'نشاط جديد', crNumber: '1010123456', vetLicence: 'VET-6' }), 'details_changed');
  assert.equal(await status(clinic), 'pending');
  await decide(clinic, 'approved', '', { nameAr: 'نشاط جديد', crNumber: '1010123456', vetLicence: 'VET-7' });
  assert.equal(await status(clinic), 'approved');
  // A pet clinic shown with its licence that has since become a spa with none (a null licence still differs).
  const former = await signUp('pet_clinic', 'VET-9', 'both');
  await edit(former, `category_slug = 'spa', vet_licence = null`);
  await expectCode(decide(former, 'approved', '', { vetLicence: 'VET-9' }), 'details_changed');
  assert.equal(await status(former), 'pending');
});

test('an old build sends no expected values: the named three-argument call still approves (and the two-argument one)', async () => {
  const id = await signUp('barber');
  await edit(id, `name_ar = 'اسم آخر'`);
  await as(db, F.ADMIN, 'select admin_set_business_status(p_business_id => $1, p_status => $2, p_note => $3)', [id, 'approved', '']);
  assert.equal(await status(id), 'approved');
  const two = await signUp('barber');
  await as(db, F.ADMIN, `select admin_set_business_status($1, 'approved')`, [two]);
  assert.equal(await status(two), 'approved');
});

test('a rejection or suspension with stale expected values still goes through (they are ignored there)', async () => {
  const id = await signUp('barber');
  await edit(id, `name_ar = 'اسم آخر', cr_number = '1010999999'`);
  await decide(id, 'rejected', 'السجل غير صحيح', { nameAr: 'نشاط جديد', crNumber: '1010123456', vetLicence: 'VET-1' });
  const r = await one('select status::text s, status_note from businesses where id = $1', [id]);
  assert.deepEqual(r, { s: 'rejected', status_note: 'السجل غير صحيح' });
  // approved, then suspended with stale values
  await decide(id, 'approved', '', { nameAr: 'اسم آخر', crNumber: '1010999999', vetLicence: '' });
  await decide(id, 'suspended', 'مخالفة', { nameAr: 'قديم', crNumber: '1010000001', vetLicence: 'X-1' });
  assert.equal(await status(id), 'suspended');
});

test('the other checks keep their order and codes', async () => {
  const id = await signUp('barber');
  // stale values: the admin check runs before the row is read and compared
  await expectCode(as(db, F.CUST_M, 'select admin_set_business_status($1, $2, $3, $4, $5, $6)',
    [id, 'approved', '', 'x', 'x', 'x']), 'forbidden');
  await expectVisitorRefused(as(db, null, 'select admin_set_business_status($1, $2, $3, $4, $5, $6)',
    [id, 'approved', '', 'x', 'x', 'x']));
  await expectCode(decide('00000000-0000-0000-0000-000000000999', 'approved', '', { nameAr: 'x' }), 'not_found');
  await expectCode(decide(id, 'pending', '', { nameAr: 'x' }), 'invalid');
  await expectCode(decide(id, 'rejected', '  ', { nameAr: 'x' }), 'note_required');
  await decide(id, 'approved', '', { nameAr: 'نشاط جديد' });
  await expectCode(decide(id, 'approved', '', { nameAr: 'x' }), 'invalid_transition');
});

test('one admin_set_business_status with six arguments; authenticated may execute, anon and public not (Plan 53)', async () => {
  const rows = (await db.query(
    `select p.oid::regprocedure::text sig, p.pronargs n, p.pronargdefaults d, p.proargnames names, p.prosecdef def, p.proconfig cfg
       from pg_proc p join pg_namespace s on s.oid = p.pronamespace
      where s.nspname = 'public' and p.proname = 'admin_set_business_status'`)).rows;
  assert.equal(rows.length, 1);
  const [f] = rows;
  assert.equal(f.n, 6);
  assert.equal(f.d, 4);
  assert.deepEqual(f.names, ['p_business_id', 'p_status', 'p_note', 'p_name_ar', 'p_cr_number', 'p_vet_licence']);
  assert.equal(f.sig, 'admin_set_business_status(uuid,business_status,text,text,text,text)');
  assert.equal(f.def, true);
  assert.deepEqual(f.cfg, ['search_path=public']);
  const can = async role => (await one(`select has_function_privilege($1, $2::regprocedure, 'execute') ok`, [role, f.sig])).ok;
  assert.equal(await can('public'), false);
  assert.equal(await can('anon'), false); // signed-in only (Plan 53)
  assert.equal(await can('authenticated'), true);
});

// ---------------------------------------------------------------- reviews
let n = 0;
async function book() {
  const start = `now() - interval '${2 + n++} days'`;
  return (await one(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
       source, starts_at, ends_at, busy_until, price, status)
     values ($1, $2, $3, $4, $5, true, 'Customer', '+966500000044', 'male', 'app', ${start}, ${start} + interval '30 minutes',
       ${start} + interval '30 minutes', 40, 'completed') returning id`,
    [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, F.CUST_M])).id;
}
const submit = booking => as(db, F.CUST_M, 'select submit_review($1, 5) as id', [booking]);
const listed = async booking => (await as(db, F.CUST_M, 'select my_reviewable_bookings() id')).rows.some(r => r.id === booking);

test('a completed booking at a suspended business cannot be reviewed; reinstated, it can', async () => {
  const b = await book();
  assert.equal(await listed(b), true);
  await as(db, F.ADMIN, `select admin_set_business_status($1, 'suspended', 'مخالفة')`, [F.BARBER]);
  try {
    assert.equal(await listed(b), false);
    await expectCode(submit(b), 'not_reviewable');
  } finally {
    await as(db, F.ADMIN, `select admin_set_business_status($1, 'approved')`, [F.BARBER]);
  }
  assert.equal(await listed(b), true);
  assert.ok((await submit(b)).rows[0].id);
  assert.equal(await listed(b), false);
  await expectCode(submit(b), 'already_reviewed');
});

test('a pending or rejected business is not reviewable either', async () => {
  const b = await book();
  for (const st of ['pending', 'rejected']) {
    await db.query('update businesses set status = $2 where id = $1', [F.BARBER, st]);
    try {
      assert.equal(await listed(b), false, st);
      await expectCode(submit(b), 'not_reviewable');
    } finally {
      await db.query(`update businesses set status = 'approved' where id = $1`, [F.BARBER]);
    }
  }
  assert.equal(await listed(b), true);
  assert.equal((await one('select count(*)::int c from reviews where booking_id = $1', [b])).c, 0);
});

test('a group booking at a suspended business: not listed, and no row of it reviewable; reinstated, listed once', async () => {
  const gid = (await one(`insert into booking_groups (business_id, booked_by, arrangement) values ($1, $2, 'together') returning id`,
    [F.BARBER, F.CUST_M])).id;
  const start = `now() - interval '${2 + n++} days'`;
  const rows = [];
  for (const [staff, name] of [[F.S1, 'Customer'], [F.S2, 'Guest']]) {
    rows.push((await one(
      `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
         source, starts_at, ends_at, busy_until, price, status, group_id)
       values ($1, $2, $3, $4, $5, $6, $7, '+966500000044', 'male', 'app', ${start}, ${start} + interval '30 minutes',
         ${start} + interval '30 minutes', 40, 'completed', $8) returning id`,
      [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, staff, F.CUST_M, name === 'Customer', name, gid])).id);
  }
  const inGroup = async () => (await as(db, F.CUST_M, 'select my_reviewable_bookings() id')).rows.filter(r => rows.includes(r.id));
  assert.equal((await inGroup()).length, 1);
  await as(db, F.ADMIN, `select admin_set_business_status($1, 'suspended', 'مخالفة')`, [F.BARBER]);
  try {
    assert.equal((await inGroup()).length, 0);
    for (const r of rows) await expectCode(submit(r), 'not_reviewable');
  } finally {
    await as(db, F.ADMIN, `select admin_set_business_status($1, 'approved')`, [F.BARBER]);
  }
  assert.equal((await inGroup()).length, 1);
  assert.equal((await one('select count(*)::int c from reviews r join bookings k on k.id = r.booking_id where k.group_id = $1', [gid])).c, 0);
});
