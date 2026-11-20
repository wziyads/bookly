import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
const seed = readFileSync(new URL('../seed/calendar.sql', import.meta.url), 'utf8');
await db.exec(seed);
await db.exec(seed); // idempotent

test('prayer_times has 3 cities x 792 days', async () => {
  const r = await db.query(
    `select count(*)::int n from prayer_times where day between '2026-11-01' and '2028-12-31'`);
  assert.equal(r.rows[0].n, 3 * 792);
});

test('calendar periods are not duplicated by a second apply', async () => {
  const r = await db.query(
    `select count(*)::int n from calendar_periods where kind = 'ramadan' and starts_on = '2027-02-08'`);
  assert.equal(r.rows[0].n, 1);
});

test('ramadan 1448 starts 2027-02-08', async () => {
  const r = await db.query(
    `select to_char(starts_on, 'YYYY-MM-DD') s from calendar_periods where kind = 'ramadan' and starts_on = '2027-02-08'`);
  assert.equal(r.rows.length, 1);
});

test('_prayer_windows on 2027-02-10 returns 5 windows', async () => {
  const r = await db.query(`select * from _prayer_windows($1, $2, $3)`,
    [F.BARBER, ry('2027-02-10 00:00'), ry('2027-02-11 00:00')]);
  assert.equal(r.rows.length, 5);
});

test('isha is 120 minutes after maghrib during Ramadan', async () => {
  const r = await db.query(
    `select extract(epoch from isha - maghrib)/60 as m from prayer_times
     where city_id = $1 and day = '2027-02-10'`, [F.BURAYDAH]);
  assert.equal(Number(r.rows[0].m), 120);
});
