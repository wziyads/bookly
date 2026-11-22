import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const book = (uid, ...args) => as(db, uid, 'select create_booking($1,$2,$3,$4,$5,$6,$7) as id',
  [args[0], args[1], args[2] ?? null, args[3] ?? null, args[4] ?? null, args[5] ?? null, args[6] ?? '']);
const clear = () => db.query('delete from bookings');

test('a self booking still blocks an overlapping self booking after the profile is renamed', async () => {
  try {
    await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 10:00'), null, null, null, null, '');
    await db.query(`update profiles set full_name = 'Renamed' where id = $1`, [F.CUST_M]);
    await expectCode(book(F.CUST_M, F.MASSAGE_M, ry('2030-01-06 10:00'), null, null, null, null, ''), 'person_busy');
  } finally {
    await db.query(`update profiles set full_name = 'Customer M' where id = $1`, [F.CUST_M]);
    await clear();
  }
});

test('different guests may overlap, the same guest may not', async () => {
  try {
    await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 10:00'), null, 'Ali', null, 'male', '');
    await book(F.CUST_M, F.MASSAGE_M, ry('2030-01-06 10:00'), null, 'Omar', null, 'male', '');
    await expectCode(book(F.CUST_M, F.MASSAGE_M, ry('2030-01-06 10:00'), null, ' ALI ', null, 'male', ''), 'person_busy');
  } finally { await clear(); }
});

test('create_booking takes the per-account advisory lock', async () => {
  const r = await db.query(`select pg_get_functiondef('create_booking(uuid,timestamptz,uuid,text,text,gender,text,boolean,double precision,double precision,text,uuid)'::regprocedure) as def`);
  assert.match(r.rows[0].def, /pg_advisory_xact_lock/);
});
