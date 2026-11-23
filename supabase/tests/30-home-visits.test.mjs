import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
const at = local => new Date(ry(local));
const ms = local => at(local).getTime();

const SHOP = { lat: 26.3260, lng: 43.9750 };   // the barber, in Buraydah
const NEAR = { lat: 26.3400, lng: 43.9750 };   // about 1.6 km north of the shop
const FAR = { lat: 24.7136, lng: 46.6753 };    // Riyadh, about 320 km away
const ADDRESS = 'حي الريان، شارع ١٢، منزل ٤';

// More men to book with, so the three-per-business limit and "one place at a time" never get in the way.
const uid = n => `00000000-0000-0000-0000-0000000000${n}`;
const CUST_A = uid('a1'), CUST_B = uid('a2'), CUST_D = uid('a3');
for (const [id, name, phone] of [[CUST_A, 'Customer A', '+966500000011'], [CUST_B, 'Customer B', null],
                                 [CUST_D, 'Customer D', '+966500000066']]) {
  await db.query('insert into auth.users (id, phone, phone_confirmed_at) values ($1, $2, now())', [id, phone]);
  await db.query(`update profiles set full_name = $2, gender = 'male', phone = $3 where id = $1`, [id, name, phone]);
}

// a visit in the shop, called exactly as the app did before home visits existed
const shop = async (who, start, staff = null, svc = F.HAIRCUT) =>
  (await as(db, who, 'select create_booking($1, $2, $3) as id', [svc, ry(start), staff])).rows[0].id;
const home = async (who, start, staff = null, o = {}) => (await as(db, who,
  'select create_booking($1, $2, $3, p_at_home => $4, p_home_lat => $5, p_home_lng => $6, p_home_address => $7) as id',
  [o.svc ?? F.HAIRCUT, ry(start), staff, true,
   'lat' in o ? o.lat : NEAR.lat, 'lng' in o ? o.lng : NEAR.lng, 'address' in o ? o.address : ADDRESS])).rows[0].id;
const walkIn = async (start, staff) =>
  (await as(db, F.OWNER, 'select create_walk_in($1, $2, $3) as id', [F.HAIRCUT, staff, ry(start)])).rows[0].id;
const row = async id => (await db.query('select * from bookings where id = $1', [id])).rows[0];
const count = async () => (await db.query('select count(*)::int n from bookings')).rows[0].n;

const oldSlots = async (staff, day = '2030-01-06') => (await db.query(
  'select slot_start, staff_ids from available_slots($1, $2, $3, $4)', [F.HAIRCUT, day, 'male', staff])).rows;
const slots = async (staff, atHome, day = '2030-01-06') => (await db.query(
  'select slot_start, staff_ids from available_slots($1, $2, $3, $4, $5)', [F.HAIRCUT, day, 'male', staff, atHome])).rows;
const times = rows => rows.map(r => r.slot_start.getTime());
const has = (rows, local) => times(rows).includes(ms(local));
const check = async (staff, start, atHome) => (await db.query(
  'select _slot_check($1, $2, $3, $4, $5) as c', [F.HAIRCUT, staff, start, 'male', atHome])).rows[0].c;
const cal = async (who) => (await as(db, who, 'select * from business_bookings($1, $2, $3)',
  [F.BARBER, ry('2030-01-06 00:00'), ry('2030-01-08 00:00')])).rows;

async function homeOn(o = {}) {
  await db.query(`update businesses set home_visits = true, lat = $2, lng = $3, home_radius_km = $4, home_fee = $5,
                    home_travel_min = $6 where id = $1`,
    [F.BARBER, 'lat' in o ? o.lat : SHOP.lat, 'lng' in o ? o.lng : SHOP.lng, o.radius ?? 10, o.fee ?? 25, o.travel ?? 30]);
  await db.query('update services set home_visit = true where id = $1', [F.HAIRCUT]);
}
const s2Starts = t => db.query(`update shifts set start_time = $2 where staff_id = $1 and weekday = 0`, [F.S2, t]);
async function reset() {
  await db.query('delete from bookings');
  await db.query('delete from time_off');
  await db.query(`update businesses set home_visits = false, lat = null, lng = null, home_radius_km = 10, home_fee = 0,
                    home_travel_min = 30, min_notice_min = 0 where id = $1`, [F.BARBER]);
  await db.query('update services set home_visit = false, needs_room = false where id = $1', [F.HAIRCUT]);
  await s2Starts('16:00');
  await db.query('update staff set profile_id = null where id in ($1, $2)', [F.S1, F.S2]);
}

