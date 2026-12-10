import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeDb, as, expectCode, expectVisitorRefused } from './helpers.mjs';
import { seedFixture } from './fixture.mjs';

// Plan 14 (0039): pet records (vaccines, check-ups, treatments) closed to clients and read or written only through
// functions with the spec's access rules (§8.6 pet clinics, §3 anti-goal 4), and "due" reminders 7 days before and on
// the day through the notifications outbox.
const db = await makeDb();
const F = await seedFixture(db);
// Plan 58 (0070): a text may carry U+200E, U+200F, U+2068 and U+2069 for the phone's reading order; this test is about the words.
const bare = (s) => s.replace(/[\u200E\u200F\u2068\u2069]/g, '');
const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const VET_OWNER = uid(50); // owns clinic A
const VET2_OWNER = uid(51); // owns clinic B
const VET_STAFF = uid(52); // a vet linked to clinic A
const CUST_P = uid(53); // deletes the account
for (const [u, name] of [[VET_OWNER, 'Vet Owner'], [VET2_OWNER, 'Vet Two'], [VET_STAFF, 'Vet Staff'], [CUST_P, 'Customer P']]) {
  await db.query('insert into auth.users (id) values ($1)', [u]);
  await db.query('update profiles set full_name = $2 where id = $1', [u, name]);
}
await db.query(`update profiles set phone = '+966500000044' where id = $1`, [F.CUST_M]);
await db.query(`update profiles set phone = '+966500000066' where id = $1`, [CUST_P]);

// Fakes for the two HTTP wrappers (as in 25-notifications): requests are recorded.
await db.exec(`
  create table fake_requests (id bigserial primary key, url text, body jsonb);
  create or replace function _http_post(p_url text, p_body jsonb) returns bigint language sql as $$
    insert into fake_requests (url, body) values (p_url, p_body) returning id $$;
  create or replace function _http_response(p_id bigint) returns table (status_code int, body jsonb) language sql as $$
    select null::int, null::jsonb where false $$;
`);

// Two listed pet clinics, each with a vet and a check-up.
const clinic = async (owner, ar, en, cr) => {
  const id = (await db.query(
    `insert into businesses (owner_id, category_slug, name_ar, name_en, city_id, cr_number, vet_licence, serves, status,
       closes_for_prayer, slot_interval_min, min_notice_min, max_days_ahead)
     values ($1, 'pet_clinic', $2, $3, $4, $5, 'VET-' || $5, 'both', 'approved', false, 30, 0, 36500) returning id`,
    [owner, ar, en, F.BURAYDAH, cr])).rows[0].id;
  const sec = (await db.query(`select id from sections where business_id = $1 and gender = 'male'`, [id])).rows[0].id;
  const vet = (await db.query(
    `insert into staff (business_id, section_id, name, gender, show_photo) values ($1, $2, 'Vet', 'male', false) returning id`,
    [id, sec])).rows[0].id;
  const svc = (await db.query(
    `insert into services (business_id, section_id, name_ar, duration_min, price) values ($1, $2, 'Check-up', 30, 100) returning id`,
    [id, sec])).rows[0].id;
  await db.query('insert into staff_services (staff_id, service_id) values ($1, $2)', [vet, svc]);
  return { id, sec, vet, svc };
};
const A = await clinic(VET_OWNER, 'عيادة الرفق', 'Rifq Clinic', '1010000050');
const B = await clinic(VET2_OWNER, 'عيادة النخيل', 'Palm Clinic', '1010000051');
const A_STAFF = (await db.query(
  `insert into staff (business_id, section_id, name, gender, show_photo, profile_id) values ($1, $2, 'Vet Staff', 'male', false, $3)
   returning id`, [A.id, A.sec, VET_STAFF])).rows[0].id;

const one = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const addPet = async (who, name, species = 'cat') => (await as(db, who,
  `insert into pets (name, species, size) values ($1, $2, 'small') returning id`, [name, species])).rows[0].id;
const CAT = await addPet(F.CUST_M, 'Misho');
const DOG = await addPet(F.CUST_M, 'Rex', 'dog');
const F_PET = await addPet(F.CUST_F, 'Loulou', 'bird');

// Riyadh's calendar: day(0) is today there, day(-30) thirty days ago.
const day = async n => (await one(`select ((now() at time zone 'Asia/Riyadh')::date + $1::int)::text as d`, [n])).d;
const TODAY = await day(0);
const TODAY0 = `(date_trunc('day', now() at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh')`; // 00:00 today, Riyadh

// A visit of a pet at a clinic, stored directly (start and cancelled-at are SQL, relative to now).
let slot = 0;
const visit = async (c, pet, start, status = 'completed', cancelledAt = null) => {
  slot += 1; // a different vet slot each time, so the overlap rule never fires
  const s = `(${start}) + interval '${slot} seconds'`;
  return (await db.query(
    `insert into bookings (business_id, section_id, service_id, staff_id, booked_by, for_self, person_name, person_phone,
       source, starts_at, ends_at, busy_until, price, status, cancelled_at, pet_id)
     select $1, $2, $3, $4, p.owner_id, false, p.name, '+966500000044', 'app', ${s}, ${s} + interval '1 second',
       ${s} + interval '1 second', 100, $5, ${cancelledAt ?? 'null'}, p.id
       from pets p where p.id = $6 returning id`, [c.id, c.sec, c.svc, c.vet, status, pet])).rows[0].id;
};

// A record's fields, with defaults for those not given (null is passed as null).
const fields = r => [['kind', 'vaccine'], ['name', 'داء الكلب'], ['given', TODAY], ['due', null], ['note', '']]
  .map(([k, d]) => (k in r ? r[k] : d));
const saveOwner = (who, pet, r = {}, id = null) => as(db, who,
  'select save_pet_record($1, $2, $3, $4, $5, $6, $7) as id', [pet, ...fields(r), id]).then(x => x.rows[0].id);
const saveClinic = (who, c, pet, r = {}, id = null) => as(db, who,
  'select save_clinic_record($1, $2, $3, $4, $5, $6, $7, $8) as id', [c.id, pet, ...fields(r), id]).then(x => x.rows[0].id);
const COLS = `id, pet_id, kind, name, given_on::text as given_on, next_due::text as next_due, note, added_by_owner, business_id,
  clinic_name_ar, clinic_name_en, editable`;
const ownerList = (who, pet) => as(db, who, `select ${COLS} from my_pet_records($1)`, [pet]).then(x => x.rows);
const clinicList = (who, c, pet) => as(db, who, `select ${COLS} from clinic_pet_records($1, $2)`, [c.id, pet]).then(x => x.rows);
const ids = rows => rows.map(r => r.id).sort();
const recordRow = id => one(`select pet_id, kind, name, given_on::text as given_on, next_due::text as next_due, note, business_id
  from pet_records where id = $1`, [id]);
