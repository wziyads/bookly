import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
const at = local => new Date(ry(local));

const slots = async (svc, day, g, staff = null) => (await db.query(
  `select slot_start, slot_end, staff_ids from available_slots($1,$2,$3,$4)`, [svc, day, g, staff])).rows;
const check = async (svc, staff, when, g) => (await db.query(
  `select _slot_check($1,$2,$3,$4) as c`, [svc, staff, when, g])).rows[0].c;
const starts = rows => rows.map(r => r.slot_start.getTime());
const has = (rows, local) => starts(rows).includes(at(local).getTime());

test('barber day', async () => {
  const r = await slots(F.HAIRCUT, '2030-01-06', 'male', F.S1);
  assert.equal(r.length, 22);
  assert.deepEqual(r[0].slot_start, at('2030-01-06 09:00'));
  assert.deepEqual(r[r.length - 1].slot_start, at('2030-01-07 00:30'));
  assert.equal(has(r, '2030-01-06 17:30'), false);
  assert.equal(has(r, '2030-01-06 19:00'), false);
});

test('anyone merges staff', async () => {
  const r = await slots(F.HAIRCUT, '2030-01-06', 'male');
  const s16 = r.find(x => x.slot_start.getTime() === at('2030-01-06 16:00').getTime());
  assert.ok(s16.staff_ids.includes(F.S1) && s16.staff_ids.includes(F.S2));
  const s9 = r.find(x => x.slot_start.getTime() === at('2030-01-06 09:00').getTime());
  assert.deepEqual(s9.staff_ids, [F.S1]);
});

test('after-midnight slot belongs to the business day', async () => {
  assert.equal((await slots(F.HAIRCUT, '2030-01-07', 'male', F.S1)).length, 0);
});

test('friday', async () => {
  const r = await slots(F.HAIRCUT, '2030-01-11', 'male', F.S1);
  assert.equal(has(r, '2030-01-11 11:30'), true);
  for (const t of ['11:45', '12:00', '12:30', '12:59']) assert.equal(has(r, `2030-01-11 ${t}`), false);
  assert.equal(has(r, '2030-01-11 13:00'), true);
  assert.equal(has(r, '2030-01-11 13:30'), true);
});

test('wrong gender sees nothing', async () => {
  assert.equal((await slots(F.HAIRCUT, '2030-01-06', 'female')).length, 0);
  assert.equal(await check(F.HAIRCUT, F.S1, ry('2030-01-06 09:00'), 'female'), 'gender_section');
});

test('gender order', async () => {
  assert.equal(await check(F.HAIRCUT, F.S1, ry('2030-01-06 09:00'), null), 'gender_required');
});

test('spa section and staff', async () => {
  assert.equal(await check(F.MASSAGE_F, F.TF, ry('2030-01-06 10:00'), 'female'), null);
  assert.equal(await check(F.MASSAGE_F, F.TF, ry('2030-01-06 10:00'), 'male'), 'gender_section');
});

test('buffer must fit in shift', async () => {
  const r = await slots(F.MASSAGE_M, '2030-01-06', 'male', F.TM);
  assert.equal(has(r, '2030-01-06 16:30'), true);
  assert.equal(has(r, '2030-01-06 17:00'), false);
});

test('time off blocks', async () => {
  const t = (await db.query(
    `insert into time_off (business_id, staff_id, starts_at, ends_at) values ($1,$2,$3,$4) returning id`,
    [F.BARBER, F.S1, ry('2030-01-06 09:00'), ry('2030-01-06 10:00')])).rows[0].id;
  const r = await slots(F.HAIRCUT, '2030-01-06', 'male', F.S1);
  assert.equal(has(r, '2030-01-06 09:00'), false);
  assert.equal(has(r, '2030-01-06 09:30'), false);
  assert.equal(has(r, '2030-01-06 10:00'), true);
  await db.query('delete from time_off where id = $1', [t]);
});