test('settings: defaults and ranges; only barbers and event services may offer home visits', async () => {
  try {
    const b = (await db.query('select home_visits, home_radius_km, home_fee, home_travel_min from businesses where id = $1',
      [F.BARBER])).rows[0];
    assert.deepEqual(b, { home_visits: false, home_radius_km: 10, home_fee: '0.00', home_travel_min: 30 });
    assert.equal((await db.query('select home_visit from services where id = $1', [F.HAIRCUT])).rows[0].home_visit, false);

    await expectCode(as(db, F.OWNER2, 'update businesses set home_visits = true where id = $1', [F.SPA]), 'invalid');
    await expectCode(db.query('update businesses set home_visits = true where id = $1', [F.SPA]), 'invalid');
    assert.equal((await db.query('select home_visits from businesses where id = $1', [F.SPA])).rows[0].home_visits, false);
    await as(db, F.OWNER2, 'update businesses set home_visits = true where id = $1', [F.SALON]);
    await as(db, F.OWNER, 'update businesses set home_visits = true, home_radius_km = 50, home_fee = 500, home_travel_min = 120 where id = $1', [F.BARBER]);
    await as(db, F.OWNER, 'update services set home_visit = true where id = $1', [F.HAIRCUT]);

    for (const set of ['home_radius_km = 0', 'home_radius_km = 51', 'home_fee = -1', 'home_fee = 500.01',
                       'home_travel_min = -1', 'home_travel_min = 121']) {
      await assert.rejects(db.query(`update businesses set ${set} where id = $1`, [F.BARBER]), /check constraint/, set);
    }
  } finally {
    await db.query('update businesses set home_visits = false where id = $1', [F.SALON]);
    await reset();
  }
});

test('shop visits are unchanged: same slots, no travel, no fee, rooms as before', async () => {
  try {
    const before = await oldSlots(F.S1);
    const beforeAny = await oldSlots(null);
    await homeOn();
    assert.deepEqual(await oldSlots(F.S1), before);
    assert.deepEqual(await slots(F.S1, false), before);
    assert.deepEqual(await oldSlots(null), beforeAny);
    const onDate = (await db.query(`select slot_start from slots_on_date($1, '2030-01-06', 'male', $2)`, [F.HAIRCUT, F.S1])).rows;
    const onDate5 = (await db.query(`select slot_start from slots_on_date($1, '2030-01-06', 'male', $2, false)`, [F.HAIRCUT, F.S1])).rows;
    assert.deepEqual(onDate5, onDate);

    const b = await row(await shop(F.CUST_M, '2030-01-06 10:00', F.S1));
    assert.deepEqual(b.busy_from, at('2030-01-06 10:00'));
    assert.deepEqual(b.busy_until, at('2030-01-06 10:30'));
    assert.equal(b.at_home, false);
    assert.equal(b.travel_fee, '0.00');
    assert.equal(b.price, '40.00');
    assert.deepEqual([b.home_lat, b.home_lng, b.home_address], [null, null, null]);

    // home arguments are ignored on a visit in the shop
    const quiet = (await as(db, CUST_A, `select create_booking($1, $2, $3, p_at_home => false, p_home_lat => 1, p_home_lng => 2,
      p_home_address => 'x') as id`, [F.HAIRCUT, ry('2030-01-06 11:00'), F.S1])).rows[0].id;
    const q = await row(quiet);
    assert.deepEqual([q.at_home, q.home_lat, q.home_lng, q.home_address, q.travel_fee], [false, null, null, null, '0.00']);
    assert.deepEqual(q.busy_from, at('2030-01-06 11:00'));

    const w = await row(await walkIn('2030-01-06 16:00', F.S2));
    assert.deepEqual(w.busy_from, at('2030-01-06 16:00'));
    assert.equal(w.at_home, false);

    const spa = await row(await shop(CUST_A, '2030-01-06 10:00', F.TM, F.MASSAGE_M));
    assert.equal(spa.room_id, F.RM1);
    assert.deepEqual(spa.busy_from, at('2030-01-06 10:00'));
  } finally { await reset(); }
});

