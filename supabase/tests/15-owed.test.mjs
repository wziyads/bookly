import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const iso = s => new Date(s).toISOString();

test('slot_end: plain service, and a through-prayer service that absorbs the Asr window', async () => {
  const h = await db.query(`select slot_end from available_slots($1,'2030-01-06','male') where slot_start = $2`,
    [F.HAIRCUT, ry('2030-01-06 09:00')]);
  assert.equal(h.rows[0].slot_end.toISOString(), iso(ry('2030-01-06 09:30')));
  const b = await db.query(`select slot_end from available_slots($1,'2030-01-06','female') where slot_start = $2`,
    [F.BRIDAL, ry('2030-01-06 13:00')]);
  assert.equal(b.rows[0].slot_end.toISOString(), iso(ry('2030-01-06 16:30')));
});

const insertAt = async interval => (await db.query(
  `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, person_name, person_gender,
     starts_at, ends_at, busy_until, price)
   select $1, $2, $3, $4, $5, 'Customer M', 'male',
          now() + $6::interval, now() + $6::interval + interval '30 minutes',
          now() + $6::interval + interval '30 minutes', 40
   returning id`,
  [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, F.CUST_M, interval])).rows[0].id;
const cancel = id => as(db, F.CUST_M, `select set_booking_status($1, 'cancelled_by_customer')`, [id]);
const row = async id => (await db.query('select status, late_cancel from bookings where id = $1', [id])).rows[0];

test('cancel boundaries around the free window', async () => {
  try {
    const early = await insertAt('2 hours 1 minute');
    await cancel(early);
    assert.deepEqual(await row(early), { status: 'cancelled_by_customer', late_cancel: false });
    const late = await insertAt('1 hour 59 minutes');
    await cancel(late);
    assert.deepEqual(await row(late), { status: 'cancelled_by_customer', late_cancel: true });
    const started = await insertAt('-1 minute');
    await expectCode(cancel(started), 'too_late');
    assert.equal((await row(started)).status, 'confirmed');
  } finally { await db.query('delete from bookings'); }
});
