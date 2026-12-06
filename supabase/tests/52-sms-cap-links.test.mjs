import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 35 (0056): a guest's SMS is capped at 3 bookings per booker per 24 hours; a service's or staff member's links are
// saved in one transaction by set_service_staff / set_staff_services.
const db = await makeDb();
const F = await seedFixture(db);
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const call = (who, sql, p = []) => as(db, who, sql, p);

// ---------------------------------------------------------------- the SMS cap
/** An app booking written straight into the table (the trigger is what is under test). */
async function book(by, { forSelf = false, phone = '+966500000077', hours = 72 } = {}) {
  const start = `now() + interval '${hours} hours'`;
  return (await one(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone, person_gender,
       source, starts_at, ends_at, busy_until, price, status)
     values ($1, $2, $3, $4, $5, $6, 'ضيف', $7, 'male', 'app', ${start}, ${start} + interval '30 minutes',
             ${start} + interval '30 minutes', 40, 'confirmed') returning id`,
    [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, by, forSelf, phone])).id;
}
const queued = async id => (await db.query(
  `select kind::text, channel from notifications where booking_id = $1 order by kind, channel`, [id])).rows.map(r => `${r.kind}:${r.channel}`);
const smsOf = async id => (await queued(id)).filter(k => k.endsWith(':sms'));
const GUEST_SMS = ['guest_booked:sms', 'reminder_24h:sms', 'reminder_2h:sms'];

beforeEach(async () => {
  await db.exec('delete from notifications; delete from bookings');
});

test('three guest bookings by one booker queue the guest SMS; the 4th queues none, but still pushes', async () => {
  for (let i = 0; i < 3; i++) assert.deepEqual(await smsOf(await book(F.CUST_M, { hours: 72 + i })), GUEST_SMS);
  const fourth = await book(F.CUST_M, { hours: 80 });
  assert.deepEqual(await smsOf(fourth), []);
  const rows = await queued(fourth);
  for (const k of ['booking_confirmed:push', 'new_booking:push', 'reminder_24h:push', 'reminder_2h:push']) assert.ok(rows.includes(k), k);
  assert.ok(!rows.includes('guest_booked:sms'));
});

test('a cancelled guest booking still counts, and bookings older than 24 hours do not', async () => {
  const ids = [];
  for (let i = 0; i < 3; i++) ids.push(await book(F.CUST_M, { hours: 72 + i }));
  await db.query(`update bookings set status = 'cancelled_by_customer' where id = $1`, [ids[0]]);
  assert.deepEqual(await smsOf(await book(F.CUST_M, { hours: 90 })), []);
  await db.query(`update notifications set created_at = now() - interval '25 hours' where kind = 'guest_booked'`);
  assert.deepEqual(await smsOf(await book(F.CUST_M, { hours: 91 })), GUEST_SMS);
});

test('another booker is not affected, and neither are self bookings of a capped booker', async () => {
  for (let i = 0; i < 4; i++) await book(F.CUST_M, { hours: 72 + i });
  assert.deepEqual(await smsOf(await book(F.CUST_F, { hours: 100 })), GUEST_SMS);
  const own = await smsOf(await book(F.CUST_M, { forSelf: true, phone: '+966500000044', hours: 101 }));
  assert.deepEqual(own, ['booking_confirmed:sms', 'reminder_24h:sms', 'reminder_2h:sms']);
});

// ---------------------------------------------------------------- the links
const OWNER = F.OWNER;
const links = async (col, id) => (await db.query(`select ${col === 'service' ? 'staff_id' : 'service_id'} as x from staff_services where ${col}_id = $1 order by 1`, [id])).rows.map(r => r.x).sort();
const HC2 = (await one(
  `insert into services (business_id, section_id, name_ar, duration_min, buffer_min, price) values ($1, $2, 'لحية', 15, 0, 20) returning id`,
  [F.BARBER, F.BARBER_SECTION])).id;

test('set_service_staff replaces the service\'s staff in one call; duplicates and an empty list are fine', async () => {
  assert.deepEqual(await links('service', F.HAIRCUT), [F.S1, F.S2].sort());
  await call(OWNER, 'select set_service_staff($1, $2::uuid[])', [F.HAIRCUT, [F.S2, F.S2]]);
  assert.deepEqual(await links('service', F.HAIRCUT), [F.S2]);
  await call(OWNER, 'select set_service_staff($1, $2::uuid[])', [F.HAIRCUT, [F.S1, F.S2]]);
  assert.deepEqual(await links('service', F.HAIRCUT), [F.S1, F.S2].sort());
  await call(OWNER, 'select set_service_staff($1, $2::uuid[])', [HC2, []]);
  assert.deepEqual(await links('service', HC2), []);
});

test('set_staff_services replaces the staff member\'s services in one call', async () => {
  await call(OWNER, 'select set_staff_services($1, $2::uuid[])', [F.S1, [HC2, HC2]]);
  assert.deepEqual(await links('staff', F.S1), [HC2]);
  await call(OWNER, 'select set_staff_services($1, $2::uuid[])', [F.S1, [F.HAIRCUT, HC2]]);
  assert.deepEqual(await links('staff', F.S1), [F.HAIRCUT, HC2].sort());
  await call(OWNER, 'select set_staff_services($1, $2::uuid[])', [F.S1, [F.HAIRCUT]]);
  assert.deepEqual(await links('staff', F.S1), [F.HAIRCUT]);
});

test('a foreign id is invalid and nothing changes (including a staff and service of different sections)', async () => {
  const before = await links('service', F.HAIRCUT);
  await expectCode(call(OWNER, 'select set_service_staff($1, $2::uuid[])', [F.HAIRCUT, [F.S2, F.TM]]), 'invalid');
  await expectCode(call(OWNER, 'select set_service_staff($1, $2::uuid[])', [F.HAIRCUT, [F.S2, null]]), 'invalid');
  assert.deepEqual(await links('service', F.HAIRCUT), before);
  await expectCode(call(OWNER, 'select set_staff_services($1, $2::uuid[])', [F.S1, [HC2, F.MASSAGE_M]]), 'invalid');
  assert.deepEqual(await links('staff', F.S1), [F.HAIRCUT]);
  // the same business, another section: the table's own check refuses it and the whole call is undone
  const WOMEN = (await one(`select id from sections where business_id = $1 and gender = 'female'`, [F.BARBER]))?.id;
  if (WOMEN) {
    const other = (await one(`insert into services (business_id, section_id, name_ar, duration_min, buffer_min, price) values ($1, $2, 'x', 15, 0, 1) returning id`, [F.BARBER, WOMEN])).id;
    await expectCode(call(OWNER, 'select set_staff_services($1, $2::uuid[])', [F.S1, [HC2, other]]), 'invalid');
    assert.deepEqual(await links('staff', F.S1), [F.HAIRCUT]);
  }
});

test('only the business\'s owner: signed out, another owner, a customer and staff; an unknown id is forbidden', async () => {
  const before = await links('service', F.HAIRCUT);
  await expectVisitorRefused(call(null, 'select set_service_staff($1, $2::uuid[])', [F.HAIRCUT, []]));
  await expectVisitorRefused(call(null, 'select set_staff_services($1, $2::uuid[])', [F.S1, []]));
  for (const who of [F.OWNER2, F.CUST_M, F.STAFF_USER]) {
    await expectCode(call(who, 'select set_service_staff($1, $2::uuid[])', [F.HAIRCUT, []]), 'forbidden');
    await expectCode(call(who, 'select set_staff_services($1, $2::uuid[])', [F.S1, []]), 'forbidden');
  }
  await expectCode(call(OWNER, 'select set_service_staff($1, $2::uuid[])', [uid(900), []]), 'forbidden');
  await expectCode(call(OWNER, 'select set_staff_services($1, $2::uuid[])', [uid(900), []]), 'forbidden');
  assert.deepEqual(await links('service', F.HAIRCUT), before);
});

test('a site visit: its staff are refused here, and a staff member\'s visit link is neither dropped nor added', async () => {
  const V_OWNER = uid(98);
  await db.query('insert into auth.users (id) values ($1)', [V_OWNER]);
  const V = (await one(
    `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status, venue_type,
       max_days_ahead, slot_interval_min, min_notice_min, closes_for_prayer, prayer_minutes, cancel_free_hours)
     values ($1, 'venue', 'قاعة', 'Hall', $2, '1010000098', 'both', 'approved', 'hall', 36500, 30, 0, false, 30, 48) returning id`,
    [V_OWNER, F.BURAYDAH])).id;
  const MEN = (await one(`select id from sections where business_id = $1 and gender = 'male'`, [V])).id;
  const sup = (await one(`insert into staff (business_id, section_id, name, gender) values ($1, $2, 'سعد', 'male') returning id`, [V, MEN])).id;
  const sup2 = (await one(`insert into staff (business_id, section_id, name, gender) values ($1, $2, 'علي', 'male') returning id`, [V, MEN])).id;
  await call(V_OWNER, 'select set_site_visits($1, true, 30, $2::uuid[])', [V, [sup]]);
  const VISIT = (await one(`select id from services where business_id = $1 and kind = 'site_visit'`, [V])).id;
  const ORD = (await one(`insert into services (business_id, section_id, name_ar, duration_min, buffer_min, price) values ($1, $2, 'ضيافة', 30, 0, 50) returning id`, [V, MEN])).id;
  await expectCode(call(V_OWNER, 'select set_service_staff($1, $2::uuid[])', [VISIT, [sup, sup2]]), 'forbidden');
  assert.deepEqual(await links('service', VISIT), [sup]);
  // saving the receiving staff member's services leaves the visit link; sending the visit id adds nothing
  await call(V_OWNER, 'select set_staff_services($1, $2::uuid[])', [sup, [ORD]]);
  assert.deepEqual(await links('staff', sup), [ORD, VISIT].sort());
  await call(V_OWNER, 'select set_staff_services($1, $2::uuid[])', [sup2, [ORD, VISIT]]);
  assert.deepEqual(await links('staff', sup2), [ORD]);
  await call(V_OWNER, 'select set_staff_services($1, $2::uuid[])', [sup, []]);
  assert.deepEqual(await links('staff', sup), [VISIT]);
});

test('privileges: clients may execute both functions, anon and public may not (Plan 53), and there are no overloads', async () => {
  for (const fn of ['set_service_staff', 'set_staff_services']) {
    const r = await one(
      `select count(*)::int n, bool_and(has_function_privilege('anon', p.oid, 'execute')) a, bool_and(has_function_privilege('authenticated', p.oid, 'execute')) u,
              bool_and(prosecdef) d, bool_and(coalesce(proconfig::text, '') like '%search_path=public%') s
         from pg_proc p where proname = $1 and pronamespace = 'public'::regnamespace`, [fn]);
    assert.deepEqual([r.n, r.a, r.u, r.d, r.s], [1, false, true, true, true], fn);
    const pub = await one(`select exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                            where p.proname = $1 and a.grantee = 0) as x`, [fn]);
    assert.equal(pub.x, false, fn);
  }
});
