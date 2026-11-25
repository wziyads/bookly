import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const n = async (uid, sql, p = []) => (await as(db, uid, sql, p)).rows.length;
const book = async (uid, start, staff) =>
  (await as(db, uid, 'select create_booking($1,$2,$3) as id', [F.HAIRCUT, ry(start), staff])).rows[0].id;
const clear = () => db.query('delete from bookings');
const rejectsRls = (p) => assert.rejects(p, e => /row-level security/.test(e.message));
// since 0013 a role without the table privilege is stopped before RLS is consulted
const denied = (p) => assert.rejects(p, e => /permission denied/.test(e.message));

test('direct booking insert is blocked', async () => {
  const sql = `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, person_name,
      person_gender, starts_at, ends_at, busy_until, price)
    values ($1,$2,$3,$4,$5,'x','male',$6,$7,$7,1)`;
  const p = [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1];
  await denied(as(db, F.CUST_M, sql, [...p, F.CUST_M, ry('2030-01-06 09:00'), ry('2030-01-06 09:30')]));
  await denied(as(db, F.OWNER, sql, [...p, F.OWNER, ry('2030-01-06 09:00'), ry('2030-01-06 09:30')]));
  assert.equal((await db.query('select count(*)::int n from bookings')).rows[0].n, 0);
});

test('bookings cannot be updated or deleted directly', async () => {
  try {
    const id = await book(F.CUST_M, '2030-01-06 16:00', F.S1);
    for (const uid of [F.CUST_M, F.OWNER]) {
      await denied(as(db, uid, `update bookings set status = 'completed' where id = $1`, [id]));
      await denied(as(db, uid, 'delete from bookings where id = $1', [id]));
    }
    assert.equal((await db.query('select status from bookings where id = $1', [id])).rows[0].status, 'confirmed');
  } finally { await clear(); }
});

test('customer sees only own bookings; owner sees all; other owner none', async () => {
  try {
    await book(F.CUST_M, '2030-01-06 16:00', F.S1);
    await book(F.CUST_M, '2030-01-06 17:00', F.S2);
    // create_booking always sets booked_by to the caller, so rewrite it as superuser to get a second customer
    await db.query(`update bookings set booked_by = $1 where starts_at = $2`, [F.CUST_F, ry('2030-01-06 17:00')]);
    assert.equal(await n(F.CUST_M, 'select * from bookings'), 1);
    assert.equal(await n(F.CUST_F, 'select * from bookings'), 1);
    assert.equal(await n(F.CUST_NOGENDER, 'select * from bookings'), 0);
    assert.equal(await n(F.OWNER, 'select * from bookings'), 2);
    assert.equal(await n(F.OWNER2, 'select * from bookings'), 0);
    assert.equal(await n(F.ADMIN, 'select * from bookings'), 2);
    await denied(as(db, null, 'select * from bookings'));
  } finally { await clear(); }
});

test('pending business is invisible to the public and visible to its owner', async () => {
  await db.query(`insert into services (business_id, section_id, name_ar, duration_min, price)
    select business_id, id, 'p', 30, 10 from sections where business_id = $1`, [F.PENDING_BIZ]);
  const biz = 'select id from businesses where id = $1'; // status_note is not selectable by clients (0054)
  const svc = 'select * from services where business_id = $1';
  const sec = 'select * from sections where business_id = $1';
  for (const uid of [null, F.CUST_M, F.OWNER]) {
    assert.equal(await n(uid, biz, [F.PENDING_BIZ]), 0);
    assert.equal(await n(uid, svc, [F.PENDING_BIZ]), 0);
    assert.equal(await n(uid, sec, [F.PENDING_BIZ]), 0);
  }
  assert.equal(await n(F.OWNER2, biz, [F.PENDING_BIZ]), 1);
  assert.equal(await n(F.OWNER2, svc, [F.PENDING_BIZ]), 1);
  assert.equal(await n(F.ADMIN, biz, [F.PENDING_BIZ]), 1);
  assert.equal(await n(null, biz, [F.BARBER]), 1);
  assert.equal(await n(null, svc, [F.BARBER]), 1);
  await db.query('delete from services where business_id = $1', [F.PENDING_BIZ]);
});