test('business-wide time off blocks everyone', async () => {
  const t = (await db.query(
    `insert into time_off (business_id, staff_id, starts_at, ends_at) values ($1,null,$2,$3) returning id`,
    [F.BARBER, ry('2030-01-06 16:00'), ry('2030-01-06 17:00')])).rows[0].id;
  const r = await slots(F.HAIRCUT, '2030-01-06', 'male');
  assert.equal(has(r, '2030-01-06 16:00'), false);
  assert.equal(has(r, '2030-01-06 16:30'), false);
  assert.equal(has(r, '2030-01-06 17:00'), true);
  await db.query('delete from time_off where id = $1', [t]);
});

test('active booking blocks staff, cancelled does not', async () => {
  const ins = status => db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, person_name, person_gender,
       starts_at, ends_at, busy_until, price, status)
     values ($1,$2,$3,$4,'x','male',$5,$6,$6,40,$7) returning id`,
    [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, ry('2030-01-06 09:00'), ry('2030-01-06 09:30'), status]);
  const id = (await ins('confirmed')).rows[0].id;
  assert.equal(await check(F.HAIRCUT, F.S1, ry('2030-01-06 09:00'), 'male'), 'staff_busy');
  await assert.rejects(ins('confirmed'), /bookings_staff_no_overlap/);
  await db.query(`update bookings set status = 'cancelled_by_customer' where id = $1`, [id]);
  assert.equal(await check(F.HAIRCUT, F.S1, ry('2030-01-06 09:00'), 'male'), null);
  await db.query('delete from bookings where id = $1', [id]);
});

test('room taken gives no_room', async () => {
  const id = (await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, room_id, person_name, person_gender,
       starts_at, ends_at, busy_until, price)
     values ($1,$2,$3,$4,$5,'x','male',$6,$7,$8,200) returning id`,
    [F.SPA, F.SPA_M, F.MASSAGE_M, F.TF, F.RM1, ry('2030-01-06 12:00'), ry('2030-01-06 13:00'), ry('2030-01-06 13:15')])).rows[0].id;
  assert.equal(await check(F.MASSAGE_M, F.TM, ry('2030-01-06 12:30'), 'male'), 'no_room');
  await db.query('delete from bookings where id = $1', [id]);
});

test('missing prayer data offers nothing', async () => {
  await db.query(`insert into shift_overrides (staff_id, day, start_time, end_time) values ($1,'2030-01-08','09:00','12:00')`, [F.S1]);
  assert.equal((await slots(F.HAIRCUT, '2030-01-08', 'male', F.S1)).length, 0);
  assert.equal(await check(F.HAIRCUT, F.S1, ry('2030-01-08 09:00'), 'male'), 'prayer');
});

test('min notice', async () => {
  await db.query('update businesses set min_notice_min = 60 where id = $1', [F.BARBER]);
  const when = new Date(Date.now() + 30 * 60000).toISOString();
  assert.equal(await check(F.HAIRCUT, F.S1, when, 'male'), 'too_soon');
  await db.query('update businesses set min_notice_min = 0 where id = $1', [F.BARBER]);
});

test('max days ahead', async () => {
  await db.query('update businesses set max_days_ahead = 30 where id = $1', [F.BARBER]);
  assert.equal(await check(F.HAIRCUT, F.S1, ry('2030-01-06 09:00'), 'male'), 'too_far');
  await db.query('update businesses set max_days_ahead = 36500 where id = $1', [F.BARBER]);
});

test('pending business', async () => {
  const sec = (await db.query(`select id from sections where business_id = $1`, [F.PENDING_BIZ])).rows[0].id;
  const sv = (await db.query(
    `insert into services (business_id, section_id, name_ar, duration_min, price) values ($1,$2,'p',30,10) returning id`,
    [F.PENDING_BIZ, sec])).rows[0].id;
  assert.equal(await check(sv, F.S1, ry('2030-01-06 09:00'), 'male'), 'unavailable');
});

test('anon can call available_slots', async () => {
  const { as } = await import('./helpers.mjs');
  const r = await as(db, null, `select * from available_slots($1,'2030-01-06','male',$2)`, [F.HAIRCUT, F.S1]);
  assert.equal(r.rows.length, 22);
});
