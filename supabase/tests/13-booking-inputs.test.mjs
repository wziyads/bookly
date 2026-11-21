import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const book = (uid, ...args) => as(db, uid, 'select create_booking($1,$2,$3,$4,$5,$6,$7) as id',
  [args[0], args[1], args[2] ?? null, args[3] ?? null, args[4] ?? null, args[5] ?? null, args[6] ?? '']);
const clear = () => db.query('delete from bookings');
const phoneOf = async id => (await db.query('select person_phone from bookings where id = $1', [id])).rows[0].person_phone;

test('names: empty is refused, 80 characters is the limit', async () => {
  try {
    await expectCode(book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 09:00'), null, '   ', null, 'male', ''), 'name_required');
    await db.query(`update profiles set full_name = '' where id = $1`, [F.CUST_F]);
    await expectCode(book(F.CUST_F, F.MASSAGE_F, ry('2030-01-06 10:00'), null, null, null, null, ''), 'name_required');
    await expectCode(book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 09:00'), null, 'x'.repeat(81), null, 'male', ''), 'too_long');
    await expectCode(book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 09:00'), null, null, null, null, 'n'.repeat(501)), 'too_long');
  } finally { await db.query(`update profiles set full_name = 'Customer F' where id = $1`, [F.CUST_F]); await clear(); }
});

test('guest phone is validated and normalised; limits are inclusive', async () => {
  try {
    await expectCode(book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 09:00'), null, 'Omar', '12345', 'male', ''), 'invalid_phone');
    const g = await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 09:00'), null, 'x'.repeat(80), '050 123 4567', 'male', 'n'.repeat(500));
    assert.equal(await phoneOf(g.rows[0].id), '+966501234567');
    const h = await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 09:30'), null, 'Omar', null, 'male', '');
    assert.equal(await phoneOf(h.rows[0].id), null);
  } finally { await clear(); }
});

test('a start off the slot grid is refused', async () => {
  try {
    await expectCode(book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 09:40'), null, null, null, null, ''), 'off_grid');
    await expectCode(book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 09:40'), F.S1, null, null, null, ''), 'off_grid');
  } finally { await clear(); }
});

test('a chosen staff member who is not on shift reports not_on_shift', async () => {
  await expectCode(book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 09:00'), F.S2, null, null, null, ''), 'not_on_shift');
});

test('one person cannot hold two overlapping bookings', async () => {
  try {
    const self = await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 10:00'), null, null, null, null, '');
    await expectCode(book(F.CUST_M, F.MASSAGE_M, ry('2030-01-06 10:00'), null, null, null, null, ''), 'person_busy');
    await book(F.CUST_M, F.MASSAGE_M, ry('2030-01-06 10:00'), null, 'Ali', null, 'male', '');
    await expectCode(book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 10:30'), null, ' ali ', null, 'male', ''), 'person_busy');
    await as(db, F.CUST_M, `select set_booking_status($1, 'cancelled_by_customer')`, [self.rows[0].id]);
    await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 10:00'), null, null, null, null, '');
  } finally { await clear(); }
});

test('the booking limit still applies', async () => {
  try {
    for (const t of ['09:00', '09:30', '10:00']) await book(F.CUST_M, F.HAIRCUT, ry(`2030-01-06 ${t}`), F.S1, `P${t}`, null, 'male', '');
    await expectCode(book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 10:30'), F.S1, null, null, null, ''), 'booking_limit');
  } finally { await clear(); }
});

test('walk-ins may start off the grid', async () => {
  try {
    await as(db, F.OWNER, 'select create_walk_in($1,$2,$3)', [F.HAIRCUT, F.S1, ry('2030-01-06 12:10')]);
    assert.equal((await db.query('select count(*)::int n from bookings')).rows[0].n, 1);
  } finally { await clear(); }
});

test('normalize_phone pins search_path', async () => {
  const r = await db.query(`select proconfig from pg_proc where proname = 'normalize_phone'`);
  assert.ok(r.rows[0].proconfig.includes('search_path=public'));
});

test('a customer can record consent on their own profile', async () => {
  await as(db, F.CUST_M, 'update profiles set consented_at = now() where id = $1', [F.CUST_M]);
  assert.ok((await db.query('select consented_at from profiles where id = $1', [F.CUST_M])).rows[0].consented_at);
});