test('approved schedule data is public; time_off is not', async () => {
  assert.ok(await n(null, 'select * from shifts') > 0);
  assert.ok(await n(null, 'select * from staff_services') > 0);
  await db.query(`insert into time_off (business_id, starts_at, ends_at) values ($1,$2,$3)`,
    [F.BARBER, ry('2030-01-07 00:00'), ry('2030-01-08 00:00')]);
  await denied(as(db, null, 'select * from time_off'));
  assert.equal(await n(F.CUST_M, 'select * from time_off'), 0);
  assert.equal(await n(F.OWNER2, 'select * from time_off'), 0);
  assert.equal(await n(F.OWNER, 'select * from time_off'), 1);
  assert.equal(await n(F.ADMIN, 'select * from time_off'), 1);
  await db.query('delete from time_off');
});

test('staff table is not public; staff_public has no phone', async () => {
  assert.equal(await n(F.CUST_M, 'select * from staff'), 0);
  await denied(as(db, null, 'select * from staff'));
  assert.equal(await n(F.OWNER2, 'select * from staff where business_id = $1', [F.BARBER]), 0);
  assert.equal(await n(F.OWNER, 'select * from staff where business_id = $1', [F.BARBER]), 2);
  const r = await as(db, null, 'select * from staff_public where id = $1', [F.S1]);
  assert.equal(r.rows.length, 1);
  assert.deepEqual(r.fields.map(f => f.name).sort(),
    ['business_id', 'gender', 'id', 'name', 'photo_path', 'section_id', 'title']);
  await assert.rejects(as(db, null, 'select phone from staff_public'));
  await assert.rejects(as(db, null, 'select profile_id from staff_public'));
  await rejectsOrZero(as(db, F.CUST_M, `insert into staff_public (id) values (gen_random_uuid())`));
});
async function rejectsOrZero(p) {
  try { const r = await p; assert.equal(r.affectedRows ?? 0, 0); }
  catch (e) { if (e.code === 'ERR_ASSERTION') throw e; assert.match(e.message, /row-level security|permission denied|cannot insert|not insertable/); }
}

test('staff_public excludes inactive staff and unapproved businesses', async () => {
  await db.query('update staff set active = false where id = $1', [F.S2]);
  assert.equal(await n(null, 'select * from staff_public where id = $1', [F.S2]), 0);
  await db.query('update staff set active = true where id = $1', [F.S2]);
  await db.query(`insert into staff (business_id, section_id, name, gender)
    select business_id, id, 'P', 'male' from sections where business_id = $1`, [F.PENDING_BIZ]);
  assert.equal(await n(null, 'select * from staff_public where business_id = $1', [F.PENDING_BIZ]), 0);
  await db.query('delete from staff where business_id = $1', [F.PENDING_BIZ]);
});

test('hidden photo stays hidden', async () => {
  const photo = async () => (await as(db, null, 'select photo_path from staff_public where id = $1', [F.ARTIST])).rows[0].photo_path;
  const path = `staff/${F.ARTIST}/a.jpg`; // since 0023 a photo path must sit under its staff member
  await db.query('update staff set photo_path = $2 where id = $1', [F.ARTIST, path]);
  assert.equal(await photo(), null);
  await db.query('update staff set show_photo = true where id = $1', [F.ARTIST]);
  assert.equal(await photo(), path);
  await db.query('update businesses set hide_staff_photos = true where id = $1', [F.SALON]);
  assert.equal(await photo(), null);
  await db.query('update businesses set hide_staff_photos = false where id = $1', [F.SALON]);
  await db.query('update staff set show_photo = false, photo_path = null where id = $1', [F.ARTIST]);
});

test('link is by verified phone only', async () => {
  assert.equal(await n(F.CUST_M, 'select * from my_staff_invites()'), 0);
  await db.query(`update profiles set phone = '+966555555555' where id = $1`, [F.CUST_F]);
  assert.equal(await n(F.CUST_F, 'select * from my_staff_invites()'), 0);
  await expectCode(as(db, F.CUST_M, 'select answer_staff_invite($1, true)', [F.S1]), 'not_found');
  await expectCode(as(db, null, 'select * from my_staff_invites()'), 'auth_required');
  // a user cannot edit their own phone to match
  await expectCode(as(db, F.CUST_M, `update profiles set phone = '+966500000001' where id = $1`, [F.CUST_M]), 'forbidden');
  assert.equal((await db.query('select profile_id from staff where id = $1', [F.S1])).rows[0].profile_id, null);
});