test('busy_from defaults to the start on a direct insert and moves with the start', async () => {
  try {
    const r = (await db.query(
      `insert into bookings (business_id, section_id, service_id, staff_id, person_name, person_gender, source,
                             starts_at, ends_at, busy_until, price)
       values ($1, $2, $3, $4, 'x', 'male', 'walk_in', $5, $6, $6, 40) returning id, busy_from`,
      [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, ry('2030-01-06 09:00'), ry('2030-01-06 09:30')])).rows[0];
    assert.deepEqual(r.busy_from, at('2030-01-06 09:00'));
    const moved = (await db.query(`update bookings set starts_at = starts_at - interval '1 day', ends_at = ends_at - interval '1 day',
      busy_until = busy_until - interval '1 day' where id = $1 returning busy_from`, [r.id])).rows[0];
    assert.deepEqual(moved.busy_from, at('2030-01-05 09:00'));
    await assert.rejects(db.query(`update bookings set busy_from = starts_at + interval '1 minute' where id = $1`, [r.id]),
      /check constraint/);
  } finally { await reset(); }
});

test('a home visit stores the address, the fee and the travel time around the service', async () => {
  try {
    await homeOn();
    await s2Starts('15:00');
    const b = await row(await home(F.CUST_M, '2030-01-06 16:00', F.S2));
    assert.equal(b.at_home, true);
    assert.deepEqual(b.busy_from, at('2030-01-06 15:30'));
    assert.deepEqual(b.starts_at, at('2030-01-06 16:00'));
    assert.deepEqual(b.ends_at, at('2030-01-06 16:30'));
    assert.deepEqual(b.busy_until, at('2030-01-06 17:00'));
    assert.equal(b.price, '40.00');
    assert.equal(b.travel_fee, '25.00');
    assert.equal(b.home_address, ADDRESS);
    assert.equal(b.home_lat, NEAR.lat);
    assert.equal(b.home_lng, NEAR.lng);
    assert.equal(b.room_id, null);

    // moving the booking keeps its travel time
    const moved = (await db.query(`update bookings set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour',
      busy_until = busy_until + interval '1 hour' where id = $1 returning busy_from`, [b.id])).rows[0];
    assert.deepEqual(moved.busy_from, at('2030-01-06 16:30'));
  } finally { await reset(); }
});

test('travel blocks the calendar: no shop booking, walk-in or other visit fits into it', async () => {
  try {
    await homeOn();
    await s2Starts('15:00');
    const before = await oldSlots(F.S2);
    for (const t of ['15:30', '16:00', '16:30', '17:00']) assert.ok(has(before, `2030-01-06 ${t}`), t);

    await home(F.CUST_M, '2030-01-06 16:00', F.S2);           // busy 15:30–17:00
    const after = await oldSlots(F.S2);
    for (const t of ['15:30', '16:00', '16:30']) assert.equal(has(after, `2030-01-06 ${t}`), false, t);
    assert.ok(has(after, '2030-01-06 17:00'));

    await expectCode(shop(CUST_A, '2030-01-06 15:30', F.S2), 'staff_busy');
    await expectCode(shop(CUST_A, '2030-01-06 16:30', F.S2), 'staff_busy');
    await expectCode(walkIn('2030-01-06 15:30', F.S2), 'staff_busy');   // wholly inside the trip there
    await expectCode(walkIn('2030-01-06 16:30', F.S2), 'staff_busy');   // wholly inside the trip back
    await assert.rejects(db.query(
      `insert into bookings (business_id, section_id, service_id, staff_id, person_name, person_gender, source,
                             starts_at, ends_at, busy_until, price)
       values ($1, $2, $3, $4, 'x', 'male', 'walk_in', $5, $6, $6, 40)`,
      [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S2, ry('2030-01-06 15:35'), ry('2030-01-06 15:50')]),
      /bookings_staff_no_overlap/);
    // another home visit's trip there would start before this one's trip back ends
    await expectCode(home(CUST_A, '2030-01-06 17:00', F.S2), 'staff_busy');
    // the trip may run through a prayer; the service itself may not
    await expectCode(home(CUST_A, '2030-01-06 17:30', F.S2), 'prayer');
    const second = await row(await home(CUST_A, '2030-01-06 18:00', F.S2));
    assert.deepEqual(second.busy_from, at('2030-01-06 17:30'));
    const later = await oldSlots(F.S2);
    assert.ok(has(later, '2030-01-06 17:00'), 'ends exactly when the next trip starts');
    assert.equal(has(later, '2030-01-06 18:30'), false);
    assert.ok(has(later, '2030-01-06 19:30'));
    assert.equal(await count(), 2);
  } finally { await reset(); }
});