const denied = p => assert.rejects(p, e => /permission denied/.test(e.message));

// Records written straight into the table, for the reading and reminder tests.
const put = async (pet, r = {}) => (await db.query(
  `insert into pet_records (pet_id, kind, name, given_on, next_due, note, business_id) values ($1, $2, $3, $4, $5, $6, $7) returning id`,
  [pet, r.kind ?? 'vaccine', r.name ?? 'داء الكلب', r.given ?? '2026-01-01', r.due ?? null, r.note ?? '', r.biz ?? null])).rows[0].id;

// Reminders: the day the job runs in these tests, 09:00 Riyadh on a day, the queued rows, a row's text.
const D = '2030-01-01';
const at9 = d => `${d}T09:00:00+03:00`;
const reminders = async () => (await db.query(
  `select pet_record_id, kind::text, channel, user_id, phone, booking_id, business_id, data, status
     from notifications where pet_record_id is not null`)).rows
  .sort((x, y) => (`${x.pet_record_id}${x.kind}${x.channel}` < `${y.pet_record_id}${y.kind}${y.channel}` ? -1 : 1));
const text = async (id, now) => {
  const r = (await db.query('select title, body, open from _notif_text($1, $2)', [id, now])).rows[0];
  return r && { ...r, body: bare(r.body) };
};
const rowOf = async (rec, kind, channel = 'push') => (await one(
  `select id from notifications where pet_record_id = $1 and kind::text = $2 and channel = $3`, [rec, kind, channel]))?.id;

beforeEach(async () => {
  await db.exec('delete from notifications; delete from bookings; delete from pet_records; delete from push_tokens; delete from fake_requests;');
  await db.query('update staff set active = true where id = $1', [A_STAFF]);
  await db.query(`update profiles set locale = 'ar' where id = any($1)`, [[F.CUST_M, F.CUST_F]]);
  await db.query(`update pets set name = 'Misho' where id = $1`, [CAT]);
});

// ---------------------------------------------------------------- the table
test('pet_records is closed to clients: RLS on, no policies, no privileges', async () => {
  const t = await one(`select relrowsecurity as rls from pg_class where oid = 'public.pet_records'::regclass`);
  assert.equal(t.rls, true);
  assert.equal((await one(`select count(*)::int n from pg_policies where tablename = 'pet_records'`)).n, 0);
  for (const role of ['anon', 'authenticated']) {
    for (const priv of ['select', 'insert', 'update', 'delete']) {
      assert.equal((await one(`select has_table_privilege($1, 'public.pet_records', $2) ok`, [role, priv])).ok, false, `${role} ${priv}`);
    }
  }
  await put(CAT);
  await denied(as(db, F.CUST_M, 'select * from pet_records'));
  await denied(as(db, VET_OWNER, 'select * from pet_records'));
  await denied(as(db, F.CUST_M, `insert into pet_records (pet_id, kind, name, given_on) values ($1, 'vaccine', 'x', '2026-01-01')`, [CAT]));
  await denied(as(db, F.CUST_M, 'delete from pet_records'));
  await denied(as(db, null, 'select * from pet_records'));
});

// ---------------------------------------------------------------- the owner
test('the owner adds older records, labelled added by owner, and reads every record of their pet with the clinic\'s name', async () => {
  const mine = await saveOwner(F.CUST_M, CAT, { name: '  Rabies ', given: '2025-01-10', due: '2026-01-10', note: ' paper card ' });
  assert.deepEqual(await recordRow(mine), {
    pet_id: CAT, kind: 'vaccine', name: 'Rabies', given_on: '2025-01-10', next_due: '2026-01-10', note: 'paper card', business_id: null,
  });
  await visit(A, CAT, `now() - interval '3 days'`);
  const theirs = await saveClinic(VET_OWNER, A, CAT, { kind: 'checkup', name: 'فحص عام', given: await day(-3) });
  const other = await put(DOG); // another pet's record is not in the list
  const list = await ownerList(F.CUST_M, CAT);
  assert.deepEqual(list.map(r => r.id), [theirs, mine]); // newest first
  assert.deepEqual(list[0], {
    id: theirs, pet_id: CAT, kind: 'checkup', name: 'فحص عام', given_on: await day(-3), next_due: null, note: '',
    added_by_owner: false, business_id: A.id, clinic_name_ar: 'عيادة الرفق', clinic_name_en: 'Rifq Clinic', editable: false,
  });
  assert.deepEqual(list[1], {
    id: mine, pet_id: CAT, kind: 'vaccine', name: 'Rabies', given_on: '2025-01-10', next_due: '2026-01-10', note: 'paper card',
    added_by_owner: true, business_id: null, clinic_name_ar: null, clinic_name_en: null, editable: true,
  });
  assert.deepEqual(ids(await ownerList(F.CUST_M, DOG)), [other]);
});

test('values are checked: kind, name up to 80, note up to 300, given on not in the future, next due after given on', async () => {
  for (const kind of ['surgery', '', null]) await expectCode(saveOwner(F.CUST_M, CAT, { kind }), 'invalid');
  for (const name of ['', '   ', null]) await expectCode(saveOwner(F.CUST_M, CAT, { name }), 'name_required');
  await expectCode(saveOwner(F.CUST_M, CAT, { name: 'x'.repeat(81) }), 'too_long');
  await expectCode(saveOwner(F.CUST_M, CAT, { note: 'x'.repeat(301) }), 'too_long');
  await expectCode(as(db, F.CUST_M, `select save_pet_record($1, 'vaccine', 'x', null)`, [CAT]), 'invalid');
  await expectCode(saveOwner(F.CUST_M, CAT, { given: await day(1) }), 'invalid');
  await expectCode(saveOwner(F.CUST_M, CAT, { given: '2026-01-01', due: '2026-01-01' }), 'invalid');
  await expectCode(saveOwner(F.CUST_M, CAT, { given: '2026-01-01', due: '2025-12-31' }), 'invalid');
  assert.equal((await one('select count(*)::int n from pet_records')).n, 0);
  // the limits themselves are fine, as is no next due date
  const ok = await saveOwner(F.CUST_M, CAT, { kind: 'treatment', name: 'x'.repeat(80), note: 'y'.repeat(300), given: TODAY });
  assert.deepEqual(await recordRow(ok), {
    pet_id: CAT, kind: 'treatment', name: 'x'.repeat(80), given_on: TODAY, next_due: null, note: 'y'.repeat(300), business_id: null,
  });
  await saveOwner(F.CUST_M, CAT, { kind: 'checkup', given: '2026-01-01', due: '2026-01-02' });
  // the clinic's records go through the same checks
  await visit(A, CAT, `now() - interval '1 day'`);
  await expectCode(saveClinic(VET_OWNER, A, CAT, { given: await day(1) }), 'invalid');
  await expectCode(saveClinic(VET_OWNER, A, CAT, { name: ' ' }), 'name_required');
  // the table refuses bad values even from server-side tooling
  await assert.rejects(put(CAT, { kind: 'surgery' }));
  await assert.rejects(put(CAT, { given: '2026-01-01', due: '2026-01-01' }));
  await assert.rejects(put(CAT, { name: 'x'.repeat(81) }));
});

