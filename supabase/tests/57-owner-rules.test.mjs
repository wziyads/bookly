import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);
const DAY = '2030-01-06'; // a Sunday: S1 works 16:00-01:00, S2 16:00-22:00
const CUST_M2 = '00000000-0000-0000-0000-000000000801';
await db.query('insert into auth.users (id, phone, phone_confirmed_at) values ($1, null, null)', [CUST_M2]);
await db.query(`update profiles set full_name = 'Customer M2', gender = 'male' where id = $1`, [CUST_M2]);
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const setStatus = (who, id, st) => as(db, who, 'select set_booking_status($1, $2)', [id, st]);

const insertBooking = async (o) => (await one(
  `insert into bookings (business_id, section_id, service_id, staff_id, person_name, person_gender, source, booked_by,
     starts_at, ends_at, busy_until, price, status, group_id)
   values ($1, $2, $3, $4, $5, 'male', $6, $7, $8, $9, $9, 30, $10, $11) returning id`,
  [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, o.staff, o.name ?? 'P', o.source ?? 'app', o.by ?? F.CUST_M,
   new Date(ry(`${DAY} ${o.at}`)), new Date(new Date(ry(`${DAY} ${o.at}`)).getTime() + 30 * 60000), o.status ?? 'confirmed',
   o.group ?? null])).id;
const reset = async () => {
  await db.query('delete from notifications');
  await db.query('delete from bookings');
  await db.query('delete from booking_groups');
  await db.query('update staff set profile_id = null where id in ($1, $2)', [F.S1, F.S2]);
};

// ---------------------------------------------------------------- 1. a staff member cancels only their own people
test('a staff member cancelling a group cancels only their own people; the owner cancels all', async () => {
  try {
    await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
    const mk = async () => {
      const g = (await one(`insert into booking_groups (business_id, booked_by, arrangement) values ($1, $2, 'together') returning id`,
        [F.BARBER, F.CUST_M])).id;
      const mine = await insertBooking({ staff: F.S1, at: '17:00', group: g, name: 'Mine' });
      const theirs = await insertBooking({ staff: F.S2, at: '17:00', group: g, name: 'Theirs' });
      const mine2 = await insertBooking({ staff: F.S1, at: '18:00', group: g, name: 'Mine2' });
      return { g, mine, theirs, mine2 };
    };
    const statuses = async (g) => (await db.query(
      'select person_name, status::text from bookings where group_id = $1 order by person_name', [g.g])).rows.map(r => `${r.person_name}:${r.status}`);
    const g1 = await mk();
    await setStatus(F.STAFF_USER, g1.mine, 'cancelled_by_business');
    assert.deepEqual(await statuses(g1), ['Mine:cancelled_by_business', 'Mine2:cancelled_by_business', 'Theirs:confirmed']);
    // the colleague's own person is not theirs to cancel through this staff member
    await expectCode(setStatus(F.STAFF_USER, g1.theirs, 'cancelled_by_business'), 'forbidden');
    // the booker is told once, as a single cancel is
    assert.equal((await db.query(`select 1 from notifications where kind = 'cancelled_by_business' and user_id = $1 and channel = 'push'`,
      [F.CUST_M])).rows.length, 1);
    await reset();
    await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
    const g2 = await mk();
    await setStatus(F.OWNER, g2.mine, 'cancelled_by_business');
    assert.deepEqual(await statuses(g2), ['Mine:cancelled_by_business', 'Mine2:cancelled_by_business', 'Theirs:cancelled_by_business']);
  } finally { await reset(); }
});

// ---------------------------------------------------------------- 2. a no-show frees the time in the app too
test('a no-show no longer blocks an app booking or its slot; confirmed and completed still do; walk-ins unchanged', async () => {
  const slotAt = async (staff) => (await db.query('select slot_start, staff_ids from slots_on_date($1, $2, $3, $4)',
    [F.HAIRCUT, DAY, 'male', staff])).rows.some(r => r.slot_start.getTime() === new Date(ry(`${DAY} 17:00`)).getTime());
  const app = (who, staff) => as(db, who, 'select create_booking($1, $2, $3, null, null, $4) as id',
    [F.HAIRCUT, ry(`${DAY} 17:00`), staff, 'male']);
  try {
    const k = await insertBooking({ staff: F.S1, at: '17:00', name: 'Blocker' });
    for (const st of ['confirmed', 'completed']) {
      await db.query('update bookings set status = $2 where id = $1', [k, st]);
      assert.equal(await slotAt(F.S1), false, st);
      await expectCode(app(CUST_M2, F.S1), 'staff_busy');
    }
    await db.query(`update bookings set status = 'no_show' where id = $1`, [k]);
    assert.equal(await slotAt(F.S1), true, 'the no-show time is offered');
    const made = (await app(CUST_M2, F.S1)).rows[0].id;
    assert.equal((await one('select status::text s from bookings where id = $1', [made])).s, 'confirmed');
    // two live bookings still never overlap: the new one blocks again, and the no-show cannot be turned back
    await expectCode(app(F.CUST_M, F.S1), 'staff_busy');
    await assert.rejects(db.query(`update bookings set status = 'completed' where id = $1`, [k]),
      (e) => /bookings_staff_no_overlap/.test(e.message));
    // walk-ins: a no-show frees the time for a walk-in as before
    await db.query('delete from bookings');
    const w = await insertBooking({ staff: F.S2, at: '17:00', name: 'Blocker2', status: 'no_show' });
    await as(db, F.OWNER, 'select create_walk_in($1, $2, $3, $4)', [F.HAIRCUT, F.S2, new Date(ry(`${DAY} 17:00`)), 'Walker']);
    assert.ok(w);
  } finally { await reset(); }
});

