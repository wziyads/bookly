import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
const at = local => new Date(ry(local));

const book = (uid, ...args) => as(db, uid, 'select create_booking($1,$2,$3,$4,$5,$6) as id',
  [args[0], args[1], args[2] ?? null, args[3] ?? null, args[4] ?? null, args[5] ?? null]);
const row = async id => (await db.query('select * from bookings where id = $1', [id])).rows[0];
const clear = () => db.query('delete from bookings');

test('book for self', async () => {
  try {
    const r = await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 09:00'), F.S1);
    const b = await row(r.rows[0].id);
    assert.equal(b.person_gender, 'male');
    assert.equal(b.for_self, true);
    assert.equal(b.price, '40.00');
    assert.deepEqual(b.ends_at, at('2030-01-06 09:30'));
    assert.equal(b.status, 'confirmed');
    assert.equal(b.source, 'app');
    assert.equal(b.booked_by, F.CUST_M);

    const s = await db.query(`select slot_start from available_slots($1,'2030-01-06','male',$2)`, [F.HAIRCUT, F.S1]);
    assert.equal(s.rows.length, 21);
    assert.ok(!s.rows.some(x => x.slot_start.getTime() === at('2030-01-06 09:00').getTime()));

  } finally { await clear(); }
});

test('second customer is refused', async () => {
  try {
    await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 09:00'), F.S1);
    await db.query(`update profiles set gender = 'male' where id = $1`, [F.OWNER]);
    await expectCode(book(F.OWNER, F.HAIRCUT, ry('2030-01-06 09:00'), F.S1), 'staff_busy');
  } finally { await clear(); await db.query('update profiles set gender = null where id = $1', [F.OWNER]); }
});

test('anyone picks the least busy', async () => {
  try {
    await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 16:00'), F.S1);
    const r = await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 16:30'));
    assert.equal((await row(r.rows[0].id)).staff_id, F.S2);
  } finally { await clear(); }
});

test('anon cannot book', async () => {
  await expectVisitorRefused(book(null, F.HAIRCUT, ry('2030-01-06 09:00'), F.S1));
});

test('no gender on profile', async () => {
  await expectCode(book(F.CUST_NOGENDER, F.HAIRCUT, ry('2030-01-06 09:00'), F.S1), 'gender_required');
  await expectCode(book(F.CUST_NOGENDER, F.HAIRCUT, ry('2030-01-06 09:00')), 'gender_required');
  assert.equal((await db.query('select count(*)::int n from bookings')).rows[0].n, 0);
});

test("woman cannot book the men's barber", async () => {
  await expectCode(book(F.CUST_F, F.HAIRCUT, ry('2030-01-06 09:00'), F.S1), 'gender_section');
  await expectCode(book(F.CUST_F, F.HAIRCUT, ry('2030-01-06 16:00')), 'gender_section');
});

test('booking for mother', async () => {
  try {
    const r = await book(F.CUST_M, F.MASSAGE_F, ry('2030-01-06 10:00'), null, 'Umm Ahmad', '0555555555', 'female');
    const b = await row(r.rows[0].id);
    assert.equal(b.for_self, false);
    assert.equal(b.person_name, 'Umm Ahmad');
    assert.equal(b.person_phone, '+966555555555');
    assert.equal(b.staff_id, F.TF);
    assert.equal(b.room_id, F.RF1);
  } finally { await clear(); }
});

test('booking for someone needs their gender', async () => {
  await expectCode(book(F.CUST_M, F.MASSAGE_F, ry('2030-01-06 10:00'), null, 'Umm Ahmad', '0555555555', null), 'gender_required');
});