test('names and notes refuse control and direction-override characters; a note keeps its line breaks (review I1)', async () => {
  for (const name of ['Rabies\nbit.ly/x', 'Rabies\n', 'a\tb', 'abc‮def', 'a⁦b⁩', 'a\u0085b']) {
    await expectCode(saveOwner(F.CUST_M, CAT, { name }), 'invalid');
  }
  for (const note of ['a\u0007b', 'a\tb', 'x‮y', 'x⁧y']) await expectCode(saveOwner(F.CUST_M, CAT, { note }), 'invalid');
  assert.equal((await one('select count(*)::int n from pet_records')).n, 0);
  const ok = await saveOwner(F.CUST_M, CAT, { name: 'داء الكلب (DHPP-3)', note: 'السطر الأول\nالسطر الثاني\r\nالثالث' });
  assert.deepEqual([(await recordRow(ok)).name, (await recordRow(ok)).note],
    ['داء الكلب (DHPP-3)', 'السطر الأول\nالسطر الثاني\r\nالثالث']);
  await visit(A, CAT, `now() - interval '1 day'`);
  await expectCode(saveClinic(VET_OWNER, A, CAT, { name: 'خصم\nاتصل' }), 'invalid');
  await assert.rejects(put(CAT, { name: 'a‮b' }), /APP:invalid/);
});

test('at most 200 records per pet, from the owner and clinics alike (review I2)', async () => {
  await db.query(`insert into pet_records (pet_id, kind, name, given_on)
    select $1, 'vaccine', 'R' || g, '2026-01-01' from generate_series(1, 199) g`, [CAT]);
  await visit(A, CAT, `now() - interval '1 day'`);
  const last = await saveClinic(VET_OWNER, A, CAT, {}); // the 200th
  await expectCode(saveOwner(F.CUST_M, CAT, {}), 'too_many_records');
  await expectCode(saveClinic(VET_OWNER, A, CAT, {}), 'too_many_records');
  await assert.rejects(put(CAT), /APP:too_many_records/);
  // correcting a record still works, another pet is not affected, and deleting one makes room
  await saveClinic(VET_OWNER, A, CAT, { name: 'Fixed' }, last);
  await saveOwner(F.CUST_M, DOG, {});
  await as(db, F.CUST_M, 'select delete_pet_record($1)', [last]);
  await saveOwner(F.CUST_M, CAT, {});
  assert.equal((await one('select count(*)::int n from pet_records where pet_id = $1', [CAT])).n, 200);
});

test('the owner edits their own records, never a clinic\'s; nobody else reads or writes their pet\'s records', async () => {
  const mine = await saveOwner(F.CUST_M, CAT, { name: 'Rabies', given: '2025-01-10' });
  await db.exec('alter table pet_records disable trigger guard_pet_record');
  await db.query(`update pet_records set created_at = now() - interval '1 day', updated_at = now() - interval '1 day' where id = $1`, [mine]);
  await db.exec('alter table pet_records enable trigger guard_pet_record');
  assert.equal(await saveOwner(F.CUST_M, CAT, { kind: 'checkup', name: 'Yearly', given: '2025-02-01', due: '2026-02-01', note: 'n' }, mine), mine);
  assert.deepEqual(await recordRow(mine), {
    pet_id: CAT, kind: 'checkup', name: 'Yearly', given_on: '2025-02-01', next_due: '2026-02-01', note: 'n', business_id: null,
  });
  assert.deepEqual(await one(`select created_at < now() - interval '23 hours' as kept, updated_at > now() - interval '1 hour' as moved
    from pet_records where id = $1`, [mine]), { kept: true, moved: true });
  // an edit is checked like a new record
  await expectCode(saveOwner(F.CUST_M, CAT, { name: '' }, mine), 'name_required');
  // a clinic's record is the clinic's to correct
  const theirs = await put(CAT, { biz: A.id });
  await expectCode(saveOwner(F.CUST_M, CAT, { name: 'Changed' }, theirs), 'forbidden');
  assert.equal((await recordRow(theirs)).name, 'داء الكلب');
  // someone else's pet, an unknown pet, a record of another pet, an unknown record
  await expectCode(ownerList(F.CUST_F, CAT), 'not_your_pet');
  await expectCode(ownerList(VET_OWNER, CAT), 'not_your_pet');
  await expectCode(saveOwner(F.CUST_F, CAT), 'not_your_pet');
  await expectCode(saveOwner(F.CUST_F, CAT, {}, mine), 'not_your_pet');
  await expectCode(saveOwner(F.CUST_M, uid(999)), 'not_your_pet');
  await expectCode(ownerList(F.CUST_M, uid(999)), 'not_your_pet');
  await expectCode(saveOwner(F.CUST_F, F_PET, {}, mine), 'not_found');
  await expectCode(saveOwner(F.CUST_M, DOG, {}, mine), 'not_found');
  await expectCode(saveOwner(F.CUST_M, CAT, {}, uid(998)), 'not_found');
  // access is decided before the values are
  await expectCode(saveOwner(F.CUST_F, CAT, { name: '' }), 'not_your_pet');
  await expectCode(saveOwner(F.CUST_M, CAT, { name: '' }, theirs), 'forbidden');
  // signed out
  await expectVisitorRefused(ownerList(null, CAT));
  await expectVisitorRefused(saveOwner(null, CAT));
  assert.equal((await one('select count(*)::int n from pet_records')).n, 2);
});

test('the owner deletes any record of their pet, a clinic\'s included; nobody else can', async () => {
  const mine = await put(CAT);
  const a = await put(CAT, { biz: A.id });
  const b = await put(CAT, { biz: B.id });
  await visit(A, CAT, `now() - interval '1 day'`);
  for (const [who, id] of [[F.CUST_F, mine], [F.CUST_F, a], [VET_OWNER, a], [VET_STAFF, a], [VET2_OWNER, a], [VET_OWNER, b]]) {
    await expectCode(as(db, who, 'select delete_pet_record($1)', [id]), 'not_found');
  }
  await expectVisitorRefused(as(db, null, 'select delete_pet_record($1)', [a]));
  await expectCode(as(db, F.CUST_M, 'select delete_pet_record($1)', [uid(997)]), 'not_found');
  assert.equal((await one('select count(*)::int n from pet_records')).n, 3);
  for (const id of [a, b, mine]) await as(db, F.CUST_M, 'select delete_pet_record($1)', [id]);
  assert.equal((await one('select count(*)::int n from pet_records')).n, 0);
  await expectCode(as(db, F.CUST_M, 'select delete_pet_record($1)', [a]), 'not_found');
});

