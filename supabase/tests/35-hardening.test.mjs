import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 15 (0038): advisor hardening. The eight flagged RLS policies call auth.uid() once per statement
// ((select auth.uid())) instead of once per row, with the same rows allowed and denied; the two flagged helpers have
// a fixed search_path; foreign keys on hot paths are indexed.
const db = await makeDb();
const F = await seedFixture(db);

// ------------------------------------------------------------------ data for the access matrix
// STAFF_USER is the linked member of S1 (Barber); CUST_NOGENDER is the linked member of P1 at the pending business,
// so the is_business_staff() branches have something to see.
await db.query('update staff set profile_id = $1 where id = $2', [F.STAFF_USER, F.S1]);
const PENDING_SECTION = (await db.query('select id from sections where business_id = $1', [F.PENDING_BIZ])).rows[0].id;
F.P1 = (await db.query(
  `insert into staff (business_id, section_id, name, gender, profile_id) values ($1,$2,'P1','male',$3) returning id`,
  [F.PENDING_BIZ, PENDING_SECTION, F.CUST_NOGENDER])).rows[0].id;

const booking = async (biz, sec, svc, staff, by, start, room = null) => (await db.query(
  `insert into bookings (business_id, section_id, service_id, staff_id, room_id, booked_by, person_name, person_gender,
     starts_at, ends_at, busy_until, price)
   values ($1,$2,$3,$4,$5,$6,'x','male',$7,$7::timestamptz + interval '30 minutes',$7::timestamptz + interval '30 minutes',1)
   returning id`, [biz, sec, svc, staff, room, by, ry(start)])).rows[0].id;
const B = {
  [await booking(F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, F.CUST_M, '2030-01-06 16:00')]: 'm-barber-s1',
  [await booking(F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S2, F.CUST_F, '2030-01-06 17:00')]: 'f-barber-s2',
  [await booking(F.SPA, F.SPA_M, F.MASSAGE_M, F.TM, F.CUST_M, '2030-01-06 10:00', F.RM1)]: 'm-spa-tm',
};

for (const [biz, staff, reason] of [
  [F.BARBER, null, 'barber-closed'], [F.BARBER, F.S1, 'barber-s1'], [F.BARBER, F.S2, 'barber-s2'],
  [F.SPA, null, 'spa-closed'], [F.PENDING_BIZ, null, 'pending-closed'],
]) {
  await db.query('insert into time_off (business_id, staff_id, starts_at, ends_at, reason) values ($1,$2,$3,$4,$5)',
    [biz, staff, ry('2030-01-08 09:00'), ry('2030-01-08 12:00'), reason]);
}

// What a caller sees of a table, as sorted labels; 'denied' when the role may not select from it at all.
const LABEL = {
  profiles: 'select full_name as l from profiles',
  businesses: 'select name_ar as l from businesses',
  staff: 'select name as l from staff',
  bookings: 'select id as l from bookings',
  time_off: 'select reason as l from time_off',
};
const seen = async (uid, table) => {
  try {
    return (await as(db, uid, LABEL[table])).rows.map(r => B[r.l] ?? r.l).sort();
  } catch (e) {
    if (/permission denied/.test(e.message)) return 'denied';
    throw e;
  }
};

const ACTORS = ['anon', 'CUST_M', 'CUST_F', 'CUST_NOGENDER', 'OWNER', 'OWNER2', 'STAFF_USER', 'ADMIN'];
const uidOf = a => (a === 'anon' ? null : F[a]);
const PUBLIC_BIZ = ['Barber', 'Salon', 'Spa'];
const ALL_BIZ = ['Barber', 'Pending', 'Salon', 'Spa'];
const ALL_PROFILES = ['Admin', 'Customer F', 'Customer M', 'Customer X', 'Owner One', 'Owner Two', 'Staff User'];

