import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const shifts = async (staff, day) => (await db.query(
  `select shift_start, shift_end from _staff_shifts($1, $2::date)`, [staff, day]))
  .rows.map(r => [r.shift_start.toISOString(), r.shift_end.toISOString()]);
const iso = (a, b) => [new Date(ry(a)).toISOString(), new Date(ry(b)).toISOString()];

test('split shifts', async () => {
  assert.deepEqual(await shifts(F.S1, '2030-01-06'), [
    iso('2030-01-06 09:00', '2030-01-06 12:30'),
    iso('2030-01-06 16:00', '2030-01-07 01:00'),
  ]);
});

test('overnight shift ends next day', async () => {
  const rows = await shifts(F.S1, '2030-01-06');
  assert.equal(rows[1][1], new Date(ry('2030-01-07 01:00')).toISOString());
});

test('no shifts on a day off', async () => {
  assert.equal((await shifts(F.S1, '2030-01-07')).length, 0);
});

test('ramadan schedule applies only inside the period', async () => {
  await db.query(`insert into shifts (staff_id, schedule, weekday, start_time, end_time) values ($1,'ramadan',0,'21:00','03:00')`, [F.S2]);
  await db.query(`insert into calendar_periods (kind, hijri_year, starts_on, ends_on) values ('ramadan',1451,'2030-01-05','2030-02-03')`);
  try {
    assert.deepEqual(await shifts(F.S2, '2030-01-06'), [iso('2030-01-06 21:00', '2030-01-07 03:00')]);
    assert.deepEqual(await shifts(F.S2, '2030-02-10'), [iso('2030-02-10 16:00', '2030-02-10 22:00')]);
    // staff without ramadan shifts keep regular hours in Ramadan
    assert.equal((await shifts(F.S1, '2030-01-06')).length, 2);
  } finally {
    await db.query(`delete from calendar_periods`);
    await db.query(`delete from shifts where schedule = 'ramadan'`);
  }
});

test('override replaces the day', async () => {
  await db.query(`insert into shift_overrides (staff_id, day, start_time, end_time) values ($1,'2030-01-06','10:00','11:00')`, [F.S1]);
  try {
    assert.deepEqual(await shifts(F.S1, '2030-01-06'), [iso('2030-01-06 10:00', '2030-01-06 11:00')]);
  } finally {
    await db.query(`delete from shift_overrides`);
  }
});