test('refusals: not offered, no business location, out of area, missing address; nothing stored', async () => {
  try {
    await expectCode(home(F.CUST_M, '2030-01-06 17:00', F.S1), 'home_unavailable');
    assert.equal((await slots(F.S1, true)).length, 0);
    await homeOn();
    await db.query('update services set home_visit = false where id = $1', [F.HAIRCUT]);
    await expectCode(home(F.CUST_M, '2030-01-06 17:00', F.S1), 'home_unavailable');
    await expectCode(home(F.CUST_M, '2030-01-06 17:00'), 'home_unavailable');
    assert.equal((await slots(F.S1, true)).length, 0);
    assert.equal(await check(F.S1, ry('2030-01-06 17:00'), true), 'home_unavailable');

    await homeOn({ lat: null, lng: null });
    await expectCode(home(F.CUST_M, '2030-01-06 17:00', F.S1), 'no_location');
    assert.equal((await slots(F.S1, true)).length, 0);
    assert.equal(await check(F.S1, ry('2030-01-06 17:00'), true), 'no_location');

    await homeOn();
    await expectCode(home(F.CUST_M, '2030-01-06 17:00', F.S1, FAR), 'out_of_area');
    await homeOn({ radius: 1 });
    await expectCode(home(F.CUST_M, '2030-01-06 17:00', F.S1), 'out_of_area');
    await homeOn({ radius: 2 });
    await expectCode(home(F.CUST_M, '2030-01-06 17:00', F.S1, { address: '' }), 'address_required');
    await expectCode(home(F.CUST_M, '2030-01-06 17:00', F.S1, { address: '   ' }), 'address_required');
    await expectCode(home(F.CUST_M, '2030-01-06 17:00', F.S1, { address: null }), 'address_required');
    await expectCode(home(F.CUST_M, '2030-01-06 17:00', F.S1, { address: 'ب'.repeat(301) }), 'too_long');
    await expectCode(home(F.CUST_M, '2030-01-06 17:00', F.S1, { lat: null }), 'invalid');
    await expectCode(home(F.CUST_M, '2030-01-06 17:00', F.S1, { lng: null }), 'invalid');
    await expectCode(home(F.CUST_M, '2030-01-06 17:00', F.S1, { lat: 91 }), 'invalid');
    assert.equal(await count(), 0);

    const ok = await row(await home(F.CUST_M, '2030-01-06 17:00', F.S1, { address: `  ${'ب'.repeat(300)}  ` }));
    assert.equal(ok.home_address, 'ب'.repeat(300));
    assert.equal(await count(), 1);
  } finally { await reset(); }
});

