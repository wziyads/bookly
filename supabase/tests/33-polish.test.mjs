import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 12 (0036): a home visit's cancel window counts from when the staff member leaves; a client's history leaves out
// group guests' rows (they carry the booker's number).
const db = await makeDb();
const F = await seedFixture(db);

const ADDRESS = 'حي الريان، شارع ١٢، منزل ٤';
const BOOKER_PHONE = '+966500000077';
const CUST_G = '00000000-0000-0000-0000-0000000000c1';
await db.query('insert into auth.users (id, phone, phone_confirmed_at) values ($1, $2, now())', [CUST_G, BOOKER_PHONE]);
await db.query(`update profiles set full_name = 'Customer G', gender = 'female' where id = $1`, [CUST_G]);

/**
 * A 30-minute haircut for Customer M starting `startIn` from now (a Postgres interval). With `travel`, a home visit:
 * the staff member is busy from start − travel.
 */
const insertAt = async (startIn, travel = null, staff = F.S1) => (await db.query(
  `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, person_name, person_gender,
     starts_at, ends_at, busy_from, busy_until, price, at_home, travel_fee, home_lat, home_lng, home_address)
   select $1, $2, $3, $4, $5, 'Customer M', 'male',
          now() + $6::interval, now() + $6::interval + interval '30 minutes',
          now() + $6::interval - coalesce($7::interval, interval '0'),
          now() + $6::interval + interval '30 minutes' + coalesce($7::interval, interval '0'), 40,
          $7::interval is not null, case when $7::interval is null then 0 else 25 end,
          case when $7::interval is null then null else 26.34 end, case when $7::interval is null then null else 43.975 end,
          case when $7::interval is null then null else $8 end
   returning id`,
  [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, staff, F.CUST_M, startIn, travel, ADDRESS])).rows[0].id;
const setStatus = (who, id, status) => as(db, who, 'select set_booking_status($1, $2)', [id, status]);
const cancel = id => setStatus(F.CUST_M, id, 'cancelled_by_customer');
const row = async id => (await db.query('select status, late_cancel from bookings where id = $1', [id])).rows[0];

async function reset() {
  await db.query('delete from notifications');
  await db.query('delete from bookings');
  await db.query('delete from booking_groups');
  await db.query('update businesses set cancel_free_hours = 2 where id in ($1, $2)', [F.BARBER, F.SALON]);
}

// ---------------------------------------------------------------- cancelling a home visit
test('a shop visit still counts its free window from the start (Review Focus 1)', async () => {
  try {
    const early = await insertAt('2 hours 1 minute');
    await cancel(early);
    assert.deepEqual(await row(early), { status: 'cancelled_by_customer', late_cancel: false });
    const late = await insertAt('1 hour 59 minutes');
    await cancel(late);
    assert.deepEqual(await row(late), { status: 'cancelled_by_customer', late_cancel: true });
    // until its start, whatever the busy time says
    const soon = await insertAt('5 minutes');
    await cancel(soon);
    assert.deepEqual(await row(soon), { status: 'cancelled_by_customer', late_cancel: true });
    const started = await insertAt('-1 minute');
    await expectCode(cancel(started), 'too_late');
    assert.equal((await row(started)).status, 'confirmed');
  } finally { await reset(); }
});

test('a home visit 2 hours away with 30 minutes\' travel is past a 2-hour free window (Review Focus 2)', async () => {
  try {
    const twoHours = await insertAt('2 hours', '30 minutes');
    await cancel(twoHours);
    assert.deepEqual(await row(twoHours), { status: 'cancelled_by_customer', late_cancel: true });
    // free while the departure is more than 2 hours away
    const free = await insertAt('2 hours 31 minutes', '30 minutes');
    await cancel(free);
    assert.deepEqual(await row(free), { status: 'cancelled_by_customer', late_cancel: false });
    const late = await insertAt('2 hours 29 minutes', '30 minutes');
    await cancel(late);
    assert.deepEqual(await row(late), { status: 'cancelled_by_customer', late_cancel: true });
    // a home visit with no travel time counts from its start, like a shop visit
    const noTravel = await insertAt('2 hours 1 minute', '0 minutes');
    await cancel(noTravel);
    assert.deepEqual(await row(noTravel), { status: 'cancelled_by_customer', late_cancel: false });
  } finally { await reset(); }
});

