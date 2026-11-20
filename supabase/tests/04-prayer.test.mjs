import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const windows = async (biz, a, b) => (await db.query(
  `select win_start, win_end from _prayer_windows($1, $2, $3)`, [biz, ry(a), ry(b)])).rows;
const end = async (svc, local) => (await db.query(
  `select _booking_end($1, $2) as e`, [svc, ry(local)])).rows[0].e;
const at = local => new Date(ry(local));

test('windows', async () => {
  const w = await windows(F.BARBER, '2030-01-06 00:00', '2030-01-07 00:00');
  assert.equal(w.length, 5);
  assert.deepEqual(w[1], { win_start: at('2030-01-06 12:00'), win_end: at('2030-01-06 12:30') });
});

test('jumuah is longer', async () => {
  const w = await windows(F.BARBER, '2030-01-11 00:00', '2030-01-12 00:00');
  assert.deepEqual(w[1], { win_start: at('2030-01-11 12:00'), win_end: at('2030-01-11 13:00') });
});

test('no windows when the business stays open', async () => {
  assert.equal((await windows(F.SPA, '2030-01-06 00:00', '2030-01-07 00:00')).length, 0);
});

test('short service cannot overlap prayer', async () => {
  assert.equal(await end(F.HAIRCUT, '2030-01-06 11:45'), null);
  assert.deepEqual(await end(F.HAIRCUT, '2030-01-06 11:30'), at('2030-01-06 12:00'));
});

test('cannot start during prayer', async () => {
  assert.equal(await end(F.BRIDAL, '2030-01-06 17:45'), null);
});

test('long service pauses for two prayers', async () => {
  assert.deepEqual(await end(F.BRIDAL, '2030-01-06 16:00'), at('2030-01-06 20:00'));
});

test('long service with no prayer in range', async () => {
  assert.deepEqual(await end(F.BRIDAL, '2030-01-06 13:00'), at('2030-01-06 16:30'));
});

test('missing prayer data fails closed', async () => {
  assert.equal(await end(F.HAIRCUT, '2030-01-08 10:00'), null);
  assert.deepEqual(await end(F.MASSAGE_M, '2030-01-08 10:00'), at('2030-01-08 11:00'));
});

test('through-prayer on the last covered date returns its real end', async () => {
  assert.deepEqual(await end(F.BRIDAL, '2030-01-11 20:30'), at('2030-01-11 23:30'));
});

test('through-prayer running past data coverage fails closed', async () => {
  assert.equal(await end(F.BRIDAL, '2030-01-11 23:00'), null);
});

test('friday jumuah blocks a short service until 13:00', async () => {
  assert.equal(await end(F.HAIRCUT, '2030-01-11 12:45'), null);
  assert.deepEqual(await end(F.HAIRCUT, '2030-01-11 13:00'), at('2030-01-11 13:30'));
});

test('boundaries: a start exactly at a window end is allowed, exactly at its start is not', async () => {
  assert.deepEqual(await end(F.HAIRCUT, '2030-01-06 12:30'), at('2030-01-06 13:00'));
  assert.equal(await end(F.HAIRCUT, '2030-01-06 12:00'), null);
  assert.equal(await end(F.BRIDAL, '2030-01-06 12:00'), null);
});

test('boundaries: a through-prayer service ending exactly at a window start gets no pause', async () => {
  assert.deepEqual(await end(F.BRIDAL, '2030-01-06 09:00'), at('2030-01-06 12:00'));
});

test('internal prayer functions pin search_path', async () => {
  const r = await db.query(`select p.proname, p.proconfig from pg_proc p
    where p.proname in ('_prayer_windows', '_prayer_data_ok', '_booking_end') order by 1`);
  assert.equal(r.rows.length, 3);
  for (const row of r.rows) assert.deepEqual(row.proconfig, ['search_path=public'], row.proname);
});