// Read access as it stood before 0038 (this file passed unchanged against 0001–0036).
const EXPECTED = {
  profiles: { // profiles_read: own row, or admin
    anon: 'denied', CUST_M: ['Customer M'], CUST_F: ['Customer F'], CUST_NOGENDER: ['Customer X'],
    OWNER: ['Owner One'], OWNER2: ['Owner Two'], STAFF_USER: ['Staff User'], ADMIN: ALL_PROFILES,
  },
  businesses: { // businesses_read: approved, own, active linked staff, or admin
    anon: PUBLIC_BIZ, CUST_M: PUBLIC_BIZ, CUST_F: PUBLIC_BIZ, CUST_NOGENDER: ALL_BIZ,
    OWNER: PUBLIC_BIZ, OWNER2: ALL_BIZ, STAFF_USER: PUBLIC_BIZ, ADMIN: ALL_BIZ,
  },
  staff: { // staff_read: owner, the linked member's own row, or admin
    anon: 'denied', CUST_M: [], CUST_F: [], CUST_NOGENDER: ['P1'],
    OWNER: ['S1', 'S2'], OWNER2: ['Artist', 'P1', 'TF', 'TM'], STAFF_USER: ['S1'],
    ADMIN: ['Artist', 'P1', 'S1', 'S2', 'TF', 'TM'],
  },
  bookings: { // bookings_read: booker, owner, the active linked staff member assigned, or admin
    anon: 'denied', CUST_M: ['m-barber-s1', 'm-spa-tm'], CUST_F: ['f-barber-s2'], CUST_NOGENDER: [],
    OWNER: ['f-barber-s2', 'm-barber-s1'], OWNER2: ['m-spa-tm'], STAFF_USER: ['m-barber-s1'],
    ADMIN: ['f-barber-s2', 'm-barber-s1', 'm-spa-tm'],
  },
  time_off: { // time_off_read: owner, admin, or active linked staff (business-wide rows and their own)
    anon: 'denied', CUST_M: [], CUST_F: [], CUST_NOGENDER: ['pending-closed'],
    OWNER: ['barber-closed', 'barber-s1', 'barber-s2'], OWNER2: ['pending-closed', 'spa-closed'],
    STAFF_USER: ['barber-closed', 'barber-s1'],
    ADMIN: ['barber-closed', 'barber-s1', 'barber-s2', 'pending-closed', 'spa-closed'],
  },
};

for (const table of Object.keys(EXPECTED)) {
  test(`read policy on ${table}: each caller sees the same rows as before`, async () => {
    for (const a of ACTORS) {
      assert.deepEqual(await seen(uidOf(a), table), EXPECTED[table][a], `${table} as ${a}`);
    }
  });
}

test('deactivated linked staff keep their own staff row and lose bookings, time off and the pending business', async () => {
  try {
    await db.query('update staff set active = false where id = any($1)', [[F.S1, F.P1]]);
    assert.deepEqual(await seen(F.STAFF_USER, 'staff'), ['S1']);
    assert.deepEqual(await seen(F.STAFF_USER, 'bookings'), []);
    assert.deepEqual(await seen(F.STAFF_USER, 'time_off'), []);
    assert.deepEqual(await seen(F.STAFF_USER, 'businesses'), PUBLIC_BIZ);
    assert.deepEqual(await seen(F.CUST_NOGENDER, 'staff'), ['P1']);
    assert.deepEqual(await seen(F.CUST_NOGENDER, 'businesses'), PUBLIC_BIZ);
    assert.deepEqual(await seen(F.CUST_NOGENDER, 'time_off'), []);
  } finally {
    await db.query('update staff set active = true where id = any($1)', [[F.S1, F.P1]]);
  }
});

const rejects = (p, re) => assert.rejects(p, e => re.test(e.message));
const RLS = /row-level security/;
const DENIED = /permission denied/;

test('profiles_update: a user updates their own profile only', async () => {
  const set = (uid, id) => as(db, uid, `update profiles set full_name = full_name where id = $1`, [id]);
  for (const a of ACTORS.slice(1)) {
    assert.equal((await set(F[a], F[a])).affectedRows, 1, `${a} own row`);
    assert.equal((await set(F[a], F.CUST_F === F[a] ? F.CUST_M : F.CUST_F)).affectedRows, 0, `${a} other row`);
  }
  await rejects(set(null, F.CUST_M), DENIED);
  // with check: the row may not be moved to another id
  await rejects(as(db, F.CUST_M, 'update profiles set id = gen_random_uuid() where id = $1', [F.CUST_M]), RLS);
});

// _guard_business (BEFORE trigger) sets owner_id to the caller on a non-admin insert and refuses an owner change on
// update before the WITH CHECK runs, so the policies' own checks are also exercised with that trigger switched off.
const withoutGuard = async (fn) => {
  await db.exec('alter table businesses disable trigger guard_business');
  try { await fn(); } finally { await db.exec('alter table businesses enable trigger guard_business'); }
};

