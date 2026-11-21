import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const book = (uid, ...args) => as(db, uid, 'select create_booking($1,$2,$3,$4,$5,$6) as id',
  [args[0], args[1], args[2] ?? null, args[3] ?? null, args[4] ?? null, args[5] ?? null]);
const count = async () => (await db.query('select count(*)::int n from bookings')).rows[0].n;
const clear = () => db.query('delete from bookings');

// Three haircuts with S1 on Sunday morning; the fourth attempt in each test uses 10:30.
const three = async (uid = F.CUST_M) => {
  const ids = [];
  for (const t of ['09:00', '09:30', '10:00']) {
    ids.push((await book(uid, F.HAIRCUT, ry(`2030-01-06 ${t}`), F.S1)).rows[0].id);
  }
  return ids;
};

test('a fourth upcoming booking at the same business is refused', async () => {
  try {
    await three();
    await expectCode(book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 10:30'), F.S1), 'booking_limit');
    await expectCode(book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 16:00')), 'booking_limit');
    assert.equal(await count(), 3);
  } finally { await clear(); }
});

test('the limit is counted per business', async () => {
  try {
    await three();
    await book(F.CUST_M, F.MASSAGE_M, ry('2030-01-06 11:00'));
    assert.equal(await count(), 4);
  } finally { await clear(); }
});

test('the limit is counted per customer', async () => {
  try {
    await three();
    await db.query(`update profiles set gender = 'male' where id = $1`, [F.OWNER2]);
    await book(F.OWNER2, F.HAIRCUT, ry('2030-01-06 10:30'), F.S1);
    assert.equal(await count(), 4);
  } finally { await clear(); await db.query('update profiles set gender = null where id = $1', [F.OWNER2]); }
});

test('bookings made for other people count towards the limit', async () => {
  try {
    for (const t of ['09:00', '09:30', '10:00']) {
      await book(F.CUST_M, F.HAIRCUT, ry(`2030-01-06 ${t}`), F.S1, 'Abu Ahmad', '0555555555', 'male');
    }
    await expectCode(book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 10:30'), F.S1), 'booking_limit');
    await expectCode(
      book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 10:30'), F.S1, 'Abu Ahmad', '0555555555', 'male'), 'booking_limit');
  } finally { await clear(); }
});

for (const status of ['cancelled_by_customer', 'cancelled_by_business', 'completed', 'no_show']) {
  test(`a ${status} booking does not count towards the limit`, async () => {
    try {
      const [first] = await three();
      await db.query('update bookings set status = $2 where id = $1', [first, status]);
      await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 10:30'), F.S1);
      assert.equal(await count(), 4);
    } finally { await clear(); }
  });
}

test('a booking whose start has passed does not count towards the limit', async () => {
  try {
    const [first] = await three();
    await db.query(
      `update bookings set starts_at = '2020-01-05T09:00:00+03:00', ends_at = '2020-01-05T09:30:00+03:00',
         busy_until = '2020-01-05T09:30:00+03:00' where id = $1`, [first]);
    await book(F.CUST_M, F.HAIRCUT, ry('2030-01-06 10:30'), F.S1);
    assert.equal(await count(), 4);
  } finally { await clear(); }
});

test('walk-ins entered by the owner are not limited', async () => {
  try {
    for (const t of ['09:00', '09:30', '10:00', '10:30']) {
      await as(db, F.OWNER, 'select create_walk_in($1,$2,$3,$4)', [F.HAIRCUT, F.S1, ry(`2030-01-06 ${t}`), 'Walk-in']);
    }
    assert.equal(await count(), 4);
  } finally { await clear(); }
});