test('once the staff member has left, the customer can no longer cancel a home visit', async () => {
  try {
    const left = await insertAt('20 minutes', '30 minutes');
    await expectCode(cancel(left), 'too_late');
    assert.deepEqual(await row(left), { status: 'confirmed', late_cancel: false });
    // a minute before leaving it still can be cancelled (late)
    const leaving = await insertAt('31 minutes', '30 minutes', F.S2);
    await cancel(leaving);
    assert.deepEqual(await row(leaving), { status: 'cancelled_by_customer', late_cancel: true });
  } finally { await reset(); }
});

test('the business may still cancel or mark a home visit as before', async () => {
  try {
    const left = await insertAt('20 minutes', '30 minutes');
    await expectCode(setStatus(F.OWNER, left, 'completed'), 'too_early');
    await setStatus(F.OWNER, left, 'cancelled_by_business');
    assert.equal((await row(left)).status, 'cancelled_by_business');
    const started = await insertAt('-10 minutes', '30 minutes');
    await setStatus(F.OWNER, started, 'completed');
    assert.equal((await row(started)).status, 'completed');
  } finally { await reset(); }
});

// A group at the salon for Customer G: Reem (the booker herself) and Lama (a guest), one after the other, both carrying
// the booker's number as create_group_booking stores them. `travel` makes both rows home visits.
async function insertGroup(firstIn, travel = null) {
  const gid = (await db.query(`insert into booking_groups (business_id, booked_by, arrangement) values ($1, $2, 'sequence')
    returning id`, [F.SALON, CUST_G])).rows[0].id;
  for (const [name, self, offset] of [['Reem', true, '0 minutes'], ['Lama', false, '5 hours']]) {
    await db.query(
      `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone,
         person_gender, starts_at, ends_at, busy_from, busy_until, price, group_id, at_home, travel_fee, home_lat, home_lng,
         home_address)
       select $1, $2, $3, $4, $5, $6, $7, $8, 'female',
              now() + $9::interval + $10::interval, now() + $9::interval + $10::interval + interval '3 hours',
              now() + $9::interval + $10::interval - coalesce($11::interval, interval '0'),
              now() + $9::interval + $10::interval + interval '3 hours' + coalesce($11::interval, interval '0'), 1500, $12,
              $11::interval is not null, 0,
              case when $11::interval is null then null else 26.31 end, case when $11::interval is null then null else 43.96 end,
              case when $11::interval is null then null else 'Home' end`,
      [F.SALON, F.SALON_SECTION, F.BRIDAL, F.ARTIST, CUST_G, self, name, BOOKER_PHONE, firstIn, offset, travel, gid]);
  }
  return gid;
}
const groupRows = async gid => (await db.query(
  'select id, person_name, status, late_cancel from bookings where group_id = $1 order by starts_at', [gid])).rows;

test('a group of home visits counts its free window from the group\'s first departure', async () => {
  try {
    // first start 2 h 30 away: outside the 2-hour window; but the first departure (1 h before) is inside it
    const home = await insertGroup('2 hours 30 minutes', '1 hour');
    const [, lama] = await groupRows(home);
    await as(db, CUST_G, `select set_booking_status($1, 'cancelled_by_customer')`, [lama.id]);
    for (const r of await groupRows(home)) assert.deepEqual([r.status, r.late_cancel], ['cancelled_by_customer', true], r.person_name);
  } finally { await reset(); }
  try {
    // the same group in the shop is still free to cancel (counted from its first start)
    const shop = await insertGroup('2 hours 30 minutes');
    const [, lama] = await groupRows(shop);
    await as(db, CUST_G, `select set_booking_status($1, 'cancelled_by_customer')`, [lama.id]);
    for (const r of await groupRows(shop)) assert.deepEqual([r.status, r.late_cancel], ['cancelled_by_customer', false], r.person_name);
  } finally { await reset(); }
});