test('travel before the shift start, or the busy time past the shift end, makes the slot unavailable', async () => {
  try {
    await homeOn();                                               // S2 works 16:00–22:00
    const atHome = await slots(F.S2, true);
    const inShop = await slots(F.S2, false);
    assert.equal(has(atHome, '2030-01-06 16:00'), false);
    assert.ok(has(inShop, '2030-01-06 16:00'));
    assert.ok(has(atHome, '2030-01-06 16:30'));
    assert.ok(has(atHome, '2030-01-06 21:00'));
    assert.equal(has(atHome, '2030-01-06 21:30'), false);
    assert.ok(has(inShop, '2030-01-06 21:30'));
    assert.deepEqual(atHome.at(-1).slot_start, at('2030-01-06 21:00'));
    assert.equal(await check(F.S2, ry('2030-01-06 16:00'), true), 'not_on_shift');
    assert.equal(await check(F.S2, ry('2030-01-06 21:30'), true), 'not_on_shift');
    await expectCode(home(F.CUST_M, '2030-01-06 16:00', F.S2), 'not_on_shift');
    await expectCode(home(F.CUST_M, '2030-01-06 21:30', F.S2), 'not_on_shift');
    await expectCode(home(F.CUST_M, '2030-01-06 16:00'), 'not_on_shift');

    // prayer applies to the service time only, as in the shop
    assert.equal(await check(F.S2, ry('2030-01-06 17:15'), true), 'prayer');
    assert.equal(has(atHome, '2030-01-06 17:30'), false);
    assert.ok(has(atHome, '2030-01-06 18:00'), 'the trip there runs through maghrib');
    assert.ok(has(atHome, '2030-01-06 19:30'), 'the trip there runs through isha');

    // an overnight shift (S1, 16:00–01:00): the trip back must end by 01:00
    const night = await slots(F.S1, true);
    assert.ok(has(night, '2030-01-07 00:00'));
    assert.equal(has(night, '2030-01-07 00:30'), false);
    assert.ok(has(await slots(F.S1, false), '2030-01-07 00:30'));

    // time off during the trip there
    await db.query('insert into time_off (business_id, staff_id, starts_at, ends_at) values ($1, $2, $3, $4)',
      [F.BARBER, F.S2, ry('2030-01-06 16:30'), ry('2030-01-06 17:00')]);
    assert.equal(await check(F.S2, ry('2030-01-06 17:00'), true), 'time_off');
    assert.equal(await check(F.S2, ry('2030-01-06 17:00'), false), null);

    // the notice counts from when the staff member has to leave
    await db.query('update businesses set min_notice_min = 30 where id = $1', [F.BARBER]);
    const soon = (await db.query(`select now() + interval '45 minutes' t`)).rows[0].t;
    assert.equal(await check(F.S2, soon, true), 'too_soon');
    assert.notEqual(await check(F.S2, soon, false), 'too_soon');

    // slots_on_date passes the choice through
    const onDate = (await db.query(`select slot_start from slots_on_date($1, '2030-01-06', 'male', $2, true)`,
      [F.HAIRCUT, F.S2])).rows;
    assert.deepEqual(times(onDate), times(await slots(F.S2, true)));
  } finally { await reset(); }
});

test('home visits never take a room', async () => {
  try {
    await homeOn();
    await db.query('update services set needs_room = true where id = $1', [F.HAIRCUT]);   // the barber has no rooms
    assert.equal((await slots(F.S1, false)).length, 0);
    assert.ok((await slots(F.S1, true)).length > 0);
    await expectCode(shop(F.CUST_M, '2030-01-06 17:00', F.S1), 'no_room');
    const b = await row(await home(F.CUST_M, '2030-01-06 17:00', F.S1));
    assert.equal(b.room_id, null);
  } finally { await reset(); }
});

test('"needs attention" covers the travel time', async () => {
  try {
    await homeOn();
    const id = await home(F.CUST_M, '2030-01-06 17:00', F.S2);   // busy 16:30–18:00
    const conflict = async () => (await cal(F.OWNER)).find(r => r.id === id).conflict;
    assert.equal(await conflict(), false);
    await db.query('insert into time_off (business_id, staff_id, starts_at, ends_at) values ($1, $2, $3, $4)',
      [F.BARBER, F.S2, ry('2030-01-06 16:30'), ry('2030-01-06 16:45')]);
    assert.equal(await conflict(), true, 'time off during the trip there');
    await db.query('delete from time_off');
    await s2Starts('16:45');
    assert.equal(await conflict(), true, 'the shift now starts after the trip there');
  } finally { await reset(); }
});