test('businesses_insert: a user inserts a business they own, never one owned by someone else', async () => {
  const insert = (uid, owner) => as(db, uid,
    `insert into businesses (owner_id, category_slug, name_ar, city_id, cr_number, serves)
     values ($1, 'barber', 'Inserted', $2, '1010123456', 'men') returning owner_id`, [owner, F.BURAYDAH]);
  try {
    assert.deepEqual((await insert(F.CUST_M, F.CUST_M)).rows, [{ owner_id: F.CUST_M }]);
    assert.deepEqual((await insert(F.CUST_M, F.CUST_F)).rows, [{ owner_id: F.CUST_M }]); // the guard makes it theirs
    assert.deepEqual((await insert(F.ADMIN, F.ADMIN)).rows, [{ owner_id: F.ADMIN }]);
    await rejects(insert(F.ADMIN, F.CUST_F), RLS); // admins skip the guard; the policy stops it
    await rejects(insert(null, F.CUST_M), DENIED);
    await withoutGuard(async () => {
      assert.deepEqual((await insert(F.OWNER, F.OWNER)).rows, [{ owner_id: F.OWNER }]);
      await rejects(insert(F.OWNER, F.OWNER2), RLS);
    });
  } finally {
    await db.query(`delete from businesses where name_ar = 'Inserted'`);
  }
});

test('businesses_update: only the owner updates a business, and cannot hand it to someone else', async () => {
  const touch = (uid, biz) => as(db, uid, 'update businesses set description = description where id = $1', [biz]);
  assert.equal((await touch(F.OWNER, F.BARBER)).affectedRows, 1);
  assert.equal((await touch(F.OWNER2, F.SPA)).affectedRows, 1);
  assert.equal((await touch(F.OWNER2, F.PENDING_BIZ)).affectedRows, 1);
  assert.equal((await touch(F.OWNER, F.SPA)).affectedRows, 0);
  assert.equal((await touch(F.STAFF_USER, F.BARBER)).affectedRows, 0);
  assert.equal((await touch(F.CUST_NOGENDER, F.PENDING_BIZ)).affectedRows, 0); // sees it, may not edit it
  assert.equal((await touch(F.ADMIN, F.BARBER)).affectedRows, 0);
  assert.equal((await touch(F.CUST_M, F.BARBER)).affectedRows, 0);
  await rejects(touch(null, F.BARBER), DENIED);
  // the owner may not move the row to another owner: the guard refuses it, and without the guard the WITH CHECK does
  const handOver = () => as(db, F.OWNER, 'update businesses set owner_id = $2 where id = $1', [F.BARBER, F.OWNER2]);
  await rejects(handOver(), /APP:forbidden/);
  await withoutGuard(() => rejects(handOver(), RLS));
  assert.equal((await db.query('select owner_id from businesses where id = $1', [F.BARBER])).rows[0].owner_id, F.OWNER);
});

// ------------------------------------------------------------------ definitions
// pg_policies text of each policy before 0038, with auth.uid() → (select auth.uid()) as the only change.
const S = '( SELECT auth.uid() AS uid)';
const POLICIES = {
  profiles_read: { table: 'profiles', cmd: 'SELECT', qual: `((id = ${S}) OR is_admin())`, with_check: null },
  profiles_update: { table: 'profiles', cmd: 'UPDATE', qual: `(id = ${S})`, with_check: `(id = ${S})` },
  businesses_read: {
    table: 'businesses', cmd: 'SELECT', with_check: null,
    qual: `((status = 'approved'::business_status) OR (owner_id = ${S}) OR is_business_staff(id) OR is_admin())`,
  },
  businesses_insert: { table: 'businesses', cmd: 'INSERT', qual: null, with_check: `(owner_id = ${S})` },
  businesses_update: { table: 'businesses', cmd: 'UPDATE', qual: `(owner_id = ${S})`, with_check: `(owner_id = ${S})` },
  staff_read: {
    table: 'staff', cmd: 'SELECT', with_check: null,
    qual: `(is_business_owner(business_id) OR (profile_id = ${S}) OR is_admin())`,
  },
  bookings_read: {
    table: 'bookings', cmd: 'SELECT', with_check: null,
    qual: `((booked_by = ${S}) OR is_business_owner(business_id) OR (EXISTS ( SELECT 1\n   FROM staff s\n`
      + `  WHERE ((s.id = bookings.staff_id) AND (s.profile_id = ${S}) AND s.active))) OR is_admin())`,
  },
  time_off_read: {
    table: 'time_off', cmd: 'SELECT', with_check: null,
    qual: `(is_business_owner(business_id) OR is_admin() OR (is_business_staff(business_id) AND ((staff_id IS NULL) `
      + `OR (EXISTS ( SELECT 1\n   FROM staff s\n  WHERE ((s.id = time_off.staff_id) AND (s.profile_id = ${S}) AND s.active))))))`,
  },
};