// ---------------------------------------------------------------- clinics: reading and adding
test('a clinic with no booking for the pet reads nothing and cannot add (Review Focus 1)', async () => {
  await put(CAT); // the owner's
  await put(CAT, { biz: B.id }); // another clinic's
  await visit(A, DOG, `now() - interval '1 day'`); // a visit with the owner's other pet
  await visit(B, CAT, `now() - interval '1 day'`); // and with another clinic
  for (const who of [VET_OWNER, VET_STAFF]) {
    assert.deepEqual(await clinicList(who, A, CAT), []);
    await expectCode(saveClinic(who, A, CAT), 'no_visit');
  }
  // an unknown pet looks the same
  assert.deepEqual(await clinicList(VET_OWNER, A, uid(996)), []);
  await expectCode(saveClinic(VET_OWNER, A, uid(996)), 'no_visit');
  // a business that is not a pet clinic has no pet bookings at all
  assert.deepEqual(await clinicList(F.OWNER, { id: F.BARBER }, CAT), []);
  await expectCode(saveClinic(F.OWNER, { id: F.BARBER }, CAT), 'no_visit');
  assert.equal((await one('select count(*)::int n from pet_records where business_id = $1', [A.id])).n, 0);
});

test('a booking cancelled before the visit gives no access; one cancelled after it started lets the clinic read, not add (Review Focus 2)', async () => {
  const owners = await put(CAT);
  const bs = await put(CAT, { biz: B.id });
  await visit(A, CAT, `now() + interval '2 days'`, 'cancelled_by_customer', `now() - interval '1 hour'`);
  await visit(A, CAT, `now() - interval '3 days'`, 'cancelled_by_business', `now() - interval '4 days'`);
  await visit(A, CAT, `now() - interval '5 days'`, 'cancelled_by_customer', null);
  assert.deepEqual(await clinicList(VET_OWNER, A, CAT), []);
  await expectCode(saveClinic(VET_OWNER, A, CAT), 'no_visit');
  // the business cancelled after the visit had started: the visit was underway, so the clinic reads
  await visit(A, CAT, `now() - interval '2 days'`, 'cancelled_by_business', `now() - interval '2 days' + interval '10 minutes'`);
  assert.deepEqual(ids(await clinicList(VET_OWNER, A, CAT)), [owners, bs].sort());
  await expectCode(saveClinic(VET_OWNER, A, CAT), 'no_visit');
});

test('a clinic adds a record after a completed visit, or from the day of a confirmed one; not before, nor after a no-show', async () => {
  const tryAdd = async (start, status) => {
    await db.exec('delete from bookings');
    await visit(A, CAT, start, status);
    return saveClinic(VET_OWNER, A, CAT, { name: status });
  };
  for (const [start, status] of [
    [`now() - interval '3 days'`, 'completed'],
    [`${TODAY0} + interval '23 hours 30 minutes'`, 'confirmed'], // later today
    [TODAY0, 'confirmed'],
    [`now() - interval '2 days'`, 'confirmed'], // started, not marked yet
  ]) {
    const id = await tryAdd(start, status);
    assert.deepEqual((({ business_id, pet_id }) => ({ business_id, pet_id }))(await recordRow(id)), { business_id: A.id, pet_id: CAT });
  }
  for (const [start, status] of [
    [`${TODAY0} + interval '1 day'`, 'confirmed'], // tomorrow, 00:00 Riyadh
    [`now() + interval '7 days'`, 'confirmed'],
    [`now() - interval '3 days'`, 'no_show'],
    [`now() - interval '1 hour'`, 'pending_payment'],
  ]) {
    await expectCode(tryAdd(start, status), 'no_visit');
  }
  assert.equal((await one('select count(*)::int n from pet_records')).n, 4);
});

test('an upcoming booking lets the clinic read every record of the pet, but not add one', async () => {
  const owners = await put(CAT, { given: '2025-05-01' });
  const bs = await put(CAT, { biz: B.id, given: '2025-06-01' });
  await put(DOG, { biz: B.id });
  await visit(A, CAT, `now() + interval '7 days'`, 'confirmed');
  const list = await clinicList(VET_OWNER, A, CAT);
  assert.deepEqual(list.map(r => r.id), [bs, owners]);
  assert.deepEqual(list.map(r => [r.business_id, r.clinic_name_ar, r.clinic_name_en, r.added_by_owner, r.editable]), [
    [B.id, 'عيادة النخيل', 'Palm Clinic', false, false],
    [null, null, null, true, false],
  ]);
  await expectCode(saveClinic(VET_OWNER, A, CAT), 'no_visit');
});

test('only the clinic\'s owner and its active staff read or add; other businesses and customers are refused', async () => {
  await put(CAT);
  await visit(A, CAT, `now() - interval '1 day'`);
  assert.equal((await clinicList(VET_STAFF, A, CAT)).length, 1);
  const id = await saveClinic(VET_STAFF, A, CAT, { name: 'by staff' });
  assert.equal((await recordRow(id)).business_id, A.id);
  for (const who of [VET2_OWNER, F.OWNER, F.CUST_M, F.CUST_F, F.STAFF_USER, F.ADMIN]) {
    await expectCode(clinicList(who, A, CAT), 'forbidden');
    await expectCode(saveClinic(who, A, CAT), 'forbidden');
  }
  await db.query('update staff set active = false where id = $1', [A_STAFF]);
  await expectCode(clinicList(VET_STAFF, A, CAT), 'forbidden');
  await expectCode(saveClinic(VET_STAFF, A, CAT), 'forbidden');
  await expectVisitorRefused(clinicList(null, A, CAT));
  await expectVisitorRefused(saveClinic(null, A, CAT));
  // access is decided before the values are
  await expectCode(saveClinic(VET2_OWNER, A, CAT, { name: '' }), 'forbidden');
  await expectCode(saveClinic(VET_OWNER, A, DOG, { name: '' }), 'no_visit');
});

test('a clinic keeps the records it created after its booking stops counting, and only those', async () => {
  const owners = await put(CAT);
  const bs = await put(CAT, { biz: B.id });
  const k = await visit(A, CAT, TODAY0, 'confirmed');
  const mine = await saveClinic(VET_OWNER, A, CAT, { name: 'given today' });
  assert.deepEqual(ids(await clinicList(VET_OWNER, A, CAT)), [owners, bs, mine].sort());
  // the booking turns out cancelled before the visit: the clinic keeps its own record only
  await db.query(`update bookings set status = 'cancelled_by_customer', cancelled_at = starts_at - interval '1 hour' where id = $1`, [k]);
  const list = await clinicList(VET_OWNER, A, CAT);
  assert.deepEqual(list.map(r => [r.id, r.added_by_owner, r.business_id, r.clinic_name_ar, r.editable]),
    [[mine, false, A.id, 'عيادة الرفق', true]]);
  assert.deepEqual(ids(await clinicList(VET_STAFF, A, CAT)), [mine]);
  // and with no booking at all
  await db.exec('delete from bookings');
  assert.deepEqual(ids(await clinicList(VET_OWNER, A, CAT)), [mine]);
  assert.deepEqual(await clinicList(VET2_OWNER, B, CAT).then(ids), [bs]);
});