// ---------------------------------------------------------------- my_bookings
test('my_bookings ends each row with busy_from: the departure for a home visit, the start in the shop', async () => {
  try {
    const home = await insertAt('3 hours', '30 minutes');
    const shop = await insertAt('5 hours', null, F.S2);
    const r = await as(db, F.CUST_M, 'select * from my_bookings()');
    // 0037 adds pet_id after busy_from (34-pets); 0043 site_visit after it (40-site-visits); 0063 district_en (59)
    assert.deepEqual(r.fields.map(f => f.name).slice(-7), ['group_id', 'group_size', 'group_arrangement', 'busy_from', 'pet_id',
      'site_visit', 'district_en']);
    const byId = Object.fromEntries(r.rows.map(x => [x.id, x]));
    assert.equal(byId[home].busy_from.getTime(), byId[home].starts_at.getTime() - 30 * 60_000);
    assert.equal(byId[shop].busy_from.getTime(), byId[shop].starts_at.getTime());
    // the grants are as before
    await expectVisitorRefused(as(db, null, 'select * from my_bookings()'));
    const g = (await db.query(`select has_function_privilege('anon', 'my_bookings(boolean, int, int)', 'execute') a,
      has_function_privilege('authenticated', 'my_bookings(boolean, int, int)', 'execute') u`)).rows[0];
    assert.deepEqual(g, { a: false, u: true });
  } finally { await reset(); }
});

// ---------------------------------------------------------------- client history
test('a client\'s history leaves out group guests: the booker\'s own row only (Review Focus 5)', async () => {
  try {
    const gid = await insertGroup('3 days');
    // a group the booker is not part of: only guests
    const guestsOnly = (await db.query(`insert into booking_groups (business_id, booked_by, arrangement) values ($1, $2, 'together')
      returning id`, [F.SALON, CUST_G])).rows[0].id;
    await db.query(
      `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone,
         person_gender, starts_at, ends_at, busy_until, price, group_id)
       values ($1, $2, $3, $4, $5, false, 'Dana', $6, 'female', now() + interval '5 days', now() + interval '5 days 3 hours',
               now() + interval '5 days 3 hours', 1500, $7)`,
      [F.SALON, F.SALON_SECTION, F.BRIDAL, F.ARTIST, CUST_G, BOOKER_PHONE, guestsOnly]);
    // a single booking for the same number
    const single = (await db.query(
      `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, person_name, person_phone,
         person_gender, starts_at, ends_at, busy_until, price)
       values ($1, $2, $3, $4, $5, 'Customer G', $6, 'female', now() + interval '7 days', now() + interval '7 days 3 hours',
               now() + interval '7 days 3 hours', 1500) returning id`,
      [F.SALON, F.SALON_SECTION, F.BRIDAL, F.ARTIST, CUST_G, BOOKER_PHONE])).rows[0].id;

    const hist = (await as(db, F.OWNER2, 'select * from client_history($1, $2)', [F.SALON, '0500000077'])).rows;
    const reem = (await groupRows(gid)).find(r => r.person_name === 'Reem');
    assert.deepEqual(hist.map(r => r.id), [single, reem.id]);
    for (const r of hist) assert.ok(!['Lama', 'Dana'].includes(r.person_name), r.person_name);
    // the client list agrees: one client, the booker's own visits only
    const clients = (await as(db, F.OWNER2, 'select * from business_clients($1)', [F.SALON])).rows;
    assert.deepEqual(clients.map(c => [c.phone, c.upcoming]), [[BOOKER_PHONE, 2]]);
    // the result columns and the owner-only rule are as before
    await expectCode(as(db, F.STAFF_USER, 'select * from client_history($1, $2)', [F.SALON, BOOKER_PHONE]), 'forbidden');
    await expectVisitorRefused(as(db, null, 'select * from client_history($1, $2)', [F.SALON, BOOKER_PHONE]));
    const r = await as(db, F.OWNER2, 'select * from client_history($1, $2)', [F.SALON, BOOKER_PHONE]);
    // 0037 adds the visit's pet at the end (34-pets)
    assert.deepEqual(r.fields.map(f => f.name), [
      'id', 'service_id', 'service_name_ar', 'service_name_en', 'staff_id', 'staff_name', 'room_id', 'starts_at', 'ends_at',
      'busy_until', 'status', 'source', 'person_first_name', 'person_name', 'person_phone', 'person_gender', 'notes', 'price',
      'late_cancel', 'conflict', 'busy_from', 'at_home', 'travel_fee', 'home_address', 'home_lat', 'home_lng',
      'pet_id', 'pet_species']);
  } finally { await reset(); }
});