test('phone privacy: staff see client phone only on their own bookings', async () => {
  try {
    await as(db, F.STAFF_USER, 'select answer_staff_invite($1, true)', [F.S1]);
    assert.equal((await db.query('select profile_id from staff where id = $1', [F.S1])).rows[0].profile_id, F.STAFF_USER);
    await expectCode(as(db, F.STAFF_USER, 'select answer_staff_invite($1, true)', [F.S1]), 'not_found');
    const b1 = await book(F.CUST_M, '2030-01-06 16:00', F.S1);
    const b2 = await book(F.CUST_M, '2030-01-06 17:00', F.S2);
    await db.query(`update bookings set person_phone = '+966511111111', notes = 'secret', person_name = 'Ali Hassan'`);
    const q = uid => as(db, uid,
      'select * from business_bookings($1,$2,$3)', [F.BARBER, ry('2030-01-06 00:00'), ry('2030-01-07 00:00')]);
    const staffRows = (await q(F.STAFF_USER)).rows;
    assert.equal(staffRows.length, 2);
    const s2 = staffRows.find(r => r.id === b2), s1 = staffRows.find(r => r.id === b1);
    assert.equal(s2.person_first_name, 'Ali');
    assert.equal(s2.person_name, null);
    assert.equal(s2.person_phone, null);
    assert.equal(s2.notes, null);
    assert.equal(s1.person_name, 'Ali Hassan');
    assert.equal(s1.person_phone, '+966511111111');
    assert.equal(s1.notes, 'secret');
    const ownerRows = (await q(F.OWNER)).rows;
    assert.equal(ownerRows.length, 2);
    for (const r of ownerRows) { assert.equal(r.person_phone, '+966511111111'); assert.equal(r.person_first_name, 'Ali'); }
    // direct table access by linked staff: only the assigned booking
    assert.deepEqual((await as(db, F.STAFF_USER, 'select id from bookings')).rows.map(r => r.id), [b1]);
    // linked staff see their own staff row only, but business time_off
    assert.equal(await n(F.STAFF_USER, 'select * from staff'), 1);
    // deactivated staff lose booking access
    await db.query('update staff set active = false where id = $1', [F.S1]);
    assert.equal(await n(F.STAFF_USER, 'select * from bookings'), 0);
    await expectCode(q(F.STAFF_USER), 'forbidden');
  } finally {
    await db.query('update staff set active = true, profile_id = null where id = $1', [F.S1]);
    await clear();
  }
});

test('outsider cannot read the calendar', async () => {
  const q = uid => as(db, uid, 'select * from business_bookings($1,$2,$3)',
    [F.BARBER, ry('2030-01-06 00:00'), ry('2030-01-07 00:00')]);
  await expectCode(q(F.CUST_M), 'forbidden');
  await expectCode(q(F.OWNER2), 'forbidden');
  await expectCode(q(F.ADMIN), 'forbidden');
  await expectCode(q(null), 'auth_required');
  // staff of another business
  await expectCode(as(db, F.STAFF_USER, 'select * from business_bookings($1,$2,$3)',
    [F.SPA, ry('2030-01-06 00:00'), ry('2030-01-07 00:00')]), 'forbidden');
});

test('only admin approves', async () => {
  await expectCode(as(db, F.OWNER2, `select admin_set_business_status($1,'approved')`, [F.PENDING_BIZ]), 'forbidden');
  await expectCode(as(db, F.OWNER, `select admin_set_business_status($1,'approved')`, [F.PENDING_BIZ]), 'forbidden');
  await expectCode(as(db, null, `select admin_set_business_status($1,'approved')`, [F.PENDING_BIZ]), 'auth_required');
  assert.equal(await n(null, 'select id from businesses where id = $1', [F.PENDING_BIZ]), 0);
  await as(db, F.ADMIN, `select admin_set_business_status($1,'approved')`, [F.PENDING_BIZ]);
  assert.equal(await n(null, 'select id from businesses where id = $1', [F.PENDING_BIZ]), 1);
  await expectCode(as(db, F.ADMIN, `select admin_set_business_status($1,'approved')`,
    ['00000000-0000-0000-0000-00000000dead']), 'not_found');
  await db.query(`update businesses set status = 'pending' where id = $1`, [F.PENDING_BIZ]);
});