test('room runs out', async () => {
  const { rows: [{ id: tf2 }] } = await db.query(
    `insert into staff (business_id, section_id, name, gender)
     select business_id, section_id, 'TF2', 'female' from staff where id = $1 returning id`, [F.TF]);
  try {
    await db.query('insert into staff_services (staff_id, service_id) values ($1,$2)', [tf2, F.MASSAGE_F]);
    await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1,0,'10:00','18:00')`, [tf2]);
    const r = await book(F.CUST_M, F.MASSAGE_F, ry('2030-01-06 10:00'), F.TF, 'A', null, 'female');
    assert.equal((await row(r.rows[0].id)).room_id, F.RF1);
    await expectCode(book(F.CUST_M, F.MASSAGE_F, ry('2030-01-06 10:00'), tf2, 'B', null, 'female'), 'no_room');
  } finally {
    await clear();
    await db.query('delete from shifts where staff_id = $1', [tf2]);
    await db.query('delete from staff_services where staff_id = $1', [tf2]);
    await db.query('delete from staff where id = $1', [tf2]);
  }
});

test('buffer blocks the next slot', async () => {
  try {
    await book(F.CUST_M, F.MASSAGE_M, ry('2030-01-06 10:00'), F.TM);
    await expectCode(book(F.CUST_M, F.MASSAGE_M, ry('2030-01-06 11:00'), F.TM), 'staff_busy');
    const r = await book(F.CUST_M, F.MASSAGE_M, ry('2030-01-06 11:30'), F.TM);
    assert.ok(r.rows[0].id);
  } finally { await clear(); }
});

test('overnight slot is bookable', async () => {
  try {
    const r = await book(F.CUST_M, F.HAIRCUT, ry('2030-01-07 00:30'), F.S1);
    assert.ok(r.rows[0].id);
  } finally { await clear(); }
});

test('through-prayer booking stores the paused end', async () => {
  try {
    const r = await book(F.CUST_F, F.BRIDAL, ry('2030-01-06 16:00'));
    assert.deepEqual((await row(r.rows[0].id)).ends_at, at('2030-01-06 20:00'));
  } finally { await clear(); }
});

test('constraint holds without the function', async () => {
  const ins = (start, end, status) => db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, person_name, person_gender,
                           starts_at, ends_at, busy_until, price, status)
     select s.business_id, s.section_id, $2, s.id, 'x', 'male', $3, $4, $4, 40, $5 from staff s where s.id = $1`,
    [F.S1, F.HAIRCUT, start, end, status]);
  try {
    await ins(ry('2030-01-06 09:00'), ry('2030-01-06 09:30'), 'confirmed');
    await assert.rejects(ins(ry('2030-01-06 09:15'), ry('2030-01-06 09:45'), 'confirmed'), e => e.code === '23P01');
    await clear();
    await ins(ry('2030-01-06 09:00'), ry('2030-01-06 09:30'), 'cancelled_by_customer');
    await ins(ry('2030-01-06 09:15'), ry('2030-01-06 09:45'), 'confirmed');
  } finally { await clear(); }
});

test('walk-in by owner', async () => {
  try {
    const r = await as(db, F.OWNER, 'select create_walk_in($1,$2,$3) as id', [F.HAIRCUT, F.S1, ry('2030-01-06 12:00')]);
    const b = await row(r.rows[0].id);
    assert.equal(b.source, 'walk_in');
    assert.equal(b.booked_by, null);
    assert.equal(b.person_gender, 'male');
    assert.deepEqual(b.ends_at, at('2030-01-06 12:30'));
  } finally { await clear(); }
});

test('walk-in by a customer is forbidden; over a booking is staff_busy', async () => {
  try {
    await expectCode(as(db, F.CUST_M, 'select create_walk_in($1,$2,$3)', [F.HAIRCUT, F.S1, ry('2030-01-06 12:00')]), 'forbidden');
    await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 09:00'), F.S1);
    await expectCode(as(db, F.OWNER, 'select create_walk_in($1,$2,$3)', [F.HAIRCUT, F.S1, ry('2030-01-06 09:00')]), 'staff_busy');
  } finally { await clear(); }
});

test('anyone picks the least busy (S2 busy, S1 chosen)', async () => {
  try {
    await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 16:00'), F.S2);
    const r = await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 16:30'));
    assert.equal((await row(r.rows[0].id)).staff_id, F.S1);
  } finally { await clear(); }
});

test('walk-in on a pending business is unavailable', async () => {
  const sec = (await db.query(`select id from sections where business_id = $1 and gender = 'male'`, [F.PENDING_BIZ])).rows[0].id;
  const st = (await db.query(`insert into staff (business_id, section_id, name, gender) values ($1,$2,'P','male') returning id`, [F.PENDING_BIZ, sec])).rows[0].id;
  const sv = (await db.query(`insert into services (business_id, section_id, name_ar, duration_min, price) values ($1,$2,'P',30,10) returning id`, [F.PENDING_BIZ, sec])).rows[0].id;
  try {
    await db.query('insert into staff_services (staff_id, service_id) values ($1,$2)', [st, sv]);
    await expectCode(as(db, F.OWNER2, 'select create_walk_in($1,$2,$3)', [sv, st, ry('2030-01-06 12:00')]), 'unavailable');
  } finally {
    await db.query('delete from staff_services where service_id = $1', [sv]);
    await db.query('delete from services where id = $1', [sv]);
    await db.query('delete from staff where id = $1', [st]);
  }
});

test('walk-in respects same_gender_staff', async () => {
  await db.query('alter table staff disable trigger user');
  try {
    await db.query(`update staff set gender = 'female' where id = $1`, [F.TM]);
    await expectCode(as(db, F.OWNER2, 'select create_walk_in($1,$2,$3)', [F.MASSAGE_M, F.TM, ry('2030-01-06 12:00')]), 'gender_staff');
  } finally {
    await db.query(`update staff set gender = 'male' where id = $1`, [F.TM]);
    await db.query('alter table staff enable trigger user');
  }
});

test('linked staff member can walk-in only for themselves', async () => {
  await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
  try {
    const r = await as(db, F.STAFF_USER, 'select create_walk_in($1,$2,$3) as id', [F.HAIRCUT, F.S1, ry('2030-01-06 12:00')]);
    assert.ok(r.rows[0].id);
    await expectCode(as(db, F.STAFF_USER, 'select create_walk_in($1,$2,$3)', [F.HAIRCUT, F.S2, ry('2030-01-06 13:00')]), 'forbidden');
  } finally {
    await clear();
    await db.query('update staff set profile_id = null where id = $1', [F.S1]);
  }
});