test('privacy: the location is shown only to the owner, the assigned staff member and the customer', async () => {
  try {
    await homeOn();
    await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S2]);
    const a = await home(CUST_A, '2030-01-06 17:00', F.S1);
    const b = await home(CUST_B, '2030-01-06 18:00', F.S2);

    const owner = await cal(F.OWNER);
    for (const r of owner) {
      assert.equal(r.at_home, true);
      assert.equal(Number(r.travel_fee), 25);
      assert.equal(r.home_address, ADDRESS);
      assert.equal(r.home_lat, NEAR.lat);
      assert.equal(r.home_lng, NEAR.lng);
    }
    assert.deepEqual(owner.find(r => r.id === a).busy_from, at('2030-01-06 16:30'));

    const staff = await cal(F.STAFF_USER);
    const own = staff.find(r => r.id === b), other = staff.find(r => r.id === a);
    assert.equal(own.home_address, ADDRESS);
    assert.equal(own.home_lat, NEAR.lat);
    assert.deepEqual([other.home_address, other.home_lat, other.home_lng], [null, null, null]);
    assert.equal(other.at_home, true);
    assert.equal(Number(other.travel_fee), 25);
    assert.deepEqual(other.busy_from, at('2030-01-06 16:30'));

    const mine = (await as(db, CUST_A, 'select * from my_bookings()')).rows;
    assert.equal(mine.length, 1);
    assert.equal(mine[0].at_home, true);
    assert.equal(Number(mine[0].travel_fee), 25);
    assert.equal(mine[0].home_address, ADDRESS);
    assert.equal(mine[0].home_lat, NEAR.lat);
    assert.equal(mine[0].home_lng, NEAR.lng);

    const hist = (await as(db, F.OWNER, 'select * from client_history($1, $2)', [F.BARBER, '+966500000011'])).rows;
    assert.equal(hist.length, 1);
    assert.equal(hist[0].home_address, ADDRESS);
    assert.equal(hist[0].at_home, true);
    assert.equal(Number(hist[0].travel_fee), 25);

    // direct reads stay with the row rules: the customer, the owner and the assigned staff member
    assert.deepEqual((await as(db, CUST_B, 'select id from bookings')).rows.map(r => r.id), [b]);
    assert.deepEqual((await as(db, F.STAFF_USER, 'select id from bookings')).rows.map(r => r.id), [b]);
    assert.equal((await as(db, F.CUST_M, 'select id from bookings')).rows.length, 0);
  } finally { await reset(); }
});

test('account deletion removes the home location with the person', async () => {
  try {
    await homeOn();
    const upcoming = await home(CUST_D, '2030-01-06 17:00', F.S1);
    const insert = (start, by, forSelf, name, phone) => db.query(
      `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone,
                             person_gender, source, busy_from, starts_at, ends_at, busy_until, price, at_home, home_lat,
                             home_lng, home_address, travel_fee)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 'male', 'app', ${start} - interval '30 minutes', ${start},
               ${start} + interval '30 minutes', ${start} + interval '1 hour', 40, true, $9, $10, $11, 25)
       returning id`,
      [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, by, forSelf, name, phone, NEAR.lat, NEAR.lng, ADDRESS]).then(r => r.rows[0].id);
    const past = await insert(`now() - interval '3 days'`, CUST_D, true, 'Customer D', '+966500000066');
    const guest = await insert(`now() - interval '4 days'`, CUST_D, false, 'ضيف', '+966500000077');
    const forThem = await insert(`'2030-01-06T20:00:00+03:00'::timestamptz`, CUST_A, false, 'أخي', '+966500000066');

    await as(db, CUST_D, 'select delete_my_account()');

    const loc = async id => {
      const r = await row(id);
      return [r.home_lat, r.home_lng, r.home_address];
    };
    assert.equal((await row(upcoming)).status, 'cancelled_by_customer');
    assert.deepEqual(await loc(upcoming), [null, null, null]);
    assert.deepEqual(await loc(past), [null, null, null]);
    assert.equal((await row(past)).person_name, 'عميل محذوف');
    assert.deepEqual(await loc(guest), [null, null, null]);
    assert.equal((await row(guest)).person_name, 'ضيف');
    // an upcoming visit someone else booked for them is that person's appointment: it stands
    assert.deepEqual(await loc(forThem), [NEAR.lat, NEAR.lng, ADDRESS]);
    assert.equal((await row(upcoming)).at_home, true);
  } finally { await reset(); }
});