test('owner edits only their own business', async () => {
  const u = await as(db, F.OWNER, `update services set price = 1 where id = $1`, [F.MASSAGE_M]);
  assert.equal(u.affectedRows, 0);
  const d = await as(db, F.OWNER, `delete from services where id = $1`, [F.MASSAGE_M]);
  assert.equal(d.affectedRows, 0);
  const b = await as(db, F.OWNER, `update businesses set name_ar = 'z' where id = $1`, [F.SPA]);
  assert.equal(b.affectedRows, 0);
  const own = await as(db, F.OWNER, `update services set price = 41 where id = $1`, [F.HAIRCUT]);
  assert.equal(own.affectedRows, 1);
  await db.query('update services set price = 40 where id = $1', [F.HAIRCUT]);
});

test('owner cannot write rows into another business via child tables', async () => {
  await rejectsRls(as(db, F.OWNER, `insert into staff (business_id, section_id, name, gender) values ($1,$2,'x','male')`, [F.SPA, F.SPA_M]));
  await rejectsRls(as(db, F.OWNER, `insert into rooms (business_id, section_id, name) values ($1,$2,'x')`, [F.SPA, F.SPA_M]));
  await rejectsRls(as(db, F.OWNER, `insert into services (business_id, section_id, name_ar, duration_min, price) values ($1,$2,'x',30,1)`, [F.SPA, F.SPA_M]));
  await rejectsRls(as(db, F.OWNER, `insert into shifts (staff_id, weekday, start_time, end_time) values ($1,1,'09:00','10:00')`, [F.TM]));
  await rejectsRls(as(db, F.OWNER, `insert into shift_overrides (staff_id, day, start_time, end_time) values ($1,'2030-01-06','09:00','10:00')`, [F.TM]));
  await rejectsRls(as(db, F.OWNER, `insert into time_off (business_id, starts_at, ends_at) values ($1,$2,$3)`, [F.SPA, ry('2030-01-06 00:00'), ry('2030-01-07 00:00')]));
  // the BEFORE trigger (invoker) cannot see TM, so APP:invalid fires ahead of the RLS check; either blocks it
  await assert.rejects(as(db, F.OWNER, `insert into staff_services (staff_id, service_id) values ($1,$2)`, [F.TM, F.MASSAGE_M]),
    e => /row-level security|APP:invalid/.test(e.message));
  await denied(as(db, F.OWNER, `insert into sections (business_id, gender) values ($1,'male')`, [F.BARBER]));
  assert.equal((await as(db, F.OWNER, `update shifts set end_time = '10:00' where staff_id = $1`, [F.TM])).affectedRows, 0);
  assert.equal((await as(db, F.OWNER, `delete from shifts where staff_id = $1`, [F.TM])).affectedRows, 0);
  // moving an own row into someone else's business is also refused
  await expectCode(as(db, F.OWNER, `update services set business_id = $2, section_id = $3 where id = $1`, [F.HAIRCUT, F.SPA, F.SPA_M]), 'forbidden');
  // an owner can write shifts for their own staff
  await as(db, F.OWNER, `insert into shifts (staff_id, weekday, start_time, end_time) values ($1,2,'09:00','10:00')`, [F.S1]);
  await db.query(`delete from shifts where weekday = 2`);
});

test('pending owner can add staff and link a service', async () => {
  const sec = (await db.query('select id from sections where business_id = $1', [F.PENDING_BIZ])).rows[0].id;
  const sv = (await as(db, F.OWNER2, `insert into services (business_id, section_id, name_ar, duration_min, price)
    values ($1,$2,'cut',30,10) returning id`, [F.PENDING_BIZ, sec])).rows[0].id;
  const st = (await as(db, F.OWNER2, `insert into staff (business_id, section_id, name, gender)
    values ($1,$2,'New','male') returning id`, [F.PENDING_BIZ, sec])).rows[0].id;
  await as(db, F.OWNER2, 'insert into staff_services (staff_id, service_id) values ($1,$2)', [st, sv]);
  await as(db, F.OWNER2, `insert into shifts (staff_id, weekday, start_time, end_time) values ($1,1,'09:00','17:00')`, [st]);
  // gender mismatch still caught under RLS
  await expectCode(as(db, F.OWNER2, `insert into staff (business_id, section_id, name, gender)
    values ($1,$2,'F','female')`, [F.PENDING_BIZ, sec]), 'gender_section');
  await db.query('delete from staff where id = $1', [st]);
  await db.query('delete from services where id = $1', [sv]);
});