test('a clinic corrects its own record within 7 days; never another clinic\'s or the owner\'s (Review Focus 3)', async () => {
  await visit(A, CAT, `now() - interval '1 day'`);
  await visit(B, CAT, `now() - interval '2 days'`);
  const a = await saveClinic(VET_OWNER, A, CAT, { name: 'Rabies', given: await day(-1) });
  const owners = await put(CAT);
  const b = await saveClinic(VET2_OWNER, B, CAT, { name: 'B record' });
  // corrected by its owner or staff, while the record is less than 7 days old
  assert.equal(await saveClinic(VET_STAFF, A, CAT, { kind: 'treatment', name: 'Rabies booster', given: await day(-1), due: '2027-01-01', note: 'n' }, a), a);
  assert.deepEqual(await recordRow(a), {
    pet_id: CAT, kind: 'treatment', name: 'Rabies booster', given_on: await day(-1), next_due: '2027-01-01', note: 'n', business_id: A.id,
  });
  await db.query(`update pet_records set created_at = now() - interval '6 days 23 hours' where id = $1`, [a]);
  await saveClinic(VET_OWNER, A, CAT, { name: 'Rabies (fixed)' }, a);
  await db.query(`update pet_records set created_at = now() - interval '7 days 1 minute' where id = $1`, [a]);
  await expectCode(saveClinic(VET_OWNER, A, CAT, { name: 'too late' }, a), 'too_late');
  assert.equal((await recordRow(a)).name, 'Rabies (fixed)');
  // another clinic's record, or the owner's: never, whatever its age
  await expectCode(saveClinic(VET_OWNER, A, CAT, { name: 'x' }, b), 'forbidden');
  await expectCode(saveClinic(VET_STAFF, A, CAT, { name: 'x' }, b), 'forbidden');
  await expectCode(saveClinic(VET2_OWNER, B, CAT, { name: 'x' }, a), 'forbidden'); // old as well: forbidden, not too_late
  await expectCode(saveClinic(VET_OWNER, A, CAT, { name: 'x' }, owners), 'forbidden');
  // nor deleted by a clinic; the owner can
  await expectCode(as(db, VET_OWNER, 'select delete_pet_record($1)', [b]), 'not_found');
  await expectCode(as(db, VET2_OWNER, 'select delete_pet_record($1)', [a]), 'not_found');
  assert.deepEqual([(await recordRow(a)).name, (await recordRow(b)).name, (await recordRow(owners)).name],
    ['Rabies (fixed)', 'B record', 'داء الكلب']);
  await as(db, F.CUST_M, 'select delete_pet_record($1)', [b]);
  assert.equal(await recordRow(b), undefined);
  // a record of another pet, or an unknown one
  await expectCode(saveClinic(VET_OWNER, A, DOG, { name: 'x' }, a), 'not_found');
  await expectCode(saveClinic(VET_OWNER, A, CAT, { name: 'x' }, uid(995)), 'not_found');
  // editable tells the clinic which rows it may still correct
  await db.query(`update pet_records set created_at = now() - interval '1 day' where id = $1`, [a]);
  const list = await clinicList(VET_OWNER, A, CAT);
  assert.deepEqual(list.map(r => [r.id, r.editable]).sort(), [[a, true], [owners, false]].sort());
});

test('owner-added records always show "added by owner" to clinics (Review Focus 5)', async () => {
  await visit(A, CAT, `now() - interval '1 day'`);
  await visit(B, CAT, `now() + interval '3 days'`, 'confirmed');
  const o1 = await saveOwner(F.CUST_M, CAT, { name: 'Old rabies', given: '2024-03-01', due: '2025-03-01' });
  const o2 = await saveOwner(F.CUST_M, CAT, { kind: 'checkup', name: 'Yearly', given: '2025-03-01' });
  await saveOwner(F.CUST_M, CAT, { name: 'Old rabies (edited)', given: '2024-03-01' }, o1); // still the owner's after an edit
  const a = await saveClinic(VET_OWNER, A, CAT, { name: 'Rabies' });
  for (const [who, c] of [[VET_OWNER, A], [VET_STAFF, A], [VET2_OWNER, B]]) {
    const byId = Object.fromEntries((await clinicList(who, c, CAT)).map(r => [r.id, r]));
    for (const o of [o1, o2]) {
      assert.deepEqual([byId[o].added_by_owner, byId[o].business_id, byId[o].clinic_name_ar, byId[o].editable], [true, null, null, false]);
    }
    assert.deepEqual([byId[a].added_by_owner, byId[a].business_id, byId[a].clinic_name_ar], [false, A.id, 'عيادة الرفق']);
  }
  // a clinic's save always carries the clinic; an owner's never does
  assert.equal((await recordRow(a)).business_id, A.id);
  assert.equal((await recordRow(o2)).business_id, null);
});

// ---------------------------------------------------------------- deletion
test('deleting a pet removes its records and their queued reminders; deleting the account removes them too', async () => {
  const temp = await addPet(F.CUST_M, 'Temp');
  const r1 = await put(temp, { due: '2030-01-08' });
  await put(temp, { name: 'فحص', biz: A.id });
  const keep = await put(CAT, { due: '2030-01-08' });
  await db.query('select enqueue_pet_reminders($1)', [D]);
  assert.equal((await one('select count(*)::int n from notifications where pet_record_id = $1', [r1])).n, 2);
  await as(db, F.CUST_M, 'delete from pets where id = $1', [temp]);
  assert.equal((await one('select count(*)::int n from pet_records where pet_id = $1', [temp])).n, 0);
  assert.equal((await one('select count(*)::int n from notifications where pet_record_id = $1', [r1])).n, 0);
  assert.equal((await one('select count(*)::int n from notifications where pet_record_id = $1', [keep])).n, 2);

  const bella = await addPet(CUST_P, 'Bella', 'dog');
  await visit(A, bella, `now() - interval '2 days'`);
  const c = await saveClinic(VET_OWNER, A, bella, { name: 'Rabies', due: await day(7) });
  const o = await saveOwner(CUST_P, bella, { name: 'Old', given: '2025-01-01', due: '2030-01-08' });
  await db.query('select enqueue_pet_reminders($1)', [D]);
  await db.query('select enqueue_pet_reminders($1)', [TODAY]);
  assert.equal((await one('select count(*)::int n from notifications where pet_record_id = any($1)', [[c, o]])).n, 4);
  await as(db, CUST_P, 'select delete_my_account()');
  assert.equal((await one('select count(*)::int n from pet_records where id = any($1) or pet_id = $2', [[c, o], bella])).n, 0);
  assert.equal((await one('select count(*)::int n from notifications where pet_record_id = any($1)', [[c, o]])).n, 0);
  assert.equal((await one('select count(*)::int n from pet_records where pet_id = $1', [CAT])).n, 1);
});

