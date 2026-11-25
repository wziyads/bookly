import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, expectCode } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 32 (0054): business_clients says which clients are site visitors only (visitor, the last column); a linked staff
// member sees that the business is rejected or suspended but never the admin's reason, which is the owner's: my_businesses
// sends '' on staff rows, and businesses.status_note is not selectable by any client role (the owner reads it through
// my_businesses, admins through admin_businesses).
const db = await makeDb();
const F = await seedFixture(db);
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const V_OWNER = uid(98);
await db.query('insert into auth.users (id) values ($1)', [V_OWNER]);
const M_PHONE = '+966500000050';
const F_PHONE = '+966500000051';
await db.query('update profiles set phone = $2 where id = $1', [F.CUST_M, M_PHONE]);
await db.query('update profiles set phone = $2 where id = $1', [F.CUST_F, F_PHONE]);

const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const call = (who, sql, p = []) => as(db, who, sql, p);
const denied = p => assert.rejects(p, e => /permission denied/.test(e.message));

// A venue with site visits (as 47-visit-attention), received by one staff member on Sundays.
const V = (await one(
  `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, serves, status, venue_type,
     max_days_ahead, slot_interval_min, min_notice_min, closes_for_prayer, prayer_minutes, cancel_free_hours)
   values ($1, 'venue', 'قاعة الياسمين', 'Jasmine Hall', $2, '1010000098', 'both', 'approved', 'hall', 36500, 30, 0, false, 30, 48)
   returning id`, [V_OWNER, F.BURAYDAH])).id;
const MEN = (await one(`select id from sections where business_id = $1 and gender = 'male'`, [V])).id;
await call(V_OWNER, 'select save_venue_section($1, 300)', [MEN]);
const sup = (await one(
  `insert into staff (business_id, section_id, name, gender) values ($1, $2, 'سعد', 'male') returning id`, [V, MEN])).id;
await db.query(`insert into shifts (staff_id, weekday, start_time, end_time) values ($1, 0, '16:00', '22:00')`, [sup]);
await call(V_OWNER, 'select set_site_visits($1, true, 30, $2::uuid[])', [V, [sup]]);
const VISIT = (await one(`select id from services where business_id = $1 and section_id = $2 and kind = 'site_visit'`, [V, MEN])).id;
// An ordinary service at the same venue, written as the database owner (only the bookings rows matter to the clients list).
const ORDINARY = (await one(
  `insert into services (business_id, section_id, name_ar, duration_min, buffer_min, price) values ($1, $2, 'ضيافة', 30, 0, 50)
   returning id`, [V, MEN])).id;
const SUN = '2030-01-06';
const visit = (who, time) => call(who, 'select create_booking(p_service_id => $1, p_start => $2, p_staff_id => $3) as id',
  [VISIT, `${SUN}T${time}:00+03:00`, sup]);
const clientsOf = async (who, business) => (await call(who, 'select * from business_clients($1)', [business])).rows;