test('business_id and section_id are immutable on staff, rooms, services', async () => {
  const f = (sql, p) => expectCode(as(db, F.OWNER2, sql, p), 'forbidden');
  await f('update staff set section_id = $2 where id = $1', [F.TM, F.SPA_F]);
  await f('update rooms set section_id = $2 where id = $1', [F.RM1, F.SPA_F]);
  await f('update services set section_id = $2 where id = $1', [F.MASSAGE_M, F.SPA_F]);
  await f('update staff set business_id = $2 where id = $1', [F.TM, F.SALON]);
  await f('update rooms set business_id = $2 where id = $1', [F.RM1, F.SALON]);
  assert.equal((await db.query('select section_id from staff where id = $1', [F.TM])).rows[0].section_id, F.SPA_M);
  // other columns remain editable; superuser sessions bypass the guard
  assert.equal((await as(db, F.OWNER2, `update staff set title = 't' where id = $1`, [F.TM])).affectedRows, 1);
  await db.query('update staff set section_id = $2 where id = $1', [F.TM, F.SPA_M]);
});

test('time_off staff must belong to the business', async () => {
  await expectCode(as(db, F.OWNER2, `insert into time_off (business_id, staff_id, starts_at, ends_at)
    values ($1,$2,$3,$4)`, [F.SALON, F.TM, ry('2030-01-06 00:00'), ry('2030-01-07 00:00')]), 'invalid');
  const r = await as(db, F.OWNER2, `insert into time_off (business_id, staff_id, starts_at, ends_at)
    values ($1,$2,$3,$4) returning id`, [F.SPA, F.TM, ry('2030-01-06 00:00'), ry('2030-01-07 00:00')]);
  await expectCode(as(db, F.OWNER2, `update time_off set staff_id = $2 where id = $1`, [r.rows[0].id, F.ARTIST]), 'invalid');
  await as(db, F.OWNER2, `update time_off set staff_id = null where id = $1`, [r.rows[0].id]);
  await expectCode(as(db, F.OWNER2, `update time_off set business_id = $2 where id = $1`, [r.rows[0].id, F.SALON]), 'forbidden');
  await db.query('delete from time_off');
});

test('reference data is public read, admin write only', async () => {
  for (const t of ['cities', 'categories', 'calendar_periods', 'prayer_times']) {
    assert.equal(await n(F.CUST_M, `select * from ${t}`), (await db.query(`select count(*)::int n from ${t}`)).rows[0].n);
  }
  assert.ok(await n(null, 'select * from categories') > 0);
  assert.equal(await n(null, 'select * from prayer_times'), 3);
  assert.ok(await n(null, 'select * from cities') > 0);
  await rejectsRls(as(db, F.OWNER, `insert into cities (slug, name_ar, name_en, lat, lng) values ('x','x','x',0,0)`));
  await denied(as(db, null, `insert into categories (slug, name_ar, name_en) values ('x','x','x')`));
  await rejectsRls(as(db, F.OWNER, `insert into calendar_periods (kind, starts_on, ends_on) values ('ramadan','2030-01-01','2030-01-02')`));
  assert.equal((await as(db, F.OWNER, `update cities set name_en = 'x'`)).affectedRows, 0);
  await as(db, F.ADMIN, `insert into cities (slug, name_ar, name_en, lat, lng) values ('x','x','x',0,0)`);
  await db.query(`delete from cities where slug = 'x'`);
});

test('customer cannot read another profile', async () => {
  assert.equal(await n(F.CUST_M, 'select * from profiles'), 1);
  assert.equal(await n(F.CUST_M, 'select * from profiles where id = $1', [F.CUST_F]), 0);
  await denied(as(db, null, 'select * from profiles'));
  assert.equal(await n(F.ADMIN, 'select * from profiles'), 7);
  assert.equal((await as(db, F.CUST_M, `update profiles set full_name = 'h' where id = $1`, [F.CUST_F])).affectedRows, 0);
  assert.equal((await as(db, F.CUST_M, `update profiles set full_name = 'mine' where id = $1`, [F.CUST_M])).affectedRows, 1);
});