// ---------------------------------------------------------------- reminders

test('reminders: 7 days before and on the day, push and SMS to the owner, once per record and stage (Review Focus 4)', async () => {
  const soon = await put(CAT, { due: '2030-01-08' });
  const today = await put(DOG, { kind: 'checkup', name: 'فحص سنوي', biz: A.id, due: D });
  await put(CAT, { name: 'Other', due: '2030-01-04' }); // three days away: no stage today
  const birdy = await put(F_PET, { due: '2030-01-08' }); // Customer F has no phone: push only
  assert.equal((await one('select enqueue_pet_reminders($1) n', [D])).n, 5);
  const row = (rec, kind, channel, user, phone, due) => ({
    pet_record_id: rec, kind, channel, user_id: user, phone, booking_id: null, business_id: null, data: { due }, status: 'queued',
  });
  const expected = [
    row(soon, 'pet_due_7d', 'push', F.CUST_M, null, '2030-01-08'),
    row(soon, 'pet_due_7d', 'sms', F.CUST_M, '+966500000044', '2030-01-08'),
    row(today, 'pet_due_today', 'push', F.CUST_M, null, D),
    row(today, 'pet_due_today', 'sms', F.CUST_M, '+966500000044', D),
    row(birdy, 'pet_due_7d', 'push', F.CUST_F, null, '2030-01-08'),
  ].sort((x, y) => (`${x.pet_record_id}${x.kind}${x.channel}` < `${y.pet_record_id}${y.kind}${y.channel}` ? -1 : 1));
  assert.deepEqual(await reminders(), expected);
  // the job running again that day, or the rows already sent: never a second time
  assert.equal((await one('select enqueue_pet_reminders($1) n', [D])).n, 0);
  await db.query(`update notifications set status = 'sent' where pet_record_id is not null`);
  assert.equal((await one('select enqueue_pet_reminders($1) n', [D])).n, 0);
  assert.equal((await reminders()).length, 5);
  // a week later the first record's day comes: its on-the-day stage, once
  assert.equal((await one('select enqueue_pet_reminders($1) n', ['2030-01-08'])).n, 3);
  assert.equal((await one('select enqueue_pet_reminders($1) n', ['2030-01-08'])).n, 0);
  assert.deepEqual((await reminders()).filter(r => r.kind === 'pet_due_today' && r.pet_record_id === soon).map(r => r.channel), ['push', 'sms']);
  // the key behind it: one row per record, stage, channel and due date
  await assert.rejects(db.query(
    `insert into notifications (kind, channel, user_id, pet_record_id, data) values ('pet_due_7d', 'push', $1, $2, '{"due": "2030-01-08"}')`,
    [F.CUST_M, soon]), /duplicate key/);
});

test('no reminder for deleted pets or records, past or missing due dates, or a record replaced by a later one', async () => {
  const gonePet = await addPet(F.CUST_M, 'Gone');
  await put(gonePet, { due: '2030-01-08' });
  await as(db, F.CUST_M, 'delete from pets where id = $1', [gonePet]);
  const goneRecord = await put(CAT, { name: 'Deleted', due: '2030-01-08' });
  await as(db, F.CUST_M, 'select delete_pet_record($1)', [goneRecord]);
  await put(CAT, { name: 'No due' });
  await put(CAT, { name: 'Past', due: '2029-12-31' });
  // the same vaccine given again later replaces the earlier record's due date (same kind and name, any case or spacing)
  await put(CAT, { name: 'Rabies', given: '2025-01-01', due: D });
  await put(CAT, { name: ' rabies ', given: '2025-12-20', due: '2030-12-20', biz: A.id });
  // ...but a record of another kind or another pet does not, nor does an earlier one replace a later one
  const checkup = await put(CAT, { kind: 'checkup', name: 'Rabies', given: '2024-01-01', due: D });
  await put(DOG, { name: 'Rabies', given: '2023-01-01', due: '2024-01-01' });
  const dog = await put(DOG, { name: 'Rabies', given: '2024-01-01', due: '2030-01-08' });
  assert.equal((await one('select enqueue_pet_reminders($1) n', [D])).n, 4);
  assert.deepEqual([...new Set((await reminders()).map(r => r.pet_record_id))].sort(), [checkup, dog].sort());
  // two copies of the same vaccine on the same day (the owner's and the clinic's): one reminder, the later entry's
  await db.exec('delete from notifications');
  const first = await put(DOG, { name: 'Parvo', given: '2025-03-03', due: '2030-01-08' });
  const second = await put(DOG, { name: 'Parvo', given: '2025-03-03', due: '2030-01-08', biz: A.id });
  await db.query(`update pet_records set created_at = now() - interval '1 hour' where id = $1`, [first]);
  await db.query('select enqueue_pet_reminders($1)', [D]);
  const parvo = (await reminders()).filter(r => [first, second].includes(r.pet_record_id));
  assert.deepEqual([...new Set(parvo.map(r => r.pet_record_id))], [second]);
});

test('a new due date is reminded again; the old one is never repeated', async () => {
  const r = await saveOwner(F.CUST_M, CAT, { name: 'Rabies', given: '2025-01-01', due: '2030-01-08' });
  await db.query('select enqueue_pet_reminders($1)', [D]);
  await saveOwner(F.CUST_M, CAT, { name: 'Rabies', given: '2025-01-01', due: '2030-01-15' }, r);
  assert.equal((await one('select enqueue_pet_reminders($1) n', [D])).n, 0);
  assert.equal((await one('select enqueue_pet_reminders($1) n', ['2030-01-08'])).n, 2);
  await saveOwner(F.CUST_M, CAT, { name: 'Rabies', given: '2025-01-01', due: '2030-01-08' }, r); // back to the first date
  assert.equal((await one('select enqueue_pet_reminders($1) n', [D])).n, 0);
  assert.deepEqual((await reminders()).map(x => `${x.kind}:${x.channel}:${x.data.due}`).sort(), [
    'pet_due_7d:push:2030-01-08', 'pet_due_7d:push:2030-01-15', 'pet_due_7d:sms:2030-01-08', 'pet_due_7d:sms:2030-01-15',
  ]);
});

