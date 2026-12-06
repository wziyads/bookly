import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const newBiz = (uid, extra = {}) => as(db, uid,
  `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves, phone)
   values ($1, $2, 'New', $3, $4, 'men', $5) returning id, cr_number, phone, status`,
  [uid, extra.cat ?? 'barber', F.BURAYDAH, extra.cr ?? '1010123456', extra.phone ?? null]);
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const shifts = (uid, staff, schedule, rows) =>
  as(db, uid, 'select set_staff_shifts($1, $2, $3::jsonb)', [staff, schedule, JSON.stringify(rows)]);

test('CR numbers are ten digits; spaces and Arabic-Indic digits are accepted and stored plain', async () => {
  const a = (await newBiz(F.OWNER, { cr: '1010 123 456' })).rows[0];
  assert.equal(a.cr_number, '1010123456');
  assert.equal(a.status, 'pending');
  const b = (await newBiz(F.OWNER, { cr: '١٠١٠١٢٣٤٥٦' })).rows[0];
  assert.equal(b.cr_number, '1010123456');
  await expectCode(newBiz(F.OWNER, { cr: '12345' }), 'bad_cr');
  await expectCode(newBiz(F.OWNER, { cr: '10101234567' }), 'bad_cr');
  await expectCode(as(db, F.OWNER, `update businesses set cr_number = 'abc' where id = $1`, [a.id]), 'bad_cr');
});

test('business phone is a Saudi mobile or empty', async () => {
  const a = (await newBiz(F.OWNER, { phone: '0551234567' })).rows[0];
  assert.equal(a.phone, '+966551234567');
  const b = (await newBiz(F.OWNER, { phone: '٠٥٥١٢٣٤٥٦٧' })).rows[0];
  assert.equal(b.phone, '+966551234567');
  await expectCode(newBiz(F.OWNER, { phone: '12' }), 'invalid_phone');
  assert.equal((await newBiz(F.OWNER)).rows[0].phone, null);
});

test('after approval the owner cannot change the Arabic name, CR, category or city', async () => {
  for (const set of [`name_ar = 'X'`, `cr_number = '2020123456'`, `category_slug = 'spa'`,
    `city_id = (select id from cities where slug = 'unaizah')`]) {
    await expectCode(as(db, F.OWNER, `update businesses set ${set} where id = $1`, [F.BARBER]), 'forbidden');
  }
  await as(db, F.OWNER, `update businesses set description = 'Hello' where id = $1`, [F.BARBER]);
  assert.equal((await one('select description from businesses where id = $1', [F.BARBER])).description, 'Hello');
  const mine = (await newBiz(F.OWNER)).rows[0];
  await as(db, F.OWNER, `update businesses set name_ar = 'Renamed' where id = $1`, [mine.id]);
  assert.equal((await one('select name_ar from businesses where id = $1', [mine.id])).name_ar, 'Renamed');
  // admins have no update policy on businesses yet (Plan 4); server-side tooling (no session) may still edit
  await db.query(`update businesses set name_ar = 'Barber 2' where id = $1`, [F.BARBER]);
  assert.equal((await one('select name_ar from businesses where id = $1', [F.BARBER])).name_ar, 'Barber 2');
  await db.query(`update businesses set name_ar = 'Barber' where id = $1`, [F.BARBER]);
});

test('spa services always require same-gender staff', async () => {
  const spa = await as(db, F.OWNER2,
    `insert into services (business_id, section_id, name_ar, duration_min, price, same_gender_staff)
     values ($1, $2, 'S', 30, 10, false) returning same_gender_staff`, [F.SPA, F.SPA_M]);
  assert.equal(spa.rows[0].same_gender_staff, true);
  await as(db, F.OWNER2, 'update services set same_gender_staff = false where id = $1', [F.MASSAGE_M]);
  assert.equal((await one('select same_gender_staff from services where id = $1', [F.MASSAGE_M])).same_gender_staff, true);
  const barber = await as(db, F.OWNER,
    `insert into services (business_id, section_id, name_ar, duration_min, price, same_gender_staff)
     values ($1, $2, 'B', 30, 10, false) returning same_gender_staff`, [F.BARBER, F.BARBER_SECTION]);
  assert.equal(barber.rows[0].same_gender_staff, false);
});

test('staff, services and rooms with any booking cannot be deleted', async () => {
  const walkIn = async (service, staff) => (await as(db, F.OWNER2,
    'select create_walk_in($1, $2, $3, $4) as id', [service, staff, ry('2030-01-06 11:00'), 'W'])).rows[0].id;
  try {
    const id = await walkIn(F.MASSAGE_M, F.TM);
    await as(db, F.OWNER2, `select set_booking_status($1, 'cancelled_by_business')`, [id]);
    await expectCode(as(db, F.OWNER2, 'delete from services where id = $1', [F.MASSAGE_M]), 'in_use');
    await expectCode(as(db, F.OWNER2, 'delete from staff where id = $1', [F.TM]), 'in_use');
    await expectCode(as(db, F.OWNER2, 'delete from rooms where id = $1', [F.RM1]), 'in_use');
    const fresh = await as(db, F.OWNER2,
      `insert into services (business_id, section_id, name_ar, duration_min, price) values ($1,$2,'Tmp',30,10) returning id`,
      [F.SPA, F.SPA_M]);
    await as(db, F.OWNER2, 'delete from services where id = $1', [fresh.rows[0].id]);
    assert.equal((await one('select count(*)::int n from services where id = $1', [fresh.rows[0].id])).n, 0);
  } finally { await db.query('delete from bookings'); }
});