test('the eight policies call auth.uid() once per statement and are otherwise unchanged', async () => {
  const rows = (await db.query(
    `select policyname, tablename, cmd, permissive, roles::text, qual, with_check
       from pg_policies where schemaname = 'public' and policyname = any($1)`, [Object.keys(POLICIES)])).rows;
  assert.equal(rows.length, 8);
  for (const r of rows) {
    const p = POLICIES[r.policyname];
    assert.deepEqual(
      { table: r.tablename, cmd: r.cmd, permissive: r.permissive, roles: r.roles, qual: r.qual, with_check: r.with_check },
      { table: p.table, cmd: p.cmd, permissive: 'PERMISSIVE', roles: '{public}', qual: p.qual, with_check: p.with_check },
      r.policyname);
  }
});

test('no policy in public calls auth.*() or current_setting() per row', async () => {
  const rows = (await db.query(
    `select tablename || '.' || policyname as name, coalesce(qual, '') || ' ' || coalesce(with_check, '') as body
       from pg_policies where schemaname = 'public'`)).rows;
  const bare = rows.filter(r =>
    /\b(auth\.\w+|current_setting)\(/.test(r.body.replace(/\( SELECT (auth\.\w+|current_setting)\([^()]*\) AS \w+\)/g, '')))
    .map(r => r.name);
  assert.deepEqual(bare, []);
});

test('_ar_appointments and _first_name have a fixed search_path and the same results', async () => {
  const cfg = (await db.query(
    `select proname, proconfig from pg_proc
      where pronamespace = 'public'::regnamespace and proname in ('_ar_appointments', '_first_name') order by proname`)).rows;
  assert.deepEqual(cfg, [
    { proname: '_ar_appointments', proconfig: ['search_path=public, pg_temp'] },
    { proname: '_first_name', proconfig: ['search_path=public, pg_temp'] },
  ]);
  const r = (await db.query(
    `select _ar_appointments(1) a1, _ar_appointments(2) a2, _ar_appointments(3) a3, _ar_appointments(11) a11,
            _first_name('عبد الرحمن الأحمد') f1, _first_name('  Sara   Ali ') f2, _first_name(null) f3`)).rows[0];
  assert.deepEqual(r, { a1: 'موعد واحد', a2: 'موعدان', a3: '٣ مواعيد', a11: '١١ موعدًا', f1: 'عبد الرحمن', f2: 'Sara', f3: '' });
});

// ------------------------------------------------------------------ foreign-key indexes
const FK_INDEXES = {
  bookings_section_idx: ['bookings', 'section_id, business_id'],
  booking_groups_business_idx: ['booking_groups', 'business_id'],
  booking_groups_booked_by_idx: ['booking_groups', 'booked_by'],
  notifications_user_idx: ['notifications', 'user_id'],
  notifications_business_idx: ['notifications', 'business_id'],
  package_uses_package_idx: ['package_uses', 'package_id'],
  packages_service_idx: ['packages', 'service_id'],
  push_messages_notification_idx: ['push_messages', 'notification_id'],
  reviews_author_idx: ['reviews', 'author_id'],
  rooms_business_idx: ['rooms', 'business_id'],
  rooms_section_idx: ['rooms', 'section_id, business_id'],
  services_section_idx: ['services', 'section_id, business_id'],
  staff_section_idx: ['staff', 'section_id, business_id'],
  staff_services_service_idx: ['staff_services', 'service_id'],
  time_off_staff_idx: ['time_off', 'staff_id'],
};

test('the foreign keys on hot paths have an index', async () => {
  const rows = (await db.query(
    `select indexname, indexdef from pg_indexes where schemaname = 'public' and indexname = any($1)`,
    [Object.keys(FK_INDEXES)])).rows;
  const got = Object.fromEntries(rows.map(r => [r.indexname, r.indexdef]));
  for (const [name, [table, cols]] of Object.entries(FK_INDEXES)) {
    assert.equal(got[name], `CREATE INDEX ${name} ON public.${table} USING btree (${cols})`, name);
  }
});

test('every foreign key in public is indexed except businesses.category_slug and businesses.city_id', async () => {
  // A foreign key counts as indexed when some index starts with exactly its columns (any order among them).
  const rows = (await db.query(
    `select c.conrelid::regclass::text || '(' || array_to_string(array(
              select a.attname from unnest(c.conkey) k(n)
                join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n order by a.attname), ', ') || ')' as fk
       from pg_constraint c
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace
        and not exists (
          select 1 from pg_index i
           where i.indrelid = c.conrelid
             and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey
             and c.conkey @> (i.indkey::int2[])[0:cardinality(c.conkey) - 1])
      order by 1`)).rows.map(r => r.fk);
  // Left unindexed on purpose: every lookup by city or category also filters status = 'approved', which
  // businesses_status_city_idx (status, city_id) serves; categories and cities are small admin-only tables.
  assert.deepEqual(rows, ['businesses(category_slug)', 'businesses(city_id)']);
});