test('the reminder text: Arabic and English by kind, opening the pet page; nothing once it is no longer true', async () => {
  const vac = await put(CAT, { name: 'داء الكلب', due: '2030-01-08' });
  const chk = await put(CAT, { kind: 'checkup', name: 'فحص سنوي', due: D, biz: A.id });
  const trt = await put(CAT, { kind: 'treatment', name: 'Deworming', due: D });
  await db.query('select enqueue_pet_reminders($1)', [D]);
  assert.deepEqual(await text(await rowOf(vac, 'pet_due_7d'), at9(D)),
    { title: 'تذكير بموعد تطعيم', body: 'موعد داء الكلب لـMisho بعد ٧ أيام', open: `/pet/${CAT}` });
  assert.deepEqual(await text(await rowOf(chk, 'pet_due_today'), at9(D)),
    { title: 'تذكير بموعد فحص', body: 'موعد فحص سنوي لـMisho اليوم', open: `/pet/${CAT}` });
  assert.deepEqual(await text(await rowOf(trt, 'pet_due_today'), at9(D)),
    { title: 'تذكير بموعد علاج', body: 'موعد Deworming لـMisho اليوم', open: `/pet/${CAT}` });
  assert.deepEqual(await text(await rowOf(vac, 'pet_due_7d', 'sms'), at9(D)),
    { title: 'تذكير بموعد تطعيم', body: 'موعد تطعيم Misho بعد ٧ أيام', open: `/pet/${CAT}` });
  await db.query(`update profiles set locale = 'en' where id = $1`, [F.CUST_M]);
  assert.deepEqual(await text(await rowOf(vac, 'pet_due_7d'), at9(D)),
    { title: 'Vaccine reminder', body: 'داء الكلب for Misho is due in 7 days', open: `/pet/${CAT}` });
  assert.deepEqual(await text(await rowOf(chk, 'pet_due_today'), at9(D)),
    { title: 'Check-up reminder', body: 'فحص سنوي for Misho is due today', open: `/pet/${CAT}` });
  assert.deepEqual((await text(await rowOf(trt, 'pet_due_today'), at9(D))).title, 'Treatment reminder');
  // from current data: the pet's new name
  await db.query(`update pets set name = 'Mishmish' where id = $1`, [CAT]);
  assert.equal((await text(await rowOf(vac, 'pet_due_7d'), at9(D))).body, 'داء الكلب for Mishmish is due in 7 days');
  // not on another day ("in 7 days" and "today" are true on the stage's day only)
  assert.equal(await text(await rowOf(vac, 'pet_due_7d'), at9('2030-01-02')), undefined);
  assert.equal(await text(await rowOf(chk, 'pet_due_today'), at9('2029-12-31')), undefined);
  // not once the due date moved, or a later record of the same vaccine replaced it
  await db.query(`update pet_records set next_due = '2030-02-01' where id = $1`, [chk]);
  assert.equal(await text(await rowOf(chk, 'pet_due_today'), at9(D)), undefined);
  await put(CAT, { name: 'داء الكلب', given: '2026-02-01', due: '2027-02-01' });
  assert.equal(await text(await rowOf(vac, 'pet_due_7d'), at9(D)), undefined);
  // and not when the row's record or pet is gone (a row kept by hand; the real ones go with them)
  const row = await rowOf(trt, 'pet_due_today');
  await db.query('alter table notifications drop constraint notifications_pet_record_id_fkey');
  try {
    await db.query('delete from pet_records where id = $1', [trt]);
    assert.equal(await text(row, at9(D)), undefined);
  } finally {
    await db.query('delete from notifications where pet_record_id is not null and pet_record_id not in (select id from pet_records)');
    await db.query(`alter table notifications add constraint notifications_pet_record_id_fkey
      foreign key (pet_record_id) references pet_records(id) on delete cascade`);
  }
});

test('reminders follow Riyadh\'s calendar, not UTC\'s (Review Focus 4)', async () => {
  const r = await put(CAT, { due: D });
  const w = await put(DOG, { due: '2030-01-08' });
  await db.query('select enqueue_pet_reminders($1)', [D]);
  // 00:30 on 1 January in Riyadh is still 31 December in UTC
  assert.equal((await text(await rowOf(r, 'pet_due_today'), '2029-12-31T21:30:00Z')).body, 'موعد داء الكلب لـMisho اليوم');
  assert.equal((await text(await rowOf(w, 'pet_due_7d'), '2029-12-31T21:30:00Z')).body, 'موعد داء الكلب لـRex بعد ٧ أيام');
  // 23:59 on 31 December in Riyadh is not the day yet; 23:59 on 1 January is still the day
  assert.equal(await text(await rowOf(r, 'pet_due_today'), '2029-12-31T20:59:00Z'), undefined);
  assert.ok(await text(await rowOf(r, 'pet_due_today'), '2030-01-01T20:59:00Z'));
  assert.equal(await text(await rowOf(r, 'pet_due_today'), '2030-01-01T21:00:00Z'), undefined);
});

test('the reminder SMS names only the kind and the pet: a clinic\'s free text never reaches the phone (review I1)', async () => {
  const spam = await put(CAT, { name: 'خصم ٥٠٪ bit.ly/abc اتصل 0551234567', biz: A.id, due: '2030-01-08' });
  const chk = await put(CAT, { kind: 'checkup', name: 'www.example.com', biz: A.id, due: D });
  const trt = await put(DOG, { kind: 'treatment', name: '0551234567', due: D });
  await db.query('select enqueue_pet_reminders($1)', [D]);
  assert.equal((await text(await rowOf(spam, 'pet_due_7d', 'sms'), at9(D))).body, 'موعد تطعيم Misho بعد ٧ أيام');
  assert.equal((await text(await rowOf(chk, 'pet_due_today', 'sms'), at9(D))).body, 'موعد فحص Misho اليوم');
  assert.equal((await text(await rowOf(trt, 'pet_due_today', 'sms'), at9(D))).body, 'موعد علاج Rex اليوم');
  // the push, inside the app where the record shows anyway, keeps the record's name
  assert.equal((await text(await rowOf(spam, 'pet_due_7d'), at9(D))).body, 'موعد خصم ٥٠٪ bit.ly/abc اتصل 0551234567 لـMisho بعد ٧ أيام');
  await db.query(`update profiles set locale = 'en' where id = $1`, [F.CUST_M]);
  assert.equal((await text(await rowOf(spam, 'pet_due_7d', 'sms'), at9(D))).body, 'Vaccine for Misho is due in 7 days');
  assert.equal((await text(await rowOf(chk, 'pet_due_today', 'sms'), at9(D))).body, 'Check-up for Misho is due today');
  assert.equal((await text(await rowOf(trt, 'pet_due_today', 'sms'), at9(D))).body, 'Treatment for Rex is due today');
});