test('once linked, only the staff member may make their photo public; the owner may hide it', async () => {
  try {
    await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
    await expectCode(as(db, F.OWNER, 'update staff set show_photo = true where id = $1', [F.S1]), 'photo_consent');
    await db.query('update staff set show_photo = true where id = $1', [F.S1]);
    await as(db, F.OWNER, 'update staff set show_photo = false where id = $1', [F.S1]);
    assert.equal((await one('select show_photo from staff where id = $1', [F.S1])).show_photo, false);
    // an unlinked staff member's photo stays the owner's call
    await as(db, F.OWNER, 'update staff set show_photo = true where id = $1', [F.S2]);
    assert.equal((await one('select show_photo from staff where id = $1', [F.S2])).show_photo, true);
  } finally {
    await db.query('update staff set profile_id = null, show_photo = false where id in ($1, $2)', [F.S1, F.S2]);
  }
});

test('linked staff see business-wide and their own time off only', async () => {
  try {
    await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
    const off = (staff, reason) => db.query(
      'insert into time_off (business_id, staff_id, starts_at, ends_at, reason) values ($1,$2,$3,$4,$5)',
      [F.BARBER, staff, ry('2030-01-08 09:00'), ry('2030-01-08 12:00'), reason]);
    await off(null, 'closed'); await off(F.S1, 'mine'); await off(F.S2, 'private');
    const seen = (await as(db, F.STAFF_USER, 'select reason from time_off order by reason')).rows.map(r => r.reason);
    assert.deepEqual(seen, ['closed', 'mine']);
    assert.equal((await as(db, F.OWNER, 'select * from time_off')).rows.length, 3);
  } finally {
    await db.query('delete from time_off');
    await db.query('update staff set profile_id = null where id = $1', [F.S1]);
  }
});

test('set_staff_shifts replaces one schedule atomically and refuses overlaps', async () => {
  await db.query(`insert into shifts (staff_id, schedule, weekday, start_time, end_time) values ($1, 'ramadan', 3, '20:00', '23:00')`, [F.S2]);
  try {
    await shifts(F.OWNER, F.S2, 'regular', [
      { weekday: 1, start: '09:00', end: '12:00' }, { weekday: 1, start: '16:00', end: '02:00' }]);
    const rows = (await db.query(
      `select schedule, weekday, to_char(start_time, 'HH24:MI') s, to_char(end_time, 'HH24:MI') e
         from shifts where staff_id = $1 order by schedule, weekday, start_time`, [F.S2])).rows;
    assert.deepEqual(rows, [
      { schedule: 'regular', weekday: 1, s: '09:00', e: '12:00' },
      { schedule: 'regular', weekday: 1, s: '16:00', e: '02:00' },
      { schedule: 'ramadan', weekday: 3, s: '20:00', e: '23:00' }]);

    const before = rows.length;
    await expectCode(shifts(F.OWNER, F.S2, 'regular', [
      { weekday: 1, start: '09:00', end: '12:00' }, { weekday: 1, start: '11:00', end: '13:00' }]), 'shift_overlap');
    await expectCode(shifts(F.OWNER, F.S2, 'regular', [
      { weekday: 2, start: '22:00', end: '02:00' }, { weekday: 2, start: '23:00', end: '23:30' }]), 'shift_overlap');
    await expectCode(shifts(F.OWNER, F.S2, 'regular', [{ weekday: 1, start: '25:00', end: '26:00' }]), 'invalid');
    await expectCode(shifts(F.OWNER, F.S2, 'regular', [{ weekday: 7, start: '09:00', end: '10:00' }]), 'invalid');
    await expectCode(shifts(F.OWNER, F.S2, 'regular', [{ weekday: 1, start: '09:00', end: '09:00' }]), 'invalid');
    await expectCode(shifts(F.OWNER, F.S2, 'regular', [{ weekday: 1 }]), 'invalid');
    await expectCode(shifts(F.OWNER2, F.S2, 'regular', []), 'forbidden');
    await expectVisitorRefused(shifts(null, F.S2, 'regular', []));
    assert.equal((await one('select count(*)::int n from shifts where staff_id = $1', [F.S2])).n, before);

    // the 16:00–02:00 shift runs past midnight, so 23:00 on Monday is bookable
    const slots = (await db.query(
      `select to_char(slot_start at time zone 'Asia/Riyadh', 'HH24:MI') t from available_slots($1, '2030-01-07', 'male', $2)`,
      [F.HAIRCUT, F.S2])).rows.map(r => r.t);
    assert.ok(slots.includes('23:00'), slots.join(' '));
  } finally {
    await db.query('delete from shifts where staff_id = $1', [F.S2]);
    await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '16:00', '22:00')`, [F.S2]);
  }
});