test('internal helpers are not callable; client functions are', async () => {
  await denied(as(db, F.CUST_M, `select _slot_check($1,$2,now(),'male')`, [F.HAIRCUT, F.S1]));
  await denied(as(db, null, `select _slot_check($1,$2,now(),'male')`, [F.HAIRCUT, F.S1]));
  await denied(as(db, F.CUST_M, `select * from _free_room($1, now(), now())`, [F.SPA_M]));
  const r = await as(db, null, `select count(*)::int c from available_slots($1,'2030-01-06','male',$2)`, [F.HAIRCUT, F.S1]);
  assert.ok(r.rows[0].c > 0);
  // every _ function, enumerated from the catalog
  const fns = (await db.query(`select p.oid::regprocedure::text sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like '\\_%'`)).rows;
  assert.ok(fns.length >= 8);
  for (const { sig } of fns) for (const role of ['anon', 'authenticated', 'public']) {
    const ok = (await db.query(`select has_function_privilege($1, $2::regprocedure, 'execute') ok`,
      [role === 'public' ? 'public' : role, sig])).rows[0].ok;
    assert.equal(ok, false, `${role} can execute ${sig}`);
  }
  // client functions: anon may execute only to receive APP:auth_required (each checks auth.uid() first)
  const authOnly = ['create_booking', 'create_walk_in', 'set_booking_status', 'business_bookings',
    'admin_set_business_status', 'my_staff_invites', 'answer_staff_invite', 'leave_staff', 'set_my_photo_visible',
    'set_staff_shifts'];
  for (const name of authOnly) {
    const rows = (await db.query(`select p.oid::regprocedure::text sig from pg_proc p where p.proname = $1`, [name])).rows;
    assert.ok(rows.length >= 1, name);
    for (const { sig } of rows) {
      assert.equal((await db.query(`select has_function_privilege('anon', $1::regprocedure, 'execute') ok`, [sig])).rows[0].ok, true, `anon ${sig}`);
      assert.equal((await db.query(`select has_function_privilege('public', $1::regprocedure, 'execute') ok`, [sig])).rows[0].ok, false, `public ${sig}`);
      assert.equal((await db.query(`select has_function_privilege('authenticated', $1::regprocedure, 'execute') ok`, [sig])).rows[0].ok, true, `auth ${sig}`);
    }
  }
});

test('staff.profile_id: clients may only unlink; linking only via answer_staff_invite', async () => {
  const sql = 'update staff set profile_id = $2 where id = $1';
  await expectCode(as(db, F.OWNER, sql, [F.S2, F.CUST_M]), 'forbidden');
  await expectCode(as(db, F.OWNER, sql, [F.S2, F.OWNER]), 'forbidden');
  await expectCode(as(db, F.OWNER, `insert into staff (business_id, section_id, name, gender, profile_id)
    values ($1,$2,'x','male',$3)`, [F.BARBER, F.BARBER_SECTION, F.CUST_M]), 'forbidden');
  assert.equal((await as(db, F.CUST_M, sql, [F.S2, F.CUST_M])).affectedRows, 0);
  assert.equal((await db.query('select profile_id from staff where id = $1', [F.S2])).rows[0].profile_id, null);
  await db.query('update staff set profile_id = null where id = $1', [F.S1]);
  await as(db, F.STAFF_USER, 'select answer_staff_invite($1, true)', [F.S1]);
  assert.equal((await as(db, F.OWNER, sql, [F.S1, null])).affectedRows, 1);
  assert.equal((await db.query('select profile_id from staff where id = $1', [F.S1])).rows[0].profile_id, null);
  await as(db, F.STAFF_USER, 'select answer_staff_invite($1, true)', [F.S1]);
  assert.equal(await n(F.OWNER, 'select * from staff where business_id = $1', [F.BARBER]), 2);
  assert.equal(await n(F.ADMIN, 'select * from staff where business_id = $1', [F.BARBER]), 2);
});

test('owner cannot take over a staff row by changing phone and profile_id together', async () => {
  await db.query(`update profiles set phone = '+966544444444' where id = $1`, [F.OWNER]);
  await expectCode(as(db, F.OWNER, `update staff set phone = '+966544444444', profile_id = $2 where id = $1`,
    [F.S2, F.OWNER]), 'forbidden');
  assert.equal((await db.query('select profile_id from staff where id = $1', [F.S2])).rows[0].profile_id, null);
  await db.query(`update profiles set phone = null where id = $1`, [F.OWNER]);
});

test('functions created later are not executable by clients by default', async () => {
  await db.exec('create function _later_fn() returns int language sql as $$ select 1 $$; create function later_fn() returns int language sql as $$ select 1 $$');
  for (const f of ['_later_fn()', 'later_fn()']) for (const role of ['anon', 'authenticated', 'public']) {
    assert.equal((await db.query(`select has_function_privilege($1, $2::regprocedure, 'execute') ok`, [role, f])).rows[0].ok, false, `${role} ${f}`);
  }
  await db.exec('drop function _later_fn(); drop function later_fn()');
});