test('at most 10 reminder pushes and 3 reminder SMS per owner a day, the day\'s own reminders first (review I2)', async () => {
  const today = await put(DOG, { kind: 'checkup', name: 'Today', due: D });
  for (let i = 1; i <= 12; i += 1) await put(CAT, { name: `V${String(i).padStart(2, '0')}`, due: '2030-01-08' });
  const birdy = await put(F_PET, { due: '2030-01-08' });
  assert.equal((await one('select enqueue_pet_reminders($1) n', [D])).n, 14); // 10 push and 3 SMS for M, 1 push for F
  const mine = (await reminders()).filter(r => r.user_id === F.CUST_M);
  assert.equal(mine.filter(r => r.channel === 'push').length, 10);
  assert.equal(mine.filter(r => r.channel === 'sms').length, 3);
  assert.ok(mine.some(r => r.pet_record_id === today && r.channel === 'sms'));
  assert.ok(mine.some(r => r.pet_record_id === today && r.channel === 'push'));
  assert.ok((await reminders()).some(r => r.pet_record_id === birdy));
  // a second run that day adds nothing past the limits, even for a record added since
  await put(CAT, { name: 'Late', due: '2030-01-08' });
  assert.equal((await one('select enqueue_pet_reminders($1) n', [D])).n, 0);
  // the next day has its own limits
  for (let i = 1; i <= 4; i += 1) await put(DOG, { name: `W${i}`, due: '2030-01-09' });
  assert.equal((await one('select enqueue_pet_reminders($1) n', ['2030-01-02'])).n, 7);
});

test('dispatch sends the reminder push with the pet page and records the SMS; a record changed since is skipped as not_current', async () => {
  const TOKEN = 'ExponentPushToken[pppppppppppppppppppppp]';
  await db.query(`insert into push_tokens (token, user_id, platform) values ($1, $2, 'ios')`, [TOKEN, F.CUST_M]);
  const r = await put(CAT, { name: 'داء الكلب', given: await day(-300), due: await day(7) });
  const moved = await put(DOG, { kind: 'checkup', name: 'فحص', given: await day(-300), due: TODAY });
  assert.equal((await one('select enqueue_pet_reminders($1) n', [TODAY])).n, 4);
  await db.query('update pet_records set next_due = $2 where id = $1', [moved, await day(30)]);
  await db.query('select dispatch_notifications()');
  const reqs = (await db.query('select url, body from fake_requests')).rows;
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0].url, 'https://exp.host/--/api/v2/push/send');
  assert.deepEqual(reqs[0].body.map(m => ({ ...m, body: bare(m.body) })), [{
    to: TOKEN, title: 'تذكير بموعد تطعيم', body: 'موعد داء الكلب لـMisho بعد ٧ أيام', sound: 'default', data: { open: `/pet/${CAT}` },
  }]);
  const smsRow = await one(`select status, body from notifications where pet_record_id = $1 and channel = 'sms'`, [r]);
  assert.deepEqual({ ...smsRow, body: bare(smsRow.body) },
    { status: 'recorded', body: 'موعد تطعيم Misho بعد ٧ أيام' });
  assert.deepEqual((await db.query(`select status, last_error from notifications where pet_record_id = $1`, [moved])).rows,
    [{ status: 'skipped', last_error: 'not_current' }, { status: 'skipped', last_error: 'not_current' }]);
});

test('the daily reminder job runs at 09:00 Riyadh (06:00 UTC) where pg_cron exists', async () => {
  assert.equal((await one(`select count(*)::int n from pg_namespace where nspname = 'cron'`)).n, 0); // nothing here
  const sql = readFileSync(new URL('../migrations/0039_pet_records.sql', import.meta.url), 'utf8');
  const block = sql.match(/do \$outer\$[\s\S]*?\$outer\$;/)[0];
  await db.exec(`
    create schema cron;
    create table cron.job (jobid bigserial primary key, jobname text, schedule text, command text);
    insert into cron.job (jobname, schedule, command) values
      ('notify-dispatch', '* * * * *', 'select 1;'), ('notify-agenda', '0 4 * * *', 'select 2;');
    create function cron.unschedule(p_name text) returns boolean language sql as $$
      delete from cron.job where jobname = p_name returning true $$;
    create function cron.schedule(p_name text, p_schedule text, p_command text) returns bigint language sql as $$
      insert into cron.job (jobname, schedule, command) values (p_name, p_schedule, p_command) returning jobid $$;
  `);
  try {
    await db.exec(block);
    await db.exec(block); // re-running replaces the job
    const jobs = (await db.query('select jobname, schedule, command from cron.job order by jobname')).rows;
    assert.deepEqual(jobs, [
      { jobname: 'notify-agenda', schedule: '0 4 * * *', command: 'select 2;' },
      { jobname: 'notify-dispatch', schedule: '* * * * *', command: 'select 1;' },
      { jobname: 'pet-reminders', schedule: '0 6 * * *',
        command: `select public.enqueue_pet_reminders((now() at time zone 'Asia/Riyadh')::date);` },
    ]);
  } finally {
    await db.exec('drop schema cron cascade');
  }
});

// ---------------------------------------------------------------- privileges
test('privileges: the record functions are for signed-in clients (a visitor is refused at the door, Plan 53); the reminder helpers are server-only', async () => {
  const client = ['my_pet_records(uuid)', 'save_pet_record(uuid,text,text,date,date,text,uuid)', 'delete_pet_record(uuid)',
    'clinic_pet_records(uuid,uuid)', 'save_clinic_record(uuid,uuid,text,text,date,date,text,uuid)'];
  for (const sig of client) {
    for (const [role, ok] of [['anon', false], ['authenticated', true], ['public', false]]) {
      assert.equal((await one(`select has_function_privilege($1, $2::regprocedure, 'execute') ok`, [role, sig])).ok, ok, `${role} ${sig}`);
    }
    assert.equal((await one(`select prosecdef from pg_proc where oid = $1::regprocedure`, [sig])).prosecdef, true, sig);
  }
  for (const sig of ['enqueue_pet_reminders(date)', '_guard_pet_record()', '_pet_record_superseded(uuid)']) {
    for (const role of ['anon', 'authenticated', 'public']) {
      assert.equal((await one(`select has_function_privilege($1, $2::regprocedure, 'execute') ok`, [role, sig])).ok, false, `${role} ${sig}`);
    }
  }
  await expectVisitorRefused(as(db, null, 'select * from my_pet_records($1)', [CAT]));
  await expectVisitorRefused(as(db, null, 'select * from clinic_pet_records($1, $2)', [A.id, CAT]));
  await expectVisitorRefused(as(db, null, `select save_clinic_record($1, $2, 'vaccine', 'x', $3)`, [A.id, CAT, TODAY]));
  await assert.rejects(as(db, F.CUST_M, 'select enqueue_pet_reminders($1)', [D]), /permission denied/);
});
