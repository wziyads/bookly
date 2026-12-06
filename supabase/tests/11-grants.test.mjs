import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDb, as, ry } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

const db = await makeDb();
const F = await seedFixture(db);

const blocked = p => assert.rejects(p, e => /permission denied|row-level security/.test(e.message));
const count = async t => (await db.query(`select count(*)::int n from ${t}`)).rows[0].n;

// table -> privileges per role, as granted by 0013_grants.sql
const S = ['select'], ALL = ['select', 'insert', 'update', 'delete'];
const MATRIX = {
  cities:           { anon: S, authenticated: ALL },
  categories:       { anon: S, authenticated: ALL },
  calendar_periods: { anon: S, authenticated: ALL },
  prayer_times:     { anon: S, authenticated: ALL },
  profiles:         { anon: [], authenticated: ['select', 'update'] },
  businesses:       { anon: S, authenticated: ['select', 'insert', 'update'] },
  sections:         { anon: S, authenticated: S },
  staff:            { anon: [], authenticated: ALL },
  rooms:            { anon: S, authenticated: ALL },
  services:         { anon: S, authenticated: ALL },
  staff_services:   { anon: S, authenticated: ALL },
  shifts:           { anon: S, authenticated: ALL },
  shift_overrides:  { anon: S, authenticated: ALL },
  time_off:         { anon: [], authenticated: ALL },
  bookings:         { anon: [], authenticated: S },
  staff_public:     { anon: S, authenticated: S },
  client_notes:     { anon: [], authenticated: [] },
  business_photos:  { anon: S, authenticated: ['select', 'insert', 'delete'] },
  pets:             { anon: [], authenticated: ALL },
  // reviews and everything about reporting them (0031, 0067): closed, reached only through functions
  review_reports:   { anon: [], authenticated: [] },
  review_blocks:    { anon: [], authenticated: [] },
  review_words:     { anon: [], authenticated: [] },
  // reports of a business (0068): closed too
  business_reports: { anon: [], authenticated: [] },
  // days a person waits for (0069): closed too
  waiting_days:     { anon: [], authenticated: [] },
  // venues (0041): the config is public to read, written only through the owner's functions; venue bookings are closed
  venue_sessions:        { anon: S, authenticated: S },
  venue_prices:          { anon: S, authenticated: S },
  venue_price_overrides: { anon: S, authenticated: S },
  venue_addons:          { anon: S, authenticated: S },
  venue_terms:           { anon: S, authenticated: S },
};

test('table privileges match the least-privilege matrix exactly', async () => {
  const r = await db.query(`
    select c.relname t, g.role, array_agg(p.priv order by p.priv) privs
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      cross join (values ('anon'), ('authenticated')) g(role)
      cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) p(priv)
     where n.nspname = 'public' and c.relkind in ('r', 'v')
       and has_table_privilege(g.role, c.oid, p.priv)
     group by c.relname, g.role`);
  const actual = {};
  for (const { t, role, privs } of r.rows) (actual[t] ??= { anon: [], authenticated: [] })[role] = privs;
  const expected = {};
  for (const [t, v] of Object.entries(MATRIX)) {
    const roles = { anon: [...v.anon].sort(), authenticated: [...v.authenticated].sort() };
    if (roles.anon.length || roles.authenticated.length) expected[t] = roles;
  }
  assert.deepEqual(actual, expected);
});

test('tables created after 0013 get no client privileges by default', async () => {
  await db.exec('create table _later (id int)');
  const r = await db.query(`select has_table_privilege('anon', '_later', 'select') a,
                                   has_table_privilege('authenticated', '_later', 'select') b`);
  assert.deepEqual(r.rows[0], { a: false, b: false });
  await db.exec('drop table _later');
});

test('anon cannot insert a business, a staff row or a booking', async () => {
  const before = [await count('businesses'), await count('staff'), await count('bookings')];
  await blocked(as(db, null, `insert into businesses (owner_id, category_slug, city_id, name_ar, cr_number, serves)
    values ($1, 'barber', $2, 'x', '1', 'men')`, [F.OWNER, F.BURAYDAH]));
  await blocked(as(db, null, `insert into staff (business_id, section_id, name, gender) values ($1,$2,'x','male')`,
    [F.BARBER, F.BARBER_SECTION]));
  await blocked(as(db, null, `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, person_name,
      person_gender, starts_at, ends_at, busy_until, price)
    values ($1,$2,$3,$4,$5,'x','male',$6,$7,$7,1)`,
    [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S1, F.CUST_M, ry('2030-01-06 09:00'), ry('2030-01-06 09:30')]));
  assert.deepEqual([await count('businesses'), await count('staff'), await count('bookings')], before);
});

test('anon can read approved businesses and staff_public', async () => {
  const biz = (await as(db, null, 'select id from businesses')).rows.map(r => r.id).sort();
  const approved = (await db.query(`select id from businesses where status = 'approved'`)).rows.map(r => r.id).sort();
  assert.deepEqual(biz, approved);
  assert.ok(!biz.includes(F.PENDING_BIZ));
  const staff = await as(db, null, 'select id from staff_public where business_id = $1', [F.BARBER]);
  assert.equal(staff.rows.length, 2);
});

test('authenticated cannot insert, update or delete bookings or sections', async () => {
  const id = (await as(db, F.CUST_M, 'select create_booking($1,$2,$3) as id',
    [F.HAIRCUT, ry('2030-01-06 16:00'), F.S1])).rows[0].id;
  try {
    for (const uid of [F.CUST_M, F.OWNER, F.ADMIN]) {
      await blocked(as(db, uid, `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, person_name,
          person_gender, starts_at, ends_at, busy_until, price)
        values ($1,$2,$3,$4,$5,'x','male',$6,$7,$7,1)`,
        [F.BARBER, F.BARBER_SECTION, F.HAIRCUT, F.S2, uid, ry('2030-01-06 09:00'), ry('2030-01-06 09:30')]));
      await blocked(as(db, uid, `update bookings set status = 'completed' where id = $1`, [id]));
      await blocked(as(db, uid, 'delete from bookings where id = $1', [id]));
      await blocked(as(db, uid, `insert into sections (business_id, gender) values ($1,'female')`, [F.BARBER]));
      await blocked(as(db, uid, `update sections set gender = 'female' where business_id = $1`, [F.BARBER]));
      await blocked(as(db, uid, 'delete from sections where business_id = $1', [F.BARBER]));
    }
    assert.equal((await db.query('select status from bookings where id = $1', [id])).rows[0].status, 'confirmed');
    assert.equal(await count('bookings'), 1);
    assert.equal((await db.query('select count(*)::int n from sections where business_id = $1', [F.BARBER])).rows[0].n, 1);
  } finally { await db.query('delete from bookings'); }
});