test('a client with only site visits is a visitor; any ordinary booking at that business makes them not one', async () => {
  await visit(F.CUST_M, '19:00');
  await visit(F.CUST_F, '19:30');
  // her ordinary booking at the same venue, cancelled: it still counts for her (the rows the list already counts)
  await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, person_name, person_phone, person_gender,
       starts_at, ends_at, busy_until, price, status)
     values ($1, $2, $3, $4, $5, 'Customer F', $6, 'female', $7::timestamptz, $7::timestamptz + interval '30 minutes',
             $7::timestamptz + interval '30 minutes', 50, 'cancelled_by_customer')`,
    [V, MEN, ORDINARY, sup, F.CUST_F, F_PHONE, `${SUN}T20:00:00+03:00`]);
  const rows = await clientsOf(V_OWNER, V);
  assert.deepEqual(rows.map(c => [c.phone, c.visitor]).sort(), [[M_PHONE, true], [F_PHONE, false]].sort());
  // the other columns are as before: a visitor is counted like any client
  const m = rows.find(c => c.phone === M_PHONE);
  assert.deepEqual([m.name, m.visits, m.no_shows, m.upcoming, m.last_visit, m.note], ['Customer M', 0, 0, 1, null, '']);
  // a completed visit stays a visit
  await db.query(`update bookings set status = 'completed' where service_id = $1 and person_phone = $2`, [VISIT, M_PHONE]);
  const done = (await clientsOf(V_OWNER, V)).find(c => c.phone === M_PHONE);
  assert.deepEqual([done.visits, done.visitor], [1, true]);
  // the search finds a visitor as before, with the flag
  assert.deepEqual((await call(V_OWNER, 'select phone, visitor from business_clients($1, $2)', [V, 'customer m'])).rows,
    [{ phone: M_PHONE, visitor: true }]);
  // a client of an ordinary business is never a visitor
  await call(F.CUST_M, 'select create_booking($1, $2, $3)', [F.HAIRCUT, `${SUN}T09:00:00+03:00`, F.S1]);
  assert.deepEqual((await clientsOf(F.OWNER, F.BARBER)).map(c => [c.phone, c.visitor]), [[M_PHONE, false]]);
});

test('business_clients: one function, the same columns with visitor last, the same grants and owner-only rule', async () => {
  const fns = (await db.query(
    `select p.oid::regprocedure::text sig, pg_get_function_result(p.oid) res, p.proacl::text[] acl, p.prosecdef, p.provolatile,
            p.proconfig
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'business_clients'`)).rows;
  assert.equal(fns.length, 1);
  const [f] = fns;
  assert.equal(f.sig, 'business_clients(uuid,text,integer,integer)');
  assert.equal(f.res, 'TABLE(phone text, name text, visits integer, no_shows integer, upcoming integer, '
    + 'last_visit timestamp with time zone, note text, visitor boolean)');
  assert.deepEqual([...f.acl].sort(), ['anon=X/postgres', 'authenticated=X/postgres', 'postgres=X/postgres']);
  assert.deepEqual([f.prosecdef, f.provolatile, f.proconfig], [true, 's', ['search_path=public']]);
  // an old build reads the first seven columns by name, in the same order; the extra one is ignored
  const r = await call(V_OWNER, 'select * from business_clients($1)', [V]);
  assert.deepEqual(r.fields.map(x => x.name),
    ['phone', 'name', 'visits', 'no_shows', 'upcoming', 'last_visit', 'note', 'visitor']);
  await expectCode(call(F.STAFF_USER, 'select * from business_clients($1)', [V]), 'forbidden');
  await expectCode(call(F.OWNER, 'select * from business_clients($1)', [V]), 'forbidden');
  await expectCode(call(null, 'select * from business_clients($1)', [V]), 'auth_required');
});

// The barber is suspended with a reason; its staff member S1 is linked to STAFF_USER.
const NOTE = 'فحص الشكاوى';
const suspended = async fn => {
  await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
  await call(F.ADMIN, 'select admin_set_business_status($1, $2, $3)', [F.BARBER, 'suspended', NOTE]);
  try { await fn(); } finally {
    await call(F.ADMIN, 'select admin_set_business_status($1, $2)', [F.BARBER, 'approved']);
    await db.query('update staff set profile_id = null where id = $1', [F.S1]);
  }
};

test('my_businesses: the owner gets the reason, a linked staff member the status without it', () => suspended(async () => {
  const mine = (await call(F.OWNER, 'select * from my_businesses()')).rows.find(r => r.business_id === F.BARBER);
  assert.deepEqual([mine.role, mine.status, mine.status_note], ['owner', 'suspended', NOTE]);
  const linked = (await call(F.STAFF_USER, 'select * from my_businesses()')).rows;
  assert.deepEqual(linked.map(r => [r.business_id, r.role, r.staff_id, r.status, r.status_note]),
    [[F.BARBER, 'staff', F.S1, 'suspended', '']]);
  // the admin's list still carries it
  const listed = (await call(F.ADMIN, 'select business_id, status_note from admin_businesses($1)', ['suspended'])).rows;
  assert.deepEqual(listed.find(r => r.business_id === F.BARBER), { business_id: F.BARBER, status_note: NOTE });
  // the function is unchanged otherwise: one of it, the same result type and grants
  const fns = (await db.query(
    `select pg_get_function_result(p.oid) res, p.proacl::text[] acl, p.prosecdef, p.provolatile, p.proconfig
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'my_businesses'`)).rows;
  assert.equal(fns.length, 1);
  assert.equal(fns[0].res,
    'TABLE(business_id uuid, name_ar text, name_en text, status business_status, role text, staff_id uuid, status_note text)');
  assert.deepEqual([...fns[0].acl].sort(), ['anon=X/postgres', 'authenticated=X/postgres', 'postgres=X/postgres']);
  assert.deepEqual([fns[0].prosecdef, fns[0].provolatile, fns[0].proconfig], [true, 's', ['search_path=public']]);
}));

test('businesses.status_note is not selectable by a client role; every other column is, as before', () => suspended(async () => {
  // a linked staff member still reads the business and its status, not the reason
  assert.deepEqual((await call(F.STAFF_USER, 'select id, status, category_slug from businesses where id = $1', [F.BARBER])).rows,
    [{ id: F.BARBER, status: 'suspended', category_slug: 'barber' }]);
  await denied(call(F.STAFF_USER, 'select status_note from businesses where id = $1', [F.BARBER]));
  await denied(call(F.STAFF_USER, 'select * from businesses where id = $1', [F.BARBER]));
  await denied(call(F.STAFF_USER, 'select b.id from businesses b where b.status_note <> $1', ['']));
  // nobody reads it from the table: the owner has my_businesses, admins admin_businesses (above)
  for (const who of [F.OWNER, F.ADMIN, F.CUST_M, null]) {
    await denied(call(who, 'select status_note from businesses where id = $1', [F.BARBER]));
  }
  // every other column, for both client roles (a column added later without its grant fails here)
  const cols = (await db.query(
    `select a.attname c, has_column_privilege('anon', 'businesses'::regclass, a.attnum, 'select') a,
            has_column_privilege('authenticated', 'businesses'::regclass, a.attnum, 'select') u
       from pg_attribute a where a.attrelid = 'businesses'::regclass and a.attnum > 0 and not a.attisdropped`)).rows;
  assert.ok(cols.length > 30);
  for (const c of cols) assert.deepEqual([c.c, c.a, c.u], [c.c, c.c !== 'status_note', c.c !== 'status_note']);
  // the writes the app makes still work: register (returning id), edit (returning id); the note stays closed to writes
  const id = (await call(F.CUST_F, `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves)
    values ($1, 'barber', 'جديد', $2, '1010000099', 'men') returning id`, [F.CUST_F, F.BURAYDAH])).rows[0].id;
  try {
    assert.equal((await call(F.CUST_F, `update businesses set name_en = 'New' where id = $1 returning id`, [id])).rows[0].id, id);
    await expectCode(call(F.CUST_F, `update businesses set status_note = 'x' where id = $1`, [id]), 'forbidden');
  } finally { await db.query('delete from businesses where id = $1', [id]); }
  // anon still lists approved businesses
  assert.ok((await call(null, 'select id from businesses')).rows.some(r => r.id === F.SPA));
}));