// ---------------------------------------------------------------- 3. a never-approved owner can delete the account
test('packages of a pending business do not block deleting the account; approved ones still do', async () => {
  const uid = n => `00000000-0000-0000-0000-00000000090${n}`;
  const mkOwner = async (n, status) => {
    await db.query('insert into auth.users (id, phone, phone_confirmed_at) values ($1, $2, now())', [uid(n), `+96650000091${n}`]);
    const b = (await one(`insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves, status)
      values ($1, 'spa', 'Biz', $2, '1010000000', 'both', $3) returning id`, [uid(n), F.BURAYDAH, status])).id;
    const sec = (await one(`select id from sections where business_id = $1 and gender = 'male'`, [b])).id;
    const sv = (await one(`insert into services (business_id, section_id, name_ar, duration_min, price)
      values ($1, $2, 'Svc', 30, 50) returning id`, [b, sec])).id;
    await db.query(`insert into packages (business_id, phone, person_name, service_id, sessions_total) values ($1, '+966511111111', 'X', $2, 5)`, [b, sv]);
    return b;
  };
  const pending = await mkOwner(1, 'pending');
  const rejected = await mkOwner(2, 'rejected');
  const approved = await mkOwner(3, 'approved');
  const suspended = await mkOwner(4, 'suspended');
  for (const [n, b] of [[1, pending], [2, rejected]]) {
    await as(db, uid(n), 'select delete_my_account()');
    assert.equal((await db.query('select 1 from businesses where id = $1', [b])).rows.length, 0);
    assert.equal((await db.query('select 1 from packages where business_id = $1', [b])).rows.length, 0);
    assert.equal((await db.query('select 1 from auth.users where id = $1', [uid(n)])).rows.length, 0);
  }
  for (const [n, b] of [[3, approved], [4, suspended]]) {
    await expectCode(as(db, uid(n), 'select delete_my_account()'), 'owns_business');
    assert.equal((await db.query('select 1 from businesses where id = $1', [b])).rows.length, 1);
  }
});

// ---------------------------------------------------------------- 1b. the booker's notice follows each cancel action
test('the booker gets one notice per cancel action; a partial cancel says so', async () => {
  const notices = async () => (await db.query(
    `select id from notifications where kind = 'cancelled_by_business' and channel = 'push' and user_id = $1 order by created_at, id`,
    [F.CUST_M])).rows.map(r => r.id);
  const text = async (id, loc) => {
    await db.query('update profiles set locale = $2 where id = $1', [F.CUST_M, loc]);
    return (await one('select body from _notif_text($1, now())', [id])).body;
  };
  const mk = async () => {
    const g = (await one(`insert into booking_groups (business_id, booked_by, arrangement) values ($1, $2, 'together') returning id`,
      [F.BARBER, F.CUST_M])).id;
    const a = await insertBooking({ staff: F.S1, at: '17:00', group: g, name: 'A' });
    const b = await insertBooking({ staff: F.S2, at: '17:00', group: g, name: 'B' });
    const c = await insertBooking({ staff: F.S2, at: '18:00', group: g, name: 'C' });
    return { a, b, c };
  };
  try {
    await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
    const g = await mk();
    await setStatus(F.STAFF_USER, g.a, 'cancelled_by_business'); // 1 of 3
    let n = await notices();
    assert.equal(n.length, 1);
    assert.match(await text(n[0], 'en'), /cancelled part of your booking .*\(1 of 3\)\. The rest of your group is still booked\. Sorry about that\./);
    assert.match(await text(n[0], 'ar'), /^أُلغي جزء من حجزك لدى .*\(١ من ٣\)\. باقي المجموعة ما زال محجوزًا\. نعتذر عن ذلك\.$/);
    await setStatus(F.OWNER, g.b, 'cancelled_by_business'); // the remaining 2
    n = await notices();
    assert.equal(n.length, 2, 'a separate cancel tells again');
    const whole = await text(n[1], 'en');
    assert.match(whole, /cancelled your booking .*\(group of 3\)\. Sorry about that\./);
    assert.doesNotMatch(whole, /part of/);
    await reset();
    await db.query('delete from notifications');
    const h = await mk();
    await setStatus(F.OWNER, h.a, 'cancelled_by_business'); // a whole group at once
    assert.equal((await notices()).length, 1);
  } finally { await db.query(`update profiles set locale = 'ar' where id = $1`, [F.CUST_M]); await reset(); }
});
